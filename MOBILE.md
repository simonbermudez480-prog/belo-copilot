# Arquitectura Móvil Nativa (Android, iOS y UniFFI) — belo Copilot

Aunque **belo Copilot** corre hoy en Windows para la demostración local de escritorio, el núcleo financiero en Rust está diseñado desde el día uno para ejecutarse **nativamente en teléfonos Android e iOS** sin reescribir la lógica de seguridad.

---

## 1. Qué ya está listo en el repositorio (Tauri v2 Mobile)

| Capa | Configuración aplicada | Ubicación |
|---|---|---|
| **Librería ARM64 compartida** | `crate-type = ["staticlib", "cdylib", "rlib"]` para compilar `.so` (Android) y `.a` (iOS) | [Cargo.toml](src-tauri/Cargo.toml) |
| **Entry point móvil Rust** | `#[cfg_attr(mobile, tauri::mobile_entry_point)]` sobre `pub fn run()` | [lib.rs](src-tauri/src/lib.rs) |
| **Versiones objetivo Android / iOS** | `minSdkVersion: 24` (Android 7+) y `minimumSystemVersion: "15.0"` (iOS 15+) | [tauri.conf.json](src-tauri/tauri.conf.json) |
| **Scripts CLI móviles** | `tauri:android:init`, `tauri:android:dev`, `tauri:android:build`, `tauri:ios:init`, `tauri:ios:dev` | [package.json](package.json) |
| **OAuth 2.1 PKCE multiplataforma** | Loopback `127.0.0.1:43821` en escritorio; deep link `belocopilot://oauth/callback` + `complete_belo_oauth_callback` + validación CSRF `state` en móvil | [belo_mcp.rs](src-tauri/src/belo_mcp.rs) |
| **Viewport y safe areas nativas** | `viewport-fit=cover`, `env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`, `overscroll-behavior-y: none` y auditoría `375px` sin overflow | [index.html](index.html), [SidebarRail.tsx](src/components/SidebarRail.tsx), [VoiceCommandDock.tsx](src/components/VoiceCommandDock.tsx) |

---

## 2. Cómo compilar el `.apk` de Android (cuando instales Android SDK/NDK)

> Requiere **JDK 17+**, **Android SDK + NDK** (`ANDROID_HOME` y `NDK_HOME` configurados) y aproximadamente 4–6 GB de espacio libre. Para iOS se requiere macOS con Xcode.

```powershell
# 1. Instalar targets ARM de Rust
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android

# 2. Generar proyecto nativo Android (src-tauri/gen/android)
npm run tauri:android:init
```

Antes de compilar el `.apk` final con voz por micrófono y deep link OAuth en Android, agrega en `src-tauri/gen/android/app/src/main/AndroidManifest.xml`:

```xml
<!-- Permiso de micrófono para Push-to-Talk tipo WhatsApp -->
<uses-permission android:name="android.permission.RECORD_AUDIO" />

<!-- Deep link OAuth para regresar desde el login oficial de Belo -->
<intent-filter>
  <action android:name="android.intent.action.VIEW" />
  <category android:name="android.intent.category.DEFAULT" />
  <category android:name="android.intent.category.BROWSABLE" />
  <data android:scheme="belocopilot" android:host="oauth" android:pathPrefix="/callback" />
</intent-filter>
```

Luego compila o ejecuta en un dispositivo/emulador conectado:

```powershell
npm run tauri:android:dev     # Desarrollo en vivo en celular o emulador
npm run tauri:android:build   # Genera APK en src-tauri/gen/android/app/build/outputs/apk/
```

---

## 3. Ruta de producción para Belo (UniFFI + Doble Validación)

En un despliegue productivo dentro de la app móvil oficial de **Belo**:

1. **Mismo núcleo Rust embebido vía UniFFI:** Las reglas y tipos monetarios exactos (`domain.rs` + `policy.rs` + `rust_decimal`) no dependen de Tauri ni de UI: se exportan como crate nativo para **Kotlin (Android)** y **Swift (iOS)** o **React Native** mediante **UniFFI**.
2. **Secretos en enclave del teléfono:** Los tokens OAuth y claves locales viven en **Android Keystore** / **iOS Keychain**, protegidos por biometría del sistema (huella o Face ID).
3. **Validación espejo cliente + servidor:** El teléfono pre-valida límites al instante sin latencia y el backend de Belo vuelve a ejecutar exactamente las mismas reglas antes de pedir el código OTP por correo, garantizando seguridad incluso ante dispositivos comprometidos.
