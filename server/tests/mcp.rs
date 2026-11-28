//! Code Mode over MCP (`/api/mcp`), through the real router.

use aiyu_server::{
    AppState,
    codemode::{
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
    http::{HeaderMap, Request, StatusCode, header},
};
use chrono::{TimeDelta, Utc};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::{net::SocketAddr, path::PathBuf, time::Duration};
use tower::ServiceExt;

struct TestApp {
    router: Router,
    state: AppState,
    auth: String,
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
    let db_path = std::env::temp_dir().join(format!("aiyu-mcp-{id}.db"));
    let mut state = AppState::new(Config {
        listen: "127.0.0.1:0".parse().unwrap(),
        jwt_secret: "test-jwt-secret-for-mcp".into(),
        trusted_proxies: parse_trusted("").unwrap(),
        uploads_dir: std::env::temp_dir().join(format!("aiyu-mcp-up-{id}")),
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

    let (raw, hash, last4) = generate_token();
    let now = Utc::now().naive_utc();
    sqlx::query(
        r#"INSERT INTO "AgentToken" (id, name, "tokenHash", "lastFour", scope, "expiresAt", "createdAt", permissions)
           VALUES ('t', 'mcp', $1, $2, 'custom', $3, $4, '{"Projects":"write","Home":"read"}')"#,
    )
    .bind(hash)
    .bind(last4)
    .bind(Stamp(now + TimeDelta::days(1)))
    .bind(Stamp(now))
    .execute(&state.db)
    .await
    .unwrap();

    TestApp { router: router(state.clone()), state, auth: format!("Bearer {raw}"), db_path }
}

/// One JSON-RPC message as a client sends it: a public host name, no session.
async fn rpc(app: &TestApp, auth: Option<&str>, extra: &[(&str, &str)], message: Value) -> (StatusCode, HeaderMap, Value) {
    let mut req = Request::builder()
        .method("POST")
        .uri("/api/mcp")
        .header(header::HOST, "portfolio.example")
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::ACCEPT, "application/json, text/event-stream");
    if let Some(auth) = auth {
        req = req.header(header::AUTHORIZATION, auth);
    }
    for (name, value) in extra {
        req = req.header(*name, *value);
    }
    let mut req = req.body(Body::from(message.to_string())).unwrap();
    req.extensions_mut().insert(ConnectInfo::<SocketAddr>("127.0.0.1:5555".parse().unwrap()));
    let res = app.router.clone().oneshot(req).await.unwrap();
    let (status, headers) = (res.status(), res.headers().clone());
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    let body = serde_json::from_slice(&bytes).unwrap_or_else(|_| Value::String(String::from_utf8_lossy(&bytes).into_owned()));
    (status, headers, body)
}

async fn call(app: &TestApp, tool: &str, code: &str) -> Value {
    let message = json!({ "jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": { "name": tool, "arguments": { "code": code } } });
    let (status, _, body) = rpc(app, Some(&app.auth), &[("mcp-protocol-version", "2025-06-18")], message).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body
}

fn initialize() -> Value {
    json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
        "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "test", "version": "1" } } })
}

#[tokio::test]
async fn a_request_without_a_valid_token_is_refused() {
    let app = test_app().await;
    for auth in [None, Some("Bearer aiyu_agent_000000000000000000000000000000000000000000000000")] {
        let (status, headers, _) = rpc(&app, auth, &[], initialize()).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
        assert!(headers[header::WWW_AUTHENTICATE].to_str().unwrap().starts_with("Bearer"));
    }
    let (status, _, _) = rpc(&app, Some(&app.auth), &[("origin", "https://evil.example")], initialize()).await;
    assert_eq!(status, StatusCode::FORBIDDEN, "a foreign browser origin");
}

#[tokio::test]
async fn a_client_connects_and_sees_two_tools() {
    let app = test_app().await;
    let (status, headers, body) = rpc(&app, Some(&app.auth), &[], initialize()).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["result"]["serverInfo"]["name"], "aiyu-codemode", "{body}");
    assert!(body["result"]["capabilities"]["tools"].is_object() && body["result"]["instructions"].as_str().unwrap().contains("search"));
    assert!(headers.get("mcp-session-id").is_none(), "stateless");

    let version = [("mcp-protocol-version", "2025-06-18")];
    let (status, _, _) = rpc(&app, Some(&app.auth), &version, json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await;
    assert_eq!(status, StatusCode::ACCEPTED);
    let (_, _, body) = rpc(&app, Some(&app.auth), &version, json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" })).await;
    let names: Vec<&str> = body["result"]["tools"].as_array().unwrap().iter().filter_map(|t| t["name"].as_str()).collect();
    assert_eq!(names, ["search", "execute"], "{body}");
}

#[tokio::test]
async fn tools_run_with_the_tokens_grants() {
    let app = test_app().await;

    let found = call(&app, "search", "async () => Object.keys(codemode.spec().paths)").await;
    let text = found["result"]["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("/api/projects") && !text.contains("/api/blogs"), "{text}");

    let made = call(
        &app,
        "execute",
        r#"async () => (await codemode.request({ method: "POST", path: "/api/projects",
            body: { name: "Via MCP", year: "2026", status: "Working", projectType: "Web", description: "d" } })).status"#,
    )
    .await;
    assert_ne!(made["result"]["isError"], json!(true), "{made}");
    assert!(made["result"]["content"][0]["text"].as_str().unwrap().contains("201"), "{made}");
    let stored: i64 = sqlx::query_scalar(r#"SELECT count(*) FROM "Project" WHERE name = 'Via MCP'"#).fetch_one(&app.state.db).await.unwrap();
    let audited: i64 = sqlx::query_scalar(r#"SELECT count(*) FROM "AuditLog" WHERE action = 'CODEMODE_WRITE'"#).fetch_one(&app.state.db).await.unwrap();
    assert_eq!((stored, audited), (1, 1));

    for (code, why) in [
        (r#"async () => codemode.request({ method: "PUT", path: "/api/home", body: { name: "x" } })"#, "lacks the claim home.update"),
        (r#"async () => codemode.request({ method: "POST", path: "/api/mcp" })"#, "cannot target /api/mcp"),
        ("   ", "non-empty"),
    ] {
        let refused = call(&app, "execute", code).await;
        assert_eq!(refused["result"]["isError"], json!(true), "{refused}");
        assert!(refused["result"]["content"][0]["text"].as_str().unwrap().contains(why), "{refused}");
    }

    let unknown = call(&app, "delete_everything", "async () => 1").await;
    assert!(unknown["error"]["message"].as_str().unwrap().contains("unknown tool"), "{unknown}");
}
