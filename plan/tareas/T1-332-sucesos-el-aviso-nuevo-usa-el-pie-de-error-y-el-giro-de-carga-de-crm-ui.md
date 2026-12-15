---
id: T1-332
titulo: Sucesos: los controles propios del aviso nuevo usan el pie de error y el giro de carga que exporta @crm/ui, sin copias
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-331]
requisitos: [REQ-SUC-001]
requiere_humano: false
---

## Objetivo

Seguimiento de la PR #340 (T1-105). Cuando [T1-331](T1-331-ui-exportar-el-pie-de-error-de-campo-y-el-giro-de-carga-para-controles-propios.md) exporte el pie de error de `Campo` y el giro de carga de `Boton`, sacar las copias que T1-105 dejó en el módulo: `IconoDeError` (`modulos/sucesos/src/web/comun.tsx:54`) y `PieDeCampo` (`:64`), e `IconoDeCarga` (`src/web/AvisoNuevo.tsx:781`, dibujado en línea «sin sumar lucide-react como dependencia del módulo»).

## Criterio de aceptación

- `comun.tsx` usa el pie de error que exporta `@crm/ui` en lugar de `IconoDeError` y `PieDeCampo`, que se borran; los radios de `CampoSiNo` siguen con su `aria-describedby` y `aria-invalid`.
- `BotonReintentar` (`AvisoNuevo.tsx:789`) usa el giro que exporta `@crm/ui` en lugar de `IconoDeCarga`, que se borra; de paso, el JSDoc de `BotonReintentar` que quedó encima del de `IconoDeCarga` (`:772-777`) vuelve a quedar sobre su función.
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
