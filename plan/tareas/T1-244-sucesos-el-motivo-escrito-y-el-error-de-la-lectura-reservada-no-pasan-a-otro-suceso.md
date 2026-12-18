---
id: T1-244
titulo: Sucesos: el motivo escrito y el error de la lectura reservada no pasan a otro suceso del detalle
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-214]
requisitos: [REQ-SUC-024]
requiere_humano: true
---

## Objetivo

Pedido de la sesión de revisión del 2026-12-09 sobre la PR #243 (T1-214), decidido por delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación», fila «Paso 6 del e2e de datos reservados y la `key` del detalle»). El paso 6 del journey de T1-214 (`apps/web/e2e/sucesos.spec.ts` en `origin/tarea/T1-214`, `1bed233`, líneas 663 a 697) pasa a otro suceso después de leer, pero no prueba que la `key={ruta}` de `<LecturaReservada>` (`modulos/sucesos/src/web/DetalleDelSuceso.tsx`, línea 512) sea lo que limpia el estado: las Notas de T1-214 dicen que no se pudo comprobar que el test falla sin la `key`. La `key` se cubre acá, en el módulo, con tests de componente.

Ya cubierto (sin duplicar): T1-87 sumó en `modulos/sucesos/src/web/DetalleDelSuceso.test.tsx` (`describe` «al pasar a otro suceso sin salir de la página», líneas 611 a 667 en `origin/desarrollo`, `a43ebf2`) dos tests con el componente `Navegable` (líneas 176 a 186: cambia `params.id` sin volver a montar el detalle, como el router): «lo leído de un suceso se va al pasar a otro que ya estaba en la caché y vuelve el botón» (línea 630) y «si la lectura llega después de pasar a otro suceso, no se muestra bajo ese suceso» (línea 648). Según las Notas de T1-87, fallaban antes de la corrección. Falta lo demás del estado de `LecturaReservada` (`src/web/LecturaReservada.tsx`, líneas 30 a 34): `etapa` «motivo» con el motivo escrito sin enviar, `faltaMotivo` y el `error` de una lectura rechazada.

## Criterio de aceptación

- Tests de componente nuevos en `modulos/sucesos/src/web/DetalleDelSuceso.test.tsx` (ya tiene `// @vitest-environment jsdom` en la línea 1), dentro del `describe` «al pasar a otro suceso sin salir de la página», con `Navegable` y `dosSucesos` como los existentes, y REQ-SUC-024 en el título:
  - con el motivo escrito y sin enviar (campo «Motivo de la consulta» abierto), al cambiar de suceso el otro muestra «Ver datos reservados», sin el campo abierto ni el texto escrito; al volver a abrirlo, el campo está vacío;
  - con el error de «Escribí para qué necesitás verlos» (`aria-invalid`), al cambiar de suceso el campo del otro no queda inválido ni con el mensaje;
  - con la lectura rechazada (la alerta «No pudimos traer los datos reservados»), al cambiar de suceso la alerta no aparece bajo el otro.
- Cada test nuevo falla si se saca la `key={ruta}` de `DetalleDelSuceso.tsx` (y el de la línea 630 también): se prueba a mano, se vuelve a poner y se anota en Notas con el resultado de cada test. Si alguno pasa igual sin la `key`, se explica por qué o se lo reescribe para que dependa de ella.
- Solo se agregan tests: ningún assert existente se cambia ni se afloja (`CLAUDE.md`, «Reglas de la casa»). Si hiciera falta tocar uno, la tarea se detiene y lo dice en la PR.
- No cambia el código de la pantalla: la `key` ya está. Si un test muestra que falta algo (por ejemplo, un estado que la `key` no limpia), se corrige en `LecturaReservada.tsx` con la skill `impeccable` y `/delta4c-dev:ui`, y entonces corre también el e2e de sucesos.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #243 (T1-214), sesión del 2026-12-09; Notas de T1-214 (`origin/tarea/T1-214`, `1bed233`); Notas de T1-87 (`plan/tareas/T1-87-sucesos-lectura-de-datos-reservados.md`, corrección de la revisión de la PR #219).
- REQ-SUC-024 y REQ-SUC-007; Ley 25.326 (lo leído de un suceso no queda bajo el encabezado de otro).
- Verificado contra `origin/desarrollo` (`a43ebf2`): `modulos/sucesos/src/web/DetalleDelSuceso.tsx` (comentario y `key={ruta}`, líneas 510 a 512), `LecturaReservada.tsx` (estado, líneas 30 a 34; motivo y error, líneas 119 a 132) y `DetalleDelSuceso.test.tsx` (líneas 1, 176 a 186 y 611 a 667); contra `origin/tarea/T1-214` (`1bed233`): `apps/web/e2e/sucesos.spec.ts` (paso 6, líneas 663 a 697).

## Notas

- Creada por T1-243 (2026-12-09).
- Humana por la dependencia: depende de T1-214 (humana, PR #243 sin integrar), y una automática no puede depender de una humana (ADR 0012, «Contexto», punto 1; T0-30, criterio 9). Por lo demás sería automática: solo agrega tests y no toca asserts existentes (la regla de T1-228, humana por reemplazar tests, no aplica).
- Lo del paso 6 que es de `apps/web` (axe en sus dos estados y los 400 de esquema de la API de prueba) va en T1-245: un módulo por tarea.
- Plan (2026-12-18): solo tests de componente en `modulos/sucesos/src/web/DetalleDelSuceso.test.tsx`, dentro del `describe` «al pasar a otro suceso sin salir de la página», con `Navegable` y `dosSucesos`; un ayudante `abrirElMotivoDelPrimero` deja el suceso 2 en la caché, pasa al 1 y abre el campo del motivo. Sin cambios en la pantalla.
- Hecho: tres tests nuevos con REQ-SUC-024 en el título: el motivo escrito sin enviar (vuelve «Ver datos reservados», sin el campo ni el texto; al reabrirlo, el campo está vacío), la falta de motivo (el campo del otro suceso no queda con `aria-invalid` ni con «Escribí para qué necesitás verlos») y la lectura rechazada con 403 (la alerta «No pudimos traer los datos reservados» no aparece bajo el otro suceso, ni al volver a abrir el campo). Ningún assert existente cambió. Cada assert negado va precedido de uno positivo (el botón o el campo están) para no pasar en vacío.
- Prueba sin la `key={ruta}` (sacada a mano en `DetalleDelSuceso.tsx` y vuelta a poner, `git checkout`): fallan los cinco tests del `describe`: «lo leído… y vuelve el botón» (lo leído sigue: `not.toContain("María Testigo")`), «si la lectura llega después…» (no vuelve el botón), y los tres nuevos (no vuelve el botón: el campo sigue abierto). Para confirmar que los asserts propios de cada estado también dependen de la `key`, se repitió sin la `key` y sin los asserts del botón (en una copia de trabajo descartada): fallan igual, el del motivo porque el campo sigue abierto, el de la falta de motivo por `aria-invalid="true"` y el de la lectura rechazada porque la alerta sigue. Con la `key`, los cinco pasan.
- `LecturaReservada.tsx` no necesitó cambios: la `key` limpia todo su estado, así que no corresponde el e2e de sucesos.
- Revisión: el entorno de esta corrida no tiene herramienta de subagentes; la revisión de código se hizo con el rol de `revisor-codigo` sobre el diff, sin problemas (solo tests; sin `skip` ni `only`; asserts negados con su positivo previo).
- Verificación (2026-12-18): `pnpm verificar` con `DATABASE_URL=…/crm_t1_244`: lint, typecheck, límites y trazabilidad en verde (`trazabilidad: ok (277 requisitos, 91 hechos, 102 con test)`). En las dos corridas completas de Vitest el contenedor de Postgres compartido lo reinició otro agente a mitad de camino («the database system is shutting down», `Connection terminated unexpectedly`): fallaron 5 y 2 tests de archivos que esta tarea no toca. Vueltos a correr esos archivos con la base estable: 10 de 11 en verde, y `plataforma/db/src/limpieza.test.ts` en verde 9/9 dos veces seguidas una vez que no hubo bases de prueba de otros agentes en el clúster compartido (el test barre las bases viejas de todo el clúster). `DetalleDelSuceso.test.tsx` pasa completo.
