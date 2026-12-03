---
id: T1-180
titulo: Exportación: test del mensaje de la migración 0003 ante pedidos que no cumplen los check nuevos
etapa: 1
modulo: modulos/exportacion
estado: hecha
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
- Plan (T1-180, 2026-12-02): 1) un archivo de test nuevo, `src/db/migracion0003.test.ts`, con una base efímera por caso (la 0003 tiene que fallar en cada una, así que no comparte la base de `migraciones.test.ts`); 2) migrar hasta la 0002 con `base.migrar([{ ...fuente, hasta: "0002" }])` (T1-183); 3) cargar las filas como crm_migrador (dueño de la tabla, con `set role` desde el administrador de la base efímera) por los caminos que la 0002 todavía permite; 4) migrar la fuente completa y comprobar 23514, mensaje, pista, que no quedaron los `check` nuevos ni el registro de la 0003 (ni la 0004) y que las filas no cambiaron; 5) `pnpm verificar`.
- Hecho: tres tests de integración con REQ-PLA-011 en el título, uno por control de la 0003: formato de `sub` (un `pedido_por` con espacio y mayúscula y un `resuelto_por` en mayúsculas: 2), `resuelto_en < pedido_en` (dos aprobados y un rechazado: 3) y archivo cargado sin llegar a `listo` (un `en-curso` con clave y un `rechazado` con manifiesto: 2). Cada caso suma una fila que cumple, para que la cantidad del mensaje cuente solo las que no. Se comparan exactos el mensaje del `raise` y la pista (la causa del `ErrorDeMigracion`), más el texto envolvente «exportacion/0003-pedido-congelado-por-estado.sql falló y se revirtió». Comprobado a mano que cambiar la cantidad esperada hace fallar el test. El caso sin filas que incumplan lo cubren los tests existentes; no se duplicó. La 0003 no se editó y ningún test existente cambió. REQ-PLA-011 sigue `en-curso`: el requisito es la entrega completa, no solo esta migración.
- Verificación: `pnpm verificar` con lint, tipos, límites y trazabilidad en verde y 3956 de 3957 tests; el único que falló es la medición de `plataforma/db/src/plantilla.test.ts` «crear y borrar una base desde la plantilla tarda menos de 1 s» (3,05 s con la máquina a carga 40 por las otras tandas sobre el mismo PostgreSQL), que pasa sola enseguida (6/6). No lo toca este cambio, que es solo un archivo de test nuevo de `modulos/exportacion`. Las corridas anteriores también cayeron por reinicios del PostgreSQL compartido (ECONNREFUSED, 57P01).
- Revisión: en esta sesión no hay herramienta de subagentes; se hizo una pasada con los criterios de `revisor-codigo` sobre el diff (solo un test nuevo, sin SQL de producción ni endpoints). Hallazgo corregido: la consulta del dueño de la tabla filtra por esquema. Conviene que la revisión humana (`requiere_humano`) la complete.
