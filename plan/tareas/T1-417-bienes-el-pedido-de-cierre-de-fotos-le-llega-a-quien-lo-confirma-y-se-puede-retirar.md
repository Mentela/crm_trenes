---
id: T1-417
titulo: Bienes: el pedido de cierre de fotos le llega a quien lo confirma y se puede retirar
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-398]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Con [T1-398](T1-398-bienes-prioridad-alta-cierre-manual-de-las-fotos-perdidas-con-registro.md), un pedido de cierre queda abierto hasta que otra persona lo responda, y nadie le avisa. Quien lo pidió tampoco puede retirarlo si se equivocó, y mientras tanto esas fotos no admiten otro pedido.

## Criterio de aceptación

- El módulo da los pedidos abiertos que el usuario puede responder: de su empresa y alcance, y no los que pidió él. Paginados, con quién lo pidió, cuándo y el motivo.
- Quien pidió puede retirar su pedido mientras esté abierto, con motivo obligatorio (422 si falta). Otra persona, 403; ya respondido, 409.
- Retirar no cambia el estado de ninguna foto y las libera para un pedido nuevo. Queda en la auditoría y publica su evento en la misma transacción.
- Responder y retirar a la vez: gana una, la otra da 409, con test.
- OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 6.3.5; REQ-BIE-005; [plan/decisiones.md](../decisiones.md), 2026-12-24, «Fotos perdidas de las observaciones».

## Notas

- **Sensible:** es evidencia del estado de los bienes recibidos.
- Pedida por la sesión de revisión en la PR #435. Mostrarlo en pantalla va en [T1-424](T1-424-web-ver-responder-y-retirar-los-pedidos-de-cierre-de-fotos-perdidas.md).
- **Plan (2026-12-24):** tests de los criterios contra PostgreSQL y MinIO; migración 0018 que solo agrega (el estado `retirado` y sus tres columnas); caso de uso, ruta y evento del retiro; filtro de los pedidos por responder en el listado que ya existía; `SPEC.md`.
- **Hecho, por responder:** `GET /bienes/cierres-de-fotos?porResponder=true` da los abiertos de la empresa del usuario, con todas sus fotos en su alcance y pedidos por otra persona. Paginado por id: el cursor es una cota y no se lee su fila.
- **Hecho, retiro:** `POST /bienes/cierres-de-fotos/:id/retiro` con `{ motivo }`. 422 `cierre-incompleto` sin motivo, con null, vacío, solo con espacios o con más de 1000 caracteres; 403 `no-es-quien-pidio` para otra persona que ve el pedido; 404 para quien no lo ve; 409 `cierre-ya-respondido` o `cierre-retirado`. Publica `bienes.cierre-de-fotos-retirado` y audita `retirar-cierre-de-fotos` en la misma transacción. La base también exige que retire quien pidió, con motivo.
- **Carrera:** probada en los cuatro órdenes (confirmar o rechazar contra retirar), con los dos pedidos esperando la misma fila en transacciones reales. Sin tomar la fila al retirar, los dos órdenes en que gana la respuesta fallan.
- **Migración 0018:** agrega columnas nulas y cambia restricciones y la función del trigger; no borra ni reescribe filas.
- **Límites:** no se manda ningún aviso: quien confirma tiene que consultar la lista, y la pantalla es de T1-424. Si quien pidió perdió el alcance sobre alguna de las fotos, no puede retirar (404) y lo tiene que rechazar otra persona. Un POST sin cuerpo da 400, como en el rechazo; con cuerpo y sin motivo, 422.
- **Asserts cambiados en tests existentes** (los tres exigen más que antes):
  - `modulos/bienes/src/http/cierreDeFotos.test.ts`, el pedido leído por otro usuario: exigía once campos exactos y ahora esos más `retiradoEn` y `motivoDelRetiro` en null.
  - El mismo archivo, las rutas del OpenAPI: exigía seis y ahora esas más la del retiro (cambió «seis» por «siete» en el título).
  - `modulos/bienes/src/http/plugin.test.ts`, la lista exacta de rutas con su permiso: exigía las que había y ahora esas más la del retiro.
- No depende de la PR #441 (T1-400) ni la incluye.
- **Verificación:** lint, tipos, límites y trazabilidad en verde; `vitest run modulos/bienes apps/api apps/worker`, 982 de 982. La corrida completa con cobertura no se hizo acá (máquina compartida): queda para el CI. Se corrió con Node 22; el repo pide 24.
- La revisión (código y seguridad, con los roles de `delta4c-dev:revision`) se hizo en esta misma sesión, no en contexto limpio: no había herramienta para lanzar subagentes. Sin problemas pendientes.
- **Segunda revisión, 2026-12-24:** código y seguridad, en contexto aparte, sobre ca287b4. Sin problemas en el código; la prioridad de la nota final pasó a alta porque la migración toca un control de la base.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** alta
- **Qué cambió:** quien pidió dar por perdidas unas fotos puede retirar su pedido mientras nadie lo haya respondido, con un motivo escrito. Retirarlo no cambia ninguna foto y permite volver a pedirlas. Otra persona no lo puede retirar, y la base también lo impide. El retiro queda en la auditoría con quién, cuándo y por qué, y el pedido retirado no se borra. Además, cada usuario del concesionario puede consultar los pedidos abiertos que le toca responder a él: los que hizo otra persona, de su empresa y su alcance.
  En `modulos/bienes/src/http/cierreDeFotos.test.ts` cambiaron dos asserts: el pedido leído exigía once campos y ahora exige esos más la fecha y el motivo del retiro vacíos; las rutas publicadas eran seis y ahora son esas más la del retiro.
  En `modulos/bienes/src/http/plugin.test.ts` la lista exacta de rutas exigía las que había y ahora exige esas más la del retiro.
- **Por qué es sensible:** las fotos respaldan el estado de los bienes recibidos (contrato 6.3.5), y el pedido es el paso previo a darlas por perdidas, que no vuelve atrás. Además, la migración 0018 cambia las restricciones de los pedidos y la función del control de la base que impide modificar uno ya respondido; conserva todas sus condiciones y cambia el mensaje.
- **Qué mirar:** ¿alcanza con que quien confirma vea los pedidos cuando consulta la lista, sin que el sistema le mande un aviso?
- **Si está mal:** un pedido puede quedar abierto sin que nadie lo responda; las fotos siguen pendientes y no se pierde nada. Se pide una tarea que mande el aviso a partir del evento del pedido.
