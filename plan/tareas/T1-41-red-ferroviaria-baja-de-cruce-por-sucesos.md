---
id: T1-41
titulo: Red ferroviaria: baja del cruce irregular que cierra sucesos, por suscripción al evento
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-11, T1-25]
requisitos: [REQ-RED-014]
requiere_humano: false
---

## Objetivo

Dar de baja con fecha el cruce irregular cuando sucesos informa su cierre, conservando su historia. Red-ferroviaria es maestro y no importa a sucesos: se suscribe al evento por su nombre y lo valida con un esquema propio (ADR 0009 §3).

## Criterio de aceptación

- Un suscriptor de `sucesos.cruce_irregular_cerrado` (forma tomada del `SPEC.md` de sucesos) da de baja el cruce con la fecha y la referencia del suceso, y sale del listado de exposición.
- El suscriptor es idempotente y tolera campos de más; un mensaje que no valida va al registro de errores sin tirar el worker.
- El paquete no importa `@crm/sucesos` en ninguna forma (test o revisión de imports).
- El suscriptor se suma a `suscriptores` de `src/worker.ts`, que `apps/worker` ya registra.
- Pasa REQ-RED-014 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-11), con al menos un test que lo nombra en el título.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §3
- [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md)
- [plan/requisitos/RED.md](../requisitos/RED.md)
- `modulos/sucesos/SPEC.md`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
