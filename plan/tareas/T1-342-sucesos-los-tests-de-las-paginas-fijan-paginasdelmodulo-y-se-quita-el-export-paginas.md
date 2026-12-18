---
id: T1-342
titulo: Sucesos: los tests de las páginas fijan el inventario de paginasDelModulo y se quita el export paginas
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-159]
requisitos: [REQ-SUC-008, REQ-SUC-014, REQ-SUC-018, REQ-SUC-019]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #351 (T1-159, integrada en `desarrollo`, `ce291c6`), hallazgo medio. `modulos/sucesos/src/web/index.test.ts` sigue afirmando que la web monta solo el aviso nuevo, con el export `paginas` (`src/web/index.ts:81-86`), cuando `apps/web` monta `paginasDelModulo` desde T1-66 (`apps/web/src/modulos.ts:10` y `:58`). Esos asserts no prueban nada de lo que hoy se monta, y `paginas` queda vivo solo para ellos (lo dice su JSDoc). Cambiar asserts existentes no lo decide un agente (regla de la casa: los tests no se aflojan): por eso es humana.

## Criterio de aceptación

- **Asserts que cambian** (`modulos/sucesos/src/web/index.test.ts`, en `desarrollo`), cada uno listado en la PR con el antes y el después; ningún título pierde su requisito:
  - `:29`, en «REQ-SUC-018, REQ-SUC-014 y REQ-SUC-019: el parte, el registro y el plan son consultas que la CNRT también ve; los monta apps/web» (`:25`): `expect(paginas).not.toContain(pagina(ruta))` pasa a afirmar sobre `paginasDelModulo`: cada una de las tres rutas está en `paginasDelModulo` con `permiso` `leer` (y la CNRT la ve, `:28`, que se queda).
  - `:36`, en «REQ-SUC-008: el expediente es una página de lectura que la CNRT también ve (técnico 10.2)» (`:33`): igual, `/$id/expediente` está en `paginasDelModulo` con `permiso` `leer` y ancho `lectura`.
  - `:39-42`, «la web monta hoy el aviso nuevo (T1-65); el detalle queda declarado para que lo monte apps/web» (sin requisito; asserts `:40-41` sobre `paginas`): se quita o se reemplaza por uno que fije el inventario completo de `paginasDelModulo` (ruta, miga, ancho y permiso de cada página), si no alcanza con el de `:13-23`. Lo decide quien aprueba la PR.
  - `:4`: el import deja de traer `paginas`.
- **Se quita el export `paginas`** de `src/web/index.ts:81-86`, con su JSDoc. Fuera del módulo no lo importa nadie (`apps/web` importa `paginasDelModulo`; `rg "paginas }|paginas," apps modulos` lo confirma en la PR).
- El resto de los tests de `index.test.ts` y de `apps/web/src/modulos.test.tsx` pasan sin tocarlos.
- `pnpm verificar` en verde.

## Fuentes

- Revisión de la PR #351 (T1-159), 2026-12-16, hallazgo medio.
- ADR 0010 (páginas que exporta un módulo).
- Código leído en `origin/desarrollo` (`ebe2311`): `modulos/sucesos/src/web/index.ts` e `index.test.ts`; `apps/web/src/modulos.ts` y `modulos.test.tsx`.

## Notas

- Creada el 2026-12-16 por [T1-339](T1-339-plan-seguimientos-de-las-pr-341-a-353.md).
- **Humana:** cambia y quita asserts de un test existente. Ninguna automática depende de ella.
- Los `index.test.ts` de `modulos/ambiente` y `modulos/bienes` también importan un `paginas`, pero ahí es el export que monta `apps/web`: no se tocan.
- **Hecho (2026-12-18):** en `modulos/sucesos/src/web/index.test.ts` el test de REQ-SUC-018/014/019 afirma que cada ruta está en `paginasDelModulo` con `permiso: "leer"` (antes: `expect(paginas).not.toContain(...)`); el de REQ-SUC-008, que `/$id/expediente` está con `permiso: "leer"` y `ancho: "lectura"`; el import deja de traer `paginas`. Se quitó el test sin requisito «la web monta hoy el aviso nuevo (T1-65)…»: el inventario completo (ruta, miga, ancho y permiso) ya lo fija el de REQ-SUC-001, así que no se lo reemplaza. Se quitó el export `paginas` y su JSDoc de `src/web/index.ts`; `rg "paginas }|paginas," apps modulos` no muestra a nadie que lo importe de `@crm/sucesos/web`. `apps/web` no se tocó. Los requisitos no cambian de estado (los que están `en-curso` dependen de otras tareas).
- **Test nuevo (sin requisito):** «exporta solo paginasDelModulo, lo que monta apps/web (T1-66); el viejo export paginas de T1-65 ya no existe» (`Object.keys` del módulo web), que fija el criterio «se quita el export `paginas`»: falla con el `index.ts` anterior y pasa sin el export. El pre-commit (tests-que-no-se-aflojan) contaba 4 asserts sacados y 3 puestos; con este son 4 y 4, sin usar `PERMITIR_TESTS`.
