---
id: T2-32
titulo: Peaje: aumento del peaje máximo del ramal C-14 por 5 años y peaje de los ramales subcontratados
etapa: 2
modulo: modulos/peaje
estado: lista
depende: [T2-04, T2-30]
requisitos: [REQ-PEA-010, REQ-PEA-012]
requiere_humano: false
---

## Objetivo

Tramitar el aumento del peaje máximo del ramal C-14 con sus plazos y vencimiento, y que convenios, precios y liquidaciones pertenezcan a la empresa que administra cada ramal.

## Criterio de aceptación

- El pedido del C-14 no se registra sin el porcentaje y al menos un comprobante de costo por rubro con su archivo (`@crm/archivos`); registrar la presentación abre un reloj de 15 DH para la respuesta del Concedente (test REQ-PEA-010).
- Aprobado, se crea un peaje máximo de tramo para el C-14 con vencimiento a los 5 años, al que se aplican las actualizaciones anuales; avisa 6 meses antes del vencimiento (nota «Interpretación: validar con el asesor») y al vencer sin renovación el tramo vuelve al peaje máximo de la línea (test REQ-PEA-010).
- Si el C-14 está subcontratado (`red-ferroviaria.subcontrato.registrado`, T2-04, por nombre con esquema propio), el pedido solo lo registra el subcontratista (test REQ-PEA-010).
- Cada convenio, precio y liquidación pertenece a una empresa (concesionario o subcontratista) y a los ramales que ella administra; un usuario de un subcontratista solo ve y opera lo suyo; una liquidación por un tramo de un ramal subcontratado no se emite a nombre del concesionario; el tope de T2-30 aplica igual a sus precios (test REQ-PEA-012).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** registrar el pedido del C-14, su presentación y su aprobación, y los convenios, precios y liquidaciones de un ramal subcontratado exigen, en el caso de uso, el rol `concesionario` o `subcontratista` según quién administre el ramal; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-58). Un operador con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-PEA-010 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-PEA-012 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PEA.md](../requisitos/PEA.md)
- Contrato 13, 15.3 y 21.2.6; técnico anexo III
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
