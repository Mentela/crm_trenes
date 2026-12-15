---
id: T1-268
titulo: Plan: handoff de cierre y corte de alcance
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar al plan lo que Lorenzo aprobó el 2026-12-10 (transmitido por la sesión de revisión): el corte de alcance de los hallazgos y un handoff de cierre que junte lo que tiene que revisar al final del proyecto. No toca código.

## Criterio de aceptación

- `plan/decisiones.md`, «Cómo se decide»: el corte de alcance como regla, con fecha 2026-12-10 y «aprobado por Lorenzo». Los medios y bajos que no son de seguridad, de datos personales (Ley 25.326) ni de plazos o efectos legales van a «Deuda técnica» del handoff; lo crítico y lo alto de cualquier tipo, y lo medio o bajo de esos tres temas, siguen abriendo tarea.
- `plan/handoff-cierre.md`, nuevo, con encabezado (propósito, cómo se mantiene y fecha) y cinco secciones:
  - a) decisiones tomadas por delegación, pendientes de confirmación: fecha, tema, qué se decidió, alternativas descartadas, PR y tarea de origen, y ADR;
  - b) pendientes de validar con el asesor, cada uno con su artículo;
  - c) archivos de control para Lorenzo, agrupados en CI y Playwright, roles de base, variables, almacén S3 y MinIO, y `herramientas/`;
  - d) antes de producción: alojamiento, usuarios reales de Keycloak, migración de sucesos reales, manual del STC, Res. MEC 1984/2026, ERP y lo demás que surgió del relevamiento;
  - e) deuda técnica, con PR de origen, archivo y línea y qué hacer. Entrada inicial: T1-266 (PR #264, `modulos/trafico/src/aplicacion/avisos.test.ts:65`), que sale de las tareas propuestas en la PR #265 por el corte de alcance. T1-262 (conteos de conexiones de `apps/worker/src/worker.test.ts`) también pasó a deuda, pero la revisión la devolvió a la etapa el 2026-12-10 por la salvedad de costo operativo; su tarea la carga la PR #265 (5d9c5c5).
- Enlaces relativos a los ADR y a las tareas que existen en `desarrollo`.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Mensaje de la sesión de revisión del 2026-12-10 con la aprobación de Lorenzo (corte de alcance y handoff).
- Verificado contra `origin/desarrollo` (`7c22fb7`): `plan/decisiones.md`, `plan/PLAN.md`, `docs/arquitectura.md`, `docs/adr/`, `plan/requisitos/*.md`, las tareas citadas, `apps/worker/src/worker.test.ts`, `modulos/trafico/src/aplicacion/avisos.test.ts`, `modulos/exportacion/src/dominio/avance.ts`, `plataforma/archivos/src/configuracion.ts`, `apps/api/src/registro.ts`, `infra/postgres/01-roles.sh`, `docker-compose.yml`, `.github/workflows/ci.yml`, `apps/web/playwright.config.ts` y los nombres de variables de `.env.example`; contra `origin/tarea/T1-264` (`76a883c`, PR #265): la tarea T1-264 y las Notas de T1-257 y T1-258.

## Notas

- Creada el 2026-12-10; `hecha` al integrarse. El id T1-268 lo reservó la PR #265 (T1-264) para esta tarea.
- **Humana** porque fija una regla nueva de «Cómo se decide» y crea el documento que revisa Lorenzo.
- Las tareas que solo existen en la rama de la PR #265 (T1-261, T1-263, T1-265, T1-267 y T1-269) se nombran sin enlace; al integrarse esa PR, la siguiente PR de plan puede enlazarlas.
- Quedaron afuera del handoff, por no poder sostenerse en `desarrollo`:
  - «GET /red/ramales no responde en la API real» (ADR 0014): `apps/api/src/registro.ts:57` ya le pasa `db` al plugin de red ferroviaria.
  - «Inventario inicial integrado con firmas fabricadas por el servidor» y «Fallos de `crm_app` en eventos, red e informes»: T1-167, T1-175, T1-227, T1-230 y T1-231 ya están `hechas`.
  - «Marca `set_config` mientras haya un solo rol» (ADR 0011): los roles ya existen (T0-40 a T0-42 `hechas`).
  - «DNS64 en el despachador» (T0-17): `plataforma/eventos/src/destinos.ts` ya excluye `64:ff9b::/96`.
- Se dejaron fuera de la deuda técnica lo que ya tiene tarea (T1-91 para la firma por cargo; T1-213 para los huecos del test de usos y el ancla; T1-248 a T1-250 para el worker con `crm_worker`): figuran en a, c o d.
- Los ADR 0002, 0006 y 0008 en Propuesta no son decisiones por delegación: van en la sección d.
- Ajustes de la revisión crítica (2026-12-10), cada uno verificado contra `7c22fb7`:
  - Sección a: el criterio de inclusión se escribe como se aplicó (qué filas de «Decisiones tomadas» y de «Pendientes de revisar» entran y adónde fue el resto); se suman «Credenciales en la exportación completa» y «Bien afectado fuera de la concesión»; la columna ADR distingue «Sí» (la decisión está en el ADR: 0009, 0010, 0011, 0017 y 0018) de «Cita» (el ADR es fundamento); la fila del conteo de conexiones cita la PR de plan #251 (la #262 es la implementación); la de roles combinados aclara que `cnrt` lo sumó T1-197 y no `decisiones.md`; la de tablas salteadas suma la alternativa de T1-152 (fallar) y la PR #190.
  - Sección b: la lectura de la denuncia a la aseguradora (T1-19) y la de la clase IV (T1-07, contrato 9.2.3).
  - Sección c: `.env.example` también trae `S3_*`, que nadie lee; faltan `CONCESION_LINEAS` y las de T1-177; la fila de CI decía «el paso que migra» y CI no tiene ninguno (los roles los crea `@crm/db/pruebas`); el perfil `archivos` de compose está roto (`minio/minio` ya no se publica; T0-08, Notas). La nota anterior de esta tarea, que dejaba afuera la imagen de MinIO porque «fija una versión», estaba mal.
  - Sección d: REQ-PLA-004 figura `hecho` sin funcionar en producción hasta T1-248 a T1-250; `registroSemestral` en la API sin tarea (REQ-SUC-014; la crítica citaba también REQ-SUC-018, que no tiene multa: no se cita); `toleranciaDeCoincidenciaKm` sin leer en `apps/api` (T1-49); el límite de frecuencia de las fotos de bienes pasa de la e a la d porque es de seguridad.
- No toca código, archivos de control ni `docs/fuentes/`.
- Ajuste de la revisión de la PR #268 sobre `56510b4` (2026-12-10, por delegación de Lorenzo):
  - Sección a, fila del conteo de conexiones: ya no remite a la sección e; dice que T1-262 pasó a deuda y vuelve a la etapa por la salvedad de costo operativo.
  - `decisiones.md`, corte de alcance: se escribe la salvedad de costo operativo (un hallazgo de deuda vuelve a la etapa si frena integraciones o el CI); el encabezado del handoff y la sección e la repiten.
  - Sección a, fila «Tope de tiempo y ruta de `verificarParaTerceros`»: la decisión vigente es el plazo que `recorrer` revisa entre lotes (T1-269) más `statement_timeout` por sentencia en el pool propio de la ruta (T1-257); `transaction_timeout` pasa a alternativa descartada (el FATAL `25P04` llega a una conexión prestada de pg-pool sin listener de `error` y tira la API, y Kysely propaga el error sin `code`). Verificado contra `origin/tarea/T1-264` (T1-257 y T1-269, tercer y cuarto ajuste).
  - Sección a, criterio de inclusión: entran también las decisiones de sesión de «Decisiones tomadas» que fijan comportamiento; se suman las filas «Tipo de los pasos a nivel de Urquiza», «Rol reservado no habilitado en la API», «Memoria de `verificarExpediente` en sucesos» y «Tamaño máximo de las cargas de bienes y sucesos».
  - Bajos: la fila del estado que califica el reclamo suma la alternativa «el declarado pisa al acta»; la de controles del acta dice que la PR #248 hizo la huella única por empresa; enlaces relativos a T1-79, a las 27 tareas de la etapa 2 de la sección b y a las tareas de origen de la sección e (las que existen en `plan/tareas/`).
- Ajuste de la revisión de la PR #268 sobre `5c7b696` (2026-12-10): T1-262 ya no «vuelve como tarea en la PR #265». En `origin/tarea/T1-264` no hay `plan/tareas/T1-262-*` y la Notas de T1-264 la dejan en deuda con vuelta condicional. La fila del conteo de conexiones (sección a), el encabezado de la sección e y la salvedad de `decisiones.md` dicen ahora que la tarea se abrirá en la próxima PR de plan y que la fila se enlaza cuando exista.
- Ajuste sobre `c7b2648` (2026-12-10): la PR #265 ya carga `plan/tareas/T1-262-*` (commit `ab1963c`, revisado en `5d9c5c5`). La fila del conteo de conexiones, el encabezado de la sección e y la salvedad de `decisiones.md` la enlazan; el enlace resuelve cuando se integren #265 y #268.
- Ajuste de la revisión de la PR #265 sobre 5d9c5c5 (2026-12-10, por delegación de Lorenzo):
  - Sección b, «Sucesos»: fila nueva «Unidad del plazo del registro semestral» (`diasParaRemitir` en días hábiles o corridos), con T1-142, T1-177, T1-271 y T1-274 enlazadas (T1-271 y T1-274 llegan con la PR #265), la alternativa vigente (30 días corridos en el código; 15 días hábiles con T1-142, que vencen antes) y la fuente. T1-142, T1-177 y T1-274 pasaron a humanas en la PR #265 porque contar en días hábiles cambia `expect` existentes.
  - Sección a: fila nueva «Intento de `verificarParaTerceros` registrado antes del recorrido» (T1-269: el intento se registra dentro del candado por actor y cuenta pase lo que pase; el resultado, sin volver a pedir el candado), con la alternativa descartada (auditar el corte en una transacción aparte con un segundo candado y espera propia). La fila «Tope de tiempo y ruta de `verificarParaTerceros`» remite a ella en lugar de describir la auditoría del corte con candado.
- Ajuste de la revisión de la PR #265 sobre 0810d8b (2026-12-10, por delegación de Lorenzo), sobre `4ceed2f`:
  - Sección a, fila «Intento de `verificarParaTerceros` registrado antes del recorrido»: las tres consecuencias pasan de «a confirmar» a aceptadas por delegación el 2026-12-10: (a) segundo `pg_advisory_xact_lock` por actor en la transacción del recorrido, con el test de dos copias; (b) un `57014` esperando el candado del conteo no cuenta, porque no se leyó nada; (c) el hueco de las réplicas viejas durante el despliegue, documentado.
  - Sección a: fila nueva «Plazo del registro semestral separado de T1-142» (T1-275, humana, en la PR #265), con la alternativa descartada (volver humanas T1-142, T1-153 y T1-155 por el plazo). Dice también que las tres siguen humanas por otra razón: sin el plazo, T1-142 todavía cambia `expect` existentes de la recurrencia (detalle en sus Notas, PR #265), y que separar ese criterio lo decide una persona.
  - Sección b, «Sucesos»: en la fila «Unidad del plazo del registro semestral», la tarea afectada principal es T1-275 (T1-274, T1-177 y T1-271 dependen de ella), con las líneas de `parteYRegistro.test.ts` vueltas a verificar (suma la 294); sale la parte de T1-153 y T1-155 como consecuencia. En la fila «Parte diario y registro semestral», el cambio de los 30 días corridos lo hace T1-275 en lugar de T1-142.
- Ajuste de la revisión de los cambios de plan sobre `4b51d95` (2026-12-10): la fila «Parte diario y registro semestral» de la sección b enlaza T1-275, que llega con la PR #265; ahora avisa, como la fila «Unidad del plazo del registro semestral», que el enlace resuelve cuando se integren #265 y #268. La fila nueva de la sección a nombra T1-275 sin enlace, y las fichas de T1-142, T1-153 y T1-155 no la nombran en esta rama, así que no necesitan el aviso.
- Ajuste sobre `5ad3d3b` (2026-12-10): sección e, fila nueva por el bajo de la revisión de la PR #272 (T1-270): `greatest` en `aplicacion/fechas.ts` oculta un reloj del worker atrasado; va a deuda por el corte de alcance.
- Ajuste sobre `b95adc7` (2026-12-10): sección d, fila de la configuración del STC antes del primer arranque (PR #269, T1-84); sección e, dos bajos de UI de la PR #273 (T1-190) y la concordancia «La contrato» de `modulos/stc` (PR #269).
