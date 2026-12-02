---
id: T1-150
titulo: Plan: ajustes de las revisiones de las PR 153, 162, 163 a 166 y 168 a 170
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejaron las revisiones de las PR #153 (T1-128), #162 (T1-139), #163 (T1-38), #164 (T1-39), #165 (T1-40), #166 (T1-146), #168 (T1-121), #169 (T1-124) y #170 (T1-125): ajustes a tareas que todavía no se tomaron y seguimientos nuevos.

## Criterio de aceptación

- Ajustes a tareas existentes:
  - T1-129 y T1-135: el `bodyLimit` de las cargas sale de una opción del módulo (`tamanoMaximoDeArchivo`), no del puerto `Almacen` de `@crm/archivos`, que no expone `tamanoMaximo`; la API se la pasa desde `configuracion.archivos.tamanoMaximo` (T1-136). Es lo menos invasivo: no hace falta tarea de `plataforma/archivos`. T1-129 corrige que `almacen.leer` esté acotado por `tamanoMaximo` (no lo está).
  - T1-135: primero se autoriza y se registra la intención de carga en la base, y después se sube al almacén COMPLIANCE; si la subida falla, la intención queda `pendiente` para conciliar. Con test.
  - T1-136: depende también de T1-129 (automática; T1-136 es humana) y pasa `tamanoMaximoDeArchivo` a bienes y sucesos.
  - T1-137: un bien afectado fuera de la concesión se registra marcado (`fuera_de_la_concesion`), como los sucesos (`ubicar`, `modulos/sucesos/src/aplicacion/sucesos.ts`), en lugar de rechazarse con 422; solo un ramal de otra línea da 422.
  - T1-142: el filtro por distancia real (|Δkm| ≤ 0,100 en el mismo ramal, o la zona del paso) va en SQL antes del límite N + 1, con test de candidatos entre 0,1 y 0,2 km que no desplazan antecedentes válidos; `kilometro` se reemplaza por `toleranciaKm` en la respuesta, el OpenAPI, `SPEC.md`, los tests HTTP y la web.
  - T1-126: solo un pedido aprobado puede pasar a fallido y guardar su motivo (un pedido sin aprobar termina sin cambiar); la cola usa la política `exclusive` de pg-boss 12.38.1 además de `singletonKey`; y el worker suma los trabajos a demanda con payload, que no tenía.
- Tareas nuevas:
  - T1-151 (`plataforma/archivos`, humana): `prepararBucket` de exportaciones rechaza un bucket con retención COMPLIANCE por defecto y no pierde reglas de ciclo de vida ajenas (PR #170).
  - T1-152 (`plataforma/db`, humana): la lectura de exportación saltea con aviso las tablas de un dueño que `crm_migrador` no puede asumir, y el aviso dice que las migraciones quedaron aplicadas (PR #169).
  - T1-153 (`modulos/sucesos`): tablero sin datos de otro alcance, «Ver más» con reintento, foco al cargar, refresco de la primera página, región de estado siempre montada y recurrencia en lote (PR #163).
  - T1-154 (`modulos/sucesos`): expediente, parte diario y registro semestral accesibles, con reintento que conserva el resultado y corte del servidor (PR #164 y #165).
  - T1-155 (`modulos/sucesos`): simulacros, capacitaciones y versiones del plan ordenados por fecha descendente con cursor `(fecha, id)` y paginados en la web (PR #165).
  - T1-156 (`plataforma/ui`): `RelojDePlazo` acepta `avisoDesde` para que insignia y cinta del tablero coincidan (PR #163). No había otra tarea de `plataforma/ui` sobre el estado del reloj.
- `plan/decisiones.md`: una decisión nueva (el tamaño máximo de las cargas como configuración del módulo) y, en «Pendientes de revisar», las renovaciones del STC que no se heredan al reconfigurar la línea (T1-121), y el KMS del MinIO de `docker-compose.yml`, la política IAM que niega `exportaciones/*` a la API y la creación de `crm_exportacion` en `infra/` y CI (archivos de control: los hace una persona).
- Segunda vuelta, ya integrada la PR #166: los puntos f a j de la PR #166 en T1-147, T1-148, T1-149 y T1-126, y los seguimientos de la revisión de la PR #171 en T1-142, T1-152, T1-153, T1-155 y `plan/decisiones.md` (ver Notas).
- Ninguna tarea automática depende de una humana (T0-30 inst. 9, ADR 0012).
- `node herramientas/tareas.mjs` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisiones de las PR #153, #162, #163, #164, #165, #166, #168, #169 y #170, 2026-11-30 y 2026-12-01.
- `CLAUDE.md`; `plan/decisiones.md`; T0-30 inst. 9; ADR 0012, 0015 y 0016.

## Notas

- Creada el 2026-12-01. Las tareas nuevas quedan `lista`; esta, `hecha` al integrarse.
- Segunda vuelta (2026-12-01), ya con T1-146 a T1-149 en `desarrollo`: los puntos que quedaban pendientes de la PR #166 se cargaron en las tareas y **ya no quedan pendientes**:
  - f, T1-147: trigger `before insert` que solo admite nacer en `pedido`; `resuelto_por`, `clave` y `version` congelados una vez fijados; `listo` → `listo` rechazado; al resolver, `resuelto_por` no nulo y distinto de `pedido_por` (el `check` con `<>` no alcanza con `null`) y motivo al rechazar; tests de SQL directo para cada caso.
  - g, T1-147 y T1-149: `aprobado` o `en-curso` → `fallido` con motivo; un pedido sin aprobar no puede fallar (trigger y `marcarFallido`), igual que T1-126.
  - h, T1-149: `marcarVencido` lo llaman una tarea programada del módulo (`exportacion.vencer-pedidos`, en `@crm/exportacion/worker`, que registra T1-126) y la descarga antes de firmar; con `vence_el` en el pedido (T1-147) y tests con el reloj inyectado. No hizo falta otra tarea de `apps/worker`.
  - i, T1-148: el evento lleva solo `{ pedidoId }`; quien encola con `singletonKey: pedidoId` es el suscriptor de T1-126; T1-148 prueba que la doble aprobación no publica dos veces.
  - j, T1-148 y T1-149: REQ-PLA-011 sigue `en-curso` (lo cierra T1-61).
- Seguimientos de la revisión de la PR #171 (misma vuelta): la recurrencia de T1-142 y la de T1-153 filtran por el alcance del usuario (`condicionDe`) con test de un usuario restringido; T1-153 refresca la primera página con una consulta aparte (sin `refetchPage` ni `maxPages`); T1-155 ordena las versiones por `vigente_desde` y depende también de T1-153; T1-152 y T1-126 listan las tablas salteadas en `excluidos.tablasSinPermiso` del manifiesto, con test (T1-152 suma T1-127 y T1-126 suma T1-152 a `depende`, todas humanas salvo T1-127); y `plan/decisiones.md` suma la decisión de T1-137 y deja una sola fila del pendiente de cuatro ojos.
