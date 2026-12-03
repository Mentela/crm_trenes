---
id: T1-75
titulo: Sucesos: exportación del expediente para una autoridad y del módulo completo con huellas
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-37, T1-38, T1-39, T1-40, T1-56, T1-86]
requisitos: [REQ-SUC-016, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

Exportar el expediente de un suceso para la JST u otra autoridad y todo el módulo en formato abierto (con `@crm/db`, T1-56). Entrega datos personales reservados a una autoridad: la aprueba una persona.

## Criterio de aceptación

- La exportación de un expediente incluye documentos, evidencias con huella, comunicaciones e historial de auditoría (el historial, en T1-188: ver Notas); incluye datos reservados solo si quien la pide tiene el rol `datos_reservados` (T1-86, con `tieneRol`) y registra la autoridad y el motivo, y queda auditada; test: sin el rol, 403 aunque registre motivo. El historial de auditoría que se exporta no contiene valores reservados (la auditoría de lo reservado guarda solo el id o una huella HMAC que no se exporta).
- La exportación completa del módulo incluye sucesos, expedientes, evidencias y registros emitidos con huellas verificables.
- La exportación de un expediente carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de armarla; la del módulo filtra por el alcance de quien la pide (`filtroDeAlcance` en SQL) y no incluye datos reservados (opción por omisión de T1-56). Test con datos de dos empresas y dos ramales: un usuario de una no recibe nada de la otra ni del otro ramal, **tampoco en las tablas hijas** (filtradas por su camino hasta la tabla raíz, con el filtro obligatorio de T1-56, armado con `condicionDeAlcance`).
- Pasa REQ-SUC-016 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-21, T1-23), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-017 a `Estado: hecho`, con al menos un test que lo nombra en el título (queda `en-curso` hasta que T1-188 sume el historial: ver Notas).

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- Técnico 8.4.1.1 y 8.4.2; contrato 7.6.4.2 y 7.6.5.2; Ley 25.326

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): filtro por alcance también en las tablas hijas.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): datos reservados solo con el rol de T1-86 y sin valores reservados en el historial.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): el historial exportado no lleva huellas reversibles de lo reservado.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): usa `condicionDeAlcance` de T1-56.
- Implementada (agente autónomo). Plan seguido: (1) dominio puro del historial exportable con su test; (2) casos de uso `exportarSucesos` y `exportarExpedienteParaAutoridad` en `aplicacion/exportacion.ts` con `filtrosDeSucesos` (un filtro por tabla con `condicionDeAlcance`: el suceso raíz con empresa, línea y ramal; las hijas por `suceso_id` con `camino`; los registros del PRE por línea, con ramal si lo tienen; las versiones y firmas de documentos reservados, fuera salvo con el rol); (3) rutas `GET /sucesos/exportacion` y `POST /sucesos/:id/exportacion` en `http/exportacion.ts`; (4) test de integración con dos empresas y dos ramales `http/exportacion.test.ts`.
- La exportación del expediente carga el suceso con `sucesoAutorizado` (llama `exigir` con `{ tipo: "Suceso", id, empresa, linea, ramal }`, 404 fuera de alcance) dentro de una transacción REPEATABLE READ de solo lectura, donde también leía el historial de auditoría (quitado en la revisión de la PR #199) y exporta con `exportarEsquema` (una sola foto). Autoridad y motivo son obligatorios siempre (400 si faltan, 422 si vienen en blanco); `incluirReservados` exige `tieneRol(usuario, "datos_reservados")` y `rolPermite(usuario, "leer")` antes de leer nada (403 aunque registre motivo). Se audita `exportar` sobre `sucesos.suceso/<id>` con autoridad, motivo, huellas de cada tabla y del historial; nunca valores. La respuesta lleva `cache-control: no-store`.
- (Reemplazado por el punto 1 de la revisión de la PR #199, más abajo: ya no se lee `auditoria.registro` ni sale el historial.) Historial: `auditoria.registro` (crm_app tiene SELECT, ADR 0011) filtrado por los recursos del suceso y de cada fila suya (mapa tabla → recurso en `HIJAS_DEL_SUCESO`). `dominio/exportacion.ts` recorta lo reservado (recursos persona, pedido-de-informe y descargo, o valores con `reservado: true`) a ids, horas y campos que no identifican, sin huellas; el registro recortado sale con `depurado: true`. El historial va en `historial_de_auditoria.json` con su huella en la respuesta y en la auditoría (no en `manifiesto.json`, que arma @crm/db).
- `entorno.test-utils.ts` suma la opción `empresaConcesionaria` para probar el rol `datos_reservados` (sin ella el verificador rechaza todo rol reservado). `http/plugin.test.ts` suma las dos rutas nuevas a su inventario.
- Riesgo a revisar por una persona (`requiere_humano`): las tablas no reservadas pueden llevar texto libre con datos personales (por ejemplo, `comunicaciones_del_suceso.texto` o `avisos_del_suceso`); hoy salen en la exportación general porque la migración no las marca `reservado`. Si hace falta excluirlas, es otra tarea (migración con el comentario).
- Verificación: `pnpm verificar` en verde (ver la PR).
- Corregido en la revisión de la PR #199: sin el rol de datos reservados, ninguna exportación llevaba el contenido de los documentos no reservados (la migración 0006 marca `versiones_de_documento.contenido` como `reservado` para toda la columna y @crm/db no distingue filas). Ahora las dos exportaciones escriben en la misma foto `contenidos_de_documentos.json` con el contenido de las versiones que deja pasar el filtro por fila de `versiones_de_documento` (documentos no reservados; con el rol, todos), con su huella en la respuesta y en la auditoría. Test: `http/exportacionDeDocumentos.test.ts` (REQ-SUC-016 y REQ-SUC-017). `docs/arquitectura.md` ya no propone como ejemplo la lectura directa de `auditoria.registro`.
- Revisión de la PR #199 (sesión de revisión 2026-12-01, decidido por la regla de delegación de Lorenzo):
  1. Sale la lectura de `auditoria.registro` con SQL desde `modulos/sucesos` (CLAUDE.md: nunca tablas de otro esquema). La exportación del expediente va sin `historial_de_auditoria.json` por ahora; se quitaron `historialDelSuceso`, `historialExportable` y su test de dominio. El historial lo suma **T1-188** (sucesos, humana; depende de T1-75 y de **T1-187**, `historialDeRecursos(tipo, ids, empresa)` en `plataforma/auditoria`, filtrada por empresa y ramal y sin los motivos de exportaciones de otras autoridades). Sin ADR: la regla ya está en CLAUDE.md.
  2. Evidencias: el expediente para la autoridad (`POST /sucesos/:id/exportacion`) lleva el archivo de cada evidencia (leído del almacén, comparado con la huella registrada; 409 si no coincide, 503 si hay evidencias y no hay almacén), en base64 en la respuesta; la exportación general (`GET /sucesos/exportacion`) lleva solo la fila con su huella.
  3. `manifiesto.json` suma `archivos`: todos los archivos del paquete con su huella (tablas, `contenidos_de_documentos.json` y evidencias); `tablas` queda como lo escribe @crm/db, que es lo que recalcula `verificarExportacion`.
  4. Ley 25.326: en la exportación general, el asunto y el texto de las comunicaciones y el destinatario de los avisos (`TEXTOS_LIBRES` en `dominio/exportacion.ts`) salen como «[reservado]» sin el rol `datos_reservados`; con el rol, completos (la respuesta y la auditoría dicen `textosLibres`). En el expediente para la autoridad salen completos. Con esto queda atendido el riesgo anotado arriba sobre los textos libres.
  5. Tests de aislamiento por empresa y ramal también en los contenidos de los documentos, el manifiesto y los archivos de las evidencias (`http/exportacion.test.ts`). `GET /sucesos/exportacion` responde con `cache-control: no-store` y corre de a una por proceso (429 con `retry-after` si hay otra en curso). (Actualizada en la revisión del 2026-12-01: se quitó «así que no hace falta T1-189»; lo pendiente de la exportación general, como las huellas de los textos reservados, lo sigue T1-189.)
  6. Seguridad (revisión del 2026-12-01): `POST /sucesos/:id/exportacion` pedía solo «leer», así que un subcontratista, un operador o la CNRT armaban el expediente con las evidencias en base64. Ahora el caso de uso exige, después de cargar el suceso (404 fuera de alcance), un usuario `concesionario` de la empresa del suceso (`exigirConcesionarioDelSuceso`, 403; contrato 7.6.4.2 y técnico 8.4.2), como la validación de la difusión en `aplicacion/avisos.ts`. La CNRT pide el expediente por su vía. Test: `http/exportacion.test.ts` (REQ-SUC-017: 403 para operador, subcontratista, CNRT y concesionario de otra empresa, sin auditar nada; 200 para el concesionario). El test de aislamiento por ramal usa un concesionario de un solo ramal en lugar del subcontratista.
  - REQ-SUC-017 vuelve a `Estado: en-curso`: su criterio pide el historial de auditoría, que llega con T1-188 (que lo pasa a `hecho`). REQ-SUC-016 sigue `hecho`.
