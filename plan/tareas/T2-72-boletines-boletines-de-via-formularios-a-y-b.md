---
id: T2-72
titulo: Boletines: boletines de vía numerados por línea con los formularios A y B y sus validaciones
etapa: 2
modulo: modulos/boletines
estado: lista
depende: [T2-01, T2-12, T2-13, T2-20, T2-70, T2-98]
requisitos: [REQ-BOL-007, REQ-BOL-008]
requiere_humano: true
---

## Objetivo

Emitir los boletines de vía con numeración correlativa por línea y los renglones de los formularios A (restricciones de velocidad) y B (protección de trabajos).

## Criterio de aceptación

- Solo una persona designada como Operador de Control emite un BV; el número sale de la serie de la línea sin huecos ni repetidos aun con emisiones simultáneas (una serie por línea, sin reinicio anual: nota «Interpretación: validar con el asesor»); el BV tiene división, lugar, fecha y hora desde la que rige y sigue vigente hasta que se anula, sin fecha de fin implícita; la base rechaza modificar un BV emitido (test REQ-BOL-007).
- Un renglón A exige límites (ramal y km de inicio y fin, o estación y estación), velocidad entre 5 km/h y la del itinerario, vías, banderas y dirección; un renglón B exige límites, horas desde y hasta, vías, «detenerse» sí o no y número de cuadrilla, y su velocidad es cero; cada renglón con velocidad cero tiene «Contacto» (nombre, COD01 o COD02) (test REQ-BOL-008).
- El km de cada renglón se valida contra el ramal con el puerto `ConsultasDeRed`; un formulario tiene como máximo los renglones del modelo; no se acepta un BV B que proteja a una cuadrilla o equipo ya protegido por otro BV vigente; un renglón de vía fuera de servicio exige nombre o cargo del autorizante (test REQ-BOL-008).
- Cada renglón emitido publica `boletines.restriccion.incluida` con el contrato que fijó T2-01, y cada BV `boletines.boletin-de-via.emitido` con los campos que fija tráfico (T2-20); los dos quedan en `SPEC.md` (test REQ-BOL-007).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Primera tarea del módulo que usa `ConsultasDeRed`: la fábrica del plugin (y la de `src/worker.ts` si un suscriptor lo usa) lo recibe como propiedad opcional de sus dependencias, así `apps/*` sigue compilando; un caso de uso que lo necesita y no lo recibió falla con un error claro (test). Lo inyecta T2-83 en `apps/api` y T2-84 en `apps/worker`. Los tests del módulo usan una implementación en memoria de la interfaz.
- Pasa REQ-BOL-007 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-BOL-008 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/BOL.md](../requisitos/BOL.md)
- RO de San Martín y Urquiza arts. 120 a 134 y norma 125; DSO V.13.1 a V.13.3; anexo del STC arts. 1, 12 y 13
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md) (revisión de la PR #625): espera a [T2-98](T2-98-worker-registrar-el-suscriptor-de-precauciones-de-la-red.md). Sin ese suscriptor, un evento de este módulo no llega nunca a la red.
