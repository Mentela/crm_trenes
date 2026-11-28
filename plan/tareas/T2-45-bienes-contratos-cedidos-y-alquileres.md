---
id: T2-45
titulo: Bienes: contratos cedidos del anexo 4 y alquileres con canon y vencimiento
etapa: 2
modulo: modulos/bienes
estado: lista
depende: [T2-42]
requisitos: [REQ-BIE-018, REQ-BIE-019]
requiere_humano: false
---

## Objetivo

Registrar los contratos y convenios cedidos sobre los bienes y los alquileres de predios con su canon mensual.

## Criterio de aceptación

- Cada contrato del anexo 4 se registra con partes, objeto, bienes o inmuebles afectados, vencimiento, estado (vigente, vencido, en firma, en negociación, en intervención legal) y documento; alerta 90 y 30 días antes de cada vencimiento y lista los vencidos; un contrato vinculado a un inmueble que no está en el inventario queda marcado para conciliar (test REQ-BIE-018).
- Cada alquiler tiene estación o inmueble, inquilino, canon con moneda y fecha de valor, modalidad de pago y vencimiento; la importación del anexo 4 (datos públicos del pliego, en fixtures; la carga en producción es un paso operativo aparte) marca los alquileres cuya estación no figura en el inventario de la línea para conciliar (test REQ-BIE-019).
- Cada mes se genera el canon a cobrar de cada alquiler vigente (tarea programada) y se listan los impagos (test REQ-BIE-019).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-BIE-018 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BIE-019 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BIE.md](../requisitos/BIE.md)
- Contrato 6 y 10; anexo 4 de los PBCP

## Notas

- Creada por T0-31 (planificación de la etapa 2).
