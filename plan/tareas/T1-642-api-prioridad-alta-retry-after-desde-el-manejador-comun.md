---
id: T1-642
titulo: API: prioridad alta: el manejador común pone `Retry-After` en todo error que diga cuánto esperar
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-640]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Con [T1-640](T1-640-auditoria-prioridad-alta-tope-general-de-espera-de-la-cabeza.md), cualquier escritura auditada puede contestar 503 `auditoria-ocupada`. El encabezado `Retry-After` lo pone hoy cada ruta, y solo algunas de bienes y de sucesos lo hacen. El manejador común de errores (`apps/api/src/app.ts:134`) lo tiene que poner para todas.

## Criterio de aceptación

- Un `ErrorDeDominio` que trae `reintentarEnSegundos` sale con `Retry-After` con ese valor, sea del módulo que sea y sin que la ruta haga nada (test por una ruta real de otro módulo, tráfico o acceso, con la cabeza de la auditoría tomada: 503 `auditoria-ocupada` con el encabezado).
- Si la ruta ya lo puso, queda uno solo, con el valor de la ruta (test con la constatación de bienes, que sigue igual).
- Un error sin ese dato, o con un valor que no es un entero mayor que cero, sale sin el encabezado. Un error que no es `ErrorDeDominio` tampoco lo lleva y sigue dando 500 (tests).
- La constatación del reclamo se prueba también con su espera por omisión, y no solo con una menor que el tope: hoy, con el tope de T1-640, sale sin el encabezado.
- El cuerpo de la respuesta y el log no cambian (test).
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; RFC 9110, `Retry-After`
- `modulos/bienes/src/aplicacion/constatacionDelReclamo.ts` (`AuditoriaOcupada`) y `modulos/bienes/src/http/fotos.ts:79` (`conReintento`): el antecedente

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final», tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión, 2026-12-30, al revisar T1-640. **Va antes de producción.** T1-640 no espera a esta: sin el encabezado, el 503 ya sale con su código.
- No toca los módulos. El encabezado que pone bienes queda redundante: sacarlo, si conviene, es otra tarea.
- Ajustada el 2026-12-30 por [T2-106](T2-106-plan-seguimientos-de-las-pr-625-637-639-y-640.md): suma la prueba con la espera por omisión. **Va enseguida después de T1-640.**
