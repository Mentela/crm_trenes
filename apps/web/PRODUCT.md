# Product

<!-- impeccable:product-schema 1 -->

> Escrito sin entrevista (tarea T0-10 en modo autónomo): todo sale de `CLAUDE.md`, `docs/arquitectura.md`, `plan/PLAN.md`, el ADR 0005 y el contexto de la demo (`demo_trenes/web/PRODUCT.md`). Lo que es inferencia está marcado **(inferido)**; una persona lo confirma o corrige.

## Platform

web

## Users

- **Centro de control (CCT) del concesionario:** registra sucesos, emite boletines de vía, supervisa el tráfico. Trabaja bajo presión, a cualquier hora, en escritorio y a veces desde el celular en el lugar del hecho.
- **Áreas del concesionario:** Vía y Obras, Seguridad Operacional, Comercial, Administración y Legales. Siguen plazos, arman expedientes e informes, cargan medidas y las cierran con evidencia.
- **Subcontratistas por ramal y operadores con acceso abierto:** ven solo lo suyo (contrato 7.2.10.2).
- **CNRT:** auditoría de solo lectura; verifica registros, informes y la cadena de auditoría.
- **Cuadrillas y conductores en campo:** usan la PWA, a veces sin conexión (ADR 0005).

## Product Purpose

Sistema de gestión del concesionario de las líneas Belgrano, San Martín y Urquiza (licitación 504/2-0004-LPU26): registra, controla, calcula, informa y publica lo que piden los pliegos, en 18 módulos más la integración con el STC de Belgrano Cargas y con un ERP. Éxito: el concesionario cumple cada plazo del contrato y lo puede probar ante la CNRT, y el sistema de tráfico está operativo desde la toma de posesión (técnico 9.1.3).

## Positioning

El kilómetro es la fuente de verdad (todo se ubica por ramal y km), cada plazo cita el artículo del pliego del que sale y cada cambio queda en una auditoría encadenada e inalterable que se conserva durante la concesión y diez años más (contrato 24.3.3).

## Operating Context

- Se construye por etapas (plan/PLAN.md): etapa 0 Fundaciones en curso; los módulos se habilitan de a uno hasta la toma de posesión, estimada para mediados de 2027.
- Unos cientos de usuarios al principio; pantallas densas de operación (tablero de relojes, mapa con miles de pasos a nivel, formularios largos).
- Uso en escritorio en el CCT y en oficinas, y en teléfono en campo **(inferido de la demo y del ADR 0005)**.
- Portal público probablemente alcanzado por la Ley 26.653 (WCAG).

## Capabilities and Constraints

- Stack: React + Vite + TanStack Router y Query; MapLibre para mapas; PWA con cola sin conexión (ADR 0005). API Fastify en `apps/api`.
- Identidad OIDC con Keycloak, roles por empresa, línea y ramal; la CNRT es solo lectura (ADR 0004). Todavía no hay login en la web (tarea T0-13).
- Las funciones de seguridad vital (AUV, frenado) quedan en el STC: el sistema registra, planifica y supervisa.
- Abierto: nombre comercial del producto (se usa «CRM ferroviario» como nombre de trabajo), país de alojamiento.

## Brand Commitments

- La identidad parte de la demo de sucesos: estilo «Informe de gestión», Geist y Geist Mono, tema claro por defecto con oscuro opcional o el del sistema (tareas T0-10 y T0-35, ADR 0005).
- Es un producto de previ: identidad en la barra lateral, con el isologo blanco de previ sin recolorear sobre una baldosa en su azul noche y «CRM ferroviario» al lado (T0-32, `docs/diseno/layout-panel.md`). Las pantallas sin sesión, que no tienen barra, conservan la banda azul de previ con su logo blanco.
- Sin logos de terceros; la paleta es afín al agro argentino (azul y verde) como referencia, no como copia.

## Evidence on Hand

- Pliegos y relevamiento en `docs/fuentes/`; plan y requisitos en `plan/`.
- La demo de sucesos (`C:/Users/loren/Proyectos/demo_trenes`) con datos de ejemplo del ramal F1: nunca presentarlos como oficiales.
- No hay clientes, métricas ni testimonios reales: no inventarlos.

## Product Principles

1. El plazo y su norma siempre a la vista: ningún reloj sin el artículo que lo respalda.
2. Del km sale todo: ubicar una vez, derivar sin preguntar.
3. Todo deja prueba: cada acción tiene constancia y queda en la auditoría.
4. Calma bajo presión: quien opera tiene que poder actuar sin pensar en la interfaz.

## Accessibility & Inclusion

WCAG 2.2 AA en toda pantalla (ADR 0005 y `/delta4c-dev:ui`), verificado con axe a 375 y 1280 px en los e2e.
