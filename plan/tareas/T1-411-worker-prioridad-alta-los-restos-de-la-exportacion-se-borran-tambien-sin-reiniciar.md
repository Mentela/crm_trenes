---
id: T1-411
titulo: Worker: prioridad alta: los restos de la exportación se borran también sin reiniciar
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-221]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

Desde [T1-221](T1-221-worker-prioridad-alta-la-exportacion-completa-no-deja-pedidos-colgados-ni-restos-en-claro.md) el worker borra al arrancar las carpetas de exportaciones cortadas con más de 6 h. Si muere y vuelve antes de ese plazo, la carpeta queda hasta otro arranque, que puede tardar días. Puede tener en claro los datos reservados de toda la concesión. **Tiene que estar antes del primer despliegue a producción** (condición de la sesión de revisión para la PR #438).

## Criterio de aceptación

- La limpieza corre al arrancar y después cada hora como mucho, con las mismas condiciones de borrado de T1-221: hija directa, con el prefijo, carpeta por `lstat`, del usuario del proceso y con más de 6 h.
- Mientras haya un worker vivo, un resto no queda en su disco más de 7 h desde su última modificación.
- Cada worker limpia su propio disco. Un cron de pg-boss lo toma un solo proceso, así que no alcanza: va con un reloj del proceso o equivalente. Un test lo comprueba con dos workers y dos carpetas temporales.
- Si un resto no se puede borrar, además del log queda un trabajo `failed`, para que se vea.
- El apagado detiene el reloj y no espera la próxima vuelta.
- Los tests nombran REQ-PLA-011 y no dependen de la hora real. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9; técnico 9.2.6; REQ-PLA-011; ADR 0015.

## Notas

- **Sensible, prioridad alta:** datos personales en claro en el disco, y un borrado recursivo.
- Pedida por la sesión de revisión en la PR #438, 2026-12-24. Dónde mirar: `src/exportacion/restos.ts` y `alArrancar` en `src/trabajos.ts`.
