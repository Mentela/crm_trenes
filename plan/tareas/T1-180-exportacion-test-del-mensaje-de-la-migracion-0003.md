---
id: T1-180
titulo: Exportación: test del mensaje de la migración 0003 ante pedidos que no cumplen los check nuevos
etapa: 1
modulo: modulos/exportacion
estado: lista
depende: [T1-166, T1-183]
requisitos: [REQ-PLA-011]
requiere_humano: true
---

## Objetivo

La migración `0003-pedido-congelado-por-estado.sql` de T1-166 (integrada en la PR #195) cuenta antes de los `add constraint` las filas de `exportacion.pedidos` que no cumplen cada `check` nuevo y, si hay, falla con un mensaje y una pista (`raise exception … using errcode = 'check_violation', hint = …`): ids fuera del formato de un `sub`, `resuelto_en < pedido_en` y archivo cargado sin haber llegado a `listo`. Es lo que pide el criterio de T1-166 («la migración falla con un mensaje claro, no las corrige sola»), pero ningún test lo prueba. Lo anotó la tanda que soltó la PR #195 para revisión humana.

## Criterio de aceptación

- Tests de integración en `src/db/migraciones.test.ts` (o uno nuevo del módulo), con REQ-PLA-011 en el título, uno por cada control de la `0003`: se migra una base con las migraciones del módulo hasta la `0002` (con el tope de versión de las bases de prueba que suma T1-183 en `plataforma/db`, no copiando archivos a una carpeta temporal), se cargan filas que no cumplen como dueño de la tabla, se migra la fuente completa y la `0003` falla con SQLSTATE 23514 y el mensaje que nombra el control y la cantidad de filas; la tabla queda sin los `check` nuevos (la migración no se aplicó a medias) y las filas no se corrigieron.
- Un caso sin filas que incumplan migra bien (lo cubren los tests existentes; no se duplican).
- Ningún test existente se afloja; la `0003` no se edita una vez integrada (si el mensaje cambia antes, lo cambia la PR #195).

## Fuentes

- Tanda del 2026-12-01 que soltó la PR #195 (T1-166) para revisión humana.
- Técnico 9.2.6; [ADR 0016](../../docs/adr/0016-pedido-de-exportacion-completa-paquete-y-contrato.md); criterio de T1-166 (mensaje claro ante filas que no cumplen).

## Notas

- Creada por T1-174 (2026-12-01). `requiere_humano: true`: depende de T1-166, humana y con la PR #195 abierta, y todo `modulos/exportacion` lo integra una persona (T1-166, T1-148 y T1-149). Se toma después de integrar la #195.
- T1-181 (2026-12-01): depende de T1-183, que agrega a las bases de prueba migrar una fuente hasta una versión (pedido de la revisión de la #195). T1-166 ya está integrada.
- Desviación aceptada de T1-166, que queda anotada acá porque su criterio no se edita después de integrada: el criterio decía 42501 para un reintento que deja `intentos` igual, pero el test de T1-147 «un reintento suma un intento, y entrar en curso sin sumarlo falla» espera 23514 y no se editó. Quedó así en `src/db/migraciones.test.ts`: dejar `intentos` igual o saltarlo da 23514 (el chequeo de coherencia); bajarlo o atrasar `en_curso_en` da 42501 (el trigger). Los tests de esta tarea esperan esos mismos códigos.
