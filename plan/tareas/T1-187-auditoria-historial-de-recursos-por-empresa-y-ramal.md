---
id: T1-187
titulo: Auditoría: historial de un conjunto de recursos filtrado por empresa y ramal, sin motivos de otras autoridades
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: []
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

La exportación del expediente de un suceso para una autoridad tiene que incluir su historial de auditoría (REQ-SUC-017: técnico 8.4.2 y 8.3.3; contrato 7.6.4.2). La rama de T1-75 (PR #199) lo leía con SQL directo sobre `auditoria.registro` desde `modulos/sucesos`, y la revisión del 2026-12-01 lo sacó: un módulo nunca lee tablas de otro esquema (CLAUDE.md; lo verifica `pnpm limites`). Hace falta una lectura pública en `@crm/auditoria`.

Hoy `@crm/auditoria` (`src/index.ts`) exporta `auditar`, `auditarConsulta`, `asegurarParticiones`, `ACCION_CONSULTA`, `huellaDeRegistro`, `GENESIS`, `LIMITES_DE_AUDITORIA`, `verificarCadena` y `anclarCabeza`: nada que devuelva los registros de un recurso. `auditoria.registro` (`db/migraciones/0001-registro.sql`) guarda `secuencia`, `registrado_en`, `actor`, `accion`, `recurso` (`<modulo>.<entidad>/<id>`), `antes`, `despues`, `huella_anterior` y `huella`, con índice `registro_recurso (recurso, secuencia)`; no tiene columnas de empresa ni de ramal.

## Criterio de aceptación

- `@crm/auditoria` exporta `historialDeRecursos(db, { modulo, tipo, ids, empresa, ramales?, autoridad? })` (el nombre de los campos lo fija la tarea) que devuelve, ordenados por `secuencia`, los registros de los recursos `<modulo>.<tipo>/<id>` pedidos, con `secuencia`, `registradoEn`, `actor`, `accion`, `recurso`, `antes`, `despues` y `huella`. Recibe la conexión o la transacción del que llama, para leer en la misma foto de la base que el resto de la exportación (como `exportarEsquema` de `@crm/db`).
- El tipo queda atado al módulo que lo pide: el recurso se arma como `<modulo>.<tipo>` con el `modulo` del que llama (el mismo nombre con el que audita, el de su esquema), y un `tipo` que trae su propio prefijo de módulo (con punto o barra) o un `modulo` que no es el del que llama se rechaza con un error del catálogo (`plataforma/nucleo/src/errores.ts`), sin leer nada. Así `modulos/sucesos` no puede leer el historial de `bienes.bien/...` por esta vía (CLAUDE.md: un módulo no lee datos de otro). La tarea decide cómo se fija el `modulo` (por ejemplo, una fábrica `historialDelModulo("sucesos")` que devuelve la función ya atada, armada en la composición del módulo) y lo documenta en `SPEC.md`.
- Filtrado por empresa y ramal (contrato 7.2.10.2: cada empresa ve lo suyo): no devuelve registros de recursos de otra empresa ni de un ramal fuera de los pedidos. Como el registro no guarda empresa ni ramal, la tarea decide cómo se garantiza (por ejemplo, los `ids` que pasa el módulo ya salen de su `exigir`, y la lectura lo exige en su contrato y lo prueba). Si hace falta guardar empresa y ramal en el registro o cambiar su esquema, es una decisión de arquitectura: ADR `Propuesta` en `docs/adr/` y la tarea pasa a `bloqueada` (CLAUDE.md).
- Los registros de una exportación hecha para otra autoridad salen sin su motivo ni los datos de quien la pidió (Ley 25.326, art. 4 y 5: finalidad y consentimiento; el motivo de un pedido de la JST no es dato de otra autoridad). Los de la misma autoridad, si se pasa `autoridad`, salen completos.
- Tope de registros o paginación (`LIMITES_DE_AUDITORIA` u otro límite explícito), para que un recurso con historial largo no cargue todo en memoria.
- Solo lectura con lo que `crm_app` ya tiene (SELECT en `auditoria.registro`, `0003-dueno-propio.sql`): sin permisos nuevos ni cambios en el registro. Leer el historial no se audita aquí: lo audita la exportación que lo usa.
- Tests de integración con REQ-PLA-003 en el título: devuelve solo los recursos pedidos y en orden; un `tipo` con prefijo de otro módulo se rechaza sin leer; dos empresas y dos ramales, cada una ve lo suyo; una exportación de otra autoridad sale sin motivo; la de la misma autoridad, con él; el tope se respeta. `SPEC.md` del paquete documenta el uso desde un módulo. Ningún test existente se afloja.

## Fuentes

- Revisión de la PR #199 (T1-75), punto 1, 2026-12-01, aplicada por delegación de Lorenzo (`plan/decisiones.md`).
- Técnico 9.1.4 y 9.2.5; contrato 7.2.9.1 y 7.2.10.2; REQ-PLA-003 y REQ-SUC-017; Ley 25.326, art. 4 y 5.
- Código en `origin/desarrollo` (`f0c899d`): `plataforma/auditoria/src/index.ts`, `auditar.ts`, `verificar.ts`, `db/migraciones/0001-registro.sql`. Lectura provisoria que esta reemplaza: `historialDelSuceso` en `modulos/sucesos/src/aplicacion/exportacion.ts` del commit `6d364e2~1` (`b971c92`, la rama de T1-75 antes de la revisión; se ve con `git show 6d364e2~1:<ruta>`): la rama de la PR #199 ya no los tiene (la quitó `6d364e2`).

## Notas

- Creada por T1-186 (2026-12-01). `requiere_humano: true`: `plataforma/auditoria` la integra siempre una persona.
- La usa T1-188 (`modulos/sucesos`). Sin ADR: la regla de no leer otro esquema ya está en CLAUDE.md.
- El recorte de lo reservado de cada módulo (personas, pedidos de informe, descargos en sucesos) sigue en el módulo (lo vuelve a escribir T1-188 en `modulos/sucesos/src/dominio/exportacion.ts`, a partir de `historialExportable` del commit `6d364e2~1`): esta lectura no conoce el dominio.
- Si esta tarea pasa a `bloqueada` por el ADR, T1-188 queda bloqueada con ella (depende de esta lectura).
