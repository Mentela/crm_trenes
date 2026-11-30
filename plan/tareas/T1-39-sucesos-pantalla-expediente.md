---
id: T1-39
titulo: Sucesos: pantalla del expediente
etapa: 1
modulo: modulos/sucesos
estado: hecha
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

### Plan (T1-39, sesión autónoma)

La demo (`demo_trenes/web/src/paginas/Expediente.tsx`) no está en esta máquina: la pantalla se arma desde las rutas que ya existen (T1-24, T1-25, T1-29, T1-30, T1-31), `apps/web/DESIGN.md` y el detalle del suceso (T1-37) como referencia.

1. Modelo puro `src/web/expediente.ts` con su test: tipos de las respuestas, estado del expediente (presentado, presentado tarde, listo, con faltantes), firmas pendientes, resumen e integridad por evidencia, documento y versión de la verificación, estados de pedidos y medidas, catálogos (cargos, orígenes, áreas /04, bienes, reconstrucción) comparados con el dominio, y formatos (fecha civil, pesos, huella corta, tamaño).
2. Tests de componentes `src/web/ExpedienteDelSuceso.test.tsx` (jsdom) primero: cargando, error con reintento por teclado, suceso inexistente, faltantes que bloquean la presentación, firmas, versiones con el teclado, verificación íntegra, alterada y con error, evidencias, investigación y medidas, daños, pedidos sin contenido reservado, recorrido con Tab, vacíos y errores por sección.
3. Pantalla, estilos con tokens en `sucesos.css` y descriptor `/$id/expediente` en `src/web/index.ts`.

### Hecho (T1-39)

- `src/web/ExpedienteDelSuceso.tsx` sobre `@crm/ui` (`Panel`, `RelojDePlazo`, `Tabla`, `Insignia`, `Boton`, `Cargando`, `EstadoError`, `EstadoVacio`, `pedir`): presentación con su estado, el reloj de 5 días hábiles (el del suceso si el expediente todavía no se abrió) y la lista «Faltantes que bloquean la presentación» con el detalle de cada uno; verificación de huellas (`POST …/expediente/verificacion`, permiso de lectura) con el resultado anunciado (`status` si todo coincide, `alert` si no) y la integridad marcada en cada evidencia, documento y versión; documentos con su formulario, versión, firmas hechas y pendientes (el acta conjunta espera al operador, REQ-SUC-011), huella corta, motivo de la corrección y las versiones anteriores en un desplegable (`aria-expanded`) que las lee recién al abrirlo; los reservados (/03, denuncia) sin contenido ni huella; evidencias con autor, captura, carga y huella; pedidos de informe con solo el reloj del descargo; informe de investigación con causas y cronograma; medidas con su estado (vencida en palabras); daños por terceros con bienes, planilla /04, reconstrucción y costos en pesos; al costado, los datos del expediente. Cada sección carga, falla y se reintenta sola; con 401 o 403 no se ofrece reintentar; un 503 de la verificación explica que falta el almacén.
- `src/web/secciones.tsx`: `Seccion`, `Fila`, `mensajeDe`, `sePuedeReintentar` y `PROHIBIDO` salen de `DetalleDelSuceso.tsx` para que el detalle y el expediente los compartan (sin cambio de comportamiento: sus tests siguen igual). `api.ts` suma la opción `metodo: "POST"` a `leer`.
- Descriptor `/$id/expediente` («Expediente», lectura, permiso «leer»: la CNRT lo ve) en `paginasDelModulo`; no se suma a `paginas` (lo que monta hoy `apps/web`, T1-65).
- Tests: `expediente.test.ts` (11) y `ExpedienteDelSuceso.test.tsx` (19), más el inventario de páginas en `index.test.ts`. Citan REQ-SUC-008 a 011 y 024 por lo que muestran; ya estaban `hecho` (la tarea no declara requisitos), así que no se cambió ningún estado.
- Verificación: `pnpm verificar` en verde (351 archivos, 3328 tests, con `DATABASE_URL` de la base `crm_t1_39`); `pnpm --filter @crm/web e2e` en verde (144). Además se renderizó la pantalla con datos falsos en un Vite temporal (fuera del commit) y Playwright a 375 y 1280 px, con la verificación íntegra y alterada y las versiones abiertas: sin desborde horizontal; las tablas anchas se desplazan dentro de su región. Por esa revisión visual, los pedidos de informe pasaron a la columna principal (en el costado de 360 px su tabla se cortaba) y la hora de carga de una evidencia va debajo de la de captura.
- Revisión: no había herramienta de subagentes en la sesión; la hizo el mismo agente con los roles `revisor-codigo` y `revisor-ui` de delta4c-dev. Corregido: nombre accesible del botón de versiones (con `aria-label` que empieza con el texto visible), mensaje del 503 de la verificación, clave de las causas repetidas, choque de nombres del tipo del expediente con el componente.

### Notas para quien siga

- Montarla en `apps/web` y su e2e son otra tarea (criterio de aceptación y ADR 0010): importar `paginasDelModulo` en `apps/web/src/modulos.ts`, actualizar el inventario de `modulos.test.tsx` y cubrir el expediente a 375 y 1280 px con axe. El detalle (T1-37) no enlaza todavía al expediente: sumar el enlace cambia el recorrido con teclado que fija su test; conviene hacerlo al montarlo.
- La pantalla es de lectura: abrir el expediente, cargar y corregir documentos, firmar y presentar tienen rutas (T1-24) pero no pantalla; serían páginas de escritura (permiso «escribir») en otra tarea del módulo.
- La demo citada en Fuentes y la skill `impeccable` no estaban disponibles; se aplicaron `/delta4c-dev:ui` y `apps/web/DESIGN.md`.
