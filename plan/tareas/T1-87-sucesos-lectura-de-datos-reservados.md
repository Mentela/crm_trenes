---
id: T1-87
titulo: Sucesos: lectura auditada de testigos, víctimas, lesiones y descargos con el rol de datos reservados
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-37, T1-38, T1-39, T1-40, T1-86]
requisitos: [REQ-SUC-007, REQ-SUC-024]
requiere_humano: true
---

## Objetivo

Dar acceso a los datos reservados que guardan T1-25 y T1-29 solo a quien tiene el rol `datos_reservados` de T1-86, con cada lectura auditada. Son datos de salud y de víctimas (Ley 25.326): lo aprueba una persona.

## Criterio de aceptación

- Una ruta por suceso devuelve testigos, víctimas, lesiones, la denuncia, los pedidos de informe y los descargos, y los documentos reservados del expediente (/03, /06, /07; T1-24). Exige el rol `datos_reservados` por nombre (T1-86) y, en el caso de uso, carga el suceso y llama `exigir(usuario, "leer", { tipo: "suceso", id, empresa, linea, ramal })`.
- Cada lectura queda en la auditoría con el usuario, el suceso, los campos leídos (sin su valor) y el motivo, que es obligatorio.
- Pasa REQ-SUC-007 y REQ-SUC-024 a `Estado: hecho` (es la última tarea del grafo que los cubre; antes: T1-19, T1-20, T1-25 y T1-29), con al menos un test que nombra cada uno en el título.
- Test de integración: un concesionario sin el rol, un subcontratista, un operador y la CNRT reciben 403; un usuario con el rol pero de otra empresa o de otro ramal recibe 404.
- La pantalla del detalle (T1-37) muestra un botón «Ver datos reservados» solo a quien tiene el rol. Al usarlo, pide el motivo y muestra los datos sin guardarlos en la caché del cliente (tests de componentes con jsdom).

## Fuentes

- [ADR 0004](../../docs/adr/0004-identidad-oidc-keycloak.md); Ley 25.326 de protección de datos personales
- [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-007, REQ-SUC-024)

## Notas

- Creada por la segunda revisión de la PR #40 (sesión principal): primer id libre de seguimiento. Es una hoja del grafo (regla 9 de T0-30) y va después de todas las tareas automáticas de sucesos.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): cierra REQ-SUC-007 y REQ-SUC-024 y suma los documentos reservados de T1-24.
- Implementada (agente autónomo, PR de `tarea/T1-87`). Plan seguido, en TDD:
  1. Dominio puro `modulos/sucesos/src/dominio/datosReservados.ts`: `validarMotivoDeLectura` (obligatorio, sin espacios de los bordes, hasta 500; 422 `motivo-obligatorio`) y `camposLeidos`, que nombra los campos que salieron (`personas.nombre`, `documentos.denuncia`, `pedidosDeInforme.agente.legajo`, `descargos.contenido`…) sin ningún valor.
  2. Caso de uso `aplicacion/datosReservados.ts` (`leerDatosReservados`): exige `tieneRol(usuario, "datos_reservados")` y `rolPermite(usuario, "leer")` (403), el motivo (422) y, en la transacción, carga el suceso con `sucesoAutorizado`, que llama `exigir(usuario, "leer", { tipo, id, empresa, linea, ramal })` (404 fuera de alcance). Lee `personas_del_suceso`, todas las versiones del /03 y de la denuncia, `pedidos_de_informe_reservados` y `descargos_reservados`, y audita `leer` sobre `sucesos.datos-reservados/<sucesoId>` con `{ sucesoId, motivo, campos }` en la misma transacción.
  3. Ruta `POST /sucesos/:id/datos-reservados/lecturas` (`http/datosReservados.ts`) con `config.permiso: { rol: "datos_reservados", accion: "leer", recurso: "sucesos.datos-reservados" }`, esquemas en `http/esquemasDeDatosReservados.ts` y `cache-control: no-store`.
  4. Pantalla: en el panel «Datos reservados» del detalle (T1-37), `web/LecturaReservada.tsx` muestra «Ver datos reservados» solo con el rol, pide el motivo y muestra personas, documentos (versión vigente y motivo de la corrección) y pedidos con su descargo. La lectura va por `POST` directo con `cache: "no-store"`, fuera de TanStack Query: lo leído vive en el estado del componente y se va al ocultarlo. `montar` de `pruebas.test-utils.tsx` ahora devuelve también el `QueryClient`, para que el test compruebe que nada quedó en la caché.
- Tests: `dominio/datosReservados.test.ts`, `http/datosReservados.test.ts` (contra PostgreSQL real: contenido devuelto, auditoría sin valores, motivo obligatorio, 403 al concesionario sin el rol, subcontratista, operador, CNRT y a quien tiene solo el rol reservado; 404 con el rol en otra empresa, en otro ramal o con un id inexistente; OpenAPI) y cinco tests de componentes nuevos en `web/DetalleDelSuceso.test.tsx`. `http/plugin.test.ts` suma la ruta nueva a la lista exhaustiva de rutas con su permiso.
- REQ-SUC-007 y REQ-SUC-024 pasan a `Estado: hecho`.
- Se actualizaron la SPEC del módulo y los comentarios que decían que ninguna ruta leía esas tablas; `docs/arquitectura.md` suma el patrón de pantalla que muestra datos reservados sin cachearlos.
- Pendiente fuera del alcance de la tarea (otro paquete): el journey e2e de Playwright del botón a 375 y 1280 px va en `apps/web/e2e/sucesos.spec.ts` y en su API falsa `apps/web/e2e/api-sucesos-falsa.ts`, que esta tarea no puede tocar (un solo módulo por tarea). Conviene abrir una tarea de la web para cubrirlo; la suite e2e existente se corrió sin cambios.
- La revisión de `delta4c-dev:revision` se hizo en esta misma sesión leyendo los roles de `revisor-codigo`, `revisor-seguridad` y `revisor-ui`: la sesión no tenía herramienta para lanzar subagentes. Hallazgo corregido: los estados vacíos de `EstadoVacio` (h3 con ícono) rompían la jerarquía de títulos dentro de las secciones h4 de lo leído; pasaron a notas de texto.
- Decisión menor, sin ADR: la respuesta incluye la huella SHA-256 de cada versión, pedido y descargo, porque quien tiene el rol ya ve el dato; la auditoría nunca la guarda. Los archivos adjuntos a una versión (`archivo_clave`) no se devuelven: no hay todavía una ruta para bajarlos.
- Verificación: `pnpm verificar` en verde (lint, tipos, `límites: ok (23 paquetes)`, `trazabilidad: ok (277 requisitos, 89 hechos, 100 con test)` y `Test Files 395 passed (395)` · `Tests 3843 passed (3843)`). En las corridas anteriores fallaron cosas ajenas: un reinicio del PostgreSQL compartido y los tests de tiempo de `plataforma/db` con la máquina cargada. e2e completo: 143 de 148, y los 5 que fallaron (ambiente, bienes, red, cuenta y el alta del aviso, ninguno tocado acá) pasaron al repetirlos (51 de 52, y `cuenta.spec.ts` solo, 20 de 20).
- Corregido en la revisión de la PR #219 (hallazgo confirmado por dos refutadores): lo leído de un suceso quedaba en pantalla bajo el encabezado de otro al navegar entre detalles con el destino en la caché, porque el router no vuelve a montar la página al cambiar `$id`. `DetalleDelSuceso.tsx` monta `<LecturaReservada key={ruta}>` y `LecturaReservada.tsx` descarta una respuesta que llega después de desmontarse. Dos tests de componentes nuevos con REQ-SUC-024 en `web/DetalleDelSuceso.test.tsx` (pasar a otro suceso en caché después de leer, y la respuesta tardía) que fallaban antes de la corrección.
