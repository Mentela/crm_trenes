---
id: T2-59
titulo: Peaje: informe mensual de peajes por operador a 5 días hábiles
etapa: 2
modulo: modulos/peaje
estado: lista
depende: [T2-30, T2-31, T2-32, T2-35, T2-36, T2-39, T2-40, T2-41]
requisitos: [REQ-PEA-011]
requiere_humano: true
---

## Objetivo

Emitir el informe mensual de peajes que regulatorio incorpora al informe de la cláusula 24. Es una presentación ante la autoridad: la aprueba una persona.

## Criterio de aceptación

- El informe de un mes y una línea lista por operador el peaje liquidado y el percibido, las TKM, los km y las toneladas, el precio, sus criterios y, en renglones separados, las reservas de capacidad y demás formas de comercialización, con una sección por empresa y el total (test REQ-PEA-011).
- Vence al final del quinto DH del mes siguiente; no se emite si falta la liquidación de algún convenio vigente o el dato de cobranza del ERP, salvo «sin movimientos»; la emisión queda con huella y regenerarlo con el mismo corte da el mismo documento (test REQ-PEA-011; «percibido» como lo cobrado en el mes lleva la nota «Interpretación: validar con el asesor»).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-PEA-011 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/PEA.md](../requisitos/PEA.md)
- Contrato 24.1.2.1 inc. 3; anexo IV 5.5

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
