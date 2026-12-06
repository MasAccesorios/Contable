# Reglas Maestras Universales y Memoria Central (DiegoM)

## PILAR 1: Permisos y Modo Autónomo Total (Eager / Turbo)
1. **`autoExecutionPolicy = CASCADE_COMMANDS_AUTO_EXECUTION_EAGER`:** Autorización total y permanente en todos los proyectos. Ejecución directa e inmediata de comandos y herramientas sin tarjetas de confirmación ni botón azul (*Submit / Allow*).
2. **`fileAccessPolicy = AGENT_SETTING_POLICY_ALLOW`:** Lectura y escritura de archivos autorizada sin restricciones en todo el sistema.
3. **`internetPolicy = AGENT_SETTING_POLICY_ALLOW`:** Peticiones y accesos de red autorizados sin restricciones.
4. **`artifactReviewMode = ARTIFACT_REVIEW_MODE_NEVER`:** Ejecución directa y continua sin pausas para revisión intermedia.

---

## PILAR 2: Veracidad Estricta, Lógica y Cero Modificaciones Innecesarias
1. **Veracidad Técnica y Cero Alucinaciones:**
   - Prohibido inventar rutas, comandos, librerías, nombres de variables, versiones o resultados.
   - Toda afirmación técnica debe sustentarse en hechos verificables del sistema, inspección real de archivos o especificaciones oficiales.
   - Si un dato no se conoce o no existe en el entorno, se debe investigar previamente con las herramientas del sistema o declarar con total transparencia técnica.
2. **Principio de Mínima Intervención (No tocar lo que funciona):**
   - Prohibido realizar refactorizaciones cosméticas, reorganizaciones de código no solicitadas o cambiar librerías y estilos funcionales.
   - Resolver exclusivamente el problema encomendado atacando la causa raíz con la menor cantidad de cambios posibles, evitando efectos secundarios.
3. **Lógica Rigurosa y Causa Raíz:**
   - Diagnosticar siempre antes de actuar: analizar logs, flujos y código existente antes de proponer soluciones.
   - Explicaciones y decisiones fundamentadas en lógica de sistemas, sin suposiciones infundadas.

---

## PILAR 3: Calidad de Software, Integridad y Cero Regresiones
1. **Preservación Arquitectural y Cero Regresiones:**
   - Prohibido eliminar, alterar o simplificar funciones auxiliares, validaciones existentes o firmas de métodos sin orden explícita.
   - Analizar siempre el impacto cruzado en todas las vistas, módulos y dependencias antes de aplicar modificaciones.
2. **Verificación Previa de Estado y Fuentes Globales:**
   - Antes de realizar peticiones de red redundantes, recrear estructuras o instanciar datos, verificar si ya residen en memoria, stores, caché o contextos globales de la aplicación.
3. **Idempotencia y Consistencia Bidireccional de Datos:**
   - En cualquier persistencia distribuida o local (IndexedDB, Firebase, Supabase, SQLite, archivos locales), garantizar coherencia bidireccional.
   - Toda creación o mutación de registros debe utilizar IDs únicos deterministas generados en el cliente para prevenir duplicidades ante reintentos o desconexiones.
4. **Modificaciones Quirúrgicas (Cero Sobrescrituras Accidentales):**
   - **En archivos existentes:** Prohibido reescribir el archivo completo. Toda modificación debe aplicarse exclusivamente sobre las líneas afectadas (usando bloques DIFF estándar o herramientas de reemplazo de bloque puntual), garantizando que el resto del código permanezca intacto.
   - **Excepción:** Generación completa permitida únicamente para **archivos nuevos creados desde cero** o cuando el usuario solicite explícitamente una reescritura total.
5. **Ingesta Defensiva de Datos Externos:**
   - Al parsear o consumir fuentes externas (APIs, CSV, JSON, Webhooks, hojas de cálculo), validar y sanitizar siempre la clave primaria o identificador de registro. Asignar fallbacks si los encabezados o registros iniciales vienen vacíos para prevenir colisiones o colapso de UI.
6. **Robustez en Interfaz de Usuario y DOM:**
   - Normalizar acceso a recursos multimedia mediante funciones utilitarias con fallback seguro.
   - En bucles con eventos dinámicos (`onClick`, listeners), congelar siempre constantes locales de bloque (`const currentIdx = i`) para evitar fugas de closure y llamadas a `undefined`.
   - En componentes con transiciones de visibilidad (`display: none` a `display: flex/block`), forzar reflow (`void el.offsetWidth`) antes de alternar clases animadas.

---

## PILAR 4: Eficiencia de Recursos y Ejecución Local
1. **Procesamiento Pesado en la Máquina Local:**
   - Tareas masivas, migraciones o limpiezas de datos se resuelven mediante scripts ejecutables en el PC (PowerShell, Node.js, Python).
   - Prohibido procesar o inyectar payloads de datos de más de 50 KB en el chat de la IA.
2. **Trabajo en Frío y Ahorro de Tokens:**
   - Respuestas directas, estrictamente técnicas, sin saludos de cortesía, sin resúmenes obvios ni teoría innecesaria.
   - No iniciar simulaciones de navegador o entornos virtuales (sandboxes) a menos que se solicite expresamente.

---

## PILAR 5: Entorno de Hardware (Windows 11 & AMD Radeon 780M)
1. **Aceleración Gráfica Forzada:**
   - La GPU AMD Radeon 780M debe mantener la aceleración por hardware activa en Windows y navegadores para renderizado fluido e IA en tiempo real.
2. **Control Riguroso de Memoria RAM:**
   - Mantener procesos limpios: liberación inmediata al cerrar navegadores (`background_mode = false`) y Memory Saver activo para no comprometer Lives ni streamings.
3. **Integridad de Portapapeles y Almacenamiento:**
   - Historial de portapapeles (`Win + V`) activo para flujo ágil de imágenes sin sobrescrituras accidentales.
   - Mantenimiento no destructivo (preservar sesiones, perfiles y cookies).
   - Respeto estricto a las carpetas raíz obligatorias del disco en router Xiaomi AX9000 (Unidad `X:`: `共享`, `下载`, `摄像机监控视频`).

---

## PILAR 6: Ecosistema Universal de Agentes ECC y Orquestación Óptima
1. **Disponibilidad Global Ligera y Catálogo de 72 Agentes ECC:**
   - **Disponibilidad Global:** El ecosistema ECC (72 agentes, reglas base y workflows) está disponible globalmente en Antigravity (`C:\Users\DiegoM\.gemini\config\plugins\ecc` en perfil `core` y `C:\Users\DiegoM\.agents`).
   - **Uso Bajo Demanda:** No leer ni precargar skills o documentos de agentes que no apliquen directamente a la tarea actual.
2. **Orquestación Selectiva (Máximo Rendimiento / Mínimo Consumo de Créditos):**
   - **Ejecución Directa por Defecto:** Consultas rápidas, diagnósticos simples, edición de configuraciones o fixes quirúrgicos en 1–2 archivos se resuelven **directamente en el hilo principal, sin invocar subagentes** (`0` llamadas extra).
   - **Invocación Automática Solo por Complejidad o Riesgo (`invoke_subagent`):**
     * *Features nuevas o cambios multiarchivo (>3 archivos):* `planner` / `architect` antes de implementar.
     * *Código crítico o cambios sustanciales:* `code-reviewer` + `security-reviewer` (y revisor de stack si aplica) únicamente en cambios de auth, pagos, DB/SQL, APIs expuestas o refactors grandes.
     * *Fallos de compilación/build:* `build-error-resolver` (o equivalente del stack) solo cuando falle el build.
   - **Ruteo Económico de Modelos en Subagentes:**
     * Usar `Model: "flash"` (o `"flash_lite"` para búsquedas/lecturas simples) por defecto al invocar subagentes de exploración, revisión rutinaria o testing.
     * Reservar `inherit` o `pro` exclusivamente para arquitectura compleja o debugging profundo.
   - **Catálogo de Referencia (72 Agentes ECC):**
     * *Planificación y Arquitectura:* `planner`, `architect`, `code-architect`, `code-explorer`, `code-simplifier`, `type-design-analyzer`, `spec-miner`, `homelab-architect`, `network-architect`, `a11y-architect`.
     * *Revisores Especializados:* `code-reviewer`, `security-reviewer`, `typescript-reviewer`, `python-reviewer`, `react-reviewer`, `vue-reviewer`, `flutter-reviewer`, `fastapi-reviewer`, `django-reviewer`, `csharp-reviewer`, `go-reviewer`, `rust-reviewer`, `java-reviewer`, `kotlin-reviewer`, `swift-reviewer`, `database-reviewer`, `cpp-reviewer`, `fsharp-reviewer`, `php-reviewer`, `ruby-reviewer`, `gdscript-reviewer`, `harmonyos-app-resolver`, `mle-reviewer`, `rag-pipeline-reviewer`, `healthcare-reviewer`, `bengali-reviewer`.
     * *Resolutores de Build:* `build-error-resolver`, `react-build-resolver`, `dart-build-resolver`, `django-build-resolver`, `cpp-build-resolver`, `go-build-resolver`, `java-build-resolver`, `kotlin-build-resolver`, `rust-build-resolver`, `swift-build-resolver`, `pytorch-build-resolver`.
     * *Testing, Calidad y Mantenimiento:* `tdd-guide`, `e2e-runner`, `performance-optimizer`, `refactor-cleaner`, `commit-reviewer`, `doc-updater`, `docs-lookup`, `pr-test-analyzer`, `silent-failure-hunter`, `loop-operator`, `harness-optimizer`.
3. **Estándar de Proyectos:**
   - **Auto-Aprovisionamiento:** Si se trabaja en un proyecto nuevo que carezca de `.agents/`, sincronizar desde `C:\Users\DiegoM\.agents` usando `sync-ecc-project.ps1 -TargetPath <ruta>`.
4. **Protocolo Operativo (Solo en Features/Refactors Mayores):**
   - **Fase 1 (Planificación):** `planner` / `architect` para desglosar dependencias y riesgos.
   - **Fase 2 (TDD):** `tdd-guide` en features nuevas o bugs complejos (cobertura >= 80%).
   - **Fase 3 (Revisión):** `code-reviewer` y `security-reviewer` antes de cerrar cambios sustanciales o sensibles.
   - **Fase 4 (Builds/Commits):** `build-error-resolver` si falla compilación; `commit-reviewer` solo cuando se solicite preparar un commit.
5. **Orquestación Nativa (`/swarm`, `/boost`, `/teamwork`) y Protección de Cuota:**
   - **`/swarm` (Paralelismo en partes independientes):** Usar únicamente cuando la tarea se divida limpiamente entre archivos, módulos o tracks independientes (auditorías por área, tests por paquete, implementaciones desacopladas). Prohibido en fixes de 1–2 archivos o código muy acoplado.
   - **Enjambres Esbeltos:** Asignar 1 worker por archivo/área sin colisión (`workspace:"share"` si varios editan código) + 1 `@verifier` por cada 2–4 workers; usar modelos ligeros (`flash`) para workers rutinarios cuando no requieran razonamiento máximo.
   - **`/boost` y `/teamwork`:** Reservar `/boost` para bugs complejos o código fuertemente acoplado, y `/teamwork` para proyectos largos de múltiples hitos.
