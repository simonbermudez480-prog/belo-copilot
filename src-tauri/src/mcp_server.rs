use crate::agent::build_plain_spanish_explanation;
use crate::belo_mcp::{build_pure_quote, compute_conversion, BeloMcpLiveClient};
use crate::domain::{
    BeloQuote, CreateRoutineRequest, Currency, LiveMarketRates, LocalMcpCredentials, LocalMcpScope,
    LocalMcpStatus, OperationKind, PolicyVerdict, ProposalStatus, RoutineFrequency,
    StructuredActionRequest,
};
use crate::policy::evaluate_policy;
use crate::{build_structured_intent, parse_validated_amount, SharedAppState};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{Datelike, Duration, Utc, Weekday};
use rand::{rngs::OsRng, RngCore};
use rust_decimal::Decimal;
use rust_decimal_macros::dec;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fmt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use uuid::Uuid;

pub const DEFAULT_LOCAL_MCP_PORT: u16 = 43822;
const MAX_HTTP_HEADER_BYTES: usize = 16_384;
const MAX_HTTP_BODY_BYTES: usize = 65_536;
const MCP_PROTOCOL_VERSION: &str = "2025-03-26";
const TOOL_COUNT: usize = 14;
const RESOURCE_COUNT: usize = 4;
const PROMPT_COUNT: usize = 2;

pub struct LocalMcpRuntime {
    pub running: bool,
    pub bound_port: u16,
    pub scope: LocalMcpScope,
    bearer_token: String,
    pub requests_served: u64,
    pub last_client_name: Option<String>,
    pub note: String,
}

impl fmt::Debug for LocalMcpRuntime {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("LocalMcpRuntime")
            .field("running", &self.running)
            .field("bound_port", &self.bound_port)
            .field("scope", &self.scope)
            .field("bearer_token", &"[REDACTED]")
            .field("requests_served", &self.requests_served)
            .field("last_client_name", &self.last_client_name)
            .field("note", &self.note)
            .finish()
    }
}

impl Default for LocalMcpRuntime {
    fn default() -> Self {
        Self {
            running: false,
            bound_port: DEFAULT_LOCAL_MCP_PORT,
            scope: LocalMcpScope::ProposeOnly,
            bearer_token: generate_mcp_token(),
            requests_served: 0,
            last_client_name: None,
            note: "Apagado. Actívalo para conectar Claude, Cursor, ChatGPT o tu agente local mediante el escudo en Rust."
                .to_string(),
        }
    }
}

impl LocalMcpRuntime {
    pub fn endpoint_url(&self) -> String {
        format!("http://127.0.0.1:{}/mcp", self.bound_port)
    }

    pub fn token_preview(&self) -> String {
        masked_token_preview(&self.bearer_token)
    }

    pub fn status(&self) -> LocalMcpStatus {
        LocalMcpStatus {
            running: self.running,
            endpoint_url: self.endpoint_url(),
            scope: self.scope,
            token_preview: self.token_preview(),
            tool_count: TOOL_COUNT,
            resource_count: RESOURCE_COUNT,
            prompt_count: PROMPT_COUNT,
            requests_served: self.requests_served,
            last_client_name: self.last_client_name.clone(),
            note: self.note.clone(),
        }
    }

    pub fn credentials(&self) -> LocalMcpCredentials {
        let endpoint = self.endpoint_url();
        let config = json!({
            "mcpServers": {
                "belo-copilot": {
                    "type": "http",
                    "url": endpoint,
                    "headers": {
                        "Authorization": format!("Bearer {}", self.bearer_token)
                    }
                }
            }
        });
        let claude_config_json =
            serde_json::to_string_pretty(&config).unwrap_or_else(|_| config.to_string());
        let curl_example = format!(
            "curl -sS -X POST {} -H \"Authorization: Bearer {}\" -H \"Content-Type: application/json\" -d '{{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\",\"params\":{{}}}}'",
            endpoint, self.bearer_token
        );
        LocalMcpCredentials {
            endpoint_url: endpoint,
            bearer_token: self.bearer_token.clone(),
            claude_config_json,
            curl_example,
        }
    }

    pub fn rotate_token(&mut self) {
        self.bearer_token = generate_mcp_token();
        self.note = if self.running {
            "Token Bearer rotado. Actualiza el cliente MCP conectado con el nuevo token."
                .to_string()
        } else {
            "Nuevo token generado. Activa el servidor local cuando quieras conectar tu IA."
                .to_string()
        };
    }

    pub fn authorize_bearer(&self, auth_header: Option<&str>) -> bool {
        let Some(raw) = auth_header else {
            return false;
        };
        let trimmed = raw.trim();
        let Some(token) = trimmed
            .strip_prefix("Bearer ")
            .or_else(|| trimmed.strip_prefix("bearer "))
        else {
            return false;
        };
        constant_time_eq(token.trim().as_bytes(), self.bearer_token.as_bytes())
    }
}

pub fn generate_mcp_token() -> String {
    let mut bytes = [0u8; 24];
    OsRng.fill_bytes(&mut bytes);
    format!("bc_mcp_{}", URL_SAFE_NO_PAD.encode(bytes))
}

pub fn masked_token_preview(token: &str) -> String {
    let tail: String = token
        .chars()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    if tail.is_empty() {
        "bc_mcp_••••".to_string()
    } else {
        format!("bc_mcp_••••{}", tail)
    }
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    let max_len = a.len().max(b.len());
    let mut diff = a.len() ^ b.len();
    for i in 0..max_len {
        let ab = *a.get(i).unwrap_or(&0);
        let bb = *b.get(i).unwrap_or(&0);
        diff |= usize::from(ab ^ bb);
    }
    diff == 0
}

pub async fn bind_local_mcp_listener() -> Result<(TcpListener, u16), String> {
    let listener = match TcpListener::bind(("127.0.0.1", DEFAULT_LOCAL_MCP_PORT)).await {
        Ok(l) => l,
        Err(_) => TcpListener::bind(("127.0.0.1", 0))
            .await
            .map_err(|e| format!("No se pudo abrir el servidor MCP local: {}", e))?,
    };
    let port = listener
        .local_addr()
        .map_err(|e| format!("No se pudo leer el puerto MCP local: {}", e))?
        .port();
    Ok((listener, port))
}

pub async fn serve_local_mcp_loop(listener: TcpListener, state: SharedAppState) {
    while let Ok((stream, _)) = listener.accept().await {
        let st = state.clone();
        tokio::spawn(async move {
            let _ = handle_connection(stream, st).await;
        });
    }
}

#[derive(Debug, Deserialize)]
struct RpcRequest {
    #[allow(dead_code)]
    jsonrpc: Option<String>,
    #[serde(default)]
    id: Option<Value>,
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Debug, Serialize)]
struct RpcResponse {
    jsonrpc: &'static str,
    id: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    result: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<RpcError>,
}

#[derive(Debug, Serialize)]
struct RpcError {
    code: i64,
    message: String,
}

struct ParsedHttpRequest {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

async fn read_http_request(socket: &mut TcpStream) -> Result<ParsedHttpRequest, (u16, &'static str)> {
    let mut buf = Vec::with_capacity(4096);
    let mut tmp = [0u8; 2048];
    let header_end = loop {
        if let Some(pos) = find_header_end(&buf) {
            break pos;
        }
        if buf.len() >= MAX_HTTP_HEADER_BYTES {
            return Err((431, "Headers exceed 16 KiB limit"));
        }
        let read_res = tokio::time::timeout(
            std::time::Duration::from_secs(10),
            socket.read(&mut tmp),
        )
        .await
        .map_err(|_| (408, "Request timeout"))?
        .map_err(|_| (400, "Socket read error"))?;
        if read_res == 0 {
            return Err((400, "Empty connection"));
        }
        buf.extend_from_slice(&tmp[..read_res]);
    };

    let header_text = String::from_utf8_lossy(&buf[..header_end]);
    let mut lines = header_text.split("\r\n");
    let request_line = lines.next().ok_or((400, "Missing request line"))?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next().ok_or((400, "Missing HTTP method"))?.to_uppercase();
    let target = parts.next().ok_or((400, "Missing request path"))?;
    let path = target.split('?').next().unwrap_or("/").to_string();

    let mut headers = HashMap::new();
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            headers.insert(k.trim().to_lowercase(), v.trim().to_string());
        }
    }

    let content_len = headers
        .get("content-length")
        .and_then(|v| v.parse::<usize>().ok())
        .unwrap_or(0);
    if content_len > MAX_HTTP_BODY_BYTES {
        return Err((413, "Request body exceeds 64 KiB limit"));
    }

    let body_start = header_end + 4;
    while buf.len() < body_start + content_len {
        let read_res = tokio::time::timeout(
            std::time::Duration::from_secs(10),
            socket.read(&mut tmp),
        )
        .await
        .map_err(|_| (408, "Body read timeout"))?
        .map_err(|_| (400, "Body read error"))?;
        if read_res == 0 {
            return Err((400, "Truncated HTTP body"));
        }
        buf.extend_from_slice(&tmp[..read_res]);
        if buf.len() > body_start + MAX_HTTP_BODY_BYTES {
            return Err((413, "Request body exceeds 64 KiB limit"));
        }
    }

    let body = buf[body_start..body_start + content_len].to_vec();
    Ok(ParsedHttpRequest {
        method,
        path,
        headers,
        body,
    })
}

fn allowed_local_origin(origin: Option<&str>) -> Option<&str> {
    let orig = origin?.trim();
    if orig.starts_with("http://localhost:")
        || orig == "http://localhost"
        || orig.starts_with("https://localhost:")
        || orig == "https://localhost"
        || orig.starts_with("http://127.0.0.1:")
        || orig == "http://127.0.0.1"
        || orig == "tauri://localhost"
        || orig == "http://tauri.localhost"
    {
        Some(orig)
    } else {
        None
    }
}

async fn write_http_response(
    socket: &mut TcpStream,
    status_line: &str,
    content_type: &str,
    extra_headers: &[(&str, &str)],
    origin: Option<&str>,
    body: &str,
) -> Result<(), std::io::Error> {
    let mut headers = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n",
        status_line,
        content_type,
        body.len()
    );
    if let Some(allowed) = allowed_local_origin(origin) {
        headers.push_str(&format!(
            "Access-Control-Allow-Origin: {}\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Authorization, Content-Type, Mcp-Session-Id\r\nVary: Origin\r\n",
            allowed
        ));
    }
    for (k, v) in extra_headers {
        headers.push_str(&format!("{}: {}\r\n", k, v));
    }
    headers.push_str("\r\n");
    socket.write_all(headers.as_bytes()).await?;
    if !body.is_empty() {
        socket.write_all(body.as_bytes()).await?;
    }
    socket.shutdown().await
}

async fn handle_connection(mut socket: TcpStream, state: SharedAppState) -> Result<(), std::io::Error> {
    let req = match read_http_request(&mut socket).await {
        Ok(r) => r,
        Err((code, msg)) => {
            let status = match code {
                408 => "408 Request Timeout",
                413 => "413 Payload Too Large",
                431 => "431 Request Header Fields Too Large",
                _ => "400 Bad Request",
            };
            let body = json!({ "error": msg }).to_string();
            return write_http_response(&mut socket, status, "application/json", &[], None, &body)
                .await;
        }
    };

    let origin = req.headers.get("origin").map(String::as_str);

    if req.method == "OPTIONS" {
        return write_http_response(&mut socket, "204 No Content", "text/plain", &[], origin, "")
            .await;
    }

    if req.method == "GET" && req.path == "/health" {
        let body = json!({
            "service": "belo-copilot-mcp",
            "status": "ok",
            "protocolVersion": MCP_PROTOCOL_VERSION,
        })
        .to_string();
        return write_http_response(
            &mut socket,
            "200 OK",
            "application/json; charset=utf-8",
            &[],
            origin,
            &body,
        )
        .await;
    }

    if req.method != "POST" || (req.path != "/mcp" && req.path != "/") {
        let body = json!({ "error": "Not found. Use POST /mcp or GET /health." }).to_string();
        return write_http_response(
            &mut socket,
            "404 Not Found",
            "application/json; charset=utf-8",
            &[],
            origin,
            &body,
        )
        .await;
    }

    let authorized = {
        let guard = state.lock().await;
        guard
            .local_mcp
            .authorize_bearer(req.headers.get("authorization").map(String::as_str))
    };
    if !authorized {
        let body = json!({
            "jsonrpc": "2.0",
            "id": Value::Null,
            "error": {
                "code": -32001,
                "message": "Unauthorized: missing or invalid Bearer token."
            }
        })
        .to_string();
        return write_http_response(
            &mut socket,
            "401 Unauthorized",
            "application/json; charset=utf-8",
            &[("WWW-Authenticate", "Bearer realm=\"belo-copilot-mcp\"")],
            origin,
            &body,
        )
        .await;
    }

    let rpc: RpcRequest = match serde_json::from_slice(&req.body) {
        Ok(parsed) => parsed,
        Err(err) => {
            let body = serde_json::to_string(&RpcResponse {
                jsonrpc: "2.0",
                id: Value::Null,
                result: None,
                error: Some(RpcError {
                    code: -32700,
                    message: format!("Invalid JSON-RPC payload: {}", err),
                }),
            })
            .unwrap_or_default();
            return write_http_response(
                &mut socket,
                "400 Bad Request",
                "application/json; charset=utf-8",
                &[],
                origin,
                &body,
            )
            .await;
        }
    };

    if rpc.id.is_none() || rpc.method.starts_with("notifications/") {
        let mut guard = state.lock().await;
        guard.local_mcp.requests_served += 1;
        return write_http_response(&mut socket, "202 Accepted", "text/plain", &[], origin, "").await;
    }

    let req_id = rpc.id.clone().unwrap_or(Value::Null);
    let response = dispatch_rpc(&state, req_id, &rpc.method, rpc.params).await;
    let body = serde_json::to_string(&response).unwrap_or_default();
    write_http_response(
        &mut socket,
        "200 OK",
        "application/json; charset=utf-8",
        &[],
        origin,
        &body,
    )
    .await
}

async fn dispatch_rpc(
    state: &SharedAppState,
    id: Value,
    method: &str,
    params: Value,
) -> RpcResponse {
    {
        let mut guard = state.lock().await;
        guard.local_mcp.requests_served += 1;
    }

    match method {
        "initialize" => {
            let client_name = params
                .get("clientInfo")
                .and_then(|c| c.get("name"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            {
                let mut guard = state.lock().await;
                if let Some(ref name) = client_name {
                    guard.local_mcp.last_client_name = Some(name.clone());
                }
                let mode = guard.mode;
                guard.active_store_mut().record_trace(
                    "local_mcp_initialize",
                    mode,
                    "200 OK",
                    4,
                    format!("client={}", client_name.as_deref().unwrap_or("unknown")),
                    format!("protocolVersion={}", MCP_PROTOCOL_VERSION),
                );
            }
            RpcResponse {
                jsonrpc: "2.0",
                id,
                result: Some(json!({
                    "protocolVersion": MCP_PROTOCOL_VERSION,
                    "capabilities": {
                        "tools": {},
                        "resources": {},
                        "prompts": {}
                    },
                    "serverInfo": {
                        "name": "belo-copilot-mcp",
                        "version": env!("CARGO_PKG_VERSION")
                    }
                })),
                error: None,
            }
        }
        "ping" => RpcResponse {
            jsonrpc: "2.0",
            id,
            result: Some(json!({})),
            error: None,
        },
        "tools/list" => RpcResponse {
            jsonrpc: "2.0",
            id,
            result: Some(json!({ "tools": tool_definitions() })),
            error: None,
        },
        "tools/call" => {
            let name = params
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            if name.is_empty() {
                return RpcResponse {
                    jsonrpc: "2.0",
                    id,
                    result: None,
                    error: Some(RpcError {
                        code: -32602,
                        message: "Missing params.name in tools/call".to_string(),
                    }),
                };
            }
            let tool_result = execute_mcp_tool(state, &name, args).await;
            RpcResponse {
                jsonrpc: "2.0",
                id,
                result: Some(tool_result),
                error: None,
            }
        }
        "resources/list" => RpcResponse {
            jsonrpc: "2.0",
            id,
            result: Some(json!({ "resources": resource_definitions() })),
            error: None,
        },
        "resources/read" => {
            let uri = params
                .get("uri")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            match read_mcp_resource(state, uri).await {
                Ok(content) => RpcResponse {
                    jsonrpc: "2.0",
                    id,
                    result: Some(json!({ "contents": [content] })),
                    error: None,
                },
                Err(msg) => RpcResponse {
                    jsonrpc: "2.0",
                    id,
                    result: None,
                    error: Some(RpcError {
                        code: -32602,
                        message: msg,
                    }),
                },
            }
        }
        "prompts/list" => RpcResponse {
            jsonrpc: "2.0",
            id,
            result: Some(json!({ "prompts": prompt_definitions() })),
            error: None,
        },
        "prompts/get" => {
            let name = params
                .get("name")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            match build_mcp_prompt(state, name, &args).await {
                Ok(prompt_obj) => RpcResponse {
                    jsonrpc: "2.0",
                    id,
                    result: Some(prompt_obj),
                    error: None,
                },
                Err(msg) => RpcResponse {
                    jsonrpc: "2.0",
                    id,
                    result: None,
                    error: Some(RpcError {
                        code: -32602,
                        message: msg,
                    }),
                },
            }
        }
        _ => RpcResponse {
            jsonrpc: "2.0",
            id,
            result: None,
            error: Some(RpcError {
                code: -32601,
                message: format!("Method not found: {}", method),
            }),
        },
    }
}

fn tool_ok(payload: Value) -> Value {
    let text = serde_json::to_string_pretty(&payload).unwrap_or_else(|_| payload.to_string());
    json!({
        "content": [{ "type": "text", "text": text }],
        "structuredContent": payload,
        "isError": false
    })
}

fn tool_err(message: impl Into<String>) -> Value {
    json!({
        "content": [{ "type": "text", "text": message.into() }],
        "isError": true
    })
}

fn parse_operation_kind(raw: &str) -> Result<OperationKind, String> {
    match raw.trim() {
        "convertCurrency" | "convert_currency" => Ok(OperationKind::ConvertCurrency),
        "fundPiggyBank" | "fund_piggy_bank" => Ok(OperationKind::FundPiggyBank),
        "transferBelotag" | "transfer_belotag" => Ok(OperationKind::TransferBelotag),
        "transferCvu" | "transfer_cvu" => Ok(OperationKind::TransferCvu),
        "withdrawPix" | "withdraw_pix" => Ok(OperationKind::WithdrawPix),
        "transferCrypto" | "transfer_crypto" => Ok(OperationKind::TransferCrypto),
        other => Err(format!(
            "Operación '{}' desconocida. Usa: convertCurrency, fundPiggyBank, transferBelotag, transferCvu, withdrawPix o transferCrypto.",
            other
        )),
    }
}

fn parse_currency_arg(raw: &str) -> Result<Currency, String> {
    Currency::from_str_loose(raw).ok_or_else(|| {
        format!(
            "Moneda '{}' no soportada. Usa ARS, USDC, USDT, BRL, BTC o ETH.",
            raw
        )
    })
}

fn parse_routine_freq(raw: &str) -> Result<RoutineFrequency, String> {
    match raw.trim().to_lowercase().as_str() {
        "daily" | "diario" => Ok(RoutineFrequency::Daily),
        "weekdays" | "habiles" => Ok(RoutineFrequency::Weekdays),
        "weekly" | "semanal" => Ok(RoutineFrequency::Weekly),
        other => Err(format!(
            "Frecuencia '{}' inválida. Usa daily, weekdays o weekly.",
            other
        )),
    }
}

fn json_amount_to_string(v: &Value) -> Result<String, String> {
    match v {
        Value::String(s) => Ok(s.clone()),
        Value::Number(n) => Ok(n.to_string()),
        _ => Err("Falta un monto numérico válido en arguments.amount.".to_string()),
    }
}

fn convert_with_live_or_ref(
    live_rates: Option<&LiveMarketRates>,
    src: Currency,
    dst: Currency,
    amount: Decimal,
) -> Result<(Decimal, String, Decimal, bool), String> {
    if src == dst {
        return Ok((
            dec!(1.0),
            format!("1 {} = 1 {}", src.code(), dst.code()),
            amount.round_dp(2),
            false,
        ));
    }

    if let Some(market) = live_rates {
        let find_pair = |code: &str| market.rates.iter().find(|r| r.pair_code == code);

        if matches!(src, Currency::Ars) && matches!(dst, Currency::Usdc | Currency::Usdt) {
            if let Some(r) = find_pair("USDC/ARS").or_else(|| find_pair("USDT/ARS")) {
                if r.ask > Decimal::ZERO {
                    let target = amount
                        .checked_div(r.ask)
                        .ok_or_else(|| "Overflow en conversión ARS->USD.".to_string())?;
                    let rate = target.checked_div(amount).unwrap_or(Decimal::ZERO).round_dp(6);
                    return Ok((
                        rate,
                        format!("1 {} = {} ARS (Belo ask)", dst.code(), r.ask.round_dp(2)),
                        target.round_dp(2),
                        market.is_live,
                    ));
                }
            }
        } else if matches!(src, Currency::Usdc | Currency::Usdt) && matches!(dst, Currency::Ars) {
            if let Some(r) = find_pair("USDC/ARS").or_else(|| find_pair("USDT/ARS")) {
                let target = amount
                    .checked_mul(r.bid)
                    .ok_or_else(|| "Overflow en conversión USD->ARS.".to_string())?;
                return Ok((
                    r.bid.round_dp(6),
                    format!("1 {} = {} ARS (Belo bid)", src.code(), r.bid.round_dp(2)),
                    target.round_dp(2),
                    market.is_live,
                ));
            }
        } else if matches!(src, Currency::Ars) && matches!(dst, Currency::Brl) {
            if let Some(r) = find_pair("BRL/ARS") {
                if r.ask > Decimal::ZERO {
                    let target = amount
                        .checked_div(r.ask)
                        .ok_or_else(|| "Overflow en conversión ARS->BRL.".to_string())?;
                    let rate = target.checked_div(amount).unwrap_or(Decimal::ZERO).round_dp(6);
                    return Ok((
                        rate,
                        format!("1 BRL = {} ARS (Belo ask)", r.ask.round_dp(2)),
                        target.round_dp(2),
                        market.is_live,
                    ));
                }
            }
        } else if matches!(src, Currency::Brl) && matches!(dst, Currency::Ars) {
            if let Some(r) = find_pair("BRL/ARS") {
                let target = amount
                    .checked_mul(r.bid)
                    .ok_or_else(|| "Overflow en conversión BRL->ARS.".to_string())?;
                return Ok((
                    r.bid.round_dp(6),
                    format!("1 BRL = {} ARS (Belo bid)", r.bid.round_dp(2)),
                    target.round_dp(2),
                    market.is_live,
                ));
            }
        }
    }

    let (rate, label, target) = compute_conversion(src, dst, amount)?;
    Ok((rate, label, target, false))
}

fn count_routine_runs_in_window(freq: RoutineFrequency, days: u32) -> u32 {
    if days == 0 {
        return 0;
    }
    match freq {
        RoutineFrequency::Daily => days,
        RoutineFrequency::Weekly => ((days - 1) / 7) + 1,
        RoutineFrequency::Weekdays => {
            let today = Utc::now().date_naive();
            let mut count = 0u32;
            for offset in 1..=i64::from(days) {
                let day = today + Duration::days(offset);
                if matches!(
                    day.weekday(),
                    Weekday::Mon | Weekday::Tue | Weekday::Wed | Weekday::Thu | Weekday::Fri
                ) {
                    count += 1;
                }
            }
            count
        }
    }
}

async fn execute_mcp_tool(state: &SharedAppState, name: &str, args: Value) -> Value {
    match name {
        "get_belo_balances" => {
            let mut guard = state.lock().await;
            let mode = guard.mode;
            guard.active_store_mut().record_trace(
                "local_mcp:get_belo_balances",
                mode,
                "200 OK",
                3,
                "{}".to_string(),
                "Saldos consultados vía MCP local".to_string(),
            );
            let snap = guard.snapshot();
            tool_ok(json!({
                "mode": snap.mode,
                "totalUsdDisplay": snap.total_usd_display,
                "balances": snap.balances,
                "oauthConnected": snap.oauth_status.connected
            }))
        }
        "get_belo_live_rates" => {
            let force_refresh = args
                .get("refresh")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let (has_rates, http) = {
                let guard = state.lock().await;
                (guard.live_rates.is_some(), guard.live_mcp.http_client())
            };
            if force_refresh || !has_rates {
                if let Ok((rates, mut trace)) = BeloMcpLiveClient::fetch_live_market_rates(&http).await {
                    trace.tool_name = "local_mcp:get_belo_live_rates".to_string();
                    let mut guard = state.lock().await;
                    guard.apply_live_rates(rates.clone(), trace);
                    return tool_ok(json!(rates));
                }
            }
            let mut guard = state.lock().await;
            let mode = guard.mode;
            if let Some(existing) = guard.live_rates.clone() {
                guard.active_store_mut().record_trace(
                    "local_mcp:get_belo_live_rates",
                    mode,
                    "200 OK",
                    2,
                    format!("refresh={}", force_refresh),
                    "Tasas cacheadas devueltas".to_string(),
                );
                tool_ok(json!(existing))
            } else {
                guard.active_store_mut().record_trace(
                    "local_mcp:get_belo_live_rates",
                    mode,
                    "OFFLINE",
                    0,
                    format!("refresh={}", force_refresh),
                    "Sin acceso a api.belo.app/public/price".to_string(),
                );
                tool_err("No se pudieron consultar cotizaciones en vivo en este momento y no hay caché previo.")
            }
        }
        "get_spending_rules" => {
            let mut guard = state.lock().await;
            let mode = guard.mode;
            let summary = format!("panicFrozen={}", guard.rules.panic_frozen);
            guard.active_store_mut().record_trace(
                "local_mcp:get_spending_rules",
                mode,
                "200 OK",
                2,
                "{}".to_string(),
                summary,
            );
            tool_ok(json!({
                "mode": guard.mode,
                "rules": guard.rules,
                "securityBoundary": {
                    "humanOtpMandatory": true,
                    "externalAiCanApproveOtp": false,
                    "externalAiCanRaiseLimits": false,
                    "externalAiCanUnfreezePanic": false
                }
            }))
        }
        "list_piggy_banks" => {
            let mut guard = state.lock().await;
            let mode = guard.mode;
            let summary = format!("{} alcancías", guard.active_store().piggy_banks.len());
            guard.active_store_mut().record_trace(
                "local_mcp:list_piggy_banks",
                mode,
                "200 OK",
                2,
                "{}".to_string(),
                summary,
            );
            tool_ok(json!({
                "mode": guard.mode,
                "piggyBanks": guard.active_store().piggy_banks
            }))
        }
        "list_scheduled_routines" => {
            let mut guard = state.lock().await;
            let mode = guard.mode;
            let summary = format!("{} rutinas", guard.routines.len());
            guard.active_store_mut().record_trace(
                "local_mcp:list_scheduled_routines",
                mode,
                "200 OK",
                2,
                "{}".to_string(),
                summary,
            );
            tool_ok(json!({
                "routines": guard.routines
            }))
        }
        "search_trusted_contacts" => {
            let query = args
                .get("query")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_lowercase();
            let mut guard = state.lock().await;
            let mode = guard.mode;
            let matched: Vec<_> = guard
                .active_store()
                .contacts
                .iter()
                .filter(|c| {
                    query.is_empty()
                        || c.name.to_lowercase().contains(&query)
                        || c.handle.to_lowercase().contains(&query)
                })
                .cloned()
                .collect();
            guard.active_store_mut().record_trace(
                "local_mcp:search_trusted_contacts",
                mode,
                "200 OK",
                2,
                format!("query={}", query),
                format!("{} contactos", matched.len()),
            );
            tool_ok(json!({ "contacts": matched }))
        }
        "get_audit_log" => {
            let limit = args
                .get("limit")
                .and_then(|v| v.as_u64())
                .map(|n| (n as usize).clamp(1, 50))
                .unwrap_or(10);
            let mut guard = state.lock().await;
            let mode = guard.mode;
            let entries: Vec<_> = guard
                .active_store()
                .audit_log
                .iter()
                .take(limit)
                .cloned()
                .collect();
            guard.active_store_mut().record_trace(
                "local_mcp:get_audit_log",
                mode,
                "200 OK",
                2,
                format!("limit={}", limit),
                format!("{} entradas", entries.len()),
            );
            tool_ok(json!({ "entries": entries }))
        }
        "convert_amount_preview" => {
            let amount_raw = match args.get("amount").map(json_amount_to_string).transpose() {
                Ok(Some(v)) => v,
                Ok(None) => return tool_err("Falta parámetro requerido: amount."),
                Err(e) => return tool_err(e),
            };
            let amount = match parse_validated_amount(&amount_raw) {
                Ok(a) => a,
                Err(e) => return tool_err(e),
            };
            let from_cur = match args
                .get("from_currency")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Falta parámetro from_currency.".to_string())
                .and_then(parse_currency_arg)
            {
                Ok(c) => c,
                Err(e) => return tool_err(e),
            };
            let to_cur = match args
                .get("to_currency")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Falta parámetro to_currency.".to_string())
                .and_then(parse_currency_arg)
            {
                Ok(c) => c,
                Err(e) => return tool_err(e),
            };

            let mut guard = state.lock().await;
            match convert_with_live_or_ref(guard.live_rates.as_ref(), from_cur, to_cur, amount) {
                Ok((rate, rate_label, target_amount, used_live)) => {
                    let fee_pct = dec!(0.35);
                    let fee_src = amount
                        .checked_mul(fee_pct)
                        .and_then(|v| v.checked_div(dec!(100)))
                        .unwrap_or(Decimal::ZERO)
                        .round_dp(2);
                    let mode = guard.mode;
                    guard.active_store_mut().record_trace(
                        "local_mcp:convert_amount_preview",
                        mode,
                        "200 OK",
                        2,
                        format!("{} {} -> {}", amount, from_cur.code(), to_cur.code()),
                        format!("{} {}", target_amount, to_cur.code()),
                    );
                    tool_ok(json!({
                        "sourceCurrency": from_cur,
                        "targetCurrency": to_cur,
                        "sourceAmount": format!("{:.2}", amount.round_dp(2)),
                        "targetAmount": format!("{:.2}", target_amount.round_dp(2)),
                        "estimatedFeeSource": format!("{:.2}", fee_src),
                        "feePercent": format!("{:.2}", fee_pct),
                        "exchangeRateDisplay": rate.to_string(),
                        "rateLabel": rate_label,
                        "usedLiveBeloRates": used_live,
                        "dryRun": true
                    }))
                }
                Err(e) => tool_err(e),
            }
        }
        "simulate_policy_check" => {
            let kind_raw = match args.get("kind").and_then(|v| v.as_str()) {
                Some(k) => k,
                None => return tool_err("Falta parámetro requerido: kind."),
            };
            let kind = match parse_operation_kind(kind_raw) {
                Ok(k) => k,
                Err(e) => return tool_err(e),
            };
            let src = match args
                .get("source_currency")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Falta parámetro source_currency.".to_string())
                .and_then(parse_currency_arg)
            {
                Ok(c) => c,
                Err(e) => return tool_err(e),
            };
            let dst = match args
                .get("target_currency")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Falta parámetro target_currency.".to_string())
                .and_then(parse_currency_arg)
            {
                Ok(c) => c,
                Err(e) => return tool_err(e),
            };
            let amount_raw = match args.get("amount").map(json_amount_to_string).transpose() {
                Ok(Some(v)) => v,
                Ok(None) => return tool_err("Falta parámetro amount.".to_string()),
                Err(e) => return tool_err(e),
            };
            let amount = match parse_validated_amount(&amount_raw) {
                Ok(a) => a,
                Err(e) => return tool_err(e),
            };
            let recipient_label = args
                .get("recipient_label")
                .and_then(|v| v.as_str())
                .unwrap_or("Cuenta Belo");
            let piggy_id = args.get("piggy_bank_id").and_then(|v| v.as_str());

            let guard = state.lock().await;
            let store = guard.active_store();
            let intent = match build_structured_intent(
                format!("dryrun-{}", &Uuid::new_v4().to_string()[..8]),
                kind,
                src,
                dst,
                amount,
                recipient_label,
                piggy_id,
                &store.piggy_banks,
                "Simulación MCP",
            ) {
                Ok(i) => i,
                Err(e) => return tool_err(e),
            };
            let quote: BeloQuote = match build_pure_quote(&intent) {
                Ok(q) => q,
                Err(e) => return tool_err(e),
            };
            let eval = evaluate_policy(
                &intent,
                &quote,
                &guard.rules,
                &store.balances,
                &store.contacts,
                &store.executed_idempotency_keys,
            );
            let (plain_title, plain_explanation) =
                build_plain_spanish_explanation(&intent, &quote, eval.blocked_reason.as_deref());
            tool_ok(json!({
                "dryRun": true,
                "verdict": eval.verdict,
                "allowedToPropose": eval.verdict == PolicyVerdict::NeedsHumanApproval,
                "blockedReason": eval.blocked_reason,
                "plainTitle": plain_title,
                "plainExplanation": plain_explanation,
                "quote": {
                    "sourceAmount": quote.source_amount.round_dp(2).to_string(),
                    "targetAmount": quote.target_amount.round_dp(2).to_string(),
                    "usdEquivalent": quote.usd_equivalent.round_dp(2).to_string(),
                    "feePercent": quote.fee_percent.round_dp(2).to_string(),
                    "rateLabel": quote.rate_label
                },
                "checks": eval.checks
            }))
        }
        "forecast_routines_cashflow" => {
            let days = args
                .get("days")
                .and_then(|v| v.as_u64())
                .map(|d| u32::try_from(d).unwrap_or(30).clamp(1, 30))
                .unwrap_or(7);
            let mut guard = state.lock().await;
            let (liquid_usd, items, total_projected_usd, daily_limit, mode) = {
                let store = guard.active_store();
                let mut liquid = Decimal::ZERO;
                for b in &store.balances {
                    liquid = liquid.checked_add(b.usd_equivalent).unwrap_or(liquid);
                }
                let mut proj_total = Decimal::ZERO;
                let mut breakdown = Vec::new();
                for r in &guard.routines {
                    if !r.enabled {
                        continue;
                    }
                    let runs = count_routine_runs_in_window(r.frequency, days);
                    let per_run_usd = r.source_currency.to_usd(r.amount);
                    let subtotal_usd = per_run_usd
                        .checked_mul(Decimal::from(runs))
                        .unwrap_or(Decimal::MAX)
                        .round_dp(2);
                    proj_total = proj_total.checked_add(subtotal_usd).unwrap_or(proj_total);
                    breakdown.push(json!({
                        "routineId": r.id,
                        "label": r.label,
                        "frequency": r.frequency,
                        "scheduledRuns": runs,
                        "perRunAmount": r.amount.round_dp(2).to_string(),
                        "sourceCurrency": r.source_currency,
                        "projectedUsd": subtotal_usd.to_string(),
                    }));
                }
                (
                    liquid.round_dp(2),
                    breakdown,
                    proj_total.round_dp(2),
                    guard.rules.daily_limit_usd,
                    guard.mode,
                )
            };
            let covered = liquid_usd >= total_projected_usd;
            let shortfall = if covered {
                Decimal::ZERO
            } else {
                total_projected_usd
                    .checked_sub(liquid_usd)
                    .unwrap_or(Decimal::ZERO)
                    .round_dp(2)
            };
            guard.active_store_mut().record_trace(
                "local_mcp:forecast_routines_cashflow",
                mode,
                "200 OK",
                3,
                format!("days={}", days),
                format!("projected={} USD covered={}", total_projected_usd, covered),
            );
            tool_ok(json!({
                "horizonDays": days,
                "availableLiquidUsd": liquid_usd.to_string(),
                "totalProjectedUsd": total_projected_usd.to_string(),
                "covered": covered,
                "shortfallUsd": shortfall.to_string(),
                "dailyLimitUsd": daily_limit.round_dp(2).to_string(),
                "routines": items
            }))
        }
        "propose_money_movement" => {
            let scope_ok = {
                let guard = state.lock().await;
                guard.local_mcp.scope == LocalMcpScope::ProposeOnly
            };
            if !scope_ok {
                return tool_err(
                    "Permiso denegado: el servidor MCP local está en modo Solo lectura. Habilita 'Lectura + Proponer' en Apartado Pro para crear propuestas.",
                );
            }

            let kind_raw = match args.get("kind").and_then(|v| v.as_str()) {
                Some(k) => k,
                None => return tool_err("Falta parámetro requerido: kind."),
            };
            let kind = match parse_operation_kind(kind_raw) {
                Ok(k) => k,
                Err(e) => return tool_err(e),
            };
            let src = match args
                .get("source_currency")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Falta parámetro source_currency.".to_string())
                .and_then(parse_currency_arg)
            {
                Ok(c) => c,
                Err(e) => return tool_err(e),
            };
            let dst = match args
                .get("target_currency")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Falta parámetro target_currency.".to_string())
                .and_then(parse_currency_arg)
            {
                Ok(c) => c,
                Err(e) => return tool_err(e),
            };
            let amount_raw = match args.get("amount").map(json_amount_to_string).transpose() {
                Ok(Some(v)) => v,
                Ok(None) => return tool_err("Falta parámetro amount.".to_string()),
                Err(e) => return tool_err(e),
            };
            let recipient_label = args
                .get("recipient_label")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let piggy_bank_id = args
                .get("piggy_bank_id")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let agent_name = args
                .get("agent_name")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("IA externa");

            let mut guard = state.lock().await;
            let mode = guard.mode;
            if let Err(e) = guard.run_propose_structured_action(StructuredActionRequest {
                kind,
                source_currency: src,
                target_currency: dst,
                amount: amount_raw,
                recipient_label,
                piggy_bank_id,
            }) {
                return tool_err(e);
            }

            let summary = guard
                .active_proposal
                .as_ref()
                .map(|p| format!("{} ({:?})", p.plain_title, p.status))
                .unwrap_or_else(|| "propuesta creada".to_string());
            guard.active_store_mut().record_trace(
                "local_mcp:propose_money_movement",
                mode,
                "PROPOSED",
                8,
                format!("agent={}", agent_name),
                summary,
            );

            let Some(prop) = guard.active_proposal.clone() else {
                return tool_err("No se pudo generar la propuesta.");
            };
            tool_ok(json!({
                "proposal": prop,
                "requiresHumanOtp": prop.status == ProposalStatus::AwaitingHumanApproval,
                "initiatedByAgent": agent_name,
                "nextStepForUser": "La persona debe revisar y confirmar manualmente con su enlace y código Belo de 6 dígitos dentro de belo Copilot."
            }))
        }
        "propose_scheduled_routine" => {
            let scope_ok = {
                let guard = state.lock().await;
                guard.local_mcp.scope == LocalMcpScope::ProposeOnly
            };
            if !scope_ok {
                return tool_err(
                    "Permiso denegado: el servidor MCP local está en modo Solo lectura. Habilita 'Lectura + Proponer' en Apartado Pro para crear rutinas.",
                );
            }

            let label = match args.get("label").and_then(|v| v.as_str()) {
                Some(l) => l.to_string(),
                None => return tool_err("Falta parámetro requerido: label."),
            };
            let kind = match args
                .get("kind")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Falta parámetro kind.".to_string())
                .and_then(parse_operation_kind)
            {
                Ok(k) => k,
                Err(e) => return tool_err(e),
            };
            let src = match args
                .get("source_currency")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Falta parámetro source_currency.".to_string())
                .and_then(parse_currency_arg)
            {
                Ok(c) => c,
                Err(e) => return tool_err(e),
            };
            let dst = match args
                .get("target_currency")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Falta parámetro target_currency.".to_string())
                .and_then(parse_currency_arg)
            {
                Ok(c) => c,
                Err(e) => return tool_err(e),
            };
            let amount = match args.get("amount").map(json_amount_to_string).transpose() {
                Ok(Some(v)) => v,
                Ok(None) => return tool_err("Falta parámetro amount.".to_string()),
                Err(e) => return tool_err(e),
            };
            let recipient_label = args
                .get("recipient_label")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let piggy_bank_id = args
                .get("piggy_bank_id")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let frequency = match args
                .get("frequency")
                .and_then(|v| v.as_str())
                .ok_or_else(|| "Falta parámetro frequency.".to_string())
                .and_then(parse_routine_freq)
            {
                Ok(f) => f,
                Err(e) => return tool_err(e),
            };
            let time_hhmm = args
                .get("time_hhmm")
                .and_then(|v| v.as_str())
                .unwrap_or("07:00")
                .to_string();

            let mut guard = state.lock().await;
            match guard.run_create_routine(CreateRoutineRequest {
                label,
                kind,
                source_currency: src,
                target_currency: dst,
                amount,
                recipient_label,
                piggy_bank_id,
                frequency,
                time_hhmm,
            }) {
                Ok(rt) => tool_ok(json!({
                    "routine": rt,
                    "requirePushConfirmation": true
                })),
                Err(e) => tool_err(e),
            }
        }
        "get_proposal_status" => {
            let pid = args.get("proposal_id").and_then(|v| v.as_str());
            let guard = state.lock().await;
            if let Some(prop) = guard.active_proposal.as_ref() {
                if pid.is_none() || pid == Some(prop.id.as_str()) {
                    return tool_ok(json!({
                        "found": true,
                        "proposalId": prop.id,
                        "status": prop.status,
                        "verdict": prop.verdict,
                        "plainTitle": prop.plain_title,
                        "blockedReason": prop.blocked_reason
                    }));
                }
            }
            tool_ok(json!({
                "found": false,
                "activeProposalId": guard.active_proposal.as_ref().map(|p| p.id.clone()),
                "recentAuditCount": guard.active_store().audit_log.len()
            }))
        }
        "trigger_panic_freeze" => {
            let reason = args
                .get("reason")
                .and_then(|v| v.as_str())
                .unwrap_or("Bloqueo preventivo solicitado por agente externo vía MCP");
            let mut guard = state.lock().await;
            guard.set_panic_frozen(true);
            let mode = guard.mode;
            guard.active_store_mut().record_trace(
                "local_mcp:trigger_panic_freeze",
                mode,
                "FROZEN",
                2,
                format!("reason={}", reason),
                "Escudo congelado por emergencia. Solo el humano puede descongelar en la app."
                    .to_string(),
            );
            tool_ok(json!({
                "panicFrozen": true,
                "reason": reason,
                "note": "Todas las operaciones quedaron congeladas. Solo el usuario humano puede descongelar desde belo Copilot."
            }))
        }
        _ => tool_err(format!("Herramienta '{}' no existe en belo-copilot-mcp.", name)),
    }
}

async fn read_mcp_resource(state: &SharedAppState, uri: &str) -> Result<Value, String> {
    let guard = state.lock().await;
    let payload = match uri {
        "belo://rules/current" => json!({ "mode": guard.mode, "rules": guard.rules }),
        "belo://rates/live" => json!({ "liveRates": guard.live_rates }),
        "belo://routines/active" => json!({ "routines": guard.routines }),
        "belo://audit/recent" => {
            json!({ "auditLog": guard.active_store().audit_log.iter().take(20).collect::<Vec<_>>() })
        }
        _ => return Err(format!("Recurso desconocido: {}", uri)),
    };
    Ok(json!({
        "uri": uri,
        "mimeType": "application/json",
        "text": serde_json::to_string_pretty(&payload).unwrap_or_else(|_| payload.to_string())
    }))
}

async fn build_mcp_prompt(state: &SharedAppState, name: &str, args: &Value) -> Result<Value, String> {
    let guard = state.lock().await;
    let snap = guard.snapshot();
    match name {
        "plan_monthly_savings" => {
            let goal = args
                .get("monthly_income_usd")
                .and_then(|v| v.as_str())
                .unwrap_or("500");
            Ok(json!({
                "description": "Planifica ahorro mensual en alcancías Belo respetando el tope diario y reglas del usuario.",
                "messages": [{
                    "role": "user",
                    "content": {
                        "type": "text",
                        "text": format!(
                            "Analiza mis alcancías actuales ({}), reglas (tope op USD {}, diario USD {}) e ingreso objetivo mensual de USD {}. Sugiere una rutina semanal usando propose_scheduled_routine sin mover plata sin mi código Belo.",
                            snap.piggy_banks.len(),
                            snap.rules.per_tx_limit_usd,
                            snap.rules.daily_limit_usd,
                            goal
                        )
                    }
                }]
            }))
        }
        "check_brazil_pix_budget" => Ok(json!({
            "description": "Revisa saldo en BRL/USDC, cotización real de BRL/ARS y límites activos antes de pagar con Pix.",
            "messages": [{
                "role": "user",
                "content": {
                    "type": "text",
                    "text": format!(
                        "Consulta get_belo_balances, get_belo_live_rates y simulate_policy_check antes de proponer cualquier pago Pix en Brasil. Saldo total actual USD {}.",
                        snap.total_usd_display
                    )
                }
            }]
        })),
        _ => Err(format!("Prompt desconocido: {}", name)),
    }
}

fn tool_definitions() -> Value {
    json!([
        {
            "name": "get_belo_balances",
            "description": "Lee saldos actuales (ARS, USDC, BRL), patrimonio total USD y si Belo MCP Real está conectado.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "get_belo_live_rates",
            "description": "Consulta cotizaciones reales en vivo de Belo (USDC/ARS, BRL/ARS, BTC/USDC, ETH/USDC) sin necesitar saldo fondeado.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "refresh": { "type": "boolean", "description": "Si es true, consulta api.belo.app/public/price en vivo (por defecto true)." }
                }
            }
        },
        {
            "name": "get_spending_rules",
            "description": "Devuelve límites por operación, presupuesto diario gastado/restante, rieles habilitados y estado del escudo.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "list_piggy_banks",
            "description": "Lista alcancías con rendimiento, balance actual y meta de ahorro.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "list_scheduled_routines",
            "description": "Lista rutinas programadas de pagos o ahorros recurrentes con confirmación humana por notificación push.",
            "inputSchema": { "type": "object", "properties": {} }
        },
        {
            "name": "search_trusted_contacts",
            "description": "Busca destinatarios verificados (@belotag, Pix, CVU/Alias) en la agenda de confianza antes de proponer un envío.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "Nombre o @handle a buscar (opcional)." }
                }
            }
        },
        {
            "name": "get_audit_log",
            "description": "Devuelve el historial determinístico de movimientos ejecutados, descartados o frenados por el escudo.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "limit": { "type": "integer", "minimum": 1, "maximum": 50 }
                }
            }
        },
        {
            "name": "convert_amount_preview",
            "description": "Calcula una conversión exacta con rust_decimal usando tasas reales en vivo de Belo si están disponibles (dry-run, no modifica estado).",
            "inputSchema": {
                "type": "object",
                "required": ["amount", "from_currency", "to_currency"],
                "properties": {
                    "amount": { "type": "string", "description": "Monto positivo a convertir." },
                    "from_currency": { "type": "string", "enum": ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"] },
                    "to_currency": { "type": "string", "enum": ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"] }
                }
            }
        },
        {
            "name": "simulate_policy_check",
            "description": "Simula las 11 reglas determinísticas de seguridad en Rust (saldo, tope por operación, diario, riel, contacto, comisión) sin modificar estado ni crear propuestas.",
            "inputSchema": {
                "type": "object",
                "required": ["kind", "source_currency", "target_currency", "amount"],
                "properties": {
                    "kind": { "type": "string", "enum": ["convertCurrency", "fundPiggyBank", "transferBelotag", "transferCvu", "withdrawPix", "transferCrypto"] },
                    "source_currency": { "type": "string", "enum": ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"] },
                    "target_currency": { "type": "string", "enum": ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"] },
                    "amount": { "type": "string" },
                    "recipient_label": { "type": "string" },
                    "piggy_bank_id": { "type": "string" }
                }
            }
        },
        {
            "name": "forecast_routines_cashflow",
            "description": "Proyecta cuánto USD requerirán las rutinas activas en los próximos N días (1..30) frente al saldo líquido actual.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "days": { "type": "integer", "minimum": 1, "maximum": 30, "default": 7 }
                }
            }
        },
        {
            "name": "propose_money_movement",
            "description": "Prepara una propuesta validada por las 11 reglas en Rust. Nunca ejecuta dinero ni saltea el código OTP humano de Belo.",
            "inputSchema": {
                "type": "object",
                "required": ["kind", "source_currency", "target_currency", "amount"],
                "properties": {
                    "kind": { "type": "string", "enum": ["convertCurrency", "fundPiggyBank", "transferBelotag", "transferCvu", "withdrawPix", "transferCrypto"] },
                    "source_currency": { "type": "string", "enum": ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"] },
                    "target_currency": { "type": "string", "enum": ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"] },
                    "amount": { "type": "string" },
                    "recipient_label": { "type": "string" },
                    "piggy_bank_id": { "type": "string" },
                    "agent_name": { "type": "string", "description": "Nombre del cliente/IA solicitante para auditoría." }
                }
            }
        },
        {
            "name": "propose_scheduled_routine",
            "description": "Crea una rutina recurrente con notificación push obligatoria de confirmación humana antes de aprobar con Belo.",
            "inputSchema": {
                "type": "object",
                "required": ["label", "kind", "source_currency", "target_currency", "amount", "frequency", "time_hhmm"],
                "properties": {
                    "label": { "type": "string" },
                    "kind": { "type": "string", "enum": ["convertCurrency", "fundPiggyBank", "transferBelotag", "transferCvu", "withdrawPix", "transferCrypto"] },
                    "source_currency": { "type": "string", "enum": ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"] },
                    "target_currency": { "type": "string", "enum": ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"] },
                    "amount": { "type": "string" },
                    "recipient_label": { "type": "string" },
                    "piggy_bank_id": { "type": "string" },
                    "frequency": { "type": "string", "enum": ["daily", "weekdays", "weekly"] },
                    "time_hhmm": { "type": "string", "description": "Hora HH:MM 24h (ej. 07:00)." }
                }
            }
        },
        {
            "name": "get_proposal_status",
            "description": "Consulta si la propuesta activa espera OTP, fue frenada por reglas o ya fue confirmada/descartada por la persona.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "proposal_id": { "type": "string" }
                }
            }
        },
        {
            "name": "trigger_panic_freeze",
            "description": "Congela inmediatamente todo movimiento del agente ante actividad sospechosa (asimétrico: una IA nunca puede descongelar).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "reason": { "type": "string" }
                }
            }
        }
    ])
}

fn resource_definitions() -> Value {
    json!([
        { "uri": "belo://rules/current", "name": "Reglas activas del escudo", "mimeType": "application/json" },
        { "uri": "belo://rates/live", "name": "Cotizaciones en vivo de Belo", "mimeType": "application/json" },
        { "uri": "belo://routines/active", "name": "Rutinas programadas", "mimeType": "application/json" },
        { "uri": "belo://audit/recent", "name": "Auditoría determinística reciente", "mimeType": "application/json" }
    ])
}

fn prompt_definitions() -> Value {
    json!([
        {
            "name": "plan_monthly_savings",
            "description": "Diseña un plan semanal hacia alcancías respetando topes y aprobación OTP.",
            "arguments": [{ "name": "monthly_income_usd", "required": false }]
        },
        {
            "name": "check_brazil_pix_budget",
            "description": "Audita liquidez, tasa real BRL/ARS y reglas antes de un pago Pix.",
            "arguments": []
        }
    ])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::AppState;
    use std::sync::Arc;
    use tokio::sync::Mutex;

    #[test]
    fn local_mcp_token_debug_is_redacted_and_constant_time_eq_works() {
        let rt = LocalMcpRuntime::default();
        let raw_token = rt.credentials().bearer_token;
        assert!(raw_token.starts_with("bc_mcp_"));
        let dbg = format!("{:?}", rt);
        assert!(!dbg.contains(&raw_token));
        assert!(dbg.contains("[REDACTED]"));

        let st = rt.status();
        assert!(!st.token_preview.contains(&raw_token));
        assert!(st.token_preview.starts_with("bc_mcp_••••"));

        assert!(constant_time_eq(b"secret-token-123", b"secret-token-123"));
        assert!(!constant_time_eq(b"secret-token-123", b"secret-token-124"));
        assert!(!constant_time_eq(b"short", b"longer-string"));
    }

    async fn http_post_json(
        port: u16,
        path: &str,
        token: Option<&str>,
        body: &str,
    ) -> (u16, Value) {
        let mut stream = TcpStream::connect(("127.0.0.1", port))
            .await
            .expect("connect to local mcp test server");
        let auth_hdr = token
            .map(|t| format!("Authorization: Bearer {}\r\n", t))
            .unwrap_or_default();
        let req = format!(
            "POST {} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n{}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            path,
            port,
            auth_hdr,
            body.len(),
            body
        );
        stream.write_all(req.as_bytes()).await.unwrap();
        let mut resp_bytes = Vec::new();
        stream.read_to_end(&mut resp_bytes).await.unwrap();
        let resp_str = String::from_utf8_lossy(&resp_bytes);
        let (hdr, json_body) = resp_str.split_once("\r\n\r\n").unwrap();
        let status_code = hdr
            .lines()
            .next()
            .unwrap()
            .split_whitespace()
            .nth(1)
            .unwrap()
            .parse::<u16>()
            .unwrap();
        let val = serde_json::from_str(json_body).unwrap_or(Value::Null);
        (status_code, val)
    }

    #[test]
    fn local_mcp_server_enforces_auth_lists_14_tools_simulates_policy_forecasts_and_blocks_bypass() {
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        rt.block_on(async {
            let shared: SharedAppState = Arc::new(Mutex::new(AppState::default()));
            let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
            let port = listener.local_addr().unwrap().port();
            let token = {
                let mut g = shared.lock().await;
                g.local_mcp.running = true;
                g.local_mcp.bound_port = port;
                g.local_mcp.scope = LocalMcpScope::ReadOnly;
                g.local_mcp.credentials().bearer_token
            };

            let srv_state = shared.clone();
            let handle = tokio::spawn(serve_local_mcp_loop(listener, srv_state));

            // 1. Unauthenticated POST fails with 401
            let (code_unauth, _) = http_post_json(
                port,
                "/mcp",
                None,
                r#"{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}"#,
            )
            .await;
            assert_eq!(code_unauth, 401);

            // 2. initialize + tools/list returns 14 tools and zero OTP/admin bypass tools
            let (code_init, init_resp) = http_post_json(
                port,
                "/mcp",
                Some(&token),
                r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"clientInfo":{"name":"TestAgent"}}}"#,
            )
            .await;
            assert_eq!(code_init, 200);
            assert_eq!(init_resp["result"]["serverInfo"]["name"], "belo-copilot-mcp");

            let (code_list, list_resp) = http_post_json(
                port,
                "/mcp",
                Some(&token),
                r#"{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}"#,
            )
            .await;
            assert_eq!(code_list, 200);
            let tools = list_resp["result"]["tools"].as_array().unwrap();
            assert_eq!(tools.len(), 14);
            let names: Vec<&str> = tools.iter().filter_map(|t| t["name"].as_str()).collect();
            assert!(!names.contains(&"approve_proposal"));
            assert!(!names.contains(&"update_rules"));
            assert!(!names.contains(&"unfreeze_panic"));

            // 3. Dry-run policy simulation blocks USD 500 without mutating balances or proposals
            let (code_sim, sim_resp) = http_post_json(
                port,
                "/mcp",
                Some(&token),
                r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"simulate_policy_check","arguments":{"kind":"transferBelotag","source_currency":"USDC","target_currency":"USDC","amount":"500","recipient_label":"@desconocido"}}}"#,
            )
            .await;
            assert_eq!(code_sim, 200);
            assert_eq!(sim_resp["result"]["structuredContent"]["allowedToPropose"], false);
            assert!(shared.lock().await.active_proposal.is_none());

            // 4. convert_amount_preview + forecast_routines_cashflow work accurately
            let (_, conv_resp) = http_post_json(
                port,
                "/mcp",
                Some(&token),
                r#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"convert_amount_preview","arguments":{"amount":"11800","from_currency":"ARS","to_currency":"USDC"}}}"#,
            )
            .await;
            assert_eq!(conv_resp["result"]["structuredContent"]["targetAmount"], "10.00");

            let (_, fc_resp) = http_post_json(
                port,
                "/mcp",
                Some(&token),
                r#"{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"forecast_routines_cashflow","arguments":{"days":7}}}"#,
            )
            .await;
            assert_eq!(fc_resp["result"]["structuredContent"]["covered"], true);

            // 5. propose_money_movement denied under ReadOnly, allowed (awaitingHumanApproval) under ProposeOnly
            let (_, prop_denied) = http_post_json(
                port,
                "/mcp",
                Some(&token),
                r#"{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"propose_money_movement","arguments":{"kind":"convertCurrency","source_currency":"ARS","target_currency":"USDC","amount":"23600","agent_name":"ClaudeDesktop"}}}"#,
            )
            .await;
            assert_eq!(prop_denied["result"]["isError"], true);

            {
                let mut g = shared.lock().await;
                g.local_mcp.scope = LocalMcpScope::ProposeOnly;
            }
            let (_, prop_ok) = http_post_json(
                port,
                "/mcp",
                Some(&token),
                r#"{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"propose_money_movement","arguments":{"kind":"convertCurrency","source_currency":"ARS","target_currency":"USDC","amount":"23600","agent_name":"ClaudeDesktop"}}}"#,
            )
            .await;
            assert_eq!(prop_ok["result"]["isError"], false);
            assert_eq!(prop_ok["result"]["structuredContent"]["requiresHumanOtp"], true);

            // 6. resources/read + prompts/get + asymmetric trigger_panic_freeze
            let (_, res_read) = http_post_json(
                port,
                "/mcp",
                Some(&token),
                r#"{"jsonrpc":"2.0","id":8,"method":"resources/read","params":{"uri":"belo://rules/current"}}"#,
            )
            .await;
            assert_eq!(res_read["result"]["contents"][0]["uri"], "belo://rules/current");

            let (_, prompt_get) = http_post_json(
                port,
                "/mcp",
                Some(&token),
                r#"{"jsonrpc":"2.0","id":9,"method":"prompts/get","params":{"name":"check_brazil_pix_budget","arguments":{}}}"#,
            )
            .await;
            assert!(prompt_get["result"]["messages"][0]["content"]["text"]
                .as_str()
                .unwrap()
                .contains("get_belo_balances"));

            let (_, freeze_resp) = http_post_json(
                port,
                "/mcp",
                Some(&token),
                r#"{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{"name":"trigger_panic_freeze","arguments":{"reason":"test"}}}"#,
            )
            .await;
            assert_eq!(freeze_resp["result"]["structuredContent"]["panicFrozen"], true);
            assert!(shared.lock().await.rules.panic_frozen);

            handle.abort();
        });
    }
}
