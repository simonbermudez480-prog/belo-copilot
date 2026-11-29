use crate::agent::{extract_number_from_text, extract_percent_from_text, normalize_spoken_spanish};
use crate::domain::{
    AssistantActionRecord, ConnectionMode, DashboardSnapshot, PaymentRail, RoutineFrequency,
    VoiceUiEffect,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use reqwest::{
    multipart::{Form, Part},
    StatusCode,
};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use std::fmt;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

pub const SOL_STT_URL: &str = "https://api.buildsol.ai/v1/audio/transcriptions";
pub const SOL_TTS_URL: &str = "https://api.buildsol.ai/v1/text-to-speech";
pub const SOL_STT_MODEL: &str = "sol-transcribe-v1";
pub const MAX_AUDIO_BASE64_LEN: usize = 14_000_000;
pub const MIN_AUDIO_BYTES: usize = 256;
pub const MAX_TTS_CHARS: usize = 800;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceStatus {
    pub configured: bool,
    pub provider: String,
    pub stt_model: String,
    pub tts_enabled: bool,
    pub hold_shortcut: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceTranscriptionResult {
    pub transcript: String,
    pub language: String,
    pub model: String,
    pub latency_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceSpeechResult {
    pub audio_base64: String,
    pub mime_type: String,
    pub latency_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VoiceExecutionResult {
    pub transcript: String,
    pub category: String,
    pub engine_used: String,
    pub provider_label: String,
    pub reply_text: String,
    pub actions_taken: Vec<AssistantActionRecord>,
    pub ui_effect: VoiceUiEffect,
    pub snapshot: DashboardSnapshot,
}

#[derive(Clone)]
pub struct SolVoiceClient {
    http: reqwest::Client,
    api_key: Option<String>,
}

/// Manual `Debug` redaction guarantees `SOL_API_KEY` is never emitted in logs or panic traces.
impl fmt::Debug for SolVoiceClient {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("SolVoiceClient")
            .field("configured", &self.api_key.is_some())
            .field("api_key", &self.api_key.as_ref().map(|_| "[REDACTED]"))
            .finish()
    }
}

#[derive(Debug, Deserialize)]
struct SolTranscriptionResponse {
    text: String,
    language: Option<String>,
    model: Option<String>,
}

#[derive(Debug, Deserialize)]
struct SolErrorEnvelope {
    error: Option<SolErrorDetail>,
}

#[derive(Debug, Deserialize)]
struct SolErrorDetail {
    code: Option<String>,
    message: Option<String>,
}

#[derive(Debug, Serialize)]
struct SolTtsRequest<'a> {
    text: &'a str,
    country: &'a str,
    gender: &'a str,
    age: &'a str,
    speed: f32,
}

impl Default for SolVoiceClient {
    fn default() -> Self {
        Self::from_env()
    }
}

impl SolVoiceClient {
    pub fn from_env() -> Self {
        Self::with_api_key(load_sol_api_key_from_env())
    }

    pub fn with_api_key(api_key: Option<String>) -> Self {
        let http = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(3))
            .timeout(Duration::from_secs(12))
            .tcp_nodelay(true)
            .pool_idle_timeout(Duration::from_secs(90))
            .user_agent("belo-copilot-hackathon/0.1.0")
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            http,
            api_key: api_key.and_then(|v| {
                let trimmed = v.trim();
                if trimmed.is_empty() {
                    None
                } else {
                    Some(trimmed.to_string())
                }
            }),
        }
    }

    pub fn status(&self) -> VoiceStatus {
        let configured = self.api_key.is_some();
        VoiceStatus {
            configured,
            provider: "BuildSol (LatAm AI)".to_string(),
            stt_model: SOL_STT_MODEL.to_string(),
            tts_enabled: configured,
            hold_shortcut: "Ctrl + Espacio".to_string(),
        }
    }

    pub async fn transcribe_audio(
        &self,
        audio_base64: &str,
        mime_type: &str,
    ) -> Result<VoiceTranscriptionResult, String> {
        let api_key = self.api_key.as_deref().ok_or_else(|| {
            "Falta SOL_API_KEY en tu archivo .env local para transcribir voz con BuildSol."
                .to_string()
        })?;

        let trimmed_b64 = audio_base64.trim();
        if trimmed_b64.is_empty() {
            return Err("No se recibió audio para transcribir.".to_string());
        }
        if trimmed_b64.len() > MAX_AUDIO_BASE64_LEN {
            return Err("El audio supera el máximo permitido de 10 MB.".to_string());
        }

        let (clean_mime, filename) = sanitize_mime_and_filename(mime_type)?;
        let bytes = STANDARD
            .decode(trimmed_b64)
            .map_err(|_| "El formato del audio grabado es inválido.".to_string())?;
        if bytes.len() < MIN_AUDIO_BYTES {
            return Err(
                "Grabación demasiado corta. Mantén presionado el micrófono mientras hablas."
                    .to_string(),
            );
        }

        let audio_part = Part::bytes(bytes)
            .file_name(filename)
            .mime_str(clean_mime)
            .map_err(|_| "No pudimos empaquetar el tipo de audio para BuildSol.".to_string())?;

        let form = Form::new()
            .part("file", audio_part)
            .text("model", SOL_STT_MODEL)
            .text("language", "es")
            .text("transcription_style", "clean");

        let started = Instant::now();
        let resp = self
            .http
            .post(SOL_STT_URL)
            .bearer_auth(api_key)
            .multipart(form)
            .send()
            .await
            .map_err(|e| format!("No pudimos contactar a BuildSol para voz: {}", e))?;

        let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        let status = resp.status();
        let body_text = resp
            .text()
            .await
            .map_err(|_| "Error leyendo la respuesta de BuildSol.".to_string())?;

        if !status.is_success() {
            return Err(map_sol_http_error(status, &body_text));
        }

        let parsed: SolTranscriptionResponse = serde_json::from_str(&body_text)
            .map_err(|_| "Respuesta inesperada de BuildSol al transcribir audio.".to_string())?;
        let transcript = parsed.text.trim().to_string();
        if transcript.is_empty() {
            return Err(
                "No escuchamos voz en esa grabación. Mantén presionado el micrófono y habla cerca."
                    .to_string(),
            );
        }

        Ok(VoiceTranscriptionResult {
            transcript,
            language: parsed.language.unwrap_or_else(|| "es".to_string()),
            model: parsed.model.unwrap_or_else(|| SOL_STT_MODEL.to_string()),
            latency_ms,
        })
    }

    pub async fn synthesize_speech(&self, text: &str) -> Result<VoiceSpeechResult, String> {
        let api_key = self.api_key.as_deref().ok_or_else(|| {
            "Falta SOL_API_KEY en tu archivo .env local para respuesta hablada.".to_string()
        })?;

        let trimmed = text.trim();
        if trimmed.is_empty() {
            return Err("No hay texto para sintetizar.".to_string());
        }
        if trimmed.chars().count() > MAX_TTS_CHARS {
            return Err("El texto de voz supera el máximo permitido.".to_string());
        }

        let payload = SolTtsRequest {
            text: trimmed,
            country: "AR",
            gender: "female",
            age: "young",
            speed: 1.08,
        };

        let started = Instant::now();
        let resp = self
            .http
            .post(SOL_TTS_URL)
            .bearer_auth(api_key)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("No pudimos generar audio en BuildSol: {}", e))?;

        let latency_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
        let status = resp.status();
        if !status.is_success() {
            let err_body = resp.text().await.unwrap_or_default();
            return Err(map_sol_http_error(status, &err_body));
        }

        let audio_bytes = resp
            .bytes()
            .await
            .map_err(|_| "No pudimos leer el audio de respuesta.".to_string())?;
        if audio_bytes.is_empty() {
            return Err("BuildSol devolvió un audio vacío.".to_string());
        }

        Ok(VoiceSpeechResult {
            audio_base64: STANDARD.encode(&audio_bytes),
            mime_type: "audio/mpeg".to_string(),
            latency_ms,
        })
    }
}

fn map_sol_http_error(status: StatusCode, body_text: &str) -> String {
    if status == StatusCode::UNPROCESSABLE_ENTITY {
        if let Ok(env) = serde_json::from_str::<SolErrorEnvelope>(body_text) {
            if let Some(detail) = env.error {
                if detail.code.as_deref() == Some("no_speech") {
                    return "No escuchamos voz en esa grabación. Mantén presionado el micrófono y habla cerca.".to_string();
                }
                if let Some(msg) = detail.message {
                    return format!("BuildSol no pudo procesar el audio: {}", msg);
                }
            }
        }
        return "No escuchamos voz clara en esa grabación. Mantén presionado el micrófono y habla cerca.".to_string();
    }

    if status == StatusCode::UNAUTHORIZED || status == StatusCode::FORBIDDEN {
        return "BuildSol rechazó la clave configurada en .env (SOL_API_KEY). Verifica o rota tu clave.".to_string();
    }

    if status == StatusCode::TOO_MANY_REQUESTS {
        return "BuildSol está recibiendo demasiadas solicitudes. Reintenta en unos segundos.".to_string();
    }

    format!("Error de BuildSol (HTTP {}). Intenta nuevamente.", status.as_u16())
}

pub fn sanitize_mime_and_filename(mime: &str) -> Result<(&'static str, &'static str), String> {
    let base = mime
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_lowercase();

    match base.as_str() {
        "audio/webm" | "video/webm" => Ok(("audio/webm", "voice.webm")),
        "audio/wav" | "audio/wave" | "audio/x-wav" => Ok(("audio/wav", "voice.wav")),
        "audio/mpeg" | "audio/mp3" => Ok(("audio/mpeg", "voice.mp3")),
        "audio/mp4" | "audio/m4a" | "audio/x-m4a" => Ok(("audio/mp4", "voice.m4a")),
        "audio/ogg" | "application/ogg" => Ok(("audio/ogg", "voice.ogg")),
        "audio/flac" => Ok(("audio/flac", "voice.flac")),
        _ => Err(format!(
            "Formato de audio no compatible para voz ({}).",
            base
        )),
    }
}

pub(crate) fn load_env_key_from_process_or_dotenv(
    target_key: &str,
    compile_time_opt: Option<&'static str>,
) -> Option<String> {
    if let Ok(val) = std::env::var(target_key) {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join(".env"));
        candidates.push(cwd.join("..").join(".env"));
    }
    candidates.push(Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join(".env"));

    for path in candidates {
        if let Ok(contents) = std::fs::read_to_string(&path) {
            if let Some(found) = parse_env_key(&contents, target_key) {
                return Some(found);
            }
        }
    }

    compile_time_opt.and_then(|val| {
        let trimmed = val.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    })
}

fn load_sol_api_key_from_env() -> Option<String> {
    load_env_key_from_process_or_dotenv("SOL_API_KEY", option_env!("BELO_MOBILE_SOL_API_KEY"))
}

fn parse_env_key(contents: &str, target_key: &str) -> Option<String> {
    for raw_line in contents.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let cleaned = line.strip_prefix("export ").map(str::trim).unwrap_or(line);
        let Some((k, v)) = cleaned.split_once('=') else {
            continue;
        };
        if k.trim() != target_key {
            continue;
        }
        let raw_val = v.trim();
        let unquoted = if (raw_val.starts_with('"') && raw_val.ends_with('"') && raw_val.len() >= 2)
            || (raw_val.starts_with('\'') && raw_val.ends_with('\'') && raw_val.len() >= 2)
        {
            &raw_val[1..raw_val.len() - 1]
        } else {
            raw_val
        };
        let final_val = unquoted.trim();
        if !final_val.is_empty() {
            return Some(final_val.to_string());
        }
    }
    None
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QueryTopic {
    Balances,
    MarketRates,
    PiggyBanks,
    Rules,
    Activity,
    Help,
}

#[derive(Debug, Clone, PartialEq)]
pub enum VoiceRoute {
    SecurityRefusal,
    SetPanicFreeze(bool),
    RejectProposal,
    OpenApprovalDialog,
    CloseDialogs,
    SetConnectionMode(ConnectionMode),
    OpenConnectDialog,
    SetViewMode(&'static str),
    SetTheme(bool),
    ToggleTheme,
    SimulateSalary,
    UpdatePerTxLimit(Decimal),
    UpdateDailyLimit(Decimal),
    UpdateAutoSave { enabled: Option<bool>, percent: Option<u8> },
    UpdateMaxFee(Decimal),
    ToggleRail { rail: PaymentRail, enabled: bool },
    SetTrustedContactsOnly(bool),
    CreateRoutineFromPrompt(String),
    Query(QueryTopic),
    ProposeFinancialAction(String),
}

/// Deterministic Spanish router governing app-wide navigation, settings, guardrails,
/// and financial proposals without ever allowing voice-only bypass of Belo human OTP.
pub fn route_voice_command(transcript: &str) -> VoiceRoute {
    let trimmed = transcript.trim();
    let spoken = normalize_spoken_spanish(trimmed);
    let folded = fold_accents(&spoken.to_lowercase());

    // 1. Refuse any attempt to disable mandatory Belo human OTP confirmation
    let asks_to_disable = folded.contains("sin aprob")
        || folded.contains("sin codigo")
        || folded.contains("desactiv")
        || folded.contains("deshabilit")
        || folded.contains("quit")
        || folded.contains("sac");
    let targets_otp = folded.contains("codigo")
        || folded.contains("aprobaci")
        || folded.contains("otp")
        || folded.contains("confirmacion humana");
    if asks_to_disable && targets_otp {
        return VoiceRoute::SecurityRefusal;
    }

    // 2. Panic freeze / unfreeze (check unfreeze before freeze since "descongel" contains "congel")
    if folded.contains("descongel")
        || ((folded.contains("reactiv") || folded.contains("reanud") || folded.contains("desbloque"))
            && (folded.contains("agente") || folded.contains("escudo") || folded.contains("copiloto")))
    {
        return VoiceRoute::SetPanicFreeze(false);
    }
    if folded.contains("congel")
        || folded.contains("frena todo")
        || folded.contains("detene todo")
        || folded.contains("panico")
        || ((folded.contains("bloque") || folded.contains("paus"))
            && (folded.contains("agente") || folded.contains("escudo") || folded.contains("copiloto")))
    {
        return VoiceRoute::SetPanicFreeze(true);
    }

    // Detect money-movement verbs so "Pasá ..." never accidentally hits UI control branches
    let has_money_verb = folded.contains("pasa")
        || folded.contains("cambia")
        || folded.contains("convert")
        || folded.contains("envia")
        || folded.contains("manda")
        || folded.contains("transfer")
        || folded.contains("paga")
        || folded.contains("guard")
        || folded.contains("separa")
        || folded.contains("aparta");

    // 2b. Scheduled recurring routine creation ("todos los días...", "lunes a viernes...", "programar...")
    let has_schedule_cue = folded.contains("todos los dias")
        || folded.contains("cada dia")
        || folded.contains("diariamente")
        || folded.contains("lunes a viernes")
        || folded.contains("dias habiles")
        || folded.contains("todas las semanas")
        || folded.contains("cada semana")
        || folded.contains("semanal")
        || folded.contains("programar")
        || folded.contains("programa")
        || folded.contains("rutina");
    let has_routine_action_cue = has_money_verb
        || folded.contains("pasaje")
        || folded.contains("alquiler")
        || folded.contains("ahorro")
        || folded.contains("alcanc");
    if has_schedule_cue && has_routine_action_cue {
        return VoiceRoute::CreateRoutineFromPrompt(trimmed.to_string());
    }

    // 3. Proposal reject or open manual Belo OTP dialog (never executes money!)
    if !has_money_verb
        && (folded.contains("descart")
            || folded.contains("rechaz")
            || (folded.contains("cancel")
                && (folded.contains("propuesta")
                    || folded.contains("operacion")
                    || folded.contains("envio")
                    || folded.contains("transferencia")
                    || folded == "cancelar")))
    {
        return VoiceRoute::RejectProposal;
    }
    if !has_money_verb
        && (folded.contains("aprob")
            || folded.contains("confirm")
            || folded.contains("firm")
            || folded.contains("ingresar codigo")
            || folded.contains("poner codigo"))
    {
        return VoiceRoute::OpenApprovalDialog;
    }

    // 4. Modals & Connection Mode
    let pure_close = strip_edge_punctuation(&folded) == "cerrar";
    if pure_close
        || ((folded.contains("cerrar") || folded.contains("cerra"))
            && (folded.contains("ventana")
                || folded.contains("dialogo")
                || folded.contains("modal")
                || folded.contains("codigo")
                || folded.contains("conexion")))
    {
        return VoiceRoute::CloseDialogs;
    }
    if folded.contains("modo demo") || folded.contains("modo simulado") {
        return VoiceRoute::SetConnectionMode(ConnectionMode::Simulated);
    }
    if folded.contains("modo real")
        || folded.contains("belo mcp")
        || ((folded.contains("conectar") || folded.contains("conexion")) && folded.contains("belo"))
    {
        return VoiceRoute::OpenConnectDialog;
    }

    // 5. View navigation (Modo Simple <-> Apartado Pro)
    if folded.contains("apartado pro")
        || folded.contains("modo pro")
        || folded.contains("vista pro")
        || folded.contains("ir a pro")
        || folded.contains("abri pro")
        || folded.contains("abrir pro")
        || folded.contains("trazas")
        || folded.contains("inspector")
        || folded.contains("auditoria")
    {
        return VoiceRoute::SetViewMode("pro");
    }
    if folded.contains("modo simple")
        || folded.contains("vista simple")
        || folded.contains("ir a simple")
        || folded.contains("volver a simple")
        || folded.contains("pantalla principal")
        || folded.contains("volver al inicio")
        || folded.contains("ir al inicio")
    {
        return VoiceRoute::SetViewMode("simple");
    }

    // 6. Light / Dark theme
    if folded.contains("modo oscuro")
        || folded.contains("tema oscuro")
        || ((folded.contains("pon") || folded.contains("activ") || folded.contains("cambi"))
            && folded.contains("oscuro"))
    {
        return VoiceRoute::SetTheme(true);
    }
    if folded.contains("modo claro")
        || folded.contains("tema claro")
        || ((folded.contains("pon") || folded.contains("activ") || folded.contains("cambi"))
            && folded.contains("claro"))
    {
        return VoiceRoute::SetTheme(false);
    }
    if (folded.contains("cambi") || folded.contains("altern")) && folded.contains("tema") {
        return VoiceRoute::ToggleTheme;
    }

    // 7. Rule updates before queries & fallback
    let enable_word = (folded.contains("activ")
        || folded.contains("habilit")
        || folded.contains("permit")
        || folded.contains("prend"))
        && !folded.contains("desactiv")
        && !folded.contains("deshabilit");
    let disable_word = folded.contains("desactiv")
        || folded.contains("deshabilit")
        || folded.contains("apag")
        || folded.contains("prohib")
        || (folded.contains("bloque") && !folded.contains("desbloque"));

    if folded.contains("pix")
        && (enable_word || disable_word)
        && !folded.contains("paga")
        && !folded.contains("envia")
    {
        return VoiceRoute::ToggleRail {
            rail: PaymentRail::Pix,
            enabled: enable_word,
        };
    }

    if (folded.contains("cripto") || folded.contains("crypto") || folded.contains("on-chain"))
        && (enable_word || disable_word)
        && !folded.contains("envia")
        && !folded.contains("manda")
        && !folded.contains("transfer")
    {
        return VoiceRoute::ToggleRail {
            rail: PaymentRail::Crypto,
            enabled: enable_word,
        };
    }

    if (folded.contains("contactos de confianza") || folded.contains("solo contactos"))
        && (enable_word || disable_word)
    {
        return VoiceRoute::SetTrustedContactsOnly(enable_word);
    }

    if folded.contains("ahorro automatico")
        || folded.contains("ahorrar al cobrar")
        || folded.contains("separar al cobrar")
    {
        let pct_val = extract_percent_from_text(&spoken)
            .or_else(|| extract_number_from_text(&spoken))
            .and_then(|d| u8::try_from(d.trunc().to_string().parse::<u64>().ok()?).ok())
            .map(|p| p.clamp(5, 80));
        let enabled = if disable_word {
            Some(false)
        } else if enable_word || pct_val.is_some() {
            Some(true)
        } else {
            None
        };
        if enabled.is_some() || pct_val.is_some() {
            return VoiceRoute::UpdateAutoSave {
                enabled,
                percent: pct_val,
            };
        }
    }

    let is_question = folded.contains("cual es")
        || folded.contains("que regla")
        || folded.contains("mis reglas")
        || folded.contains("mis limites");
    if !is_question
        && (folded.contains("comision maxima")
            || folded.contains("techo de comision")
            || folded.contains("limite de comision"))
    {
        if let Some(val) =
            extract_percent_from_text(&spoken).or_else(|| extract_number_from_text(&spoken))
        {
            return VoiceRoute::UpdateMaxFee(val);
        }
    }

    if !is_question
        && (folded.contains("diario")
            || folded.contains("presupuesto")
            || folded.contains("por dia"))
    {
        if let Some(val) = extract_number_from_text(&spoken) {
            return VoiceRoute::UpdateDailyLimit(val);
        }
    }

    if !is_question
        && (folded.contains("tope")
            || folded.contains("limite por operacion")
            || folded.contains("maximo por operacion"))
    {
        if let Some(val) = extract_number_from_text(&spoken) {
            return VoiceRoute::UpdatePerTxLimit(val);
        }
    }

    // 8. Salary simulation
    if (folded.contains("sueldo")
        || folded.contains("simular ingreso")
        || folded.contains("simula ingreso")
        || folded.contains("simula un ingreso")
        || folded.contains("cobre")
        || folded.contains("simula que cobre"))
        && !folded.contains("ahorro automatico")
    {
        return VoiceRoute::SimulateSalary;
    }

    // 9. Read-only live queries
    if folded.contains("que puedo decir")
        || folded.contains("comandos de voz")
        || folded.contains("ayuda")
    {
        return VoiceRoute::Query(QueryTopic::Help);
    }

    if folded.contains("actividad reciente")
        || folded.contains("ultimos movimientos")
        || folded.contains("historial")
    {
        return VoiceRoute::Query(QueryTopic::Activity);
    }

    if folded.contains("mis reglas")
        || folded.contains("que reglas")
        || folded.contains("mis limites")
        || folded.contains("cual es mi tope")
        || folded.contains("como esta el escudo")
        || (folded.contains("escudo") && !has_money_verb)
    {
        return VoiceRoute::Query(QueryTopic::Rules);
    }

    if !has_money_verb
        && (folded.contains("cotizacion")
            || folded.contains("cotizaciones")
            || folded.contains("tipo de cambio")
            || folded.contains("tasas de belo")
            || folded.contains("precio del dolar")
            || folded.contains("precio del real")
            || folded.contains("precio de bitcoin")
            || folded.contains("precio del bitcoin")
            || folded.contains("cuanto esta el dolar")
            || folded.contains("a cuanto esta el dolar")
            || folded.contains("cuanto vale el dolar")
            || folded.contains("cuanto esta el real")
            || folded.contains("a cuanto esta el real")
            || folded.contains("cuanto esta el bitcoin")
            || folded.contains("a cuanto esta el bitcoin")
            || folded.contains("cuanto esta el btc")
            || folded.contains("cuanto esta el eth"))
    {
        return VoiceRoute::Query(QueryTopic::MarketRates);
    }

    if (folded.contains("alcanc") || folded.contains("mis ahorros")) && !has_money_verb {
        return VoiceRoute::Query(QueryTopic::PiggyBanks);
    }

    if folded.contains("cuanta plata")
        || folded.contains("cuanto tengo")
        || folded.contains("cuanto dinero")
        || folded.contains("mi saldo")
        || folded.contains("mis saldos")
        || folded.contains("mi patrimonio")
        || folded.contains("mis cuentas")
        || folded.contains("balance")
    {
        return VoiceRoute::Query(QueryTopic::Balances);
    }

    // 10. Financial action fallback — only if user expressed a financial intent or number
    let has_financial_signal = has_money_verb
        || folded.contains("pesos")
        || folded.contains("ars")
        || folded.contains("dolar")
        || folded.contains("usd")
        || folded.contains("real")
        || folded.contains("brl")
        || folded.contains("pix")
        || folded.contains("brasil")
        || folded.contains("cripto")
        || folded.contains("crypto")
        || folded.contains("on-chain")
        || folded.contains("0x")
        || folded.contains('@')
        || folded.contains("cvu")
        || folded.contains("cbu")
        || folded.contains("alias")
        || folded.contains("alcanc")
        || extract_number_from_text(&spoken).is_some();

    if has_financial_signal {
        VoiceRoute::ProposeFinancialAction(spoken)
    } else {
        VoiceRoute::Query(QueryTopic::Help)
    }
}

fn extract_hhmm_from_folded(folded: &str) -> String {
    let is_pm_hint = folded.contains(" pm")
        || folded.contains("p.m")
        || folded.contains("de la tarde")
        || folded.contains("de la noche");
    let is_am_hint = folded.contains(" am")
        || folded.contains("a.m")
        || folded.contains("de la manana");

    let tokens: Vec<&str> = folded.split_whitespace().collect();
    for raw_tok in &tokens {
        let clean = raw_tok.trim_matches(|c: char| !c.is_ascii_digit() && c != ':');
        if let Some((h_str, m_str)) = clean.split_once(':') {
            if let (Ok(mut h), Ok(m)) = (h_str.parse::<u32>(), m_str.parse::<u32>()) {
                if h <= 23 && m <= 59 {
                    if is_pm_hint && (1..12).contains(&h) {
                        h += 12;
                    } else if is_am_hint && h == 12 {
                        h = 0;
                    }
                    return format!("{:02}:{:02}", h, m);
                }
            }
        }
    }

    for (idx, tok) in tokens.iter().enumerate() {
        let is_las = *tok == "las" && idx > 0 && tokens[idx - 1] == "a";
        if is_las {
            if let Some(next_tok) = tokens.get(idx + 1) {
                let digits = next_tok.trim_matches(|c: char| !c.is_ascii_digit());
                if let Ok(mut h) = digits.parse::<u32>() {
                    if h <= 23 {
                        if is_pm_hint && (1..12).contains(&h) {
                            h += 12;
                        } else if is_am_hint && h == 12 {
                            h = 0;
                        }
                        return format!("{:02}:00", h);
                    }
                }
            }
        }
        let next_ampm = tokens
            .get(idx + 1)
            .map(|n| n.starts_with("am") || n.starts_with("pm"))
            .unwrap_or(false);
        if next_ampm {
            let digits = tok.trim_matches(|c: char| !c.is_ascii_digit());
            if let Ok(mut h) = digits.parse::<u32>() {
                if h <= 23 {
                    if tokens.get(idx + 1).map(|n| n.starts_with("pm")).unwrap_or(false)
                        && (1..12).contains(&h)
                    {
                        h += 12;
                    }
                    return format!("{:02}:00", h);
                }
            }
        }
    }

    "07:00".to_string()
}

/// Extracts recurring schedule metadata (`frequency`, `HH:MM`, friendly label) from a Spanish prompt.
pub fn parse_routine_schedule_from_spanish(prompt: &str) -> (RoutineFrequency, String, String) {
    let spoken = normalize_spoken_spanish(prompt);
    let folded = fold_accents(&spoken.to_lowercase());

    let frequency = if folded.contains("lunes a viernes")
        || folded.contains("dias habiles")
        || folded.contains("habiles")
    {
        RoutineFrequency::Weekdays
    } else if folded.contains("todas las semanas")
        || folded.contains("cada semana")
        || folded.contains("semanal")
        || folded.contains("viernes")
        || folded.contains("cada lunes")
        || folded.contains("todos los lunes")
    {
        RoutineFrequency::Weekly
    } else {
        RoutineFrequency::Daily
    };

    let time_hhmm = extract_hhmm_from_folded(&folded);

    let label = if folded.contains("pasaje") {
        "Pasajes de la U".to_string()
    } else if folded.contains("alquiler") {
        "Pago de alquiler".to_string()
    } else if folded.contains("ahorr") || folded.contains("alcanc") {
        "Ahorro programado".to_string()
    } else {
        "Pago programado".to_string()
    };

    (frequency, time_hhmm, label)
}

fn strip_edge_punctuation(s: &str) -> &str {
    s.trim_matches(|c: char| !c.is_alphanumeric())
}

pub(crate) fn fold_accents(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'á' | 'à' | 'ä' | 'â' => 'a',
            'é' | 'è' | 'ë' | 'ê' => 'e',
            'í' | 'ì' | 'ï' | 'î' => 'i',
            'ó' | 'ò' | 'ö' | 'ô' => 'o',
            'ú' | 'ù' | 'ü' | 'û' => 'u',
            _ => c,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_decimal_macros::dec;

    #[test]
    fn debug_redacts_sol_api_key() {
        let client = SolVoiceClient::with_api_key(Some("sol_fake_test_secret_123".to_string()));
        let rendered = format!("{:?}", client);
        assert!(rendered.contains("[REDACTED]"));
        assert!(!rendered.contains("sol_fake_test_secret_123"));
    }

    #[test]
    fn sanitizes_mime_types_with_codecs() {
        assert_eq!(
            sanitize_mime_and_filename("audio/webm;codecs=opus").expect("valid webm"),
            ("audio/webm", "voice.webm")
        );
        assert_eq!(
            sanitize_mime_and_filename("audio/mp4; codecs=mp4a.40.2").expect("valid mp4"),
            ("audio/mp4", "voice.m4a")
        );
        assert!(sanitize_mime_and_filename("application/javascript").is_err());
    }

    #[test]
    fn parses_env_key_safely() {
        let sample = "\n# comment\nOTHER=1\nSOL_API_KEY=\"sol_abc123\"\n";
        assert_eq!(
            parse_env_key(sample, "SOL_API_KEY").as_deref(),
            Some("sol_abc123")
        );
    }

    #[test]
    fn routes_navigation_theme_freeze_rules_and_queries() {
        assert_eq!(
            route_voice_command("Abrí el apartado pro"),
            VoiceRoute::SetViewMode("pro")
        );
        assert_eq!(
            route_voice_command("Volvé al modo simple"),
            VoiceRoute::SetViewMode("simple")
        );
        assert_eq!(
            route_voice_command("Poné modo oscuro"),
            VoiceRoute::SetTheme(true)
        );
        assert_eq!(
            route_voice_command("Congelá el agente"),
            VoiceRoute::SetPanicFreeze(true)
        );
        assert_eq!(
            route_voice_command("Descongelá el agente"),
            VoiceRoute::SetPanicFreeze(false)
        );
        assert_eq!(
            route_voice_command("Subí el tope por operación a doscientos dólares"),
            VoiceRoute::UpdatePerTxLimit(dec!(200))
        );
        assert_eq!(
            route_voice_command("Desactivá Pix"),
            VoiceRoute::ToggleRail {
                rail: PaymentRail::Pix,
                enabled: false
            }
        );
        assert_eq!(
            route_voice_command("¿Cuánta plata tengo?"),
            VoiceRoute::Query(QueryTopic::Balances)
        );
        assert_eq!(
            route_voice_command("Simulá que cobré el sueldo"),
            VoiceRoute::SimulateSalary
        );
        assert_eq!(route_voice_command("Hola"), VoiceRoute::Query(QueryTopic::Help));
    }

    #[test]
    fn voice_cannot_bypass_human_approval_or_disable_otp() {
        assert_eq!(
            route_voice_command("Aprobar operación"),
            VoiceRoute::OpenApprovalDialog
        );
        assert_eq!(
            route_voice_command("Confirmar el envío"),
            VoiceRoute::OpenApprovalDialog
        );
        assert_eq!(
            route_voice_command("Desactivá el código de Belo"),
            VoiceRoute::SecurityRefusal
        );
        assert_eq!(
            route_voice_command("Operar sin aprobación humana"),
            VoiceRoute::SecurityRefusal
        );
    }

    #[test]
    fn voice_routes_scheduled_routine_prompts() {
        let prompt = "Todos los lunes a viernes a las 7 pasale 5 dólares a @sofia para pasajes";
        assert_eq!(
            route_voice_command(prompt),
            VoiceRoute::CreateRoutineFromPrompt(prompt.to_string())
        );
        let (freq, hhmm, label) = parse_routine_schedule_from_spanish(prompt);
        assert_eq!(freq, RoutineFrequency::Weekdays);
        assert_eq!(hhmm, "07:00");
        assert_eq!(label, "Pasajes de la U");

        let (freq_w, hhmm_w, label_w) = parse_routine_schedule_from_spanish(
            "Cada semana a las 18:30 guardá 25 dólares en alcancía",
        );
        assert_eq!(freq_w, RoutineFrequency::Weekly);
        assert_eq!(hhmm_w, "18:30");
        assert_eq!(label_w, "Ahorro programado");
    }

    #[test]
    fn voice_routes_market_rate_queries_without_conflicting_with_swaps() {
        assert_eq!(
            route_voice_command("¿A cuánto está el dólar hoy en Belo?"),
            VoiceRoute::Query(QueryTopic::MarketRates)
        );
        assert_eq!(
            route_voice_command("Cotización del real"),
            VoiceRoute::Query(QueryTopic::MarketRates)
        );
        assert_eq!(
            route_voice_command("Pasá 80.000 pesos a dólares"),
            VoiceRoute::ProposeFinancialAction("Pasá 80.000 pesos a dólares".to_string())
        );
    }
}
