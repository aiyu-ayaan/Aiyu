//! The example request bodies of the API reference: complete, allowed, and accepted by the real handlers.

use aiyu_server::{
    AppState,
    codemode::{
        catalog::{CATALOG, OTHER_ROUTES},
        examples::{EXAMPLES, Example, FORMS, OTHER_EXAMPLES},
    },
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
use std::{collections::BTreeSet, net::SocketAddr, path::PathBuf};
use tower::ServiceExt;

/// These call another service (GitHub, Google, an AI provider, a LaTeX compiler), so they are not sent.
const EXTERNAL: [&str; 11] = [
    "/api/projects/{id}/github", "/api/github/sync", "/api/admin/seo/crawl", "/api/admin/seo/index", "/api/admin/seo/fix",
    "/api/admin/ai/text", "/api/admin/ai/models", "/api/admin/ai/validate-provider", "/api/admin/health/analyze",
    "/api/admin/resume/compile", "/api/admin/notifications/test",
];
const DRIVE: [&str; 2] = ["/api/admin/gdrive/restore", "/api/admin/gdrive/delete"];

fn body_of(example: &Example) -> Value {
    serde_json::from_str(example.body).unwrap_or_else(|e| panic!("{} {}: {e}", example.method, example.path))
}

#[test]
fn every_route_with_a_body_has_examples_covering_its_fields() {
    for entry in CATALOG.iter().filter(|e| !e.allowed_body_fields.is_empty()) {
        let mut shown = BTreeSet::new();
        for example in EXAMPLES.iter().filter(|x| x.method == entry.method && x.path == entry.path) {
            let body = body_of(example);
            for key in body.as_object().expect("an object").keys() {
                assert!(entry.allowed_body_fields.contains(&key.as_str()), "{} {}: `{key}` is not allowed", entry.method, entry.path);
                shown.insert(key.clone());
            }
            for field in example.required {
                assert!(body.get(field).is_some(), "{} {}: required `{field}` missing", entry.method, entry.path);
            }
        }
        let missing: Vec<&&str> = entry.allowed_body_fields.iter().filter(|f| !shown.contains(**f)).collect();
        assert!(missing.is_empty(), "{} {}: no example shows {missing:?}", entry.method, entry.path);
    }
    for example in EXAMPLES {
        assert!(CATALOG.iter().any(|e| e.method == example.method && e.path == example.path && !e.allowed_body_fields.is_empty()), "stray {} {}", example.method, example.path);
    }
    let listed = |method: &str, path: &str| OTHER_ROUTES.iter().any(|r| r.0 == method && r.1 == path);
    for example in OTHER_EXAMPLES {
        body_of(example);
        assert!(listed(example.method, example.path), "stray {} {}", example.method, example.path);
    }
    for form in FORMS {
        assert!(listed(form.0, form.1) || CATALOG.iter().any(|e| e.method == form.0 && e.path == form.1), "stray form {}", form.1);
    }
}

struct TestApp {
    router: Router,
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

/// A site with one row of everything an example refers to.
async fn test_app() -> TestApp {
    let id = db::new_id();
    let db_path = std::env::temp_dir().join(format!("aiyu-examples-{id}.db"));
    let mut state = AppState::new(Config {
        listen: "127.0.0.1:0".parse().unwrap(),
        jwt_secret: "test-jwt-secret-for-examples".into(),
        trusted_proxies: parse_trusted("").unwrap(),
        uploads_dir: std::env::temp_dir().join(format!("aiyu-examples-up-{id}")),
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
    for (table, row) in [
        ("Project", json!({ "id": "projectId", "name": "A", "slug": "a", "year": "2026", "status": "Working", "projectType": "Web", "description": "d" })),
        ("Project", json!({ "id": "otherProjectId", "name": "B", "slug": "b", "year": "2026", "status": "Working", "projectType": "Web", "description": "d" })),
        ("Deployment", json!({ "id": "appId", "name": "A", "slug": "a", "appType": "Web", "hostingProvider": "VPS", "description": "d" })),
        ("Deployment", json!({ "id": "otherAppId", "name": "B", "slug": "b", "appType": "Web", "hostingProvider": "VPS", "description": "d" })),
        ("LegalApp", json!({ "id": "legalAppId", "name": "L", "slug": "seeded-legal" })),
        ("LegalDocument", json!({ "id": "documentId", "appId": "legalAppId", "kind": "custom", "title": "Seeded", "slug": "seeded", "content": "c" })),
        ("Blog", json!({ "id": "blogId", "title": "Seeded", "slug": "seeded", "content": "c", "date": "2026-01-01" })),
        ("Gallery", json!({ "id": "galleryId", "src": "/api/uploads/a.webp", "description": "a", "width": 1, "height": 1 })),
        ("AiSkillCategory", json!({ "id": "categoryId", "label": "C" })),
        ("AiSkill", json!({ "id": "skillId", "categoryId": "categoryId", "name": "S" })),
        ("AiRecommendation", json!({ "id": "recId", "name": "R" })),
        ("AiCredit", json!({ "id": "creditId", "name": "C" })),
        ("AiPrompt", json!({ "id": "promptId", "title": "P", "prompt": "p" })),
        ("Social", json!({ "id": "socialId", "name": "S", "url": "https://example.org", "iconName": "FaGlobe" })),
        ("Theme", json!({ "id": "themeId", "name": "Seeded", "slug": "seeded", "variants": { "light": {}, "dark": {} } })),
        ("Cron", json!({ "id": "cronId", "name": "J", "type": "user", "schedule": "0 * * * *", "enabled": false, "action": "webhook", "webhookUrl": "https://example.org" })),
    ] {
        db::insert_row(&state.db, table, row.as_object().unwrap()).await.unwrap_or_else(|e| panic!("{table}: {e}"));
    }
    let token = state
        .sessions
        .sign(&Claims { user: json!({ "username": "admin" }), jti: Some("jti".into()), expires: None, iat: None, exp: (Utc::now() + TimeDelta::hours(1)).timestamp() as u64 })
        .unwrap();
    TestApp { router: router(state), cookie: format!("session={token}"), db_path }
}

/// The path and body with ids of seeded rows in place of the placeholders.
fn fill(example: &Example, body: &Value) -> (String, String) {
    let id = match example.path {
        p if p.starts_with("/api/projects/") => "projectId",
        p if p.starts_with("/api/deployments/") => "appId",
        p if p.starts_with("/api/legal/apps/") => "legalAppId",
        p if p.starts_with("/api/legal/documents/") => "documentId",
        p if p.starts_with("/api/blogs/") => "blogId",
        p if p.starts_with("/api/ai/skills/categories/") => "categoryId",
        p if p.starts_with("/api/ai/skills/items/") => "skillId",
        p if p.starts_with("/api/ai/recommendations/") => "recId",
        p if p.starts_with("/api/ai/credits/") => "creditId",
        p if p.starts_with("/api/ai/prompts/") => "promptId",
        p if p.starts_with("/api/socials/") => "socialId",
        p if p.starts_with("/api/themes/") => "themeId",
        _ => "cronId",
    };
    let mut text = body.to_string().replace("<themeSlug>", "seeded");
    for name in ["projectId", "otherProjectId", "appId", "otherAppId", "galleryId", "categoryId", "blogId"] {
        text = text.replace(&format!("<{name}>"), name);
    }
    (example.path.replace("{id}", id), text)
}

async fn send(app: &TestApp, method: &str, path: &str, body: String, ip: u8) -> (StatusCode, String) {
    let mut req = Request::builder()
        .method(method)
        .uri(path)
        .header("host", "localhost")
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::COOKIE, &app.cookie)
        .body(Body::from(body))
        .unwrap();
    req.extensions_mut().insert(ConnectInfo(SocketAddr::from(([10, 1, 1, ip], 5000))));
    let res = app.router.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (status, String::from_utf8_lossy(&bytes).into_owned())
}

fn runnable() -> impl Iterator<Item = &'static Example> {
    EXAMPLES.iter().chain(OTHER_EXAMPLES).filter(|e| !EXTERNAL.contains(&e.path) && !DRIVE.contains(&e.path))
}

#[tokio::test]
async fn the_real_handlers_accept_every_example() {
    let mut failures = vec![];
    for (i, example) in runnable().enumerate() {
        // A fresh site for each, so examples with the same name or slug do not collide.
        let app = test_app().await;
        let (path, body) = fill(example, &body_of(example));
        let (status, reply) = send(&app, example.method, &path, body, i as u8).await;
        if !status.is_success() || reply.contains(r#""success":false"#) {
            failures.push(format!("{} {} -> {status} {reply}", example.method, example.path));
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

#[tokio::test]
async fn a_field_marked_required_really_is() {
    let mut failures = vec![];
    for (i, example) in runnable().enumerate() {
        for field in example.required {
            let app = test_app().await;
            let mut body = body_of(example);
            body.as_object_mut().unwrap().remove(*field);
            let (path, body) = fill(example, &body);
            let (status, reply) = send(&app, example.method, &path, body, i as u8).await;
            if status.is_success() && !reply.contains(r#""success":false"#) {
                failures.push(format!("{} {} works without `{field}`", example.method, example.path));
            }
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}
