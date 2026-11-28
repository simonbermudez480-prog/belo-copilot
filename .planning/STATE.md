# STATE — belo Copilot

**Fecha de actualización:** 2026-11-28 13:45 (UTC-4)  
**Fase actual:** **Fase 12 completada.** Cotizaciones reales en vivo de Belo con `$0` fondeado (`https://api.belo.app/public/price` vía `fetch_belo_live_rates`, soporte en voz *"¿A cuánto está el dólar en Belo?"* y tarjeta **Cotizaciones de Belo** en `SimpleView`) + guion de demo en 2 actos actualizado en `PITCH.md` + APK ARM64 recompilado y firmado (`releases/belo-copilot-arm64.apk`).

## 1. Verificaciones Finales Confirmadas
| Verificación | Estado | Resultado |
|---|---|---|
| `cargo test` (`src-tauri`) | Pasó (`exit 0`) | `36 passed; 0 failed` (`src/lib.rs`: reglas, precisión decimal, `propose_structured_action`, rutinas + idempotencia diaria, voz BuildSol sin bypass + rutinas por voz + consulta de cotizaciones, aislamiento `live_store`, parsing SSE/balances MCP y `api.belo.app/public/price`, persistencia/redacción `belo_mcp_session.json`, OAuth loopback + CSRF, UTF-8, allowlist `*.belo.app`; `0` en `src/main.rs` y doc-tests) |
| `cargo clippy --all-targets -- -D warnings` | Pasó (`exit 0`) | `0 warnings / 0 errors` |
| `npm run build` (`tsc -b && vite build`) | Pasó (`exit 0`) | `dist/` compilado (`476.40 kB` JS bundle, `53.11 kB` CSS) sin errores |
| Android ARM64 APK (`gradlew assembleArm64Release` + `zipalign` + `apksigner`) | Pasó (`exit 0`) | `releases/belo-copilot-arm64.apk` (`16.86 MB` / `17676570 bytes`, firmado v2+v3 `Verifies`, `targetSdkVersion: 36`, `native-code: arm64-v8a`, `INTERNET` + `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS` + `POST_NOTIFICATIONS`, `lib/arm64-v8a/libbelo_copilot_lib.so` [`15984008 bytes`] + `classes.dex` + `AndroidManifest.xml` verificados en ZIP) |
| Playwright + Edge (`v4-*` / `v5-*` / `v6-mobile-live-zero.png` / `v6-mobile-live-rates.png`, Light/Dark + Mobile `360x780`) | Pasó (`exit 0`) | `Console errors: []`, `Page errors: []`, `doc=False`, `dialog=False`, aserciones `USD 0,00` + `USDC/ARS` en `Belo MCP Real` e inspección visual confirmada |
| Auditoría de secretos `.env` | Pasó (`exit 0`) | `git check-ignore` excluye `.env`, `*.keystore`, `jniLibs/` y `releases/*.apk`; `0` coincidencias de claves `SOL_API_KEY` en código y docs |

## 2. Entregables del Repositorio
- [README.md](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/README.md): Documentación completa, arquitectura y guía de uso/conexión MCP persistente + tasas en vivo con `$0`.
- [PITCH.md](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/PITCH.md): Guion de demo en **2 actos** (120 segundos: prueba real `$0` + flujo completo Modo Demo), mapa a la rúbrica y borradores *Construye en Público*.
- [MOBILE.md](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/MOBILE.md): Preparación nativa Tauri v2 Mobile (`Android`/`iOS`) y arquitectura productiva UniFFI.
- Artefacto local firmado (ignorado en Git): `releases/belo-copilot-arm64.apk` (`16.86 MB` / `17676570 bytes`).
- [.gitignore](file:///c:/Users/simon/OneDrive/Documents/Hackathon%2030X/.gitignore) y capturas verificadas en `screenshots/v4-*.png`, `screenshots/v5-*.png`, `screenshots/v6-mobile-live-zero.png` y `screenshots/v6-mobile-live-rates.png`.
- Correcciones recientes:
  - Cotizaciones en vivo de Belo con `$0` (`api.belo.app/public/price` vía `fetch_belo_live_rates`, parser decimal exacto `USDC/ARS` · `BRL/ARS` · `BTC/USDC` · `ETH/USDC`, consulta por voz `QueryTopic::MarketRates`, auto-carga al iniciar/sincronizar en Tauri y tira **Cotizaciones de Belo** en `SimpleView.tsx` + referencia offline en `sandboxEngine.ts`).
  - Aislamiento completo de `live_store` vs `store` Demo (`belo_mcp.rs` / `lib.rs` / `sandboxEngine.ts`) + cliente Streamable HTTP MCP real + persistencia atómica `app_data_dir/belo_mcp_session.json` (`0o600`).
