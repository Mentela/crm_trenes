---
id: T0-30
titulo: Planificar las tareas de la etapa 1
etapa: 0
modulo: plan/tareas
estado: hecha
depende: [T0-20, T0-21, T0-22, T0-23]
requisitos: []
requiere_humano: true
---

## Objetivo

Con los requisitos de SUC, RED, BIE y AMB, escribir las tareas `T1-NN-*.md` de la etapa 1: cada una de menos de un día de agente, un solo módulo, con dependencias, requisitos que cubre y criterio de aceptación. La migración de sucesos parte del código de la demo, dividida por capa (dominio, base, casos de uso, rutas, pantallas, expediente).

## Criterio de aceptación

- Todo requisito de etapa 1 queda cubierto por al menos una tarea
- Ninguna tarea toca dos módulos
- Las dependencias forman un grafo sin ciclos
- La primera tarea de cada módulo crea su `SPEC.md` y su esqueleto de carpetas

## Fuentes

- plan/PLAN.md
- plan/requisitos/
- C:/Users/loren/Proyectos/demo_trenes/ (código a migrar)

## Notas

### Bloqueo (2026-11-26, agente autónomo)

- **Motivo:** las tareas de RED, y las de SUC y BIE que leen la red, no se pueden escribir con «un solo módulo por tarea» sin dos decisiones de arquitectura que hoy no están tomadas. Quedan propuestas en [docs/adr/0009-modulo-red-y-consultas-entre-modulos.md](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) (Estado: Propuesta):
  1. Carpeta, paquete y esquema del módulo de red. `modulos/red` (PLAN.md) choca con `plataforma/red`: el paquete `@crm/red` ya existe y los dos migrarían el esquema `red`, que `descubrirFuentes` rechaza (T0-07 lo dejó anotado como decisión pendiente).
  2. Cómo un módulo lee en el momento un dato maestro de otro. ADR 0001 solo permite importar `contratos` y ADR 0003 cubre eventos, pero SUC necesita al dar de alta un suceso el alcance, la jurisdicción, los pasos a nivel cercanos y los responsables del tramo (REQ-RED-001, 006, 013, 020, 035), y BIE necesita el alcance del anexo I al dar de alta un bien (REQ-BIE-008).
- **Para desbloquear:** una persona acepta (o cambia) el ADR 0009. Después se vuelve a correr T0-30 y se escriben los archivos `T1-NN-*.md` a partir del borrador de abajo. Con la opción A del ADR, las tareas de `modulos/red-ferroviaria` pasan a `plataforma/red` y el resto queda igual.
- La PR de este bloqueo lleva solo este archivo y el ADR nuevo, como pide el ciclo. No hay código ni archivos de tareas de la etapa 1.

### Desbloqueo (2026-11-26, sesión principal por delegación de Lorenzo)

Decidido y escrito antes de volver a correr esta tarea:

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) **Aceptada**, opción B completada: reparto de tablas (`plataforma/red` es dueña de ramales, eje opcional con vigencia, puntos fijos y estaciones como punto; el módulo guarda los atributos de la estación por referencia), firma del puerto (ejecutor + fecha explícita, objetos planos, sin filtrar por usuario, sin datos reservados, crece sin romper), composición en las apps, **sin ciclos** (maestro → transaccional; el maestro escucha eventos de un consumidor por nombre con esquema propio) y REQ-RED-006 por inversión de dependencias en `plataforma/identidad`.
- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md) **Aceptada**: las pantallas de los módulos usan `@crm/ui` (`plataforma/ui`); los módulos exportan descriptores de página y `apps/web` los monta. Las tareas T0-38 (crear `@crm/ui`) y T0-39 (`apps/web` lo usa) se agregaron a la etapa 0.
- REQ-STC-020, REQ-TRA-003 y REQ-PEA-002 pasaron a la etapa 2 (dependen del simulador, del método de capacidad y de la condición especial de REQ-ACC-017, todos de la etapa 2; si no, la etapa 1 no se podría cerrar).
- REQ-PEA-001 (peaje máximo vigente) sigue en la etapa 1: va en `modulos/peaje`.
- T0-31 (planificar la etapa 2) pasó a la etapa 1, para que la etapa 1 no espere a esa planificación.

Al escribir los archivos `T1-NN-*.md` a partir del borrador de abajo, aplicá estos cambios (dos revisiones adversariales de la PR #32). Donde el borrador contradiga estas instrucciones, mandan las instrucciones:

1. **Peaje:** sumá las tareas de `modulos/peaje` para REQ-PEA-001 (esqueleto y `SPEC.md`; peaje máximo por línea con historial, causa, vigencia, piso y tope del PBCP; UP a una fecha; evento de cambio). REQ-PEA-002 es de la etapa 2.
2. **Sacá T1-81 y T1-83** del borrador (sus requisitos son de la etapa 2; T1-83 además es migración de datos reales). T1-80 y T1-82 siguen.
3. **Pantallas** (ADR 0010): usan `@crm/ui`; cada tarea de pantallas prueba con tests de componentes (jsdom) estados, teclado y ARIA. La tarea de `apps/web` que monta un módulo va **apenas existe su primera pantalla** (no al final) y lleva el e2e del journey a 375 y 1280 con axe; las pantallas siguientes amplían ese e2e en una tarea de `apps/web` posterior. T1-75 se parte en dos: la cola de escritura sin conexión en `plataforma/ui` (con `fake-indexeddb`, cobertura por archivo y sin guardar el token en la cola) y la PWA instalable (manifest, service worker, Vite) en `apps/web`, que depende de la anterior.
4. **Red:** la primera tarea es de `plataforma/red`: eje opcional, vigencia de la calibración **y del km de las estaciones**, `tramoEntre` y la conversión con fecha, escritura con la transacción del llamador y la faja POSGAR 07. T1-02 y T1-03 dependen de ella. Sin segunda tabla de estaciones: T1-09 guarda atributos por referencia a `red.estaciones`.
5. **REQ-RED-006** (ADR 0009 §4): una tarea de `plataforma/identidad` (`requiere_humano: true`) define `AsignacionesDeRed.ramalesAsignados(conexion, { empresa, fecha })` y la usa al armar `usuario.alcance` una vez por request (solo achica; si falla, alcance vacío; `exigir` y `filtroDeAlcance` siguen sincrónicas). La implementación va en `modulos/red-ferroviaria` y la inyección en la tarea de composición de `apps/api`. Granularidad: ramal.
6. **REQ-RED-014:** la baja del cruce por el cierre informado por sucesos va en una tarea de red-ferroviaria **posterior** a la que publica ese evento en sucesos, suscripta por nombre con esquema propio (sin importar `@crm/sucesos/contratos`).
7. **Puerto:** nace con lo mínimo (tramo, alcance, jurisdicción) y crece en las tareas que agregan cada dato, cada una actualizando la interfaz. El ejecutor es `Conexion` (ADR 0009 §2). La tarea de `apps/api` que monta red-ferroviaria crea `composicion.ts`; la de `apps/worker` cambia `registro.ts` a fábricas y depende de la composición y de la implementación del puerto.
8. **`requiere_humano: true`, como regla y no como lista cerrada:** toda tarea cuyo producto es una presentación, comunicación o constancia ante el Concedente, la CNRT/AC, la ART/aseguradora u otra autoridad, un acta, un convenio o un texto que fija o hace caducar un derecho; toda migración de datos reales; todo lo de STC y boletines; y toda tarea de `plataforma/identidad`, `plataforma/auditoria` o `plataforma/archivos`. Del borrador, como mínimo: T1-15, T1-16, T1-17, T1-28, T1-32, T1-34, T1-37, T1-41, T1-43, T1-55, T1-57, T1-58, T1-63, T1-65, T1-73, T1-78, T1-80 y T1-82. Donde se pueda, separá el **texto o la plantilla** (humano) del **reloj, el registro y el cálculo** (automático), para que solo la parte con efecto legal espere a una persona.
9. **Las tareas `requiere_humano` son hojas:** ninguna tarea automática depende de ellas, y en sucesos van al final de la cadena del módulo. Mientras una de esas PR espera a una persona, su módulo queda ocupado: que eso no frene el camino crítico ni a los módulos que esperan un evento.
10. **Tamaño:** partí las tareas que superan lo que un agente hace bien en una corrida (~800 líneas): T1-02 (esqueleto + tramos, progresivas, puerto), T1-26 (esquema en dos: suceso y expediente), T1-30, T1-42 y las pantallas grandes de sucesos (aviso nuevo, detalle, tablero y expediente cada una por separado).
11. **Ids:** el plan entero entra en **85 tareas como máximo** (T1-01 a T1-85); de T1-86 a T1-99 quedan para las tareas de seguimiento que salgan de las revisiones de la etapa 1, que llevan el siguiente número libre. Si al partir te pasás de 85, uní tareas chicas del mismo módulo (por ejemplo rutas HTTP con su caso de uso) antes que dejar una grande. Si una persona amplía la regex de ids a tres dígitos, el tope se puede levantar en otra tarea.
12. **Títulos y archivos que acepta el orquestador:** título de 3 a 120 caracteres sin acento grave, signo pesos, comillas dobles, barra invertida, menor, mayor, barra vertical, punto y coma, ampersand ni saltos de línea (regex de `.claude/workflows/construir-etapa.js`: `RE_TITULO`); archivo `plan/tareas/T1-NN-<palabras>.md` con solo minúsculas sin tilde ni ñ, dígitos y guiones, que empiece con su id (`RE_ARCHIVO`). Antes de abrir la PR, pasá cada título y cada nombre por esas dos regex con un script y dejá el resultado en la PR. Un título inválido hace que el orquestador nunca tome esa tarea ni su módulo.
13. **Quién cierra cada requisito:** si un requisito aparece en varias tareas, solo la **última del grafo** lo pasa a `hecho` y lo dice en su criterio de aceptación; las anteriores lo dejan `en-curso`.
14. **T1-28:** el «boletín de novedades» es de BOL (etapa 2); sucesos solo publica el evento. Corregí el título.
15. **Dependencias:** ninguna T1 arranca hasta que toda la etapa 0 esté hecha, así que no dependas de tareas T0; dejá solo las T1. Todas las tareas nacen `estado: lista`.
16. **Sucesos es el camino crítico** (una tarea por vez en el módulo): ordená sus tareas para que dominio, base y el alta salgan primero y las de otros módulos que dependen de su evento no esperen de más.
17. **Ramales en el selector de alcance:** T0-33 dejó «Todos los ramales» deshabilitado hasta que exista `GET /red/ramales`. Sumá ese listado (ramales por línea, filtrado por el alcance del usuario) a la primera tarea de rutas de `modulos/red-ferroviaria` (donde T0-33 o el código digan `modulos/red`, es `modulos/red-ferroviaria`), y una tarea de `apps/web` que habilite los ramales en el selector.
18. **Esqueleto de cada módulo:** la primera tarea crea `SPEC.md` (con los eventos que publica y su forma, que usan los suscriptores por nombre), las carpetas, el `package.json` y, si el módulo tiene `src/web`, un `tsconfig` con DOM, `jsx` y la declaración de `*.css`, con React y TanStack Query como `peerDependencies`.
19. **Demo:** citá `TiraRamal.tsx`, `Mapa.tsx`, `domain/km.ts` y `servicios/red.ts` de la demo en las tareas de red que correspondan. Los datos de la demo son de ejemplo: migrar su código no es migrar datos reales.

### Borrador del plan de la etapa 1 (opción B del ADR 0009)

Criterios con los que se armó:

- Una tarea, un módulo: `plataforma/red`, `plataforma/db`, `modulos/red-ferroviaria`, `modulos/sucesos`, `modulos/bienes`, `modulos/ambiente`, `modulos/acceso`, `modulos/stc`, `modulos/trafico`, `apps/api`, `apps/worker` y `apps/web`. Las pantallas de un módulo viven en `modulos/<m>/src/web`; montar sus rutas en `apps/api`, sus suscriptores en `apps/worker` y sus páginas en `apps/web` es una tarea aparte de esa app, y es la que lleva el e2e del journey a 375 y 1280 px.
- La primera tarea de cada módulo nuevo crea `SPEC.md`, el esqueleto de carpetas (`dominio/`, `aplicacion/`, `http/`, `db/`, `web/`, `contratos.ts`) y el `package.json`: T1-02 (red-ferroviaria), T1-21 (sucesos), T1-52 (bienes), T1-61 (ambiente), T1-77 (acceso), T1-80 (stc), T1-82 (trafico).
- Cada tarea depende solo de tareas de número menor o de la etapa 0, así que el grafo no tiene ciclos (verificado con un script sobre esta tabla).
- Sucesos se migra de la demo (`C:/Users/loren/Proyectos/demo_trenes`) por capa: dominio (T1-21 a T1-25, desde `domain/`), base (T1-26, desde `api/src/schema.sql`), casos de uso (T1-27 a T1-44, desde `api/src/servicios/`), expediente (T1-30 a T1-32), rutas (T1-45 y T1-46, desde `api/src/rutas.ts`) y pantallas (T1-47 a T1-51, desde `web/src/paginas/`). La demo usa SQLite y su propio reloj de plazos: se reescribe sobre `@crm/db`, `@crm/plazos`, `@crm/auditoria`, `@crm/eventos`, `@crm/archivos` y `@crm/informes`.
- El puerto `ConsultasDeRed` nace en T1-02 con su firma completa (implementación parcial: tramo y alcance) para que sucesos y bienes avancen en paralelo con una implementación de prueba; T1-18 completa la implementación.

| Id | Módulo | Título | Depende | Requisitos | Humano |
| --- | --- | --- | --- | --- | --- |
| T1-01 | plataforma/red | Escritura de ramales, ejes y puntos fijos dentro de la transacción del llamador, y salida en la faja POSGAR 07 que corresponda | T0-07 | RED-024 | no |
| T1-02 | modulos/red-ferroviaria | Esqueleto y SPEC.md; tramos con origen del anexo I y alcance; progresivas normalizadas (descendentes, separadores); puerto `ConsultasDeRed` en contratos | T0-03, T0-04, T0-07 | RED-001, RED-003 | no |
| T1-03 | modulos/red-ferroviaria | Importar los listados de ramales con informe de carga idempotente y totales por línea | T1-02 | RED-002, RED-004 | no |
| T1-04 | modulos/red-ferroviaria | Versiones de progresivas y la red a una fecha (vigencia, acto, retroactivo) | T1-02 | RED-003, RED-033 | no |
| T1-05 | modulos/red-ferroviaria | Situación de cada tramo y responsables de mantenimiento y circulación | T1-04 | RED-005, RED-006 | no |
| T1-06 | modulos/red-ferroviaria | Límites de la concesión, jurisdicción por km y zonas de vía | T1-04 | RED-007, RED-020, RED-021 | no |
| T1-07 | modulos/red-ferroviaria | Capas de atributos por segmento; clase recibida, actual, exigida y meta del anexo III | T1-04 | RED-008, RED-009 | no |
| T1-08 | modulos/red-ferroviaria | Superestructura de los activos lineales como línea de base | T1-07 | RED-011 | no |
| T1-09 | modulos/red-ferroviaria | Estaciones, apeaderos, puertos, patios y desvíos particulares (anexos 1 y 2, coordenadas DMS) | T1-01, T1-04 | RED-012 | no |
| T1-10 | modulos/red-ferroviaria | Inventario de pasos a nivel con protección y zona versionadas | T1-04 | RED-013 | no |
| T1-11 | modulos/red-ferroviaria | Condición legal de los cruces y autoridad vial de cada paso a nivel | T1-10 | RED-014, RED-015 | no |
| T1-12 | modulos/red-ferroviaria | Obras de arte y su calificación con fecha | T1-04 | RED-017, RED-018 | no |
| T1-13 | modulos/red-ferroviaria | Otros activos por ramal y km con la taxonomía del técnico 26.1.1 | T1-04 | RED-019 | no |
| T1-14 | modulos/red-ferroviaria | Eje georreferenciado de la red real y calibración contra las estaciones del anexo 2 | T1-01, T1-09 | RED-024 | no |
| T1-15 | modulos/red-ferroviaria | Desafectación y afectación de tramos con reloj de 30 días | T1-05 | RED-032 | no |
| T1-16 | modulos/red-ferroviaria | Inventario de inicio congelado en el acta de TdP y comparación con la red vigente | T1-05, T1-07, T1-08, T1-10, T1-12 | RED-022 | no |
| T1-17 | modulos/red-ferroviaria | Discrepancias para el informe inicial y rechazo fuera de término | T1-03, T1-10, T1-12 | RED-023 | no |
| T1-18 | modulos/red-ferroviaria | Ficha de una ubicación: implementación completa de `ConsultasDeRed` | T1-05, T1-06, T1-07, T1-09, T1-10, T1-12 | RED-035 | no |
| T1-19 | modulos/red-ferroviaria | Rutas HTTP: ficha, tramos, listados para relevar e informe de carga | T1-18, T0-11 | — | no |
| T1-20 | modulos/red-ferroviaria | Pantallas: tira del ramal, mapa, ficha de ubicación e informe de carga | T1-19, T0-32, T0-33 | — | no |
| T1-21 | modulos/sucesos | Esqueleto y SPEC.md; dominio de clasificación y once datos (demo `domain/catalogos.ts`, `tipos.ts`) | T0-03, T0-04, T0-05 | SUC-001, SUC-002 | no |
| T1-22 | modulos/sucesos | Dominio: relojes de restitución, restablecimiento, hecho relevante, expediente y aseguradora (demo `domain/plazos.ts`) | T1-21 | SUC-004, SUC-005, SUC-006, SUC-008, SUC-030 | no |
| T1-23 | modulos/sucesos | Dominio: relojes de pedido de informe, fuerza mayor y demandas; exposición de referencia en UP (demo `domain/penalidades.ts`) | T1-22 | SUC-007, SUC-029, SUC-031, SUC-036 | no |
| T1-24 | modulos/sucesos | Dominio: derivación de avisos y motivos de hecho relevante (demo `domain/reglas.ts`) | T1-21 | SUC-003, SUC-026, SUC-028 | no |
| T1-25 | modulos/sucesos | Dominio: documentos y requisitos del expediente (demo `domain/expediente.ts`) | T1-21 | SUC-008, SUC-011, SUC-012, SUC-024, SUC-032 | no |
| T1-26 | modulos/sucesos | Base: esquema `sucesos` con DELETE rechazado y fecha de conservación (demo `api/src/schema.sql`) | T1-21 | SUC-016 | no |
| T1-27 | modulos/sucesos | Casos de uso: alta y edición con ubicación por `ConsultasDeRed`, auditoría y eventos | T1-02, T1-22, T1-24, T1-26 | SUC-001, SUC-002 | no |
| T1-28 | modulos/sucesos | Casos de uso: comunicaciones, boletín de novedades, hecho relevante y validación de la difusión | T1-27 | SUC-003, SUC-006, SUC-025 | no |
| T1-29 | modulos/sucesos | Casos de uso: inicio de trabajos y normalización con precaución de velocidad | T1-27 | SUC-004, SUC-005, SUC-033 | no |
| T1-30 | modulos/sucesos | Expediente: documentos, firmas, versiones, presentación y datos reservados auditados (demo `servicios/expediente.ts`) | T1-25, T1-27 | SUC-008, SUC-011, SUC-024, SUC-032 | no |
| T1-31 | modulos/sucesos | Expediente: evidencias con huella SHA-256 y verificación | T1-30, T0-08 | SUC-010 | no |
| T1-32 | modulos/sucesos | Expediente: pedido de informe y descargo, informe de investigación e informe conjunto | T1-23, T1-30 | SUC-007, SUC-009, SUC-012 | no |
| T1-33 | modulos/sucesos | Medidas correctivas con evidencia y verificación de eficacia | T1-27 | SUC-013 | no |
| T1-34 | modulos/sucesos | Parte diario con plantilla versionada, envío con constancia y alerta de día sin parte | T1-27, T0-09 | SUC-018 | no |
| T1-35 | modulos/sucesos | Arrollamientos y daños de terceros con costos de la planilla /04 | T1-30 | SUC-026, SUC-027 | no |
| T1-36 | modulos/sucesos | Convenios de pasajeros: informe con copia, estadística y avisos de demandas | T1-23, T1-27 | SUC-028, SUC-029 | no |
| T1-37 | modulos/sucesos | Fuerza mayor y denuncia a la aseguradora | T1-23, T1-30, T1-34 | SUC-030, SUC-031 | no |
| T1-38 | modulos/sucesos | Plan de respuesta: versión vigente, comunicación y revisión anual | T1-26 | SUC-019, SUC-020 | no |
| T1-39 | modulos/sucesos | Simulacros y capacitación anual en el plan de respuesta (demo `domain/gestion.ts`) | T1-38 | SUC-021, SUC-022 | no |
| T1-40 | modulos/sucesos | Recursos y contactos de emergencia por jurisdicción | T1-02, T1-26 | SUC-023 | no |
| T1-41 | modulos/sucesos | Registro semestral con plantilla versionada y reloj de remisión | T1-27, T1-32, T0-09 | SUC-014, SUC-015 | no |
| T1-42 | modulos/sucesos | Tablero de seguimiento, estado de situación, indicadores, recurrencia y exposición | T1-23, T1-27 | SUC-034, SUC-035, SUC-036 | no |
| T1-43 | modulos/sucesos | Exportación del expediente para una autoridad y del módulo completo | T1-31, T1-32 | SUC-016, SUC-017 | no |
| T1-44 | modulos/sucesos | Worker del módulo: suscriptores y tareas programadas (relojes, parte, medidas vencidas) | T1-33, T1-34 | — | no |
| T1-45 | modulos/sucesos | Rutas HTTP: suceso, comunicaciones, normalización y medidas (demo `api/src/rutas.ts`) | T1-28, T1-29, T1-33, T0-11 | — | no |
| T1-46 | modulos/sucesos | Rutas HTTP: expediente, reportes, plan de respuesta y tablero | T1-32, T1-39, T1-41, T1-42, T1-43, T1-45 | — | no |
| T1-47 | modulos/sucesos | Pantalla: aviso nuevo con los once datos (demo `NuevoAviso.tsx`) | T1-45, T0-32 | — | no |
| T1-48 | modulos/sucesos | Pantalla: tablero de relojes (demo `Tablero.tsx`) | T1-46 | — | no |
| T1-49 | modulos/sucesos | Pantalla: detalle del suceso (demo `DetalleSuceso.tsx`) | T1-45 | — | no |
| T1-50 | modulos/sucesos | Pantalla: expediente (demo `Expediente.tsx`) | T1-46 | — | no |
| T1-51 | modulos/sucesos | Pantallas: parte diario, registro semestral y plan de respuesta | T1-46 | — | no |
| T1-52 | modulos/bienes | Esqueleto y SPEC.md; maestro de bienes con las cinco clases y versiones | T0-03, T0-04, T1-02 | BIE-001 | no |
| T1-53 | modulos/bienes | Importación de los anexos 1 a 3 con origen, duplicados y coordenadas DMS | T1-52 | BIE-002 | no |
| T1-54 | modulos/bienes | Alcance del anexo I por `ConsultasDeRed` y capa geográfica de bienes | T1-52 | BIE-008 | no |
| T1-55 | modulos/bienes | Informe conjunto de existencia y estado con reloj de 120 días | T1-53 | BIE-003 | no |
| T1-56 | modulos/bienes | Ocupación de los inmuebles con identidad del ocupante reservada | T1-52 | BIE-004 | no |
| T1-57 | modulos/bienes | Observaciones y discrepancias con fotos, una sola oportunidad | T1-55, T0-08 | BIE-005 | no |
| T1-58 | modulos/bienes | Inventario inicial congelado en el acta de TdP y línea de base de los dos primeros años | T1-55, T1-56, T1-57 | BIE-006, BIE-007 | no |
| T1-59 | modulos/bienes | Rutas HTTP del inventario | T1-54, T1-58, T0-11 | — | no |
| T1-60 | modulos/bienes | Pantallas: inventario, relevamiento y discrepancias | T1-59, T0-32 | — | no |
| T1-61 | modulos/ambiente | Esqueleto y SPEC.md; puntos de línea de base con fotos, huella y hora de captura | T0-03, T0-04, T0-08, T1-01 | AMB-001 | no |
| T1-62 | modulos/ambiente | Pasivos de la línea de base y exportación con fotos y coordenadas | T1-61 | AMB-002 | no |
| T1-63 | modulos/ambiente | Presentación y aprobación de la línea de base como versión congelada | T1-62 | AMB-003 | no |
| T1-64 | modulos/ambiente | SGAS versionado; licencias y permisos con vencimiento | T1-61 | AMB-004, AMB-005 | no |
| T1-65 | modulos/ambiente | Clasificación de pasivos detectados contra la línea de base y reloj de 20 DH | T1-63 | AMB-006, AMB-007 | no |
| T1-66 | modulos/ambiente | Remediación de los pasivos a cargo del concesionario | T1-65 | AMB-008 | no |
| T1-67 | modulos/ambiente | Inspecciones y monitoreo ambiental y social | T1-61 | AMB-009 | no |
| T1-68 | modulos/ambiente | Desvíos y acciones correctivas con verificación de eficacia | T1-67 | AMB-013 | no |
| T1-69 | modulos/ambiente | Incidentes ambientales a partir de los eventos de sucesos | T1-27, T1-61 | AMB-010 | no |
| T1-70 | modulos/ambiente | Residuos y materiales peligrosos con disposición final | T1-61 | AMB-011 | no |
| T1-71 | modulos/ambiente | Gestión social: reuniones, convenios, permisos de paso y reclamos | T1-61 | AMB-012 | no |
| T1-72 | modulos/ambiente | Legajos ambientales de contratistas, proveedores y explotadores | T1-64, T1-67 | AMB-014 | no |
| T1-73 | modulos/ambiente | Pedidos de información de la AC; conservación y exportación | T1-61 | AMB-017, AMB-021 | no |
| T1-74 | modulos/ambiente | Rutas HTTP del módulo | T1-63, T1-66, T1-68, T1-69, T1-70, T1-71, T1-72, T1-73, T0-11 | — | no |
| T1-75 | apps/web | PWA instalable con cola de escritura sin conexión (ADR 0005) | T0-10, T0-13 | — | no |
| T1-76 | modulos/ambiente | App de campo: captura de puntos y pasivos con fotos sin conexión | T1-74, T1-75 | — | no |
| T1-77 | modulos/acceso | Esqueleto y SPEC.md; operadores inscriptos en el RNOF y marca de vinculación | T0-03, T0-04 | ACC-001 | no |
| T1-78 | modulos/acceso | Procedimiento de solicitud y convenio modelo versionados, con silencio de 15 DH | T1-77 | ACC-002, ACC-003 | no |
| T1-79 | modulos/acceso | Convenios de circulación antes de la TdP y en 60 días desde la aprobación | T1-78 | ACC-005 | no |
| T1-80 | modulos/stc | Esqueleto y SPEC.md; sistema conectado por línea y su licencia | T0-03, T0-05 | STC-002 | sí |
| T1-81 | modulos/stc | Especificación de interoperabilidad generada desde el código, con test de contrato | T1-80 | STC-020 | sí |
| T1-82 | modulos/trafico | Esqueleto y SPEC.md; decisión y comunicación del sistema de tráfico en la transición | T0-03, T0-05 | TRA-002 | no |
| T1-83 | modulos/trafico | Importación de la circulación de BCyL y foto de capacidad en la TdP | T1-18, T1-82 | TRA-003 | sí |
| T1-84 | plataforma/db | Exportación de un esquema en formato abierto con manifiesto de huellas | T0-02 | PLA-011 | no |
| T1-85 | apps/api | Exportación completa con la cadena de auditoría verificable | T1-84, T0-03, T0-11 | PLA-011 | no |
| T1-86 | apps/api | Montar red-ferroviaria e inyectar `ConsultasDeRed` | T1-19 | — | no |
| T1-87 | apps/api | Montar sucesos | T1-46, T1-86 | — | no |
| T1-88 | apps/api | Montar bienes | T1-59, T1-86 | — | no |
| T1-89 | apps/api | Montar ambiente | T1-74, T1-86 | — | no |
| T1-90 | apps/worker | Registrar suscriptores y tareas de la etapa 1 | T1-15, T1-44, T1-55, T1-69, T1-73 | — | no |
| T1-91 | apps/web | Páginas de red y e2e de la ficha de ubicación a 375 y 1280 px | T1-20, T1-86 | — | no |
| T1-92 | apps/web | Páginas de sucesos y e2e del journey aviso → normalización → expediente | T1-47, T1-48, T1-49, T1-50, T1-51, T1-87, T1-91 | — | no |
| T1-93 | apps/web | Páginas de bienes y e2e del relevamiento | T1-60, T1-88, T1-92 | — | no |
| T1-94 | apps/web | Páginas de ambiente y e2e de la app de campo sin conexión | T1-76, T1-89, T1-93 | — | no |

Cobertura (los requisitos van como `REQ-<MOD>-NNN` en el frontmatter de cada tarea):

- Los 36 de SUC, los 25 de RED de etapa 1 (todos salvo 010, 016, 025 a 031 y 034), BIE-001 a 008 y AMB-001 a 014, 017 y 021 tienen al menos una tarea.
- (Desactualizado, mandan las instrucciones de arriba.) Hoy los de etapa 1 fuera de SUC, RED, BIE y AMB son REQ-PLA-011, REQ-TRA-002, REQ-STC-002, REQ-ACC-001, REQ-ACC-002, REQ-ACC-003, REQ-ACC-005 y REQ-PEA-001; REQ-TRA-003, REQ-STC-020 y REQ-PEA-002 pasaron a la etapa 2.

Observaciones para quien acepte el plan:

- (Resuelto.) REQ-STC-020 y REQ-TRA-003 pasaron a la etapa 2 y T1-81 y T1-83 se sacan.
- `requiere_humano`: lo reemplaza la instrucción 8. Las importaciones de los listados del pliego (T1-03, T1-07 a T1-13, T1-53) cargan datos públicos del pliego en tests y fixtures; la carga en producción queda como paso operativo aparte.
- REQ-SUC-033 guarda el número del boletín de precaución de BOL (etapa 2) como dato; no espera al módulo de boletines.
- Las tareas de pantallas dependen del marco tipo panel (T0-32 a T0-35) y del login (T0-13), que siguen abiertas en la etapa 0.

### Plan escrito (2026-11-26, agente autónomo)

Escritos los 85 archivos `plan/tareas/T1-01-*.md` a `T1-85-*.md` aplicando las 19 instrucciones del desbloqueo. Donde el borrador de arriba las contradice, mandan las instrucciones y los archivos `T1-NN`: **el borrador queda como historia y sus ids no corresponden a los nuevos.**

**Reparto (85 tareas, 16 con `requiere_humano: true`):** `plataforma/red` 1 (T1-01), `modulos/red-ferroviaria` 19 (T1-02 a T1-17, T1-41, T1-70, T1-71), `modulos/sucesos` 27 (T1-18 a T1-40, T1-72 a T1-75), `modulos/bienes` 6 (T1-42 a T1-45, T1-76, T1-77), `modulos/ambiente` 12 (T1-46 a T1-55, T1-78, T1-79), `plataforma/db` 1 (T1-56), `plataforma/ui` 1 (T1-57), `modulos/peaje` 1 (T1-58), `modulos/acceso` 2 (T1-59, T1-80), `modulos/stc` 1 (T1-81), `modulos/trafico` 1 (T1-82), `plataforma/identidad` 1 (T1-83), `apps/api` 3 (T1-60, T1-61, T1-84), `apps/worker` 2 (T1-62, T1-85), `apps/web` 7 (T1-63 a T1-69). Las `requiere_humano` son T1-70 a T1-85.

**Verificado con un script sobre los datos de los 85 archivos** (resultado en la PR):

- Los 93 requisitos de la etapa 1 de `plan/requisitos/` tienen al menos una tarea, y ninguna tarea lista un requisito de otra etapa.
- Cada tarea tiene un solo `modulo`, válido para `RE_MODULO`; títulos y nombres de archivo pasan `RE_TITULO` y `RE_ARCHIVO` (título más largo: 119 caracteres).
- Las dependencias no tienen ciclos, solo nombran tareas T1 y todas nacen `estado: lista`.
- Ninguna tarea automática depende (directa ni indirectamente) de una `requiere_humano`, y cada `requiere_humano` depende de todas las automáticas de su módulo, así que va al final de su cadena.
- La primera tarea de cada módulo nuevo (T1-02, T1-18, T1-42, T1-46, T1-58, T1-59, T1-81, T1-82) crea `SPEC.md`, el esqueleto y el `package.json`, y las demás tareas del módulo dependen de ella.
- Cada requisito que aparece en varias tareas tiene una única última tarea en el grafo (desciende de todas las otras que lo listan): esa lo pasa a `hecho` y las anteriores lo dejan `en-curso`, como dice el criterio de aceptación de cada archivo.

**Decisiones menores al escribirlo:**

1. **Montaje temprano.** El esqueleto de cada módulo ya exporta la fábrica de su plugin HTTP y las listas `suscriptores` y `tareas` de `src/worker.ts`; `apps/api` (T1-60) y `apps/worker` (T1-62) los montan una sola vez y las tareas siguientes del módulo solo suman. Por eso T1-60 depende de los esqueletos y de las primeras tareas que piden el puerto (T1-22 en sucesos, T1-42 en bienes), no de todas las rutas. Si una tarea futura agrega otro puerto a una fábrica, necesita su propia tarea de `apps/*`.
2. **REQ-RED-006 (instrucción 5 frente a la 9).** La inyección de `AsignacionesDeRed` no va en la tarea de composición (T1-60) sino en T1-84, aparte y con `requiere_humano`: de T1-60 dependen tareas automáticas de la web, y si dependiera de la tarea de `plataforma/identidad` (T1-83, humana) violaría la instrucción 9. Red ferroviaria implementa `ramalesAsignados` en T1-06 con la firma exacta del ADR 0009 §4, sin importar `@crm/identidad`. T1-84 cierra el requisito.
3. **Separar lo humano de lo automático (instrucción 8).** Lo que fija o hace caducar un derecho o sale hacia una autoridad quedó humano; el registro, el reloj y el cálculo, en tareas automáticas: parte diario y registro semestral (contenido T1-36; plantilla y envío T1-72); hecho relevante, arrollamiento y pasajeros (registros y relojes T1-27, T1-31 y T1-32; comunicaciones T1-73); fuerza mayor y aseguradora (relojes T1-19; presentaciones T1-74); bienes (relevamiento y reloj T1-44; cierre del informe y observaciones T1-76; inventario firmado T1-77); ambiente (versiones y acto de la AC T1-47, documentos T1-48; presentación T1-78; clasificación y reloj T1-49, pedidos T1-54; comunicaciones T1-79); acceso (convenios y reloj T1-59; procedimiento y modelo T1-80). Registrar una constancia o un acto que llega de afuera no se tomó como producto ante la autoridad; generar o enviar el texto, sí. Desafectación (T1-70) e inventario de inicio con discrepancias (T1-71) quedaron enteras como humanas.
4. **Tope de 85.** Para entrar se unieron las rutas HTTP con su caso de uso en sucesos, bienes, ambiente, peaje y acceso (red conserva su tarea de rutas, T1-15, que trae `GET /red/ramales`), y se juntaron tareas chicas del mismo módulo (plan de respuesta con simulacros y capacitación; recursos y contactos con los avisos; residuos con gestión social; SGAS con licencias y legajos). Se partieron: T1-02 del borrador en tres (esqueleto y tramos T1-02, progresivas T1-03, límites y puerto T1-04); el esquema de sucesos en dos (T1-21, T1-23); el expediente en cuatro (T1-24, T1-25, T1-29 y la investigación T1-30); el tablero en dos (T1-34, T1-35); y cada pantalla grande de sucesos por separado (T1-26, T1-37, T1-38, T1-39).
5. **Peaje en sucesos (REQ-SUC-036).** La exposición de referencia usa escenarios de peaje propios de sucesos y no depende de `modulos/peaje`, para no frenar el camino crítico.
6. **Exportación (REQ-PLA-011, SUC-016, AMB-021).** `plataforma/db` (T1-56) exporta un esquema con manifiesto de huellas; cada módulo prueba la suya con esa función (T1-54, T1-75) y `apps/api` (T1-61) arma la completa con la cadena de auditoría.
7. **Orden de sucesos (instrucción 16).** Dominio (T1-18 a T1-20), base (T1-21) y alta (T1-22) primero; enseguida el evento del cruce irregular (T1-25), del que depende T1-41 en red ferroviaria, y la primera pantalla (T1-26), para que `apps/web` monte sucesos temprano (T1-65). Los incidentes de ambiente (T1-52) solo esperan el alta.

**Instrucciones encontradas en el contenido:** el apartado «Desbloqueo» de estas Notas da instrucciones para escribir el plan. Es parte de la especificación de T0-30 integrada a `desarrollo` con la PR #32 y se aplicó como criterio del plan, sin salir del alcance de la tarea. No se siguió ninguna otra instrucción encontrada en fuentes, código o requisitos.

### Segunda revisión (2026-11-26, sesión principal por delegación de Lorenzo)

La revisión independiente de la PR #40 confirmó tres hallazgos altos y dos medios. Se corrigieron así:

- **Datos reservados** (Ley 25.326): «los roles autorizados» no existían. Ahora T1-25, T1-29 y T1-44 guardan esos datos en tablas marcadas `reservado` y ninguna ruta automática los devuelve, a ningún rol. T1-37 muestra solo cuántos hay. T1-86 suma el rol `datos_reservados`, y la lectura auditada con ese rol queda en dos hojas `requiere_humano`: T1-87 (sucesos) y T1-88 (bienes).
- **Acceso:** el operador solo crea y lee sus solicitudes. Aprobar, rechazar, registrar convenios, dar de alta un operador y cambiar su vinculación exigen el rol `concesionario` en el caso de uso (T1-59).
- **Exportación:** T1-56 exige un filtro por tabla, también para las tablas hijas, o la opción `completa` (solo T1-61). T1-54 y T1-75 lo prueban con dos empresas y dos ramales.
- **Ediciones:** `empresa_id` no cambia nunca, y la ubicación nueva también pasa por `exigir`.
- **Cola sin conexión** (T1-57): queda atada al usuario que capturó.

El plan queda con 88 tareas: 85 del plan y tres de seguimiento (T1-86 a T1-88). Los ids libres siguen desde T1-89.

### Tercera revisión (2026-11-26, sesión principal)

- Los documentos /03, /06, /07 y la denuncia también son reservados (T1-24).
- La auditoría de lo reservado guarda solo el id y la huella (T1-24, T1-25, T1-29, T1-44).
- La exportación para la autoridad exige el rol `datos_reservados` (T1-75, que pasa a depender de T1-86).
- El informe inicial de bienes lee la identidad de los ocupantes por T1-88 (T1-76).
- Separación de funciones también en el peaje máximo (T1-58) y en el procedimiento y convenio modelo (T1-80).
- El concesionario puede inscribirse como operador, pero lo aprueba otro usuario (T1-59).
- REQ-SUC-007 y REQ-SUC-024 los cierra T1-87, y REQ-BIE-004 lo cierra T1-88.
- La exportación completa es una función aparte (T1-56).
- La cola sin conexión no guarda datos reservados (T1-57).

### Cuarta revisión (2026-11-26, sesión principal)

- La auditoría de lo reservado guarda solo el id, o una huella HMAC que no se exporta. Un SHA-256 simple de un dato chico se puede revertir.
- T1-56 exporta `condicionDeAlcance`, el traductor del alcance a SQL con la semántica de `cubre()`.
- La cola sin conexión es opt-in: solo encola lo que se declara `sinConexion: true`.
- El operador lee solo la versión aprobada del procedimiento y del modelo.
- Si la concesionaria se inscribe como operador, todas sus acciones se tratan con dos usuarios distintos. Esa regla la valida una persona en la PR de T1-59.
