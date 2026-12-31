---
id: T2-68
titulo: STC: restricciones de velocidad enviadas al STC con conciliación e interrupciones de vía por sección
etapa: 2
modulo: modulos/stc
estado: lista
depende: [T2-01, T2-13, T2-18, T2-64, T2-67]
requisitos: [REQ-STC-013, REQ-STC-014]
requiere_humano: true
---

## Objetivo

Enviar al STC las restricciones aprobadas en boletines y los bloqueos de tráfico, conciliarlas y registrar las interrupciones de vía por sección.

## Criterio de aceptación

- Una restricción (`boletines.restriccion.incluida` con el contrato de T2-01, o `trafico.bloqueo.vigente` de T2-13) se envía con SB, km de inicio y de fin dentro de los límites de la SB, velocidad, tipo y contacto; velocidad cero exige tipo B y contacto, y una velocidad mayor que 0 y menor que 5 km/h, o mayor que la máxima permanente del tramo (puerto de red), se rechaza (test REQ-STC-013).
- La confirmación del STC queda registrada y publica `stc.restriccion.confirmada`; sin confirmación en el tiempo configurado queda «no aplicada en el STC» y publica `stc.restriccion.no-aplicada`, documentados en `SPEC.md`, que usa boletines (T2-74); una conciliación periódica compara las restricciones vigentes en el STC con las propias y publica cada diferencia; la baja sigue el mismo circuito (test REQ-STC-013).
- **Se aplica el [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).** Una baja, una velocidad mayor o un tramo más corto no sale sin las dos personas y sus horas. Con velocidad cero consta el aviso del «Contacto» o por qué no se obtuvo. Un alta sale sin esperar a nadie (tests REQ-STC-013).
- Nada se afloja solo: la restricción vencida sin orden de levantar sigue en el STC y figura como «vencida, sin baja» (test).
- Para reemplazar una, primero se confirma la nueva y después se baja la vieja. Bajar una no levanta otra que se superpone (tests).
- Sin respuesta queda «sin confirmar» y vale lo más restrictivo. Un alta sin confirmar avisa enseguida al controlador (tests).
- Un tramo que toca varias SB se parte sin perder ni un metro. Si se confirma una parte, dice «aplicada en parte» (tests).
- Un alta vieja no pisa una baja nueva ni al revés, tampoco con reintentos (test). Una diferencia en la conciliación se muestra y no se corrige sola.
- Un bloqueo sale como restricción de velocidad cero. Sin «Contacto» queda «no aplicada en el STC», con aviso inmediato. Ningún texto dice que la sección quedó «bloqueada» (tests).
- Con la línea degradada o el enlace caído no sale nada, y un alta que no salió avisa enseguida. Al volver se compara primero, después salen las altas vigentes y al final una persona confirma de nuevo cada baja (tests).
- Quien confirma de nuevo una baja no es quien declaró el lugar libre. Ve la hora de esa declaración y las restricciones u órdenes nuevas que tocan el mismo tramo. Si desde entonces apareció una orden nueva ahí, la declaración vieja no sirve y hace falta otra: durante la caída pudo entrar otra cuadrilla (tests).
- Cada interrupción se guarda con número por SB, SB comprendidas, responsable, horas de pedido, confirmación y liberación y origen; una liberación hecha por otra persona que el solicitante se marca; se vincula con la ventana de trabajo (`trafico.ventana-de-trabajo.aprobada`, T2-18) que coincide en SB y horario, y una interrupción sin ventana o abierta después del fin de su ventana publica un evento; una AUV vigente sobre una SB interrumpida publica una inconsistencia (test REQ-STC-014).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-STC-013 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-STC-014 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- Técnico 9.3.1 inc. 3; anexo IV 5.2; ARO (STC)
- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (puertos de consulta y suscripción por nombre)

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada en la revisión de la PR #53 (2026-11-27): agrega T2-64 a depende, porque la inconsistencia de una AUV vigente sobre una SB interrumpida usa la AUV que registra T2-64.
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma los criterios del [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md). La interrupción se pide y se confirma en el STC: acá solo se registra.
