---
id: T0-44
titulo: Auditoría: límite de profundidad y tamaño antes de tomar la cabeza y registrado_en en milisegundos
etapa: 1
modulo: plataforma/auditoria
estado: lista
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
