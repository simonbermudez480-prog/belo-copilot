# belo Copilot

**Banca agéntica simple para Latinoamérica — con reglas claras, control humano obligatorio y explicación en lenguaje cotidiano.**

Proyecto desarrollado para el **Hackathon 30x × Belo (Banca Agéntica)**.

> Abrir muchas plataformas cripto se siente como entrar en una cabina de avión. **belo Copilot** transforma la potencia multimoneda y el servidor MCP oficial de Belo (`https://b2b.belo.app/mcp`) en un copiloto financiero calmo para personas que recién migran desde la banca tradicional, dejando las funciones avanzadas separadas en un **Apartado Pro** que no intimida a los principiantes.

---

## Capturas de la aplicación

### Modo Simple (Modo Claro y Modo Oscuro)
| Modo Claro — Vista principal | Modo Oscuro — Bloqueo automático por regla |
|---|---|
| ![Modo Simple Claro](screenshots/v2-simple-light.png) | ![Modo Simple Oscuro](screenshots/v2-simple-dark.png) |

### Confirmación Humana y Apartado Pro
| Modal de aprobación Belo (Enlace + OTP 6 dígitos) | Apartado Pro (Rieles, Inspector MCP y Auditoría) |
|---|---|
| ![Aprobación en Belo](screenshots/v2-approval-light.png) | ![Apartado Pro Oscuro](screenshots/v2-pro-dark.png) |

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
4. **Doble proveedor (`Modo Demo` + `Belo MCP Real`):**
   - **Modo Demo (Simulado):** imita saldos (`ARS`, `USDC`, `BRL`), alcancías con rendimiento (`4.8%` anual), cotizaciones, expiración de 15 min y código OTP (`482910`) sin depender de cuentas reales de usuario ni de la red del evento.
   - **Belo MCP Real:** cliente OAuth 2.1 + Registro Dinámico de Cliente (DCR) + PKCE (`S256`) contra `https://b2b.belo.app/mcp` y `https://bifrost.belo.app`, con listener loopback local (`127.0.0.1:43821`) y backoff ante respuestas HTTP `429`.

---

## Arquitectura y Seguridad (Defensa en Profundidad)

```text
React 19 + Tailwind v4 + shadcn/ui (WebView2 / Navegador)
        │  Comandos IPC tipados y acotados (bridge.ts)
        ▼
Núcleo Rust en Tauri v2 (src-tauri/src/)
  ├── agent.rs     ── Intérprete en español cotidiano (UTF-8 seguro) + explicador
  ├── policy.rs    ── Guardián determinístico de 11 reglas + aritmética rust_decimal
  ├── belo_mcp.rs  ── BeloSimulatedStore + BeloMcpLiveClient (OAuth PKCE / MCP HTTP)
  └── lib.rs       ── Estado compartido seguro + validador estricto *.belo.app
```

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

### 1. Instalar dependencias
```bash
npm install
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
# 13 pruebas unitarias de reglas, precisión decimal, redacción de secretos, UTF-8 y allowlist URL
cargo test --manifest-path src-tauri/Cargo.toml

# Linter estricto sin warnings
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings

# Build de producción frontend
npm run build
```

---

## Cómo conectar tu cuenta real de Belo (Hackathon)
1. Asegúrate de tener cuenta verificada en Belo y tu mail habilitado para el hackathon.
2. En la app nativa de escritorio (`npm run tauri dev`), haz clic en **Modo Demo → Cambiar** (o **Conexión Belo MCP** en **Apartado Pro**).
3. Selecciona **Belo MCP Real**, marca si deseas habilitar permisos de operación además de consulta, y pulsa **Preparar conexión OAuth con Belo**.
4. Haz clic en **Abrir login Belo** para iniciar sesión en `bifrost.belo.app`; el callback local (`127.0.0.1:43821`) completará el intercambio PKCE automáticamente.
