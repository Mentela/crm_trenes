# 0016. Exportación completa: en qué paquete viven el pedido y el contrato del trabajo

Estado: Aceptada (opción A) · Fecha: 2026-11-30 · Origen: revisión de la PR #143 (T1-123), T1-61 y T1-126 (bloqueadas) · Decide: una persona (revisable con un ADR nuevo)

## Contexto

El ADR 0015 (aceptado, opción A) reparte la exportación completa del final de la concesión (REQ-PLA-011, técnico 9.2.6): `apps/api` registra el pedido y lo hace correr (T1-61), `apps/worker` exporta con el rol `crm_exportacion` y sube el archivo (T1-126), `plataforma/db` da el rol (T1-124) y `plataforma/archivos` el almacén (T1-125). Deja explícito que **no decide** dónde vive el pedido. Falta eso:

1. **La tabla del pedido** (id, quién lo pidió y su empresa, quién lo aprobó, estado, motivo de falla, clave y versión del archivo, manifiesto, fechas), con sus grants a `crm_app`. Las apps no tienen esquema: `monorepo.ts` solo migra `plataforma/*` y `modulos/*`.
2. **El contrato del trabajo** entre `apps/api` y `apps/worker`: nombre y payload validado (`{ pedidoId }`). Hoy las dos apps no comparten nada más que los paquetes que importan, y un módulo solo exporta `contratos` a otros módulos.
3. **Las escrituras** del pedido (registrar, aprobar, marcar en curso, listo o fallido) tienen que pasar por una capa de aplicación que, en la misma transacción, audita y publica el evento (outbox), como toda escritura del sistema (`docs/arquitectura.md`).
4. **El control de cuatro ojos** que suma la revisión de la PR #143 (otra persona con rol `administracion` aprueba el pedido antes de que corra; ver `plan/decisiones.md`) agrega estado y una regla de negocio al pedido.

En el relevamiento, 9.2.6 cae en M16 («plataforma TI»), que en el código se reparte entre los paquetes de `plataforma/*`. Ninguno de los actuales es dueño natural de un pedido con aprobación.

## Opciones consideradas

| Opción | A favor | En contra | Costo de operar |
| --- | --- | --- | --- |
| A. Módulo nuevo `modulos/exportacion` (`@crm/exportacion`, esquema `exportacion`): tabla del pedido, dominio (estados y regla de cuatro ojos), `aplicacion/` (registrar, aprobar, rechazar, marcar en curso, listo, fallido; cada una audita y publica en la misma transacción), rutas HTTP que monta `apps/api` y `contratos.ts` con el evento `exportacion.pedido-aprobado` `{ pedidoId }` y su esquema | Sigue el patrón de todos los módulos (vertical slice, escrituras por `aplicacion/`, auditoría y outbox); `pnpm limites` ya lo controla; el aviso al worker sale por outbox en la misma transacción que la aprobación, así que no hay pedido aprobado sin trabajo ni trabajo sin pedido (ADR 0003) y la API no necesita pg-boss; se puede retirar entero cuando la concesión termine | Un paquete más; no es un módulo «de negocio» del pliego (9.2.6 es M16, plataforma TI); T1-61 deja de ser solo de `apps/api` (las rutas pasan al módulo y la app las monta) | Bajo: un esquema chico |
| B. Paquete de plataforma nuevo `plataforma/exportacion` | Coincide con M16 (plataforma TI); cualquier módulo lo podría importar | La plataforma hasta hoy es infraestructura sin flujos de negocio (aprobación, estados); las escrituras con auditoría y outbox viven en `modulos/*/src/aplicacion/`; no hay `contratos` en la plataforma, así que el contrato del trabajo sería la API pública entera del paquete; todo cambio lo integra una persona | Bajo |
| C. Esquema propio dentro de `plataforma/db` (`@crm/db`) | Sin paquete nuevo; ahí ya vive `exportarEsquemaCompleto` | `@crm/auditoria` y `@crm/eventos` dependen de `@crm/db`: auditar y publicar desde `@crm/db` sería un ciclo, o escrituras sin auditoría ni outbox; sus migraciones corren antes que las de todos los demás paquetes; mezcla el pool y el migrador genéricos con una tabla de dominio | Bajo, pero acopla la base de todo |
| D. Sumarlo a `plataforma/informes` (ya tiene esquema y `informes.emitidos`) | Sin paquete nuevo | Otro asunto (documentos con plantilla y PDF); agranda un paquete con una responsabilidad que no es suya | Bajo |

## Recomendación

**A**, por ser la más conservadora y reversible: no cambia el alcance de ningún paquete existente, no abre un ciclo y repite un patrón que el repo ya controla. Precisiones:

- `modulos/exportacion` no lee tablas de otros esquemas ni importa otros módulos. La lectura completa la hace `apps/worker` con `crm_exportacion` y `@crm/db` (ADR 0015), no el módulo.
- Contrato: `@crm/exportacion/contratos` exporta el evento `exportacion.pedido-aprobado` con payload `{ pedidoId }` y su esquema de validación, y el nombre de la tarea pg-boss que el worker usa internamente (`exportacion.completa`, con `singletonKey` igual al `pedidoId`). El handler del worker es idempotente por `evento.id` (ADR 0003). Reemplaza al nombre provisional `api.exportacion-completa` del ADR 0015.
- `apps/worker` usa la capa de aplicación del módulo (marcar en curso, listo o fallido) con `crm_app`; nunca escribe la tabla directo.
- Grants: `crm_app` tiene `select, insert, update` en la tabla del pedido (sin `delete`); `crm_exportacion` la lee por el paso de T1-124 como a cualquier otra.

## Decisión

**A.** La eligió Lorenzo el 2026-11-30 (lo comunicó por la sesión de revisión; queda firme al integrar la PR de T1-146, que integra una persona). Motivos: es la opción más conservadora y reversible de la tabla; no cambia el alcance de ningún paquete existente ni abre un ciclo de dependencias; las escrituras del pedido pasan por `aplicacion/` con auditoría y outbox como en todo módulo; y el aviso al worker sale por outbox en la misma transacción que la aprobación, así que no hay pedido aprobado sin trabajo ni trabajo sin pedido aprobado (ADR 0003).

Precisiones de la decisión:

- Módulo `modulos/exportacion` (`@crm/exportacion`, esquema `exportacion`). Estados del pedido: `pedido`, `aprobado`, `rechazado`, `en-curso`, `listo`, `fallido` y `vencido`, con las transiciones válidas solamente; la base (`check` y trigger) impide que quien pidió apruebe o rechace y que el estado vuelva atrás.
- Evento `exportacion.pedido-aprobado`, versión 1, payload `{ pedidoId }`, con su esquema de validación en `contratos.ts`. Lo publica la aprobación por outbox en la misma transacción. En `apps/worker` un suscriptor de ese evento encola el trabajo pg-boss `exportacion.completa` (`{ pedidoId }`, `singletonKey` igual al `pedidoId`, vencimiento mayor a los 900 s por omisión de pg-boss) y la tarea lo atiende.
- Las rutas HTTP (pedir, aprobar, rechazar, consultar, listar los pendientes de la empresa y descargar) viven en el plugin del módulo; `apps/api` solo lo monta y le pasa sus dependencias (base, almacén de exportaciones, reloj), sin repetir reglas.
- El avance del pedido por el trabajo (en curso, listo, fallido, vencido) también es capa de aplicación del módulo; `apps/worker` la llama con `crm_app` y nunca escribe la tabla directo.

Tareas que la implementan:

- T1-147 (`modulos/exportacion`): esqueleto del módulo, `SPEC.md`, migraciones con el esquema y la tabla del pedido, dominio de estados y cuatro ojos, controles de la base y contrato del evento.
- T1-148 (`modulos/exportacion`): casos de uso y rutas de pedir, aprobar, rechazar y consultar; la aprobación publica el evento en su transacción.
- T1-149 (`modulos/exportacion`): avance del pedido por el trabajo (en curso, listo, fallido, vencido) y la descarga por URL firmada.
- T1-126 (`apps/worker`) y T1-61 (`apps/api`) suman T1-149 a `depende` y vuelven a `lista`.

## Consecuencias

- Tareas nuevas en `modulos/exportacion` (T1-147, T1-148 y T1-149, encadenadas): esquema, dominio con la regla de cuatro ojos, capa de aplicación, rutas y `contratos.ts`. T1-61 y T1-126 suman T1-149 a `depende` y vuelven a `lista`.
- T1-61 pasa a montar las rutas del módulo en `apps/api` y a probar el flujo de punta a punta; sus criterios de autorización siguen iguales, pero los cumple el módulo.
- `docs/arquitectura.md` suma el módulo a la estructura (lo hace T1-147).
- `infra/`, `docker-compose.yml` y CI (archivos de control, una persona) siguen debiendo `DATABASE_URL_EXPORTACION` del ADR 0015; pendiente en `plan/decisiones.md`.
- Cuándo revisar: si aparece otro pedido de exportación grande (expediente para la JST, REQ-SUC con datos reservados, período de STC) que convenga llevar por el mismo flujo con aprobación; entonces el módulo podría crecer a «entregas de datos».
