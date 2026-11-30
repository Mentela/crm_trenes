# 0013. Cargos firmantes de los documentos del suceso como roles funcionales

Estado: Aceptada (opción A) · Fecha: 2026-11-27 · Aceptada: 2026-11-28 · Decide: Lorenzo · Origen: revisión de la PR #86 (T1-24)

## Contexto

Los documentos del expediente del suceso llevan firmas por cargo (SO-PE-001 V.1.6 a V.1.10, V.2.5, V.3.7 y V.5): el informe sectorial /02 lo firman el Jefe de Vía y Obras, el de Transporte, el de Mecánica y el de UP; la planilla /04, el Jefe de UP; el informe /05, el Referente de Seguridad Operacional; el acta conjunta y el informe conjunto final, el responsable del concesionario y el del operador ferroviario (SO-001 IV.4.5; convenios con SOFSE del anexo 4 de los PBCP). Son firmas con efecto legal: el expediente se presenta a Seguridad Operacional y a la Autoridad de Control.

La revisión de la PR #86 encontró que la firma solo comprobaba que el cargo declarado fuera uno de los que pide el formulario: cualquier usuario con escritura sobre el suceso firmaba con cualquier cargo, incluido el del operador, y una sola persona completaba el acta conjunta o las cuatro firmas del /02.

T1-24 corrigió, dentro de `modulos/sucesos`, lo que no necesita decisiones nuevas (`validarQuienFirma` de `modulos/sucesos/src/dominio/expediente.ts` y la migración `0007-firmas-atadas-a-quien-firma.sql`):

- El expediente registra la empresa operadora. El cargo `operador` lo firma solo un usuario con rol `operador` de esa empresa, que lee y firma los documentos que llevan su firma (el acta conjunta y el informe conjunto final) con su alcance de línea y ramal, y nada más del suceso.
- Los demás cargos los firma solo un usuario con rol `concesionario` de la empresa del suceso: ni el operador, ni un subcontratista, ni otra empresa.
- Una misma persona no firma dos cargos de la misma versión (`unique (version_id, firmado_por)`).

Queda sin resolver que **cada cargo lo firme quien lo ocupa**. Hoy cuatro usuarios cualesquiera del concesionario pueden firmar como los cuatro jefes del /02, y cualquiera de ellos como «responsable del concesionario» del acta conjunta. `@crm/identidad` (ADR 0004) solo conoce los roles de base (`concesionario`, `subcontratista`, `operador`, `cnrt`) y el alcance por empresa, línea y ramal; «los roles funcionales de cada módulo se suman cuando el módulo los necesite» (`plataforma/identidad/src/permisos.ts`), y sumarlos es tocar `plataforma/identidad` y el realm, que aprueba una persona.

## Opciones consideradas

| Opción | A favor | En contra | Costo de operar |
| --- | --- | --- | --- |
| A. Roles funcionales en Keycloak (`jefe_via_y_obras`, `jefe_transporte`, `jefe_mecanica`, `jefe_up`, `referente_so`, `responsable_concesionario`, `responsable_operador`), leídos por `@crm/identidad` como una lista aparte de los roles de base (`usuario.cargos`), y `validarQuienFirma` exige que el usuario tenga el cargo que firma | La firma queda atada a la persona que ocupa el cargo; la asignación la administra el directorio del cliente, con su auditoría; se reusa para otros módulos (STC, boletines) | Un cambio en `plataforma/identidad`, el verificador y el realm; quien administra el directorio tiene que mantener los cargos (reemplazos, interinos) | Bajo: la asignación de cargos en el directorio |
| B. Padrón de cargos en el módulo (tabla `sucesos.cargos` con usuario, cargo, empresa, línea o ramal y vigencia), administrado desde el CRM | Sin tocar la identidad; vigencias e interinos con historia | Un padrón de personal duplicado del directorio; hace falta un rol que lo administre (T1-86) y su propia auditoría; cada módulo que firme repetiría el padrón | Medio: otro padrón que mantener al día |
| C. Quedarse con lo de T1-24 (empresa y rol de base, una persona por cargo) | Ya está hecho | Un usuario del concesionario puede firmar un cargo que no ocupa; la firma no prueba quién era el responsable | — |

## Decisión

**Opción A**, aceptada por Lorenzo el 2026-11-28. Se implementa en T1-90 (`plataforma/identidad`) y T1-91 (`modulos/sucesos`), con el cargo como atributo del token separado de los roles de base (un cargo no da acciones ni alcance: solo habilita a firmar por él), y con el alcance de línea o ramal del cargo cuando corresponda (un Jefe de Vía y Obras de una línea no firma por otra).

## Consecuencias (si se elige A)

- Una tarea de `plataforma/identidad` (`requiere_humano`): `Usuario.cargos`, su lectura en el verificador, el realm de desarrollo con los cargos y el emisor de tokens de prueba.
- Una tarea de `modulos/sucesos` que dependa de ella: `validarQuienFirma` exige el cargo además de la empresa y el rol de base; los tests de firma usan usuarios con su cargo.
- Hasta entonces rige lo de T1-24 (opción C), que ya impide que el concesionario firme por el operador y que una sola persona complete un documento con varias firmas.
- Cuándo revisar: si el cliente no administra los cargos en su directorio, o si otro módulo (STC, boletines de vía) necesita firmas por cargo con vigencias e interinos que el directorio no expresa.
