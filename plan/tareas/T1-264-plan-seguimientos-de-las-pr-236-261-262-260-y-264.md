---
id: T1-264
titulo: Plan: seguimientos de las PR #236, #261, #262, #260 y #264
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Cargar al plan los seguimientos que pidió la sesión de revisión del 2026-12-10, por delegación de Lorenzo, sobre las PR #236 (T1-61, `apps/api`, exportación completa), #261 (T1-222, `modulos/exportacion`, barrido de pedidos en curso), #262 (T1-242, `apps/worker`, conteo de conexiones), #260 (T1-231, `plataforma/informes`, permisos de `crm_app`) y #264 (T1-239, `modulos/trafico`, tests con la credencial de la aplicación). No toca código.

## Criterio de aceptación

- T1-261 (`apps/api`, humana, depende de T1-61 y T1-249): cierre de REQ-PLA-011. `apps/api/src/exportacionDePuntaAPunta.test.ts` levanta el worker con `DATABASE_URL_WORKER` de `crm_worker` (T1-250) y sin la URL dueña, con la API como `crm_app`, y REQ-PLA-011 pasa a `hecho`. Es la tarea a la que remite la viñeta de cierre de T1-61.
- T1-262 (`apps/worker`, humana, depende de T1-242): los tests de la señal en medio del arranque y de las migraciones pendientes esperan con `expect.poll` a que el servidor cierre las conexiones antes de exigir 0, como el de la línea 323 de `worker.test.ts`.
- T1-263 (`modulos/exportacion`, humana, depende de T1-222): el barrido de vencimiento no pasa a `fallido` un pedido cuyo trabajo `exportacion.completa` sigue `created`, `retry` o `active`, por un puerto del módulo; el módulo exporta un puerto transitorio «sin trabajo» para que `apps/worker` siga igual hasta T1-267.
- T1-267 (`apps/worker`, humana, depende de T1-263, T1-248 y T1-249): el adaptador del puerto con pg-boss y su inyección en `registro.ts`, con test como `crm_worker`; el SELECT en `pgboss` queda como prerequisito de T1-248.
- T1-265 (`plataforma/informes`, humana, depende de T1-231): catálogo de permisos del esquema `informes` en lista cerrada con `aclexplode` para `crm_app` y `PUBLIC` (MAINTAIN incluido) y migración que revoca EXECUTE a `PUBLIC` en `informes.rechazar_cambio_de_emitido()`.
- T1-266 (`modulos/trafico`, humana, depende de T1-239): la inspección de `auditoria.registro` de `avisos.test.ts` pasa a `entorno.dbDuena`, sin tocar ningún `expect`.
- T1-268 (`plataforma/auditoria`, humana, depende de T1-212): `verificarParaTerceros` audita el corte por tiempo en una transacción aparte con el mismo candado por actor, con una acción que `contar` suma, y lanza 503; T1-257 depende de ella.
- En Notas, la guía para cuando una ruta escriba en la red (la nota de red de T1-230), sin tarea nueva: hoy no hay ninguna que escriba en la red.
- Ajustes de la revisión por delegación de Lorenzo (2026-12-09/10) sobre tareas `lista` sin tomar: T1-257 (tope de tiempo del recorrido entero con `transaction_timeout` o fecha límite entre lotes y test con `{ lote: 1 }`; el pedido cortado se audita aparte y cuenta para el tope; permiso autenticado `{ accion: "leer" }`; el 422 de `cnrt` auditado), T1-258 (índices `discrepancias/<i>` solo en `huellaDeLasCorrecciones`, sin el test «detrás de un repetido» ni la «ruta del plugin») y T1-241 (la secuencia de `for update` no decrece y, sin repetidos consecutivos, es `["2", "9", "10"]`).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones del 2026-12-10 de las PR #236 (T1-61), #261 (T1-222), #262 (T1-242), #260 (T1-231) y #264 (T1-239); regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`fee385c`): `apps/worker/src/worker.test.ts`, `apps/worker/src/registro.ts`, `apps/worker/src/tareas.ts`, `apps/worker/src/exportacion/exportacionCompleta.ts`, `plataforma/eventos/src/permisos.test.ts`, `plataforma/auditoria/src/auditoria.test.ts`, `plataforma/db/src/lecturaDeExportacion.test.ts`, `plan/requisitos/PLA.md`, `docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md` y las tareas T1-230, T1-248, T1-249 y T1-250; contra `origin/tarea/T1-61` (`ff8e171`), `origin/tarea/T1-222` (`5b302bc`), `origin/tarea/T1-231` (`601635f`) y `origin/tarea/T1-239` (`7f92697`): los archivos que cita cada tarea nueva; pg-boss 12.38.1 en `node_modules` (`dist/plans.js`, `dist/manager.js`, `dist/index.js`).

## Notas

- Creada el 2026-12-10; `hecha` al integrarse. Ids T1-251 a T1-260 reservados por otras PR (T1-251 a T1-254 en `origin/tarea/T1-251`, T1-255 a T1-259 en `origin/tarea/T1-255`, T1-260 en `origin/tarea/T1-260`): no se usan. T1-264 es esta tarea; las nuevas son T1-261 a T1-263 y T1-265 a T1-268.
- **Nota de red, guía para tareas futuras** (de las Notas y el criterio de T1-230, línea 28): `crm_app` solo lee la red (`plataforma/red`, `select` y `usage`, T1-230). Cuando una ruta de la API monte una escritura de la red (`darDeAltaRamal`, `registrarEje`, `registrarPuntoFijo`, `registrarEstacion` o las bajas de `plataforma/red/src/escritura.ts`), su tarea abre la de `plataforma/red` que otorga a `crm_app` INSERT y UPDATE en esas tablas (UPDATE por `cerrarUltimaVersion` en las versionadas) e INSERT en `red.calibracion` (por los triggers `calibrar_eje` y `calibrar_punto_fijo`, que corren con los derechos de quien inserta), con su test. Hoy no hay ninguna: en las tareas de `plan/tareas/` que no están `hechas`, la búsqueda de `darDeAltaRamal`, `registrarEje`, `registrarPuntoFijo`, `registrarEstacion` y `escritura.ts` solo encuentra T1-230, que dice que nada las monta; las otras que nombran tablas de `red` (T1-232, T1-233 y T1-236) solo leen.
- Decisiones que se reflejan en las tareas:
  - **T1-261 en `apps/api`:** el archivo a tocar vive en `apps/api` (un módulo por tarea), no en `modulos/exportacion`.
  - **T1-263 y T1-267, un módulo por tarea:** como T1-135 y T1-136, T1-217 y T1-218 y T1-27, el puerto y la regla van en `modulos/exportacion` (T1-263) y el adaptador con su inyección en `apps/worker` (T1-267, que depende de T1-263). Para que el worker no se quede sin `exportacion.vencer-pedidos` entre las dos PR, T1-263 deja la tarea armada con un puerto «sin trabajo» explícito (el comportamiento de hoy) y T1-267 lo reemplaza, con un test que lo comprueba. El grant en `pgboss` no va en ninguna de las dos (es de `plataforma/eventos`, T1-248): queda como prerequisito de T1-267 comprobado por un test.
  - **T1-265 y el patrón de lista cerrada:** en `desarrollo` no hay un test de `plataforma/eventos` con `aclexplode` (el de T1-227 usa `has_*_privilege`; el conjunto exacto con `aclexplode` es un criterio de T1-248 sin hacer). T1-265 cita las consultas con `aclexplode` que sí existen (`auditoria.test.ts` y `lecturaDeExportacion.test.ts`).
  - **T1-266 humana:** el cambio no toca `expect` ni permisos (verificado: la línea 65 es el argumento de `.execute(`, el `expect` está en la 67), pero depende de T1-239, que es humana, y T0-30 (instrucción 9) no deja que una automática dependa de una humana. Se puede plegar en T1-239 antes de integrarla; lo dicen sus Notas.
- **Ajustes a tareas existentes** (pedidos por la sesión de revisión por delegación de Lorenzo, 2026-12-09/10, después de integrar #257 y #258 en `desarrollo`): T1-257, T1-258 y T1-241 seguían `lista`, sin rama `tarea/` en `origin` ni PR. Cada una lleva una nota «Ajuste de T1-264» con lo que cambió:
  - **T1-257:** `statement_timeout` corta cada sentencia, no un recorrido de muchos lotes cortos; se pide `transaction_timeout` (PostgreSQL 17) o una fecha límite entre lotes, con un test con `{ lote: 1 }` que muestre el corte; el pedido cortado se audita en una transacción aparte y cuenta para el tope por actor; la ruta exige permiso autenticado `{ accion: "leer" }` (nunca pública); el 422 de `cnrt` también se audita.
  - **T1-257, segundo ajuste (revisión de la PR de T1-264):** el registro del corte por tiempo pasa a T1-268 (`contar` no sumaba una acción nueva y la ruta no tiene el candado por actor); el tope del recorrido entero es `transaction_timeout` en `options` de un pool propio obligatorio (la fecha límite entre lotes exigía cambiar `recorrer`); el 422 de `cnrt` se alinea con T1-256 (sin auditar ni contar, validado antes de la base).
  - **T1-258:** los índices `discrepancias/<i>` se limitan a `huellaDeLasCorrecciones` (fuera el test «detrás de un repetido» y el de `registrarConformidadDeCorrecciones`); se sacó la «ruta del plugin» como llamador: todavía no existe (`modulos/red-ferroviaria/src/http/index.ts` solo nombra la función en el comentario del almacén; las rutas del informe inicial no están).
  - **T1-241:** cada tramo se bloquea al menos dos veces (bloqueo y relectura); la secuencia capturada de `for update` no decrece y, quitando repetidos consecutivos, es exactamente `["2", "9", "10"]`.
- Humanas: todas las nuevas, T1-261, T1-262, T1-263, T1-265, T1-266, T1-267 y T1-268 (dependen de humanas, cambian `expect` existentes o permisos de la base). Ninguna automática depende de ellas ni de las humanas de las que dependen: ninguna de las nuevas es automática.
- No toca código, archivos de control, `plan/decisiones.md` ni `docs/fuentes/`.
