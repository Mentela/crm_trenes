---
id: T1-158
titulo: Plan: seguimientos de las revisiones de las PR 172, 175, 177 y 178
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejaron las revisiones automáticas de las PR #172 (T1-100, red ferroviaria), #175 (T1-157, plan de la exportación), #177 (T1-66, journey de sucesos) y #178 (T1-134, ambiente), y los pendientes de interpretación de T1-77.

## Criterio de aceptación

- Ajustes a tareas existentes:
  - T1-149 (revisión de #175): el archivo que el almacén no encuentra en un pedido `listo` no vencido se separa del vencimiento: la descarga responde 410 `archivo-no-disponible`, el pedido pasa a `fallido` con motivo y se audita (test); `marcarVencido` ya no dice «se borró». Otro usuario de la misma empresa que no pidió el pedido recibe 404, no 403.
  - T1-157: la frase equivalente del 404 se corrige y la corrección queda en sus Notas.
  - T1-61: suma T1-164 a `depende` (el almacén de T1-125 tiene que poder decir si la versión existe).
  - T1-12: las Notas dejan la regla vigente (la calificación vigente a una fecha es la última **anterior** a ese día, REQ-RED-018, T1-100) sin la marca «validar con el asesor»; `docs/arquitectura.md` dice «la última anterior a ese día».
- Tareas nuevas, automáticas salvo T1-164 (humana: `plataforma/archivos` siempre la integra una persona):
  - T1-159 (`modulos/sucesos`): navegación entre las pantallas del módulo y el export `paginas` desactualizado (origen #177).
  - T1-160 (`apps/web`): migas de una página del módulo que cuelga de otra (el expediente bajo el detalle del suceso).
  - T1-161 (`apps/web`): el e2e de sucesos llega al expediente y al parte con clics, no con `page.goto` (depende de T1-159 y T1-160).
  - T1-162 (`modulos/red-ferroviaria`): tipo «peatonal» con autoridad vial vigente y clave de duplicados con el texto del anexo (origen #172).
  - T1-163 (`modulos/ambiente`): el filtro `vencido` de `listarPedidos` acotado en SQL (origen #178).
  - T1-164 (`plataforma/archivos`): `existe` en el almacén de exportaciones (lo pide el 410 de T1-149).
- `plan/decisiones.md`: pendientes de revisar de T1-77 (escala de estado, ventana de 2 años, bien sin estado inicial e informe conjunto cerrado).
- Ninguna tarea automática depende de una humana (T0-30 inst. 9, ADR 0012).
- `node herramientas/tareas.mjs` y `pnpm trazabilidad` pasan.

## Fuentes

- Revisiones de las PR #172, #175, #177 y #178, 2026-12-01; rama `tarea/T1-77` (Notas de T1-77).
- `CLAUDE.md`; `plan/decisiones.md`; ADR 0010, 0015 y 0016.

## Notas

- Creada el 2026-12-01; `hecha` al integrarse.
- T1-164 no la pidió la revisión: el 410 de T1-149 necesita saber si la versión existe, y el almacén de T1-125 (`plataforma/archivos/src/exportaciones.ts`) solo sube, firma y borra; como es otro módulo, va en su propia tarea.
- La miga del expediente no se puede resolver solo en `modulos/sucesos`: cada página del módulo se registra como hija directa de la raíz del módulo (`rutasDeModulos` en `apps/web/src/modulos.ts`) y suma un solo tramo, así que va en T1-160.
- Corregida por T1-165 (2026-12-01, revisión de la PR #179): el criterio decía «todas automáticas», pero T1-164 es humana (`requiere_humano: true`, por ser de `plataforma/archivos`). Ninguna automática depende de ella: la usa T1-61, que también es humana.
