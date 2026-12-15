---
id: T1-129
titulo: Sucesos: verificación del expediente y carga de evidencias acotadas, y alertas de medidas sin carreras ni datos de más
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-29, T1-30]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar lo que encontraron las revisiones de la PR #142 (T1-29) y de la PR #149 (T1-30). La verificación del expediente y la carga de evidencias se pueden usar para agotar memoria o llenar el almacén COMPLIANCE, que no se puede vaciar. Además, la alerta de medidas vencidas tiene una carrera y publica más datos de los necesarios.

## Criterio de aceptación

Evidencias (`src/aplicacion/evidencias.ts`, `src/http/evidencias.ts`), REQ-SUC-010:

- `verificarExpediente` no junta los archivos en memoria: lee y verifica de a uno (`almacen.leer` ya compara la huella, pero **no** está acotado por tamaño: trae el objeto entero a memoria), suelta cada contenido antes de leer el siguiente y tiene un tope de archivos y de bytes por verificación (422 con su código al pasarlo). Lo que acota cada lectura es que `subir` solo acepta archivos de hasta `tamanoMaximo` (lo valida con `validarArchivo`) y que el tope de bytes se controla con el `tamano` guardado de cada evidencia **antes** de leerla. No se cambia `@crm/archivos`: esta tarea no depende de ninguna de `plataforma/archivos` (ver `plan/decisiones.md`). Test del tope.
- La verificación tiene un tope y un candado por suceso. Una verificación simultánea del mismo suceso se rechaza (409) con `pg_advisory_xact_lock` o el try-lock equivalente. La otra opción es pasarla a un job y devolver el resultado cuando termine. Test de las dos verificaciones simultáneas.
- La carga de evidencias tiene un límite de frecuencia y de cantidad por usuario y por suceso. Pasado el límite responde 429 con su código. Test.
- El `bodyLimit` de las rutas que cargan archivos (`POST` de evidencias en `src/http/evidencias.ts` y de evidencias de medidas en `src/http/investigacion.ts`, que hoy usan el `LIMITE_DEL_CUERPO` fijo de 64 MiB) se calcula con una opción nueva y opcional del módulo, `tamanoMaximoDeArchivo` (en bytes), en `DependenciasDeSucesos` (`src/aplicacion/sucesos.ts`): base64 ocupa 4/3, más un margen para el resto del cuerpo. El puerto `Almacen` de `@crm/archivos` no expone `tamanoMaximo` y esta tarea no lo cambia: el valor es configuración del módulo, que la API le pasa desde `configuracion.archivos.tamanoMaximo` en T1-136. Sin la opción, se usa 50 MiB, el valor por omisión de `ARCHIVOS_TAMANO_MAXIMO_MB` (`plataforma/archivos/src/configuracion.ts`), con su comentario. Test: con la opción inyectada baja, un cuerpo apenas por encima del límite da 413 y uno apenas por debajo llega a la aplicación.
- La intención de carga queda registrada antes de subir el archivo. Así un archivo que llegó al almacén sin una fila en la base se puede detectar como huérfano. Test del caso en que falla la base después de subir.
- `GET /sucesos/:id/evidencias` se pagina con `limite` y `despuesDe`, como `GET /sucesos/evidencias`.
- La auditoría del alta no copia enteros `descripcion` ni `nombreDeArchivo`: los recorta o guarda solo su largo. En el OpenAPI, los dos campos advierten que no deben llevar datos personales.

Medidas (`src/aplicacion/medidas.ts`), REQ-SUC-013:

- `avisarMedidasVencidas` bloquea la medida (`forUpdate`) dentro de la transacción y vuelve a comprobar que siga `pendiente` y vencida antes de insertar la alerta. Test: una medida cumplida entre la lectura y el aviso no avisa.
- `GET /sucesos/medidas?vencidas=false` devuelve solo las que no están vencidas sin cumplir. Hoy el filtro solo actúa con `true`. Test.
- `responsable` no sale en los eventos de medidas (`sucesos.alerta-de-medida` y los de alta y cambio), o solo sale si es un código de cargo o área validado y no un nombre. Se actualiza el contrato de eventos y su test.

## Fuentes

- Revisión de la PR #142 (T1-29) y de la PR #149 (T1-30), 2026-11-30.
- REQ-SUC-010, REQ-SUC-013; Ley 25.326 (datos personales); ADR 0012 (contrato de eventos).

## Notas

- Creada por T1-128 (2026-11-30).
- Ajustada por T1-150 (2026-12-01): el `bodyLimit` sale de la configuración del módulo (`tamanoMaximoDeArchivo`), no del puerto `Almacen`, que no expone `tamanoMaximo`; y se corrige que `almacen.leer` esté acotado por `tamanoMaximo` (no lo está: lo acotan el tamaño validado al subir y el tope de bytes). Sigue sin depender de `plataforma/archivos` (ver `plan/decisiones.md`).
- Hecha por T1-129 (2026-12-15). Plan: (1) tests de integración nuevos en `src/http/evidenciasYMedidasAcotadas.test.ts` y unitario en `dominio/investigacion.test.ts`; (2) migración `0022-cargas-de-evidencia.sql`; (3) carga acotada; (4) verificación acotada; (5) medidas; (6) SPEC, contrato y arquitectura. Lo hecho:
  - Carga: `registrarEvidencia` valida el archivo con `validarArchivo` contra la opción nueva `tamanoMaximoDeArchivo` de `DependenciasDeSucesos` (50 MiB por omisión, `TAMANO_MAXIMO_PREDETERMINADO`), confirma la intención en `cargas_de_evidencia` (0022, inalterable, sin clave foránea desde la evidencia porque las anteriores no tienen carga) antes de subir, y cuenta ahí el límite por usuario y suceso con `pg_advisory_xact_lock` (`limitesDeEvidencias`, por omisión 30 cada 10 minutos y 1000 en total; 429 `demasiadas-cargas-de-evidencia` o `tope-de-cargas-del-suceso`). `cargasHuerfanas` lista las intenciones sin evidencia (sin ruta: para quien concilie). El `bodyLimit` de `POST /sucesos/:id/evidencias` y `POST /sucesos/medidas/:id/evidencias` es `limiteDelCuerpoConEvidencia` (4/3 más 64 KiB). La auditoría del alta guarda `largoDeNombreDeArchivo` y `largoDeDescripcion`; el OpenAPI advierte en los dos campos. `GET /sucesos/:id/evidencias` pagina con `limite` y `despuesDe` (cursor por hora de captura e id).
  - Verificación: una transacción con `pg_try_advisory_xact_lock` por suceso (409 `verificacion-en-curso`), tope de archivos (evidencias y versiones con archivo) y de bytes de evidencias con el `tamano` guardado antes de leer (422 `verificacion-excede-tope`; por omisión 2000 archivos y 10 GiB) y lectura de a un archivo (solo queda la huella).
  - Medidas: `avisarMedidasVencidas` bloquea la medida (`for update`) y vuelve a comprobar que siga pendiente y vencida; `vencidas=false` devuelve todas menos las vencidas sin cumplir; `responsable` sale en `sucesos.medida-registrada` y `sucesos.alerta-de-medida` solo si es un cargo del catálogo de `@crm/identidad` (código o nombre exacto, `responsableParaEventos`), si no el campo no viene (contrato y SPEC actualizados; el evento sigue en versión 1 porque el campo pasa a opcional y no hay consumidores).
  - `cargas_de_evidencia` se suma a las tablas hijas del suceso de la exportación (`aplicacion/exportacion.ts`), que exige filtro de alcance para toda tabla del esquema.
- Choques con tests existentes (no se cambiaron): `http/evidencias.test.ts` compara `GET /sucesos/:id/evidencias` con `toEqual({ sucesoId, evidencias })`, por eso `siguiente` viene solo cuando hay otra página (en `GET /sucesos/evidencias` viene `null`). `http/investigacion.test.ts` espera `responsable: "Jefe de Vía y Obras"` en la alerta: por eso se acepta también el nombre exacto del cargo del catálogo, no solo su código.
- Para otra tarea (fuera del alcance: `src/web` lo toca T1-154): `ExpedienteDelSuceso.tsx` lee `GET /sucesos/:id/evidencias` sin seguir `siguiente`, así que con más de 50 evidencias muestra solo la primera página. Tampoco hay todavía una tarea del worker que concilie `cargasHuerfanas`, ni la API (T1-136) pasa `tamanoMaximoDeArchivo`.
- Ajuste de la revisión de la PR #343 (2026-12-15): `verificarExpediente` dejaba abierta una transacción, y con ella una conexión del pool, durante todas las lecturas del almacén (hasta 2000 archivos y 10 GiB): con 10 verificaciones de sucesos distintos el pool de la API (10) se agotaba para todas las empresas. Ahora: (1) tope por proceso `verificacionesSimultaneas` (4 por omisión) que responde 429 `demasiadas-verificaciones`; (2) una transacción corta toma el candado del suceso como fila de `verificaciones_del_expediente` (agregada a 0022: `suceso_id` primaria, `verificacion` (el id de la verificación que lo tiene; no se llama `token` para no confundirse con una credencial en la exportación), `tomada_en`, `vence_en`, `conservar_hasta`; no se borra, se suelta poniendo `vence_en` en la hora de la base y se retoma si venció, `vencimientoDeVerificacionMs` 30 minutos por omisión), controla el tope (422) y lee evidencias, versiones y firmas; (3) la E/S del almacén corre fuera de toda transacción; (4) otra transacción corta audita y suelta el candado (si algo falla antes, se suelta en `finally`; si el proceso se cae, vence solo). La tabla se suma a las hijas del suceso de la exportación. Tests nuevos en `src/http/evidenciasYMedidasAcotadas.test.ts` (fallaban antes del arreglo): con un pool de 2 y 3 verificaciones bloqueadas en el almacén la base sigue respondiendo y el mismo suceso sigue dando 409; pasado el tope por proceso, 429; un candado colgado vence. OpenAPI (429) y SPEC actualizados.
- La pantalla del expediente (`ExpedienteDelSuceso.tsx`) no seguía `siguiente` de `GET /sucesos/:id/evidencias`: eso lo arregla T1-154 (#344).
