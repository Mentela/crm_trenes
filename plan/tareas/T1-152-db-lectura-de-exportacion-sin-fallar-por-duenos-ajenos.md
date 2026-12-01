---
id: T1-152
titulo: DB: la lectura de exportación saltea con aviso las tablas de un dueño que el migrador no puede asumir
etapa: 1
modulo: plataforma/db
estado: lista
depende: [T1-124]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar lo que encontró la revisión de la PR #169 (T1-124, rol `crm_exportacion`). `otorgarLecturaDeExportacion` (`plataforma/db/src/lecturaDeExportacion.ts`) corre en cada `migrar` y, si una tabla tiene un dueño que `crm_migrador` no puede asumir con `SET ROLE`, lanza un error. Como corre después de aplicar las migraciones, `migrar` falla aunque las migraciones ya quedaron aplicadas, y un despliegue que reintenta queda fallando en loop por una tabla que no es de la aplicación.

## Criterio de aceptación

- Opción conservadora: una tabla (o un esquema) cuyo dueño `crm_migrador` no puede asumir (`pg_has_role(current_user, dueño, 'SET')` falso y no es el usuario actual) se **saltea** con un aviso en el log que nombra el esquema, la tabla, el dueño y que `crm_exportacion` no la podrá leer; las demás tablas se otorgan igual, en la misma transacción. No se agrega ningún privilegio al migrador ni se cambia el dueño de nada.
- El aviso (y cualquier error que siga lanzando el paso, p. ej. por una falla de la base) dice explícitamente que **las migraciones quedaron aplicadas** y que lo que falló es solo el otorgamiento de lectura para la exportación, para que quien opera no las vuelva a correr a mano.
- `otorgarLecturaDeExportacion` devuelve (o el migrador registra) la lista de lo salteado, para que la exportación completa (T1-126) pueda listarlo en el manifiesto si hiciera falta.
- Tests contra PostgreSQL (`plataforma/db/src/lecturaDeExportacion.test.ts`): una tabla de un rol ajeno que el migrador no puede asumir queda salteada con su aviso, las demás quedan legibles para `crm_exportacion` y `migrar` termina bien; dos corridas seguidas dan el mismo resultado (idempotente); el texto del aviso dice que las migraciones quedaron aplicadas.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #169 (T1-124), 2026-12-01.
- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); REQ-PLA-011.

## Notas

- Creada por T1-150 (2026-12-01). Humana porque toca los roles y privilegios de la base. Depende de T1-124, que crea `lecturaDeExportacion.ts` (PR #169, todavía sin integrar al crearse esta tarea).
- Se eligió saltear con aviso (y no fallar) para no dejar `migrar` en loop; si una persona prefiere que falle, alcanza con cambiar el aviso por un error que conserve el texto de las migraciones aplicadas.
