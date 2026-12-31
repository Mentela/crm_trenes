---
id: T1-677
titulo: API: ambiente recibe el tamaño máximo de un archivo
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-665]
requisitos: []
requiere_humano: true
---

## Objetivo

Si una de las fotos de un envío supera el máximo del almacén, ambiente la rechaza recién al subirla, cuando las anteriores ya quedaron guardadas y no se pueden borrar. [T1-665](T1-665-ambiente-prioridad-alta-la-clave-de-un-archivo-se-anota-antes-de-subirlo.md) deja al módulo listo para controlarlo antes, pero la API no le dice cuál es el máximo.

## Criterio de aceptación

- La API le pasa a ambiente `tamanoMaximoDeArchivo`, como ya hace con bienes y sucesos (test).
- Un punto con una foto chica y otra que supera el máximo da 413, sin ningún archivo en el almacén (test por la aplicación completa).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 9
- `apps/api/src/registro.ts`

## Notas

- **Sensible, prioridad media, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- La encontraron las lecturas independientes de la PR #668, 2026-12-31.

### Qué se hizo (2026-12-31)

`apps/api/src/registro.ts` le pasa a ambiente `tamanoMaximoDeArchivo`, como a bienes, sucesos y red ferroviaria: es el mismo `ARCHIVOS_TAMANO_MAXIMO_MB` con que se arma el almacén (50 MB por omisión). No cambia ninguna ruta ni el tope del cuerpo de las de ambiente, que sigue en 96 MiB.

**Qué rutas de ambiente lo respetan.** Las dieciséis que reciben archivos contestan 413 si uno pasa del máximo. Lo que cambia es qué queda en el almacén:

| Rutas (todas `POST /ambiente/…`) | Con un archivo que pasa del máximo |
| --- | --- |
| `linea-de-base/puntos` y `linea-de-base/pasivos` | **Usan el dato.** Miran todas las fotos antes de anotar y de subir: no queda nada |
| `inspecciones`, `acciones-correctivas/:id/implementacion`, `incidentes/:id/medidas`, `pasivos-detectados/:id/comunicacion` y `remediaciones/:id/cierre` | **Todavía no lo usan.** Aceptan varios archivos y los suben de a uno: los anteriores al grande quedan en el almacén, sin nada que los nombre. Es de T1-676 |
| `gestion-social/registros`, `incidentes/:id/aviso-a-seguridad`, `legajos/:id/documentos`, `licencias`, `linea-de-base/versiones/:id/presentacion`, `pedidos-de-informacion/:id/documentos`, `residuos/retiros/:id/cierre`, `sgas/versiones` y `sgas/versiones/:id/presentacion` | No usan el dato, pero aceptan un solo archivo y el almacén lo mide antes de mandarlo: por el tamaño no queda nada |

Se probó con la aplicación completa, además de los puntos y los pasivos, una ruta de cada uno de los otros dos grupos: la inspección con una evidencia chica y otra grande dejó un archivo en el almacén; el registro de gestión social, ninguno. Fue una prueba suelta, que no queda en el repositorio. Las demás se leyeron en el código.

**Para T1-676:** su criterio pide anotar la clave antes de subir, pero no nombra el tamaño. Si las cinco del segundo grupo pasan por `guardarConArchivos`, el control ya viene incluido; si usan las tablas por su lado, hay que sumarlo.

**El teléfono.** La cola no queda trabada. Con la cola de verdad (`plataforma/ui/src/sinConexion/cola.ts`, sin tocarla) contra la aplicación escuchando, el envío con la foto grande quedó «rechazado» y el siguiente se envió. También fue una prueba suelta, con el `fetch` de Node y no con un navegador. Junto al registro se lee «La API lo rechazó (413): Pesa 1048577 bytes; el máximo es 1048576». Se entiende que un archivo es demasiado grande, con tres límites:

- No dice cuál de las fotos es, y el tamaño está en bytes. El texto es de `plataforma/archivos`.
- El teléfono no avisa al sacar la foto: quien carga sin señal se entera cuando la recupera.
- Un envío rechazado no se puede corregir en el teléfono: hay que cargarlo de nuevo sin esa foto y descartar el rechazado.

Con señal, la pantalla dice «No se guardó. El archivo supera el tamaño máximo» y conserva los datos. Esto ya era así: el 413 y su texto no cambian.

**Lo que no resuelve:** las fotos que ya quedaron en el almacén por este motivo siguen ahí, anotadas si son posteriores a T1-665. Además, `modulos/ambiente/SPEC.md` («Envíos con archivos») todavía dice que la API no pasa el máximo: es de otro módulo y lo puede corregir T1-676.

### Verificación

- Tests nuevos: `apps/api/src/fotosDeAmbiente.test.ts` (la aplicación como en el arranque, atendida como `crm_app`, con PostgreSQL y un S3 reales y un bucket propio que se lista entero antes y después) y uno en `registro.test.ts`. Se vieron en rojo antes del cambio: el 413 ya salía, pero dejaba la foto chica en el almacén y dos cargas anotadas, para un punto y para un pasivo. El control de que una foto del máximo justo se guarda ya pasaba.
- **Ningún assert existente cambió.**
- Con Node 24 y dos procesos: los tests de `apps/api` que tocan ambiente, archivos, topes, composición y arranque, y `enviosRepetidos.test.ts` de ambiente (235 en 13 archivos). También lint, límites, trazabilidad y los tipos de la API. `apps/worker` no se corrió: no importa nada de lo que cambia. La corrida completa de `pnpm verificar` queda para el CI.

## Para la revisión final

- **Tema:** 9. Evidencias que no se pueden borrar
- **Prioridad:** media
- **Qué cambió:** Cuando alguien carga un punto o un pasivo de la línea de base con varias fotos y una pesa más que el máximo permitido (50 MB si no se configura otro), el sistema rechaza el envío antes de guardar ninguna. Antes lo rechazaba igual, pero las fotos anteriores a la grande ya habían quedado guardadas.
- **Por qué es sensible:** El almacén de fotos no permite borrar nada durante toda la concesión y una foto puede mostrar personas (Ley 25.326, art. 9). Cada envío rechazado dejaba fotos que nadie iba a usar y que no se podían sacar.
- **Qué mirar:** Falta lo mismo en otras cinco cargas de ambiente que aceptan varios archivos: inspecciones, acciones correctivas, medidas de un incidente, comunicación de un pasivo detectado y cierre de una remediación. Ahí todavía pueden quedar guardados los archivos anteriores al que se rechaza. ¿Está hecha T1-676, y las incluye, antes de cargar los datos reales? Además, quien carga sin señal se entera de que una foto es demasiado grande recién al recuperarla, y el aviso no dice cuál es: ¿alcanza con eso?
- **Si está mal:** Podría rechazarse una foto que debía entrar, o quedar guardadas fotos de un envío rechazado. El envío rechazado sigue en el teléfono, con su motivo, hasta que la persona lo descarta, y no frena a los demás. Nada de lo ya guardado cambia.
