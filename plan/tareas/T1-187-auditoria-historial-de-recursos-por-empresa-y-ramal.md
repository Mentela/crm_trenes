---
id: T1-187
titulo: Auditoría: historial de un conjunto de recursos filtrado por empresa y ramal, sin motivos de otras autoridades
etapa: 1
modulo: plataforma/auditoria
estado: hecha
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
- Plan (T1-187, 2026-12-02): `plataforma/auditoria/src/historial.ts` con `historialDelModulo(modulo)`, que devuelve `historialDeRecursos(db, pedido)` atada al módulo; tests de integración en `historial.test.ts` contra la base real (como `crm_app`); `SPEC.md` con el uso desde un módulo; ejemplo en `docs/arquitectura.md`. Sin migraciones ni permisos nuevos, sin dependencias nuevas.
- Hecho: el pedido es `{ modulo, tipo, recursos: [{ id, empresa, ramal }], empresa, ramales?, autoridad?, limite?, despuesDe? }` y devuelve `{ registros, siguiente }` (registros con `secuencia`, `registradoEn`, `actor`, `accion`, `recurso`, `antes`, `despues`, `huellaAnterior`, `huella` y `depurado?`). Los nombres: `recursos` en lugar de `ids`, porque cada id viaja con su empresa y su ramal.
  - Módulo: se fija con la fábrica en la composición del módulo; otro `modulo` o un `tipo` fuera de `[a-z][a-z0-9-]*` (con punto, barra o prefijo) se rechaza con `prohibido` (403) antes de tocar la base (el test usa una conexión ya cerrada para probar que no lee). Límite: nada impide que un módulo llame `historialDelModulo("otro")`; `pnpm limites` no lo controla y tocarlo es `herramientas/` (fuera de alcance). Si se quiere, otra tarea puede sumar ese chequeo.
  - Empresa y ramal (contrato 7.2.10.2): sin cambiar el registro. Cada recurso viaja con la empresa y el ramal que el módulo leyó de su tabla tras su `exigir`, y se descartan los de otra empresa o fuera de `ramales` antes de leer (`ramales: []` no ve nada). Garantía por contrato del que llama, documentada en `SPEC.md`; no hizo falta ADR.
  - Otra autoridad (Ley 25.326, art. 4 y 5): un `antes`/`despues` con `autoridad` de texto que no es la pedida (o sin `autoridad` en el pedido) sale sin `motivo` ni `solicitante` (`CAMPOS_DEL_PEDIDO_DE_AUTORIDAD`, solo en el primer nivel) y con `depurado: true`. Convención para T1-188: guardar los datos de quien pidió en `solicitante`, en el primer nivel del `despues` de la exportación. La comparación de autoridad es exacta (sin espacios a los lados, con mayúsculas): ante la duda, se recorta.
  - Para revisar (requiere humano): el registro depurado conserva su `huella` (la de la cadena, como pide el criterio). Como el resto del contenido sale, un motivo corto y adivinable sin `solicitante` (por ejemplo «Oficio 12/2026») podría confirmarse probando valores contra la huella. Si se prefiere, se puede omitir la huella de los depurados a costa de no poder contrastarlos con la cadena.
  - Tope: `LIMITES_DEL_HISTORIAL` = 1000 registros por página (por defecto y máximo; se lee uno más para saber si hay `siguiente`) y 1000 recursos por pedido; error `historial-invalido` (422) para un pedido mal formado.
- Verificación: `pnpm verificar` pasa lint, tipos, límites, trazabilidad y 3833 de 3834 tests; el único rojo es `plataforma/db/src/plantilla.test.ts` («crear y borrar una base desde la plantilla tarda menos de 1 s»: 2 a 6,7 s), un test de tiempo de un paquete que esta tarea no toca, con la máquina compartida por muchos agentes (carga 25 a 35). Hay que confirmarlo en CI. Revisión: no hubo herramienta de subagentes en la sesión; se hizo la revisión de código y seguridad con los criterios de `revisor-codigo` y `revisor-seguridad` en la misma sesión (hallazgo a considerar: el de la huella de arriba).
- Revisión de la PR #214 (2026-12-02): corregido el medio «`historialDelModulo` sin control de quién lo arma». `src/historial-usos.test.ts` (REQ-PLA-003) recorre `modulos/*/src` y falla si un módulo usa `historialDelModulo` con otro nombre que el de su carpeta, con una variable, con un alias o como valor; documentado en `SPEC.md`. No es `pnpm limites` (eso es `herramientas/`), pero lo frena `pnpm verificar`. Sin corregir y para la persona que integra: la huella del registro depurado (y el `huellaAnterior` del siguiente) permite confirmar un motivo adivinable; cerrarlo exige cambiar el test «una exportación hecha para otra autoridad sale sin su motivo…» (hoy fija `huella` igual a la de la cadena) o un compromiso con sal (ADR), y el criterio de la tarea pide devolver `huella`.
