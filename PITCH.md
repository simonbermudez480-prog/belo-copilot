# Guion de Pitch y Demo — belo Copilot (2 minutos)

## 1. Mapa con los Criterios de Evaluación
| Criterio | Peso | Qué demostramos en vivo |
|---|---:|---|
| **Impacto en el reto** | 30% | Resuelve el miedo de entrar al mundo cripto ("cabina de avión") con **Modo Simple** en español cotidiano, **reglas claras**, **aprobación por código Belo** y **explicación transparente** de cada movimiento. |
| **Innovación** | 20% | Separación estricta entre intención en lenguaje natural y un **Guardián determinístico en Rust (`rust_decimal`)** + divulgación progresiva (**Modo Simple** vs. **Apartado Pro**) + onboarding *"Migrar a Belo sin miedo"*. |
| **Viabilidad técnica** | 20% | App nativa **Tauri v2 + Rust** funcionando de punta a punta con `13/13` tests unitarios en verde, `0` warnings en `clippy`, `Modo Demo` offline determinístico y flujo OAuth 2.1 DCR+PKCE real conectado a `b2b.belo.app` / `bifrost.belo.app`. |
| **Viabilidad de implementación** | 20% | Arquitectura segura lista para producto: cero flotantes, idempotencia, tokens redactados en backend nativo, capacidades *deny-by-default* y backoff automático ante HTTP `429`. |
| **Presentación** | 10% | Historia directa en 2 minutos con identidad visual Belo limpia en modo claro y oscuro. |

---

## 2. Guion Cronometrado (Demo de Punta a Punta — 120 segundos)

### 0:00 – 0:20 · El problema y la tesis
> "En Latinoamérica la gente quiere proteger su plata y moverse entre pesos, dólares y reales, pero abrir muchas apps cripto se siente como entrar en la cabina de un avión. Construimos **belo Copilot**: una capa de banca agéntica con estética Belo que convierte al agente en un copiloto simple para cualquier persona, dejando las opciones técnicas aparte en un **Apartado Pro**."

### 0:20 – 0:50 · Operación completa de punta a punta (Regla + Aprobación + Explicación)
1. Mostrar la bóveda principal con **Patrimonio total disponible** y los saldos cotidianos (`Pesos argentinos`, `Dólares digitales`, `Reales para Pix`, `Alcancías`).
2. Hacer clic en **"Pasar $80.000 pesos a dólares"** y pulsar **Analizar** *(o clic directo)*.
3. Mostrar el recibo propuesto: muestra cuánto sale, cuánto entra, la comisión exacta (`0,35%`) y las **11 verificaciones en Rust**.
4. Pulsar **"Revisar y aprobar en Belo"** → mostrar la cuenta regresiva de 15 minutos, el enlace oficial `https://app.belo.app/approve/...`, ingresar el código `482910` (clic en *Usar código demo*) y confirmar.
5. Señalar cómo el saldo y el libro **Actividad reciente** se actualizan con la explicación en español simple.

### 0:50 – 1:20 · Reglas Claras + Escudo en Acción (Lo que el agente NO puede hacer)
1. Pulsar **"Intentar envío de USD 500"** en la barra de prueba del escudo.
2. Mostrar la tarjeta roja **"Frenada por tus reglas"**: el motor determinístico en Rust detuvo el movimiento antes de cotizarlo porque supera el tope por operación (`USD 150`) y el presupuesto diario (`USD 300`). **`$0` movidos.**
3. Pulsar **"Intentar red cripto"**: el escudo también la frena porque en **Modo Simple** la red on-chain está bloqueada por seguridad.

### 1:20 – 1:45 · Migrar a Belo sin miedo (Ahorro automático proactivo)
1. En la tarjeta **"Migrar a Belo sin miedo"**, pulsar **"Simular cobro de sueldo ($250.000 ARS)"**.
2. Mostrar cómo se acreditan los pesos y el copiloto prepara automáticamente la propuesta de apartar el `20%` (`$50.000 ARS`) en dólares digitales dentro de la alcancía **Fondo de tranquilidad (`4,8% anual`)**, esperando siempre tu confirmación.

### 1:45 – 2:00 · Apartado Pro + Cierre
1. Cambiar al **Apartado Pro** (en Modo Oscuro si se desea lucir el contraste).
2. Mostrar brevemente los rieles granulares (`Red Cripto on-chain` apagada por defecto), el **Inspector JSON-RPC de Belo MCP** (`https://b2b.belo.app/mcp`), y el **Libro de auditoría determinístico** con claves de idempotencia.
> "Belo ya resolvió la ejecución segura; nosotros construimos el copiloto y las reglas para que millones de personas en LatAm puedan usarla sin miedo."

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
> 2. Auditoría de seguridad en Rust (`13/13` tests pasando y `0` warnings en `clippy`): aritmética decimal chequeada contra desbordamientos, secretos redactados en memoria y cliente OAuth 2.1 PKCE listo para `b2b.belo.app/mcp`.
>
> Próximo paso: prueba nativa en Windows y demo de punta a punta.
>
> #BuildInPublic #Rust #Tauri #FintechLatam
