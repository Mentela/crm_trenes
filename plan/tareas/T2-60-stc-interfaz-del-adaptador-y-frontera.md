---
id: T2-60
titulo: STC: interfaz propia del adaptador en dos sentidos, frontera con la seguridad vital y batería de tests de contrato
etapa: 2
modulo: modulos/stc
estado: lista
depende: [T1-387]
requisitos: [REQ-STC-001, REQ-STC-004]
requiere_humano: true
---

## Objetivo

Definir la interfaz propia por la que el resto del sistema habla con el STC, sin depender del manual de operación que falta: un modelo canónico de mensajes armado con lo público del pliego (ARO de los boletines de servicio 38, 137 y 230, macros y formulario de la AUV) y una batería de tests de contrato que corre contra cualquier implementación. El adaptador real se escribe cuando haya manual y licencia.

## Criterio de aceptación

- `src/adaptador/interfaz.ts` define la interfaz `AdaptadorStc` con dos sentidos: recibir (posiciones, AUV, mensajes, alarmas, eventos del FAT y estado del enlace) por una función de recepción que registra el módulo, y enviar (restricciones, programación y catálogo de secciones). Los tipos del modelo canónico citan el artículo del ARO o del RO del que salen (test REQ-STC-001).
- `src/adaptador/contrato.ts` exporta la batería de tests de contrato como una función que recibe una fábrica de adaptadores; corre contra una implementación de prueba en esta tarea y contra el simulador en T2-61. Cada adaptador real futuro tiene que pasarla (test REQ-STC-001).
- Cada mensaje recibido se guarda y publica su evento en la misma transacción (outbox) (test REQ-STC-001).
- La interfaz no tiene ninguna operación para emitir, alterar o cancelar una AUV ni para frenar o liberar el freno de un tren: un test recorre la interfaz y falla si aparece una (test REQ-STC-004).
- **Se aplica el [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).** Tampoco hay operaciones para bloquear o liberar una sección, pedir, confirmar o liberar una interrupción, aceptar una permisiva, anular el FAT ni mandar un mensaje a un tren (test REQ-STC-004).
- El test compara contra la lista exacta de operaciones permitidas, al compilar y al ejecutar: una que no está falla, se llame como se llame. Los tipos son cerrados y el único texto libre que viaja al tren es «Contacto», con formato y largo limitados (tests REQ-STC-004).
- Una baja sin las dos personas y sus horas se rechaza. «Sin confirmar» es un estado propio, distinto de rechazado (tests).
- La batería de contrato prueba que un reintento lleva el mismo identificador y conserva el orden.
- El adaptador de prueba no se puede montar en producción. Sin adaptador, el envío queda registrado como «no aplicada» (tests).
- Toda escritura hacia el STC (restricción, programación, catálogo) sale de un registro aprobado con usuario, hora y número de origen, y un envío sin ese origen se rechaza (test REQ-STC-004).
- Ningún otro módulo importa el adaptador: hablan con el STC por eventos y por el `contratos.ts` del módulo (revisión de imports con `pnpm limites`).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Deja REQ-STC-001 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T2-61.
- Pasa REQ-STC-004 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- Técnico 9.3.1 inc. 3 y 9.3.2; contrato 7.7; técnico anexo 2: ARO (STC) de los boletines de servicio 38, 137 y 230
- [docs/arquitectura.md](../../docs/arquitectura.md), preguntas abiertas: manual del STC

## Notas

- Antes de escribir código se le propone a la sesión de revisión la frontera con la seguridad vital. Lo pidió el 2026-12-29.
- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): la frontera quedó acordada con la sesión de revisión y está en el [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md). No empieza hasta que ese ADR deje de estar en `Propuesta`. No incluye ningún adaptador real ni conexión de red.
- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: tema 5 (STC y sistema de tráfico).
