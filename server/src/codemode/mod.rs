//! Code Mode: catalog, OpenAPI generation, sandboxed JavaScript execution, and agent tokens.

pub mod catalog;
pub mod examples;
pub mod gateway;
pub mod mcp;
pub mod sandbox;
pub mod token;

use axum::{
    body::Body,
    extract::{ConnectInfo, Request},
    http::{HeaderName, HeaderValue, Method, header, request::Parts},
    response::Response,
};
use base64::Engine;
use chrono::Utc;
use serde_json::{Value, json};
use std::net::SocketAddr;
use tower::ServiceExt;

use crate::{
    AppState,
    codemode::{
        catalog::{CatalogEntry, Grants, Scope, apply_redactions, find_entry, openapi_document, validate_path},
        sandbox::{MAX_REPLY_BYTES, SandboxError, SandboxMode, SandboxResponse},
        token::VerifiedToken,
    },
    db::{Stamp, new_id},
    images, limit, net,
};

/// In-process authentication header for `codemode.request` dispatches.
/// Stripped from every inbound HTTP request by the outermost router layer.
pub const INTERNAL_AUTH_HEADER: &str = "x-aiyu-codemode-internal";

/// Headers copied from the caller into in-process `codemode.request` calls so client IP
/// resolution and host handling match the external caller.
const FORWARDED_CLIENT_HEADERS: &[&str] = &[
    "host",
    "x-forwarded-for",
    "cf-connecting-ip",
    "x-real-ip",
    "x-client-ip",
];

#[derive(Clone)]
struct CallerContext {
    peer: Option<ConnectInfo<SocketAddr>>,
    forwarded: Vec<(HeaderName, HeaderValue)>,
    ip: String,
    user_agent: String,
}

impl CallerContext {
    fn from_parts(state: &AppState, parts: &Parts) -> Self {
        let peer = parts.extensions.get::<ConnectInfo<SocketAddr>>().cloned();
        let mut forwarded = Vec::new();
        for &name in FORWARDED_CLIENT_HEADERS {
            if let Some(val) = parts.headers.get(name) {
                if let Ok(header_name) = HeaderName::from_bytes(name.as_bytes()) {
                    forwarded.push((header_name, val.clone()));
                }
            }
        }
        let ip = limit::client_ip(state, parts);
        let user_agent = limit::header_str(&parts.headers, "user-agent");
        Self {
            peer,
            forwarded,
            ip,
            user_agent,
        }
    }
}

async fn record_write_audit(
    state: &AppState,
    caller: &CallerContext,
    token_name: &str,
    via: &str,
    method: &str,
    path: &str,
) {
    let details = format!("token={token_name} {method} {path} via={via}");
    let written = sqlx::query(
        r#"INSERT INTO "AuditLog" (id, action, category, details, "ipAddress", "userAgent", "createdAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7)"#,
    )
    .bind(new_id())
    .bind("CODEMODE_WRITE")
    .bind("codemode")
    .bind(details.chars().take(2000).collect::<String>())
    .bind(&caller.ip)
    .bind(&caller.user_agent)
    .bind(Stamp(Utc::now().naive_utc()))
    .execute(&state.db)
    .await;
    if let Err(err) = written {
        tracing::error!(error = %err, "codemode audit log write failed");
    }
}

/// One `search` run.
async fn run_search(state: &AppState, token: &VerifiedToken, code: &str) -> Result<SandboxResponse, SandboxError> {
    let spec = openapi_document(&token.grants);
    state
        .codemode
        .run(SandboxMode::Search, code, spec, |_| async {
            Err("codemode.request is not available in search mode".into())
        })
        .await
}

/// One `execute` run: its requests are checked against the token and audited.
async fn run_execute(state: &AppState, caller: CallerContext, token: VerifiedToken, code: &str) -> Result<SandboxResponse, SandboxError> {
    let spec = openapi_document(&token.grants);

    let state_req = state.clone();
    let caller_req = caller.clone();
    let token_req = token.clone();

    let state_up = state.clone();
    let caller_up = caller;
    let token_up = token;

    state
        .codemode
        .run_with_upload(
            SandboxMode::Execute,
            code,
            spec,
            move |rpc_req| {
                let state = state_req.clone();
                let caller = caller_req.clone();
                let token = token_req.clone();
                async move { dispatch_request(&state, &caller, &token, rpc_req).await }
            },
            move |rpc_upload| {
                let state = state_up.clone();
                let caller = caller_up.clone();
                let token = token_up.clone();
                async move { dispatch_upload(&state, &caller, &token, rpc_upload).await }
            },
        )
        .await
}

fn encode_query(query: &Value) -> Result<String, String> {
    let Some(map) = query.as_object() else {
        return Err("`query` must be an object".into());
    };
    let mut ser = url::form_urlencoded::Serializer::new(String::new());
    for (k, v) in map {
        match v {
            Value::Null => {}
            Value::String(s) => {
                ser.append_pair(k, s);
            }
            Value::Bool(b) => {
                ser.append_pair(k, if *b { "true" } else { "false" });
            }
            Value::Number(n) => {
                ser.append_pair(k, &n.to_string());
            }
            Value::Array(items) => {
                for item in items {
                    match item {
                        Value::Null => {}
                        Value::String(s) => {
                            ser.append_pair(k, s);
                        }
                        Value::Bool(b) => {
                            ser.append_pair(k, if *b { "true" } else { "false" });
                        }
                        Value::Number(n) => {
                            ser.append_pair(k, &n.to_string());
                        }
                        _ => return Err(format!("query parameter `{k}` contains an unsupported value")),
                    }
                }
            }
            Value::Object(_) => {
                return Err(format!("query parameter `{k}` must be a scalar or array of scalars"));
            }
        }
    }
    Ok(ser.finish())
}

// ── the checks every token request passes, whether it arrives over MCP or REST ─────────────────────────

/// The catalog row of a request, if the token holds its claims. Deny by default.
fn authorize_route(grants: &Grants, method: &str, path: &str) -> Result<&'static CatalogEntry, String> {
    // 1. Validate path strictly before matching.
    validate_path(path).map_err(|e| format!("invalid path: {e}"))?;
    // 2. Match against the catalog and the token's claims (never Code Mode or token management).
    let refused = || format!("route not allowed: {} {}", method.to_ascii_uppercase(), path);
    let entry = find_entry(method, path).ok_or_else(refused)?;
    let missing = grants.missing(entry);
    if !missing.is_empty() {
        return Err(format!("{} (the token lacks the claim {})", refused(), missing.join(", ")));
    }
    Ok(entry)
}

/// Searching the logs would answer questions about the text that is redacted from them.
fn check_query<S: AsRef<str>>(entry: &CatalogEntry, mut names: impl Iterator<Item = S>) -> Result<(), String> {
    if entry.path == "/api/admin/crons/logs" && names.any(|name| name.as_ref() == "search") {
        return Err("query parameter `search` is not available for cron logs".into());
    }
    Ok(())
}

/// A body holds only the fields the route lists; read routes and body-less writes take none.
fn check_body(entry: &CatalogEntry, body: &Value) -> Result<(), String> {
    let Some(map) = body.as_object() else {
        return Err("request `body` must be a JSON object".into());
    };
    if entry.allowed_body_fields.is_empty() && !map.is_empty() {
        return Err(format!("request body is not allowed for {} {}", entry.method, entry.path));
    }
    match map.keys().find(|key| !entry.allowed_body_fields.contains(&key.as_str())) {
        Some(key) => Err(format!("body field `{key}` is not allowed for {} {}", entry.method, entry.path)),
        None => Ok(()),
    }
}

/// The health checks fetch these addresses, so a token may set only public ones. The admin's session is not limited.
/// shortcut: a name that later resolves to a private address (DNS rebinding) passes; closing that needs each saved
/// address to record who wrote it.
async fn check_urls(entry: &CatalogEntry, body: &Value) -> Result<(), String> {
    let field = match entry.claim {
        "health.targets.create" => "url",
        "apps.create" | "apps.update" => "hostedUrl",
        _ => return Ok(()),
    };
    if !public_or_empty(body.get(field)).await {
        return Err(format!("body field `{field}` must be a public http(s) address"));
    }
    // An app's web/api platform links are pinged too: every `platforms[].url` must pass the same check.
    if field == "hostedUrl" {
        let platforms = match body.get("platforms") {
            None | Some(Value::Null) => &[][..],
            Some(Value::Array(list)) => list.as_slice(),
            Some(_) => return Err("body field `platforms` must be a list".into()),
        };
        for platform in platforms {
            if !public_or_empty(platform.get("url")).await {
                return Err("body field `platforms[].url` must be a public http(s) address".into());
            }
        }
    }
    Ok(())
}

/// Missing, empty or a public http(s) address; anything that is not a string fails.
async fn public_or_empty(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => true,
        Some(Value::String(address)) => address.trim().is_empty() || net::public_address(address.trim()).await,
        Some(_) => false,
    }
}

/// Calls the route in process as the signed-in admin, and audits a change. Only for checked requests.
#[allow(clippy::too_many_arguments)]
async fn forward(
    state: &AppState,
    caller: &CallerContext,
    token_name: &str,
    via: &str,
    entry: &CatalogEntry,
    uri: &str,
    content_type: Option<HeaderValue>,
    body: Body,
) -> Result<Response, String> {
    let method = Method::from_bytes(entry.method.as_bytes()).map_err(|_| format!("invalid HTTP method: {}", entry.method))?;
    let mut builder = Request::builder().method(method).uri(uri).header(INTERNAL_AUTH_HEADER, &state.codemode_internal_secret);
    for (name, val) in &caller.forwarded {
        builder = builder.header(name, val);
    }
    if let Some(content_type) = content_type {
        builder = builder.header(header::CONTENT_TYPE, content_type);
    }
    let mut http_req = builder.body(body).map_err(|e| format!("failed to build request: {e}"))?;
    if let Some(peer) = caller.peer {
        http_req.extensions_mut().insert(peer);
    }

    // Recorded first: a caller that hangs up cancels this future, and the change may already be made.
    if entry.scope != Scope::Read {
        let path = uri.split('?').next().unwrap_or(uri);
        record_write_audit(state, caller, token_name, via, entry.method, path).await;
    }

    // Dispatch directly to inner_router (bypassing only the external layers).
    crate::inner_router(state.clone())
        .oneshot(http_req)
        .await
        .map_err(|e| format!("internal dispatch error: {e}"))
}

async fn dispatch_request(
    state: &AppState,
    caller: &CallerContext,
    token: &VerifiedToken,
    rpc_req: Value,
) -> Result<Value, String> {
    let Some(obj) = rpc_req.as_object() else {
        return Err("codemode.request expects an object { method, path, query?, body? }".into());
    };
    let method_str = obj
        .get("method")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "codemode.request requires a string `method`".to_string())?;
    let path = obj
        .get("path")
        .and_then(Value::as_str)
        .ok_or_else(|| "codemode.request requires a string `path`".to_string())?;

    let entry = authorize_route(&token.grants, method_str, path)?;
    check_query(entry, obj.get("query").and_then(Value::as_object).into_iter().flat_map(|q| q.keys()))?;
    let body = obj.get("body").filter(|v| !v.is_null());
    if let Some(body) = body {
        check_body(entry, body)?;
        check_urls(entry, body).await?;
    }

    let uri = match obj.get("query") {
        None | Some(Value::Null) => path.to_string(),
        Some(q) => {
            let encoded = encode_query(q)?;
            if encoded.is_empty() {
                path.to_string()
            } else {
                format!("{path}?{encoded}")
            }
        }
    };

    let (content_type, body) = match body {
        Some(v) => (Some(HeaderValue::from_static("application/json")), Body::from(v.to_string())),
        None => (None, Body::empty()),
    };
    let res = forward(state, caller, &token.name, "mcp", entry, &uri, content_type, body).await?;

    let status = res.status().as_u16();
    let content_type = res
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_ascii_lowercase();

    // Read reply up to 2 MB.
    let bytes = axum::body::to_bytes(res.into_body(), MAX_REPLY_BYTES)
        .await
        .map_err(|_| "response exceeded 2 MB limit; use a narrower query".to_string())?;

    // Apply redactions on JSON replies; return text for non-JSON (e.g. text/plain).
    if content_type.contains("json") {
        let mut data: Value = serde_json::from_slice(&bytes)
            .map_err(|e| format!("failed to parse JSON response: {e}"))?;
        apply_redactions(&mut data, entry.redactions);
        Ok(json!({ "status": status, "data": data }))
    } else if let Ok(mut data) = serde_json::from_slice::<Value>(&bytes) {
        apply_redactions(&mut data, entry.redactions);
        Ok(json!({ "status": status, "data": data }))
    } else {
        let text = String::from_utf8_lossy(&bytes).into_owned();
        Ok(json!({ "status": status, "text": text }))
    }
}

const UPLOAD: &str = "/api/upload";
const CAPTION: &str = "/api/admin/ai/generate";

async fn dispatch_upload(
    state: &AppState,
    caller: &CallerContext,
    token: &VerifiedToken,
    rpc_upload: Value,
) -> Result<Value, String> {
    let Some(obj) = rpc_upload.as_object() else {
        return Err("codemode.upload expects an object { name, type, base64 }".into());
    };
    let name = obj
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "codemode.upload requires a non-empty string `name`".to_string())?;
    let mime = obj
        .get("type")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "codemode.upload requires a non-empty string `type`".to_string())?;
    let b64 = obj
        .get("base64")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "codemode.upload requires a non-empty string `base64`".to_string())?;

    if name.contains(['\r', '\n', '"', '\\', '/']) || mime.contains(['\r', '\n', '"']) {
        return Err("codemode.upload `name` or `type` contains invalid characters".into());
    }
    let max_b64 = images::MAX_FILE_SIZE * 4 / 3 + 1024;
    if b64.len() > max_b64 {
        return Err(format!(
            "upload exceeds {} MB limit",
            images::MAX_FILE_SIZE / (1024 * 1024)
        ));
    }
    let decoded = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|_| "codemode.upload `base64` is not valid base64".to_string())?;
    if decoded.is_empty() || decoded.len() > images::MAX_FILE_SIZE {
        return Err(format!(
            "upload size must be between 1 byte and {} MB",
            images::MAX_FILE_SIZE / (1024 * 1024)
        ));
    }

    // Where the file goes: the uploads folder unless `to` names the caption generator.
    let to = obj.get("to").and_then(Value::as_str).unwrap_or(UPLOAD);
    if to != UPLOAD && to != CAPTION {
        return Err(format!("codemode.upload `to` must be {UPLOAD} or {CAPTION}"));
    }
    let entry = authorize_route(&token.grants, "POST", to).map_err(|why| format!("codemode.upload: {why}"))?;
    // The second text part of the form: the stored name, or what the caption should say.
    let (field, text) = if to == UPLOAD { ("name", name) } else { ("prompt", obj.get("prompt").and_then(Value::as_str).unwrap_or("")) };

    let boundary = format!("aiyu-cm-{}", new_id());
    let mut multipart = Vec::with_capacity(decoded.len() + 512);
    multipart.extend_from_slice(
        format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{name}\"\r\nContent-Type: {mime}\r\n\r\n"
        )
        .as_bytes(),
    );
    multipart.extend_from_slice(&decoded);
    multipart.extend_from_slice(
        format!(
            "\r\n--{boundary}\r\nContent-Disposition: form-data; name=\"{field}\"\r\n\r\n{text}\r\n--{boundary}--\r\n"
        )
        .as_bytes(),
    );

    let content_type = HeaderValue::from_str(&format!("multipart/form-data; boundary={boundary}")).map_err(|e| e.to_string())?;
    let res = forward(state, caller, &token.name, "mcp", entry, to, Some(content_type), Body::from(multipart)).await?;

    let status = res.status().as_u16();
    let bytes = axum::body::to_bytes(res.into_body(), MAX_REPLY_BYTES)
        .await
        .map_err(|_| "upload response exceeded 2 MB limit".to_string())?;
    let data: Value = serde_json::from_slice(&bytes)
        .unwrap_or_else(|_| json!({ "text": String::from_utf8_lossy(&bytes) }));
    Ok(json!({ "status": status, "data": data }))
}
