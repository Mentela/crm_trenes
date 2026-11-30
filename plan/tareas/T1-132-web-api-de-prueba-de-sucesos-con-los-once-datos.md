---
id: T1-132
titulo: Web: la API de prueba de sucesos aplica la misma regla de los once datos que el módulo
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-65]
requisitos: []
requiere_humano: false
---

## Objetivo

`apps/web/e2e/api-sucesos-falsa.ts` dice que aplica la misma regla de los once datos que `modulos/sucesos/src/dominio/onceDatos.ts`, pero no es así. Lo marcó la revisión de la PR #140 (T1-65). Si la API de prueba acepta lo que la real rechaza, el e2e da verde aunque la pantalla esté mal.

## Criterio de aceptación

- La API de prueba usa la misma regla que el módulo. La opción preferida es importar `DATOS_MINIMOS` de `onceDatos.ts`, que no depende de Node, por un export público del módulo. Si no hay uno, se replica la regla con un test que compare las dos. La regla incluye:
  - fecha y hora ISO con zona y fecha válida;
  - km finito y no negativo;
  - conductor y jefe de tren como los recibe la API real;
  - «no aplica» rechazado para la fecha y hora y para el lugar (`admiteNoAplica`).
- El e2e de sucesos pasa.

## Fuentes

- Revisión de la PR #140 (T1-65), 2026-11-30. SO-PE-001 V.1.1.1; REQ-SUC-001.

## Notas

- Creada por T1-128 (2026-11-30). La corrección de la pantalla y de su aserción en el e2e es T1-131.
