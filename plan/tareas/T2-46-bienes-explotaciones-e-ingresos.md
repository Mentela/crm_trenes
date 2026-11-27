---
id: T2-46
titulo: Bienes: explotaciones con legajo del tercero e ingresos por explotación de inmuebles
etapa: 2
modulo: modulos/bienes
estado: lista
depende: [T2-42]
requisitos: [REQ-BIE-025, REQ-BIE-027]
requiere_humano: false
---

## Objetivo

Registrar las explotaciones complementarias de los inmuebles con el legajo del tercero y sus ingresos. La comunicación previa y el silencio positivo son T2-55.

## Criterio de aceptación

- Una explotación con un tercero no se guarda con vencimiento posterior al fin del plazo de vigencia ni con una cláusula marcada de exclusividad; tiene legajo del tercero con permisos y seguro con sus vencimientos; alerta 30 días antes de cada vencimiento y lista las explotaciones con permiso o seguro vencido (test REQ-BIE-025).
- Cada ingreso se registra por inmueble, explotación, tipo (canon, alquiler, regalía, participación, especie), fecha de cobro, moneda, importe sin IVA ni retenciones y empresa que lo percibe; un ingreso devengado sin fecha de cobro no suma al ejercicio (test REQ-BIE-027).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BIE-025 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-027 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 10; anexo IV 5.5

## Notas

- Creada por T0-31 (planificación de la etapa 2).
