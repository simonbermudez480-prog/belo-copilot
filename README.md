# belo Copilot

**Banca agéntica simple para Latinoamérica — con reglas claras, control humano obligatorio y explicación en lenguaje cotidiano.**

Proyecto desarrollado para el **Hackathon 30x × Belo (Banca Agéntica)**.

> Abrir muchas plataformas cripto se siente como entrar en una cabina de avión. **belo Copilot** transforma la potencia multimoneda y el servidor MCP oficial de Belo (`https://b2b.belo.app/mcp`) en un copiloto financiero calmo para personas que recién migran desde la banca tradicional, dejando las funciones avanzadas separadas en un **Apartado Pro** que no intimida a los principiantes.

---

## Capturas de la aplicación

### Modo Simple + Voz estilo WhatsApp (Claro y Oscuro)
| Modo Claro — Bóveda Belo y Push-to-Talk | Modo Oscuro — Propuesta por voz y respuesta |
|---|---|
| ![Modo Simple Claro](screenshots/v3-voice-simple-light.png) | ![Modo Simple Oscuro](screenshots/v3-voice-simple-dark.png) |

### Comandos de Voz, Confirmación Humana y Apartado Pro
| Panel de comandos de voz (BuildSol) | Modal de aprobación Belo (Enlace + OTP) | Apartado Pro (MCP y Auditoría) |
|---|---|---|
| ![Comandos de voz](screenshots/v3-voice-help-light.png) | ![Aprobación en Belo](screenshots/v2-approval-light.png) | ![Apartado Pro Oscuro](screenshots/v3-voice-pro-dark.png) |

---

## Qué resuelve frente al reto de Belo

1. **Reglas claras antes de cotizar:**
   - Topes por operación (`USD`), presupuesto máximo diario, porcentajes de ahorro automático en alcancías, restricción opcional a contactos de confianza, techo máximo de comisión y botón de pánico (*Congelar agente*).
   - En **Modo Simple**, los envíos por red cripto on-chain arrancan apagados por defecto para evitar errores irreversibles en usuarios nuevos.
2. **Control humano fuera de banda (sin bypass):**
   - El agente **nunca** puede mover plata en silencio ni auto-aprobarse.
   - Toda operación pasa por dos pasos explícitos: (1) validación determinística + cotización en Belo (vigencia 15 min) y (2) confirmación mediante el enlace oficial `https://*.belo.app/*` y código OTP por correo.
3. **Transparencia en lenguaje cotidiano:**
   - Cada propuesta, ejecución o freno automático se explica en español simple: qué sale, qué llega, tipo de cambio, comisión exacta y qué regla se aplicó.
4. **Control integral por voz estilo WhatsApp (BuildSol LatAm AI):**
   - Mantén presionado el botón de micrófono abajo a la derecha (o **`Ctrl + Espacio`**) y suelta para enviar; desliza a la izquierda o presiona `Esc` para cancelar antes de enviar.
   - Opera toda la app por voz en español latinoamericano (`sol-transcribe-v1` STT + respuesta hablada `es-AR` TTS): consultar saldos/alcancías y cotizaciones reales en vivo (*"¿A cuánto está el dólar en Belo?"*), ajustar topes, activar/desactivar Pix, congelar o reactivar el agente, alternar Modo Simple / Apartado Pro, cambiar tema Claro / Oscuro, simular cobro de sueldo y preparar operaciones financieras.
   - **Frontera bancaria intacta:** los comandos de voz **nunca** pueden mover plata ni desactivar el código OTP de 6 dígitos; decir *"aprobar"* únicamente abre el modal de confirmación manual en Belo.
5. **Doble proveedor aislado (`Modo Demo` + `Belo MCP Real`) y cotizaciones en vivo con `$0`:**
   - **Modo Demo (Simulado):** imita saldos (`ARS`, `USDC`, `BRL`), alcancías con rendimiento (`4.8%` anual), cotizaciones, expiración de 15 min y código OTP (`482910`) en un estado independiente sin mezclar datos reales.
   - **Belo MCP Real:** cliente OAuth 2.1 + Registro Dinámico de Cliente (DCR) + PKCE (`S256`) contra `https://b2b.belo.app/mcp` y `https://bifrost.belo.app`, con listener loopback local (`127.0.0.1:43821`), sincronización Streamable HTTP (`initialize` → `tools/list` → `tools/call` de lectura) sobre un estado aislado que refleja tu saldo real (incluso `USD 0,00`), persistencia local de sesión (`belo_mcp_session.json` con permisos `0o600` y refresh automático ante `401`) y controles **Sincronizar** y **Desconectar**.
   - **Cotizaciones reales en vivo (`$0` requerido):** consulta `https://api.belo.app/public/price` (`USDC/ARS`, `BRL/ARS`, `BTC/USDC`, `ETH/USDC`) desde la tarjeta **Cotizaciones de Belo** o por voz, registrando latencia real `200 OK` en **Apartado Pro** sin necesitar cuenta fondeada.

---

## Arquitectura y Seguridad (Defensa en Profundidad — Desktop y Móvil)

```text
React 19 + Tailwind v4 + shadcn/ui (WebView2 / Android / iOS / Navegador)
        │  Comandos IPC tipados y acotados (bridge.ts)
        ▼
Núcleo Rust en Tauri v2 (crate staticlib + cdylib + rlib en src-tauri/src/)
  ├── agent.rs      ── Intérprete en español hablado/escrito (UTF-8 seguro) + explicador
  ├── voice.rs      ── Proxy seguro BuildSol STT/TTS (.env local) + router de comandos de voz
  ├── policy.rs     ── Guardián determinístico de 11 reglas + aritmética rust_decimal
  ├── belo_mcp.rs   ── BeloSimulatedStore (Demo/Live aislado) + BeloMcpLiveClient (OAuth PKCE / tasas en vivo)
  ├── mcp_server.rs ── Firewall MCP oficial (HTTP 127.0.0.1:43822/mcp, 14 tools, 4 recursos, 2 prompts)
  └── lib.rs        ── #[cfg_attr(mobile, tauri::mobile_entry_point)] + validador *.belo.app
```

> **Listo para móvil (Android e iOS):** El mismo núcleo Rust (`cdylib` / `staticlib`) y la UI adaptada con `safe-area-inset` están preparados para **Tauri v2 Mobile** (`minSdkVersion: 24`, iOS `15.0`, OAuth deep link `belocopilot://oauth/callback`) o para embeberse dentro de la app nativa de Belo mediante **UniFFI**. Ver guía completa en [MOBILE.md](MOBILE.md).

### Prácticas de seguridad implementadas en Rust
- **Aritmética decimal exacta y segura:** `rust_decimal::Decimal` con `checked_add`, `checked_sub`, `checked_mul` y `checked_div` (cero flotantes `f64`, cero *panic* por desbordamiento).
- **Idempotencia:** cada intención genera una clave única (`op-...` / `autosave-...`) verificada antes de ejecutar para evitar cobros duplicados ante reintentos.
- **Aislamiento de secretos:** tokens OAuth, `refresh_token`, `oauth_state` y `pkce_verifier` viven solo en Rust con `fmt::Debug` redactado como `[REDACTED]` y nunca se serializan al frontend.
- **Capacidades Tauri *deny-by-default*:** `src-tauri/capabilities/default.json` y `validate_belo_url` restringen la apertura externa exclusivamente a enlaces `https://*.belo.app/*`.

---

## Cómo ejecutar el proyecto

### Requisitos
- **Node.js** `>= 20.18` y **npm**
- Para correr la app nativa de Windows (**Tauri v2**): **Rust** (`rustc` / `cargo`) y **Visual Studio 2022 Build Tools (Desktop development with C++)**

### 1. Instalar dependencias y configurar voz (opcional)
```bash
npm install
copy .env.example .env   # Opcional: agrega SOL_API_KEY de buildsol.ai en .env (nunca se sube a Git)
```

### 2. Ejecutar la aplicación nativa de Windows (Tauri v2 + núcleo Rust)
```bash
npm run tauri dev
```

### 3. Ejecutar en navegador (Modo Demo web)
```bash
npm run dev
```

### 4. Pruebas y auditoría estática
```bash
# 38 pruebas unitarias: reglas, precisión decimal, Mover plata, rutinas, aislamiento Belo MCP Real / Demo, parsing SSE/balances y api.belo.app/public/price, persistencia de sesión, Servidor MCP local HTTP/JSON-RPC (14 tools, 401 y no-bypass), voz sin bypass y consultas FX, OAuth loopback/CSRF, UTF-8 y allowlist URL
cargo test --manifest-path src-tauri/Cargo.toml

# Linter estricto sin warnings
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings

# Build de producción frontend
npm run build
```

---

## Cómo conectar tu cuenta real de Belo (Hackathon)
1. Asegúrate de tener cuenta verificada en Belo y tu mail habilitado para el hackathon.
2. En la app nativa de escritorio (`npm run tauri dev`) o Android (`releases/belo-copilot-arm64.apk`, `17.35 MB` / `18196762 bytes`), haz clic en **Modo Demo → Cambiar** (o **Conexión Belo MCP** en **Apartado Pro**).
3. Selecciona **Belo MCP Real**, marca si deseas habilitar permisos de operación además de consulta, y pulsa **Preparar conexión OAuth con Belo**.
4. Haz clic en **Abrir login Belo** para iniciar sesión en `bifrost.belo.app`; el callback local (`127.0.0.1:43821`) completará el intercambio PKCE y sincronizará tus saldos reales + cotizaciones en vivo automáticamente.
5. Tu sesión queda guardada de forma segura (`belo_mcp_session.json` dentro de `app_data_dir`) para próximos reinicios; puedes actualizar saldos con **Sincronizar**, consultar tasas reales con `$0` desde **Cotizaciones de Belo** / voz, o cerrar la sesión con **Desconectar**.

---

## Servidor MCP oficial de belo Copilot (para cualquier IA externa)

Además de consumir el MCP de Belo, **belo Copilot** actúa como un **Firewall Agéntico** (*MCP-over-MCP*) exponiendo un servidor HTTP Streamable JSON-RPC 2.0 en `http://127.0.0.1:43822/mcp` protegido por Bearer token (`bc_mcp_*`) comparado en tiempo constante.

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
4. **Capacidades expuestas:** 14 herramientas (`get_belo_balances`, `get_belo_live_rates`, `get_spending_rules`, `list_piggy_banks`, `list_scheduled_routines`, `search_trusted_contacts`, `get_audit_log`, `convert_amount_preview`, `simulate_policy_check`, `forecast_routines_cashflow`, `propose_money_movement`, `propose_scheduled_routine`, `get_proposal_status`, `trigger_panic_freeze`), 4 recursos (`belo://rules/current`, `belo://rates/live`, `belo://routines/active`, `belo://audit/recent`) y 2 prompts (`plan_monthly_savings`, `check_brazil_pix_budget`).
5. **Frontera inviolable (Plano del Agente vs. Plano Humano):** las IAs externas **nunca** pueden aprobar OTP, subir límites diarios, habilitar red cripto on-chain ni descongelar el escudo de pánico.
