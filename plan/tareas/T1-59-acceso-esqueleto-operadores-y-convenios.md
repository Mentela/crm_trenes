---
id: T1-59
titulo: Acceso: esqueleto y SPEC.md, operadores del RNOF, solicitudes y convenios con reloj de 60 días
etapa: 1
modulo: modulos/acceso
estado: hecha
depende: []
requisitos: [REQ-ACC-001, REQ-ACC-005]
requiere_humano: false
---

## Objetivo

Crear `modulos/acceso` con los operadores, sus solicitudes de acceso y los convenios de circulación. El procedimiento y el convenio modelo versionados, con efecto ante la AR, son T1-80.

## Criterio de aceptación

- Crea `modulos/acceso` con `package.json` (`@crm/acceso`, script `typecheck`), `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db` y `src/contratos.ts`. El `SPEC.md` lista los eventos que publica el módulo con su nombre, versión y forma (los suscriptores de otros módulos los validan por nombre con su propio esquema, ADR 0009 §3).
- Exporta desde `src/http/index.ts` una fábrica que devuelve el plugin de Fastify del módulo (sin rutas todavía o con las de esta tarea) y desde `src/worker.ts` las listas `suscriptores` y `tareas` (vacías si todavía no hay), para que `apps/api` y `apps/worker` lo monten una sola vez y las tareas siguientes solo sumen.
- La migración del esquema rechaza el DELETE en las tablas de registros (trigger) y cada registro lleva su fecha de conservación cuando el requisito la pide.
- Cada tabla de negocio lleva `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice (`docs/arquitectura.md`, multiempresa; contrato 7.2.10.2).
- El alta de un operador exige inscripción en el RNOF con fecha y constancia y la marca de vinculación con su causa; cada cambio de la marca queda auditado con vigencia y fundamento.
- Una solicitud de un operador sin inscripción vigente se recibe pero no se aprueba, y el rechazo cita el motivo.
- Aprobar una solicitud abre un reloj de 60 días corridos que se cumple al registrar el convenio firmado por las dos partes; el convenio no se registra sin las cláusulas de acceso, seguridad y mantenimiento, peaje y resolución de conflictos ni sin la versión del modelo que usa (como dato); firmado en la transición, rige desde la TdP.
- Rutas con `config.permiso` y OpenAPI. Cada operador, solicitud y convenio guarda la empresa del operador (`operador_empresa_id`, para que el operador vea lo suyo) y su línea. **Separación de funciones:** el operador solo crea y lee sus solicitudes (la empresa sale del usuario autenticado). El alta de un operador, el cambio de la marca de vinculación, aprobar o rechazar una solicitud y registrar un convenio exigen, en el caso de uso, el rol `concesionario` en `usuario.roles` y que la empresa del usuario no sea la del operador. Si el operador es la propia concesionaria (REQ-ACC-001 lo permite; contrato 7.2.3.4), la condición de empresa distinta se reemplaza, en el alta, el rechazo, la aprobación y el registro del convenio, por la de un usuario concesionario distinto de quien cargó la solicitud o el alta, y la marca queda fija en «vinculado» (test de los dos usuarios). Es una regla de conflicto de interés en el acceso abierto: la valida una persona en la PR de esta tarea. `operador_empresa_id` no cambia nunca después del alta. `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan la solicitud o el convenio y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir (`config.permiso` solo mira el rol); la solicitud toma la empresa del usuario autenticado, nunca del cuerpo, y rechaza una línea fuera de su alcance. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar la solicitud o el convenio.
- Test de integración: un usuario con rol `operador` recibe 403 al aprobar o rechazar su propia solicitud, registrar su convenio, darse de alta o cambiar su marca de vinculación.
- Test de integración con dos operadores: ninguno ve en los listados la solicitud ni el convenio del otro, y los dos reciben 404 al leerlos o modificarlos por id.
- Pasa REQ-ACC-001 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-ACC-005 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-80.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 1.1.1.115, 5.2.2, 5.2.4, 7.2.1.1, 7.2.3.4 y 7.2.5.1; técnico 5.1 a 5.4

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): separación de funciones (hallazgo confirmado: un operador podía aprobar su propia solicitud o cambiar su vinculación).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): el concesionario inscripto como operador se aprueba con un usuario distinto de quien lo solicitó.
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): el concesionario inscripto como operador se trata con dos usuarios distintos en todas las acciones, no solo en la aprobación.
- Implementada por el agente de T1-59 (modo autónomo). Plan seguido: dominio puro con tests (alta, marca e inscripción vigente; separación de funciones; reloj y contenido del convenio) → migraciones con triggers de inalterabilidad → casos de uso con auditoría y outbox → rutas con OpenAPI → tests de integración contra PostgreSQL real.
- Qué quedó: `modulos/acceso` con `SPEC.md`, `src/dominio`, `src/aplicacion`, `src/http` (`crearPluginDeAcceso({ db, concesion, reloj? })`), `src/db`, `src/contratos.ts` (7 eventos versión 1) y `src/worker.ts` (listas vacías). Esquema `acceso` con `operadores`, `vinculaciones` (historial de la marca), `solicitudes` y `convenios`; DELETE y TRUNCATE rechazados, `conservar_hasta` en cada fila, `empresa_id`, `operador_empresa_id` y `linea` inmutables e indexados.
- Decisiones de la sesión: (1) la autorización por recurso usa `operador_empresa_id` como la empresa del recurso (así el operador ve lo suyo) y `empresa_id` es la del usuario que registró; el acceso abierto no se asigna por ramal, así que un usuario restringido a ramales no ve estos registros. (2) «La concesionaria es el operador» se detecta con `concesion.empresa` (dato nuevo de las dependencias, de la configuración de la app), no con la empresa del usuario. (3) El alta de la concesionaria como operador es de dos pasos: la carga un usuario concesionario y la confirma otro (`POST /acceso/operadores/:id/confirmacion`); hasta entonces sus solicitudes no se aprueban. (4) Una solicitud de una empresa sin alta, con el alta sin confirmar o con la inscripción fuera de vigencia se recibe; aprobarla es un 422 y el rechazo lleva el motivo `sin-inscripcion-vigente` con la falta en el fundamento. (5) El reloj de 60 días se da por cumplido al final del día de la firma de la segunda parte (a tiempo si es hasta el día 60). (6) Las cláusulas se guardan como texto (referencia y síntesis) y la versión del modelo como dato libre hasta T1-80.
- Para que una persona valide en la PR: la regla de conflicto de interés de la separación de funciones (`modulos/acceso/src/dominio/separacion.ts`).
- Fuera del alcance de esta tarea (otro módulo): montar el plugin en `apps/api/src/registro.ts` y sumar `concesion.empresa` a la configuración de `apps/api` y `apps/worker`.
- Verificación: `DATABASE_URL=…/crm_t1_59 pnpm verificar` en verde (lint, tipos, límites, trazabilidad y 1205 tests). Sin pantallas, sin e2e. La revisión con subagentes no se pudo lanzar (la sesión no tiene herramienta de subagentes): se hizo una autorrevisión con los criterios de `revisor-codigo` y `revisor-seguridad`.
