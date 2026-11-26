---
id: T1-55
titulo: Ambiente: app de campo para capturar puntos y pasivos con fotos sin conexión
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-46, T1-57]
requisitos: []
requiere_humano: false
---

## Objetivo

Pantallas de campo para relevar la línea de base desde el teléfono: captura de puntos y pasivos con fotos, hora y posición del dispositivo, que funcionan sin conexión con la cola de escritura de `@crm/ui` (T1-57) y sincronizan al volver.

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- Sin conexión, la captura queda en la cola y se ve como pendiente; al volver se envía una vez (idempotente) y un rechazo de la API se muestra junto al registro.
- La hora y la posición de captura salen del archivo o del dispositivo, nunca de la hora de envío.
- Solo ofrece puntos, pasivos y legajos dentro del alcance del usuario (lo filtra la API de T1-46).

## Fuentes

- [ADR 0005](../../docs/adr/0005-frontend-react-impeccable.md)
- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- [plan/requisitos/AMB.md](../requisitos/AMB.md)

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
