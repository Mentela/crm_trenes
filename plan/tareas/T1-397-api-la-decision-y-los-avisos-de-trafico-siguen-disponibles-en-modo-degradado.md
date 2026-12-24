---
id: T1-397
titulo: API: la decisión y los avisos de tráfico siguen disponibles en modo degradado
etapa: 1
modulo: apps/api
estado: bloqueada
depende: [T1-388]
requisitos: [REQ-STC-002, REQ-TRA-002]
requiere_humano: true
---

## Objetivo

Aplicar el [ADR 0023](../../docs/adr/0023-lo-que-regulariza-una-linea-no-se-corta-en-modo-degradado.md) si se acepta. Hoy el modo degradado corta todo `/trafico` de una línea sin STC habilitado: ni se leen sus avisos ni se puede cargar o comunicar la decisión que la regulariza.

## Criterio de aceptación

- Con una línea degradada responden normal, para esa línea y en los listados sin `?linea=`: las rutas de `/trafico/decisiones-de-sistema` (lectura, alta, corrección y comunicación) y `GET /trafico/avisos-de-comunicacion`.
- Cualquier otra ruta de operación bajo `/stc` y `/trafico` se sigue cortando con 503 `stc-no-habilitado`. Como hoy no hay ninguna, el test usa una ruta de prueba.
- Lo que queda afuera del corte es una lista cerrada en `apps/api/src/modoDegradado.ts`. Un test recorre las rutas de STC y de tráfico y falla si aparece una que nadie clasificó.
- No cambian los permisos, los roles, el alcance por empresa y línea ni la auditoría de esas rutas. Un test por rol.
- Los asserts que hoy exigen 503 en esas rutas cambian: la PR los lista con el antes y el después.
- `docs/arquitectura.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; anexo IV 5.5; [ADR 0019](../../docs/adr/0019-modo-degradado-del-stc-en-el-arranque.md) y ADR 0023.

## Notas

- **Bloqueada:** espera que Lorenzo decida el ADR 0023, porque afloja un control del STC. Si lo acepta, pasa a `lista`.
- **Sensible, prioridad alta:** tiene que estar antes de [T1-390](T1-390-web-prioridad-alta-los-avisos-de-stc-y-trafico-le-llegan-a-una-persona.md).
