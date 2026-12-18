---
id: T1-341
titulo: Sucesos: un refetch fallido de los ramales no desmonta el aviso nuevo ni pierde su resultado
etapa: 1
modulo: modulos/sucesos
estado: hecha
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
- **Plan (2026-12-17):** tamaño chico. (1) Test de componente que reproduce: con datos previos, invalidar la consulta `["red", "ramales"]` con la red rota y comprobar que el resultado, «Reintentar» y el foco siguen; (2) en `AvisoNuevo` elegir la rama de error por la falta de `data` y no por `isError`; (3) `pnpm verificar` y e2e de sucesos.
- **Hecho:** `AvisoNuevo.tsx` muestra `EstadoError` solo si la consulta de ramales no tiene `data` (`ramales.data === undefined` tras descartar `isPending`), con el porqué en un comentario. Con datos de una lectura anterior y un refetch fallido se sigue mostrando el formulario o el resultado con esos ramales; no se agregó un aviso de la falla (el criterio lo deja opcional) para no cambiar el contexto (WCAG 3.2.2).
- **Tests nuevos (`src/web/AvisoNuevo.test.tsx`, bloque «T1-341»), los tres `REQ-SUC-001`:** el resultado registrado sigue con su número y el foco en su título; el «Reintentar» del informe tras un 409 sigue (mismo nodo) con el foco; el formulario a medio llenar conserva lo escrito y el foco en el km. Los tres fallaban con el código anterior (`expected <p class="estado__titulo"> to be null`). El refetch se provoca con `invalidateQueries` y se espera una tarea aparte porque el `notifyManager` de TanStack Query avisa a los componentes con `setTimeout`. No se cambió ningún assert existente; «si la red no responde, lo dice y deja reintentar» pasa igual.
- **Fuera de alcance (anotado, no hecho):** si el refetch responde bien pero con `lineas: []`, la pantalla pasa a `EstadoVacio` y desmonta el resultado; es una respuesta válida de la API (alcance revocado) y no lo pide esta tarea.
- **Verificación:** `pnpm verificar` exit 0 (470 archivos, 5159 tests); `pnpm --filter @crm/web e2e` exit 0 (168 passed).
- **Revisión:** sin herramienta de subagentes en esta sesión, la revisión con el rol `revisor-codigo` y `revisor-ui` se hizo en el mismo contexto, contra este criterio; sin problemas confirmados.
- **Revisión de la PR #363 (hallazgo bajo, preexistente, 2026-12-17):** el mismo patrón (`isError` antes de mirar `data`) seguía en otras pantallas del módulo. Se corrigió igual que en `AvisoNuevo`: la rama de error se elige por la falta de `data` (`x.data === undefined` tras descartar `isPending`) en `PlanDeRespuesta.tsx` (situación del plan), `DetalleDelSuceso.tsx` y `ExpedienteDelSuceso.tsx` (el suceso), `ParteDiario.tsx` (el parte) y `secciones.tsx` (`Seccion` y `estadoDeTabla`, que usan las secciones del detalle, del expediente y las tablas del plan). Con datos de una lectura anterior y un refetch fallido se sigue mostrando lo leído, sin desmontar ni mover el foco (WCAG 2.4.3 y 3.2.2).
- **Tests nuevos (bloques «T1-341»), los seis fallaban antes del arreglo (`expected <p class="estado__titulo"> to be null`):** `REQ-SUC-019` (plan) y `REQ-SUC-021` (tabla de simulacros, por `estadoDeTabla`) en `PlanDeRespuesta.test.tsx`; `REQ-SUC-018` en `ParteDiario.test.tsx`; `REQ-SUC-001` (el suceso) y `REQ-SUC-003` (sección de avisos, por `Seccion`) en `DetalleDelSuceso.test.tsx`; `REQ-SUC-010` en `ExpedienteDelSuceso.test.tsx`. Los ayudantes `conRutasQueFallan` y `refetchFallido` quedaron en `pruebas.test-utils.tsx`; `refetchFallido` comprueba que la consulta quedó en `error` con `data`. No se cambió ningún assert ni título existente.
