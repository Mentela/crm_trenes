---
id: T1-295
titulo: Plan: aceptación por delegación del ADR 0020 y seguimientos de las PR #299, #301 y #298
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Cargar en el plan lo que dejaron la integración de las PR #299 (T1-277, ADR 0020) y #301 (T1-257, ADR 0021), y la revisión de la #298:

- el ADR 0020 pasa a «Aceptada por delegación: opción C (revisar al cierre)», como lo recomendó la sesión de revisión de la PR #299 por la regla de delegación de Lorenzo (`plan/decisiones.md`, «Aceptadas por delegación»);
- [T1-277](T1-277-auditoria-adr-de-compromiso-con-clave-para-las-anclas-sin-revelar-la-cola-de-depurados.md) pasa de `bloqueada` a `lista`, con las dos condiciones de la aceptación;
- el punto 5 del ADR 0020 (toda huella de la cadena que salga del sistema sale por `anclarCabeza()`) queda como criterio de [T2-69](T2-69-stc-aviso-de-cambio-prueba-y-acceso.md), la exportación de STC «con la huella de la cadena»;
- la nota de que el título del squash de la PR #301 no corresponde a su contenido;
- los dos ajustes medios de la revisión a [T1-294](T1-294-bienes-la-verificacion-del-inventario-inicial-no-crece-sin-cota-ni-frena-la-carga-del-acta.md), que entró con la #298.

No toca código ni archivos de control.

## Criterio de aceptación

- `docs/adr/0020-…`: `Estado: Aceptada por delegación: opción C (revisar al cierre)`, con fecha, quién la aceptó y la nota de las condiciones bajo «Decisión (opción C)».
- [T1-277](T1-277-auditoria-adr-de-compromiso-con-clave-para-las-anclas-sin-revelar-la-cola-de-depurados.md): `estado: lista`. El criterio suma (1) un test con REQ-PLA-003 de que el registro de ancla no sale por el historial, los logs ni los eventos, y (2) que la periodicidad fija la programa `apps/worker` ([T1-290](T1-290-worker-anclar-la-cabeza-con-periodo-fijo-y-publicar-los-anclajes-en-el-almacen-de-anclas.md)), con la cita del punto 4.
- [T2-69](T2-69-stc-aviso-de-cambio-prueba-y-acceso.md): criterio nuevo, con su test, de que la huella de la exportación es la de un ancla publicada por `anclarCabeza()` y nunca la huella cruda.
- `plan/decisiones.md`: fila en «Aceptadas por delegación» y nota en la fila «El historial no devuelve ninguna huella».
- `plan/handoff-cierre.md`: fila en la sección a; la columna «Alternativas» de la fila «El historial no devuelve ninguna huella» remite al ADR 0020; la lista de ADR con «Sí» suma 0020.
- [T1-257](T1-257-api-montar-la-ruta-de-verificarparaterceros-con-statement-timeout-en-los-recorridos.md): nota de que el squash de la PR #301 (`162ed35`) trae el título de la tarea pero solo el ADR 0021 y las tareas T1-287 a T1-291; T1-257 sigue `bloqueada`.
- [T1-294](T1-294-bienes-la-verificacion-del-inventario-inicial-no-crece-sin-cota-ni-frena-la-carga-del-acta.md): el tope se cuenta en una tabla propia de `bienes` con el reloj inyectado, dentro del candado del tope y sin el filtro de T1-293; el inventario se autoriza antes de contar o auditar (mismo 404 para otra empresa y para un id inexistente, sin oráculo 404/429), con tests REQ-BIE-006.
- `node herramientas/tareas.mjs`, `pnpm trazabilidad` y `pnpm lint` pasan.

## Fuentes

- PR #299 (`df2b43e`) y su revisión (sesión de revisión, 2026-12-14): opción C aceptada por delegación, con las dos condiciones.
- PR #301 (`162ed35`) y el aviso de la sesión de revisión sobre el título del squash.
- [ADR 0020](../../docs/adr/0020-anclas-con-registro-con-sal-sin-revelar-la-cola-de-depurados.md), puntos 3, 4 y 5; [ADR 0021](../../docs/adr/0021-anclajes-publicados-al-alcance-de-la-api.md); Ley 25.326, art. 4 y 5; técnico 9.1.4.

## Notas

- **Humana:** acepta un ADR (aunque sea por delegación) y la PR lleva `requiere-humano`.
- El siguiente id libre después de esta tarea es T1-296 (T1-293 y T1-294 los crea la PR #298).
