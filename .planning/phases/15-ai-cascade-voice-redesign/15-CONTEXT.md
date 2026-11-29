# Fase 15 — Contexto de Planificación y Diagnóstico Auditado

**Fecha:** 2026-11-28  
**Respaldo previo verificado:** Commit `79f9bde` (`main`), rama `backup/phase14-checkpoint`, tag `v0.14-phase14-backup`, APK `releases/belo-copilot-arm64.phase14-backup.apk` (`18,712,858 bytes`).

## 1. Hallazgos exactos en el código (sin suposiciones)

1. **Sin cascada multi-modelo real (caída prematura a Rust):**
   - `src-tauri/src/assistant.rs` (`L38-L39`, `L2063-L2070`): `DEFAULT_GEMINI_MODEL` y `FALLBACK_GEMINI_MODEL` tienen ambos el mismo valor `"gemini-2.5-flash-lite"`, por lo que `active_model != FALLBACK_GEMINI_MODEL` siempre es `false`. Además, solo contempla `HTTP 429` una vez; ante `500`/`502`/`503`/`504`, timeouts, errores de red o respuestas vacías cae directo en `run_deterministic_assistant` (`L429`).
   - `AssistantLlmRuntime::from_storage` (`L105-L114`): si existe `belo_assistant_llm.json` previo con `RustOnly` o `api_key: None`, no rehidrata las credenciales disponibles en `.env` ni en compilación (`BELO_MOBILE_GEMINI_API_KEY`).
   - Modelos `generateContent` verificados en la cuenta actual (`v1beta/models`): `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.5-pro`, `gemini-3.5-flash`, `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-flash-latest`, `gemini-flash-lite-latest`, `gemini-pro-latest`.

2. **Exposición del modelo Gemini y motores internos al usuario:**
   - `src/components/AssistantCopilotCard.tsx` (`L196`, `L229-L319`, `L412-L425`): muestra el nombre exacto del modelo (`gemini-2.5-flash-lite`) o `"Motor Rust (11 reglas)"` en el encabezado, expone `"Google Gemini"` / `"Modelo"` / `"Endpoint"` y antepone `msg.engineLabel` en mayúsculas sobre cada respuesta.
   - `src-tauri/src/domain.rs` (`L507-L513`), `src-tauri/src/assistant.rs` (`L159-L163`, `L451-L457`, `L2009-L2075`), `src/App.tsx` (`L447`, `L483`, `L811`) y `src/lib/sandboxEngine.ts` (`L497-L501`, `L1834-L1848`): devuelven y renderizan `"Gemini + Motor Rust"`, `"Gemini"`, `"Respaldo Rust"` y `"Voz + Motor Rust"`.

3. **Por qué al hablar por voz se percibe el motor anterior:**
   - `src-tauri/src/lib.rs` (`L2141-L2160`): `execute_voice_command` llama `run_assistant_turn(..., Vec::new())` sin pasar historial de conversación y devuelve `VoiceExecutionResult` descartando `actions_taken` y `engine_used`.
   - `src/App.tsx` (`L782-L819`, `L822-L865`): `applyVoiceExecutionResult` fuerza `engineLabel: "Voz + Motor Rust"`, omite `actionsTaken`, muestra la tarjeta flotante legada de `VoiceCommandDock` (`voiceFeedback`) y no pasa `assistantMessages` como contexto previo.
   - Si falla la primera llamada LLM sin cascada (`assistant.rs:429`), la voz cae automáticamente en `run_deterministic_assistant`.

4. **UI del Modo Simple (referencia visual actual `screenshots/v8-desktop-assistant-*.png`):**
   - El chat actual vive comprimido dentro de un recuadro con scroll (`max-h-[340px]`), múltiples bordes anidados, badges técnicos en cabecera, cejas ALL-CAPS encima de cada mensaje y formulario inline de proveedor/API key visible en Modo Simple.

## 2. Alcance de la Fase 15
- **Cascada multi-modelo IA en Rust (sin caer en Rust offline mientras exista algún modelo/proveedor vivo):** secuencia ordenada de modelos Gemini + salto automático a proveedor secundario compatible OpenAI si está disponible, con protección idempotente frente a herramientas mutantes y rehidratación automática de credenciales de entorno. El motor determinístico en Rust queda estrictamente como último recurso de emergencia o modo offline explícito.
- **Privacidad de arquitectura / cero fugas de modelo:** ningún texto, badge, cabecera o mensaje de error en Modo Simple menciona `"Gemini"`, nombres internos de modelos (`gemini-*`, `gpt-*`) ni detalles de fallback interno.
- **Voz conversacional verdaderamente unificada con IA:** transcripción BuildSol entrando directo al mismo canal conversacional con historial real (`assistantMessages`), cascada IA completa, chips de acciones ejecutadas y respuesta hablada TTS de la respuesta real del asistente.
- **Rediseño moderno estilo Gemini / Claude para el agente en Modo Simple:** lienzo conversacional limpio sin cajas internas ni jerga técnica, mensajes de asistente en prosa editorial aireada, compositor inferior tipo píldora con micrófono integrado y contraste WCAG AAA verificado en Light/Dark y móvil.
