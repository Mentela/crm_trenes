---
id: T0-30
titulo: Planificar las tareas de la etapa 1
etapa: 0
modulo: plan/tareas
estado: lista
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
- REQ-STC-020 y REQ-TRA-003 pasaron a la etapa 2 (dependen del simulador y del método de capacidad de la etapa 2).
- REQ-PEA-001 y REQ-PEA-002 siguen en la etapa 1: van en `modulos/peaje`.

Al escribir los archivos `T1-NN-*.md` a partir del borrador de abajo, aplicá estos cambios (revisión adversarial de la PR #32):

1. **Peaje:** sumá las tareas de `modulos/peaje` para REQ-PEA-001 y REQ-PEA-002 (esqueleto, peaje máximo con historial y causa, tarifario de convenio con tope; la «tarifa no regulada» se lee por `ConsultasDeRed`). La condición especial de REQ-ACC-017 es de la etapa 2: dejalo anotado en la tarea.
2. **Sacá** las tareas de STC-020 y TRA-003 (T1-81 y T1-83 del borrador) o reducilas a lo que pide su requisito de etapa 1; T1-80 y T1-82 siguen.
3. **Pantallas** (ADR 0010): usan `@crm/ui`; cada tarea de pantallas prueba con tests de componentes (jsdom) estados, teclado y ARIA. La tarea de `apps/web` que monta un módulo va **apenas existe su primera pantalla** (no al final) y lleva el e2e del journey a 375 y 1280 con axe; las pantallas siguientes del módulo amplían ese e2e en una tarea de `apps/web` posterior. La cola sin conexión (T1-75) va en `plataforma/ui`, no en `apps/web`, para que `modulos/ambiente` la pueda usar.
4. **Red:** primera tarea de `plataforma/red` (eje opcional, vigencia de la calibración, escritura con la transacción del llamador, faja POSGAR 07) y T1-02 y T1-03 dependen de ella. Sin segunda tabla de estaciones: T1-09 guarda atributos por referencia a `red.estaciones`.
5. **REQ-RED-006:** sumá una tarea de `plataforma/identidad` (`requiere_humano: true`) que define la interfaz `ResponsablesDeUbicacion` y la usa en la autorización por recurso, y la implementación en `modulos/red-ferroviaria`, más la inyección en la tarea de composición de `apps/api`.
6. **REQ-RED-014:** la baja del cruce por el cierre informado por sucesos va en una tarea de red-ferroviaria **posterior** a la que publica ese evento en sucesos, suscripta por nombre con esquema propio (sin importar `@crm/sucesos/contratos`).
7. **Puerto:** nace con lo mínimo (tramo, alcance, jurisdicción) y crece en las tareas que agregan cada dato, cada una actualizando la interfaz. La tarea de `apps/api` que monta red-ferroviaria crea `composicion.ts`; la de `apps/worker` cambia `registro.ts` a fábricas y depende de la composición y de la implementación del puerto.
8. **`requiere_humano: true`** en toda tarea que compone un texto con efecto legal o que va a una autoridad: comunicación del hecho relevante al Concedente (T1-28), notificación de fuerza mayor y denuncia a la aseguradora (T1-37), registro semestral con la forma de la CNRT (T1-41), convenio modelo (T1-78) y actas de TdP (T1-16, T1-58).
9. **Tamaño:** partí las tareas que superan lo que un agente hace bien en una corrida (~800 líneas): T1-02 (separar esqueleto + tramos de progresivas + puerto), T1-26 (esquema en dos: suceso y expediente), T1-30, T1-42 y las pantallas grandes de sucesos (aviso nuevo, detalle, tablero y expediente cada una por separado, y el expediente partido si hace falta).
10. **Techo de ids:** `parsearTarea` acepta hasta `T1-99`. El plan entero tiene que entrar en 99 tareas: si al partir te pasás, uní tareas chicas del mismo módulo (por ejemplo rutas HTTP con su caso de uso) antes que dejar una grande.
11. **T1-28:** el «boletín de novedades» es de BOL (etapa 2); sucesos solo publica el evento. Corregí el título.
12. **Dependencias:** ninguna T1 arranca hasta que toda la etapa 0 esté hecha, así que no hace falta depender de tareas T0; dejá solo las T1. Todas las tareas nacen `estado: lista`.
13. **Sucesos es el camino crítico** (una tarea por vez en el módulo): ordená sus tareas para que dominio y base salgan primero y las de otros módulos que dependen de su evento no esperen de más.
14. **Demo:** citá `TiraRamal.tsx`, `Mapa.tsx`, `domain/km.ts` y `servicios/red.ts` de la demo en las tareas de red que correspondan. Los datos de la demo son de ejemplo: migrar su código no es migrar datos reales.
15. La primera tarea de cada módulo crea su `SPEC.md`, su esqueleto y, en el `SPEC.md`, los eventos que publica con su forma (lo usan los suscriptores por nombre).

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
- El criterio dice «todo requisito de etapa 1», y hay nueve de etapa 1 fuera de SUC, RED, BIE y AMB: REQ-PLA-011, REQ-TRA-002, REQ-TRA-003, REQ-STC-002, REQ-STC-020, REQ-ACC-001, REQ-ACC-002, REQ-ACC-003 y REQ-ACC-005. Se cubren con T1-77 a T1-85 para cumplirlo; T0-31 sigue esos módulos en la etapa 2 desde esos esqueletos.

Observaciones para quien acepte el plan:

- REQ-STC-020 pide probar contra el simulador (REQ-STC-003, etapa 2) y REQ-TRA-003 compara contra la capacidad de REQ-TRA-010 (etapa 2): T1-81 y T1-83 cubren lo que se puede en la etapa 1 y su requisito pasa a `hecho` recién con la parte de la etapa 2. Otra opción es pasar esos dos requisitos a la etapa 2.
- `requiere_humano: true` en T1-80 y T1-81 (STC) y en T1-83 (migración de datos reales de BCyL). Las importaciones de los listados del pliego (T1-03, T1-07 a T1-13, T1-53) cargan datos públicos del pliego en tests y fixtures; la carga en producción queda como paso operativo aparte.
- REQ-SUC-033 guarda el número del boletín de precaución de BOL (etapa 2) como dato; no espera al módulo de boletines.
- Las tareas de pantallas dependen del marco tipo panel (T0-32 a T0-35) y del login (T0-13), que siguen abiertas en la etapa 0.
