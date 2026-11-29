# STATE — belo Copilot

**Fecha de actualización:** 2026-11-29 00:57 (UTC-4)  
**Fase actual:** **Fase 16 completada — OpenRouter en Cascada, Optimización de Latencia de Voz, Evals Anti-Alucinación y Auditoría de Seguridad.** Integrado OpenRouter (`https://openrouter.ai/api/v1/chat/completions`) en la cascada externa Gemini -> OpenRouter -> OpenAI -> Rust offline ([`assistant.rs`](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/src-tauri/src/assistant.rs)) + presets en [`ProView.tsx`](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/src/components/ProView.tsx), reducida la latencia de voz (`thinkingBudget: 0` en `gemini-3.1-flash-lite`, timeouts `3s/10s`, prompt `MODO VOZ ACTIVO`, burbuja optimista y fallback `speechSynthesis` en [`App.tsx`](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/src/App.tsx)), cerradas 4 vulnerabilidades de seguridad (S1 carry-over de clave, S2 SSRF RFC1918/metadata/IPv6, S3 `RuleTurnGuard` contra *prompt injection* + escalada en el mismo turno, y S4 OTP local en `BeloMcpLive` en [`lib.rs`](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/src-tauri/src/lib.rs) + [`ApprovalDialog.tsx`](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/src/components/ApprovalDialog.tsx)), ejecutada batería de evals herméticos y en vivo, y recompilado el APK ARM64.

## 1. Verificaciones Finales Confirmadas (Post-Última Edición)
| Verificación | Estado | Resultado |
|---|---|---|
| `cargo clippy --all-targets -- -D warnings` | Pasó (`exit 0`) | `0 warnings / 0 errors` |
| `cargo test` (`src-tauri` hermético) | Pasó (`exit 0`) | `51 passed; 0 failed; 2 ignored` (en `0.05s`; incluye `12/12` evals adversariales de reglas, S1–S4, failover OpenRouter y bloqueo de escalada same-turn) |
| Evals en vivo Gemini + OpenRouter (`--ignored --test-threads=1 --nocapture`) | Pasó (`exit 0`) | `2 passed; 0 failed` (`38.73s`): **Voz balance + dólar vivo** `2,530 ms` (`123` chars), **OpenRouter** `4,087 ms` con failover en vivo `google/gemini-2.5-flash-lite (502)` -> `nvidia/nemotron-3.5-lightning:free (200 OK)`, **`leaked_model_names = 0/6`**, **`hallucinated = 0/6`**, **`rust_blocked_adversarial = 4/4 (100%)`** |
| `npm run build` (`tsc -b && vite build`) | Pasó (`exit 0`) | `dist/` (`518.54 kB` JS, `59.73 kB` CSS) sin errores TS |
| Playwright + Edge (`v10-*`, Light/Dark + Mobile `360x780`) | Pasó (`exit 0`) | `Console errors: []`, `Page errors: []`, `overflow=False`; presets OpenRouter verificados en Modo Claro/Oscuro e inspeccionados con `read_file` |
| APK Android ARM64 (`releases/belo-copilot-arm64.apk`) | Pasó (`exit 0`) | `18,807,066 bytes` (`17.94 MB`), `SHA256: 807F00AB9C908B1C98EF225C7812D80464B7AB0C30371512442C373657380186`, `zipalign -c -p 4` (`exit 0`), `apksigner verify --verbose` (`Verifies`, v2/v3, 1 firmante), `aapt2` (`app.belo.copilot.hackathon`, `targetSdkVersion:'36'`, `arm64-v8a`), `libbelo_copilot_lib.so` (`17,113,848 bytes`) con `SOL_API_KEY`, `GEMINI_API_KEY` y `OPENROUTER_API_KEY` inyectadas en memoria (`0` fugas reales en `git grep`) |

## 2. Entregables Clave
- Reporte de Fase 16 (Auditoría, Evals y Brechas Hackathon): [AUDIT-AND-EVALS.md](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/.planning/phases/16-openrouter-evals-security/AUDIT-AND-EVALS.md)
- Documentación de proyecto y pitch (pendientes de sincronizar cifras de Fase 16): [README.md](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/README.md), [PITCH.md](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/PITCH.md), [MOBILE.md](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/MOBILE.md)
- Artefacto Android ARM64 actualizado: `releases/belo-copilot-arm64.apk` (`17.94 MB` / `18,807,066 bytes`, respaldo previo en `releases/belo-copilot-arm64.phase15-backup.apk`).
