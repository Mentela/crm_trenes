---
id: T1-378
titulo: Red: crm_app escribe en el esquema red lo que piden las rutas de escritura de red-ferroviaria, y nada más
etapa: 1
modulo: plataforma/red
estado: lista
depende: [T1-230]
requisitos: [REQ-PLA-007]
requiere_humano: true
---

## Objetivo

Seguimiento de T1-375 (datos de prueba), 2026-12-22. La red no se puede cargar por la API: `modulos/red-ferroviaria` solo tiene rutas `GET` y `crm_app` solo tiene `SELECT` en `red` ([T1-230](T1-230-red-prioridad-alta-crm-app-lee-la-red-con-usage-y-select-y-nada-mas.md)). Esa tarea dejó dicho que quien monte una escritura abre la de los permisos. Es esta; las rutas son [T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md).

## Criterio de aceptación

- Migración nueva en `plataforma/red/db/migraciones` que otorga a `crm_app`, con `plataforma.otorgar_a_app`, solo lo que usan las escrituras de `src/escritura.ts` que montan T1-379 y [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md). La cabecera de `0003-app-lee-la-red.sql` lista lo que hace falta: `INSERT` en las tablas que escribe; `INSERT` en `calibracion` por los triggers; `UPDATE` en las versionadas. Nunca `DELETE`, `TRUNCATE` ni privilegios por defecto.
- Tests con `REQ-PLA-007` en el título y la credencial `crm_app`: cada escritura que montan esas dos tareas funciona, y todo lo demás da `42501`.
- `permisos.test.ts` fija hoy que la aplicación solo lee. Los asserts que cambian son los de los privilegios que se otorgan acá: la PR los lista uno por uno y no afloja ningún otro.
- `pnpm verificar` en verde.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §1; [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md); `plan/decisiones.md`, 2026-12-09, «Permisos de `crm_app` sobre el esquema `red`».

## Notas

- **Humana:** abre a la aplicación la historia de la red, que esa decisión dejó cerrada hasta que hubiera rutas.
