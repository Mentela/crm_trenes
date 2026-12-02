---
id: T0-44
titulo: Auditoría: límite de profundidad y tamaño antes de tomar la cabeza y registrado_en en milisegundos
etapa: 1
modulo: plataforma/auditoria
estado: hecha
depende: [T0-42]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Cerrar dos observaciones bajas de la revisión adversarial de la PR #45 (T0-36). No permiten saltear la auditoría, pero una afecta la disponibilidad de todas las escrituras auditadas.

## Criterio de aceptación

- REQ-PLA-003: `auditar()` rechaza, **antes** de tomar la cabeza, un `antes` o `despues` con más de N niveles de anidamiento o más de M bytes (valores documentados en el `SPEC.md` y holgados para los registros reales de los módulos), con un error claro del núcleo (RFC 9457). Hoy `auditoria.json_canonico()`, recursiva en plpgsql, desborda la pila con unos 600 niveles, y un payload grande (por ejemplo 1M de números, unos 40 s) retiene el lock global de `auditoria.cabeza` y frena todas las escrituras auditadas. Test: un payload de 700 niveles y uno de M+1 bytes fallan rápido sin tomar la cabeza (otra transacción puede auditar mientras tanto).
- REQ-PLA-003: `encadenar()` rechaza con `check_violation` un `registrado_en` con precisión menor al milisegundo (`new.registrado_en <> date_trunc('milliseconds', new.registrado_en)`), porque la huella y `verificarCadena()` trabajan en milisegundos y la parte menor quedaría sin cubrir. Test con un INSERT directo con microsegundos.
- Migración nueva; no se edita ninguna aplicada.
- Deja REQ-PLA-003 en el estado en que esté (no lo cierra esta tarea).

## Fuentes

- Revisión adversarial de la PR #45 (T0-36), hallazgos bajos sobre `plataforma/auditoria/db/migraciones/0002-endurecer.sql` líneas 156 y 205.

## Notas

- Creada por la sesión principal el 2026-11-26. `requiere_humano: true` por ser de `plataforma/auditoria`; depende de T0-42 para no pisar el módulo mientras esa tarea cambia los dueños.
- Hecha el 2026-11-28 (agente autónomo). Plan: (1) tests de cada criterio en `plataforma/auditoria/src/limites.test.ts`; (2) `acotar()` en `src/limites.ts`, que `auditar()` llama antes de abrir la transacción y tomar la cabeza; (3) migración `0004-limites-del-registro.sql` con los mismos controles en `encadenar()` antes del `for update`; (4) `SPEC.md` del paquete con los valores.
- Límites (`LIMITES_DE_AUDITORIA`): 32 niveles y 131072 bytes (128 KiB) por campo, sobre el JSON de `JSON.stringify` en UTF-8. Error `ErrorDeDominio` `auditoria-fuera-de-limite` (422, RFC 9457) con el campo en `errores`. Medido en la base: la huella de 256 KiB de números tarda unos 0,9 s; con 128 KiB, menos de medio segundo. Los registros reales de los módulos (ambiente, consultas de la CNRT) son de pocos KB.
- En la base, `auditoria.acotar(jsonb, text)` (dueño `crm_auditoria`, sin EXECUTE para PUBLIC, search_path fijo) mide el texto de `jsonb` con tope 262144 bytes (el doble: `jsonb` suma espacios y escribe los números sin exponente) y la profundidad con `jsonb_path_exists(…, 'strict $.**{32} ? …')`, que no recursa más allá del nivel 32. Rechaza con `check_violation`.
- El control de milisegundos va en `encadenar()` después del de «sigue a la cabeza», junto a los otros de `registrado_en`: es barato, y así el test existente de INSERT fuera de orden (que usa `now()`, con microsegundos) sigue probando lo suyo.
- `@crm/auditoria` ahora depende de `@crm/nucleo` (por `ErrorDeDominio`); en `pnpm-lock.yaml` cambia solo su importer.
- REQ-PLA-003 ya estaba en `Estado: hecho`; no se tocó.
- Revisión: en esta sesión no había herramienta para lanzar subagentes, así que la revisión con los roles de `revisor-codigo` y `revisor-seguridad` la hizo el mismo agente sobre el diff (sin hallazgos críticos ni altos); queda la revisión humana (`requiere_humano: true`).
- Verificación: `pnpm verificar` en verde (273 archivos de test, 2519 tests).
- Revisión de la PR #112 (2026-11-28): (a) `acotar()` medía solo el JSON de JS, pero la base mide el texto de `jsonb` (números sin exponente, `", "` y `": "`): mil `1e300` pasaban el control de JS, `auditar()` tomaba la cabeza y la base respondía con un 23514 crudo (500). Ahora `acotar()` también estima ese texto (`bytesDeJsonb()`, exacta para los casos probados y nunca menor que `octet_length` de la base) y rechaza con el mismo 422 `auditoria-fuera-de-limite` si pasa `BYTES_DE_JSONB_EN_LA_BASE` (262144). (b) Test nuevo que retiene la cabeza en otra transacción (`tomar_cabeza()` sin commit) y exige que `auditar()` con un valor fuera de límite falle con 422 en menos de 2 s: con `acotar()` movido después de `tomar_cabeza()` falla (mutación verificada y revertida). SPEC.md documenta la estimación.
- Segunda ronda de revisión (PR #117, 2026-11-28): `acotar()` también rechaza con 422 textos y claves con U+0000 o surrogates sin pareja, que la base no admite en jsonb y llegaban al INSERT con la cabeza tomada (500). Test REQ-PLA-003 nuevo; ya pasaba antes de T0-44.
