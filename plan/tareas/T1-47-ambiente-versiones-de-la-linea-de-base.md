---
id: T1-47
titulo: Ambiente: versiones congeladas de la línea de base, acto de la AC, reloj hasta la TdP y exportación de pasivos
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-46]
requisitos: [REQ-AMB-002, REQ-AMB-003]
requiere_humano: false
---

## Objetivo

Congelar la línea de base en versiones con la huella de su contenido y registrar el acto de la AC que la aprueba u observa, con el reloj que vence en la TdP. La presentación con constancia ante la AC es T1-78.

## Criterio de aceptación

- Congelar crea una versión con la huella de puntos, pasivos y fotos; un cambio posterior crea una versión nueva y conserva la anterior.
- La versión pasa a «aprobada» u «observada» solo al registrar el acto de la AC con su fecha.
- Un reloj vence en la fecha de TdP configurada y avisa antes si no hay versión presentada (tarea programada en `src/worker.ts`).
- El listado de pasivos por línea y ramal se exporta con fotos y coordenadas.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2). Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la versión de la línea de base y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); el alta toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea o un ramal fuera de su alcance. En una edición, `empresa_id` no cambia nunca, y si cambian la línea o el ramal el caso de uso llama también `exigir(usuario, "escribir", …)` sobre la ubicación nueva (test: mover un registro a un ramal fuera del alcance se rechaza). Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la versión de la línea de base.
- Pasa REQ-AMB-002 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-46), con al menos un test que lo nombra en el título.
- Deja REQ-AMB-003 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-78.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.4.1 a 19.4.3; anexo IV 5.5

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): en la edición, `empresa_id` inmutable y la ubicación nueva también pasa por `exigir`.

### Plan (agente, modo autónomo)

1. Dominio puro con tests (`src/dominio/versiones.ts`): JSON canónico y huella SHA-256 del contenido (puntos, pasivos y fotos), reglas del acto de la AC (resultado del catálogo, fecha no anterior al congelamiento ni futura, referencia; una vez por versión) y reloj que vence en la TdP y avisa N días antes. CSV de la exportación (`src/dominio/exportacion.ts`).
2. Migración `0003-versiones-de-la-linea-de-base.sql`: versiones (contenido jsonb inmutable, estado), actos de la AC (uno por versión, inalterables) y avisos del reloj (uno por estado), con `empresa_id`, `linea`, índices, `conservar_hasta`, triggers de DELETE/TRUNCATE y grants a `crm_app`.
3. Casos de uso (`aplicacion/versiones.ts`, `aplicacion/reloj.ts`, `exportarPasivos` en `aplicacion/pasivos.ts`) con `exigir`/`filtroDeAlcance`, auditoría y outbox en la transacción.
4. Rutas, esquemas y OpenAPI; tarea programada con `crearTareasDeAmbiente` en `src/worker.ts`; SPEC.md con los tres eventos nuevos.
5. Tests de integración contra PostgreSQL + PostGIS y MinIO reales.

### Hecho

- `POST /ambiente/linea-de-base/versiones` congela la línea de base de la empresa del usuario en una línea: guarda el contenido en JSON canónico con su huella SHA-256 (verificable con el `contenido` que devuelve `GET /versiones/:id`). Sin cambios devuelve la última versión (200); con cambios crea la siguiente (201) y la anterior queda igual. La base rechaza cambiar lo congelado.
- `POST /ambiente/linea-de-base/versiones/:id/acto-de-la-ac` es la única forma de pasar una versión a `aprobada` u `observada`, con fecha, referencia y `version` (409 si es vieja o si la AC ya se expidió). `GET /versiones` lista sin el contenido, filtrado en SQL.
- `GET /ambiente/linea-de-base/pasivos/exportacion?linea=&ramal=&formato=json|csv`: pasivos con coordenadas WGS84 y POSGAR 07 de inicio y fin y sus fotos (huella, clave, versión, hora y posición); el CSV lleva una fila por foto y neutraliza fórmulas. Tope de 2.000 pasivos (422 para acotar por ramal).
- `crearTareasDeAmbiente({ concesion, avisoDiasAntes })` en `src/worker.ts` devuelve la tarea `ambiente.reloj-de-la-linea-de-base` (cada hora): por empresa y línea con línea de base en curso, sin versión presentada, deja un aviso `por_vencer` (30 días antes por omisión) y otro `vencido` en la TdP, una vez cada uno, auditados y publicados (`ambiente.reloj-de-la-linea-de-base-avisado`).
- Eventos nuevos en SPEC.md: `ambiente.linea-de-base-congelada`, `ambiente.acto-de-la-ac-sobre-la-linea-de-base-registrado` y `ambiente.reloj-de-la-linea-de-base-avisado` (versión 1).
- Autorización: una versión abarca toda la línea, así que `exigir` va sin ramal y un usuario restringido a algunos ramales no la congela ni la ve (`condicionDeAlcance(..., { sinRamal: true })`); la empresa sale del usuario. Tests con otra empresa (no ve nada en listados ni exportación, 404 al leer o registrar el acto), subcontratista de un ramal, una línea fuera del alcance y la CNRT (lee, 403 al escribir). Mover un registro a un ramal fuera del alcance ya lo cubre T1-46 (`http/lineaDeBase.test.ts`); las versiones no cambian de ubicación.
- Tests: `dominio/versiones.test.ts`, `dominio/exportacion.test.ts`, `db/versiones.test.ts`, `http/versiones.test.ts`; `http/plugin.test.ts` suma las rutas nuevas al inventario. REQ-AMB-002 pasa a `hecho`; REQ-AMB-003 queda `en-curso` (lo cierra T1-78).
- Supuestos: (1) el estado `presentada` y `presentada_en` quedan en el esquema para T1-78; hasta entonces el acto de la AC se puede registrar sobre una versión `congelada` (la presentación pudo hacerse fuera del sistema) y, para el reloj, una versión con acto cuenta como presentada a más tardar al final del día del acto. (2) El reloj usa un instante fijo (la TdP), no cuenta días hábiles: por eso no usa `@crm/plazos` (sumarla como dependencia tocaría el lockfile de la raíz). (3) El reloj corre por empresa y línea con algún registro: una empresa restringida a un ramal (subcontratista) también recibe el aviso aunque no pueda congelar toda la línea; quien notifique decide a quién avisar.
- Revisión: la sesión no tiene herramienta de subagentes, así que la revisión de `revision/SKILL.md` la hizo el mismo agente con los criterios de `revisor-codigo` y `revisor-seguridad` (sin hallazgos críticos ni altos; ver la PR).
- Fuera de alcance (otro módulo o archivos de control), hace falta una tarea: registrar `crearTareasDeAmbiente({ concesion })` en `apps/worker/src/registro.ts` con la TdP y el fin de la concesión de la configuración del worker (y la anticipación del aviso), junto con el montaje del plugin en `apps/api` que ya anotó T1-46.
