---
id: T1-140
titulo: Sucesos: datos reservados del detalle con una consulta por sección y enlaces de teléfono con su texto visible
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-37]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar dos hallazgos de la revisión de la PR #161 (T1-37, detalle del suceso) en `src/web/DetalleDelSuceso.tsx`: la sección «Datos reservados» junta dos consultas en un solo estado, así que un error de una tapa a la otra, y los enlaces de teléfono de los contactos tienen un nombre accesible que no empieza por su texto visible.

## Criterio de aceptación

- **Una consulta por parte de la sección.** En «Datos reservados», el conteo de personas (`/personas/cantidad`: testigos, víctimas, lesiones) y el de pedidos de informe (`/pedidos-de-informe/cantidad`: pedidos, descargos) muestran cada uno su propio cargando, error y reintento. Un 403 (o cualquier error sin reintento) en una no tapa los datos de la otra ni le quita su reintento. Tests en `src/web/DetalleDelSuceso.test.tsx`:
  - personas responde 403 y pedidos responde bien → se ven los conteos de pedidos y el aviso de personas, sin reintento en personas;
  - pedidos falla con un error que se puede reintentar y personas con 403 → pedidos ofrece su reintento y reintentar vuelve a pedir solo pedidos;
  - el caso inverso de cada uno.
- **WCAG 2.5.3 (Label in Name).** Los enlaces `tel:` de los contactos de los avisos tienen un nombre accesible que contiene el texto visible «{nombre} {telefono}» seguido (p. ej. `{nombre} {telefono}, llamar ({tipo})`), o no llevan `aria-label` y el tipo va en texto visible u oculto después. Test que busque el enlace por su rol y por un nombre que contenga «{nombre} {telefono}».
- Pasa `axe` en los tests del componente que ya lo usan y `pnpm verificar`.

## Fuentes

- Revisión de la PR #161 (T1-37), 2026-11-30.
- WCAG 2.2: 2.5.3 Label in Name; skill `/delta4c-dev:ui`; Ley 25.326 (datos reservados).

## Notas

- Creada por T1-139 (2026-11-30).
- Plan (T1-140): (1) tests de componente que fallan para cada criterio; (2) partir «Datos reservados» en dos `Seccion` (la pieza de `secciones.tsx` que ya usan avisos, normalización y convenio), una por consulta; (3) cambiar el `aria-label` de los enlaces `tel:` para que empiece por el texto visible.
- Hecho: en `src/web/DetalleDelSuceso.tsx` el conteo de personas y el de pedidos de informe son dos `Seccion` con su propio cargando («Contando las personas…» / «Contando los pedidos de informe…»), su error («No pudimos contar las personas» / «… los pedidos de informe») y su reintento, que vuelve a pedir solo esa consulta; un 401/403 no ofrece reintento (`sePuedeReintentar`). Los enlaces `tel:` dicen `{nombre} {telefono}, llamar ({tipo})` (WCAG 2.5.3).
- Tests en `src/web/DetalleDelSuceso.test.tsx`: 403 en personas con pedidos bien y al revés; error reintentable en pedidos con 403 en personas (reintentar pide solo pedidos) y al revés; una parte cargando mientras la otra muestra sus conteos; nombre accesible de cada enlace `tel:` empieza por su texto visible. Los dos tests que nombraban el enlace por su `aria-label` anterior esperan ahora el nombre nuevo (mismo assert exacto, cambia el texto que pide el criterio).
- Los tests de este componente no usan `axe`; la accesibilidad del detalle en los dos temas la cubre `accesibleEnLosDosTemas` en `apps/web/e2e/sucesos.spec.ts`, que pasó sin cambios.
- Sin requisitos asociados (`requisitos: []`): ninguna línea de `plan/requisitos/` cambia. No hace falta patrón nuevo en `docs/arquitectura.md`.
