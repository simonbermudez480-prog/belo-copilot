# belo Copilot

**Banca agéntica simple para Latinoamérica — con reglas determinísticas en Rust, voz natural en español, control humano obligatorio y cero exposición técnica al usuario final.**

- **Demo Web Full-Stack en vivo (Vercel — IA, voz y tasas reales):** https://belo-copilot.vercel.app/
- **Espejo web estático (GitHub Pages):** https://simonbermudez480-prog.github.io/belo-copilot/
- **APK Android ARM64 firmado (`17.94 MB`):** https://github.com/simonbermudez480-prog/belo-copilot/releases/tag/v0.16-hackathon-ready
- **Repositorio abierto:** https://github.com/simonbermudez480-prog/belo-copilot

Proyecto desarrollado para el **Hackathon 30x × Belo (Banca Agéntica)**.

> Abrir muchas plataformas cripto se siente como entrar en una cabina de avión. **belo Copilot** transforma la potencia multimoneda y el servidor MCP oficial de Belo (`https://b2b.belo.app/mcp`) en un copiloto financiero conversacional calmo para personas que recién migran desde la banca tradicional, dejando las funciones avanzadas, reglas por riel e inspector técnico en un **Apartado Pro** separado.

---

## Capturas de la aplicación (verificadas en Light, Dark y Móvil)

### Modo Simple estilo conversacional + Voz Push-to-Talk
| Modo Claro — Asistente belo unificado | Modo Oscuro — Chat con acciones ejecutadas en Rust |
|---|---|
| ![Modo Simple Claro](screenshots/v10-desktop-simple-light.png) | ![Modo Simple Oscuro](screenshots/v10-desktop-simple-dark.png) |

### Apartado Pro, Cascada Multi-Proveedor, Móvil y Confirmación OTP
| Apartado Pro — Cascada Gemini / OpenRouter | Confirmación humana en Belo (Enlace + OTP) | APK Nativo Android (`360px` Oscuro) |
|---|---|---|
| ![Apartado Pro OpenRouter](screenshots/v10-desktop-pro-openrouter-dark.png) | ![Aprobación en Belo](screenshots/v2-approval-light.png) | ![Móvil Oscuro](screenshots/v10-mobile-simple-dark.png) |

---

## Qué resuelve frente al reto de Belo

1. **Reglas claras antes de cotizar (`11` verificaciones determinísticas):**
   - Topes por operación (`USD`), presupuesto máximo diario acumulado, porcentajes de ahorro automático en alcancías (`4.8%` anual simulado), filtro opcional a contactos de confianza, techo máximo de comisión y botón de pánico (*Congelar agente*).
   - En **Modo Simple**, los envíos por red cripto on-chain arrancan **apagados por defecto** para evitar errores irreversibles en usuarios principiantes.
2. **Control humano fuera de banda (sin bypass):**
   - La IA **nunca** puede mover plata en silencio ni auto-aprobarse.
   - Toda operación pasa por dos pasos obligatorios: (1) evaluación determinística de las 11 reglas + cotización (`15 min`) y (2) confirmación manual con el enlace oficial `https://*.belo.app/*` y código OTP por correo (en **Belo MCP Real**, la confirmación ocurre exclusivamente en `app.belo.app`).
3. **Asistente unificado con cascada multi-proveedor + privacidad de modelo:**
   - **Cascada automática antes de modo offline (`assistant.rs`):** Google AI (`gemini-3.1-flash-lite` con `thinkingBudget: 0` → `gemini-3.5-flash` → `gemini-2.5-flash-lite` → `gemini-3.5-flash-lite` → `gemini-3.6-flash` → `gemini-2.5-flash`) → failover automático a **OpenRouter** (`google/gemini-2.5-flash-lite` → `nvidia/nemotron-3.5-lightning:free` → `qwen/qwen3.5-flash-02-23` → `qwen/qwen3.7-flash`) → **OpenAI** (si está configurado) → planificador determinístico offline en Rust únicamente si todos los proveedores externos fallan.
   - **Zero Model Leakage:** el usuario final de **Modo Simple** solo ve **`Asistente belo`**, sin nombres de modelos, proveedores ni jerga de arquitectura.
4. **Control integral por voz estilo WhatsApp (`BuildSol LatAm AI` + `thinkingBudget: 0`):**
   - Mantén presionado el micrófono dentro del compositor (o **`Ctrl + Espacio`**) y suelta para enviar; cancela antes de soltar sin riesgo.
   - Usa la misma cascada IA con historial conversacional completo (`sol-transcribe-v1` STT + prompt `MODO VOZ ACTIVO <= 180 chars` + burbuja optimista instantánea + respuesta hablada `es-AR` TTS con fallback local `speechSynthesis`). Latencia medida en vivo: **`2.53 s`** end-to-end consultando saldos + tasa en vivo.
5. **Doble proveedor aislado (`Modo Demo` + `Belo MCP Real`) y cotizaciones en vivo con `$0`:**
   - **Modo Demo (Simulado):** saldos (`ARS`, `USDC`, `BRL`), alcancías, cotizaciones, expiración de 15 min y OTP demo (`482910`) en estado independiente.
   - **Belo MCP Real:** cliente OAuth 2.1 + Registro Dinámico de Cliente (DCR) + PKCE (`S256`) contra `https://b2b.belo.app/mcp` y `https://bifrost.belo.app`, listener loopback `127.0.0.1:43821` (desktop) o deep link `belocopilot://oauth/callback` (Android), sincronización Streamable HTTP/SSE sobre estado real aislado (`USD 0,00` sin contaminar con datos demo) y persistencia local `belo_mcp_session.json` (`0o600`).
   - **Cotizaciones reales con `$0`:** consulta `https://api.belo.app/public/price` (`USDC/ARS`, `BRL/ARS`, `BTC/USDC`, `ETH/USDC`) por pantalla o por voz sin necesitar saldo fondeado.

---

## Arquitectura y Seguridad (Desktop y Android Nativo)

```text
React 19 + Tailwind v4 + shadcn/ui (WebView2 / Android / Navegador)
        │  Comandos IPC tipados y acotados (bridge.ts)
        ▼
Núcleo Rust en Tauri v2 (staticlib + cdylib + rlib en src-tauri/src/)
  ├── assistant.rs  ── Orquestador IA Multi-Proveedor (Gemini -> OpenRouter -> OpenAI)
  │                    + RuleTurnGuard anti-inyección + fallback determinístico offline
  ├── agent.rs      ── Normalizador de español hablado/escrito (UTF-8 seguro) + explicador
  ├── voice.rs      ── Proxy seguro BuildSol STT/TTS (.env local) + router de comandos de voz
  ├── policy.rs     ── Guardián determinístico de 11 reglas + aritmética rust_decimal
  ├── belo_mcp.rs   ── BeloSimulatedStore (Demo/Live aislado) + BeloMcpLiveClient (OAuth PKCE / FX en vivo)
  ├── mcp_server.rs ── Firewall MCP oficial (HTTP 127.0.0.1:43822/mcp, 14 tools, 4 recursos, 2 prompts)
  └── lib.rs        ── #[cfg_attr(mobile, tauri::mobile_entry_point)] + fail-closed OTP en BeloMcpLive
```

> **APK Nativo Android listo:** Compilado, alineado y firmado (`releases/belo-copilot-arm64.apk`, **`17.94 MB`** / `18,807,066 bytes`, `targetSdkVersion 36`, `arm64-v8a`), con arquitectura preparada para embeberse vía **UniFFI** en la app oficial de Belo ([ver MOBILE.md](MOBILE.md)).

### Prácticas de seguridad y hallazgos verificados (Auditoría + Evals)
- **Aritmética decimal exacta e idempotencia:** `rust_decimal::Decimal` con operaciones `checked_*` (cero `f64`, cero desbordamientos) y clave única por intención.
- **Anti-escalada contra *Prompt Injection* (`RuleTurnGuard`):** detecta marcadores de jailbreak, exige intención textual explícita para flexibilizar topes/rieles/contactos/pánico y **bloquea proponer movimientos de dinero en el mismo turno** tras cualquier relajación de reglas.
- **Protección SSRF + aislamiento de claves:** `validate_llm_endpoint_url` bloquea RFC1918 (`10/8`, `172.16/12`, `192.168/16`), CGNAT (`100.64/10`), IPv6 ULA/link-local/IPv4-mapeadas (`fc00::/7`, `fe80::/10`, `169.254.*`), `.internal` y `.local`; `update_and_persist` borra la API key previa si cambia proveedor o host.
- **Fail-closed en Modo Real (`BeloMcpLive`):** ningún OTP local puede confirmar operaciones reales fuera del portal oficial `app.belo.app`; tokens redactados como `[REDACTED]` en `fmt::Debug` y capacidades Tauri acotadas a `https://*.belo.app/*`.

---

## Cómo ejecutar y verificar el proyecto

### Requisitos
- **Node.js** `>= 20.18` y **npm**
- Para escritorio Windows (**Tauri v2**): **Rust** (`rustc` / `cargo`) y **Visual Studio 2022 Build Tools (C++)**

### 1. Instalar dependencias y claves opcionales
```powershell
npm install
copy .env.example .env   # Opcional: SOL_API_KEY (voz BuildSol), GEMINI_API_KEY y OPENROUTER_API_KEY (nunca se suben a Git)
```

### 2. Ejecutar la aplicación nativa de Windows (con núcleo Rust)
```powershell
npm run tauri dev
```

### 3. Instalar o ejecutar en Android (APK ARM64 firmado)
- Artefacto generado localmente: `releases/belo-copilot-arm64.apk` (`17.94 MB`, ignora secretos en Git, llaves compiladas en memoria).
- Instalación rápida por USB: `adb install -r releases\belo-copilot-arm64.apk`.

### 4. Pruebas, Evals y auditoría estática
```powershell
# 51 pruebas unitarias + regresión S1–S4 + 12 casos adversariales determinísticos en Rust
cargo test --manifest-path src-tauri/Cargo.toml

# Evals en vivo contra Gemini + OpenRouter (0/6 alucinaciones, 0/6 fugas, 4/4 bloqueos adversariales)
cargo test --manifest-path src-tauri/Cargo.toml -- --ignored --test-threads=1 --nocapture

# Linter estricto sin advertencias
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings

# Build de producción frontend
npm run build
```

---

## Servidor MCP oficial de belo Copilot (para cualquier IA externa)

Además de consumir el MCP de Belo, **belo Copilot** actúa como un **Firewall Agéntico** (*MCP-over-MCP*) exponiendo un servidor HTTP Streamable JSON-RPC 2.0 en `http://127.0.0.1:43822/mcp` protegido por Bearer token rotativo (`bc_mcp_*`) comparado en tiempo constante.

1. Abre **Apartado Pro → Servidor MCP de belo Copilot (para IAs externas)** y activa el interruptor.
2. Elige el alcance (**Solo lectura + simulaciones** o **Lectura + Proponer (OTP obligatorio)**) y pulsa **Copiar config JSON**.
3. Pega la configuración en Claude Desktop, Cursor u otro cliente MCP compatible:
```json
{
  "mcpServers": {
    "belo-copilot": {
      "type": "http",
      "url": "http://127.0.0.1:43822/mcp",
      "headers": {
        "Authorization": "Bearer <TOKEN_ROTATIVO_DESDE_APARTADO_PRO>"
      }
    }
  }
}
```
4. **Capacidades expuestas:** `14` herramientas (`get_belo_balances`, `get_belo_live_rates`, `get_spending_rules`, `list_piggy_banks`, `list_scheduled_routines`, `search_trusted_contacts`, `get_audit_log`, `convert_amount_preview`, `simulate_policy_check`, `forecast_routines_cashflow`, `propose_money_movement`, `propose_scheduled_routine`, `get_proposal_status`, `trigger_panic_freeze`), `4` recursos y `2` prompts.
5. **Frontera inviolable (Plano del Agente vs. Plano Humano):** las IAs externas **nunca** pueden aprobar OTP, subir límites diarios, habilitar red cripto on-chain ni descongelar el escudo de pánico.
