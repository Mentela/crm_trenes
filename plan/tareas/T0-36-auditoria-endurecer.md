---
id: T0-36
titulo: Auditoría: cabeza movible solo desde encadenar y fecha controlada por la base
etapa: 0
modulo: plataforma/auditoria
estado: lista
depende: [T0-03]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Cerrar las observaciones de la revisión adversarial de T0-03 (PR #18) que tocan la garantía de inalterabilidad que mira la CNRT: hoy la verificación las detecta, pero el trigger no las impide.

## Criterio de aceptación

- REQ-PLA-003: `encadenar()` es `SECURITY DEFINER`, con `set search_path = pg_catalog, auditoria`, y su dueño es un rol propio de la auditoría que la aplicación no usa. El rol de la aplicación no tiene UPDATE ni DELETE sobre `auditoria.cabeza` ni `auditoria.registro`, y `auditar()` sigue funcionando (test).
- REQ-PLA-003: `proteger_cabeza` deja pasar solo el UPDATE que hace `encadenar()` (por `current_user` igual al dueño o por una marca que fije el propio `encadenar`), no cualquier `pg_trigger_depth() > 1`. Test: un trigger sobre una tabla temporal que intenta `update auditoria.cabeza` es rechazado.
- REQ-PLA-003: `registrado_en` lo fija la base (`now()` / `clock_timestamp()` en el trigger) o se rechaza un valor menor al del registro anterior; la cabeza guarda el último `registrado_en`. `verificarCadena()` informa como error un `registrado_en` que retrocede. Test con un INSERT antedatado con huella correcta.
- Si es viable, el trigger recalcula la huella con `sha256()` de PostgreSQL sobre el mismo JSON canónico y rechaza una huella que no coincide (si no es viable, se explica en las notas por qué y queda a cargo de `verificarCadena()`).
- `crear_particiones()` no deja de crear los meses futuros si un mes ya tiene filas en la partición por defecto: cada mes se crea en su propio bloque (o se mueven las filas antes), y el fallo queda registrado. Test con una fila en `registro_fuera_de_rango`.
- Los tests existentes siguen en verde sin aflojarse; el test «la cabeza no se puede mover a mano» pasa a probar la garantía real.

## Fuentes

- Revisión adversarial de la PR #18 (observaciones medias y baja sobre `plataforma/auditoria/db/migraciones/0001-registro.sql`).
- Contrato y técnico: registros inalterables y auditables por la CNRT (ver `plan/requisitos/PLA.md`, REQ-PLA-003).

## Notas

- Creada por la sesión principal el 2026-11-26 a partir de la revisión de T0-03.
- Una migración aplicada no se edita: los cambios van en una migración nueva (`0002-…sql`).
- El rol propio de la auditoría y los permisos del rol de la aplicación pueden necesitar cambios en `infra/` (archivo de control): si hace falta, dejalo propuesto en las notas y que lo aplique la sesión principal; no lo edites desde esta tarea.
- Fuera de alcance, siguen como pendientes de T0-03: trabajo mensual del worker con `asegurarParticiones()`, publicar la cabeza en los partes a la CNRT y `auditarConsulta()` desde `@crm/identidad`.
