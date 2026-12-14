# 0021. Dónde se publican los anclajes de la auditoría y cómo los lee la API para la verificación para terceros

Estado: Propuesta · Fecha: 2026-12-14 · Origen: [T1-257](../../plan/tareas/T1-257-api-montar-la-ruta-de-verificarparaterceros-con-statement-timeout-en-los-recorridos.md), bloqueada por su criterio «Anclajes publicados» · Decide: una persona (`requiere-humano`: la verificación de la cadena se expone a la CNRT, técnico 10.2, y acredita la integridad de un registro con efecto legal, técnico 9.1.4 y 9.2.5)

## Contexto

T1-257 monta en `apps/api` la ruta que llama `verificarParaTerceros(db, request.usuario, cuerpo, { anclajes, plazo, lote })` (`plataforma/auditoria/src/terceros.ts`). Su criterio «Anclajes publicados» exige que los anclajes vengan de la composición, «los publicados con `anclarCabeza()`», nunca del pedido, y dice: «Si hoy no hay dónde leer los anclajes publicados desde `apps/api`, es una decisión de arquitectura: ADR `Propuesta` en `docs/adr/` y la tarea pasa a `bloqueada`».

Verificado contra `origin/desarrollo` (`56a085b`, 2026-12-14):

- `anclarCabeza(db, publicar, opciones)` (`plataforma/auditoria/src/verificar.ts`, línea 135) verifica la cadena y llama a `publicar({ secuencia, huella })`. Solo la llaman los tests (`ancla.test.ts`, `auditoria.test.ts`): no está compuesta en `apps/api` ni en `apps/worker`, y no hay ningún destino de `publicar` definido. Lo mismo registra el ADR 0020 en Propuesta (rama `tarea/T1-277`, «Contexto»: «no hay anclas publicadas en producción, solo en tests») y deja la periodicidad y los destinos de `publicar` para «cuando se monte `anclarCabeza()` (otra tarea, en `apps/worker`)».
- Ningún paquete expone una lectura de anclajes publicados: `@crm/archivos` (`plataforma/archivos/src/almacen.ts`) sube y lee objetos por clave y versión, sin listar por prefijo; no hay tabla, variable de entorno ni archivo de configuración con anclajes.
- El sentido del ancla es estar **fuera de la base**: el dueño de las tablas puede apagar triggers y rehacer la cadena con huellas coherentes (ADR 0011, «Contexto»; test «el dueño de las tablas, sin superusuario, reescribe la cadena y la cabeza»). Sin anclajes, `verificarParaTerceros` solo comprueba la consistencia interna de la cadena: una reescritura completa por el dueño da `integra`.

Montar la ruta con `anclajes: []` respondería a la CNRT «íntegra» sobre una cadena que no se contrastó con nada externo. Elegir dónde se publican los anclajes, quién los escribe, cómo los lee la API y qué pasa si no se pueden leer es una decisión de arquitectura (CLAUDE.md), que T1-257 no toma.

## Requisitos de la decisión

- **R1, fuera del alcance del dueño de la base**: quien puede reescribir `auditoria.registro` no puede reescribir ni borrar un anclaje publicado (técnico 9.1.4; ADR 0011).
- **R2, la API solo lee**: `apps/api` no publica anclajes ni elige cuáles valen; los recibe de la composición (T1-212, T1-257) y nunca del pedido.
- **R3, completos y al día**: la API ve todos los anclajes publicados hasta un momento acotado; uno que falta deja de delatar una reescritura posterior a él (un recorte se delata solo con un anclaje posterior al final, `recorrer`, «cadena-recortada»).
- **R4, durables**: los anclajes se conservan toda la concesión + 10 años (contrato 24.3.3).
- **R5, sin estado entre pedidos en la API** salvo una caché que se puede perder (ADR 0008).
- **R6, compatible con el ADR 0020**: qué registro se ancla no cambia dónde se publica.

## Opciones consideradas

| Opción | Qué hace | A favor | En contra |
| --- | --- | --- | --- |
| A. **Almacén COMPLIANCE**: `apps/worker` corre `anclarCabeza()` con un período fijo y publica cada anclaje como objeto inmutable (`auditoria/anclas/<secuencia>.json`, bloqueo COMPLIANCE, como las actas del ADR 0017); `apps/api` lista y lee el prefijo con una credencial de solo lectura y lo pasa a `verificarParaTerceros` en cada pedido (con caché corta en memoria) | Cumple R1 (el bloqueo COMPLIANCE no lo levanta ni el dueño del bucket), R2, R4 y R5; reusa el almacén que ya existe (`pnpm infra --profile archivos`) | `@crm/archivos` suma listar por prefijo y un tipo `application/json` (tarea en `plataforma/archivos`); una tarea en `apps/worker` para el período; si el almacén no responde, la ruta tiene que fallar (503) y no verificar sin anclajes |
| B. **Anclajes en la configuración**: el despliegue pasa a la API la lista de anclajes (variable de entorno o archivo montado), cargada por operaciones desde lo que se entregó a la CNRT | Sin código nuevo fuera de `apps/api`; R2 | Manual: se desactualiza entre despliegues (no cumple R3); quien despliega puede cambiar la lista (R1 depende del proceso de despliegue); es un archivo de control |
| C. **Tabla en la base** con los anclajes | Simple, transaccional | No cumple R1: el dueño de la base reescribe la cadena y los anclajes juntos; el ancla pierde su razón |
| D. **Montar la ruta sin anclajes** (`anclajes: []`) hasta que se publiquen, y sumarlos después | Desbloquea T1-257 ya | La CNRT recibe «íntegra» sin contraste externo; una reescritura completa por el dueño no se delata. Si se elige, la respuesta o el OpenAPI tendrían que decir que no se contrastó con anclajes, y eso cambia `ResultadoParaTerceros` (`plataforma/auditoria`) |

## Decisión

Pendiente. Se recomienda **A**: es la única que cumple R1 a R5 sin depender de un paso manual, y el almacén con bloqueo COMPLIANCE ya es el lugar donde el sistema guarda lo que no se tiene que poder reescribir (ADR 0017). Con A:

1. **Publica** `apps/worker`, con `anclarCabeza()` en un trabajo pg-boss periódico (período fijo, que no depende del contenido; ADR 0020). `publicar` sube `{ secuencia, huella }` a `auditoria/anclas/<secuencia>.json` con bloqueo COMPLIANCE; la CNRT recibe además la misma huella por la vía que se acuerde (fuera de este ADR).
2. **Lee** `apps/api`: la composición arma un `leerAnclajes()` que lista el prefijo y lee cada objeto (con una caché en memoria de a lo sumo el período de publicación), y la ruta lo llama en cada pedido antes de `verificarParaTerceros`. Nunca del pedido.
3. **Si no se pueden leer**, la ruta responde 503 `application/problem+json` sin llamar a `verificarParaTerceros` (sin anclajes no se verifica para terceros). Cómo se audita ese 503 y si cuenta para el tope lo decide la persona que acepte este ADR (hoy el tope lo lleva `@crm/auditoria`).

## Consecuencias

- Si se acepta A: tareas nuevas en `plataforma/archivos` (listar por prefijo, `application/json` en el almacén COMPLIANCE, credencial de solo lectura para la API), `apps/worker` (trabajo periódico de `anclarCabeza()`) y `infra/` (bucket o prefijo y permisos; archivo de control, lo aprueba una persona). T1-257 pasa a depender de ellas y vuelve a `lista` con el criterio «Anclajes publicados» leído de `leerAnclajes()`.
- Si se acepta B: T1-257 lee la lista de la configuración de `apps/api` (`configuracion.ts`) y la tarea de `infra/` define cómo se carga.
- Si se acepta D: hace falta primero una tarea en `plataforma/auditoria` que diga en el resultado que no hubo contraste con anclajes, y la revisión de lo que la CNRT puede afirmar con eso.
- C queda descartada por R1.
- Lo demás de T1-257 (pool propio con `statement_timeout`, plazo del recorrido, 401/403/422/429/503) no depende de esta decisión y no cambia.
