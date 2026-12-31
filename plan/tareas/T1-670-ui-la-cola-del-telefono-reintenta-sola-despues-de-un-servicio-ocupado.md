---
id: T1-670
titulo: UI: la cola del teléfono reintenta sola después de un servicio ocupado
etapa: 1
modulo: plataforma/ui
estado: lista
depende: [T1-665, T1-683]
requisitos: []
requiere_humano: true
---

## Objetivo

Lo cargado sin conexión se envía solo cuando vuelve la señal. Si el servidor contesta que está ocupado (503), la cola se detiene hasta que la persona vuelve a intentar, y lo cargado queda en el teléfono.

## Criterio de aceptación

- Después de un 503 la cola reintenta sola, respetando la espera que indica el servidor (`Retry-After`). Sin ese dato usa una espera que crece, con tope (tests con reloj simulado).
- Reintenta con la misma `Idempotency-Key`, así no se duplica nada ([T1-665](T1-665-ambiente-prioridad-alta-la-clave-de-un-archivo-se-anota-antes-de-subirlo.md)).
- Si un envío directo recibe cualquier 5xx o se corta la conexión, y la persona vuelve a guardar lo mismo, va con la misma clave. Hoy `enviarOEncolar` (`src/sinConexion/escritura.ts`) genera otra cada vez: si el servidor había guardado y la respuesta se perdió, quedan **dos registros**, y un punto no se puede borrar (tests con 500, con 503 y con el corte).
- Si la persona cambió algo antes de volver a guardar, va con una clave nueva: con la misma recibiría 422 (test).
- `enviarOEncolar` acepta la clave de una entrada anterior. Si el contenido no cambió, reintenta con esa clave y el servidor contesta lo ya guardado (test).
- La persona ve que está pendiente y que se va a reintentar, y puede hacerlo a mano.
- Un rechazo definitivo (400, 403, 409, 422) no se reintenta solo.
- Si el servidor contesta un 500 varias veces al mismo envío, ese queda aparte y a la vista, sin borrarse, y el próximo sale. Hoy la cola se detiene en él para siempre. La nota dice qué pasa con un envío que depende de otro anterior (test).
- Si hay que cambiar un texto de ambiente, va en otra tarea de ese módulo.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; `plataforma/ui/src/sinConexion/cola.ts`

## Notas

- **Prioridad media, antes de cargar datos reales.**
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31.
- Ajustada el 2026-12-31 por [T2-114](T2-114-plan-seguimientos-de-las-pr-663-y-665.md): suma el envío directo que se vuelve a guardar (nota de T1-665, PR #668).
- Ajustada el 2026-12-31 por [T2-115](T2-115-plan-seguimientos-de-la-pr-668.md): la misma clave vale para cualquier 5xx o corte, cambia el plazo y espera a [T1-683](T1-683-ambiente-prioridad-alta-un-numero-fuera-de-rango-no-traba-la-cola-del-telefono.md) (revisión de la PR #668).
- Ajustada el 2026-12-31 por [T2-122](T2-122-plan-partida-de-t2-17-y-seguimientos-de-la-pr-673.md): suma el envío que siempre falla (nota de T1-683).
- Ajustada el 2026-12-31 por [T2-123](T2-123-plan-la-frontera-con-la-seguridad-vital-y-seguimientos.md): suma la clave de una entrada anterior, que usa [T1-694](T1-694-ambiente-prioridad-alta-corregir-sin-cambios-no-deja-dos-registros.md) (revisión de la PR #680).
