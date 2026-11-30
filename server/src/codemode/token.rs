//! Access tokens for the REST API and MCP: generation, SHA-256 verification, and the admin routes that manage them.

use axum::{
    Json,
    extract::{Path, Request, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use chrono::{NaiveDateTime, TimeDelta, Utc};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, BTreeSet};

use crate::{
    AppState, auth,
    codemode::examples,
    codemode::catalog::{CATALOG, Grants, OTHER_ROUTES, Scope, is_destructive, openapi_document, requires, sections},
    db::{Stamp, new_id},
    write,
};

pub const TOKEN_PREFIX: &str = "aiyu_agent_";
pub const DEFAULT_EXPIRY_DAYS: i64 = 30;
/// No token lives longer.
const MAX_EXPIRY_DAYS: i64 = 365;
const RANDOM_BYTES: usize = 24; // 48 hex chars
const MAX_NAME_LEN: usize = 120;

#[derive(Debug, Clone)]
pub struct VerifiedToken {
    pub id: String,
    pub name: String,
    pub grants: Grants,
}

/// Where a token is used.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Channel {
    Api,
    Mcp,
}

impl Channel {
    pub const fn as_str(self) -> &'static str {
        match self {
            Channel::Api => "api",
            Channel::Mcp => "mcp",
        }
    }
}

/// Older tokens have no list and work over MCP only.
fn channels_of(stored: Option<&str>) -> Vec<String> {
    stored.map_or_else(|| vec![Channel::Mcp.as_str().into()], |raw| serde_json::from_str(raw).unwrap_or_default())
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

/// Whether the request presents one of these tokens, well formed or not.
pub fn has_access_token(headers: &HeaderMap) -> bool {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|raw| raw.trim().split_once(' '))
        .is_some_and(|(scheme, token)| scheme.eq_ignore_ascii_case("bearer") && token.trim().starts_with(TOKEN_PREFIX))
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

/// Authenticate `Authorization: Bearer aiyu_agent_...` for `channel`. Missing, malformed, unknown, revoked and
/// expired tokens get 401; a token made for the other channel only gets 403.
pub async fn verify_agent_token(state: &AppState, headers: &HeaderMap, channel: Channel) -> Result<VerifiedToken, Response> {
    let token = parse_bearer(headers).ok_or_else(unauthorized)?;
    let digest = hash_token(token);

    type Row = (String, String, String, Option<String>, Option<String>, Option<String>, Stamp, Option<Stamp>);
    let row: Option<Row> = sqlx::query_as(
        r#"SELECT id, name, scope, permissions, claims, channels, "expiresAt", "revokedAt" FROM "AgentToken" WHERE "tokenHash" = $1 LIMIT 1"#,
    )
    .bind(&digest)
    .fetch_optional(&state.db)
    .await
    .map_err(|err| {
        tracing::warn!(error = %err, "access token lookup failed");
        unauthorized()
    })?;

    let (id, name, scope, permissions, claims, channels, expires_at, revoked_at) = row.ok_or_else(unauthorized)?;
    let now = Utc::now().naive_utc();
    if revoked_at.is_some() || expires_at.0 <= now {
        return Err(unauthorized());
    }
    let grants = stored_grants(&scope, permissions.as_deref(), claims.as_deref()).ok_or_else(unauthorized)?;
    if !channels_of(channels.as_deref()).iter().any(|c| c == channel.as_str()) {
        let message = format!("This token is not allowed on {}", channel.as_str().to_uppercase());
        return Err((StatusCode::FORBIDDEN, Json(json!({ "success": false, "error": message }))).into_response());
    }

    let _ = sqlx::query(r#"UPDATE "AgentToken" SET "lastUsedAt" = $1 WHERE id = $2"#)
        .bind(Stamp(now))
        .bind(&id)
        .execute(&state.db)
        .await;

    Ok(VerifiedToken { id, name, grants })
}

/// The grants a stored token has; None refuses it.
fn stored_grants(scope: &str, permissions: Option<&str>, claims: Option<&str>) -> Option<Grants> {
    match (scope, permissions, claims) {
        ("claims", None, Some(raw)) => serde_json::from_str::<Vec<String>>(raw).ok().map(Grants::of),
        // Tokens made before claims.
        ("read", None, None) => Some(Scope::Read.into()),
        ("write", None, None) => Some(Scope::Write.into()),
        ("custom", Some(raw), None) => {
            let map: BTreeMap<String, String> = serde_json::from_str(raw).ok()?;
            let levels: BTreeMap<String, Scope> =
                map.into_iter().map(|(section, level)| Some((section, Scope::parse(&level)?))).collect::<Option<_>>()?;
            Some(Grants::tier(|section| levels.get(section).copied()))
        }
        _ => None,
    }
}

/// What a create request asks for.
struct Wanted {
    name: String,
    claims: BTreeSet<String>,
    channels: BTreeSet<String>,
    days: i64,
}

fn wanted(body: &Value) -> Result<Wanted, String> {
    let name = body.get("name").and_then(Value::as_str).map(str::trim).unwrap_or("");
    if name.is_empty() {
        return Err("Token name is required".into());
    }
    if name.chars().count() > MAX_NAME_LEN {
        return Err("Token name must be 120 characters or fewer".into());
    }
    // Refused, not ignored: a request in the old shape must not make a token its sender did not mean.
    if let Some(unknown) = body.as_object().and_then(|o| o.keys().find(|k| !["name", "claims", "channels", "expiresInDays"].contains(&k.as_str()))) {
        return Err(format!("Unknown field `{unknown}`"));
    }
    let strings = |key: &str| -> Option<BTreeSet<String>> {
        body.get(key)?.as_array()?.iter().map(|v| v.as_str().map(str::to_string)).collect()
    };
    let claims = strings("claims").filter(|c| !c.is_empty()).ok_or("Choose at least one claim")?;
    if let Some(unknown) = claims.iter().find(|claim| !CATALOG.iter().any(|e| e.claim == claim.as_str())) {
        return Err(format!("Unknown claim \"{unknown}\""));
    }
    let channels = match body.get("channels") {
        None => [Channel::Api, Channel::Mcp].iter().map(|c| c.as_str().to_string()).collect(),
        Some(_) => strings("channels")
            .filter(|c| !c.is_empty() && c.iter().all(|c| c == "api" || c == "mcp"))
            .ok_or("`channels` must list api, mcp or both")?,
    };
    let days = match body.get("expiresInDays") {
        None => DEFAULT_EXPIRY_DAYS,
        Some(v) => v.as_i64().filter(|d| (1..=MAX_EXPIRY_DAYS).contains(d)).ok_or("`expiresInDays` must be from 1 to 365")?,
    };
    Ok(Wanted { name: name.to_string(), claims, channels, days })
}

#[derive(sqlx::FromRow)]
#[sqlx(rename_all = "camelCase")]
struct TokenRow {
    id: String,
    name: String,
    last_four: String,
    scope: String,
    permissions: Option<String>,
    claims: Option<String>,
    channels: Option<String>,
    created_at: Stamp,
    expires_at: Stamp,
    last_used_at: Option<Stamp>,
    revoked_at: Option<Stamp>,
}

const COLUMNS: &str = r#"id, name, "lastFour", scope, permissions, claims, channels, "createdAt", "expiresAt", "lastUsedAt", "revokedAt""#;

fn format_row(row: TokenRow) -> Value {
    let grants = stored_grants(&row.scope, row.permissions.as_deref(), row.claims.as_deref()).unwrap_or_default();
    json!({
        "id": row.id,
        "name": row.name,
        "lastFour": row.last_four,
        "claims": grants.claims().collect::<Vec<_>>(),
        "channels": channels_of(row.channels.as_deref()),
        // Made before claims: its claims come from a level.
        "legacy": row.scope != "claims",
        "createdAt": iso(row.created_at.0),
        "expiresAt": iso(row.expires_at.0),
        "lastUsedAt": opt_iso(row.last_used_at),
        "revokedAt": opt_iso(row.revoked_at),
    })
}

async fn row_by_id(state: &AppState, id: &str) -> Result<TokenRow, sqlx::Error> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(r#"SELECT {COLUMNS} FROM "AgentToken" WHERE id = $1"#))).bind(id).fetch_one(&state.db).await
}

/// `GET /api/admin/tokens`: every token (never its hash).
pub async fn list_tokens(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(res) = auth::require_session(&state, &headers).await {
        return res;
    }
    let rows: Result<Vec<TokenRow>, _> =
        sqlx::query_as(sqlx::AssertSqlSafe(format!(r#"SELECT {COLUMNS} FROM "AgentToken" ORDER BY "createdAt" DESC, id DESC"#))).fetch_all(&state.db).await;
    match rows {
        Ok(rows) => {
            let tokens: Vec<Value> = rows.into_iter().map(format_row).collect();
            (StatusCode::OK, Json(json!({ "success": true, "tokens": tokens }))).into_response()
        }
        Err(err) => internal_error("/api/admin/tokens", err.into()),
    }
}

/// `POST /api/admin/tokens` with `{ name, claims, channels?, expiresInDays? }`: the token is shown this once.
pub async fn create_token(State(state): State<AppState>, req: Request) -> Response {
    let (parts, body) = req.into_parts();
    if let Err(res) = auth::require_session(&state, &parts.headers).await {
        return res;
    }
    let Some(body) = write::json_body(body).await.filter(Value::is_object) else {
        return bad_request("Invalid JSON body");
    };
    let wanted = match wanted(&body) {
        Ok(wanted) => wanted,
        Err(message) => return bad_request(&message),
    };

    let id = new_id();
    let (token, hash, last_four) = generate_token();
    let now = Utc::now().naive_utc();
    let expires = now + TimeDelta::days(wanted.days);
    let inserted = sqlx::query(
        r#"INSERT INTO "AgentToken" (id, name, "tokenHash", "lastFour", scope, "expiresAt", "createdAt", claims, channels)
           VALUES ($1, $2, $3, $4, 'claims', $5, $6, $7, $8)"#,
    )
    .bind(&id)
    .bind(&wanted.name)
    .bind(&hash)
    .bind(&last_four)
    .bind(Stamp(expires))
    .bind(Stamp(now))
    .bind(json!(wanted.claims).to_string())
    .bind(json!(wanted.channels).to_string())
    .execute(&state.db)
    .await;
    let item = match inserted {
        Ok(_) => row_by_id(&state, &id).await,
        Err(err) => Err(err),
    };
    match item {
        Ok(row) => {
            auth::audit(&state, &parts, "TOKEN_CREATED", "security", &format!("Created access token {} ({} claims)", wanted.name, wanted.claims.len())).await;
            (StatusCode::OK, Json(json!({ "success": true, "token": token, "item": format_row(row) }))).into_response()
        }
        Err(err) => internal_error("/api/admin/tokens", err.into()),
    }
}

/// `GET /api/admin/tokens/claims`: what a token can be granted, section by section.
pub async fn claims(State(state): State<AppState>, headers: HeaderMap) -> Response {
    if let Err(res) = auth::require_session(&state, &headers).await {
        return res;
    }
    let list: Vec<Value> = sections()
        .into_iter()
        .map(|(name, entries)| {
            let claims: Vec<Value> = entries
                .iter()
                .map(|e| {
                    json!({
                        "claim": e.claim, "method": e.method, "path": e.path, "summary": e.summary,
                        "write": e.scope != Scope::Read, "destructive": is_destructive(e), "requires": requires(e),
                    })
                })
                .collect();
            json!({ "name": name, "claims": claims })
        })
        .collect();
    let never: Vec<Value> = OTHER_ROUTES
        .iter()
        .filter(|r| r.3 == "session")
        .map(|r| json!({ "method": r.0, "path": r.1, "summary": r.4 }))
        .collect();
    (StatusCode::OK, Json(json!({ "success": true, "sections": list, "never": never }))).into_response()
}

/// `GET /api/admin/api-reference`: every API route. `spec` holds what tokens can be granted, `other` the rest.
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

/// `DELETE /api/admin/tokens/{id}`: revoke a token.
pub async fn revoke_token(State(state): State<AppState>, Path(id): Path<String>, req: Request) -> Response {
    let (parts, _) = req.into_parts();
    if let Err(res) = auth::require_session(&state, &parts.headers).await {
        return res;
    }
    let now = Stamp(Utc::now().naive_utc());
    let updated = sqlx::query(
        r#"UPDATE "AgentToken" SET "revokedAt" = $1 WHERE id = $2 AND "revokedAt" IS NULL"#,
    )
    .bind(now)
    .bind(&id)
    .execute(&state.db)
    .await;

    let revoked = match updated {
        Ok(done) => done.rows_affected() > 0,
        Err(err) => return internal_error("/api/admin/tokens/{id}", err.into()),
    };
    match row_by_id(&state, &id).await {
        Ok(row) => {
            // Revoking twice is fine, and recorded once.
            if revoked {
                auth::audit(&state, &parts, "TOKEN_REVOKED", "security", &format!("Revoked access token {}", row.name)).await;
            }
            (StatusCode::OK, Json(json!({ "success": true }))).into_response()
        }
        Err(sqlx::Error::RowNotFound) => (
            StatusCode::NOT_FOUND,
            Json(json!({ "success": false, "error": "Token not found" })),
        )
            .into_response(),
        Err(err) => internal_error("/api/admin/tokens/{id}", err.into()),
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
