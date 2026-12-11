//! Links between Projects, Apps, Legal apps and GitHub repositories.

use aiyu_server::{
    AppState,
    config::{Config, parse_trusted},
    db::{self, Stamp},
    router,
    session::Claims,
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
use std::{net::SocketAddr, path::PathBuf};
use tower::ServiceExt;

struct TestApp {
    router: Router,
    state: AppState,
    cookie: String,
    db_path: PathBuf,
}

impl Drop for TestApp {
    fn drop(&mut self) {
        for suffix in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{}{suffix}", self.db_path.display()));
        }
    }
}

async fn insert(state: &AppState, table: &str, row: Value) {
    db::insert_row(&state.db, table, row.as_object().unwrap()).await.unwrap();
}

async fn test_app() -> TestApp {
    let id = db::new_id();
    let db_path = std::env::temp_dir().join(format!("aiyu-linking-{id}.db"));
    let mut state = AppState::new(Config {
        listen: "127.0.0.1:0".parse().unwrap(),
        jwt_secret: "test-jwt-secret-for-linking".into(),
        trusted_proxies: parse_trusted("").unwrap(),
        uploads_dir: std::env::temp_dir().join(format!("aiyu-linking-up-{id}")),
        public_dir: "/nonexistent".into(),
        database_path: db_path.clone(),
        web_dir: PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../web/dist"),
    })
    .await
    .unwrap();
    state.db = db::connect(&db_path, true);
    db::migrate(&state.db).await.unwrap();

    let now = Utc::now().naive_utc();
    sqlx::query(
        r#"INSERT INTO "Session" (id, jti, label, "ipAddress", "userAgent", "lastSeenAt", "expiresAt", "createdAt")
           VALUES ('s', 'jti', 'test', '127.0.0.1', 'test', $1, $2, $1)"#,
    )
    .bind(Stamp(now))
    .bind(Stamp(now + TimeDelta::hours(1)))
    .execute(&state.db)
    .await
    .unwrap();
    let token = state
        .sessions
        .sign(&Claims {
            user: json!({ "username": "admin" }),
            jti: Some("jti".into()),
            expires: None,
            iat: None,
            exp: (Utc::now() + TimeDelta::hours(1)).timestamp() as u64,
        })
        .unwrap();

    TestApp { router: router(state.clone()), state, cookie: format!("session={token}"), db_path }
}

async fn send(app: &TestApp, signed_in: bool, method: &str, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
    let mut req = Request::builder().method(method).uri(uri).header("host", "localhost").header(header::CONTENT_TYPE, "application/json");
    if signed_in {
        req = req.header(header::COOKIE, &app.cookie);
    }
    let mut req = req.body(body.map_or_else(Body::empty, |b| Body::from(b.to_string()))).unwrap();
    req.extensions_mut().insert(ConnectInfo::<SocketAddr>("127.0.0.1:5555".parse().unwrap()));
    let res = app.router.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

fn project(id: &str) -> Value {
    json!({ "id": id, "name": id, "slug": id, "year": "2026", "status": "Working", "projectType": "Web", "description": "d" })
}

fn deployment(id: &str, project_id: &str) -> Value {
    json!({ "id": id, "name": id, "slug": id, "appType": "Web", "hostingProvider": "VPS", "description": "d", "projectId": project_id })
}

async fn link_of(app: &TestApp, table: &str, column: &str, id: &str) -> Option<String> {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(r#"SELECT "{column}" FROM "{table}" WHERE id = $1"#))).bind(id).fetch_one(&app.state.db).await.unwrap()
}

#[tokio::test]
async fn deleting_a_project_or_app_unlinks_what_pointed_at_it() {
    let app = test_app().await;
    insert(&app.state, "Project", project("p1")).await;
    insert(&app.state, "Project", project("p2")).await;
    insert(&app.state, "Deployment", deployment("d1", "p1")).await;
    insert(&app.state, "Deployment", deployment("d2", "p2")).await;
    insert(&app.state, "LegalApp", json!({ "id": "l1", "name": "l1", "slug": "l1", "deploymentId": "d1" })).await;

    let (status, _) = send(&app, true, "DELETE", "/api/projects/p1", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(link_of(&app, "Deployment", "projectId", "d1").await, None);
    assert_eq!(link_of(&app, "Deployment", "projectId", "d2").await.as_deref(), Some("p2"));

    let (status, _) = send(&app, true, "DELETE", "/api/deployments/d1", None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(link_of(&app, "LegalApp", "deploymentId", "l1").await, None);

    let (status, _) = send(&app, true, "DELETE", "/api/projects/missing", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn the_migration_clears_links_that_were_already_stale() {
    let app = test_app().await;
    insert(&app.state, "Project", project("p1")).await;
    insert(&app.state, "Deployment", deployment("good", "p1")).await;
    insert(&app.state, "Deployment", deployment("stale", "gone")).await;
    insert(&app.state, "LegalApp", json!({ "id": "l1", "name": "l1", "slug": "l1", "deploymentId": "gone" })).await;

    sqlx::raw_sql(include_str!("../migrations/0003_clear_stale_links.sql")).execute(&app.state.db).await.unwrap();

    assert_eq!(link_of(&app, "Deployment", "projectId", "good").await.as_deref(), Some("p1"));
    assert_eq!(link_of(&app, "Deployment", "projectId", "stale").await, None);
    assert_eq!(link_of(&app, "LegalApp", "deploymentId", "l1").await, None);
}

#[tokio::test]
async fn a_repository_name_is_matched_without_case() {
    let app = test_app().await;
    let mut row = project("p1");
    row["source"] = "github".into();
    row["repoFullName"] = "Me/Repo".into();
    insert(&app.state, "Project", row).await;

    let found = aiyu_server::github_sync::linked_project(&app.state, "me/repo").await.unwrap();
    assert_eq!(found["_id"], "p1");
    assert!(aiyu_server::github_sync::linked_project(&app.state, "me/rep_").await.unwrap().is_null());
}

#[tokio::test]
async fn linking_a_repository_is_refused_when_it_should_be() {
    let app = test_app().await;
    insert(&app.state, "Project", project("manual")).await;
    let mut taken = project("taken");
    taken["source"] = "github".into();
    taken["repoFullName"] = "Me/Taken".into();
    insert(&app.state, "Project", taken).await;

    let link = "/api/projects/manual/github";
    for method in ["POST", "DELETE"] {
        let (status, _) = send(&app, false, method, link, Some(json!({ "repo": "me/x" }))).await;
        assert_eq!(status, StatusCode::UNAUTHORIZED, "{method} needs a session");
    }
    let (status, body) = send(&app, true, "POST", link, Some(json!({ "repo": "me/x" }))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST, "no username yet: {body}");

    insert(&app.state, "GitHub", json!({ "id": "g", "data": { "username": "Me", "hiddenRepos": ["secret"] } })).await;
    for (repo, expected) in [
        ("", StatusCode::BAD_REQUEST),
        ("other/x", StatusCode::BAD_REQUEST),
        ("me/x/../../y", StatusCode::BAD_REQUEST),
        ("me/secret", StatusCode::BAD_REQUEST),
        ("me/taken", StatusCode::CONFLICT),
    ] {
        let (status, body) = send(&app, true, "POST", link, Some(json!({ "repo": repo }))).await;
        assert_eq!(status, expected, "{repo}: {body}");
    }
    let (status, _) = send(&app, true, "POST", "/api/projects/taken/github", Some(json!({ "repo": "me/another" }))).await;
    assert_eq!(status, StatusCode::CONFLICT, "already linked elsewhere");
    let (status, _) = send(&app, true, "POST", "/api/projects/none/github", Some(json!({ "repo": "me/x" }))).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(link_of(&app, "Project", "repoFullName", "manual").await, None);
}

#[tokio::test]
async fn unlinking_keeps_the_content_and_drops_the_sync_state() {
    let app = test_app().await;
    let mut row = project("p1");
    row["source"] = "github".into();
    row["repoFullName"] = "Me/Repo".into();
    row["readme"] = "# kept".into();
    row["pinnedFields"] = json!(["name"]);
    insert(&app.state, "Project", row).await;

    let (status, body) = send(&app, true, "DELETE", "/api/projects/p1/github", None).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["data"]["source"], "manual");
    assert_eq!(body["data"]["readme"], "# kept");
    assert_eq!(body["data"]["pinnedFields"], json!([]));
    assert_eq!(link_of(&app, "Project", "repoFullName", "p1").await, None);
}

#[tokio::test]
async fn linking_the_same_repository_again_changes_nothing() {
    let app = test_app().await;
    insert(&app.state, "GitHub", json!({ "id": "g", "data": { "username": "Me" } })).await;
    let mut row = project("p1");
    row["source"] = "github".into();
    row["repoFullName"] = "Me/Repo".into();
    insert(&app.state, "Project", row).await;

    let (status, body) = send(&app, true, "POST", "/api/projects/p1/github", Some(json!({ "repo": "me/repo" }))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["data"]["repoFullName"], "Me/Repo");
    assert!(body["data"]["pinnedFields"].as_array().is_none_or(Vec::is_empty), "{body}");
}

#[tokio::test]
async fn hidden_entries_leave_the_public_lists_but_stay_in_the_admin() {
    let app = test_app().await;
    insert(&app.state, "Project", project("shown")).await;
    insert(&app.state, "Project", project("hidden")).await;
    insert(&app.state, "Gallery", json!({ "id": "g1", "src": "/a.webp", "description": "a", "width": 1, "height": 1 })).await;

    let (status, _) = send(&app, true, "PUT", "/api/projects/hidden", Some(json!({ "isHidden": true }))).await;
    assert_eq!(status, StatusCode::OK);
    let (_, row) = send(&app, true, "PUT", "/api/gallery", Some(json!({ "id": "g1", "update": { "isHidden": true } }))).await;
    assert_eq!(row["data"]["isHidden"], true);

    let names = |v: &Value| v.as_array().unwrap().iter().map(|p| p["_id"].as_str().unwrap().to_string()).collect::<Vec<_>>();
    let (_, public) = send(&app, false, "GET", "/api/projects", None).await;
    assert_eq!(names(&public), ["shown"]);
    // `all=true` only counts for a signed-in admin.
    let (_, sneaky) = send(&app, false, "GET", "/api/projects?all=true", None).await;
    assert_eq!(names(&sneaky), ["shown"]);
    let (_, admin) = send(&app, true, "GET", "/api/projects?all=true", None).await;
    assert_eq!(names(&admin).len(), 2);

    // "hidden-2" would otherwise catch old "hidden" links as a rename.
    insert(&app.state, "Project", project("hidden-2")).await;
    let (status, _) = send(&app, false, "GET", "/projects/hidden", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = send(&app, false, "GET", "/api/projects/hidden", None).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, row) = send(&app, true, "GET", "/api/projects/hidden", None).await;
    assert_eq!((status, row["name"].as_str()), (StatusCode::OK, Some("hidden")));
    // Editing other fields leaves the flag alone.
    let (_, row) = send(&app, true, "PUT", "/api/projects/hidden", Some(json!({ "name": "renamed" }))).await;
    assert_eq!(row["isHidden"], true);

    let (_, public) = send(&app, false, "GET", "/api/gallery", None).await;
    assert_eq!(public["data"].as_array().unwrap().len(), 0);
    let (_, admin) = send(&app, true, "GET", "/api/gallery?all=true", None).await;
    assert_eq!(admin["data"].as_array().unwrap().len(), 1);
}
