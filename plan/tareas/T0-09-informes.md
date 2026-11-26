---
id: T0-09
titulo: Informes: plantillas versionadas a PDF reproducible
etapa: 0
modulo: plataforma/informes
estado: hecha
depende: [T0-08]
requisitos: [REQ-PLA-009]
requiere_humano: false
---

## Objetivo

Paquete `@crm/informes`: plantilla versionada (HTML + datos tipados) → PDF generado en el servidor, guardado en archivos con su huella, versión de plantilla y fecha de corte. Si elegir el motor de PDF cambia la arquitectura, abrir ADR `Propuesta` y bloquear.

## Criterio de aceptación

- REQ-PLA-009: misma plantilla, versión y datos → mismo PDF (misma huella)
- REQ-PLA-009: el PDF guarda versión de plantilla y corte en sus metadatos
- Plantilla de ejemplo: parte diario de la demo

## Fuentes

- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/plantillas.ts y C:/Users/loren/Proyectos/demo_trenes/web/src/paginas/ParteDiario.tsx

## Notas

### Plan (variante autónoma)

1. Motor de PDF: pdf-lib 1.17.1 (JavaScript puro, dentro del proceso). No cambia la arquitectura: sin navegador, sin binarios del sistema, sin servicio nuevo; es una dependencia del paquete como `@aws-sdk/client-s3` en archivos. Se descartó HTML → PDF con Chromium headless (Playwright/Puppeteer): eso sí cambiaría el despliegue (navegador en la imagen de la API y el worker) y además Chromium escribe la fecha de creación en el PDF, que rompe la huella. Por eso no hay ADR ni bloqueo.
2. «Plantilla HTML + datos tipados» se resolvió así: la plantilla valida los datos (JSON) y compone un `Documento` (encabezado, secciones, párrafos, tablas). Ese mismo documento se dibuja en PDF para emitir (`pdf.ts`) y en HTML para previsualizar (`html.ts`).
3. Determinismo: JSON canónico de los datos (claves ordenadas, solo valores JSON); maquetación pura (`maquetacion.ts`) separada del dibujo; formatos de fecha y número escritos a mano (sin Intl, cuya salida cambia con ICU); fuentes estándar del PDF; sin CreationDate/ModDate ni ids al azar. El momento de emisión va a la base, no al PDF.
4. Metadatos del PDF: Title, Subject, Keywords y claves propias en el diccionario Info (`CrmPlantilla`, `CrmVersionPlantilla`, `CrmCorte`, `CrmHuellaDatos`); `leerMetadatos()` los recupera.
5. Emisión (`informes.ts`): genera, sube a `@crm/archivos` (bloqueo compliance) fuera de transacción, registra en `informes.emitidos` (datos canónicos como texto, huellas, clave y versión del archivo, corte, emitido_en). Emitir lo mismo devuelve el ya emitido (único por empresa, plantilla, versión, corte y huella de datos). `verificar` regenera con la versión registrada y compara la huella registrada, la del archivo y la regenerada. La tabla rechaza UPDATE, DELETE y TRUNCATE con triggers.
6. Plantilla de ejemplo: parte diario v1 (SO-PE-001/01), con la forma del parte de la demo; huella fija de la versión 1 en su test.

### Hecho

- Paquete `@crm/informes` en `plataforma/informes` con migración `0001-informes.sql` (esquema `informes`).
- Tests (45, Vitest): unitarios de canónico, validación, formatos, maquetación (paginación, encabezado repetido, celdas que siguen en otra página, saneo de caracteres), PDF (misma huella, metadatos), plantillas y parte diario (huella fija v1); integración con PostgreSQL efímero y MinIO real (emitir, idempotencia, verificar, 404 de otra empresa, plantilla alterada detectada, base que rechaza cambios).
- `pnpm verificar` en verde con `DATABASE_URL=.../crm_t0_09`. Sin pantallas: no aplica e2e.
- docs/arquitectura.md: agregado el ejemplo de informes reproducibles.

### Pendientes y advertencias para otras tareas

- Las fuentes estándar del PDF solo dibujan WinAnsi (castellano completo, comillas, rayas): otros caracteres (emojis, «≥») salen como «?» en el PDF; el dato original queda intacto en `datos`. Si hace falta Unicode completo, una versión nueva de plantilla con fuente incrustada (por ejemplo Noto, con licencia OFL) en otra tarea.
- Actualizar pdf-lib cambia los bytes de los PDF: la huella fija del test lo detecta. Una actualización exige mantener la versión anterior para regenerar lo ya emitido.
- Si el insert falla después de subir, queda un PDF bloqueado sin fila (no se puede borrar por el bloqueo); no es un informe. Dos emisiones idénticas simultáneas pueden dejar uno así.
- `datos` se guarda en texto plano: si un informe lleva datos personales (Ley 25.326), el módulo que lo emite decide si van al informe; la plataforma no los cifra.
- La autorización la hace el módulo que emite (con `@crm/identidad`); la plataforma solo filtra por empresa. Falta exponer rutas HTTP y el job de pg-boss para informes programados (T0-11/T0-12 o el módulo regulatorio).
- Revisión: hecha en el mismo contexto (este agente no tiene herramienta para lanzar revisores en paralelo); se agregaron dos guardas que salieron de ella (fila con celdas de más o de menos, títulos de tabla que no dejan lugar). Conviene la revisión independiente en la PR.
