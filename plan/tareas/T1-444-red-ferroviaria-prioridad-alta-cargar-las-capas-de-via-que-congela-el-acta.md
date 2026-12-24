---
id: T1-444
titulo: Red ferroviaria: prioridad alta: cargar las capas de vía que congela el acta
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379, T1-421]
requisitos: [REQ-RED-008, REQ-RED-009, REQ-RED-010, REQ-RED-011, REQ-RED-022]
requiere_humano: true
---

## Objetivo

El Acta de TdP congela cuatro capas de la vía: clase, velocidad, carga por eje y superestructura (`CAPAS_DEL_INVENTARIO`). Existen en la base y tienen sus casos de uso, pero ninguna ruta las carga. La línea se congelaría sin su Clase de Vía recibida, que es lo que hay que mantener los dos primeros años, y eso no tiene vuelta atrás. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- El rol `concesionario` con alcance sobre la línea importa por ruta el anexo III (`importarAnexoIII`) y el listado de activos lineales (`importarActivosLineales`), con su informe de carga. Repetir un archivo no duplica nada.
- Se carga y se corrige por ruta un segmento de cada una de las cuatro capas. La Clase de Vía recibida va aparte, con su fundamento: el anexo III no la trae. La recibida, la actual y la exigida no se confunden, y la exigida no cambia sin el acto.
- Una corrección distingue «estaba mal cargado», que vale desde el principio, de «cambió tal día». Motivo obligatorio (422 si falta). Nada se pisa ni se borra, y la lectura a una fecha da lo que regía ese día, con test.
- Una progresiva fuera del ramal, dos segmentos encimados de la misma capa y vía o un valor desconocido se rechazan. Los demás roles solo leen (403). No hay ruta `DELETE`.
- Lo que se ve antes de confirmar el acta (`seCongela.sinDato`, [T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md)) suma los km sin clase recibida, sin velocidad y sin carga por eje. Hoy solo cuenta los de superestructura.
- Una carga o una corrección de una capa que rige el día del acta, hecha después de registrarla, frena la confirmación con 409. Después de confirmada, la carga inicial responde 409 y una corrección no cambia lo congelado, con test.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; técnico anexo III, p. 511 a 531; REQ-RED-008 a REQ-RED-011 y REQ-RED-022.

## Notas

- **Sensible, prioridad alta:** la Clase de Vía recibida es el dato central del escudo del 9.6.7.
- Si no entra en una PR revisable, se parte por capas, sin dar por cumplida la condición del handoff hasta que estén las cuatro.
- Las zonas y la jurisdicción van en [T1-447](T1-447-red-ferroviaria-cargar-zonas-de-via-y-jurisdiccion-por-una-ruta.md): no entran en el inventario congelado.
- Pedida por la sesión de revisión en las PR #457 y #461, 2026-12-24.
