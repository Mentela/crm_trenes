---
id: T1-349
titulo: Sucesos: el cursor del parte diario lleva su propia cota y no revela si existe un suceso fuera del alcance del usuario
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-142]
requisitos: [REQ-SUC-018]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #364 (T1-142), 2026-12-17, hallazgo de seguridad. El parte diario paginado (T1-142) arma la cota de la página siguiente con una subconsulta sobre la fila del suceso del cursor (`modulos/sucesos/src/aplicacion/parteYRegistro.ts:247-252` en la rama de T1-142):

```sql
(s.hora_suceso, numero, s.id) > (select x.hora_suceso, x.numero collate "C", x.id from sucesos.sucesos x where x.id = ${cursor.sucesoId})
```

Esa subconsulta no aplica el alcance del usuario. Hay tres problemas:

- **Fuga de existencia.** Con el id de un suceso de otra empresa o de un ramal fuera de su alcance, la página que sigue cambia según exista o no ese suceso: el usuario puede saber que existe.
- **Id desconocido.** Un id que no está da una página vacía (la comparación contra `null` es nula): la respuesta distingue un id inexistente de uno existente.
- **Cursor inestable.** Si entre una página y la siguiente se edita la hora del suceso del cursor, la cota se mueve: la página siguiente repite u omite sucesos.

## Criterio de aceptación

- **La cota va en el token.** El token del cursor (`cursorDelParte` y `leerCursorDelParte`, `parteYRegistro.ts:159-180` en la rama de T1-142) codifica la cota `(hora_suceso, id)` del último suceso de la página, además de lo que ya lleva para el día pedido. Si el orden del parte usa también el número (`numero collate "C"`), la cota lo incluye.
- **El servidor no lee la fila del cursor.** La consulta de la página compara contra esos valores escalares, dentro de la consulta ya filtrada por el alcance del usuario (`condicionDe(usuario, "leer", "s", { ramal: true })`). No hay subconsulta sobre `sucesos.sucesos` por el id del cursor. Por eso el token no se firma: un token manipulado solo mueve la página dentro de lo que el usuario ya puede ver.
- **400 solo para un token mal formado:** que no se decodifica, o cuyos campos no tienen el tipo o el formato esperado (hora válida, id con el formato de los ids del módulo). Un id que no existe, o que es de un suceso fuera del alcance, **no** da 400: da la página que corresponde a la cota, así no queda un oráculo de existencia.
- **Tests `REQ-SUC-018` nuevos**, contra PostgreSQL real:
  - un cursor con el id de un suceso fuera del alcance del usuario (otra empresa u otro ramal) da exactamente la misma respuesta que uno con la misma hora y un id inexistente;
  - editar la hora del suceso del cursor entre dos páginas no repite ni omite sucesos al juntar las páginas;
  - un token que no se decodifica, o con una hora o un id con formato inválido, responde 400 con el error de validación del módulo.
- Sin cambiar asserts de tests existentes. `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #364 (T1-142), sesión de revisión, 2026-12-17.
- Pliego: REQ-SUC-018 (parte diario), como T1-142.
- Código leído en la rama `tarea/T1-142` (`2b7c94a`): `modulos/sucesos/src/aplicacion/parteYRegistro.ts`.

## Notas

- Creada el 2026-12-17 por [T1-348](T1-348-plan-seguimientos-de-las-pr-363-a-371.md).
- **Humana:** depende de T1-142, que es humana; una tarea automática no puede depender de una humana. Además es de seguridad.
- **Decidido por la sesión de revisión (2026-12-17), por delegación de Lorenzo:** cota en el token, sin leer la fila ni firmar el token; 400 solo para el token mal formado (`plan/decisiones.md`, «Aceptadas por delegación», fila «Cursor del parte diario»).
- Las citas son de la rama de T1-142; cuando se integre, confirmar las líneas en `desarrollo`.
