---
id: T1-331
titulo: UI: exportar el pie de error de Campo (con su ícono) y el giro de carga de Boton para los controles propios de los módulos
etapa: 1
modulo: plataforma/ui
estado: hecha
depende: []
requisitos: []
requiere_humano: false
---

## Objetivo

Seguimiento de la PR #340 (T1-105, integrada en `desarrollo`, `3b998d9`). T1-105 pedía que los controles propios del aviso nuevo reusen el pie de error de `Campo` de `@crm/ui` (con su ícono) en vez de repetirlo, pero `@crm/ui` no lo exporta: `Campo` lo arma adentro (`plataforma/ui/src/componentes/Campo.tsx:41-42`, `<p className="campo__error">` con `CircleAlert` de lucide-react), y `modulos/sucesos` lo copió en `src/web/comun.tsx` (`IconoDeError`, `:54`, y `PieDeCampo`, `:64`, con el ícono dibujado en línea). Lo mismo con el giro de carga: `Boton` lo pone solo con `cargando` (`Boton.tsx:40`, `LoaderCircle` con `boton__giro`), y un botón que no puede usar `cargando` (porque lo deshabilita y pierde el foco) lo copia (`IconoDeCarga`, `modulos/sucesos/src/web/AvisoNuevo.tsx:781`).

## Criterio de aceptación

- **Pie de error exportado.** `@crm/ui` exporta un componente (por ejemplo `PieDeError`, con `id` y el mensaje) que dibuja el mismo marcado que el pie de `Campo` (`p.campo__error` con el ícono `aria-hidden`), y `Campo` lo usa: el marcado de `Campo` no cambia (los tests de `Campo` pasan sin tocarlos).
- **Giro de carga exportado.** `@crm/ui` exporta el ícono del giro (por ejemplo `GiroDeCarga`, el `LoaderCircle` con `boton__giro` y `aria-hidden`) para botones que no usan `Boton cargando`, y `Boton` lo usa. Sigue quieto con `prefers-reduced-motion` (la regla de `boton__giro` no cambia).
- Los dos salen por `plataforma/ui/src/index.ts` con su JSDoc (cuándo usarlos en vez de `Campo` o de `Boton cargando`).
- **Tests nuevos** de componente en `plataforma/ui` (con `// @vitest-environment jsdom`): el pie tiene el `id` pedido, la clase y el ícono decorativo; el giro tiene `boton__giro` y `aria-hidden`; `Campo` y `Boton cargando` siguen dibujando lo mismo.
- La página del sistema de diseño (`apps/web/src/paginas/SistemaDeDiseno.tsx`) no se toca acá (otro paquete).
- `pnpm verificar` en verde; si cambia algo visible en `apps/web`, el e2e también.

## Fuentes

- Criterios y Notas de [T1-105](T1-105-sucesos-aviso-nuevo-accesible.md) (PR #340: «Pie de error compartido» y «Pasan a otras tareas»).
- Skill `delta4c-dev:ui` (componentes compartidos); WCAG 2.2: 1.4.1 y 3.3.1.
- Código leído en `origin/desarrollo` (`60d08e7`): `plataforma/ui/src/componentes/Campo.tsx`, `Boton.tsx`, `src/index.ts`; `modulos/sucesos/src/web/comun.tsx` y `AvisoNuevo.tsx`.

## Notas

- Creada el 2026-12-15 por [T1-329](T1-329-plan-seguimientos-de-las-pr-336-a-344.md).
- **Automática:** `plataforma/ui` no es zona marcada (identidad, auditoría y archivos lo son; `docs/automatizacion.md`, «Evaluar»), y no cambia el marcado de lo que ya se exporta.
- El reemplazo en sucesos es [T1-332](T1-332-sucesos-el-aviso-nuevo-usa-el-pie-de-error-y-el-giro-de-carga-de-crm-ui.md), que depende de esta.
- **Plan (2026-12-16):** 1) tests de componente nuevos en `plataforma/ui/src/componentes/pie-y-giro.test.tsx` (rojo); 2) `PieDeError.tsx` y `GiroDeCarga.tsx` con el marcado que ya armaban `Campo` y `Boton`; 3) `Campo` y `Boton` los usan; 4) export con JSDoc en `src/index.ts`; 5) `pnpm verificar`.
- **Hecho:** `PieDeError` (`id` y el mensaje como hijos; `p.campo__error` con `CircleAlert aria-hidden` y el texto en `span`; importa `campo.css`, así un control propio lo trae sin `Campo`) y `GiroDeCarga` (`LoaderCircle` con `boton__giro` y `aria-hidden`; importa `boton.css`, la regla de `prefers-reduced-motion` no cambia). `Campo` y `Boton` los usan. Los tests nuevos comparan el `outerHTML` de `Campo error` con el de `PieDeError` y el del giro de `Boton cargando` con el de `GiroDeCarga`, y que salgan por la entrada pública; los de `componentes.test.tsx` no se tocaron. Además, antes del cambio se guardó el HTML de `Campo` (con ayuda y error) y de `Boton cargando` y después dio idéntico byte a byte.
- No hay requisitos asociados (`requisitos: []`), por eso los títulos de los tests no nombran uno. No es un patrón nuevo: no se suma ejemplo a `docs/arquitectura.md`. Nada visible cambia en `apps/web` (mismo marcado), por eso no hay e2e nuevo.
- **Revisión:** en esta sesión no había herramienta para lanzar subagentes; se aplicaron los roles `revisor-codigo` y `revisor-ui` sobre el diff sin hallazgos (el pie y el giro siguen siendo decorativos, el error se lee en texto y `Campo` lo sigue ligando por `aria-describedby`).
- La adopción en `modulos/sucesos` (`IconoDeError`, `PieDeCampo`, `IconoDeCarga`) queda para T1-332.
