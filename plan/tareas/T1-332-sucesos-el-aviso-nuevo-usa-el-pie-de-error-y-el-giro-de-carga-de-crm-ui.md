---
id: T1-332
titulo: Sucesos: los controles propios del aviso nuevo usan el pie de error y el giro de carga que exporta @crm/ui, sin copias
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-331]
requisitos: [REQ-SUC-001]
requiere_humano: false
---

## Objetivo

Seguimiento de la PR #340 (T1-105). Cuando [T1-331](T1-331-ui-exportar-el-pie-de-error-de-campo-y-el-giro-de-carga-para-controles-propios.md) exporte el pie de error de `Campo` y el giro de carga de `Boton`, sacar las copias que T1-105 dejó en el módulo: `IconoDeError` (`modulos/sucesos/src/web/comun.tsx:54`) y `PieDeCampo` (`:64`), e `IconoDeCarga` (`src/web/AvisoNuevo.tsx:781`, dibujado en línea «sin sumar lucide-react como dependencia del módulo»).

## Criterio de aceptación

- `comun.tsx` usa el pie de error que exporta `@crm/ui` en lugar de `IconoDeError` y `PieDeCampo`, que se borran; los radios de `CampoSiNo` siguen con su `aria-describedby` y `aria-invalid`.
- `BotonReintentar` (`AvisoNuevo.tsx:789`) usa el giro que exporta `@crm/ui` en lugar de `IconoDeCarga`, que se borra; de paso, el JSDoc de `BotonReintentar` que quedó encima del de `IconoDeCarga` (`:772-776`) vuelve a quedar sobre su función.
- **Sin cambiar asserts de tests existentes:** los de `AvisoNuevo.test.tsx` sobre el pie de error («el pie de error de los controles propios repite el de `Campo`, con su ícono decorativo», `:425`) y sobre el giro («mientras verifica, «Reintentar» muestra el giro de carga de @crm/ui y lo quita al terminar», `:583`) pasan tal cual. Si alguno tuviera que cambiar, la tarea pasa a humana.
- Sin sumar `lucide-react` a `modulos/sucesos/package.json`.
- `pnpm verificar` y el e2e de sucesos en verde.

## Fuentes

- Notas de [T1-105](T1-105-sucesos-aviso-nuevo-accesible.md) (PR #340) y [T1-331](T1-331-ui-exportar-el-pie-de-error-de-campo-y-el-giro-de-carga-para-controles-propios.md).
- Código leído en `origin/desarrollo` (`60d08e7`): `modulos/sucesos/src/web/comun.tsx`, `AvisoNuevo.tsx` y `AvisoNuevo.test.tsx`.

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md).
- **Automática:** depende solo de T1-331 (automática); refactor del propio módulo sin cambiar tests.
- [T1-327](T1-327-sucesos-aviso-nuevo-alta-sin-confirmar-ahora-con-nombre-reintento-tras-409-y-un-solo-anuncio.md) (humana) toca los mismos archivos: conviene tomarlas en serie. Esta no depende de aquella (ninguna automática depende de una humana).
- **Plan (2026-12-17):** 1) dos tests nuevos en `AvisoNuevo.test.tsx` (rojo): el pie de error de `CampoSiNo` es byte a byte el `PieDeError` de @crm/ui (con los radios todavía con `aria-describedby` y `aria-invalid`) y el giro de «Reintentar» es byte a byte el `GiroDeCarga`; 2) `comun.tsx` usa `PieDeError` y se borran `IconoDeError` y `PieDeCampo`; 3) `BotonReintentar` usa `GiroDeCarga`, se borra `IconoDeCarga` y su JSDoc vuelve a quedar sobre la función; 4) `pnpm verificar` y e2e.
- **Hecho:** lo del plan. `PieDeCampo` se borró como pide el criterio: la ayuda (`small.campo__ayuda`) queda en línea en `CampoDeSeleccion` y `CampoDeTextoLargo`, y el error es `PieDeError` en los tres controles. Se quitó de `sucesos.css` la regla `prefers-reduced-motion` de `.sucesos-reintentar .boton__giro`: `GiroDeCarga` importa `boton.css`, que ya la tiene. `.sucesos-icono` se queda (lo usan `IconoDeReintentar` y el tablero). Los tests existentes no se tocaron (los dos nuevos se agregan aparte) y `lucide-react` no se sumó a `modulos/sucesos/package.json`: el ícono llega por @crm/ui. REQ-SUC-001 ya estaba `hecho`. No es un patrón nuevo: no se suma ejemplo a `docs/arquitectura.md`.
- **Verificación:** `pnpm verificar` en verde (470 archivos, 5173 tests). `pnpm --filter @crm/web e2e`: 167 de 168; falló `tactil.spec.ts:130` (cierre del aviso flotante del shell, a 1280 px, mide 28 px de alto en una animación), ajeno a sucesos; al repetir `tactil.spec.ts` y `sucesos.spec.ts` dieron 24 de 24.
- **Revisión:** en esta sesión no había herramienta para lanzar subagentes; se aplicaron los roles `revisor-codigo` y `revisor-ui` sobre el diff: sin hallazgos críticos ni altos (el marcado del pie y del giro es el mismo que dibujan `Campo` y `Boton`, el error sigue ligado por `aria-describedby` y el ícono es decorativo).
- **Corrección de la revisión (2026-12-17):** la ayuda en línea había quedado duplicada en `CampoDeSeleccion` y `CampoDeTextoLargo`, y ningún test cubría su id (quitar `id={d.idAyuda}` de cualquiera de las dos dejaba la suite en verde). Test nuevo en `AvisoNuevo.test.tsx` («REQ-SUC-001: la ayuda de «Gravedad» y de «Vagones afectados» existe y es la que nombra su aria-describedby»): el `aria-describedby` de los dos controles nombra `<id>-ayuda` y ese id es un `small.campo__ayuda` con texto. Antes del arreglo falló con cada una de las dos mutaciones. Después, las dos copias pasaron a un solo `PieDeAyuda` local en `comun.tsx`. No se tocó ningún test existente.
