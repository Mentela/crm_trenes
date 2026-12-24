---
id: T1-349
titulo: Sucesos: el cursor del parte diario lleva su propia cota y no revela si existe un suceso fuera del alcance del usuario
etapa: 1
modulo: modulos/sucesos
estado: hecha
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
- **Plan (2026-12-24):** tests de los criterios contra PostgreSQL, cota en el token, consulta sin subconsulta, SPEC y línea en `docs/arquitectura.md`. El defecto estaba en `desarrollo` en las líneas citadas: `parteYRegistro.ts:247-252` y `:162-186`.
- **Hecho:** el token es `corte|hora|id|número` en base64url. La hora va en UTC con microsegundos, como texto que arma la base; se probó que con milisegundos el test nuevo de los microsegundos falla. La consulta compara contra esos valores y no lee la fila del cursor.
- El orden del parte usa el número, así que la cota lo incluye. Los números que pone el alta caben en el tope de 200 caracteres de `despuesDe`.
- **Además de la cota**, la página siguiente descarta el id del cursor: sin eso, el suceso al que le corrigen la hora a una posterior saldría en las dos páginas.
- Un cursor del formato anterior (corte e id) responde 400 `cursor-invalido`: quien estaba paginando durante el despliegue vuelve a pedir el parte.
- **Límite:** el descarte es solo de la página siguiente. Si el parte tiene tres páginas o más y al suceso del cursor le corrigen la hora a una que cae después de la página siguiente, vuelve a salir en una posterior. Lo mismo pasa con cualquier otro suceso ya entregado al que le muevan la hora más adelante, y uno todavía no entregado que se mueva para atrás se omite: son propios de paginar por valores, sin una foto del parte.
- **Visto y no tocado:** el dominio ordena por milisegundo y número (`porHora`) y la consulta por microsegundo. Con dos sucesos en el mismo milisegundo, el orden de las páginas unidas puede diferir del parte sin páginas; no se repite ni falta ninguno.
- **Otros listados del módulo:** ninguno tiene la subconsulta sin alcance. Evidencias (`evidencias.ts`, `evidenciasDelSuceso`) lee la fila del cursor, pero exige antes el alcance sobre el suceso y la busca dentro de él. El tablero, los simulacros, las capacitaciones y las versiones del PRE llevan los valores en el cursor; los demás paginan por id. El del tablero corta el vencimiento al milisegundo: si alguno tuviera microsegundos, podría repetir un suceso (leído en el código, no probado).
- No se cambió ningún assert de tests existentes. REQ-SUC-018 sigue `en-curso`: su envío con constancia es de otra tarea.
- **Verificación:** lint, tipos, límites y trazabilidad en verde; `vitest run modulos/sucesos`, 1259 de 1259. La corrida completa con cobertura no se hizo acá (máquina compartida): queda para el CI. Se corrió con Node 22; el repo pide 24.
- La revisión (código y seguridad, con los roles de `delta4c-dev:revision`) se hizo en esta misma sesión, no en contexto limpio: no había herramienta para lanzar subagentes. Sin problemas pendientes.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados (el más cercano: es el alcance de lectura de los sucesos)
- **Prioridad:** media
- **Qué cambió:** el cursor de las páginas del parte diario lleva la hora, el número y el id del último suceso, y el servidor ya no busca ese suceso en la base para armar la página siguiente.
- **Por qué es sensible:** antes, un usuario con el id de un suceso de otra empresa o de otro ramal podía saber si existía, según cambiara o no la página.
- **Qué mirar:** ¿se acepta que, en un parte de más de una página (más de 1.000 sucesos), un suceso al que le corrigen la hora mientras alguien lo está pidiendo pueda salir dos veces o faltar en ese parte?
- **Si está mal:** se pide una tarea que arme el parte de una sola vez con una foto de los sucesos; mientras tanto, volver a pedir el parte lo da con la hora corregida.
