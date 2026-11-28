---
id: T2-22
titulo: Tráfico: ocupación de patios, peticiones de estacionamiento y aviso a las 72 horas
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-05, T2-09]
requisitos: [REQ-TRA-018]
requiere_humano: false
---

## Objetivo

Llevar la ocupación de cada vía de patio y avisar a acceso y peaje cuando un material rodante en tránsito cumple 72 horas estacionado.

## Criterio de aceptación

- Cada vía de patio (estaciones y patios del puerto de red) muestra los vehículos estacionados con operador, hora de entrada y condición (en tránsito, diferido, en carga) (test REQ-TRA-018).
- Una petición de estacionamiento o de maniobra queda con su autorización y el lugar asignado (test REQ-TRA-018).
- A las 72 h de estacionamiento de un material rodante en tránsito se publica `trafico.estacionamiento.72h` (vehículo, operador, patio, horas), documentado en `SPEC.md`, que usan acceso (T2-34) y peaje; las 72 h se cuentan desde que queda estacionado hasta que sale, sin sumar estadías distintas (nota «Interpretación: validar con el asesor») (test REQ-TRA-018, con reloj inyectado y la tarea programada de `src/worker.ts`).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** autorizar una petición de estacionamiento o de maniobra y asignar su lugar exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador ve lo suyo y recibe 403 si autoriza una petición, también una suya (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-018 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 5.4 y 9.2; contrato 7.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
