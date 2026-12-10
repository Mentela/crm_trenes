---
id: T1-240
titulo: Sucesos: firmar la planilla /04 exige ocupar el cargo de Jefe de UP en la línea y el ramal del suceso
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-91]
requisitos: [REQ-SUC-027]
requiere_humano: true
---

## Objetivo

Hallazgo bajo de la revisión de la PR #237 (T1-91), sesión del 2026-12-09, decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Firma de la planilla /04 con el cargo de Jefe de UP»), sobre `modulos/sucesos` tal como queda en `origin/tarea/T1-91` (`4e4c4ac`):

1. **La /04 se firma sin el cargo.** `firmarPlanillaDeCostos` (`src/aplicacion/danos.ts`, línea 462; en `origin/desarrollo` es la 461) solo llama a `validarEmpresaQueFirma("concesionario", …)`: la firma cualquier usuario `concesionario` de la empresa del suceso. SO-PE-001 V.1.6 a V.1.10 y V.3.7 dicen que la planilla /04 la firma el jefe de UP (el comentario de cabecera del archivo, líneas 8 a 11, lo reconoce: «exigirle el cargo de Jefe de UP (ADR 0013, como las firmas del expediente desde T1-91) queda para otra tarea»). T1-91 hizo que las firmas del expediente exijan el cargo (`validarQuienFirma`, `src/dominio/expediente.ts`, líneas 235 a 256), pero no tocó la /04, y T1-31 (que creó la planilla, `hecha`) la dejó con el rol de base. Ninguna tarea de `plan/tareas/` ni fila de `plan/decisiones.md` lo cubría.
2. **La SPEC cita el ADR 0013 como «Propuesta».** `modulos/sucesos/SPEC.md` (en `origin/tarea/T1-91`, líneas 34 y 30; en `origin/desarrollo`, 33 y 29, más una tercera en la línea 25 que T1-91 ya corrige, por eso en su rama quedan dos) dice «el jefe de UP, cuando haya roles funcionales: ADR 0013, Propuesta» (la /04) y «mientras no haya roles funcionales (ADR 0013, Propuesta)» (la validación de Seguridad Operacional de un aviso). El ADR 0013 (`docs/adr/0013-cargos-firmantes-como-roles-funcionales.md`, línea 3) está **Aceptado** (opción A, 2026-11-28) y los cargos existen (`plataforma/identidad/src/cargos.ts`: `jefe_up`, línea 22).

## Criterio de aceptación

- `firmarPlanillaDeCostos` exige, además de la empresa y el rol de hoy, que el usuario ocupe el cargo `jefe_up` en la línea y el ramal del suceso, con la misma regla que las firmas del expediente: `validarQuienFirma("jefe_up", usuario, { …partes, linea, ramal })` de `src/dominio/expediente.ts` (o una función del dominio que la reutilice, sin duplicar la búsqueda del cargo más específico). Sin el cargo, **403** con el texto de `validarQuienFirma` y sin escribir, auditar ni publicar nada (SO-PE-001 V.1.6 a V.1.10 y V.3.7: la /04 la firma el jefe de UP; ADR 0013, opción A).
- **El cargo queda registrado.** Migración nueva del módulo (las aplicadas no se editan) con `danos_de_terceros.cargo_ocupado` (`cargo`, `cargo@linea` o `cargo@linea/ramal`, como `firmas_de_documento.cargo_ocupado` de `0017-firma-con-cargo-ocupado.sql`). Las planillas ya firmadas quedan con nulo (una firma no se modifica), así que la exigencia **no** va en un CHECK (ver Notas, ajuste de T1-260):
  - **CHECK solo de forma**, que toda fila existente cumple: `cargo_ocupado is null or (firmado_en is not null and cargo_ocupado ~ '^jefe_up(@[^@/[:space:]]+(/[^@/[:space:]]+)?)?$')` (si hay cargo, es `jefe_up` y la planilla está firmada). Validado, sin `NOT VALID`.
  - **Trigger** (`before insert or update on danos_de_terceros`, función propia del módulo, como `sucesos.firma_con_cargo_ocupado` de la 0017 de T1-91 y el `new.firmado_en is not null and (tg_op = 'INSERT' or old.firmado_en is null)` de `sucesos.informe_de_investigacion_firmado`, `0012-investigacion-y-medidas.sql`, línea 78) que exige `cargo_ocupado` **solo en la transición a firmada**: rechaza con `check_violation` la fila que pasa a tener `firmado_en` (o se inserta firmada) sin `cargo_ocupado`, y con `insufficient_privilege` un cambio de `cargo_ocupado` cuando `old.firmado_en` no es nulo (`sucesos.dano_de_terceros_avanza` de la 0013 no conoce la columna nueva). Las filas firmadas antes, con nulo, se siguen actualizando (iniciar y cerrar la reconstrucción, `conservar_hasta`).
- La auditoría de la firma (`accion: "firmar"`) suma el cargo ocupado y quién lo ocupaba. La lectura del daño lo devuelve. El evento `sucesos.planilla-de-costos-firmada` no cambia (lo consume el ERP; ADR 0012 para los contratos de eventos).
- Tests con REQ-SUC-027 en el título (integración contra la base real, como los de T1-31 y T1-91):
  - un `concesionario` de la empresa del suceso sin el cargo `jefe_up` recibe 403 y la planilla sigue sin firmar, sin auditoría ni evento nuevos;
  - un Jefe de UP de otra línea, o de otro ramal de la misma línea, recibe 403;
  - el Jefe de UP de la línea (o del ramal, o de toda la concesión) firma, y la fila, la auditoría y la lectura guardan el cargo ocupado más específico;
  - la base rechaza una firma sin `cargo_ocupado` (el trigger), un cargo que no es `jefe_up` o un cargo en una planilla sin firmar (el CHECK) y el cambio del cargo de una planilla firmada;
  - una planilla firmada con `cargo_ocupado` nulo (insertada como las de antes de esta tarea en una conexión propia con `set session_replication_role = replica` y después `reset session_replication_role`, como `modulos/sucesos/src/http/evidencias.test.ts`; no con `alter table … disable trigger`, que toma un lock de tabla y pisa otros archivos de test en paralelo) se sigue actualizando: se inicia y se cierra su reconstrucción sin error. Este test es el que fija que la exigencia vive en el trigger y no en un CHECK.
- **Tests existentes.** Los de la firma de la /04 (`src/http/danos.test.ts`, `src/aplicacion/` y los que cierran la reconstrucción con la planilla firmada) que firmaban con un usuario sin cargo se reescriben con un usuario que ocupa `jefe_up` en la línea del suceso, **sin cambiar ni debilitar sus asserts** (como pidió T1-91 para las firmas del expediente); la PR dice cuáles y por qué.
- `SPEC.md`: las dos menciones del ADR 0013 dicen «Aceptado» y lo que hace el código: la /04 la firma quien ocupa `jefe_up` en la línea y el ramal del suceso (esta tarea); la validación de Seguridad Operacional de un aviso sigue con el rol `concesionario`, sin cargo (su cambio no es de esta tarea).
- Toda escritura sigue en `src/aplicacion/`, en una transacción que audita y publica. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #237 (T1-91), sesión del 2026-12-09.
- SO-PE-001 V.1.6 a V.1.10 y V.3.7 (la planilla /04 la firma el jefe de UP); contrato 9.3.3 a 9.3.5; REQ-SUC-027; ADR 0013 (Aceptado, opción A).
- Verificado contra `origin/tarea/T1-91` (`4e4c4ac`): `modulos/sucesos/src/aplicacion/danos.ts` (líneas 1 a 11 y 462 a 520), `src/dominio/expediente.ts` (`validarEmpresaQueFirma`, línea 211; `validarQuienFirma`, línea 235), `db/migraciones/0017-firma-con-cargo-ocupado.sql`, `src/http/danos.ts` (ruta `POST /sucesos/danos/:id/planilla/firma`, línea 166) y `SPEC.md` (líneas 30 y 34); contra `origin/desarrollo` (`a43ebf2`): `docs/adr/0013-cargos-firmantes-como-roles-funcionales.md` (línea 3), `plataforma/identidad/src/cargos.ts` (líneas 16 a 35 y `ocupaCargo`, línea 106) y T1-31 (`hecha`).

## Notas

- Creada por T1-229 (2026-12-09). **Humana**: firmas con efecto legal (la /04 respalda el reclamo al tercero o a la aseguradora) y reescribe los usuarios de tests existentes de la firma, como T1-91. Depende de T1-91 (PR #237, humana, sin integrar), que trae `validarQuienFirma` con el cargo y la migración 0017 sobre la que se apila la nueva.
- Ya cubierto, sin duplicar: nada. T1-31 (`hecha`) creó la planilla con el rol de base y T1-91 cubre solo las firmas del expediente; la cabecera de `danos.ts` lo deja «para otra tarea», que es esta.
- **Ajuste de T1-260 (2026-12-09, revisión de la PR #251, por delegación de Lorenzo; `plan/decisiones.md`, fila «Firma de la planilla /04 sin jefe_up: CHECK de forma + trigger»).** El criterio original pedía un CHECK que exigiera `cargo_ocupado` cuando `firmado_en` no es nulo: las planillas ya firmadas (nulo) lo violan, y con `NOT VALID` cualquier UPDATE posterior de esas filas (iniciar o cerrar la reconstrucción) vuelve a evaluarlo y falla. Se cambia por un CHECK de forma más un trigger que exige el cargo al firmar, como resolvió T1-91 para `firmas_de_documento` (`origin/tarea/T1-91`, `4e4c4ac`: `0017-firma-con-cargo-ocupado.sql`, CHECK `cargo_ocupado_del_firmante` que admite nulo y trigger `firma_con_cargo_ocupado` `before insert`; sus Notas: «un CHECK rechazaría también extender la conservación de una firma vieja»). Acá la firma es un UPDATE (`firmarPlanillaDeCostos`, `src/aplicacion/danos.ts`, `updateTable` en la línea 486 de `origin/desarrollo` `009f6d5`), por eso el trigger es también `before update`. Requisito: REQ-SUC-027 existe (`plan/requisitos/SUC.md`, línea 241).
