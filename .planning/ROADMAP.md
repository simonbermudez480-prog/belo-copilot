# ROADMAP — belo Copilot

## Phase 1: Limpieza de Disco + Toolchain Rust/Tauri v2 + Planificación y Esqueleto
- [x] Análisis de uso de disco en modo solo lectura.
- [x] Limpieza segura Nivel 1 de cachés regenerables (+13.44 GB recuperados; `21.35 GB` libres tras limpieza, `19.47 GB` libres tras instalar Rust/npm).
- [x] Inicialización de estructura GSD (`.planning/REQUIREMENTS.md`, `ROADMAP.md`, `STATE.md`) y sistema de diseño persistente (`design-system/belo-copilot/MASTER.md` con overrides Belo).
- [x] Instalación de Rust (`rustup`) y Visual Studio 2022 C++ Build Tools (`VCTools`) — *`rustc 1.100.1` y `cargo 1.100.1` instalados y compilando Windows + Android ARM64.*
- [x] Bootstrap del workspace Tauri v2 + React + Vite + TypeScript + Tailwind CSS v4 + shadcn/ui — *App nativa compilando, tests Rust y auditorías Playwright en verde.*

## Phase 2: Núcleo Financiero en Rust y Cliente MCP de Belo
- [x] `domain.rs`: Tipos monetarios seguros (`rust_decimal`, monedas `ARS`/`USDC`/`BRL`/`BTC`/`ETH`, cuentas, alcancías, cotizaciones, reglas, auditoría).
- [x] `policy.rs`: Motor determinístico de reglas, topes diarios, porcentajes de alcancía, idempotencia y 8 pruebas unitarias (`cargo test` pendiente de MSVC).
- [x] `belo_mcp.rs`: `BeloSimulatedStore` (cuentas, alcancías, cotizaciones, expiración 15m, OTP simulado) y cliente real HTTP/JSON-RPC MCP + OAuth PKCE/DCR contra `https://b2b.belo.app/mcp`.
- [x] `agent.rs`: Intérprete de intenciones cotidianas y generador de explicaciones en lenguaje simple sin jerga cripto.
- [x] Comandos IPC Tauri tipados y validados en `lib.rs`.

## Phase 3: Interfaz Belo Simple + Apartado Pro (`ui-styling` + `ui-ux-pro-max`)
- [x] Cabecera persistente con selector **Modo Simple / Apartado Pro**, selector **Modo Demo Simulado / Belo MCP Real**, botón de pánico y switch **Claro / Oscuro**.
- [x] **Modo Simple (por defecto):** resumen claro de plata disponible, acciones rápidas cotidianas, copiloto conversacional sin jerga, tarjeta de reglas simples, guía "Migrar a Belo sin miedo" y prueba interactiva de cobro de sueldo.
- [x] **Flujo de Aprobación Humana de Punta a Punta:** vista previa clara (qué sale, qué entra, comisión, regla validada) → link de aprobación de Belo + confirmación con código OTP → recibo con explicación simple.
- [x] **Apartado Pro (separado):** reglas condicionales avanzadas, límites por riel (`CVU/CBU`, `Pix`, `belotag`, `Crypto` OFF por defecto), inspector en vivo de llamadas MCP y libro de auditoría detallado.
- [x] Verificación visual automatizada con Playwright + Edge en Modo Claro, Modo Oscuro, Modal de Aprobación, Apartado Pro y móvil `375px`.
- [x] Rediseño v2 (`impeccable` + `frontend-design`): rail de escritorio (`SidebarRail.tsx`), bóveda monolítica `.belo-vault`, profundidad en 3 planos (`.surface-sheet` / `.surface-well`) y ledger sin bordes.

## Phase 4: Verificación End-to-End, Compilación Nativa y Entregables
- [x] Suite completa de pruebas Rust (`cargo test`: 13/13) y auditoría estática (`cargo clippy -- -D warnings`: 0 warnings).
- [x] Compilación nativa Windows (`cargo build` -> `belo_copilot.exe`) y flujo OAuth 2.1 real (`b2b.belo.app` → `bifrost.belo.app` + callback loopback `43821` + opener allowlist `*.belo.app`).
- [x] Documentación pública (`README.md`), guía de conexión MCP de Belo, guion de demo/pitch (`PITCH.md`) y repositorio Git local listo.

## Phase 5: Control Integral por Voz BuildSol (Push-to-Talk estilo WhatsApp)
- [x] Proxy Rust seguro para BuildSol (`POST /v1/audio/transcriptions` con `sol-transcribe-v1` + `POST /v1/text-to-speech` `es-AR`), leyendo `SOL_API_KEY` exclusivamente desde `.env` local (ignorado por Git) con redacción `[REDACTED]` en `Debug` y CSP `media-src 'self' blob: data:;`.
- [x] Normalizador de español hablado en `agent.rs` (ej. *"ochenta mil"*, *"veinte por ciento"*, *"arroba Sofía"*) y router determinístico `voice.rs` cubriendo navegación, tema, congelamiento, ajuste de topes/rieles, consultas y propuestas — garantizando sin bypass que la voz jamás auto-aprueba movimientos ni desactiva el OTP.
- [x] Componente `VoiceCommandDock.tsx` con Push-to-Talk tipo WhatsApp (mantener clic/táctil o `Ctrl + Espacio`, deslizamiento lateral / `Esc` para cancelar, medidor de audio en vivo y panel de ayuda).
- [x] Verificación completa (`20/20` tests Rust, `0` warnings en `clippy`, `npm run build`, `cargo build` y auditoría visual Light/Dark/Mobile `v3-*`).

## Phase 6: Preparación Móvil Nativa (Tauri v2 Android/iOS + UniFFI)
- [x] Entry point móvil `#[cfg_attr(mobile, tauri::mobile_entry_point)]`, metadatos Android (`minSdkVersion: 24`) / iOS (`15.0`) en `tauri.conf.json` y scripts `tauri:android:*` / `tauri:ios:*` en `package.json`.
- [x] OAuth 2.1 PKCE multiplataforma en `belo_mcp.rs` y `lib.rs` (`belocopilot://oauth/callback` + `parse_oauth_callback_url` + `complete_belo_oauth_callback` off-lock).
- [x] `viewport-fit=cover`, `theme-color`, `overscroll-behavior-y: none` y `env(safe-area-inset-*)` en `SidebarRail.tsx` y `VoiceCommandDock.tsx`.
- [x] Guía `MOBILE.md` con ruta de compilación `.apk` (Tauri v2 Mobile) y arquitectura de producción con **UniFFI** + `22/22` tests Rust en verde.

## Phases 7–13: APK Nativo Android, Rutinas Push, Cuenta Real Aislada, Tasas en Vivo y Servidor MCP Oficial
- [x] **APK ARM64 Nativo y Voz en Android:** Soporte táctil push-to-talk en Android WebView, permisos `RECORD_AUDIO`/`MODIFY_AUDIO_SETTINGS`, keystore local firmado v2+v3 (`releases/belo-copilot-arm64.apk`) e inyección segura en compilación móvil sin filtrar secretos en Git.
- [x] **OAuth Android y Cuenta Real Aislada:** Intercambio diferido al primer plano (`finalize_pending_belo_oauth` + `belocopilot://oauth/done`), aislamiento total `live_store` vs `store` Demo (`USD 0,00`), sincronización Streamable HTTP/SSE con `b2b.belo.app/mcp` y persistencia `belo_mcp_session.json` (`0o600`).
- [x] **Rutinas Programadas Push + Tasas en Vivo con `$0`:** Rutinas con idempotencia diaria, creación por voz, puente push nativo `MainActivity.kt` (`POST_NOTIFICATIONS`), cotizaciones reales `api.belo.app/public/price` y guion de demo en 2 actos.
- [x] **Fase 13 — Servidor MCP Oficial de belo Copilot (`127.0.0.1:43822/mcp`):** Endpoint HTTP Streamable JSON-RPC 2.0 en Rust (`src-tauri/src/mcp_server.rs`) con tokens Bearer rotativos `bc_mcp_*` en tiempo constante, 14 tools (incluyendo dry-run `simulate_policy_check`, `convert_amount_preview`, `forecast_routines_cashflow` y `trigger_panic_freeze` asimétrico), 4 recursos, 2 prompts, separación estricta sin bypass OTP y panel en **Apartado Pro** (`38/38` tests Rust + `0` warnings Clippy).

## Phase 14: Asistente IA Híbrido Unificado en Modo Simple (Completada)
- [x] **Motor Híbrido en Rust (`assistant.rs`):** Planner LLM opcional (Gemini / OpenAI-compatible *tool calling* con API key redactada en backend `0o600`) + orquestador determinístico offline multi-acción que reutiliza `policy.rs`, `agent.rs` y helpers compartidos con `mcp_server.rs`.
- [x] **Control Total Unificado sin Bypass OTP:** Dinero, simulaciones *dry-run*, cotizaciones reales, rutinas CRUD + forecast, reglas/rieles/monedas/contactos/pánico, navegación/tema, Belo MCP y servidor MCP local desde texto y voz.
- [x] **UI Conversacional en Modo Simple (`SimpleView.tsx` + `AssistantCopilotCard.tsx` + `App.tsx`):** Hilo conversacional integrado en el diseño editorial actual (`.surface-sheet` / `.surface-well`), configuración inline discreta de IA externa, chips de acciones ejecutadas en Rust y verificación visual Light/Dark/Mobile.

## Phase 15: Cascada Multi-Modelo IA, Voz IA Unificada y Rediseño Estilo Gemini/Claude (Completada)
- [x] **Respaldo de seguridad previo:** Checkpoint Git `79f9bde` (`backup/phase14-checkpoint`, `v0.14-phase14-backup`) y copia APK `releases/belo-copilot-arm64.phase14-backup.apk`.
- [x] **Cascada de fallbacks entre múltiples modelos y proveedores IA (`assistant.rs`):** Cascada verificada (`gemini-3.5-flash-lite` → `gemini-3.5-flash` → `gemini-3.1-flash-lite` → `gemini-3.6-flash` → `gemini-flash-lite-latest` → `gemini-2.5-flash-lite` → `gemini-2.5-flash` → `gemini-flash-latest`) + salto automático a proveedor secundario compatible OpenAI ante rechazo `401`/`403` o agotamiento + rehidratación desde entorno antes de tocar el planificador offline de Rust.
- [x] **Privacidad de motor en UX:** Eliminada toda mención a `"Gemini"`, IDs de modelos, `"Motor Rust"` o etiquetas técnicas en burbujas, cabeceras y mensajes de error orientados al usuario en Modo Simple.
- [x] **Voz unificada con contexto conversacional real (`usePushToTalkRecorder.ts`, `lib.rs`, `App.tsx`):** Transcripción BuildSol conectada al pipeline `assistantChat` / `execute_voice_command` con historial real de conversación, `actionsTaken`, cascada IA completa y TTS limpio sin tarjeta ni etiqueta legada `"Voz + Motor Rust"`.
- [x] **Rediseño visual estilo Gemini / Claude en Modo Simple + Ajustes IA en ProView:** Lienzo conversacional aireado con compositor tipo píldora y micrófono integrado, pestañas organizadas debajo (`Tus reglas`, `Rutinas y alcancías`, `Cotizaciones`, `Actividad y guía`), ajustes avanzados de cascada en `ProView.tsx`, auditoría Playwright `v9-*` y nuevo APK ARM64 firmado (`18,774,298` bytes / `17.90 MB`).

## Phase 16: OpenRouter en Cascada, Latencia de Voz, Evals y Auditoría de Seguridad (Completada)
- [x] **OpenRouter en cascada multi-proveedor (`assistant.rs`, `.env.example`, `ProView.tsx`):** Soporte completo `OPENROUTER_API_KEY` / `BELO_MOBILE_OPENROUTER_API_KEY` con cascada (`google/gemini-2.5-flash-lite` → `nvidia/nemotron-3.5-lightning:free` → `qwen/qwen3.5-flash-02-23` → `qwen/qwen3.7-flash`), headers `HTTP-Referer`/`X-Title`, failover automático desde Gemini y presets rápidos en **Apartado Pro** sin exponer motores en Modo Simple.
- [x] **Optimización de latencia de voz (`assistant.rs`, `voice.rs`, `lib.rs`, `App.tsx`):** Priorizado `gemini-3.1-flash-lite` con `thinkingConfig: { thinkingBudget: 0 }` y auto-reintento HTTP 400, timeouts HTTP `3s/10s`, modo voz ultra breve (`MODO VOZ ACTIVO`), burbuja optimista tras STT, recorte de TTS `<= 220` caracteres y respaldo `window.speechSynthesis`.
- [x] **Auditoría de seguridad y parches S1–S4:** Limpieza de `api_key` al cambiar proveedor/host (S1), bloqueo SSRF de IPs privadas/CGNAT/ULA/link-local/metadata (S2), `RuleTurnGuard` determinístico anti-inyección y bloqueo same-turn de escalada de reglas (S3), y fail-closed de OTP local en `BeloMcpLive` (S4 en `lib.rs` y `ApprovalDialog.tsx`).
- [x] **Evals + APK final + Análisis Hackathon:** `51/51` tests en verde (`12/12` casos adversariales en Rust), `6/6` evals en vivo Gemini + OpenRouter (`0` fugas de modelo, `0` alucinaciones, `4/4` bloqueos adversariales, voz en `2.53s`), `0` warnings Clippy, auditoría visual `v10-*` y APK ARM64 firmado (`18,807,066 bytes` / `17.94 MB`, reportado en `AUDIT-AND-EVALS.md`).
