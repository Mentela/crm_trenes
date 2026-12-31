---
id: T2-61
titulo: STC: simulador con reloj simulado y semilla fija, y especificación de interoperabilidad generada desde el código
etapa: 2
modulo: modulos/stc
estado: lista
depende: [T2-60]
requisitos: [REQ-STC-001, REQ-STC-003, REQ-STC-020]
requiere_humano: true
---

## Objetivo

El simulador que reemplaza al STC hasta tener el manual y la licencia, y la especificación de interoperabilidad para los operadores, generada desde el código y probada contra el simulador.

## Criterio de aceptación

- El simulador implementa `AdaptadorStc` y pasa la batería de contrato de T2-60 (test REQ-STC-003).
- Con reloj simulado y semilla fija reproduce los escenarios: viaje normal (solicitud de entrada, AUV, confirmación, posición en cada SB, fin de viaje), AUV permisiva, de socorro y de auxilio por cola, alta y baja de restricciones, interrupción de vía, tren sin contacto, evento del FAT y caída del enlace; correr dos veces un escenario con la misma semilla da la misma secuencia de mensajes (test REQ-STC-003).
- El simulador no se puede montar en producción (test).
- La batería de contrato de T2-60 pasa contra el simulador y, en él, el evento de un mensaje sale dentro de los 5 s de emitido (test REQ-STC-001).
- La especificación (contrato de la API y esquemas de los eventos y mensajes) se genera desde el código con versión; un test de contrato falla si la implementación no la cumple; un cambio incompatible en una versión publicada hace fallar los tests (comparación con la versión publicada guardada en el módulo) salvo que suba la versión mayor; los ejemplos se validan contra sus esquemas; un operador puede probar contra el simulador con la misma interfaz (test REQ-STC-020).
- Toda escritura pasa por `src/aplicacion/` en una transacción que audita (`auditar`) y publica su evento en el outbox (`publicar`); cada evento nuevo queda en `SPEC.md` con nombre, versión y forma, y cada evento consumido con los campos que usa.
- Las tablas nuevas llevan `empresa_id` y, cuando aplica, `linea` y `ramal`, con índice; las de registros rechazan el DELETE (trigger) y guardan su fecha de conservación cuando el requisito la pide. Los cambios de esquema van en migraciones nuevas: una aplicada no se edita.
- Rutas con `config.permiso` y OpenAPI. Los listados filtran en SQL con `filtroDeAlcance` y las rutas por id cargan el recurso y llaman `exigir(usuario, accion, { tipo, id, empresa, linea, ramal })` antes de leer o escribir; el alta toma la empresa del usuario autenticado, nunca del cuerpo, y en una edición `empresa_id` no cambia y la ubicación nueva también pasa por `exigir`. Test de integración con un usuario de otra empresa que no ve nada ajeno en los listados y recibe 404 al leer o modificar por id.
- Las reglas viven en `src/dominio/` como funciones puras que citan su artículo (`// Técnico 9.2: …`), con la hora y el calendario inyectados; los plazos usan `@crm/plazos` con el calendario de su cláusula. Los suscriptores escriben en la `trx` que reciben y son idempotentes por `evento.id`; los tests de integración corren contra la base real, sin mocks de la base.
- Pasa REQ-STC-001 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T2-60), con al menos un test que lo nombra en el título.
- Pasa REQ-STC-003 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-STC-020 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/STC.md](../requisitos/STC.md)
- Técnico 9.3.1 inc. 3 y 5.6.3 inc. 6; contrato 7.7.2

## Notas

- Creada por T0-31 (planificación de la etapa 2).
- `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma un criterio del [ADR 0026](../../docs/adr/0026-frontera-con-la-seguridad-vital.md).
