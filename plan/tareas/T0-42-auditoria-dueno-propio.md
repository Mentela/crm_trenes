---
id: T0-42
titulo: Auditoría: dueño propio, SECURITY DEFINER y la aplicación sin UPDATE ni DELETE
etapa: 1
modulo: plataforma/auditoria
estado: lista
depende: [T0-36, T0-40, T0-41, T0-43]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Tercera parte del [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md) y primer criterio original de T0-36: que la aplicación de verdad no pueda tocar la auditoría.

## Criterio de aceptación

- REQ-PLA-003: migración nueva que pasa la propiedad de las tablas, particiones y funciones de `auditoria` a `crm_auditoria`.
- REQ-PLA-003: función nueva `tomar_cabeza()` `SECURITY DEFINER` (bloquea y devuelve la cabeza) y `auditar()` la usa en lugar de `select … for update`, que exige UPDATE.
- REQ-PLA-003: `crear_particiones()` es `SECURITY DEFINER` de `crm_auditoria` (las particiones nuevas nacen con ese dueño), y `asegurarParticiones()` funciona como `crm_app` (test).
- Las funciones `SECURITY DEFINER` llevan `set search_path = pg_catalog, auditoria`. `encadenar()` y `proteger_cabeza()` son funciones de trigger y no necesitan EXECUTE para quien inserta. Las auxiliares que agregó T0-36 (`vuelve_al_double`, `numero_js`, `clave_utf16`, `json_canonico`, `huella_de`) también fijan `set search_path = pg_catalog, pg_temp` o califican con `pg_catalog.` cada función que llaman: hoy heredan el `search_path` de `encadenar()`, y cuando esta pase a `SECURITY DEFINER` quien las llame directo con otro `search_path` podría resolver funciones de otro esquema (test con un esquema que define un `sha256` falso).
- REQ-PLA-003: grants explícitos a `crm_app`, sin privilegios por defecto: `USAGE` en el esquema `auditoria`, INSERT y SELECT en `registro`, EXECUTE en `tomar_cabeza` y `crear_particiones`, nada en `cabeza`. Test como `crm_app`: `has_table_privilege` de UPDATE y DELETE da falso sobre `registro` y `cabeza`, y `auditar()` sigue funcionando.
- REQ-PLA-003: `proteger_cabeza` deja pasar solo `current_user = crm_auditoria`. Test que prueba **el trigger** y no la falta de privilegio: un rol temporal del test con UPDATE sobre `cabeza` intenta moverla (también con la marca de T0-36 puesta) y el error es el de `proteger_cabeza`.
- El test «el dueño de las tablas, sin superusuario, reescribe la cadena y la cabeza» conserva **la misma aserción** (la cadena verifica íntegra y solo el anclaje externo delata la reescritura) y cambia el actor: ahora actúa con `crm_auditoria`, el único dueño. La PR lo justifica.
- Antes de integrar: los roles ya existen en `infra/`, `docker-compose.yml` y CI (lo aplica una persona con el SQL de T0-40); si no, la tarea queda bloqueada.

## Fuentes

- [ADR 0011](../../docs/adr/0011-roles-de-base-separados.md); notas de bloqueo de T0-36.

## Notas

- Creada por la sesión principal el 2026-11-26 al aceptar el ADR 0011.
- Ajustada por la sesión principal el 2026-11-26 con la revisión adversarial de la PR #45 (T0-36): `search_path` de las funciones auxiliares.
