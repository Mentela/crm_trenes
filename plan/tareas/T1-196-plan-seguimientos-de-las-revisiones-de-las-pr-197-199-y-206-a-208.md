---
id: T1-196
titulo: Plan: seguimientos de las revisiones de las PR 197, 199 y 206 a 208
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan los seguimientos de las revisiones de las PR #197 (T1-70), #199 (T1-75), #206 (T1-182), #207 (T1-133) y #208 (T1-183), decididos en la sesión de revisión del 2026-12-01 y aplicados por la regla de delegación de Lorenzo (se aplica la recomendación de la sesión; `plan/decisiones.md`, «Aceptadas por delegación»).

## Criterio de aceptación

- `plan/decisiones.md`, sección «Aceptadas por delegación (revisar al cierre del proyecto)»: una fila por cada seguimiento (fecha 2026-12-01, opción elegida y alternativas).
- Tareas nuevas, una por módulo:
  - T1-197 (`plataforma/identidad`, humana; depende de T1-75): el verificador rechaza `concesionario` combinado con `subcontratista` u `operador` (#199).
  - T1-198 (`modulos/red-ferroviaria`, automática; depende de T1-70): `pedirDesafectacion` rechaza un tramo con una versión de progresivas posterior al día del pedido y relee las versiones tras tomar el lock (#197).
  - T1-199 (`modulos/bienes`, humana; depende de T1-133): el informe conjunto lee la identidad de los ocupantes de un bien que cambió de línea antes del cierre, y se corrige la nota «Queda abierto» de T1-133 (#207).
  - T1-200 (`plataforma/auditoria`, humana; depende de T1-182): `comprobarRegistro` devuelve `antes` y `despues` solo si la huella coincide, y `lote` exige un entero ≥ 1 (#206).
  - T1-201 (`plataforma/db`, humana, prioridad alta; depende de T1-183): la exportación valida `IDENTIFICADOR` sobre `aExportar` (#208).
- Ninguna tarea automática depende de una humana pendiente (T0-30 inst. 9, ADR 0012).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Sesión de revisión del 2026-12-01: seguimientos de las PR #197, #199, #206, #207 y #208; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`bb97b5c`): `plataforma/identidad/src/permisos.ts` y `verificador.ts`; `modulos/sucesos/src/aplicacion/exportacion.ts` y `avisos.ts`; `modulos/red-ferroviaria/src/aplicacion/desafectacion.ts`, `redALaFecha.ts` y `progresivas.ts`; `modulos/bienes/src/aplicacion/ocupaciones.ts`; `plataforma/auditoria/src/verificar.ts`. Lo que todavía no está en `desarrollo`, contra las ramas de sus PR: `origin/tarea/T1-133` (`491bd6e`), `origin/tarea/T1-182` (`0e97acc`) y `origin/tarea/T1-183` (`c6216cc`).

## Notas

- Creada el 2026-12-01; `hecha` al integrarse.
- La nota «Queda abierto» de T1-133 no se corrige acá: T1-133 no está integrada (PR #207 abierta) y su archivo cambia en esa rama. Queda como criterio de T1-199.
- T1-70 (`455c64b`) y T1-75 (`bb97b5c`) ya están integradas: T1-198 es automática y T1-197 es humana solo por su módulo.
