# CRM ferroviario

Sistema de gestión para el concesionario de las líneas Belgrano, San Martín y Urquiza: lo que los pliegos piden registrar, controlar, calcular, informar o publicar. Arquitectura: `docs/arquitectura.md` y `docs/adr/`. Plan, etapas y tareas: `plan/PLAN.md`. Ciclo de agentes: `docs/automatizacion.md`.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `pnpm infra` | PostgreSQL + PostGIS en Docker (`--profile identidad` suma Keycloak, `--profile archivos` MinIO) |
| `pnpm dev` | API en :4100 y web |
| `pnpm verificar` | lint, tipos, límites, trazabilidad y tests (lo mismo que la compuerta y CI) |
| `pnpm test` | Vitest (integración contra la base de `pnpm infra`) |
| `pnpm --filter @crm/web e2e` | Playwright |
| `pnpm tareas` | Backlog: qué está hecho y qué se puede tomar ya |

## Reglas de la casa

- **Evidencia antes de «listo»:** `pnpm verificar` en verde. La compuerta del plugin delta4c-dev lo exige, más e2e si tocás `apps/web` o `modulos/*/src/web`, y `/delta4c-dev:revision` en cambios de 40+ líneas.
- **Los tests no se aflojan.** No edites un test para que pase: cambiá el código o explicá por qué el test está mal. Nada de `skip`, `only` ni asserts más débiles (lo rechaza el pre-commit).
- **Trazabilidad:** cada test que cubre un requisito lo nombra en su título (`it("REQ-SUC-004: …")`). Un requisito pasa a `Estado: hecho` solo con su test.
- **Un solo módulo por tarea.** Si hace falta tocar otro, se abre otra tarea en `plan/tareas/`.
- **Decisiones de arquitectura:** no se toman solas. Se escribe un ADR `Propuesta` en `docs/adr/` y la tarea pasa a `bloqueada`. Los ADR en `Propuesta` los decide la sesión de revisión por delegación, salvo los que cambian los controles, los ADR 0002, 0006, 0007 y 0008 y los que reemplazan a otro: esos los decide Lorenzo.
- **Features con `/delta4c-dev:feature`; endpoints, datos e integraciones con `/delta4c-dev:api`; pantallas con la skill `impeccable` + `/delta4c-dev:ui`.**
- **Español** en dominio, UI, commits y PR. Identificadores en español (`suceso`, `plazoVencido`), salvo nombres de librerías.
- **Cada regla del dominio cita su artículo** (`// Contrato 24.3.1: hechos relevantes en 24 h`).
- **Nunca** pushear a `master` ni integrar una PR sin el «apta <sha>» de la sesión de revisión sobre su commit exacto: lo necesitan todas. Lo que frena (etiqueta `requiere-humano`, fila «Frena» de `docs/automatizacion.md`) espera a Lorenzo. Lo sensible (fila «Sensible») lleva además en su tarea la sección «Para la revisión final», que una persona lee antes de `master`.

## Arquitectura

- Monolito modular pnpm: `apps/` (api, worker, web), `plataforma/` (esqueleto común), `modulos/` (un vertical slice por módulo del pliego).
- Un módulo importa `@crm/<plataforma>` y solo `@crm/<otro-modulo>/contratos`; nunca tablas de otro esquema. Lo verifica `pnpm limites` (imports y, de forma básica, SQL y Kysely).
- Toda escritura pasa por `modulos/<m>/src/aplicacion/`, en una transacción que también audita y publica el evento (outbox).
- Lógica pura en `modulos/<m>/src/dominio/`; ubicación siempre por ramal y km.
- Ejemplos a imitar: errores `plataforma/nucleo/src/errores.ts`; ruta con test `apps/api/src/salud.ts`. Cada tarea de la etapa 0 agrega el suyo en `docs/arquitectura.md`.
- Fuentes del pliego: `docs/fuentes/` (no se editan). La demo de sucesos a migrar está en `C:/Users/loren/Proyectos/demo_trenes`.

## Trampas conocidas

- Biome no formatea `*.md`: rompería el frontmatter de las tareas.
- Los paquetes exportan `src/index.ts` directo (sin build); importá con extensión `.ts` en rutas relativas.
- No crees `vitest.config.*`, `biome.json` ni `CLAUDE.md` dentro de un paquete: son archivos de control y la PR no se integra sola. Para tests de componentes usá el comentario `// @vitest-environment jsdom` en el archivo.
- Las PR solo se integran con `herramientas/pr.mjs` (lo corre el orquestador). No intentes integrar a mano.

## Al compactar

Conservá la tarea en curso (id y archivo), la lista de archivos modificados, los comandos de verificación y su resultado, y las decisiones tomadas en la sesión.
