# ROADMAP — belo Copilot

## Phase 1: Limpieza de Disco + Toolchain Rust/Tauri v2 + Planificación y Esqueleto
- [x] Análisis de uso de disco en modo solo lectura.
- [x] Limpieza segura Nivel 1 de cachés regenerables (+13.44 GB recuperados; `21.35 GB` libres tras limpieza, `19.47 GB` libres tras instalar Rust/npm).
- [x] Inicialización de estructura GSD (`.planning/REQUIREMENTS.md`, `ROADMAP.md`, `STATE.md`) y sistema de diseño persistente (`design-system/belo-copilot/MASTER.md` con overrides Belo).
- [ ] Instalación de Rust (`rustup`) y Visual Studio 2022 C++ Build Tools (`VCTools`) — *`rustc 1.100.1` y `cargo 1.100.1` instalados; VS Build Tools pendiente de UAC elevado (código `1602`).*
- [ ] Bootstrap del workspace Tauri v2 + React + Vite + TypeScript + Tailwind CSS v4 + shadcn/ui — *Esqueleto completo y `npm run build` en verde (exit `0`); `cargo check` pendiente de MSVC.*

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
