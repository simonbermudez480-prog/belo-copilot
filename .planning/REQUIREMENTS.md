# REQUIREMENTS — belo Copilot (Hackathon 30x × Belo: Banca Agéntica)

## 1. Propósito y Tesis del Producto
Construir **belo Copilot**, un banco agéntico de escritorio para Windows (con núcleo financiero determinístico en **Rust / Tauri v2** e interfaz accesible en **React + Tailwind CSS v4 + shadcn/ui**) diseñado para personas y negocios de Latinoamérica que hoy sienten que apps cripto tradicionales parecen una *"cabina de avión"*.

- **Audiencia principal (Modo Simple por defecto):** personas no técnicas de LatAm que quieren ahorrar en dólares digitales, convertir monedas o pagar entre países sin jerga cripto, sin temor a equivocarse y con explicación simple de cada movimiento.
- **Audiencia avanzada (Apartado Pro separado):** usuarios avanzados con control granular de reglas condicionales, multi-riel (`CVU/CBU`, `Pix`, `belotag`, redes cripto), trazabilidad de herramientas MCP (`https://b2b.belo.app/mcp`), cotizaciones y libro de auditoría inmutable.

## 2. Alineación con la Rúbrica del Hackathon
| Criterio | Peso | Cómo responde belo Copilot |
|---|---:|---|
| Impacto en el reto | 30% | Elimina la fricción de entrada para usuarios no cripto ("de cabina de avión a copiloto financiero") resolviendo reglas, control humano y transparencia. |
| Innovación | 20% | Separación estricta entre LLM/intención (no ejecuta pagos) y Guardián determinístico en Rust + divulgación progresiva (Modo Simple vs. Apartado Pro) + guía "Migrar a Belo sin miedo". |
| Viabilidad técnica | 20% | Operación completa de punta a punta en **Modo Simulado fiel** y soporte nativo al **MCP real de Belo** (`https://b2b.belo.app/mcp` por HTTP + OAuth PKCE/DCR). |
| Viabilidad de implementación | 20% | Arquitectura segura lista para producto: decimales exactos (`rust_decimal`), idempotencia, aislamiento de tokens en backend nativo, capacidades Tauri *deny-by-default*. |
| Presentación | 10% | Historia clara ("anti-cabina de avión"), identidad visual Belo (modo claro y oscuro verificados), flujo demo end-to-end replicable sin riesgo de WiFi. |

## 3. Pilares Obligatorios del Reto
1. **Reglas claras (Deterministic Policy Engine en Rust):**
   - La persona define límites por operación, tope diario/mensual, monedas/rieles habilitados, monto mínimo que exige doble confirmación y reglas de ahorro automático (% hacia alcancías / dólares digitales).
   - Cálculos monetarios con aritmética decimal exacta (`rust_decimal`), prohibido `f64`/`float` en montos y saldos.
   - Claves de idempotencia por intención para evitar pagos duplicados ante reintentos o `429`.
2. **Control humano fuera de banda (Human-in-the-Loop):**
   - El agente **nunca** mueve fondos en silencio ni puede auto-aprobarse.
   - Flujo obligatorio en dos pasos: (1) evaluación de reglas + cotización (`quote`), (2) tarjeta de revisión en lenguaje claro + enlace de aprobación de Belo (`https://*.belo.app/*`) con validez de 15 minutos y confirmación por código por correo (OTP).
3. **Transparencia en lenguaje simple:**
   - Cada acción propuesta o ejecutada incluye explicación humana: qué mueve, en qué monedas, cuál fue la comisión exacta, qué regla permitió o bloqueó la operación y por qué conviene (o no).
4. **Doble Proveedor (Real Belo MCP + Simulación Fiel):**
   - **Real:** Cliente HTTP MCP hacia `https://b2b.belo.app/mcp` con OAuth 2.1 + Registro Dinámico de Cliente (DCR) + PKCE en loopback local.
   - **Simulado:** `SimulatedBeloProvider` con saldos multi-moneda (`ARS`, `USDc/USDd`, `BRL`, `BTC`), alcancías con rendimiento, cotizaciones realistas, comisiones, expiración de 15 min y código OTP simulado para evaluación segura sin datos reales de usuarios ni dependencia de red.

## 4. Seguridad de Aplicación de Escritorio (Tauri v2)
- El renderer web (WebView2) es tratado como superficie no confiable: sin acceso directo a filesystem ni red arbitraria.
- IPC estrecho mediante comandos Tauri tipados y validados en Rust.
- Permisos en `src-tauri/capabilities/default.json` bajo principio de mínimo privilegio (`core:default` + `opener:allow-open-url` limitado a `https://*.belo.app/*`).
- Tokens OAuth y estado sensible aislados exclusivamente en el backend Rust.
- CSP estricta en `tauri.conf.json`.

5. **Asistente IA Híbrido Unificado en Modo Simple (Fase 14):**
   - Evoluciona el bloque de comando de Modo Simple hacia un hilo conversacional unificado (texto y voz en el mismo canal) manteniendo intacto el sistema visual (`.surface-sheet`, `.surface-well`, Modo Claro/Oscuro).
   - **Motor Híbrido sin bloqueo:** Soporta LLM opcional (Gemini nativo o proveedores compatibles con OpenAI como OpenAI/Groq/OpenRouter/Ollama vía *tool calling* ejecutado exclusivamente en Rust, con API key protegida y redactada) y garantiza operación completa **100% offline/determinística en Rust** cuando no hay clave externa o la red falla.
   - **Control total bajo las 11 reglas de Rust:** Puede proponer movimientos, simular reglas *dry-run*, cotizar tasas reales, gestionar rutinas (crear, pausar/activar, omitir hoy, ejecutar ahora, eliminar y proyectar flujo de caja), ajustar topes/porcentajes/contactos de confianza/rieles/monedas/congelamiento, navegar vistas/temas, sincronizar Belo MCP y controlar el servidor MCP local, **sin poder jamás auto-aprobar operaciones OTP ni desactivar `alwaysRequireApproval`**.
6. **Cascada Multi-Modelo, Voz IA Unificada y Rediseño Conversacional Moderno (Fase 15):**
   - **Cascada de fallbacks IA antes del planificador offline:** Orquestación multi-modelo (`gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-3.5-flash-lite`, `gemini-3.5-flash`, `gemini-flash-latest`, `gemini-2.5-pro`) y salto automático a proveedor secundario compatible OpenAI si está configurado, antes de recurrir al planificador determinístico offline de Rust.
   - **Cero exposición de modelos/proveedores en UI:** La interfaz de usuario final jamás revela `"Gemini"`, IDs de modelos ni etiquetas técnicas de fallback.
   - **Voz 100% unificada al hilo IA:** La voz (`BuildSol STT/TTS`) reutiliza el mismo historial conversacional y la cascada multi-modelo completa, con acciones y respuesta hablada unificadas.
   - **Experiencia visual estilo Gemini / Claude en Modo Simple:** Lienzo conversacional limpio y aireado sin cajas internas ni ruido técnico, compositor tipo píldora con micrófono integrado y contraste WCAG AAA claro/oscuro/móvil.
7. **Cascada OpenRouter, Baja Latencia en Voz, Evals y Endurecimiento de Seguridad (Fase 16):**
   - **Multi-proveedor real:** soporte `OPENROUTER_API_KEY` (`google/gemini-2.5-flash-lite`, `nvidia/nemotron-3.5-lightning:free`, `qwen/qwen3.5-flash-02-23`, `qwen/qwen3.7-flash`) ante fallo/cuota de Gemini, más presets rápidos en **Apartado Pro**.
   - **Baja latencia de voz:** `gemini-3.1-flash-lite` con `thinkingConfig: { thinkingBudget: 0 }`, timeouts `3s/10s`, prompt conciso `MODO VOZ ACTIVO`, burbuja optimista tras STT, acote TTS `<= 220` chars y fallback local `speechSynthesis`.
   - **Auditoría AppSec y Evals:** parches S1–S4 (aislamiento de API key por proveedor/host, bloqueo SSRF completo, `RuleTurnGuard` anti-inyección y bloqueo same-turn, fail-closed OTP en `BeloMcpLive`) y batería de evals herméticos (`12/12`) + en vivo (`0` alucinaciones, `4/4` bloqueos Rust).

## 6. Requisitos de Calidad Visual y UX
- Construido con `ui-styling` (Tailwind CSS v4 + shadcn/ui sobre Radix UI) y `ui-ux-pro-max`.
- Paleta inspirada en la identidad de Belo (Violeta eléctrico + alto contraste en modo claro y modo oscuro) con tipografía `IBM Plex Sans` y `IBM Plex Mono` (`tabular-nums` para cifras monetarias).
- Iconografía exclusivamente con SVG (`lucide-react`), prohibidos los emojis como iconos de UI.
- Verificación visual obligatoria mediante capturas automatizadas con Playwright en **Modo Claro** y **Modo Oscuro** e inspección multimodal de contraste (WCAG AA/AAA), jerarquía y diseño responsivo antes de declarar la UI terminada.
