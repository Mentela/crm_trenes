---
id: T1-79
titulo: Ambiente: comunicación del pasivo preexistente no conocido y respuestas a pedidos de la AC con constancia
etapa: 1
modulo: modulos/ambiente
estado: hecha
depende: [T1-50, T1-51, T1-52, T1-53, T1-54, T1-55]
requisitos: [REQ-AMB-007, REQ-AMB-017]
requiere_humano: true
---

## Objetivo

Enviar a la AC la comunicación del pasivo preexistente no conocido (T1-49) y las respuestas a sus pedidos (T1-54), con constancia. De la primera depende la eximición del contrato 19.5.1: la aprueba una persona.

## Criterio de aceptación

- La comunicación sale con hora y constancia (huella del texto y de las fotos) y cumple el reloj de 20 DH; enviada después del vencimiento queda «cumplido tarde» y el pasivo, «eximición en riesgo».
- La respuesta a un pedido sale con hora y constancia; sus documentos no se pueden reemplazar después del envío.
- Pasa REQ-AMB-007 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-49), con al menos un test que lo nombra en el título.
- Pasa REQ-AMB-017 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-54), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/AMB.md](../requisitos/AMB.md)
- Contrato 19.5.1, 19.6.8 y 24.1.5

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
- Plan (variante autónoma de delta4c-dev:feature; solo API, sin pantallas: el módulo no tiene UI de pasivos detectados ni de pedidos):
  1. Dominio puro `modulos/ambiente/src/dominio/comunicaciones.ts` con tests: validación del envío (texto, hora con zona no futura ni anterior al hecho que abre el plazo, medio del catálogo de presentaciones, constancia), huellas SHA-256 (texto, conjunto de la comunicación y de la respuesta sobre JSON canónico), cumplimiento (`cumplido`/`cumplido_tarde`), «eximición en riesgo» y reglas de envío único.
  2. Migración `0012-comunicaciones-a-la-ac.sql` con test contra base real: `comunicaciones_pasivo` y `respuestas_pedido_informacion`, inalterables, una por pasivo/pedido, `a_tiempo` coherente; triggers que impiden cambiar la detección/clasificación de un pasivo comunicado, la recepción/plazo de un pedido respondido y vincular documentos después del envío.
  3. Casos de uso `comunicarPasivoALaAc` (pasivosDetectados.ts) y `responderPedido` (pedidos.ts), con auditoría y evento en la misma transacción; las fotos se suben antes de abrir la transacción.
  4. Rutas `POST /ambiente/pasivos-detectados/:id/comunicacion` y `POST /ambiente/pedidos-de-informacion/:id/respuesta`, esquemas, exportación de las dos tablas nuevas, SPEC.md y eventos en `contratos.ts`.
- Hecho (T1-79): todo lo anterior, con los tests `src/dominio/comunicaciones.test.ts`, `src/db/comunicaciones.test.ts` y `src/http/comunicaciones.test.ts` (REQ-AMB-007 y REQ-AMB-017 en el título). El reloj del pasivo y el del pedido pasan a `cumplido` con el envío; el pasivo expone `comunicacion` y `eximicionEnRiesgo`, y el pedido `respuesta`. El listado de pedidos `vencido=true` ya no incluye los respondidos.
- Decisiones: (a) la hora del envío la declara quien lo registra (como en las presentaciones de T1-78) y debe ser no futura ni anterior a la detección o la recepción; el sistema guarda además cuándo se registró. (b) «Eximición en riesgo» es una marca (aviso tarde, o reloj vencido sin aviso); no pasa el pasivo a cargo del concesionario en la remediación (REQ-AMB-008): que la eximición se pierda lo decide una persona, y sumarlo a `CLASIFICACIONES_A_CARGO` queda pendiente de esa decisión. (c) La comunicación admite de 0 a 20 fotos JPEG o PNG; la respuesta exige al menos un documento vinculado. (d) Después del envío solo se bloquea lo que se juzgó con el reloj (detección y clase del pasivo; recepción y plazo del pedido) y los documentos de la respuesta; el resto se sigue corrigiendo.
- `requiere_humano: true`: la comunicación del 19.5.1 y la respuesta son textos con efecto legal; la PR la revisa e integra una persona.

