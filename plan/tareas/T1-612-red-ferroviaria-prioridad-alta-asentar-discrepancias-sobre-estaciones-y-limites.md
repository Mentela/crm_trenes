---
id: T1-612
titulo: Red ferroviaria: prioridad alta: asentar discrepancias sobre estaciones y límites
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-611, T1-449]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

El contrato pide que las diferencias con los anexos queden «expresamente asentadas». Hoy no se puede asentar una sobre una estación ni sobre un límite, y después del informe inicial la oportunidad se pierde (6.3.5). **Va antes de la primera toma de posesión.**

## Criterio de aceptación

- Se asienta una discrepancia sobre una estación o un límite congelados, con las mismas reglas, permisos y plazos que las de los demás elementos.
- Sobre un responsable no se puede: no es un bien. Responde 422 y lo dice.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-022; contrato 6.1.4 a 6.1.6 y 6.3.5.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #616, 2026-12-29, por delegación.
