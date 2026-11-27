---
id: T2-70
titulo: Boletines: esqueleto y SPEC.md, boletines de novedades numerados por línea e incidentes desde sucesos
etapa: 2
modulo: modulos/boletines
estado: lista
depende: []
requisitos: [REQ-BOL-001]
requiere_humano: true
---

## Objetivo

Crear `modulos/boletines` con el sistema de boletines de novedades, alertas e incidentes del centro de control. Todo lo de boletines lo aprueba una persona.

## Criterio de aceptación

- Crea `modulos/boletines` con `package.json` (`@crm/boletines`, script `typecheck`), `SPEC.md` y las carpetas `src/dominio`, `src/aplicacion`, `src/http`, `src/db` y `src/contratos.ts`. El `SPEC.md` lista los eventos que publica el módulo con su nombre, versión y forma, y los que consume con los campos que usa (ADR 0009 §3).
- Exporta desde `src/http/index.ts` una fábrica que devuelve el plugin de Fastify del módulo y desde `src/worker.ts` las listas `suscriptores` y `tareas`, para que `apps/api` y `apps/worker` lo monten una sola vez (T2-83 y T2-84) y las tareas siguientes solo sumen.
- Cada boletín de novedades tiene número correlativo por línea (sin huecos ni repetidos aun con emisiones simultáneas), fecha y hora de emisión, tipo (novedad, alerta o incidente), línea, ramal y km, texto y autor; un boletín emitido no se edita ni se borra (la base lo rechaza) (test REQ-BOL-001).
- Un evento de suceso (alta de sucesos, por nombre con esquema propio, lector tolerante, ADR 0009 §3) crea el boletín de incidente vinculado a ese suceso sin volver a cargar sus datos; el suscriptor es idempotente por `evento.id` (test REQ-BOL-001).
- Cada boletín emitido publica `boletines.novedad.emitida` para sucesos, regulatorio y publicación web, documentado en `SPEC.md` (test REQ-BOL-001).
- **Designaciones:** esta tarea crea el registro de designaciones de boletines. Las funciones que el reglamento reserva a una persona (Operador de Control, funcionario facultado, agente autorizado de Vía y Obras, Seguridad Operacional) son designaciones del módulo con usuario, función, línea y vigencia, auditadas, que el caso de uso exige además de `exigir`; no se agregan roles a `plataforma/identidad`. Crear, revocar o cambiar la vigencia de una designación exige, en el caso de uso, el rol `concesionario` en `usuario.roles`, y nadie crea, revoca ni cambia la vigencia de una designación propia (403). Tests de 403 para un operador, para un subcontratista, para la autodesignación, para la autorrevocación y para el cambio de vigencia propio.
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BOL-001 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- Técnico 9.3.1 inc. 2; anexo 1 del técnico: SO-001 IV.3.2.1 y SO-PE-001 II-III; RO introducción (n) y art. 42
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (designaciones por módulo)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): las designaciones siguen el contrato de designaciones (decisión 5 de T0-31): solo el concesionario designa, sin autodesignación, con línea, vigencia, auditoría y sus tests de 403.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): nadie crea, revoca ni cambia la vigencia de una designación propia (tests de 403 para autodesignación, autorrevocación y cambio de vigencia propio); se enlaza el ADR 0012.
