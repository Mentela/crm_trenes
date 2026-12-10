# 0019. Modo degradado del STC: la API arranca y corta solo la operación de la línea afectada

Estado: Aceptada por delegación, revisar al cierre · Fecha: 2026-12-10 · Origen: revisión de la PR #269 (T1-84), hallazgo alto · Decide: la sesión de revisión, por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»; revisable con un ADR nuevo)

## Contexto

T1-84 montó en `apps/api` el control de la configuración del STC (REQ-STC-002; contrato 7.7.2: cada línea opera con el STC de BCyL con licencias vigentes o con un sistema alternativo con las suyas; anexo IV 5.5). Tal como entró en la PR #269 (head `c36d2a1`), corría en producción antes de escuchar y, si una línea tenía el simulador, ningún sistema conectado (`sin-sistema`) o el instrumento fuera de vigencia, **la API no arrancaba**.

La revisión encontró que eso deja a producción sin vía de recuperación:

1. **Primer despliegue.** La base de producción arranca sin sistemas conectados: las tres líneas dan `sin-sistema` y la API no levanta. La única forma de cargar el sistema conectado es `/stc/sistemas-conectados`, que es una ruta de esa misma API.
2. **Licencia vencida al reiniciar.** Si la licencia de una línea vence y la API se reinicia (despliegue, caída), no vuelve a levantar: ni la línea afectada, ni las otras dos, ni los módulos que no tienen nada que ver con el STC (sucesos, bienes, ambiente, peaje, acceso).
3. Las salidas alternativas eran malas: escribir el sistema conectado directo en la base (saltea la auditoría y el outbox de `modulos/stc/src/aplicacion/`) o levantar una API de desarrollo contra la base de producción (credenciales y configuración de desarrollo contra datos reales). Las dos quedan descartadas.

Además, el control no distinguía la etapa de la concesión: antes de la toma de posesión (TdP) es normal que una línea todavía no tenga sistema conectado, porque la decisión del sistema es de la transición (contrato 5.2.1 inc. 7) y rige desde la TdP.

## Opciones consideradas

| Opción | A favor | En contra |
| --- | --- | --- |
| A. Bloquear el arranque (lo de la PR #269) | Imposible operar una línea sin STC habilitado | Sin vía de recuperación (puntos 1 y 2); una línea tumba toda la API |
| B. Comando de despliegue con la credencial del migrador que cargue o renueve el sistema conectado | La API sigue bloqueando | Otra vía de escritura fuera de `aplicacion/` (auditoría y outbox a mano); es un paso de despliegue (archivo de control); la licencia vencida igual tumba todo hasta correrlo |
| C. **Modo degradado por línea**: la API arranca siempre; solo las rutas de operación de STC y tráfico de la línea afectada responden 503 | Recuperación desde la propia API, con auditoría y outbox; las otras líneas y módulos siguen; la línea vuelve sin reiniciar | Hay que decidir qué ruta es «de operación» y cómo se sabe su línea |
| D. Modo degradado global (solo /salud y /stc) | Simple | Corta módulos que no dependen del STC y las líneas que están bien |

## Decisión

**Aceptada: C**, por delegación de Lorenzo, revisar al cierre del proyecto (sesión de revisión del 2026-12-10).

1. **El control del STC no impide arrancar la API.** En producción, con la base al día y antes de escuchar, `apps/api` evalúa la configuración del STC de la empresa concesionaria (`componerEvaluacionDelStc` en `apps/api/src/composicion.ts`, con `evaluarConfiguracionDeArranque` de `@crm/stc/arranque`). Las líneas que no cumplen quedan **degradadas** (`apps/api/src/modoDegradado.ts`):
   - las rutas de operación de STC y tráfico de esas líneas (todo lo que está bajo `/stc` y `/trafico`, salvo la configuración) responden **503** `application/problem+json` con código **`stc-no-habilitado`**, el motivo genérico de cada línea (sin sistema, simulador, instrumento vencido o no vigente, renovación en otra configuración, control no disponible) y la remisión a este ADR. La respuesta nunca lleva la referencia de la licencia o del contrato ni sus fechas, que son datos contractuales del concesionario (contrato 7.2.10.2): el detalle completo va solo al log y a la auditoría;
   - el corte es solo para quien tiene en su alcance la empresa concesionaria y la línea degradada (`dentroDeAlcance` de `@crm/identidad`). A un usuario de otra empresa o fuera de esa línea le responde el handler (lista vacía, 404 o 403), como sin modo degradado;
   - el resto de la API funciona normal: otras líneas, otros módulos, `/salud`;
   - las rutas de **configuración** del sistema conectado (`/stc/sistemas-conectados` y sus renovaciones) quedan siempre disponibles, para cargar o renovar desde la propia API. Escribir ahí sigue siendo solo del concesionario (lo exige `modulos/stc`; un operador o subcontratista recibe 403).
   - Cómo se sabe la línea de un pedido: en una escritura sobre un recurso por id, leyendo antes el recurso por su GET con la misma credencial (no se escribe nada; si no existe o no es del usuario, responde el handler) y mirando su línea y la `linea` del cuerpo; en un alta, por la `linea` del cuerpo; en una lectura, por `linea` en la query (se corta antes del handler) o por la línea de lo que se respondería (el recurso o los ítems). El 503 sale después de la autenticación y el rol: quien no podía entrar recibe 401 o 403, no el 503.
   - **Los listados se piden por línea.** Un listado que acepta `linea` en la query (lo declara su esquema) y no la trae responde 503 mientras haya una línea degradada en el alcance del usuario, aunque la página no tenga ítems de ella, y el detalle pide filtrar con `?linea=`; por línea, las sanas responden normal. Es determinista (no depende de qué ítems caigan en la página) y no esconde ítems ni deja páginas incompletas, que es lo que haría filtrarlos de la respuesta.
   - Al cargar o corregir la configuración del STC (escritura 2xx en `/stc/sistemas-conectados`), la próxima operación de **esa instancia** reevalúa: la línea vuelve sin reiniciar. El estado del modo vive en la memoria de cada proceso, así que además cada instancia reevalúa a más tardar al minuto de la última evaluación y al cambiar el día civil argentino (una licencia vence o llega la TdP con la API en marcha): con varias réplicas, las que no atendieron la carga se ponen al día en hasta un minuto.
   - Si la evaluación misma falla (la base no responde), se degradan las tres líneas con motivo `control-no-disponible` y se reintenta con el mismo plazo de un minuto; la API igual arranca.
2. **Antes de la TdP, `sin-sistema` no degrada; desde la TdP (el día de la TdP inclusive), sí.** La TdP es la de la configuración de la concesión (`CONCESION_TOMA_DE_POSESION`), en fecha civil argentina, no la `tomaDePosesion` que `modulos/trafico` guarda por línea: si las de las líneas difieren de la global, una línea puede degradarse por `sin-sistema` antes de su TdP real o no hacerlo después. Usar la de cada línea pide exponerla en `@crm/trafico/contratos` (otra tarea). El simulador y el instrumento vencido, no vigente o cargado en otra configuración degradan siempre.
3. **Al arrancar se audita y se loguea** qué líneas quedan degradadas y por qué: un registro de auditoría (`actor` `sistema:api.modo-degradado`, `accion` `evaluar`, `recurso` `stc.modo-degradado`, `despues` con `momento: "arranque"` y `lineasDegradadas` con línea, motivo y detalle), también cuando no queda ninguna; y un `warn` en el log con las líneas y el ADR (o un `info` si están todas habilitadas). Cada cambio posterior del conjunto se audita igual con `momento: "cambio"`. Si la auditoría del arranque falla, la API no arranca (como cualquier escritura sin su auditoría); es un problema de la base, no de la configuración del STC.
4. En desarrollo no se evalúa (como antes): `pnpm dev` arranca con el simulador.

## Consecuencias

- `apps/api`: `modoDegradado.ts` (regla de la TdP, 503, estado y hooks), `componerEvaluacionDelStc` en `composicion.ts`, opción `evaluacionDelStc` de `iniciarApi` (reemplaza a `controlDeProduccion`) y `modoDegradado` de `crearApp`. Desaparece `ConfiguracionDelStcNoPermiteArrancar`. No cambia `modulos/stc` ni `modulos/trafico`: se usa lo que ya exponen (`@crm/stc/arranque`, `@crm/stc/contratos`, las rutas HTTP).
- El criterio de aceptación de REQ-STC-002 en `plan/requisitos/STC.md` dice «el arranque en producción falla si una línea tiene el simulador o una licencia vencida»: hay que reescribirlo como «las rutas de operación de STC y tráfico de esa línea responden 503 `stc-no-habilitado`» (tarea de plan; T1-85 lo cierra).
- El primer despliegue ya no necesita la configuración del STC cargada antes: se carga por `/stc/sistemas-conectados` con un usuario concesionario. Antes de la TdP no hay degradación por `sin-sistema`; desde la TdP, la línea sin sistema no opera hasta cargarlo.
- Las rutas de operación que sumen `modulos/stc` y `modulos/trafico` en la etapa 2 quedan cubiertas solas si traen `linea` en el cuerpo, la query, el recurso o los ítems del listado. Una ruta de operación que no exponga la línea por ninguna de esas vías no se corta: al sumarla, hay que revisar este ADR.
- Cuándo revisar: si la CNRT o el asesor dicen que una línea sin STC habilitado no puede ni consultar sus datos de tráfico (hoy también se cortan las lecturas), o si aparece una ruta de configuración de tráfico que tenga que seguir disponible en modo degradado.
- A confirmar por Lorenzo al revisar este ADR: (a) con el simulador configurado antes de la TdP (lo normal para construir, probar y capacitar, contrato 7.7.2) la línea queda degradada, y eso corta `/trafico/decisiones-de-sistema`, que registra la decisión de la transición y su comunicación a la AC antes de la TdP (contrato 5.2.2 inc. 2); (b) con una línea degradada, los listados de operación se piden por línea.
- La lectura interna previa a una escritura por id repite el pipeline de identidad (vuelve a verificar el JWT). Hoy no deja rastro en la auditoría porque las rutas de `/trafico` no son reservadas y la CNRT no escribe; si se suman rutas reservadas ahí, esa lectura se tiene que distinguir en la auditoría para no registrar una consulta que el usuario no hizo.
