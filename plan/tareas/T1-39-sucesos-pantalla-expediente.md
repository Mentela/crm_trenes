---
id: T1-39
titulo: Sucesos: pantalla del expediente
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-25, T1-29, T1-30, T1-31]
requisitos: []
requiere_humano: false
---

## Objetivo

Expediente del suceso con documentos, firmas, versiones, evidencias, pedidos de informe, investigación, medidas y daños, migrado de la demo sobre `@crm/ui`.

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- Muestra los faltantes que bloquean la presentación y el resultado de la verificación de huellas.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/Expediente.tsx

## Notas

- Creada por T0-30 (planificación de la etapa 1).
