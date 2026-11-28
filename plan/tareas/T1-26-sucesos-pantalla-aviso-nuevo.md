---
id: T1-26
titulo: Sucesos: pantalla del aviso nuevo con los once datos
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-22]
requisitos: []
requiere_humano: false
---

## Objetivo

Primera pantalla del módulo, para que `apps/web` la monte enseguida (T1-65): el aviso inicial con los once datos, la ubicación por ramal y km y la clasificación, migrada de la demo sobre `@crm/ui` y las rutas de T1-22.

## Criterio de aceptación

- Usa los componentes, tokens y el cliente `pedir` de `@crm/ui` (nunca `apps/web`); se diseña y pule con la skill `impeccable` y `/delta4c-dev:ui`, con `apps/web/PRODUCT.md` y `apps/web/DESIGN.md` como contexto.
- Tests de componentes (`// @vitest-environment jsdom`) que cubren cargando, vacío, error y éxito, el recorrido con teclado y los roles y nombres ARIA; funciona a 375 y 1280 px.
- Exporta sus páginas como descriptores (`DescriptorDePagina`: ruta, tramo del breadcrumb, ancho, permiso y componente diferido) desde `src/web/index.ts`. Montarlas en `apps/web` y el e2e son otra tarea.
- Muestra los datos faltantes de los once y no deja marcar «informado» sin completarlos o justificar «no aplica»; los errores de la API se muestran junto al campo.
- Funciona con una mano en el teléfono: campos grandes, teclado numérico para el km y hora de conocimiento con la hora oficial.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/NuevoAviso.tsx
- C:/Users/loren/Proyectos/demo_trenes/web/src/componentes/Comunes.tsx

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- T1-26 (hecha, modo autónomo): pantalla `/nuevo` del módulo («Aviso nuevo», ancho completo, permiso de escritura) exportada como descriptor desde `modulos/sucesos/src/web/index.ts`. Archivos: `web/AvisoNuevo.tsx` (página), `web/modelo.ts` (lógica pura: formulario, hora oficial UTC−3, validación con las reglas del dominio, cuerpo del alta, errores de la API por campo), `web/api.ts` (`GET /api/red/ramales`, `POST /api/sucesos`, `POST /api/sucesos/:id/informar` sobre `pedir`), `web/comun.tsx` (encabezado y controles de selección, texto largo, sí/no y casilla con la forma de `Campo`), `web/sucesos.css` (solo tokens), tests de componentes y de modelo, y `web/navegador.test.ts`.
- Plan seguido: 1) modelo puro con sus tests; 2) cliente HTTP; 3) página con estados (cargando los ramales, error con reintento, vacío sin ramales en el alcance, éxito con número y faltantes); 4) tests de componentes (jsdom) de estados, teclado, ARIA, «no deja informar», «no aplica» con fundamento y errores de la API junto al campo; 5) QA visual a 375 y 1280 px.
- Decisión: la pantalla aplica las mismas reglas que la API. Para que corran en el navegador sin `@crm/nucleo` (que importa `node:crypto` y rompe el bundle; lo encontró la QA visual), se partieron `dominio/avisoInicial.ts` → `dominio/onceDatos.ts` y `dominio/clasificacion.ts` → `dominio/reglasDeClasificacion.ts` (errores como datos); los archivos originales reexportan y siguen lanzando el 422. Sin cambio de comportamiento: los tests de dominio y http siguen igual.
- «Registrar e informar» no envía nada mientras falte uno de los once sin «no aplica» con fundamento: lo dice, marca cada campo y lleva el foco al primero. «Registrar sin informar» exige solo hora, ramal, km y clasificación (REQ-SUC-001). Si el alta sale bien y el paso a informado falla, queda registrado y se ofrece reintentar.
- Teléfono: km y metros con `inputMode="decimal"`, personas con `numeric`, alto táctil de los tokens, acciones fijas abajo bajo 960 px; la hora de conocimiento arranca en la hora oficial y cada hora tiene «Ahora».
- Sin cola sin conexión: el aviso lleva datos reservados (conductor y jefe de tren, Ley 25.326) y la cola guarda en el teléfono; si se quiere, es otra tarea.
- No se cubre la carga de vagones uno por uno (dato 7 va como `detalle`), ni la no conformidad, ni «con terceros» manual (lo deriva el subtipo): quedan para la pantalla de detalle (T1-37).
- QA visual: la página montada en un arnés local (Vite + Playwright, fuera del repo) a 375 y 1280 px: sin scroll horizontal y axe (wcag2a/2aa/21aa/22aa) sin violaciones, antes y después de registrar. Montarla en `apps/web` y su e2e son T1-65.
- Dependencias: `@testing-library/react`, `@testing-library/user-event` y `jsdom` como devDependencies del módulo (mismas versiones que bienes y ambiente); cambia `pnpm-lock.yaml`.
