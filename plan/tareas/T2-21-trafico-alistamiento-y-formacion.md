---
id: T2-21
titulo: Tráfico: alistamiento y tren listo para partir, y formación con vagones tomados, dejados y diferidos
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-05, T2-17, T2-121]
requisitos: [REQ-TRA-016, REQ-TRA-017]
requiere_humano: false
---

## Objetivo

Exigir el alistamiento completo y la habilitación del operador y de la locomotora antes de pedir la AUV, y registrar la formación de cada tren con sus vagones.

## Criterio de aceptación

- Se suscribe por nombre a `acceso.operador.aptitud` y `acceso.formacion.inmovilizada` (T2-17) con esquema propio (lector tolerante, ADR 0009 §3).
- Una circulación no pasa a «lista para partir» sin las cuatro actividades de alistamiento registradas con responsable y hora, los documentos de partida verificados y la habilitación vigente del operador y de la locomotora; sin ese estado no publica el pedido de AUV (`trafico.circulacion.lista-para-partir`, que envía STC) y responde con lo que falta (test REQ-TRA-016).
- Una formación inmovilizada o de un operador «no apto» no pasa a «lista para partir»; una anomalía no grave permite el despacho solo con su constancia escrita adjunta (test REQ-TRA-016). Verificar los documentos de partida y clasificar o aceptar una anomalía los hace el concesionario, no el operador (test REQ-TRA-016).
- Cada circulación tiene una formación con locomotoras, vagones en orden con número, tipo, producto y tonelaje, total arrastrado y número del fin de tren; cada toma o dejada guarda lugar (ramal y km o patio), hora y vagones (test REQ-TRA-017).
- Un vagón «diferido» no entra en una orden de salida; la confirmación de salida exige el motivo cuando su hora difiere de la orden (test REQ-TRA-017).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** verificar los documentos de partida y clasificar o aceptar una anomalía exigen, en el caso de uso, el rol `concesionario` en `usuario.roles`; son acciones únicas de la concesión, así que un subcontratista también recibe 403; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-016 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-017 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 3.1 y 9.2; RO de San Martín y Urquiza; anexo IV 5.2
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): verificar los documentos de partida y clasificar o aceptar una anomalía exigen `concesionario` (403 al operador), para que el operador no se habilite a sí mismo el despacho.
- Ajustada el 2026-12-31 por [T2-122](T2-122-plan-partida-de-t2-17-y-seguimientos-de-la-pr-673.md): espera también a [T2-121](T2-121-worker-la-tarea-y-el-suscriptor-de-la-fiscalizacion-de-operadores.md). Sin la tarea diaria, un operador con el seguro vencido seguiría figurando apto en tráfico.
