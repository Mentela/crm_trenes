---
id: T1-29
titulo: Sucesos: evidencias con huella y verificación, denuncia y datos personales reservados auditados
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-24]
requisitos: [REQ-SUC-010, REQ-SUC-024]
requiere_humano: false
---

## Objetivo

Preservar las evidencias del suceso en `@crm/archivos` con su huella y verificarlas, y guardar la denuncia, los testigos, las víctimas y las lesiones como datos reservados con cada consulta auditada (Ley 25.326).

## Criterio de aceptación

- Cada evidencia se guarda con huella SHA-256, autor, hora de carga y hora de captura; un intento de reemplazarla o borrarla falla.
- La verificación del expediente recalcula las huellas y detecta una evidencia alterada.
- Un suceso con terceros no se presenta sin la denuncia o exposición civil; la denuncia y los datos de testigos, víctimas y lesiones son reservados. Se pueden cargar, pero **ninguna ruta de esta tarea los devuelve** a ningún rol (tampoco al concesionario): viven en tablas propias marcadas `reservado` en la migración (T1-56 las deja fuera de las exportaciones) y las rutas de consulta y los listados no las leen. Test: un concesionario, un subcontratista, un operador y la CNRT dentro del alcance no reciben esos campos por ninguna ruta. Su lectura auditada con el rol de datos reservados es T1-87. La auditoría de lo reservado guarda solo el id del registro, o una huella HMAC con una clave del servidor que nunca se exporta; nunca el valor ni un SHA-256 simple de un dato chico (un DNI o un nombre se recuperan probando candidatos). El SHA-256 simple queda para los archivos. Test que lee la fila de `auditoria.registro` y no encuentra ni el dato ni su SHA-256. Una ruta devuelve, por suceso, solo cuántos testigos, víctimas y lesiones hay (la usa T1-37).
- Toda ruta que cuelga de un suceso (por su id o por el id de una evidencia) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al leer o agregar una evidencia o los datos reservados de ese suceso, y no ven nada de ese suceso en los listados.
- Pasa REQ-SUC-010 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-SUC-024 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-87 (la lectura por roles autorizados).

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- `plataforma/archivos` y `plataforma/auditoria`
- Técnico 8.3.4; SO-001 IV.2 y IV.3.1.2; reglamento operativo arts. 400 a 406

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): los datos reservados no salen por ninguna ruta automática; su lectura queda en T1-87, que depende del rol de T1-86 (el modelo de identidad no puede expresar hoy «roles autorizados»).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): la denuncia también es reservada, la auditoría no copia el valor, ruta de conteos para T1-37 y REQ-SUC-024 lo cierra T1-87.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): la auditoría de lo reservado no guarda un SHA-256 simple del valor (reversible por fuerza bruta).

### Plan (T1-29, sesión autónoma)

1. Migración `0011-evidencias-y-personas.sql`: `personas_del_suceso` suma `domicilio` y los roles `conductor_vehiculo` y `socorrista` (SO-PE-001 V.3.3.5 a V.3.3.8; reglamento operativo arts. 403 y 406). Las evidencias ya tienen su tabla inalterable (0003).
2. Dominio puro `dominio/evidencias.ts` (hora de captura no futura, autor como identificador) y `dominio/personas.ts` (identifica a alguien, roles), con sus tests.
3. Casos de uso `aplicacion/evidencias.ts`: `registrarEvidencia` (autoriza, sube a `@crm/archivos` antes de la transacción, guarda clave, versión, huella, autor, captura y carga, audita y publica `sucesos.evidencia-registrada`), `evidenciasDelSuceso`, `leerEvidencia` (por el id de la evidencia carga el suceso y llama `exigir`) y `verificarExpediente` (recalcula la huella de cada evidencia leyendo el almacén y la de cada versión de documento; audita la verificación con ids y estados).
4. Casos de uso `aplicacion/personas.ts`: `registrarPersona` (solo escribe la tabla reservada; la auditoría guarda el id, nunca el valor ni su SHA-256; publica `sucesos.persona-registrada` sin datos personales) y `cantidadDePersonas` (testigos, víctimas y lesiones; la usa T1-37).
5. Rutas en `http/evidencias.ts` con sus esquemas; `almacen` entra como dependencia opcional del plugin (sin él, las rutas de evidencias responden 503).
6. Tests de integración `http/evidencias.test.ts` contra PostgreSQL y MinIO reales: huella y horas, reemplazo y borrado rechazados (rutas, base como `crm_app` y almacén), verificación que detecta una evidencia y un documento alterados, denuncia exigida y reservada, cuatro roles sin datos reservados por ninguna ruta, auditoría sin el dato ni su SHA-256, conteos, 404 para otra empresa y otro ramal.

### Hecho (T1-29)

- Migración `modulos/sucesos/db/migraciones/0011-evidencias-y-personas.sql`; reglas en `src/dominio/evidencias.ts` y `src/dominio/personas.ts`; casos de uso en `src/aplicacion/evidencias.ts` y `src/aplicacion/personas.ts`; rutas en `src/http/evidencias.ts` (`GET /sucesos/evidencias`, `GET` y `POST /sucesos/:id/evidencias`, `GET /sucesos/evidencias/:id`, `POST /sucesos/:id/expediente/verificacion`, `POST /sucesos/:id/personas`, `GET /sucesos/:id/personas/cantidad`); eventos `sucesos.evidencia-registrada` y `sucesos.persona-registrada` en `contratos.ts` y `SPEC.md`.
- La denuncia ya era un documento reservado del expediente (T1-24) y la presentación ya la exigía con terceros; acá se prueba con REQ-SUC-024 junto con las personas.
- La auditoría de lo reservado guarda solo el id y el rol (no hace falta una huella HMAC del valor). La verificación audita cantidades y los ids de lo que no está íntegro, para no crecer con el expediente.
- Tests: `src/http/evidencias.test.ts` (PostgreSQL y MinIO reales, `prepararEntorno({ conAlmacen: true })`), `src/dominio/evidencias.test.ts` y `src/dominio/personas.test.ts`. REQ-SUC-010 pasa a hecho; REQ-SUC-024 sigue en curso (lo cierra T1-87).
- Pendiente fuera del módulo: `apps/api/src/registro.ts` todavía no pasa `almacen` a `crearPluginDeSucesos` (hoy solo `db`, `concesion` y `consultasDeRed`). Hasta que una tarea de `apps/api` lo sume, la carga de evidencias y la verificación responden 503 en la API real. Hay que abrir esa tarea.
- Fuera del alcance pedido, en el mismo módulo: la comparación de datos reservados de los avisos (`aplicacion/avisos.ts`, REQ-SUC-025) suma el domicilio nuevo.
- La revisión se hizo en esta sesión siguiendo los roles de revisor de código y de seguridad del plugin: no había herramienta para lanzar subagentes. Se corrigió que la auditoría de la verificación enumeraba todas las evidencias (crecería sin tope).
