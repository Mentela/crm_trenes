---
id: T2-24
titulo: Tráfico: contingencia con vía libre copiada a mano y grabaciones, y operación sin sistema con carga posterior
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T2-13, T2-23]
requisitos: [REQ-TRA-025, REQ-TRA-026]
requiere_humano: false
---

## Objetivo

Operar en modo de contingencia con AUV copiadas a mano y grabaciones asociadas, y cargar después lo actuado en papel sin perder el orden cronológico.

## Criterio de aceptación

- Un sector pasa a «modo de contingencia» con hora, motivo y quién lo declara, a mano (solo un controlador de tráfico designado en la línea, registro de designaciones de T2-13) o al recibir por nombre `stc.enlace.caido` / `stc.enlace.operativo` (línea, hora del último mensaje, hueco), con esquema propio (lector tolerante, ADR 0009 §3) documentado en `SPEC.md`; STC (T2-62) los publica con al menos esos campos. El cambio se notifica a los trenes afectados (test REQ-TRA-025).
- En ese modo cada AUV se registra con todos los campos del formulario manual y con la grabación de la comunicación como archivo con huella en `@crm/archivos`; una AUV manual sin grabación queda observada; escuchar una grabación exige la designación vigente de quien escucha grabaciones (registro de T2-13; no se crea otro) y queda auditado, y sin ella responde 403 (test REQ-TRA-025); al volver al modo normal se registra la hora y las AUV manuales vigentes se concilian con las del STC (test REQ-TRA-025).
- Para cada línea hay formularios imprimibles (AUV, registro de trenes, formación, entrega de turno) generados con `@crm/informes` con el estado al último momento disponible (test REQ-TRA-026).
- Lo actuado en papel se carga después, por un controlador de tráfico designado (T2-13), con su hora real y la marca «cargado a posteriori» con quién y cuándo, sin perder el orden cronológico; la carga detecta AUV superpuestas o sin cierre en el período y las lista para revisar (test REQ-TRA-026).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- **Separación de funciones:** declarar a mano el modo de contingencia de un sector, cargar AUV a posteriori y escuchar una grabación exigen, en el caso de uso, el rol `concesionario` en `usuario.roles` y la designación vigente que corresponde de T2-13 (controlador de tráfico o quien escucha grabaciones); son acciones únicas de la concesión, así que un subcontratista también recibe 403; `config.permiso` y `exigir` no distinguen roles, porque el operador también escribe (como T1-59). Un operador con la línea en su alcance recibe 403 (test).
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-TRA-025 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-TRA-026 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/TRA.md](../requisitos/TRA.md)
- Técnico 9.2.2; ARO (STC) art. 6; RO de San Martín y Urquiza art. 116
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)
- [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) (contrato de eventos fijado por el consumidor y designaciones por módulo)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- Ajustada en la revisión de la PR #53 (2026-11-27): declarar el modo de contingencia y cargar AUV a posteriori exigen controlador designado y escuchar grabaciones exige la designación de T2-13, sin crear otro registro.
- Ajustada en la segunda ronda de revisión de la PR #53 (2026-11-27): se enlaza en las fuentes el ADR 0012, que respalda el contrato de eventos fijado por el consumidor y las designaciones por módulo.
