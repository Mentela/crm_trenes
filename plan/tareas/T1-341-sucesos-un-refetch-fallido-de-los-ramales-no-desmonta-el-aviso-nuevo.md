---
id: T1-341
titulo: Sucesos: un refetch fallido de los ramales no desmonta el aviso nuevo ni pierde su resultado
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-131]
requisitos: [REQ-SUC-001]
requiere_humano: false
---

## Objetivo

Seguimiento de la revisión de la PR #347 (T1-131, todavía sin integrar), hallazgo preexistente. `AvisoNuevo` (`modulos/sucesos/src/web/AvisoNuevo.tsx:88-109` en `desarrollo`; `:91` en `tarea/T1-131`) elige qué mostrar mirando `ramales.isError` antes que `ramales.data`. Con react-query v5, una consulta con datos cuyo refetch falla queda con `isError` y conserva `data`. La consulta de ramales es `stale` a los 30 s (`staleTime` por omisión de `apps/web/src/main.tsx:20`) y se vuelve a pedir al volver a la ventana (`refetchOnWindowFocus`): si ese refetch falla, la pantalla pasa a `EstadoError` y desmonta `FormularioDelAviso` (`:108`). Con él se pierden el `Resultado` del alta ya registrada (el número del suceso, `:285`), el «Reintentar» del informe y el foco.

## Criterio de aceptación

- **La rama de error solo sin datos.** `AvisoNuevo` muestra `EstadoError` solo si la consulta falló y no hay `data`. Con `data` de una lectura anterior y un refetch fallido, sigue mostrando el formulario (o el resultado) con los ramales que tenía; si se quiere avisar la falla, sin desmontar nada.
- **Test de componente `REQ-SUC-001` (nuevo, en `src/web/AvisoNuevo.test.tsx`):** se registra un aviso y se ve el resultado con su número; después la consulta de ramales se vuelve a pedir (invalidándola o con un evento de foco) y falla; el resultado sigue a la vista con el mismo número, «Reintentar» (si estaba) sigue y el foco no se pierde. Falla con el código de hoy.
- **Sin cambiar asserts de tests existentes.** «si la red no responde, lo dice y deja reintentar» (`AvisoNuevo.test.tsx:92`, sin datos previos) sigue pasando igual. Si alguno tuviera que cambiar, la tarea pasa a humana y se dice por qué.
- `pnpm verificar` y el e2e de sucesos (`pnpm --filter @crm/web e2e`) en verde.

## Fuentes

- Revisión de la PR #347 (T1-131), 2026-12-16, hallazgo preexistente.
- WCAG 2.2: 2.4.3 (orden del foco) y 3.2.2 (al recibir datos no cambia el contexto); skill `delta4c-dev:ui`.
- Código leído en `origin/desarrollo` (`ebe2311`) y en `origin/tarea/T1-131` (`03dcdff`): `modulos/sucesos/src/web/AvisoNuevo.tsx` y `AvisoNuevo.test.tsx`; `apps/web/src/main.tsx`.

## Notas

- Creada el 2026-12-16 por [T1-339](T1-339-plan-seguimientos-de-las-pr-341-a-353.md).
- **Automática:** un componente del módulo y un test nuevo, sin cambiar asserts. Depende de [T1-131](T1-131-sucesos-aviso-con-el-nombre-del-ramal.md) (automática), cuya PR #347 toca el mismo archivo y todavía no se integró.
- [T1-327](T1-327-sucesos-aviso-nuevo-alta-sin-confirmar-ahora-con-nombre-reintento-tras-409-y-un-solo-anuncio.md) y [T1-332](T1-332-sucesos-el-aviso-nuevo-usa-el-pie-de-error-y-el-giro-de-carga-de-crm-ui.md) también tocan `AvisoNuevo.tsx`: conviene tomarlas en serie.
