//! Code Mode agent tokens: generation, SHA-256 verification, and admin CRUD routes.

use axum::{
    Json,
    extract::{Path, Request, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use chrono::{NaiveDateTime, TimeDelta, Utc};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

use crate::{
    AppState, auth,
    codemode::examples,
    codemode::catalog::{CATALOG, Grants, OTHER_ROUTES, Scope, also_writes, openapi_document, sections},
    db::{Stamp, new_id},
    write,
};

pub const TOKEN_PREFIX: &str = "aiyu_agent_";
pub const DEFAULT_EXPIRY_DAYS: i64 = 30;
const RANDOM_BYTES: usize = 24; // 48 hex chars
const MAX_NAME_LEN: usize = 120;

#[derive(Debug, Clone)]
pub struct VerifiedToken {
    pub id: String,
    pub name: String,
    pub grants: Grants,
}

fn unauthorized() -> Response {
    (
        StatusCode::UNAUTHORIZED,
        Json(json!({ "success": false, "error": "Unauthorized" })),
    )
        .into_response()
}

fn bad_request(message: &str) -> Response {
    (
        StatusCode::BAD_REQUEST,
        Json(json!({ "success": false, "error": message })),
    )
        .into_response()
}

fn internal_error(route: &str, err: anyhow::Error) -> Response {
    crate::api::log_error(route, &err);
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(json!({ "success": false, "error": "Internal server error" })),
    )
        .into_response()
}

fn iso(stamp: NaiveDateTime) -> String {
    format!("{}Z", crate::db::format_time(stamp))
}

fn opt_iso(stamp: Option<Stamp>) -> Value {
    match stamp {
        Some(s) => Value::String(iso(s.0)),
        None => Value::Null,
    }
}

/// Generate a fresh `aiyu_agent_<48 hex>` token, its SHA-256 hex digest, and its last 4 chars.
pub fn generate_token() -> (String, String, String) {
    let secret: [u8; RANDOM_BYTES] = rand::random();
    let token = format!("{TOKEN_PREFIX}{}", hex::encode(secret));
    let hash = hash_token(&token);
    let last_four = token[token.len() - 4..].to_string();
    (token, hash, last_four)
}

pub fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

fn parse_bearer(headers: &HeaderMap) -> Option<&str> {
    let raw = headers.get(header::AUTHORIZATION)?.to_str().ok()?.trim();
    let (scheme, token) = raw.split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("bearer") {
        return None;
    }
    let token = token.trim();
    let hex_part = token.strip_prefix(TOKEN_PREFIX)?;
    if hex_part.len() != RANDOM_BYTES * 2 || !hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(token)
}

/// Authenticate a Code Mode request using `Authorization: Bearer aiyu_agent_...`.
/// Rejects missing, malformed, unknown, revoked, or expired tokens with 401.
pub async fn verify_agent_token(state: &AppState, headers: &HeaderMap) -> Result<VerifiedToken, Response> {
    let token = parse_bearer(headers).ok_or_else(unauthorized)?;
    let digest = hash_token(token);

    let row: Option<(String, String, String, Option<String>, Stamp, Option<Stamp>)> = sqlx::query_as(
        r#"SELECT id, name, scope, permissions, "expiresAt", "revokedAt" FROM "AgentToken" WHERE "tokenHash" = $1 LIMIT 1"#,
    )
    .bind(&digest)
    .fetch_optional(&state.db)
    .await
    .map_err(|err| {
        tracing::warn!(error = %err, "agent token lookup failed");
        unauthorized()
    })?;

    let (id, name, scope, permissions, expires_at, revoked_at) = row.ok_or_else(unauthorized)?;
    let now = Utc::now().naive_utc();
    if revoked_at.is_some() || expires_at.0 <= now {
        return Err(unauthorized());
    }

    let grants = stored_grants(&scope, permissions.as_deref()).ok_or_else(unauthorized)?;

    let _ = sqlx::query(r#"UPDATE "AgentToken" SET "lastUsedAt" = $1 WHERE id = $2"#)
        .bind(Stamp(now))
        .bind(&id)
        .execute(&state.db)
        .await;

    Ok(VerifiedToken { id, name, grants })
}

/// The grants a stored token has; None refuses it.
fn stored_grants(scope: &str, permissions: Option<&str>) -> Option<Grants> {
    match (scope, permissions) {
        ("read", None) => Some(Grants::All(Scope::Read)),
        ("write", None) => Some(Grants::All(Scope::Write)),
        ("custom", Some(raw)) => {
            let map: BTreeMap<String, String> = serde_json::from_str(raw).ok()?;
            map.into_iter().map(|(section, level)| Some((section, Scope::parse(&level)?))).collect::<Option<_>>().map(Grants::Sections)
        }
        _ => None,
    }
}

/// The `permissions` of a create request: known sections at levels they have. "none" leaves a section out.
fn requested_permissions(value: &Value) -> Result<BTreeMap<String, String>, String> {
    let map = value.as_object().ok_or("`permissions` must be an object of section names and levels")?;
    let known = sections();
    let mut out = BTreeMap::new();
    for (section, level) in map {
        let (_, levels) = known.iter().find(|(name, _)| name == section).ok_or_else(|| format!("Unknown section \"{section}\""))?;
        let level = level.as_str().ok_or_else(|| format!("The level of \"{section}\" must be a string"))?;
        if level == "none" {
            continue;
        }
        if !Scope::parse(level).is_some_and(|l| levels.contains(&l)) {
            let offered: Vec<&str> = levels.iter().map(|l| l.as_str()).collect();
            return Err(format!("\"{section}\" offers: none, {}", offered.join(", ")));
        }
        out.insert(section.clone(), level.to_string());
    }
    if out.is_empty() {
        return Err("Grant at least one permission".into());
    }
    Ok(out)
}

type TokenRow = (String, String, String, String, Stamp, Stamp, Option<Stamp>, Option<Stamp>, Option<String>);

fn format_row(row: TokenRow) -> Value {
    let (id, name, last_four, scope, created_at, expires_at, last_used_at, revoked_at, permissions) = row;
    let permissions: Value = permissions.and_then(|p| serde_json::from_str(&p).ok()).unwrap_or(Value::Null);
    json!({
        "id": id,
        "name": name,
        "lastFour": last_four,
        "scope": scope,
        "permissions": permissions,
        "createdAt": iso(created_at.0),
        "expiresAt": iso(expires_at.0),
        "lastUsedAt": opt_iso(last_used_at),
        "revokedAt": opt_iso(revoked_at),
    })
}

/// `GET /api/admin/codemode/tokens`: list all agent tokens (never returns `tokenHash`).
pub async fn list_tokens(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(res) = auth::require_session(&state, &headers).await {
        return res;
    }
    let rows: Result<Vec<TokenRow>, _> = sqlx::query_as(
        r#"SELECT id, name, "lastFour", scope, "createdAt", "expiresAt", "lastUsedAt", "revokedAt", permissions
           FROM "AgentToken" ORDER BY "createdAt" DESC, id DESC"#,
    )
    .fetch_all(&state.db)
    .await;

    match rows {
        Ok(rows) => {
            let tokens: Vec<Value> = rows.into_iter().map(format_row).collect();
            (StatusCode::OK, Json(json!({ "success": true, "tokens": tokens }))).into_response()
        }
        Err(err) => internal_error("/api/admin/codemode/tokens", err.into()),
    }
}

/// `POST /api/admin/codemode/tokens`: create an agent token (30-day expiry, shown once).
pub async fn create_token(State(state): State<AppState>, req: Request) -> Response {
    let (parts, body) = req.into_parts();
    if let Err(res) = auth::require_session(&state, &parts.headers).await {
        return res;
    }
    let Some(body) = write::json_body(body).await.filter(Value::is_object) else {
        return bad_request("Invalid JSON body");
    };

    let name = body
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if name.is_empty() {
        return bad_request("Token name is required");
    }
    if name.chars().count() > MAX_NAME_LEN {
        return bad_request("Token name must be 120 characters or fewer");
    }

    let given = |key: &str| body.get(key).filter(|v| !v.is_null());
    let (scope, permissions) = match (given("scope"), given("permissions")) {
        (Some(_), Some(_)) => return bad_request("Send `scope` or `permissions`, not both"),
        (None, Some(wanted)) => match requested_permissions(wanted) {
            Ok(map) => ("custom", Some(json!(map).to_string())),
            Err(message) => return bad_request(&message),
        },
        (None, None) => ("read", None),
        (Some(Value::String(s)), None) if s == "read" || s == "write" => (s.as_str(), None),
        _ => return bad_request("Scope must be 'read' or 'write'"),
    };

    let id = new_id();
    let (token, hash, last_four) = generate_token();
    let now = Utc::now().naive_utc();
    let expires = (Utc::now() + TimeDelta::days(DEFAULT_EXPIRY_DAYS)).naive_utc();

    let inserted = sqlx::query(
        r#"INSERT INTO "AgentToken" (id, name, "tokenHash", "lastFour", scope, "expiresAt", "createdAt", permissions)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)"#,
    )
    .bind(&id)
    .bind(name)
    .bind(&hash)
    .bind(&last_four)
    .bind(scope)
    .bind(Stamp(expires))
    .bind(Stamp(now))
    .bind(&permissions)
    .execute(&state.db)
    .await;

    match inserted {
        Ok(_) => {
            let item = format_row((
                id,
                name.to_string(),
                last_four,
                scope.to_string(),
                Stamp(now),
                Stamp(expires),
                None,
                None,
                permissions,
            ));
            (
                StatusCode::OK,
                Json(json!({ "success": true, "token": token, "item": item })),
            )
                .into_response()
        }
        Err(err) => internal_error("/api/admin/codemode/tokens", err.into()),
    }
}

/// `GET /api/admin/codemode/permissions`: what a token can be granted, section by section.
pub async fn permissions(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(res) = auth::require_session(&state, &headers).await {
        return res;
    }
    let list: Vec<Value> = sections()
        .into_iter()
        .map(|(name, levels)| {
            let mut operations: Vec<Value> = CATALOG
                .iter()
                .filter(|e| e.section == name)
                .map(|e| json!({ "method": e.method, "path": e.path, "level": e.scope.as_str(), "summary": e.summary, "alsoWrites": also_writes(e) }))
                .collect();
            // `codemode.upload` is not a catalog row, but this is the grant it needs.
            if name == "Resources" {
                operations.push(json!({ "method": "POST", "path": "/api/upload", "level": "write", "summary": "Upload a file with codemode.upload (needed for images in any section)", "alsoWrites": [] }));
            }
            json!({ "name": name, "levels": levels.iter().map(|l| l.as_str()).collect::<Vec<_>>(), "operations": operations })
        })
        .collect();
    (StatusCode::OK, Json(json!({ "success": true, "sections": list }))).into_response()
}

/// `GET /api/admin/api-reference`: every API route. `spec` holds what agents can be granted, `other` the rest.
pub async fn api_reference(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(res) = auth::require_session(&state, &headers).await {
        return res;
    }
    let other: Vec<Value> = OTHER_ROUTES
        .iter()
        .map(|(method, path, section, access, summary)| {
            let bodies: Vec<Value> = examples::of(examples::OTHER_EXAMPLES, method, path)
                .map(|e| {
                    let value: Value = serde_json::from_str(e.body).unwrap_or_default();
                    json!({ "title": e.title, "required": e.required, "contentType": "application/json", "body": value })
                })
                .chain(examples::FORMS.iter().filter(|f| f.0 == *method && f.1 == *path).map(|f| json!({ "title": "", "required": [], "contentType": f.2, "body": f.3 })))
                .collect();
            json!({ "method": method, "path": path, "section": section, "access": access, "summary": summary, "examples": bodies })
        })
        .collect();
    let mut spec = openapi_document(Scope::Admin);
    // Agents send these through `codemode.upload`; over REST they are forms.
    for (method, path, kind, example) in examples::FORMS {
        if let Some(op) = spec["paths"].get_mut(*path).and_then(|p| p.get_mut(method.to_ascii_lowercase())) {
            op["requestBody"] = json!({ "content": { *kind: { "example": example } } });
        }
    }
    (StatusCode::OK, Json(json!({ "success": true, "spec": spec, "other": other }))).into_response()
}

/// `DELETE /api/admin/codemode/tokens/{id}`: revoke an agent token.
pub async fn revoke_token(
    State(state): State<AppState>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Response {
    if let Err(res) = auth::require_session(&state, &headers).await {
        return res;
    }
    let now = Stamp(Utc::now().naive_utc());
    let updated = sqlx::query(
        r#"UPDATE "AgentToken" SET "revokedAt" = COALESCE("revokedAt", $1) WHERE id = $2"#,
    )
    .bind(now)
    .bind(&id)
    .execute(&state.db)
    .await;

    match updated {
        Ok(res) if res.rows_affected() > 0 => {
            (StatusCode::OK, Json(json!({ "success": true }))).into_response()
        }
        Ok(_) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "success": false, "error": "Token not found" })),
        )
            .into_response(),
        Err(err) => internal_error("/api/admin/codemode/tokens/{id}", err.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_tokens_have_expected_prefix_length_and_hash() {
        let (tok, digest, last4) = generate_token();
        assert!(tok.starts_with(TOKEN_PREFIX));
        assert_eq!(tok.len(), TOKEN_PREFIX.len() + RANDOM_BYTES * 2);
        assert!(tok.ends_with(&last4));
        assert_eq!(digest, hash_token(&tok));

        let mut headers = HeaderMap::new();
        headers.insert(header::AUTHORIZATION, format!("Bearer {tok}").parse().unwrap());
        assert_eq!(parse_bearer(&headers), Some(tok.as_str()));

        // Malformed tokens rejected.
        for bad in ["Bearer short", "Basic abc", "Bearer aiyu_agent_nothex", "Bearer blg_1234"] {
            let mut h = HeaderMap::new();
            h.insert(header::AUTHORIZATION, bad.parse().unwrap());
            assert!(parse_bearer(&h).is_none(), "{bad}");
        }
    }
}
