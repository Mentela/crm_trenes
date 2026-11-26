---
id: T1-59
titulo: Acceso: esqueleto y SPEC.md, operadores del RNOF, solicitudes y convenios con reloj de 60 días
etapa: 1
modulo: modulos/acceso
estado: lista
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
- El alta de un operador exige inscripción en el RNOF con fecha y constancia y la marca de vinculación con su causa; cada cambio de la marca queda auditado con vigencia y fundamento.
- Una solicitud de un operador sin inscripción vigente se recibe pero no se aprueba, y el rechazo cita el motivo.
- Aprobar una solicitud abre un reloj de 60 días corridos que se cumple al registrar el convenio firmado por las dos partes; el convenio no se registra sin las cláusulas de acceso, seguridad y mantenimiento, peaje y resolución de conflictos ni sin la versión del modelo que usa (como dato); firmado en la transición, rige desde la TdP.
- Rutas con `config.permiso` y OpenAPI.
- Pasa REQ-ACC-001 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Deja REQ-ACC-005 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-80.

## Fuentes

- [plan/requisitos/ACC.md](../requisitos/ACC.md)
- Contrato 1.1.1.115, 5.2.2, 5.2.4, 7.2.1.1, 7.2.3.4 y 7.2.5.1; técnico 5.1 a 5.4

## Notas

- Creada por T0-30 (planificación de la etapa 1).
