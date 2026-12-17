---
id: T1-349
titulo: Sucesos: el cursor del parte diario lleva su propia cota, respeta el alcance del usuario y rechaza un id desconocido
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
- **Id desconocido.** Un id que no está da una página vacía (la comparación contra `null` es nula), no un 400.
- **Cursor inestable.** Si entre una página y la siguiente se edita la hora del suceso del cursor, la cota se mueve: la página siguiente repite u omite sucesos.

## Criterio de aceptación

- El token del cursor (`cursorDelParte` y `leerCursorDelParte`, `parteYRegistro.ts:159-180` en la rama de T1-142) codifica la cota completa `(hora_suceso, número, id)` además del día y la huella que ya lleva. La consulta de la página compara contra esos valores escalares, sin leer la fila del suceso del cursor.
- Un token mal formado o con una cota que no corresponde al día pedido responde 400 con el error de validación del módulo, como hoy un token ilegible.
- Tests `REQ-SUC-018` nuevos, contra PostgreSQL real:
  - con el id de un suceso fuera del alcance del usuario en el cursor, la respuesta es la misma que con un id inexistente: 400, sin distinguir;
  - editar la hora del suceso del cursor entre dos páginas no repite ni omite sucesos al juntar las páginas;
  - un cursor con un id que no existe responde 400.
- Sin cambiar asserts de tests existentes. `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #364 (T1-142), sesión de revisión, 2026-12-17.
- Pliego: REQ-SUC-018 (parte diario), como T1-142.
- Código leído en la rama `tarea/T1-142` (`2b7c94a`): `modulos/sucesos/src/aplicacion/parteYRegistro.ts`.

## Notas

- Creada el 2026-12-17 por [T1-348](T1-348-plan-seguimientos-de-las-pr-363-a-371.md).
- **Humana:** depende de T1-142, que es humana; una tarea automática no puede depender de una humana. Además es de seguridad.
- Las citas son de la rama de T1-142; cuando se integre, confirmar las líneas en `desarrollo`.
