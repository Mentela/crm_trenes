---
id: T1-175
titulo: Bienes: la constatación de la AC en el reclamo con prueba de quién constató, acta o acuse
etapa: 1
modulo: modulos/bienes
estado: bloqueada
depende: [T1-77]
requisitos: [REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Que el escudo del contrato 9.6.7 (REQ-BIE-007) no quede en manos de quien se beneficia de él. Con la opción A ya decidida (`plan/decisiones.md`, 2026-12-01), un reclamo de la AC sin estado constatado queda `pendiente_de_constatacion`. Pero en T1-77 (PR #173, rama `tarea/T1-77`) el estado constatado lo carga quien da de alta el reclamo (`registrarReclamo`, `src/aplicacion/reclamos.ts`): el concesionario o un subcontratista con escritura sobre el bien. Si manda un `estadoConstatado` igual al del maestro (o mejor) y el maestro no muestra deterioro, el reclamo sale `no_sancionable`. No hay rol de la AC que escriba (`cnrt` es solo lectura), ni acta o acuse adjunto, ni registro de quién constató: la fila guarda solo `registrado_por`.

## Criterio de aceptación

- **Bloqueada por el [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md)** (Propuesta), sección «Extensión: la constatación de la AC en el reclamo». La constatación usa la misma mecánica que se elija para las actas (opciones A a D); los criterios se completan con la opción que acepte una persona y no se implementa antes.
- Con cualquier opción:
  - un `estadoConstatado` cargado por un rol del concesionario (concesionario, subcontratista u operador), sin la prueba que fije la opción, no da `no_sancionable`: el reclamo queda `pendiente_de_constatacion` (contrato 9.6.7; anexo IV 5, regla general). Test con REQ-BIE-007 en el título: un subcontratista del ramal carga un reclamo con el estado constatado igual al del maestro, sin deterioro, y la calificación no es `no_sancionable`;
  - el reclamo registra quién constató, cuándo y con qué prueba (acta o acuse de la AC con su huella, firma de la AC o paso propio de un usuario de la AC, según la opción), aparte de quién cargó el reclamo;
  - la respuesta de la calificación dice en qué se apoya la constatación (sin afirmar una constatación que el sistema no comprobó);
  - la constatación y su prueba no se editan después de cargadas (como hoy el estado constatado: 422 `reclamo-inmutable`).
- Lo que la opción elegida necesite de `plataforma/archivos`, `plataforma/auditoria` o `plataforma/identidad` (por ejemplo, un rol de escritura acotado de la AC) va en tareas propias (humanas) que se suman a `depende`.
- Los tests nombran REQ-BIE-007 en el título. Ningún test existente se afloja.

## Fuentes

- [ADR 0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md), extensión de la constatación; `plan/decisiones.md` (reclamo de la AC sin estado constatado, opción A); rama `tarea/T1-77`, `modulos/bienes/src/aplicacion/reclamos.ts` (líneas 213 a 246) y `src/dominio/lineaDeBase.ts` (`calificarReclamo`).
- Contrato 9.6.7; anexo IV 5 (regla general); técnico 26.2.6; circular 5, consultas 121 a 125; técnico 10.2 y REQ-PLA-006 (la CNRT ve en solo lectura); [plan/requisitos/BIE.md](../requisitos/BIE.md).

## Notas

- Creada por T1-174 (2026-12-01). Hermana de T1-167 (la firma de las partes en el inventario inicial): las dos aplican el ADR 0017.
- `requiere_humano: true`: depende de T1-77 (humana) y de una decisión de arquitectura, y la calificación decide si un reclamo de la AC es sancionable (efecto legal).
- **Para desbloquear:** una persona acepta (o cambia) el ADR 0017; el plan completa los criterios con la opción elegida y la tarea vuelve a `lista`.
