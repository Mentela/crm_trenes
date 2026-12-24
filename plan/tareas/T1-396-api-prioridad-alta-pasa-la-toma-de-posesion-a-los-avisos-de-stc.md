---
id: T1-396
titulo: API: prioridad alta: pasa la toma de posesión a los avisos de STC
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-387]
requisitos: [REQ-STC-002]
requiere_humano: true
---

## Objetivo

La lectura de avisos de STC ([T1-387](T1-387-stc-prioridad-alta-avisa-lo-vencido-y-la-linea-sin-sistema-antes-de-la-tdp.md)) ya distingue los avisos emitidos para otra fecha de toma de posesión (TdP), pero `apps/api` no le dice cuál es la vigente. Si la TdP se posterga, los avisos de la fecha anterior siguen figurando sin resolver.

## Criterio de aceptación

- `apps/api/src/registro.ts` le pasa a `crearPluginDeStc` la `tomaDePosesion` de la configuración de la concesión, como fecha civil argentina (`fechaCivilDeLaTomaDePosesion`), la misma que usa el modo degradado.
- Un test con la API compuesta: un aviso de una TdP anterior figura resuelto y uno de la vigente, sin resolver. Falla si se deja de pasar la fecha.
- En desarrollo, sin TdP configurada, la API sigue arrancando como hoy.
- `pnpm verificar` en verde.

## Fuentes

- Contrato 5.2.1 inc. 7; anexo IV 5.5; REQ-STC-002 ([plan/requisitos/STC.md](../requisitos/STC.md)).

## Notas

- **Sensible, prioridad alta:** STC. Va antes de [T1-390](T1-390-web-prioridad-alta-los-avisos-de-stc-y-trafico-le-llegan-a-una-persona.md), que muestra esos avisos.
