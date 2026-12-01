---
id: T1-186
titulo: Plan: historial de auditoría para la exportación de sucesos y seguimientos de las PR 198 a 204
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que decidió la revisión de la PR #199 (T1-75, exportación del expediente de un suceso para una autoridad y del módulo completo), sesión de revisión del 2026-12-01, aplicado por la regla de delegación de Lorenzo (se aplica la recomendación de la sesión; `plan/decisiones.md`, «Aceptadas por delegación»), y los seguimientos de las revisiones de las PR #198, #201, #202, #203 y #204.

## Criterio de aceptación

- `plan/decisiones.md`, sección «Aceptadas por delegación (revisar al cierre del proyecto)»: una fila por cada uno de los puntos 1 a 4 de la revisión de la #199 (fecha 2026-12-01, opción elegida y alternativas):
  1. T1-75 no lee `auditoria.registro` con SQL desde `modulos/sucesos` (CLAUDE.md: «nunca tablas de otro esquema»); sale sin `historial_de_auditoria.json` y el historial lo agregan T1-187 y T1-188. Sin ADR: la regla ya está en CLAUDE.md.
  2. Evidencias: el expediente para una autoridad lleva los archivos con su huella; la exportación general del módulo, solo la fila con su huella.
  3. `manifiesto.json` lista todos los archivos del paquete, también `contenidos_de_documentos.json`, con su huella.
  4. Datos personales (Ley 25.326): en la exportación general los textos libres (comunicaciones, avisos) salen solo con el rol `datos_reservados`, y sin él como «[reservado]»; en el expediente para la autoridad salen completos.
- Tareas nuevas:
  - T1-187 (`plataforma/auditoria`, humana): `historialDeRecursos(tipo, ids, empresa)` filtrado por empresa y ramal y sin los motivos de las exportaciones de otras autoridades.
  - T1-188 (`modulos/sucesos`, humana; depende de T1-75 y T1-187): `historial_de_auditoria.json` en las exportaciones de T1-75 con la lectura de T1-187.
  - T1-189 (`modulos/sucesos`, humana; depende de T1-75): límites del expediente para una autoridad (`POST`), tests de sus errores 409 y 503, textos libres que faltan reservar y la decisión sobre las huellas de los textos reservados (lo que dejó abierto la revisión de seguridad de la rama de T1-75; el `GET` ya tiene `no-store` y límite de concurrencia).
  - T1-190 (`modulos/bienes`, automática): marca no cromática de los tramos cortos a 375 px, rombos de los extremos dentro de la tira y `ubicar` de `capa.ts` sin reusar la ubicación de otro km (#202).
  - T1-191 (`apps/web`, automática; depende de T1-176): bien fuera de la concesión en la API de prueba de bienes con su e2e (#202) y reloj por vencer normal y compacto en `/sistema-de-diseno` (#204).
  - T1-192 (`modulos/exportacion`, humana; depende de T1-148): un `sub` fuera del formato da 403 y no 500, y el test de 422 comprueba que no registra nada (#201).
  - T1-193 (`plataforma/ui`, automática; depende de T1-176): la cifra del reloj compacto no desborda su columna (#204).
  - T1-194 (`modulos/ambiente`, automática; depende de T1-179): el test `vencido=true` de `pedidosEnUnaFoto.test.ts` discrimina la regresión (#203).
  - T1-195 (`plataforma/archivos`, humana; depende de T1-164): `existe()` no confunde un bucket inexistente con una versión borrada (#198).
- Ninguna tarea automática depende de una humana pendiente (T0-30 inst. 9, ADR 0012).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisión de la PR #199 (T1-75), sesión de revisión del 2026-12-01; regla de delegación de Lorenzo (`plan/decisiones.md`).
- Revisión de la PR #198 (T1-164); seguimientos de las PR #201 (T1-148), #202 (T1-102) y de la tanda de #203 (T1-179) y #204 (T1-176).
- Verificado contra `origin/desarrollo` (`f0c899d`): `plataforma/auditoria/src/index.ts`, `auditar.ts` y `db/migraciones/0001-registro.sql`; `modulos/bienes/src/web/bienes.css` y `src/aplicacion/capa.ts`; `apps/web/e2e/api-bienes-falsa.ts` y `src/paginas/SistemaDeDiseno.tsx`; `plataforma/ui/src/componentes/reloj.css` y `plataforma/ui/src/estilo/tokens.css`; `plataforma/archivos/src/exportaciones.ts` y `s3.ts`; `modulos/exportacion/db/migraciones/0003-pedido-congelado-por-estado.sql`. Lo que todavía no está en `desarrollo`, contra las ramas de sus PR abiertas: `origin/tarea/T1-75`, `T1-148`, `T1-164`, `T1-176` y `T1-179`.

## Notas

- Creada el 2026-12-01; `hecha` al integrarse.
- El archivo de T1-75 no se toca en esta PR (para no chocar con la rama de la #199, que ya anota en sus Notas que el historial va en T1-188): la rama de la #199 lo ajusta (sin historial) y así no choca con esta. REQ-SUC-017 pide el historial de auditoría en el expediente: queda `hecho` con T1-188, no con T1-75.
- El punto 5 de la revisión (bajos): los tests de aislamiento por empresa y ramal van en la rama de la #199; el límite de `GET /sucesos/exportacion` queda en T1-189, que se cierra si la rama lo resuelve.
- T1-189 es humana porque depende de T1-75 (humana, en PR abierta) y no se puede hacer sin ella: la ruta existe solo en esa rama (ADR 0012, consecuencias; T0-30 inst. 9).
- Del bajo de la #198 hay una sola tarea (T1-195): figura en la revisión de la #199 y en el relevo.
- Los puntos 2 a 4 de la revisión de la #199 (evidencias, `manifiesto.json`, textos libres) y los tests de aislamiento del punto 5 los cubre la rama de la #199 (T1-75); quedan anotados en la Nota de T1-75 para que no dependan solo de `plan/decisiones.md`.
