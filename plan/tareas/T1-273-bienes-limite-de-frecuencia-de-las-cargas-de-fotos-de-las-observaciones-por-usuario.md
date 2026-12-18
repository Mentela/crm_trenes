---
id: T1-273
titulo: Bienes: límite de frecuencia de las cargas de fotos de las observaciones por usuario, con 429 auditado
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-129, T1-204]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Seguimiento de la sesión de revisión del 2026-12-10, por delegación de Lorenzo: hallazgo bajo de seguridad de la revisión de la PR #213 (T1-135). Las cargas de fotos de `modulos/bienes` no tienen límite de frecuencia: solo topes de fotos por pedido (`MAXIMO_DE_FOTOS_POR_PEDIDO`), por observación y, con T1-204, de observaciones por bien. Un usuario con `escribirObservaciones` puede subir fotos sin pausa hasta el tamaño máximo por pedido (`limiteDelCuerpoConFotos`, `src/http/fotos.ts`, línea 19), al almacén con bloqueo de objetos, que no se puede vaciar.

Las rutas que cargan fotos (`src/http/index.ts`, con `bodyLimit: limiteDeLasFotos`, línea 529):

- `POST /bienes/observaciones` (líneas 531 a 564), que llama a `registrarObservacion` (`src/aplicacion/observaciones.ts`, línea 284);
- `POST /bienes/observaciones/:id/fotos` (líneas 580 a 601), que llama a `agregarFotos` (línea 421; registra la intención y la audita como `registrar-carga-de-fotos`, línea 437).

## Criterio de aceptación

- **Tope por usuario y ventana:** una constante del módulo (por ejemplo `LIMITE_DE_CARGAS_DE_FOTOS = { fotos, ventanaMs }`, junto a `MAXIMO_DE_FOTOS_POR_PEDIDO`, con un comentario que cite el motivo: el almacén es COMPLIANCE y lo subido no se borra, `src/aplicacion/fotos.ts`, línea 5, y ADR 0002), configurable como opción opcional de `DependenciasDeBienes`. Se cuenta en la base, por usuario (el `actorDe(usuario)` de la auditoría), las fotos registradas en la ventana (las intenciones, en cualquier estado, incluidas las `pendiente`) más las del pedido en curso, en las dos rutas y en el reintento de T1-204. Pasado el tope, el pedido no registra nada ni sube nada al almacén.
- **429 con problem+json:** un `ErrorDeDominio` con estado 429 y código propio (por ejemplo `demasiadas-cargas-de-fotos`, `plataforma/nucleo/src/errores.ts`), con el header `Retry-After` en segundos hasta que se libere la ventana, y la respuesta 429 documentada en el OpenAPI de las dos rutas (junto a `erroresDeCargaDeFotos`, `src/http/fotos.ts`, líneas 48 a 55).
- **Orden en las rutas:** primero la autorización con la empresa del usuario (hoy `bienAutorizado` y `exigirEmpresaDelUsuario` en `registrarObservacion`, `src/aplicacion/observaciones.ts`, líneas 295 y 296, y `observacionParaFotos` en `agregarFotos`, línea 431; lo mismo en el reintento de T1-204) y después el tope. Un pedido sin permiso da 403 sin tomar el candado, sin contar y sin auditar un rechazo por el tope. Test: un usuario sin permiso, con el tope ya cubierto, recibe 403 y no 429, y no queda un `rechazar-carga-de-fotos`.
- **Auditado:** el rechazo por el tope queda en la auditoría (acción propia, por ejemplo `rechazar-carga-de-fotos`, con el actor, la observación o el bien, y la cantidad pedida y la contada, sin contenido de las fotos) **dentro del mismo candado por usuario**, en la transacción que cuenta (no en una transacción aparte): al pasar el tope, esa transacción audita el rechazo sin registrar intenciones, se confirma y recién después se lanza el 429, como `verificarParaTerceros` (T1-212). Como con `verificarParaTerceros` (T1-212, criterio de tope), a lo sumo un registro de rechazo por usuario y por ventana, para que el tope acote también el crecimiento de la auditoría.
- **Sin carrera:** el conteo y el registro de las intenciones van en la misma transacción, detrás de un candado por usuario (`pg_advisory_xact_lock(hashtextextended('bienes.cargas-de-fotos/<actor>', 0))`, como `src/aplicacion/observaciones.ts`, línea 90). **Test de carrera:** dos pedidos simultáneos del mismo usuario que juntos superan el tope (cada uno por debajo): uno pasa y el otro da 429, y la base no queda con más fotos que el tope en la ventana; con dos usuarios distintos los dos pasan.
- **Infraestructura de T1-129:** si T1-129 deja el límite de frecuencia en un paquete de `plataforma`, se usa; si queda en `modulos/sucesos` (no se puede importar desde otro módulo, solo sus contratos), se sigue el mismo patrón en `modulos/bienes` sin importarlo, y la duplicación se anota en Notas.
- Tests (REQ-BIE-005 en el título): por debajo del tope pasa; justo en el tope pasa y uno más da 429 con el código, el problem+json y `Retry-After`; la ventana vencida (con el reloj inyectado) vuelve a admitir; el rechazo queda auditado una vez por ventana; nada llega al almacén en el 429; y el test de carrera de arriba. Ningún test existente se afloja.
- Nada cambia fuera de `modulos/bienes`. `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #213 (T1-135), 2026-12-02, hallazgo bajo; sesión de revisión del 2026-12-10 por delegación de Lorenzo.
- `plan/decisiones.md`, «Pendientes de revisar», fila «Límite de frecuencia de las cargas de fotos de bienes» (2026-12-02, línea 147); `plan/handoff-cierre.md`, sección d, fila «Límite de frecuencia de las fotos de bienes» (en la PR #268).
- Tareas de origen: T1-135, Notas (línea 50: «A considerar: límite de frecuencia de cargas por usuario, como T1-129 en sucesos»); T1-203 (criterio, línea 22); T1-204, Notas (línea 43: queda fuera hasta que T1-129 lo resuelva); T1-129, criterio (línea 22: límite de frecuencia y cantidad por usuario con 429 en las evidencias de sucesos).
- REQ-BIE-005; contrato 6.1.3 y 6.1.5; ADR 0002 (el almacén de evidencias con bloqueo, como cita `src/aplicacion/fotos.ts`, líneas 1 y 5).
- Verificado contra `origin/desarrollo` (`7c22fb7`): `modulos/bienes/src/http/index.ts` (líneas 188, 529 a 601), `src/http/fotos.ts` (líneas 13 a 19 y 48 a 55), `src/aplicacion/observaciones.ts` (líneas 90, 284, 421 a 444), las tareas T1-129, T1-135, T1-203 y T1-204 y `plan/decisiones.md`.

## Notas

- Creada por T1-264 (2026-12-10). Por el corte de alcance, la sección d del handoff (en la PR #268) dejaba abrir esta tarea al integrarse T1-129; se carga ahora con la dependencia, para que no se tome antes.
- **Humana:** es seguridad de la API (límite de frecuencia, 429) y depende de T1-129 y T1-204; T1-204 es humana. Ninguna automática depende de ella (T0-30, instrucción 9).
- Depende de T1-204 porque esa tarea agrega el reintento de la foto pendiente y el tope de observaciones por bien en las mismas funciones (`registrarObservacion` y `agregarFotos`); el reintento también cuenta para el tope.
- `decisiones.md` no se toca: al integrarse, la fila de «Pendientes de revisar» la actualiza quien lleve las decisiones.
- **Ajuste de la revisión de la PR #265 sobre 5d9c5c5 (2026-12-10), por delegación de Lorenzo (bajo):** el orden en las rutas es primero la autorización (`exigir` con la empresa del usuario) y después el tope, con un test del 403 que no da 429; el rechazo 429 se audita dentro del mismo candado por usuario, en la transacción que cuenta y que se confirma antes de lanzar, no en una transacción aparte.
- **Plan (2026-12-17, agente autónomo):** 1) dominio puro `src/dominio/limiteDeCargasDeFotos.ts` (constante, ventana deslizante, segundos del `Retry-After`, error 429) con su test; 2) migración `0013-limite-de-cargas-de-fotos.sql` (índice por quién y cuándo registra y marca inalterable de cada rechazo auditado); 3) `src/aplicacion/limiteDeCargasDeFotos.ts`, llamado desde `registrarObservacion` y `agregarFotos` después de autorizar; 4) `Retry-After` y 429 en el OpenAPI de las dos rutas; 5) tests de integración en `src/http/limiteDeCargasDeFotos.test.ts`.
- **Hecho (2026-12-17):**
  - `LIMITE_DE_CARGAS_DE_FOTOS = { fotos: 100, ventanaMs: 1 h }` en `src/dominio/limiteDeCargasDeFotos.ts` (junto a los topes del dominio de la observación, con el motivo: almacén COMPLIANCE, ADR 0002), configurable con `limiteDeCargasDeFotos` en `DependenciasDeBienes`. Se exporta también por `aplicacion/index.ts`.
  - `rechazoPorElLimiteDeCargas` (`src/aplicacion/limiteDeCargasDeFotos.ts`): candado `pg_advisory_xact_lock(hashtextextended('bienes.cargas-de-fotos/<actor>', 0))`, cuenta las filas de `fotos_de_observacion` con `registrada_por = actor` y `registrada_en` en la ventana (cualquier estado) más todas las fotos del pedido (también las que se reintentan, T1-204). Pasado el tope, audita `rechazar-carga-de-fotos` (actor; recurso la observación o el bien; `pedidas`, `contadas`, `limite`, `reintentarEnSegundos`; nunca el contenido) en la misma transacción, la confirma sin registrar intenciones y recién después se lanza el 429 `demasiadas-cargas-de-fotos` (`DemasiadasCargasDeFotos`, subclase de `ErrorDeDominio` con los segundos). Un pedido sin fotos no cuenta.
  - Orden: en `registrarObservacion` va después de `bienAutorizado`, `exigirEmpresaDelUsuario`, `exigirObservable` y el tope de observaciones por bien; en `agregarFotos`, después de `observacionParaFotos` (y antes del reintento). El 403 del permiso de la ruta y el 404 de fuera del alcance no cuentan ni auditan.
  - A lo sumo un rechazo auditado por usuario y por ventana: como el módulo no lee el esquema de auditoría, cada rechazo auditado deja una marca en `bienes.rechazos_de_cargas_de_fotos` (inalterable; crm_app solo `select` e `insert`) y el siguiente se audita solo si no hay una marca de la ventana.
  - Rutas: `conReintento` (`src/http/fotos.ts`) pone `Retry-After`; `erroresDeCargaDeFotos` documenta el 429 en las dos rutas.
  - Tests: `src/dominio/limiteDeCargasDeFotos.test.ts`, `src/http/limiteDeCargasDeFotos.test.ts` (por debajo y justo en el tope, 429 con problem+json y `Retry-After`, nada se registra ni sube, auditoría una vez por ventana, ventana vencida con el reloj inyectado, reintento, 403/404 antes del tope, carrera con bienes en líneas distintas para que solo los serialice el candado del usuario —sin ese candado el test falla— y OpenAPI) y un caso nuevo en `src/db/migraciones.test.ts`. Ningún test existente cambió.
  - **Duplicación (T1-129):** el límite de las evidencias quedó en `modulos/sucesos` (no en `plataforma`), así que se siguió el mismo patrón sin importarlo. Si aparece un tercer uso, conviene una tarea para llevarlo a un paquete de `plataforma`.
  - **Fuera del módulo, sin tocar:** `apps/api` no pasa `limiteDeCargasDeFotos`, así que rige el valor del dominio; si se quiere configurable por entorno, es otra tarea en `apps/api`. `plan/decisiones.md` no se tocó (lo actualiza quien lleve las decisiones).
  - Un reintento de una pendiente registrada antes de la ventana cuenta solo en su pedido (no hay fila nueva que lo registre); no suma al almacén porque sube a la misma clave.

- **Revisión:** en esta sesión no había herramienta para lanzar subagentes, así que la revisión de `revision/SKILL.md` (roles `revisor-codigo` y `revisor-seguridad`) la hizo el mismo agente sobre el diff: orden autorización → tope, orden de los candados (bien, línea y después usuario: sin ciclos), auditoría sin contenido, nada registrado ni subido en el 429. Sin hallazgos críticos ni altos. Conviene que la revisión humana (la tarea es `requiere_humano`) la repita en contexto limpio.
- **Verificación:** `pnpm verificar` en verde (472 archivos, 5168 tests). El test de carrera se comprobó en rojo quitando el candado por usuario (dos 201) y en verde con él.
