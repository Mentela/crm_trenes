---
id: T1-181
titulo: Plan: ADR 0017 aceptada por delegación, actas con huella y seguimientos de las PR 185 a 196
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Aplicar la decisión de Lorenzo (2026-12-01, vía la sesión de revisión: «si adr ok, ya te dije que mandale a tus recomendaciones de una y dejalo anotado, cuando terminemos proyecto vemos q onda»): el ADR 0017 queda aceptado con la opción A + D que recomendó la sesión de revisión, para las actas y para la constatación de la AC en el reclamo, y la regla de delegación queda escrita en `plan/decisiones.md`. Cargar además los seguimientos de las revisiones de las PR #185, #190, #195 y #196 y la nota de CI.

## Criterio de aceptación

- ADR [0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md): `Aceptada (opción A + D), por delegación de Lorenzo, revisar al cierre`, con la sección «Decisión» para las actas (PDF del acta firmada fuera del sistema con su SHA-256 en `plataforma/archivos`, huella impresa antes de firmar, «constancia de quién firmó según el acta», huella comunicada por medio fehaciente según el contrato 34.3 y encadenada en la auditoría) y para el reclamo (escudo del 9.6.7 solo con el acta de constatación de la AC adjunta con huella; si no, `pendiente_de_constatacion`), y sus consecuencias. Corrige el bajo de la #196: el primer punto de la extensión nombra al operador entre quienes cargan el reclamo.
- `plan/decisiones.md`: sección «Aceptadas por delegación (revisar al cierre del proyecto)» con la regla y la fila del ADR 0017 (A + D; B y C descartadas por ahora); nota en «Cómo se decide»; en «Pendientes de revisar», el job e2e de CI que falla al instalar el navegador (`.github/`, archivo de control, para una persona). Ninguna fila de «Pendientes» quedaba resuelta por el ADR 0017.
- T1-167 y T1-175 (`modulos/bienes`, humanas) pasan de `bloqueada` a `lista` con los criterios de A + D; dependen de T1-135 (el almacén en el plugin de bienes) y de T1-182; T1-175 también de T1-167.
- Tareas nuevas:
  - T1-182 (`plataforma/auditoria`, humana): comprobar un registro de la cadena por su secuencia, con su contenido, sin leer el esquema `auditoria` (opción D).
  - T1-183 (`plataforma/db`, humana): `leerCatalogo` controla el nombre solo de las tablas legibles (#190) y las bases de prueba migran una fuente hasta una versión (para T1-180, #195).
  - T1-184 (`modulos/exportacion`, humana; depende de T1-149): orden de las fechas entre estados del pedido, rechazo de `'infinity'` y título del test `pedido.test.ts:114` (#195).
  - T1-185 (`apps/web`, automática, baja prioridad; depende de T1-132): la API de prueba de sucesos valida el aviso con el mismo esquema que la real (#185).
- T1-180: depende también de T1-183 y anota la desviación del 23514 de T1-166 (el reintento que deja `intentos` igual).
- Ninguna tarea automática depende de una humana (T0-30 inst. 9, ADR 0012).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Decisión de Lorenzo del 2026-12-01 (vía la sesión de revisión) y regla de delegación; ADR 0017.
- Seguimientos de las 13:50 del 2026-12-01 (#195 T1-166, #196 T1-174, #185 T1-132), revisión de la #190 (T1-152) y nota de CI de las #186 y #197.
- Verificado contra `origin/desarrollo` (`ee8123c`): `plataforma/archivos/src/almacen.ts` y `validacion.ts`, `plataforma/auditoria/src/auditar.ts` y `verificar.ts`, `modulos/bienes/src/aplicacion/inventarioInicial.ts` y `reclamos.ts`, `plataforma/identidad/src/permisos.ts`, `plataforma/db/src/exportacion.ts` y `pruebas.ts`, `modulos/exportacion/db/migraciones/` y `src/dominio/pedido.test.ts`, `.github/workflows/ci.yml`.

## Notas

- Creada el 2026-12-01; `hecha` al integrarse.
- `plataforma/archivos` no necesita tarea para A + D: `subir` acepta PDF (`TIPOS` y `tiposPermitidos` por omisión), calcula el SHA-256, bloquea en COMPLIANCE (60 años por omisión) y `leer` verifica la huella. La comunicación fehaciente la registra el módulo que emite el acta (`modulos/bienes`), sin otro módulo.
- T1-183 es humana porque cambia qué sale en la exportación completa (como T1-152) y la necesita T1-180 (humana).
- Revisión de la PR #200 (2026-12-01, por delegación): T1-167 ya no condiciona el escudo del 9.6.7 al acta del inventario; T1-175 suma huella única, estado constatado con el acta y separación de funciones; las dos exigen `exigir` antes de subir, solo PDF y tope de tamaño; `plan/decisiones.md` remite a la definición canónica de los archivos de control.
- Del seguimiento de T1-166 (23514): T1-166 está integrada y su criterio no se edita; la desviación va en las Notas de T1-180.
