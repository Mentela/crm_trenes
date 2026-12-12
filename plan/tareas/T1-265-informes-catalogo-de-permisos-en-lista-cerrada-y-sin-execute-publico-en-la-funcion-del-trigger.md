---
id: T1-265
titulo: Informes: el catálogo de permisos del esquema en lista cerrada con aclexplode y sin EXECUTE a PUBLIC en la función del trigger de inalterabilidad
etapa: 1
modulo: plataforma/informes
estado: hecha
depende: [T1-231]
requisitos: [REQ-PLA-009]
requiere_humano: true
---

## Objetivo

Seguimientos de la revisión de la PR #260 (T1-231), decididos por la sesión de revisión del 2026-12-10 por delegación de Lorenzo.

En `origin/tarea/T1-231` (`601635f`), el test de catálogo de `plataforma/informes/src/permisos.test.ts` («REQ-PLA-009: el catálogo muestra USAGE en el esquema y solo SELECT e INSERT sobre informes.emitidos», líneas 115 a 141) pregunta con `has_schema_privilege` y `has_table_privilege` por una lista fija de privilegios de `crm_app` sobre `informes.emitidos`: un privilegio que no está en la lista (por ejemplo MAINTAIN, de PostgreSQL 17), uno sobre otro objeto del esquema (la secuencia, una función, una tabla nueva) o uno otorgado a `PUBLIC` no lo hace fallar. Además, `informes.rechazar_cambio_de_emitido()` (`plataforma/informes/db/migraciones/0001-informes.sql`, línea 27) se crea sin revocar el EXECUTE que PostgreSQL da a `PUBLIC` en toda función nueva.

## Criterio de aceptación

- **(a) Lista cerrada.** Un test de catálogo nuevo en `plataforma/informes/src/permisos.test.ts` (REQ-PLA-009 en el título) recorre con `aclexplode` todo lo que vive en el esquema `informes`: `pg_namespace.nspacl` del esquema, `pg_class.relacl` de tablas, vistas y secuencias (con `coalesce(relacl, acldefault(…, relowner))`), `pg_attribute.attacl` de las columnas y `pg_proc.proacl` de las funciones (con `coalesce(proacl, acldefault('f', proowner))`, para ver el EXECUTE por omisión a `PUBLIC`), filtrando `grantee` = `crm_app` o `PUBLIC` (`grantee = 0`), con todos los tipos de privilegio, incluido MAINTAIN (PostgreSQL 17: `docker-compose.yml` y CI usan `postgis/postgis:17-3.5`). El resultado es exactamente {`crm_app`: USAGE en el esquema; SELECT e INSERT en `informes.emitidos`} y nada para `PUBLIC`; la lista esperada es cerrada (un privilegio de más, en cualquier objeto o para cualquiera de los dos, lo hace fallar).
- El test de las líneas 115 a 141 y el de privilegios por defecto (líneas 143 a 149) quedan como están, sin aflojarse.
- **(b) Sin EXECUTE a `PUBLIC`.** Migración nueva `plataforma/informes/db/migraciones/0003-….sql` (las aplicadas, `0001-informes.sql` y `0002-app-registra-y-lee-emitidos.sql`, no se editan) con `revoke execute on function informes.rechazar_cambio_de_emitido() from public` y un comentario que dice por qué. Sin otorgar EXECUTE a nadie: la función solo corre como trigger.
- Tests de (b), REQ-PLA-009 en el título:
  - la lista cerrada de (a) ya no muestra EXECUTE para `PUBLIC` en `rechazar_cambio_de_emitido()` (antes de la migración lo mostraba: se comprueba que el test falla sin ella);
  - los triggers siguen andando: como dueña de la base, `update`, `delete` y `truncate` sobre `informes.emitidos` siguen fallando con `restrict_violation` (23001), y como `crm_app` siguen fallando con 42501 (el caso `it.each` de las líneas 106 a 113 no cambia).
- `pnpm verificar` pasa.

## Fuentes

- Revisión del 2026-12-10 de la PR #260 (T1-231); regla de delegación de Lorenzo (`plan/decisiones.md`).
- REQ-PLA-009; ADR 0011 (grants explícitos y mínimos); arquitectura, «Inalterabilidad».
- Patrón a imitar. No hay en `origin/desarrollo` (`fee385c`) un test de `plataforma/eventos` con `aclexplode`: el catálogo que dejó T1-227 (PR #249) en `plataforma/eventos/src/permisos.test.ts` (líneas 135 a 181) usa `has_*_privilege`, y el conjunto exacto de `crm_app` en todo `eventos` con `aclexplode` sobre `nspacl`, `relacl`, `attacl` y `proacl` es un criterio de T1-248 todavía sin hacer. Las consultas con `aclexplode` que ya existen son `plataforma/auditoria/src/auditoria.test.ts`, líneas 1188 a 1207 (funciones ejecutables por `PUBLIC` con `coalesce(p.proacl, acldefault('f', p.proowner))` y `grantee = 0`), y `plataforma/db/src/lecturaDeExportacion.test.ts`, líneas 120 a 130 y 162 a 169. Se imita esa forma y el criterio de lista cerrada de T1-248.
- Verificado contra `origin/tarea/T1-231` (`601635f`): `plataforma/informes/src/permisos.test.ts` (líneas 106 a 149), `plataforma/informes/db/migraciones/0001-informes.sql` (líneas 26 a 40) y `0002-app-registra-y-lee-emitidos.sql`.

## Notas

- Creada por T1-264 (2026-12-10).
- **Humana:** toca permisos de la base (ADR 0011) y depende de T1-231, que es humana.
- Si la migración 0003 ya está tomada cuando se haga (otra tarea de `plataforma/informes`), se usa el siguiente número libre.
- **Plan (T1-265, 2026-12-10):** (1) test de lista cerrada con `aclexplode` en `permisos.test.ts`, que falla mostrando EXECUTE a `PUBLIC` en `rechazar_cambio_de_emitido()`; (2) migración `0003-trigger-sin-execute-publico.sql` con el `revoke`; (3) tests de que los triggers siguen andando como dueña (23001); (4) `pnpm verificar`.
- **Hecho:** test «el catálogo completo del esquema informes (aclexplode)…» recorre `nspacl` (con `acldefault('n', …)`), `relacl` de tablas, particionadas, vistas, vistas materializadas, foráneas y secuencias (con `acldefault('r'|'s', relowner)`), `attacl` de columnas y `proacl` (con `acldefault('f', proowner)`), filtrando `crm_app` y `PUBLIC`, con todos los tipos de privilegio; espera exactamente USAGE en el esquema y SELECT e INSERT en `informes.emitidos`. Sin la migración 0003 falló con `PUBLIC` EXECUTE en `funcion informes.rechazar_cambio_de_emitido()`; con ella pasa. `it.each` nuevo: como dueña, `update`, `delete` y `truncate` siguen fallando con 23001. Los tests existentes (catálogo con `has_*_privilege`, privilegios por defecto y el 42501 de `crm_app`) no se tocaron.
- **Fuera de alcance:** el catálogo no mira `pg_type.typacl` (el tipo fila de `emitidos` tiene USAGE a `PUBLIC` por omisión, como todo tipo); el criterio no lo pide y quitárselo sería otra decisión.
- **Revisión:** no hubo herramienta de subagentes en esta sesión; la revisión de código y seguridad se hizo en la misma sesión con los criterios de `revisor-codigo` y `revisor-seguridad`.
