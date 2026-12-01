---
id: T1-152
titulo: DB: la lectura de exportación saltea con aviso las tablas de un dueño que el migrador no puede asumir
etapa: 1
modulo: plataforma/db
estado: lista
depende: [T1-124, T1-127]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar lo que encontró la revisión de la PR #169 (T1-124, rol `crm_exportacion`). `otorgarLecturaDeExportacion` (`plataforma/db/src/lecturaDeExportacion.ts`) corre en cada `migrar` y, si una tabla tiene un dueño que `crm_migrador` no puede asumir con `SET ROLE`, lanza un error. Como corre después de aplicar las migraciones, `migrar` falla aunque las migraciones ya quedaron aplicadas, y un despliegue que reintenta queda fallando en loop por una tabla que no es de la aplicación.

## Criterio de aceptación

- Opción conservadora: una tabla (o un esquema) cuyo dueño `crm_migrador` no puede asumir (`pg_has_role(current_user, dueño, 'SET')` falso y no es el usuario actual) se **saltea** con un aviso en el log que nombra el esquema, la tabla, el dueño y que `crm_exportacion` no la podrá leer; las demás tablas se otorgan igual, en la misma transacción. No se agrega ningún privilegio al migrador ni se cambia el dueño de nada.
- El aviso (y cualquier error que siga lanzando el paso, p. ej. por una falla de la base) dice explícitamente que **las migraciones quedaron aplicadas** y que lo que falló es solo el otorgamiento de lectura para la exportación, para que quien opera no las vuelva a correr a mano.
- `otorgarLecturaDeExportacion` devuelve la lista de lo salteado (esquema, tabla y dueño) y el migrador la deja en el log.
- **Lo salteado va siempre en el manifiesto.** Como la exportación corre después y en otro proceso, `exportarEsquemaCompleto` (T1-127, mismo paquete) no depende de esa lista: antes de leer, consulta el catálogo (`has_table_privilege(current_user, tabla, 'SELECT')`) y saltea las tablas del esquema que el rol actual no puede leer, sin fallar, y las lista **obligatoriamente** en el manifiesto del esquema, en `excluidos.tablasSinPermiso` (`{ tabla, dueno }`), que siempre está presente (vacía si no hay ninguna). Nunca se omite una tabla en silencio. T1-126 lo lleva al manifiesto del paquete.
- Tests contra PostgreSQL (`plataforma/db/src/lecturaDeExportacion.test.ts`): una tabla de un rol ajeno que el migrador no puede asumir queda salteada con su aviso, las demás quedan legibles para `crm_exportacion` y `migrar` termina bien; dos corridas seguidas dan el mismo resultado (idempotente); el texto del aviso dice que las migraciones quedaron aplicadas; y `exportarEsquemaCompleto` con `crm_exportacion` sobre un esquema con esa tabla termina bien, no la exporta y la lista en `excluidos.tablasSinPermiso` con su dueño (y con ninguna salteada, la lista está vacía pero presente).
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #169 (T1-124), 2026-12-01.
- [ADR 0015](../../docs/adr/0015-exportacion-completa-rol-trabajo-y-almacen.md); REQ-PLA-011.

## Notas

- Creada por T1-150 (2026-12-01). Humana porque toca los roles y privilegios de la base. Depende de T1-124, que crea `lecturaDeExportacion.ts` (PR #169, todavía sin integrar al crearse esta tarea).
- Ajustada por T1-150 (2026-12-01, revisión de la PR #171): lo salteado aparece obligatoriamente en el manifiesto (`excluidos.tablasSinPermiso`), con test; suma T1-127 a `depende` (cambia `exportarEsquemaCompleto` después de ella, en el mismo paquete).
- Se eligió saltear con aviso (y no fallar) para no dejar `migrar` en loop; si una persona prefiere que falle, alcanza con cambiar el aviso por un error que conserve el texto de las migraciones aplicadas.
