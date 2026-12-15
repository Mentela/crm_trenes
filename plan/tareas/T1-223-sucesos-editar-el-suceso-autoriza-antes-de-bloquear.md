---
id: T1-223
titulo: Sucesos: editar el suceso autoriza antes de bloquear la fila y quien no lo ve recibe 404 sin esperar bloqueos ajenos
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-89]
requisitos: [REQ-SUC-010]
requiere_humano: false
---

## Objetivo

Seguimiento bajo de la revisión de la PR #229 (T1-89), 2026-12-02. T1-89 hizo que corregir, firmar, cargar, editar y presentar el expediente y cerrar el cruce irregular autoricen sin bloquear, bloqueen y vuelvan a autorizar con las filas bloqueadas: quien no tiene el suceso en su alcance recibe 404 sin esperar el bloqueo de otra transacción (y sin inferir por la demora que el suceso existe y que alguien lo está editando). `editarSuceso` (`modulos/sucesos/src/aplicacion/sucesos.ts`, `PATCH /sucesos/:id`) quedó afuera: toma el suceso con `forUpdate()` y recién después llama a `exigir(usuario, "escribir", alcanceDe(fila))`. La SPEC de T1-89 lo dejó dicho como excepción.

## Criterio de aceptación

- `editarSuceso` lee el suceso sin bloqueo, autoriza (`exigir` con el alcance de la fila; 404 si no existe o no está en el alcance, como hoy), después lo toma con `FOR UPDATE` y vuelve a autorizar con la fila bloqueada (el alcance pudo cambiar entre medio) antes de comparar la versión. El resto (409 por versión, 409 por suceso cerrado, cambios y auditoría) no cambia.
- Test REQ-SUC-010 contra PostgreSQL real con dos conexiones, como el de «alcance antes que los bloqueos» de `src/http/expedienteConcurrencia.test.ts` (T1-89): una transacción toma el suceso con `FOR UPDATE` y no confirma; un usuario de otra empresa (o de un ramal fuera de su alcance) hace `PATCH /sucesos/:id` y recibe 404 sin quedar esperando (comprobado en `pg_stat_activity` o con un tiempo acotado); un usuario con alcance sí espera y después edita.
- `modulos/sucesos/SPEC.md`: se saca la excepción de `editarSuceso` de la frase de T1-89 («Todo eso, salvo editar el suceso…»).
- `docs/arquitectura.md` (solo una línea nueva): nombra el bloqueo `documentos` de `BloqueoDelSuceso` (corregir y firmar con `FOR NO KEY UPDATE`, que se esperan entre sí sin trabar a quien carga con `FOR KEY SHARE`) con el ejemplo de `src/aplicacion/expediente.ts` de T1-89, junto al patrón de bloqueos existente.
- Ningún test existente se afloja. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #229 (T1-89), 2026-12-02, hallazgo bajo (SPEC.md:23 prometía la garantía para editar el suceso) y pendiente anotada por su corrección (docs/arquitectura.md no nombra el bloqueo `documentos`).
- Verificado contra `origin/desarrollo` (`f24d31d`): `modulos/sucesos/src/aplicacion/sucesos.ts:805-814` (`editarSuceso`, `forUpdate()` antes de `exigir`). El resto (`BloqueoDelSuceso`, `bloquearParaCorregirOFirmar`, el test de alcance) entra con T1-89 (`origin/tarea/T1-89`, `f29192d`).
- Ley 25.326 art. 9 (seguridad de los datos) como fundamento de no filtrar existencia ni actividad de sucesos fuera del alcance.

## Notas

- Creada por T1-219 (2026-12-02). Automática: no toca datos con efecto legal ni otra tarea humana; depende de T1-89 (automática, en integración).
- Plan (T1-223, 2026-12-15): un test nuevo REQ-SUC-010 en `src/http/expedienteConcurrencia.test.ts` («alcance antes que los bloqueos»), rojo primero; después `editarSuceso` lee sin bloqueo y autoriza, toma el suceso con FOR UPDATE y vuelve a autorizar; SPEC.md y una línea en docs/arquitectura.md.
- Hecho: `editarSuceso` (`src/aplicacion/sucesos.ts`) autoriza con la fila sin bloquear (404 si no existe o no está en el alcance) y recién después la toma con `FOR UPDATE` y vuelve a autorizar antes de comparar la versión; el resto no cambia. El cambio queda arriba de la validación de la línea, así no choca con `exigirConvenioEnLaLinea` de T1-141 (PR #332). Test: un usuario de otra empresa hace `PATCH /sucesos/:id` con la fila bloqueada desde otra conexión y recibe 404 antes de 2 s; uno con alcance queda en la cola (`pg_blocking_pids`) y edita al soltarse. SPEC.md ya no exceptúa a `editarSuceso`; docs/arquitectura.md nombra el bloqueo `documentos`. REQ-SUC-010 ya estaba `hecho`.
