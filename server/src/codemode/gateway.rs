//! Access tokens on the REST API. A request that presents one never reaches a handler on its own authority: it passes
//! the same checks as a Code Mode call (catalog route, claim, query and body fields), is forwarded in process, and
//! its reply is redacted. Every other request passes through untouched.

use axum::{
    Json,
    body::Body,
    extract::{Request, State},
    http::{HeaderValue, StatusCode, header},
    middleware::Next,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use std::time::Duration;

use super::{
    CallerContext, authorize_route, catalog::{apply_redactions, is_public}, check_body, check_query, check_urls, examples::FORMS, forward,
    token::{Channel, has_access_token, verify_agent_token},
};
use crate::{AppState, limit};

/// As much as the largest handler reads (a resume PDF travels as base64).
const BODY_LIMIT: usize = 20 * 1024 * 1024;
/// A reply that must be redacted is read whole.
const REDACTED_REPLY_LIMIT: usize = 64 * 1024 * 1024;
const FAILURES_PER_MINUTE: usize = 30;
const REQUESTS_PER_MINUTE: usize = 120;
const MINUTE: Duration = Duration::from_secs(60);

fn refuse(status: StatusCode, message: impl Into<String>) -> Response {
    (status, Json(json!({ "success": false, "error": message.into() }))).into_response()
}

pub async fn gateway(State(state): State<AppState>, req: Request, next: Next) -> Response {
    let path = req.uri().path();
    // `/api/mcp` authenticates its own requests.
    if !path.starts_with("/api/") || path == "/api/mcp" || !has_access_token(req.headers()) {
        return next.run(req).await;
    }
    // A route open to anyone stays open to a client that sends its token everywhere: the token is dropped.
    if is_public(req.method().as_str(), path) {
        let mut req = req;
        req.headers_mut().remove(header::AUTHORIZATION);
        return next.run(req).await;
    }
    serve(state, req).await.unwrap_or_else(|refused| refused)
}

async fn serve(state: AppState, req: Request) -> Result<Response, Response> {
    let (parts, body) = req.into_parts();
    // An address that keeps failing is turned away before the database is asked again.
    let failures = format!("token:{}", limit::client_ip(&state, &parts));
    if limit::full(&failures, FAILURES_PER_MINUTE, MINUTE) {
        return Err(refuse(StatusCode::TOO_MANY_REQUESTS, "Too many refused requests. Please try again later."));
    }
    let token = verify_agent_token(&state, &parts.headers, Channel::Api).await.inspect_err(|_| {
        limit::check(&failures, FAILURES_PER_MINUTE, MINUTE);
    })?;
    if !limit::check(&format!("token-api:{}", token.id), REQUESTS_PER_MINUTE, MINUTE) {
        return Err(refuse(StatusCode::TOO_MANY_REQUESTS, "This token has made too many requests. Please try again later."));
    }

    let path = parts.uri.path();
    let entry = authorize_route(&token.grants, parts.method.as_str(), path).map_err(|why| refuse(StatusCode::FORBIDDEN, why))?;
    let query = parts.uri.query().unwrap_or("");
    check_query(entry, url::form_urlencoded::parse(query.as_bytes()).map(|(name, _)| name))
        .map_err(|why| refuse(StatusCode::BAD_REQUEST, why))?;

    // Uploads are forms and stream through to the handler, which enforces its own limit.
    let form = FORMS.iter().any(|f| f.0 == entry.method && f.1 == entry.path);
    let (content_type, body) = if form {
        let kind = parts.headers.get(header::CONTENT_TYPE).cloned();
        if !kind.as_ref().and_then(|k| k.to_str().ok()).is_some_and(|k| k.starts_with("multipart/form-data")) {
            return Err(refuse(StatusCode::BAD_REQUEST, "Send a multipart/form-data body"));
        }
        (kind, body)
    } else {
        let bytes = axum::body::to_bytes(body, BODY_LIMIT)
            .await
            .map_err(|_| refuse(StatusCode::PAYLOAD_TOO_LARGE, "Request body is too large"))?;
        if bytes.is_empty() {
            (None, Body::empty())
        } else {
            let value: Value = serde_json::from_slice(&bytes).map_err(|_| refuse(StatusCode::BAD_REQUEST, "Invalid JSON body"))?;
            check_body(entry, &value).map_err(|why| refuse(StatusCode::BAD_REQUEST, why))?;
            check_urls(entry, &value).await.map_err(|why| refuse(StatusCode::BAD_REQUEST, why))?;
            // Written out again, so the handler reads exactly what was checked (a repeated key, for one).
            (Some(HeaderValue::from_static("application/json")), Body::from(value.to_string()))
        }
    };

    let caller = CallerContext::from_parts(&state, &parts);
    let uri = parts.uri.path_and_query().map_or(path, |p| p.as_str()).to_string();
    let mut reply = forward(&state, &caller, &token.name, "api", entry, &uri, content_type, body)
        .await
        .map_err(|why| refuse(StatusCode::INTERNAL_SERVER_ERROR, why))?;

    reply.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    for name in ["cdn-cache-control", "vercel-cdn-cache-control"] {
        reply.headers_mut().remove(name);
    }
    if entry.redactions.is_empty() {
        return Ok(reply);
    }
    let (mut head, body) = reply.into_parts();
    // A reply that cannot be redacted is not sent.
    let unreadable = || refuse(StatusCode::INTERNAL_SERVER_ERROR, "The reply could not be redacted");
    let bytes = axum::body::to_bytes(body, REDACTED_REPLY_LIMIT).await.map_err(|_| unreadable())?;
    let mut data: Value = serde_json::from_slice(&bytes).map_err(|_| unreadable())?;
    apply_redactions(&mut data, entry.redactions);
    head.headers.remove(header::CONTENT_LENGTH);
    head.headers.remove(header::ETAG);
    Ok(Response::from_parts(head, Body::from(data.to_string())))
}
