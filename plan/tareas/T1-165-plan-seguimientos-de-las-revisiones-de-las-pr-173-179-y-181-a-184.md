---
id: T1-165
titulo: Plan: seguimientos de las revisiones de las PR 173, 179, 181 a 184
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejaron las revisiones de la PR #179 (T1-158, plan), de la #180 (T1-73, comunicaciones de sucesos, integrada), de la #185 (T1-132, abierta), de la #184 (T1-147, exportación, integrada), de la #173 (T1-77, bienes, abierta y «No integrar todavía») y de la tanda que integró las #181 (T1-101), #182 (T1-130) y #183 (T1-127).

## Criterio de aceptación

- Ajustes a tareas existentes:
  - T1-149 (revisión de #179): `listo` → `fallido` por `update` condicional, con test concurrente (una carrera da 409 o 410, nunca 500); su migración acota el trigger de T1-147: `listo` → `fallido` solo con motivo `archivo-no-disponible`, y el test existente sigue rechazando cualquier otro motivo (no se afloja); si `existe()` lanza, 5xx sin cambiar el estado; el puerto con `existe` es solo del plugin y T1-126 no lo implementa. Suma T1-166 a `depende`.
  - T1-148: suma T1-166 a `depende` y el test de cuatro ojos con variantes del id.
  - T1-126: Notas, aclara que no recibe ni implementa el puerto de la descarga.
  - T1-158: el criterio decía «Tareas nuevas, todas automáticas», pero T1-164 es humana; se corrige y queda en sus Notas.
- ADR nuevo: [0017](../../docs/adr/0017-firma-y-huella-de-las-actas.md) (Propuesta), firma y huella de las actas con firma de partes, con cuatro opciones y sin recomendación.
- Tareas nuevas:
  - T1-166 (`modulos/exportacion`, humana): pedido congelado por estado en el trigger, cuatro ojos con `lower(btrim())` y `check` de formato del id, `resuelto_en >= pedido_en`, clave y versión solo desde `listo` (origen #184). Va antes de T1-148 y T1-149.
  - T1-167 (`modulos/bienes`, humana, bloqueada por el ADR 0017): firma de las partes y huella verificable fuera del sistema en el inventario inicial (origen #173).
  - T1-168 (`modulos/bienes`, humana): inventario inicial desde el informe cerrado, bien faltante al inicio y fecha del reclamo normalizada (origen #173).
  - T1-169 (`modulos/red-ferroviaria`, automática): foco al cerrar la ficha tras cambiar la fecha, reintento real del dibujo del mapa y «Copiar» que vuelve a anunciar (origen #181).
  - T1-170 (`apps/web`, automática): `GET /red/situaciones` en la API falsa del e2e y la tira recorrida a 375 y 1280 px (origen #181; depende de T1-169).
  - T1-171 (`modulos/sucesos`, automática): el aviso de relojes del suceso excluye los ya alertados, pagina y no hace N+1 (origen #182).
  - T1-172 (`modulos/sucesos`, humana): el envío de una comunicación lo registra solo el concesionario de la empresa del suceso, sin cumplimiento retroactivo sin constancia, hora con zona, datos reservados por campo y autoría inmutable (origen #180).
  - T1-173 (`modulos/sucesos`, automática): el alta acepta conductor y jefe de tren nulos, como los manda la pantalla (origen: revisión de #185, alto).
- `plan/decisiones.md`: el reclamo de la AC sin estado constatado (hallazgo alto de #173) pasa a «Decisiones tomadas» con la opción A que eligió Lorenzo (queda «pendiente de constatación»); se aplica en la PR #173.
- Ninguna tarea automática depende de una humana (T0-30 inst. 9, ADR 0012).
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- Revisiones de las PR #173, #179, #180, #185, #181, #182, #183 y #184, 2026-12-01; revisión de esta misma PR (#187); rama `tarea/T1-77` (Notas de T1-77).
- `CLAUDE.md`; `plan/decisiones.md`; ADR 0012, 0015 y 0016; contrato 5.4.2 y 9.6.7.

## Notas

- Creada el 2026-12-01; `hecha` al integrarse.
- T1-166 es humana porque todo `modulos/exportacion` lo integra una persona (T1-147, T1-148 y T1-149 lo son: el pedido entrega todos los datos reservados de la concesión). T1-148 y T1-149 dependen de ella porque las tres cambian el mismo trigger (`exportacion.pedido_sin_retroceso`) en migraciones sucesivas: T1-166 la `0003`, T1-149 la `0004`.
- El punto 4 de la revisión de #184 (el título de la PR dice «listo→fallido solo con archivo-no-disponible» y T1-147 lo prohíbe) queda cubierto por el ajuste de T1-149: el trigger de T1-147 lo rechaza y la migración de T1-149 lo habilita solo con ese motivo.
- T1-168 es humana porque depende de T1-77 (humana): una automática no puede depender de una humana. Se toma después de integrar la #173.
- T1-169 no tiene dependencias: T1-101 ya está integrada. T1-170 y T1-171 tampoco dependen de humanas.
