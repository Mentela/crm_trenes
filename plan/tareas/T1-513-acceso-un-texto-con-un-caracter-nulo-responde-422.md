---
id: T1-513
titulo: Acceso: un texto con un carácter nulo responde 422
etapa: 1
modulo: modulos/acceso
estado: hecha
depende: [T1-502]
requisitos: [REQ-ACC-001]
requiere_humano: false
---

## Objetivo

Un texto con el carácter U+0000 responde 500 en las rutas de acceso, porque PostgreSQL no lo admite. No queda nada guardado, pero quien lo carga no sabe qué corregir. Ya pasaba antes de [T1-502](T1-502-acceso-clasificar-los-textos-escritos-a-mano-que-quedan-en-la-auditoria.md).

## Criterio de aceptación

- Las rutas que reciben texto responden 422 y dicen en qué campo está. No se guarda nada.
- Tests por ruta, atendidos con `crm_app`; un caso por cada recurso del módulo. `pnpm verificar` en verde.

## Fuentes

- REQ-ACC-001.

## Notas

- Orden: prioridad baja.
- Si pasa en otros módulos, se anota y se propone una tarea para cada uno: esta es solo de acceso.
- Pedida por la sesión de revisión en la PR #528, 2026-12-25.

### Plan

1. Un test por ruta con todos sus campos de texto, atendido con `crm_app`, visto en rojo.
2. Una función pura en el dominio que dice qué campos tienen un texto que la base no admite, y un solo control para todas las rutas del módulo.
3. OpenAPI y `SPEC.md`.

### Qué se hizo

- Las 26 rutas de acceso que reciben texto responden 422 `texto-no-admitido` con cada campo en `errores`, sin repetir lo recibido y sin guardar nada. Valen los campos del cuerpo (también los anidados), los de la consulta y el id de la dirección. La única ruta que no recibe texto es la de los pendientes de la transición.
- El control es un gancho `preValidation` del plugin (`src/http/index.ts`), después de la identidad: sin token o sin permiso sigue siendo 401 o 403. Recorre lo que declara el esquema de cada ruta (`src/dominio/textosAdmitidos.ts`), así que una ruta nueva queda cubierta sin sumar código y el nombre del campo nunca es un texto del usuario.
- **También los surrogates sin pareja.** Los textos que van al evento, que es `jsonb`, respondían 500: se vio en el fundamento del rechazo de una solicitud y en la `correccion` de una presentación. Los que solo van a una columna `text`, como la constancia, eran peor: respondía 200 o 201 y se guardaba otro texto, con U+FFFD en lugar del carácter. Ahora es el mismo 422.
- Un campo con patrón o lista cerrada (la línea, una fecha, un estado) con uno de estos caracteres respondía 400 y ahora responde 422, como los demás. Los otros 400 no cambian.
- Se siguió el criterio de red-ferroviaria (`dominio/inventarioDeInicio.ts`) sin importar su código. En plataforma no hay una utilidad: `@crm/auditoria` tiene el mismo control en `limites.ts`, pero no lo exporta. Si se quiere usar en todos los módulos, convendría una función en `@crm/nucleo`; no se agregó acá.

### Límites

- En la dirección, un surrogate suelto no se puede escribir en UTF-8 válido: en el id de la ruta responde 400 sin nombrar el campo, y en `despuesDe` responde 200 como cualquier id que no existe. No hay 500 ni se guarda nada.
- `instance`, en toda respuesta de error, es la dirección pedida: si el carácter viene en el id, la dirección lo lleva codificado (`%00`). Lo arma `apps/api` para todos los módulos.
- Un cuerpo que es solo un texto (`"a\u0000"`) no nombra ningún campo: responde 400 por la forma, como antes.
- Una clave que el esquema no declara se descarta, como antes, aunque tenga uno de estos caracteres.

### El mismo problema en otros módulos (sin tocar)

Se probó con una prueba descartable, que no quedó en el repo: la API entera contra una base vacía, un usuario concesionario y U+0000 en cada id de la dirección, cada texto de la consulta y cada texto del cuerpo. Responden 500 (22021 de PostgreSQL) en estos lugares, archivo y línea de la consulta que falla:

| Módulo | Rutas | Dónde |
| --- | --- | --- |
| `modulos/sucesos/src/aplicacion/` | 72 | `arrollamientos.ts`:354; `avisos.ts`:334; `capacitaciones.ts`:168, 181, 306, 360, 395, 415, 497, 542; `comun.ts`:168; `comunicaciones.ts`:533; `convenios.ts`:394, 738; `danos.ts`:734; `delSuceso.ts`:86; `emergencias.ts`:302, 324, 510; `evidencias.ts`:496; `expediente.ts`:803; `investigacion.ts`:428; `medidas.ts`:453; `normalizacion.ts`:376; `pedidosDeInforme.ts`:370; `simulacros.ts`:184, 216; `sucesos.ts`:693, 725, 959, 1074; `versiones.ts`:249, 278, 290, 474, 522, 665 |
| `modulos/ambiente/src/aplicacion/` | 59 | `accionesCorrectivas.ts`:280, 303, 353, 392; `desvios.ts`:206, 237; `gestionSocial.ts`:260, 298, 320, 572, 614, 624; `incidentes.ts`:329, 498, 538; `inspecciones.ts`:405, 449, 470; `legajos.ts`:259, 319, 357; `licencias.ts`:260, 283, 304, 409; `pasivos.ts`:216, 251, 274; `pasivosDetectados.ts`:388, 420, 446, 549; `pedidos.ts`:242, 313, 426, 446; `puntos.ts`:193, 221, 244; `remediaciones.ts`:277, 300, 381, 418; `residuos.ts`:217, 290, 329, 339, 556; `sgas.ts`:208, 235, 266; `versiones.ts`:383, 405, 426 |
| `modulos/bienes/src/aplicacion/` | 47 | `actaDelInventario.ts`:201; `bienes.ts`:417, 477, 543; `cierreDeFotos.ts`:153, 417, 889, 939; `comun.ts`:45; `informesConjuntos.ts`:163, 291; `inventarioInicial.ts`:191, 633, 744; `observaciones.ts`:133, 683; `ocupaciones.ts`:173, 308, 413; `pedidoDeCongelamientoGuardado.ts`:87; `pedidosDeCongelamiento.ts`:236; `reclamos.ts`:310, 324, 613; `relevamientos.ts`:142, 228, 320 |
| `modulos/stc/src/aplicacion/` | 5 | `renovaciones.ts`:52; `sistemas.ts`:252, 274, 331 |
| `modulos/peaje/src/aplicacion/` | 2 | `peajeMaximo.ts`:206, 244 |
| `modulos/trafico/src/aplicacion/` | 2 | `decisiones.ts`:313, 335 |

Casi todas son el id de la dirección y `despuesDe`. En el cuerpo, con la base vacía, se vio en:

- sucesos: `POST /sucesos/plan-de-respuesta/cambios-significativos` (descripcion), `POST /sucesos/plan-de-respuesta/capacitaciones` (asistentes.0), `POST /sucesos/plan-de-respuesta/personal` (legajo), `POST /sucesos/plan-de-respuesta/personal` (nombre), `POST /sucesos/recursos-de-auxilio` (base), `POST /sucesos/recursos-de-auxilio` (descripcion).
- ambiente: `POST /ambiente/acciones-correctivas` (desvioId), `POST /ambiente/pedidos-de-informacion` (asunto), `POST /ambiente/pedidos-de-informacion` (referencia), `POST /ambiente/pedidos-de-informacion` (requirente), `POST /ambiente/remediaciones` (pasivoDetectadoId), `POST /ambiente/residuos/retiros` (tipo).
- bienes: `POST /bienes/cierres-de-fotos` (fotos.0), `POST /bienes/observaciones` (bienId), `POST /bienes/ocupaciones` (bienId), `POST /bienes/relevamientos` (bienId).

Las demás rutas que escriben respondieron 400, 403, 404 o 422 antes de llegar a guardar, porque no había recursos cargados o el cuerpo generado no cumplía otra regla: **no está probado que estén bien**. En red-ferroviaria ninguna respondió 500. En exportación todas respondieron 403 por el rol del usuario: sin probar. Los surrogates no se probaron fuera de acceso; donde el texto va a una columna `text`, es de esperar que se guarde cambiado sin aviso.

Se propone una tarea para cada uno: sucesos, ambiente, bienes, stc, peaje y tráfico; y revisar exportación.

### Verificación

- Los tests por ruta se vieron fallar antes del código: 26 de 26, con 500, 400 o la escritura hecha. Sobre `7872427`, con el gancho quitado fallaban 28 de los 32 del archivo. Los cuatro que pasaban igual comprueban la lista de rutas y campos contra los esquemas, lo que no tenía que cambiar y que no haya 500 en los casos raros. Los tres del dominio se escribieron junto con el código.
- Cada test por ruta compara, antes y después, todas las filas de las tablas de `acceso`, `auditoria.registro` y `eventos.outbox`, leídas con la dueña de la base.
- Con código de salida 0, por separado: `pnpm lint`, `pnpm -r --workspace-concurrency=2 typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest con `--maxWorkers=2` sobre `modulos/acceso` y la composición, el registro y el OpenAPI de la API (21 archivos, 232 tests).
- La corrida completa del repo, con cobertura, queda para el CI. No se tocaron pantallas: sin Playwright.
- **Revisión:** primero la hizo quien escribió el código. Después lo leyeron revisores en contexto limpio sobre `7872427`, sin hallazgos graves. Se corrigieron los tres detalles que encontraron: esta nota decía que un solo texto respondía 500 con un surrogate; un cuerpo que era solo un texto respondía 422 con el campo vacío; y en las dos rutas de presentación el caso sembrado no llegaba a la escritura, porque otra regla lo rechazaba antes. Ahora un test comprueba que con un texto común esas dos sí guardan.
- No cambió ningún assert de los tests que ya existían.
