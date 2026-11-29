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
