---
id: T1-84
titulo: API: inyectar AsignacionesDeRed en identidad y montar STC y tráfico con el control de arranque
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-06, T1-61, T1-81, T1-82, T1-83, T1-92, T1-93, T1-121]
requisitos: [REQ-RED-006, REQ-STC-002]
requiere_humano: true
---

## Objetivo

Completar la composición de `apps/api` con lo que requiere a una persona: inyectar la implementación de red ferroviaria (T1-06) en el plugin de identidad (T1-83) y montar STC y tráfico, con el arranque que falla si la configuración del STC no sirve para producción.

## Criterio de aceptación

- Un subcontratista de ramal ve solo sus ramales en los listados (test de integración con un responsable registrado en red ferroviaria); si la consulta falla, no ve nada.
- En producción, la API no arranca si una línea tiene el simulador o una licencia vencida, con un mensaje que dice cuál. **Reemplazado por el ADR 0019** (ver Notas): la API arranca y las rutas de operación de STC y tráfico de esa línea responden 503 `stc-no-habilitado` con el motivo.
- Los plugins de STC y tráfico quedan montados con `config.permiso` en cada ruta.
- Pasa REQ-RED-006 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-06, T1-83), con al menos un test que lo nombra en el título.
- Deja REQ-STC-002 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-85.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2 y §4
- [plan/requisitos/STC.md](../requisitos/STC.md)
- `apps/api/src/composicion.ts` (T1-60)

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la sesión de revisión el 2026-11-28: depende también de T1-92 y T1-93 (seguimientos de las PR #74 y #70), para montar tráfico y el control del arranque sobre lo corregido.
- Hecha el 2026-12-10 (sesión autónoma). Plan seguido: (1) tests de integración de las asignaciones de red con un listado real; (2) `componerAsignacionesDeRed` en `composicion.ts` y opción `asignacionesDeRed` en `crearApp` e `iniciarApi`; (3) STC y tráfico en `registro.ts`; (4) control del arranque en producción (`controlarArranqueDelStc` + `ConfiguracionDelStcNoPermiteArrancar`, opción `controlDeProduccion` de `iniciarApi`); (5) `servidor.ts` cablea las tres cosas.
- Asignaciones (REQ-RED-006, ADR 0009 §4): `componerAsignacionesDeRed({ pool, configuracion, reloj? })` adapta `crearAsignacionesDeRed()` de `@crm/red-ferroviaria/consultas` al puerto de `@crm/identidad`. La red cuenta por fecha civil y el plugin pasa un instante: se convierte al día de la Argentina (`fechaCivilEnLaArgentina`). La empresa concesionaria (responsable por defecto) sale de `CONCESION_EMPRESA`. Tests: `apps/api/src/asignacionesDeRed.test.ts` (inventario de bienes filtrado por ramal con crm_app; consulta caída → no ve nada; borde de medianoche argentina) y el proceso real en `arranque.test.ts`.
- STC y tráfico montados en `registro.ts` (prefijos `/stc` y `/trafico`), con `config.permiso` de su módulo en cada ruta (tests en `composicion.test.ts`). STC recibe `{ db, concesion }`; tráfico, `{ db, almacen, reloj }`.
- Control del arranque (REQ-STC-002): solo en producción, con la base al día y antes de escuchar; usa `evaluarConfiguracionDeArranque` de `@crm/stc/arranque` para la empresa concesionaria y las tres líneas, y el mensaje nombra cada línea que falla. REQ-STC-002 queda `en-curso` (lo cierra T1-85).
- Para la persona que revisa: (a) la regla del módulo también frena el arranque con una línea **sin** sistema conectado (`sin-sistema`), así que el primer despliegue en producción necesitaba la configuración del STC cargada antes: lo resolvió el ADR 0019 (ver la nota del 2026-12-10, modo degradado). La sugerencia que estaba acá de levantar una API de desarrollo contra la base de producción se quitó: queda descartada por el ADR 0019. (b) En `modulos/stc/src/dominio/arranque.ts` el detalle dice «La contrato …» cuando el instrumento es un contrato (concordancia de género): es de otro módulo, queda para una tarea de STC. (c) `pnpm-lock.yaml` cambia solo por las dependencias nuevas de `apps/api` (`@crm/stc`, `@crm/trafico`).
- Revisión de la PR #269 (2026-12-10): el mensaje de `ConfiguracionDelStcNoPermiteArrancar` ya no manda a cargar o renovar por `/stc/sistemas-conectados` (con el control fallando la API no escucha, ni /stc tampoco); ahora lo dice y pide intervención de una persona (test «REQ-STC-002: el error no manda a corregir por /stc…» en `arranque.test.ts`). Queda para decidir con un ADR la vía de recuperación de una producción bloqueada (licencia vencida al reiniciar o primer despliegue `sin-sistema`): modo degradado con solo /salud y /stc, o un comando de despliegue con la credencial del migrador que cargue o renueve el sistema conectado; y si `sin-sistema` debe bloquear antes de la toma de posesión.
- Modo degradado (ADR 0019, decisión de la sesión de revisión por delegación de Lorenzo sobre la PR #269, 2026-12-10). Hallazgo alto: con el control bloqueando el arranque, producción no tenía vía de recuperación (licencia vencida al reiniciar, o primer despliegue con líneas `sin-sistema`). Hecho en `apps/api`, sin tocar `modulos/stc` ni `modulos/trafico`:
  - `apps/api/src/modoDegradado.ts`: `lineasQueSeDegradan` (antes de la TdP, `sin-sistema` no degrada; desde el día de la TdP, sí), `stcNoHabilitado` (503 `stc-no-habilitado` que nombra cada línea con su motivo, remite al ADR 0019 y a `/stc/sistemas-conectados`), `crearModoDegradado` (evalúa, audita como `sistema:api.modo-degradado` y loguea; reevalúa al cambiar el día civil o tras una escritura 2xx en `/stc/sistemas-conectados`; si la evaluación falla, degrada las tres líneas con `control-no-disponible` y reintenta cada minuto) e `instalarModoDegradado` (hooks preHandler, onSend y onResponse sobre `/stc` y `/trafico`, salvo `/stc/sistemas-conectados`).
  - `composicion.ts`: `componerEvaluacionDelStc` reemplaza a `controlarArranqueDelStc`; `arranque.ts`: opción `evaluacionDelStc` (reemplaza a `controlDeProduccion`), se quitó `ConfiguracionDelStcNoPermiteArrancar`; `app.ts`: opción `modoDegradado`; `servidor.ts` cablea la evaluación; comentario de `registro.ts` (decía `componerControlDeArranque`, que no existe) corregido.
  - Tests nuevos: `apps/api/src/modoDegradado.test.ts` (regla de la TdP; 503 con motivo en listado, lectura por id, PATCH y POST de tráfico de la línea degradada, sin escribir; 200 en otra línea, `/salud` y otro módulo; 401 antes que 503; 200 en la configuración, 403 al operador y la línea vuelve a operar al cargar su sistema) y en `arranque.test.ts` (arranque degradado con auditoría y log; arranque sin líneas degradadas; proceso real antes y desde la TdP).
  - **Asserts existentes cambiados** (eran de esta misma PR, sin integrar, y pedían el comportamiento que el ADR 0019 reemplaza; no se aflojaron, se reescribieron para el comportamiento decidido): en `arranque.test.ts`, «con el simulador … no arranca y dice cuáles» pasa a «arranca en modo degradado, lo audita y lo loguea» (ahora afirma `api escuchando`, el log, la auditoría y el 503); «el error no manda a corregir por /stc…» se quitó con la clase que probaba (su reemplazo es «el 503 dice la línea y el motivo, y remite al ADR 0019…» en `modoDegradado.test.ts`); «el proceso en producción, sin sistema conectado en las líneas, sale con 1» pasa a dos tests de proceso, antes y desde la TdP. Los de «arranca con todo vigente» y «en desarrollo no se controla» siguen, con la opción nueva y un assert más (auditoría).
  - Para la persona que revisa: (a) el criterio de REQ-STC-002 en `plan/requisitos/STC.md` todavía dice «el arranque en producción falla…»: hay que reescribirlo según el ADR 0019 (tarea de plan, fuera de este módulo). (b) La fila de la decisión va también a `plan/decisiones.md` («Aceptadas por delegación»), que no se tocó acá. (c) Hoy también se cortan las lecturas de tráfico de la línea degradada; si la CNRT o el asesor piden que se puedan consultar, se revisa el ADR. (d) Una ruta futura de operación que no exponga `linea` (cuerpo, query, recurso o ítems) no se corta: al sumarla, revisar el ADR 0019.
