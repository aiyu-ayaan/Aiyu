//! Access tokens on the REST API, through the real router.

mod common;

use aiyu_server::{
    AppState,
    codemode::{
        catalog::{CATALOG, OTHER_ROUTES, find_entry},
        sandbox::{SandboxConfig, SandboxPool},
        token::generate_token,
    },
    config::{Config, parse_trusted},
    db::{self, Stamp},
    router,
};
use axum::{
    Router,
    body::Body,
    extract::ConnectInfo,
    http::{Request, StatusCode, header},
};
use chrono::{TimeDelta, Utc};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    net::SocketAddr,
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
};
use tower::ServiceExt;

struct TestApp {
    router: Router,
    state: AppState,
    db_path: PathBuf,
}

impl Drop for TestApp {
    fn drop(&mut self) {
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{}{suffix}", self.db_path.display()));
        }
    }
}

async fn test_app() -> TestApp {
    let id = db::new_id();
    let db_path = std::env::temp_dir().join(format!("aiyu-token-rest-{id}.db"));
    let mut state = AppState::new(Config {
        listen: "127.0.0.1:0".parse().unwrap(),
        jwt_secret: "test-jwt-secret-for-token-rest".into(),
        trusted_proxies: parse_trusted("").unwrap(),
        uploads_dir: std::env::temp_dir().join(format!("aiyu-token-rest-up-{id}")),
        public_dir: "/nonexistent".into(),
        database_path: db_path.clone(),
        web_dir: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../web/dist"),
    })
    .await
    .unwrap();
    state.codemode = SandboxPool::new(SandboxConfig {
        binary: PathBuf::from(env!("CARGO_BIN_EXE_aiyu-server")),
        timeout: Duration::from_secs(15),
        ..SandboxConfig::default()
    });
    state.db = db::connect(&db_path, true);
    db::migrate(&state.db).await.unwrap();
    let project = json!({ "id": "p1", "name": "A", "slug": "a", "year": "2026", "status": "Working", "projectType": "Web", "description": "d" });
    db::insert_row(&state.db, "Project", project.as_object().unwrap()).await.unwrap();
    TestApp { router: router(state.clone()), state, db_path }
}

/// A token as stored: `claims` NULL makes an older token of `scope`.
async fn token(app: &TestApp, scope: &str, claims: Option<Value>, channels: Option<Value>) -> String {
    let (raw, hash, last4) = generate_token();
    let now = Utc::now().naive_utc();
    sqlx::query(
        r#"INSERT INTO "AgentToken" (id, name, "tokenHash", "lastFour", scope, "expiresAt", "createdAt", claims, channels)
           VALUES ($1, 'rest-test', $2, $3, $4, $5, $6, $7, $8)"#,
    )
    .bind(db::new_id())
    .bind(hash)
    .bind(last4)
    .bind(scope)
    .bind(Stamp(now + TimeDelta::days(1)))
    .bind(Stamp(now))
    .bind(claims.map(|c| c.to_string()))
    .bind(channels.map(|c| c.to_string()))
    .execute(&app.state.db)
    .await
    .unwrap();
    format!("Bearer {raw}")
}

async fn api_token(app: &TestApp, claims: &[&str]) -> String {
    token(app, "claims", Some(json!(claims)), Some(json!(["api"]))).await
}

async fn call(app: &TestApp, auth: &str, method: &str, uri: &str, kind: &str, body: String, ip: u8) -> (StatusCode, Value) {
    let mut req = Request::builder().method(method).uri(uri).header("host", "localhost").header(header::AUTHORIZATION, auth);
    if !body.is_empty() {
        req = req.header(header::CONTENT_TYPE, kind);
    }
    let mut req = req.body(Body::from(body)).unwrap();
    req.extensions_mut().insert(ConnectInfo(SocketAddr::from(([10, 2, 2, ip], 5000))));
    let res = app.router.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

async fn send(app: &TestApp, auth: &str, method: &str, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
    call(app, auth, method, uri, "application/json", body.map_or_else(String::new, |b| b.to_string()), 1).await
}

async fn count(app: &TestApp, sql: impl Into<String>) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(sql.into())).fetch_one(&app.state.db).await.unwrap()
}

#[tokio::test]
async fn a_claim_opens_its_route_and_the_change_is_audited() {
    let app = test_app().await;
    let auth = api_token(&app, &["projects.list", "projects.create"]).await;

    let (status, body) = send(&app, &auth, "GET", "/api/projects", None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let new = json!({ "name": "Via REST", "year": "2026", "status": "Working", "projectType": "Web", "description": "d" });
    let (status, body) = send(&app, &auth, "POST", "/api/projects", Some(new)).await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    assert_eq!(count(&app, r#"SELECT count(*) FROM "AuditLog" WHERE details LIKE '%POST /api/projects via=api%'"#).await, 1);

    for (method, uri, claim) in [("DELETE", "/api/projects/p1", "projects.delete"), ("GET", "/api/projects/p1", "projects.read"), ("GET", "/api/blogs", "blogs.list")] {
        let (status, body) = send(&app, &auth, method, uri, None).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{method} {uri}: {body}");
        assert!(body["error"].as_str().unwrap().contains(claim), "{body}");
    }
    assert_eq!(count(&app, r#"SELECT count(*) FROM "Project" WHERE id = 'p1'"#).await, 1);
}

/// Even a token with every claim reaches nothing outside the catalog: no handler runs.
#[tokio::test]
async fn routes_outside_the_catalog_refuse_every_token() {
    let app = test_app().await;
    let every: Vec<&str> = CATALOG.iter().map(|e| e.claim).collect();
    let auth = api_token(&app, &every).await;
    for (i, (method, path, _, access, _)) in OTHER_ROUTES.iter().enumerate() {
        if *path == "/api/mcp" || *access == "public" {
            continue;
        }
        let concrete = path.replace("{id}", "x").replace("{filename}", "a.webp");
        assert!(find_entry(method, &concrete).is_none(), "{method} {path} also matches a catalog pattern");
        let (status, body) = call(&app, &auth, method, &concrete, "application/json", String::new(), i as u8).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{method} {path}: {body}");
    }
    let (status, _) = send(&app, &auth, "POST", "/api/admin/tokens", Some(json!({ "name": "more", "claims": every }))).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(count(&app, r#"SELECT count(*) FROM "AgentToken""#).await, 1);
    for uri in ["/api/projects/%70%31", "/api/projects/../admin/export", "/api//projects"] {
        let (status, body) = send(&app, &auth, "GET", uri, None).await;
        assert_eq!(status, StatusCode::FORBIDDEN, "{uri}: {body}");
    }
}

#[tokio::test]
async fn bodies_and_queries_are_checked_and_replies_redacted() {
    let app = test_app().await;
    let config = json!({ "id": "c", "data": { "siteTitle": "T", "n8nWebhookAuthKey": "hidden-key" }, "blogApiTokenHash": "h" });
    db::insert_row(&app.state.db, "Config", config.as_object().unwrap()).await.unwrap();
    let auth = api_token(&app, &["config.read", "config.update", "crons.logs.read", "projects.delete"]).await;

    let (status, body) = send(&app, &auth, "GET", "/api/config", None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(body["siteTitle"] == "T" && !body.to_string().contains("hidden-key"), "{body}");

    let (status, body) = send(&app, &auth, "PUT", "/api/config", Some(json!({ "blogApiTokenHash": "mine" }))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    let (status, body) = send(&app, &auth, "PUT", "/api/config", Some(json!({ "siteTitle": "New" }))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert!(!body.to_string().contains("hidden-key"), "{body}");

    for bad in ["not json", "[1]"] {
        let (status, _) = call(&app, &auth, "PUT", "/api/config", "text/plain", bad.into(), 1).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{bad}");
    }
    for query in ["search=x", "sear%63h=x"] {
        let (status, body) = send(&app, &auth, "GET", &format!("/api/admin/crons/logs?{query}"), None).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{query}: {body}");
    }
    let (status, _) = send(&app, &auth, "DELETE", "/api/projects/p1", Some(json!({ "extra": 1 }))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, body) = send(&app, &auth, "DELETE", "/api/projects/p1", None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
}

#[tokio::test]
async fn an_upload_streams_through_with_its_claim() {
    let app = test_app().await;
    let form = "--b\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a.txt\"\r\nContent-Type: text/plain\r\n\r\nhi\r\n--b--\r\n";
    let kind = "multipart/form-data; boundary=b";
    let none = api_token(&app, &["projects.list"]).await;
    let (status, _) = call(&app, &none, "POST", "/api/upload", kind, form.into(), 1).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let auth = api_token(&app, &["uploads.create"]).await;
    let (status, body) = call(&app, &auth, "POST", "/api/upload", "application/json", "{}".into(), 1).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    // The handler judges the file: reaching it shows the form arrived.
    let (status, body) = call(&app, &auth, "POST", "/api/upload", kind, form.into(), 1).await;
    assert!(status != StatusCode::FORBIDDEN && status != StatusCode::UNAUTHORIZED && body.to_string().to_lowercase().contains("type"), "{status} {body}");
}

#[tokio::test]
async fn channels_older_tokens_and_bad_tokens() {
    let app = test_app().await;
    let mcp_only = token(&app, "claims", Some(json!(["projects.list"])), Some(json!(["mcp"]))).await;
    let (status, _) = send(&app, &mcp_only, "GET", "/api/projects", None).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "an MCP token on REST");
    let api_only = api_token(&app, &["projects.list"]).await;
    let (status, _) = common::run_tool(&app.router, "10.2.3.1", &[("authorization", &api_only)], "search", "async () => 1").await;
    assert_eq!(status, StatusCode::FORBIDDEN, "an API token on MCP");

    // A token made before claims keeps its reach: MCP only.
    let old = token(&app, "write", None, None).await;
    let (status, _) = send(&app, &old, "GET", "/api/projects", None).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    let (status, body) = common::run_tool(&app.router, "10.2.3.2", &[("authorization", &old)], "execute",
        r#"async () => (await codemode.request({ method: "GET", path: "/api/projects" })).status"#).await;
    assert_eq!((status, body["result"].clone()), (StatusCode::OK, json!(200)), "{body}");

    for (i, bad) in ["Bearer aiyu_agent_nope", "bearer   aiyu_agent_000000000000000000000000000000000000000000000000"].into_iter().enumerate() {
        let (status, _) = call(&app, bad, "GET", "/api/projects", "application/json", String::new(), 100 + i as u8).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{bad}");
    }
    for _ in 0..30 {
        call(&app, "Bearer aiyu_agent_nope", "GET", "/api/projects", "application/json", String::new(), 200).await;
    }
    let (status, _) = call(&app, "Bearer aiyu_agent_nope", "GET", "/api/projects", "application/json", String::new(), 200).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test]
async fn the_legacy_blog_token_still_publishes() {
    let app = test_app().await;
    let blog = "blg_0123456789abcdef";
    let config = json!({ "id": "c", "data": {}, "blogApiTokenHash": hex::encode(Sha256::digest(blog.as_bytes())) });
    db::insert_row(&app.state.db, "Config", config.as_object().unwrap()).await.unwrap();
    let (status, body) = send(&app, &format!("Bearer {blog}"), "POST", "/api/blogs", Some(json!({ "title": "By automation", "content": "c" }))).await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    let (status, _) = send(&app, &format!("Bearer {blog}"), "DELETE", "/api/projects/p1", None).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

/// A client that sends its token everywhere can still fetch what anyone can.
#[tokio::test]
async fn public_routes_answer_a_token_as_they_answer_anyone() {
    let app = test_app().await;
    let auth = api_token(&app, &["projects.list"]).await;
    for (i, uri) in ["/api/uploads/missing.webp", "/api/favicon", "/api/global-search?q=a"].into_iter().enumerate() {
        let (with, _) = call(&app, &auth, "GET", uri, "application/json", String::new(), i as u8).await;
        let (without, _) = call(&app, "none", "GET", uri, "application/json", String::new(), 50 + i as u8).await;
        assert_eq!(with, without, "{uri}");
        assert_ne!(with, StatusCode::FORBIDDEN, "{uri}");
    }
}

/// A local HTTP server: `/away` redirects to another host name, `/same` to a path of its own, the rest answers 200.
async fn web_server(elsewhere: u16) -> (u16, Arc<AtomicUsize>) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let hits = Arc::new(AtomicUsize::new(0));
    let seen = hits.clone();
    tokio::spawn(async move {
        loop {
            let (mut socket, _) = listener.accept().await.unwrap();
            seen.fetch_add(1, Ordering::SeqCst);
            let mut buffer = [0u8; 4096];
            let read = socket.read(&mut buffer).await.unwrap_or(0);
            let request = String::from_utf8_lossy(&buffer[..read]);
            let location = match request.split_whitespace().nth(1) {
                Some("/away") => Some(format!("http://localhost:{elsewhere}/")),
                Some("/same") => Some("/ok".to_string()),
                _ => None,
            };
            let head = location.map_or_else(|| "200 OK".to_string(), |to| format!("302 Found\r\nLocation: {to}"));
            let _ = socket.write_all(format!("HTTP/1.1 {head}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes()).await;
        }
    });
    (port, hits)
}

/// A target as the admin saves it: private addresses included.
async fn admin_target(app: &TestApp, id: &str, url: &str) {
    let row = json!({ "id": id, "label": id, "url": url, "enabled": true });
    db::insert_row(&app.state.db, "UptimeTarget", row.as_object().unwrap()).await.unwrap();
}

#[tokio::test]
async fn tokens_cannot_point_the_server_at_private_addresses() {
    let app = test_app().await;
    let claims = ["health.targets.create", "apps.create", "apps.update"];
    let auth = api_token(&app, &claims).await;
    let app_body = |url: &str| json!({ "name": "N", "appType": "Web", "hostingProvider": "VPS", "description": "d", "hostedUrl": url });
    for url in ["http://127.0.0.1:9/", " http://localhost:9/ ", "http://169.254.169.254/latest", "http://[::1]/", "10.0.0.1"] {
        let (status, body) = send(&app, &auth, "POST", "/api/admin/health/targets", Some(json!({ "label": "x", "url": url }))).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{url}: {body}");
        let (status, body) = send(&app, &auth, "POST", "/api/deployments", Some(app_body(url))).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{url}: {body}");
        let (status, body) = send(&app, &auth, "PUT", "/api/deployments/x", Some(json!({ "hostedUrl": url }))).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{url}: {body}");        let platforms = json!({ "platforms": [{ "kind": "android", "url": "https://play.google.com/" }, { "kind": "web", "url": url }] });
        let (status, body) = send(&app, &auth, "PUT", "/api/deployments/x", Some(platforms)).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{url}: {body}");
    }
    let (status, body) = send(&app, &auth, "PUT", "/api/deployments/x", Some(json!({ "platforms": "http://127.0.0.1/" }))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    // Only a string is an address: the handler would turn anything else into one.
    let (status, body) = send(&app, &auth, "POST", "/api/admin/health/targets", Some(json!({ "url": ["http://127.0.0.1/"] }))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");

    let mcp = token(&app, "claims", Some(json!(claims)), Some(json!(["mcp"]))).await;
    let (_, body) = common::run_tool(&app.router, "10.2.3.3", &[("authorization", &mcp)], "execute",
        r#"async () => { try { await codemode.request({ method: "POST", path: "/api/admin/health/targets", body: { url: "http://127.0.0.1/" } }); return "sent" } catch (e) { return e.message } }"#).await;
    assert!(body["result"].as_str().unwrap().contains("public"), "{body}");
    assert_eq!(count(&app, r#"SELECT count(*) FROM "UptimeTarget""#).await, 0);
    assert_eq!(count(&app, r#"SELECT count(*) FROM "Deployment""#).await, 0);

    let (status, body) = send(&app, &auth, "POST", "/api/admin/health/targets", Some(json!({ "url": "http://93.184.216.34/" }))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let (status, body) = send(&app, &auth, "POST", "/api/deployments", Some(app_body(""))).await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
}

#[tokio::test]
async fn uptime_checks_follow_redirects_only_within_a_host() {
    let app = test_app().await;
    let (other, other_hits) = web_server(0).await;
    let (port, _) = web_server(other).await;
    admin_target(&app, "away", &format!("http://127.0.0.1:{port}/away")).await;
    admin_target(&app, "same", &format!("http://127.0.0.1:{port}/same")).await;
    let auth = api_token(&app, &["health.uptime.run"]).await;
    let (status, body) = send(&app, &auth, "POST", "/api/admin/health/uptime/check", None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    let code = async |label: &str| {
        count(&app, format!(r#"SELECT "statusCode" FROM "UptimeCheck" WHERE label = '{label}'"#)).await
    };
    assert_eq!((code("away").await, code("same").await), (302, 200), "{body}");
    assert_eq!(other_hits.load(Ordering::SeqCst), 0);
}

/// A client that hangs up mid-request cannot keep its change out of the audit log.
#[tokio::test]
async fn a_dropped_request_is_still_audited() {
    let app = test_app().await;
    let silent = TcpListener::bind("127.0.0.1:0").await.unwrap();
    admin_target(&app, "slow", &format!("http://127.0.0.1:{}/", silent.local_addr().unwrap().port())).await;
    let auth = api_token(&app, &["health.uptime.run"]).await;
    let mut req = Request::builder().method("POST").uri("/api/admin/health/uptime/check").header("host", "localhost")
        .header(header::AUTHORIZATION, &auth).body(Body::empty()).unwrap();
    req.extensions_mut().insert(ConnectInfo(SocketAddr::from(([10, 2, 2, 1], 5000))));
    let request = tokio::spawn(app.router.clone().oneshot(req));
    // The handler is running once it has connected.
    let _held = tokio::time::timeout(Duration::from_secs(5), silent.accept()).await.unwrap().unwrap();
    request.abort();
    assert!(request.await.unwrap_err().is_cancelled());
    assert_eq!(count(&app, r#"SELECT count(*) FROM "AuditLog" WHERE details LIKE '%uptime/check via=api%'"#).await, 1);
}

#[tokio::test]
async fn rest_requests_are_capped_per_token() {
    let app = test_app().await;
    let auth = api_token(&app, &["projects.list"]).await;
    for i in 0..120 {
        let (status, body) = send(&app, &auth, "GET", "/api/projects", None).await;
        assert_eq!(status, StatusCode::OK, "{i}: {body}");
    }
    // The cap follows the token, not the address.
    let (status, _) = call(&app, &auth, "GET", "/api/projects", "application/json", String::new(), 2).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
    let other = api_token(&app, &["projects.list"]).await;
    let (status, _) = send(&app, &other, "GET", "/api/projects", None).await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn an_address_over_the_failure_limit_is_refused_before_the_token_is_looked_up() {
    let app = test_app().await;
    let auth = api_token(&app, &["projects.list"]).await;
    for _ in 0..30 {
        call(&app, "Bearer aiyu_agent_nope", "GET", "/api/projects", "application/json", String::new(), 210).await;
    }
    let (status, _) = call(&app, &auth, "GET", "/api/projects", "application/json", String::new(), 210).await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(count(&app, r#"SELECT count(*) FROM "AgentToken" WHERE "lastUsedAt" IS NOT NULL"#).await, 0);
    let (status, _) = call(&app, &auth, "GET", "/api/projects", "application/json", String::new(), 211).await;
    assert_eq!(status, StatusCode::OK);
}

#[tokio::test]
async fn revoked_and_expired_tokens_are_refused() {
    let app = test_app().await;
    for column in ["revokedAt", "expiresAt"] {
        let auth = api_token(&app, &["projects.list"]).await;
        let (status, _) = send(&app, &auth, "GET", "/api/projects", None).await;
        assert_eq!(status, StatusCode::OK);
        sqlx::query(sqlx::AssertSqlSafe(format!(r#"UPDATE "AgentToken" SET "{column}" = $1"#)))
            .bind(Stamp(Utc::now().naive_utc() - TimeDelta::seconds(1)))
            .execute(&app.state.db)
            .await
            .unwrap();
        let (status, body) = send(&app, &auth, "GET", "/api/projects", None).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{column}: {body}");
    }
}

/// Plants a `LEAK-` marker wherever a secret is stored, then reads everything a token holding every claim can.
#[tokio::test]
async fn no_route_returns_a_stored_secret() {
    let app = test_app().await;
    let far = "2999-01-01T00:00:00.000";
    let account = app.state.cipher.encrypt(r#"{"client_email":"bot@example.com","private_key":"LEAK-google-key"}"#).unwrap();
    // Sealed columns hold text that does not decrypt, so no handler calls an outside service with it.
    let rows = [
        ("Config", json!({
            "id": "config1",
            "data": {
                "gdriveConfig": { "clientSecret": "LEAK-gdrive-secret", "refreshToken": "LEAK-gdrive-refresh" },
                "ai": { "gatewayApiKey": "LEAK-gateway-key", "providers": [{ "id": "p", "name": "n", "type": "openai", "apiKey": "LEAK-provider-key" }] },
                "n8nWebhookUrl": "https://n8n.invalid/LEAK-n8n-url",
                "n8nWebhookAuthKey": "LEAK-n8n-key",
            },
            "encryptedGithubToken": "LEAK-github-token", "encryptedGithubWebhookSecret": "LEAK-webhook-secret",
            "encryptedGeminiApiKey": "LEAK-gemini", "encryptedGroqApiKey": "LEAK-groq", "encryptedOpenRouterApiKey": "LEAK-openrouter",
            "blogApiTokenHash": "LEAK-blog-hash",
        })),
        ("NotificationConfig", json!({
            "id": "n1",
            "data": {
                "enabled": false,
                "ntfy": { "enabled": false, "serverUrl": "https://LEAK-ntfy-server.invalid", "topic": "LEAK-ntfy-topic", "token": "LEAK-ntfy-token" },
                "telegram": { "enabled": false, "botToken": "LEAK-bot-token", "chatId": "1" },
                "discord": { "enabled": false, "webhookUrl": "https://discord.invalid/LEAK-discord" },
            },
        })),
        ("Cron", json!({
            "id": "cron1", "name": "job", "type": "custom", "schedule": "0 0 * * *", "enabled": false, "action": "prune_sessions",
            "webhookUrl": "https://hook.invalid/LEAK-cron-url", "webhookHeaders": [{ "key": "authorization", "value": "LEAK-cron-header" }],
            "webhookBody": "LEAK-cron-body", "webhookEnv": [{ "key": "A", "value": "LEAK-cron-env" }], "lastRunLog": "LEAK-cron-log",
        })),
        ("CronEnv", json!({ "id": "env1", "data": { "env": [{ "key": "A", "value": "LEAK-global-env" }] } })),
        ("CronLog", json!({ "id": "log1", "cronId": "cron1", "cronName": "job", "action": "webhook", "status": "success", "url": "https://hook.invalid/LEAK-log-url", "log": "LEAK-log-text", "ranAt": far })),
        ("SeoConfig", json!({ "id": "seo1", "data": {}, "encryptedGoogleServiceAccount": account })),
        ("McpConfig", json!({ "id": "mcp1", "data": {}, "mcpTokenHash": "LEAK-mcp-hash" })),
        ("Session", json!({ "id": "s1", "jti": "LEAK-session-jti", "label": "laptop", "lastSeenAt": far, "expiresAt": far })),
        ("AgentToken", json!({ "id": "t1", "name": "other", "tokenHash": "LEAK-token-hash", "lastFour": "abcd", "scope": "read", "expiresAt": far })),
    ];
    for (table, row) in rows {
        db::insert_row(&app.state.db, table, row.as_object().unwrap()).await.unwrap();
    }
    let claims: Vec<&str> = CATALOG.iter().map(|e| e.claim).collect();
    let auth = api_token(&app, &claims).await;

    // Every read, and the writes that answer with the stored record.
    let writes = [("PUT", "/api/config", json!({ "siteTitle": "x" })), ("PUT", "/api/admin/crons/cron1", json!({ "enabled": false }))];
    let reads = CATALOG.iter().filter(|e| e.method == "GET").map(|e| ("GET", e.path.replace("{id}", "cron1"), None));
    let mut leaks = Vec::new();
    for (index, (method, uri, body)) in reads.chain(writes.map(|(m, u, b)| (m, u.to_string(), Some(b)))).enumerate() {
        // A new address now and then keeps clear of the per-address limits.
        let body = body.map_or_else(String::new, |b: Value| b.to_string());
        let (status, reply) = call(&app, &auth, method, &uri, "application/json", body, (index / 20) as u8 + 20).await;
        assert_ne!(status, StatusCode::TOO_MANY_REQUESTS, "{uri}");
        let text = reply.to_string();
        for marker in text.split("LEAK-").skip(1) {
            let name: String = marker.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '-').collect();
            leaks.push(format!("{method} {uri}: LEAK-{name}"));
        }
    }
    assert!(leaks.is_empty(), "{leaks:#?}");
}
