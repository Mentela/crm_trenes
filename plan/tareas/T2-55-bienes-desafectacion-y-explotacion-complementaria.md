---
id: T2-55
titulo: Bienes: pedido de desafectación al Concedente y explotación complementaria con silencio positivo
etapa: 2
modulo: modulos/bienes
estado: lista
depende: [T2-42, T2-43, T2-44, T2-45, T2-46, T2-47]
requisitos: [REQ-BIE-011, REQ-BIE-023, REQ-BIE-024]
requiere_humano: true
---

## Objetivo

Tramitar ante el Concedente el pedido de desafectación de bienes y ante la AC la comunicación de una explotación complementaria con su silencio positivo. Fijan o hacen caducar derechos sobre los bienes: los aprueba una persona.

## Criterio de aceptación

- El pedido de desafectación se rechaza si alguno de sus bienes tiene un pedido de obra adicional en curso (marca del bien hasta que exista el módulo de obras); enviado, abre un reloj de 30 días corridos que avisa al vencer; el bien queda «desafectación pedida» y solo pasa a «desafectado» (baja con motivo, T2-42) con la respuesta aprobatoria registrada (test REQ-BIE-011).
- Una explotación no pasa a «comunicada» si falta alguno de los cuatro datos (la memoria solo si declara obra privada); una fecha de inicio a menos de 30 DH de la comunicación, con el calendario de feriados nacionales, se rechaza; la comunicación queda con hora y constancia (test REQ-BIE-023).
- La comunicación completa abre un reloj de 30 DH para la AC; si vence sin observación, la explotación pasa sola a «habilitada por silencio» con la fecha de vencimiento como constancia; con una observación queda «observada» y no pasa a «en curso» hasta subsanarla (test REQ-BIE-024).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BIE-011 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-023 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-024 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 9.5 y 10

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
