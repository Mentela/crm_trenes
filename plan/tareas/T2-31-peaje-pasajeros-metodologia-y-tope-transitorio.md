---
id: T2-31
titulo: Peaje: peaje de pasajeros con metodología y relojes de 60 días, y tope transitorio sobre la tara
etapa: 2
modulo: modulos/peaje
estado: lista
depende: [T2-17, T2-30]
requisitos: [REQ-PEA-006, REQ-PEA-007]
requiere_humano: false
---

## Objetivo

Llevar la metodología del peaje de cada servicio de pasajeros con sus dos relojes de 60 días y, mientras no se apruebe, el peaje transitorio con tope sobre la tara de la formación.

## Criterio de aceptación

- Aprobar en acceso una solicitud de un servicio de pasajeros (evento de acceso, por nombre con esquema propio) abre un reloj de 60 días corridos que se cumple al registrar la presentación de la metodología con su fecha y constancia (test REQ-PEA-006).
- La metodología no se registra sin el valor o la fórmula de cada criterio del 13.2.2 que use y su mecanismo de actualización; presentada, corre el reloj de 60 días del Concedente, que se suspende al registrar un pedido de información y se reanuda al contestarlo; con el acto de aprobación el servicio pasa al régimen aprobado y el tope de cargas deja de aplicarse a su precio (test REQ-PEA-006).
- El tope transitorio se calcula como piso del art. 7.1 del PBCP de la línea × tara de la formación declarada en acceso (T2-17, por evento) × km; un precio transitorio que lo supere se rechaza; al aprobarse la metodología el régimen transitorio se cierra con fecha (test REQ-PEA-007).
- Un convenio heredado del anexo 4 que dice que no se paga peaje se liquida con peaje cero y queda marcado como excepción a la cl. 13.1.1 con su fuente (nota «Interpretación: validar con el asesor») (test REQ-PEA-007).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** registrar la presentación de la metodología, un pedido de información y su respuesta, el acto de aprobación, un precio transitorio y la excepción de un convenio heredado exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`, o `subcontratista` con el ramal en su alcance (REQ-ACC-030); `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-58). Un operador con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-PEA-006 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-PEA-007 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PEA.md](../requisitos/PEA.md)
- Contrato 13.2.2 y 13.1.1; PBCP art. 7.1 y anexo 4; circular 5
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): la separación de funciones admite al `subcontratista` con el ramal en su alcance (REQ-ACC-030), como T2-08, en lugar de remitir a T2-32, que no es ancestro y no hace falta para eso.
