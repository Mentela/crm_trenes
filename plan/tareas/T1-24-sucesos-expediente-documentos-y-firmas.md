---
id: T1-24
titulo: Sucesos: expediente con documentos, firmas, versiones y acta conjunta, reloj de 5 días hábiles y completitud
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-22, T1-23]
requisitos: [REQ-SUC-008, REQ-SUC-011]
requiere_humano: true
---

## Objetivo

Casos de uso y rutas del expediente: cargar documentos de los formularios del SO-PE-001, firmarlos, versionarlos y presentar el expediente solo cuando está completo, con el reloj de 5 días hábiles.

## Criterio de aceptación

- El reloj del expediente vence al final del quinto día hábil posterior al suceso, sin feriados nacionales, y se cumple al presentarlo.
- No se presenta si falta un documento o una firma de los que pide el tipo de suceso (dominio de T1-20); con operador, el acta conjunta con una sola firma queda pendiente y bloquea la presentación.
- Cada documento y firma se audita y publica su evento; rutas con `config.permiso` y OpenAPI.
- Los documentos con datos personales reservados (informe /03 con testigos y víctimas, pedido de informe /06, descargo /07 y la denuncia o exposición civil) se guardan marcados `reservado`. No salen en los listados ni en la descarga del expediente, ni por ninguna otra ruta de esta tarea. El expediente muestra solo que existen, que alcanza para la completitud. Su lectura es T1-87. Test: un subcontratista y la CNRT dentro del alcance no obtienen esos archivos por ninguna ruta del módulo. La auditoría de lo reservado guarda solo el id del registro, o una huella HMAC con una clave del servidor que nunca se exporta; nunca el valor ni un SHA-256 simple de un dato chico (un DNI o un nombre se recuperan probando candidatos). El SHA-256 simple queda para los archivos. Test que lee la fila de `auditoria.registro` y no encuentra ni el dato ni su SHA-256.
- Toda ruta que cuelga de un suceso (por su id o por el id de un documento o una firma) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al leer el expediente o agregarle un documento o una firma, y no ven nada de ese suceso en los listados.
- Pasa REQ-SUC-008 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19, T1-20), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-011 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-20), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/expediente.ts
- Técnico 8.3.2 y 8.3.3; SO-PE-001 V.1.6 a V.1.11 y V.5

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): los documentos /03, /06, /07 y la denuncia son reservados (hallazgo: los datos reservados también vivían en documentos del expediente).
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): la auditoría de lo reservado no guarda un SHA-256 simple del valor (reversible por fuerza bruta).
- Plan (T1-24, modo autónomo): 1) tests de integración de cada criterio en `src/http/expediente.test.ts` (REQ-SUC-008 y REQ-SUC-011 en el título) y de dominio en `src/dominio/expediente.test.ts`; 2) migración `0006-expediente-documentos-y-firmas.sql` con sus tests en `src/db/expediente.test.ts`; 3) reglas puras (`DOCUMENTOS_RESERVADOS`, `validarFirmante`); 4) casos de uso en `src/aplicacion/expediente.ts`; 5) rutas en `src/http/expediente.ts` con esquemas en `src/http/esquemasDelExpediente.ts`; 6) eventos en `contratos.ts` y `SPEC.md`; 7) `pnpm verificar` y revisión.
- Hecho:
  - Datos (`0006`): el expediente guarda `con_operador`, `con_danos`, `paso_a_nivel` (lo que `SucesoParaExpediente` necesita y el alta no registra) y `version`; una vez presentado la base no deja cambiarlo (`expediente_presentado_inmutable`, solo se extiende `conservar_hasta`). `documentos_del_suceso.reservado` lo pone la base con un trigger según el tipo (informe /03 y denuncia) y un check lo amarra al tipo; comentario `reservado` en la columna y en `versiones_de_documento.contenido` para la exportación (T1-56).
  - Rutas (`config.permiso` `sucesos.expediente`, OpenAPI y errores RFC 9457): `GET /sucesos/expedientes`, `POST|GET|PATCH /sucesos/:id/expediente`, `POST /sucesos/:id/expediente/documentos`, `POST /sucesos/:id/expediente/presentar`, `GET /sucesos/documentos/:id`, `POST /sucesos/documentos/:id/versiones`, `POST /sucesos/documentos/:id/firmas` y `GET /sucesos/firmas/:id`. Cada caso de uso carga el suceso (directo o a través del documento o la firma) y llama `exigir`; el listado filtra con `condicionDe` (`filtroDeAlcance`) en SQL.
  - Reloj: el de clave `expediente` en `relojes_del_suceso` (5 días hábiles administrativos desde el suceso, ya abierto por el alta de T1-22) se muestra en el expediente y se cumple al presentar. Presentar exige `validarExpediente` (422 con todos los faltantes) y la `version` del expediente; una sola vez.
  - Firmas: solo el cargo que el formulario pide (`validarFirmante`, 422), una por cargo y versión (409), sobre la versión que se leyó (409 si ya no es la vigente; la carrera la resuelve el trigger de T1-23 y se responde 409). Las firmas de una versión anterior no cierran la vigente.
  - Reservados: el /03 y la denuncia se ven como existentes (tipo, versión, firmas) y cuentan para la completitud; `contenido`, `huella` y `motivo` salen en null por todas las rutas y para todos los roles. Auditoría y eventos guardan solo ids (tampoco la huella SHA-256 del contenido).
  - Eventos nuevos: `sucesos.expediente-abierto`, `-actualizado`, `-presentado`, `sucesos.documento-registrado`, `-corregido` y `-firmado` (en `SPEC.md`).
  - `src/http/plugin.test.ts` enumera todas las rutas del plugin: se le sumaron las diez nuevas (no se aflojó nada).
  - REQ-SUC-008 y REQ-SUC-011 pasan a `hecho`.
- Decisiones: el expediente se abre explícitamente (`POST`) con los datos de operador, daños y paso a nivel, porque el alta del suceso no los registra; sin expediente abierto, cargar un documento responde 409. Después de presentado se pueden seguir agregando o corrigiendo documentos (los del cierre, T1-32), porque las versiones conservan lo que había al presentar.
- Fuera de alcance: el pedido de informe /06 y el descargo /07 viven en sus tablas reservadas de T1-25, no en `documentos_del_suceso`. No hay archivos adjuntos a las versiones en esta tarea (`archivo_clave` queda sin uso; el módulo no depende de `@crm/archivos`). La demo `C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/expediente.ts` no está disponible en este entorno. Sin pantallas (las hace T1-37), así que no hay e2e.
- Revisión: la sesión no tenía herramienta para lanzar subagentes; se hizo la revisión con los roles de `revisor-codigo` y `revisor-seguridad` en esta misma sesión (ver la PR).
- Corrección por la revisión de la PR #86 (firmas sin atar a quien firma): el expediente registra `empresaOperadora` (migración `0007-firmas-atadas-a-quien-firma.sql`; distinta de la del suceso, y no cambia después de que firmó el operador). `validarQuienFirma` (dominio): el cargo `operador` lo firma solo un usuario con rol `operador` de esa empresa (422 si no está registrada, 403 si firma otro); los demás cargos, solo un usuario con rol `concesionario` de la empresa del suceso (403 para el operador, un subcontratista u otra empresa). El usuario de la empresa operadora llega solo a los documentos que llevan su firma (leer y firmar el acta conjunta y el informe conjunto final, con su alcance de línea y ramal); el resto del suceso le responde 404. Una misma persona no firma dos cargos de la misma versión (409; `unique (version_id, firmado_por)`). Los tests de `http/expediente.test.ts` que firmaban el acta conjunta y los cuatro cargos del /02 con un solo usuario del concesionario reproducían el defecto: ahora firma el operador con su usuario y cada jefe con el suyo, y se suman los tests de suplantación (403), de acceso del operador y de dos cargos por persona (409).
- Queda para una decisión: que cada cargo lo firme quien lo ocupa (los cuatro jefes del /02, el responsable del concesionario) pide roles funcionales en `@crm/identidad`. ADR 0013 (Propuesta). Las firmas tienen efecto legal: la PR la aprueba una persona.
- Corrección por la segunda revisión de la PR #86 (acta conjunta salteable con un PATCH): `editarExpediente` llama `validarCambioDelExpediente` (dominio). Con la empresa operadora registrada no se quita `conOperador` ni se borra la empresa (409), sin operador no se registra una empresa operadora (422, también al abrir), y un cambio de `conOperador`, `conDanos` o `pasoANivel` que deja de exigir un documento ya cargado responde 409. Los tipos cargados se leen con el expediente bloqueado (el alta de documentos toma FOR SHARE). Deshacer esos datos (quién y cómo) queda para una decisión. `requiere_humano: true`: las firmas tienen efecto legal y el ADR 0013 sigue en Propuesta; la PR la aprueba una persona.
- Corrección por la tercera revisión de la PR #86 (REQ-SUC-008 salteable por la ruta del suceso): `editarSuceso` (`PATCH /sucesos/:id`), si el suceso tiene expediente, lo bloquea (FOR UPDATE), lee los tipos cargados y llama `validarCambioDelExpediente` con la clasificación de antes y la nueva (`clase`, `categoria`, `subtipo`, `conTerceros`): una reclasificación que deja de exigir un documento ya cargado responde 409, también con el expediente presentado. Test http «REQ-SUC-008: reclasificar el suceso tampoco deja de exigir un documento ya cargado». Queda para una decisión si un suceso con el expediente ya presentado se puede reclasificar (por ejemplo, si pasa a exigir documentos nuevos).
