//! Calls Code Mode the way a client does: one MCP `tools/call`.

use axum::{
    Router,
    body::Body,
    extract::ConnectInfo,
    http::{Request, StatusCode, header},
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use std::net::{IpAddr, SocketAddr};
use tower::ServiceExt;

/// Runs `code` with `tool` from `ip`. A reply carrying a sandbox result is returned as that result
/// (`success`, `result`, `error`, `logs`, `truncated`); anything else as the raw body.
pub async fn run_tool(router: &Router, ip: &str, headers: &[(&str, &str)], tool: &str, code: &str) -> (StatusCode, Value) {
    let message = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": tool, "arguments": { "code": code } } });
    let mut builder = Request::builder()
        .method("POST")
        .uri("/api/mcp")
        .header(header::HOST, "localhost")
        .header(header::CONTENT_TYPE, "application/json")
        .header(header::ACCEPT, "application/json, text/event-stream")
        .header("mcp-protocol-version", "2025-06-18");
    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }
    let mut req = builder.body(Body::from(message.to_string())).unwrap();
    req.extensions_mut().insert(ConnectInfo(SocketAddr::from((ip.parse::<IpAddr>().unwrap(), 44000))));
    let res = router.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    let body: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    let reply = body["result"]["content"][0]["text"].as_str().and_then(|text| serde_json::from_str(text).ok());
    (status, reply.unwrap_or(body))
}
