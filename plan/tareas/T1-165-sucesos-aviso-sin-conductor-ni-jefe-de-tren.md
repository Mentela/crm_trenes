---
id: T1-165
titulo: "Sucesos: el aviso nuevo se registra sin conductor ni jefe de tren"
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: []
requisitos: [REQ-SUC-001]
requiere_humano: false
---

## Objetivo

Hoy un aviso sin conductor o sin jefe de tren no se puede registrar contra la API real. La pantalla del aviso nuevo (`cuerpoDelAviso` en `modulos/sucesos/src/web/modelo.ts`) manda `conductor: null` y `jefeTren: null` cuando esos campos quedan vacíos. El esquema del alta (`persona` en `modulos/sucesos/src/http/esquemasDeSucesos.ts`, `type: "object"`) lo rechaza con 400 (`/conductor must be object`). Quien carga el aviso ve un error y el suceso no queda registrado, aunque la regla de los once datos solo debería anotar «conductor» entre los faltantes.

## Criterio de aceptación

- Un alta sin conductor o sin jefe de tren, tal como la arma la pantalla del aviso nuevo, queda registrada (201) con `conductor` entre los datos faltantes. Hay dos caminos: que el esquema `persona` acepte `null` (y la aplicación lo trate como ausente), o que `cuerpoDelAviso` omita el campo vacío. Si cambia el esquema, también valen la edición y los demás cuerpos que usan `persona`.
- Un test de la API (`it("REQ-SUC-001: …")`) cubre el alta con lo que manda la pantalla vacía.
- Después, en `apps/web` (otra tarea, o T1-132 al desbloquearse): si el esquema pasa a aceptar `null`, la API de prueba del e2e (`apps/web/e2e/once-datos-de-prueba.ts`, `erroresDeEsquema`) deja de rechazarlo, y el test de comparación `apps/web/src/onceDatosDePrueba.test.ts` lo confirma. El journey del aviso nuevo de `apps/web/e2e/sucesos.spec.ts` vuelve a pasar.

## Fuentes

- Revisión de la PR #185 (T1-132), 2026-12-01. SO-PE-001 V.1.1.1; REQ-SUC-001.

## Notas

- Creada por T1-132 (2026-12-01). El test de comparación de T1-132 mostró la diferencia, y la API de prueba del e2e ya responde 400 como la real; por eso el journey del aviso nuevo del e2e queda en rojo hasta esta corrección.
