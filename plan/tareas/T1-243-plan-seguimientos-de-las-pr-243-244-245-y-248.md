---
id: T1-243
titulo: Plan: seguimientos de las PR 243, 244, 245 y 248
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar al plan los pedidos de la sesión de revisión del 2026-12-09, decididos por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»), sobre las PR #243 (T1-214), #244 (T1-220), #245 (T1-215) y #248 (T1-175): cuatro tareas nuevas y tres filas de decisiones. No toca código.

## Criterio de aceptación

- T1-244 (`modulos/sucesos`, humana, depende de T1-214): tests de componente en `src/web/DetalleDelSuceso.test.tsx` que fallan si se saca la `key={ruta}` de `<LecturaReservada>`: el motivo escrito, el error del campo y el de la lectura no pasan a otro suceso.
- T1-245 (`apps/web`, humana, depende de T1-214): axe en los dos estados del paso 6 del journey de datos reservados (sin y con datos reservados visibles) y la lectura de la API de prueba de sucesos con los 400 de esquema de la real.
- T1-246 (`plataforma/db`, humana, depende de T1-220): `prepararDestino` sin carrera entre `lstat` y `mkdir` (`mkdir` del padre con `recursive` y del destino sin él) y la ruta resuelta en `lstat`, `readdir`, las aperturas y el `rm`, con tests.
- T1-247 (`plataforma/ui`, humana, depende de T1-215): el reloj compacto de T1-215 medido en Firefox y WebKit con Playwright (375 y 1280 px, texto y zoom al 200 %, dos temas), sin tocar `apps/web/playwright.config.ts` (archivo de control).
- `plan/decisiones.md`: tres filas del 2026-12-09 en «Aceptadas por delegación»: el corte de la cifra con un span vacío (T1-215), el `estadoConstatado` sin acta (T1-175) y el paso 6 con la `key` (T1-214).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones del 2026-12-09 de las PR #243, #244, #245 y #248; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Verificado contra `origin/desarrollo` (`a43ebf2`), `origin/tarea/T1-214` (`1bed233`), `origin/tarea/T1-220` (`b1194d4`), `origin/tarea/T1-215` (`e5c7cfe`) y `origin/tarea/T1-175` (`9ec81b5`); las líneas citadas están en cada tarea.
- ADR 0012, «Contexto», punto 1, y T0-30, criterio 9: una automática no depende de una humana.

## Notas

- Creada el 2026-12-09; `hecha` al integrarse. Ids desde T1-244: la PR #251 (T1-229, sin integrar) usa T1-229 a T1-242.
- Ya cubierto, sin duplicar:
  - **La `key` del detalle:** T1-87 (hecha) ya tiene dos tests en `DetalleDelSuceso.test.tsx` (líneas 630 y 648) que cambian de suceso sin volver a montar la página y cubren lo leído y la lectura tardía. T1-244 suma lo que falta del estado (motivo escrito, `faltaMotivo`, error) y la prueba de que todos fallan sin la `key`.
  - **axe del paso 6 y 400 de la lectura:** ninguna tarea los cubría; T1-185 y T1-132 dejaron el alta con el esquema de la real, no la lectura de T1-87, que la agrega T1-214. De ahí T1-245.
  - **Carrera y ruta resuelta de la exportación:** ninguna tarea ni fila; la fila del 2026-12-02 «Archivos de la exportación sin seguir enlaces ni pisar lo que existe» es la de T1-220. De ahí T1-246.
  - **Firefox y WebKit:** ninguna tarea; T1-191 (hecha) mide el reloj compacto en `/sistema-de-diseno` solo en Chromium. De ahí T1-247.
  - **T1-175:** la interpretación ya estaba en las Notas de T1-175 (`origin/tarea/T1-175`, «Interpretación (a validar…)»); se anota la fila de decisión, sin tarea nueva.
- Todas las tareas nuevas son humanas por su dependencia (ADR 0012, «Contexto», punto 1; T0-30, criterio 9): T1-214, T1-220 y T1-215 son humanas y no están integradas. T1-246 lo sería igual, como T1-220 (exportación con datos reservados, técnico 9.2.6). Ninguna cambia asserts existentes.
- No toca código, archivos de control ni `docs/fuentes/`.
