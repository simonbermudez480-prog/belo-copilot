# Guion de Pitch y Demo — belo Copilot (2 minutos)

## 1. Mapa con los Criterios de Evaluación
| Criterio | Peso | Qué demostramos en vivo |
|---|---:|---|
| **Impacto en el reto** | 30% | Resuelve el miedo de entrar al mundo cripto ("cabina de avión") con **Modo Simple** en español cotidiano, **reglas claras**, **aprobación por código Belo**, **rutinas programadas** y **explicación transparente** de cada movimiento. |
| **Innovación** | 20% | Arquitectura **MCP-over-MCP Firewall** (*cualquier IA externa pasa por nuestro servidor MCP local en Rust sin poder tocar OTP ni topes*), **Guardián determinístico (`rust_decimal`)**, divulgación progresiva (**Modo Simple** vs. **Apartado Pro**), **Rutinas push Android** e idempotencia diaria + **cotizaciones reales con `$0`**. |
| **Viabilidad técnica** | 20% | App nativa **Tauri v2 + Rust** en PC y **APK Android ARM64 firmado (`17.35 MB`)** con `38/38` pruebas unitarias en verde, `0` warnings en `clippy`, servidor MCP propio (`127.0.0.1:43822/mcp` con 14 tools / 4 recursos / 2 prompts), voz Push-to-Talk vía **BuildSol**, sesión OAuth 2.1 DCR+PKCE persistente (`b2b.belo.app/mcp`) y tasas reales en vivo (`api.belo.app/public/price`). |
| **Viabilidad de implementación** | 20% | Arquitectura lista para producción bancaria: el mismo crate Rust (`cdylib`/`staticlib`) compila para Windows, Android e iOS o se incrusta vía **UniFFI** en la app oficial de Belo, con cero flotantes, idempotencia, persistencia `0o600` y secretos redactados. |
| **Presentación** | 10% | Demo transparente en **2 actos** (120 segundos) probando integración real con `$0` en Belo + flujo operativo completo en Modo Demo. |

---

## 2. Guion Cronometrado en 2 Actos (Demo de Punta a Punta — 120 segundos)

### 0:00 – 0:15 · El problema y la tesis
> "En Latinoamérica la gente quiere proteger su plata y moverse entre pesos, dólares y reales, pero abrir muchas apps cripto se siente como entrar en la cabina de un avión. Construimos **belo Copilot**: un copiloto financiero con estética Belo que ejecuta reglas determinísticas en Rust, deja lo técnico en un **Apartado Pro**, y funciona nativamente en escritorio y Android."

### Acto 1 (0:15 – 0:50) · Prueba de Integración Real (`Belo MCP Real`, `$0` fondeado)
> *"No hace falta tener saldo fondeado para comprobar que la app habla con Belo de verdad:"*
1. En el celular (APK nativo), mostrar que al abrir la app ya restauró la **sesión persistente OAuth 2.1 (`belo_mcp_session.json`)** en `Belo MCP Real` sin volver a loguear.
2. Pulsar **Sincronizar**: muestra exactamente **`USD 0,00`** (`$ 0,00 ARS`, `USD 0,00`, `R$ 0,00 BRL`) sin mezclar datos de prueba.
3. Señalar la tarjeta **Cotizaciones de Belo (`En vivo · $0 requerido`)** o preguntar por voz **"¿A cuánto está el dólar en Belo?"**: responde con la tasa real instantánea desde `api.belo.app/public/price` (`USDC/ARS`, `BRL/ARS`, `BTC`, `ETH`).
4. Abrir **Apartado Pro → Inspector de llamadas MCP (JSON-RPC)**: mostrar las respuestas reales **`200 OK`** con latencia en `ms` (`mcp_tools_list`, lectura de cuenta y `belo_live_fx_rates`), junto al **Servidor MCP de belo Copilot (`127.0.0.1:43822/mcp`)** para conectar Claude/ChatGPT/Cursor bajo nuestras reglas en Rust sin acceso a OTP.
5. Intentar **"Pasá $80.000 pesos a dólares"** en `Belo MCP Real`: el **Escudo en Rust** frena la operación antes de ejecutar por **saldo real insuficiente (`$0` movidos)**.

### Acto 2 (0:50 – 1:45) · Experiencia y Ejecución Completa (`Modo Demo`, mismo núcleo Rust)
> *"Para no mover fondos personales en escena, cambiamos en 1 toque a Modo Demo sobre el mismo motor Rust:"*
1. Tocar **Belo MCP Real → Modo Demo** y pedir por voz Push-to-Talk o botón **"Pasar $80.000 pesos a dólares"**: mostrar las **11 verificaciones en Rust**, la comisión exacta (`0,35%`) y aprobar en el modal oficial simulado con el código OTP **`482910`**.
2. Pulsar **"Intentar envío de USD 500"** y **"Intentar red cripto"**: el escudo frena ambas al instante (límite por operación `USD 150` y red on-chain desactivada en **Modo Simple**). **`$0` movidos.**
3. Mostrar **Rutinas programadas** (*"Pasajes de la U"* Lun–Vie `07:00`) con disparo de **notificación push nativa en Android** y confirmación humana obligatoria, más **Simular cobro de sueldo (`$250.000 ARS`)** con propuesta automática de apartar `20%` a alcancía (`4,8% anual`).

### 1:45 – 2:00 · Cierre
> "Belo ya resolvió la infraestructura y el servidor MCP; nosotros construimos la experiencia simple en español, las rutinas con control humano y el guardián determinístico en Rust para PC y Android — listo para integrarse en la app de Belo vía **UniFFI**."

---

## 3. Borradores para el Reto Extra: Construye en Público

### Post 1 (X / LinkedIn — Concepto y arquitectura)
> Hoy en el hackathon de @30x_org × @belo_app arrancamos construyendo **belo Copilot**
>
> El problema: para mucha gente en LatAm, entrar al mundo cripto se siente como meterse en una cabina de avión.
>
> Nuestra apuesta: banca agéntica con estética Belo en dos niveles:
> - **Modo Simple**: pides en español cotidiano (*"pasá 80.000 pesos a dólares"*, *"pagá por Pix"*), con límites claros y aprobación por código Belo.
> - **Núcleo en Rust + Tauri v2**: aritmética decimal exacta (`rust_decimal`) para que la IA nunca pueda saltarse tus topes ni mover plata sin tu código.
> - **Apartado Pro**: separado para usuarios avanzados con control de rieles e inspector MCP (`b2b.belo.app/mcp`).
>
> #30xHackathon #BancaAgentica #belo #BuildInPublic

### Post 2 (X / LinkedIn — Avance visual + auditoría Rust)
> Día de construcción en **belo Copilot** para el reto de @belo_app × @30x_org
>
> Cerramos dos hitos hoy:
> 1. Rediseño completo en Modo Claro y Modo Oscuro eliminando el ruido de tarjetas para priorizar claridad financiera y contraste real.
> 2. Auditoría de seguridad en Rust con aritmética decimal chequeada contra desbordamientos, secretos redactados en memoria y cliente OAuth 2.1 PKCE listo para `b2b.belo.app/mcp`.
>
> Próximo paso: compilación nativa en Android y demo de punta a punta.
>
> #BuildInPublic #Rust #Tauri #FintechLatam

### Post 3 (X / LinkedIn — APK Android, Servidor MCP Firewall y Prueba Real con `$0`)
> Listo el build nativo Android ARM64 de **belo Copilot** para @30x_org × @belo_app
>
> Qué sumamos en la recta final:
> - **Servidor MCP oficial (`127.0.0.1:43822/mcp`)**: cualquier IA externa (Claude, ChatGPT, Cursor) se conecta bajo nuestro firewall Rust (`14 tools`, `4 recursos`, `2 prompts`, cero acceso a OTP o topes).
> - **Sesión MCP persistente + estado real aislado**: tu cuenta real muestra su saldo exacto (`USD 0,00` sin mezclar datos Demo) y conserva el login OAuth 2.1 entre reinicios.
> - **Cotizaciones reales con `$0`**: consulta en vivo dólar digital, real Pix, Bitcoin y Ethereum (`api.belo.app/public/price`) por pantalla o por voz.
> - **Rutinas programadas**: avisos push nativos en Android (*"Pasajes de la U"*) con confirmación humana obligatoria.
> - `38/38` pruebas unitarias en Rust y `0` warnings en Clippy.
>
> #BuildInPublic #BancaAgentica #RustLang #TauriMobile
