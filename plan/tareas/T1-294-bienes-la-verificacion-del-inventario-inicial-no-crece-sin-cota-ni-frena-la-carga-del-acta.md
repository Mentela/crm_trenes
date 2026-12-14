---
id: T1-294
titulo: Bienes: la verificación del inventario inicial no crece sin cota ni frena la carga del acta y la comunicación de la huella
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-216, T1-293]
requisitos: [REQ-BIE-006, REQ-BIE-007]
requiere_humano: true
---

## Objetivo

Seguimiento de la revisión de la PR #300 (T1-216), hallazgo **medio** tratado como seguridad y disponibilidad (no va a deuda). La parte de `plataforma/auditoria` es [T1-293](T1-293-auditoria-el-historial-del-modulo-filtra-por-acciones.md).

En `origin/tarea/T1-216` (`c7ac32f`, la #300 sin integrar), `verificarInventarioInicial` (`modulos/bienes/src/aplicacion/inventarioInicial.ts`, líneas 415 a 470) toma `candadoDelActa` (línea 424; `actaDelInventario.ts`, líneas 229 y 230: `pg_advisory_xact_lock`, espera sin tope) y, con el candado tomado, arma la prueba (`pruebaDelInventario`, que en la línea 687 de `actaDelInventario.ts` llama a `registrosEncadenados`, líneas 514 a 536). `registrosEncadenados` lee **todas** las páginas del historial del inventario y descarta en memoria lo que no es `cargar-acta` ni `comunicar-huella` (línea 530); cada verificación deja un registro `verificar` del mismo recurso (líneas 462 a 467 de `inventarioInicial.ts`). La ruta `POST /bienes/inventarios-iniciales/:id/verificacion` (`src/http/index.ts`, líneas 750 a 766) pide solo el permiso de leer (`leerInventarios`, línea 694) y no tiene tope.

Resultado: cualquiera con permiso de lectura del inventario puede repetir el POST sin límite; cada llamada lee todos los «verificar» anteriores (el costo crece sin cota) con el candado del acta tomado, y mientras tanto `cargarActaDelInventarioInicial` y `registrarComunicacionDeLaHuella` (que toman el mismo candado, líneas 281 y 373) esperan. Son los pasos que dejan constancia del Acta de TdP y comunican la huella a la CNRT, el Concedente y BCyL (contrato 5.4.2 y 34.3; ADR 0017, A + D), y la línea de base de los dos primeros años sale de ese inventario (contrato 9.6.7, REQ-BIE-007).

## Criterio de aceptación

- **Filtro (T1-293):** `registrosEncadenados` pide al historial solo `acciones: [ACCIONES_ENCADENADAS.cargarActa, ACCIONES_ENCADENADAS.comunicarHuella]` (`actaDelInventario.ts`, líneas 66 a 70) y deja de filtrar en memoria; el cruce con las filas (`cruceConLasFilas`) no cambia. Con muchos «verificar» previos, la verificación lee las mismas páginas que sin ellos.
- **Tope de frecuencia (obligatorio).** Un tope por usuario e inventario en una ventana deslizante (constante con nombre, como `TOPE_DE_VERIFICACION_PARA_TERCEROS` de `plataforma/auditoria/src/terceros.ts`, líneas 35 a 44, con su porqué en el comentario). Es obligatorio aunque la verificación deje de esperar `candadoDelActa`: sin tope, cualquiera con `leerInventarios` (`src/http/index.ts`, línea 694; la ruta, 750 a 766) repite el POST sin cota, y cada llamada lee los PDF del almacén (`leerArchivos`, línea 421 de `inventarioInicial.ts`), llama a `auditar`, que toma la cabeza global de la cadena (`plataforma/auditoria/src/auditar.ts`, líneas 32 a 47: frena a toda escritura auditada, también `cargar-acta` y `comunicar-huella`, mientras dura su transacción), y agrega un registro `verificar` (la cadena crece sin tope). Condiciones:
  - la cuenta no toma `candadoDelActa` y **se serializa** por usuario e inventario: una transacción corta con `pg_advisory_xact_lock` sobre una clave propia del tope (distinta de la del acta), como el intento de `terceros.ts` (líneas 164 a 167; el candado en 284 a 286), o un conteo atómico equivalente. Sin serializar, una ráfaga concurrente del mismo usuario lee la misma cuenta y pasa junta;
  - la llamada cuenta antes de leer el almacén y el historial (como el intento de `terceros.ts`), así cuenta aunque después falle;
  - pasado el tope, 429 (`ErrorDeDominio`, código fijo) sin leer el almacén ni el historial, auditado a lo sumo una vez por ventana, para que el rechazo tampoco haga crecer la cadena sin cota. Si la cuenta usa los registros de la auditoría, los pide con el filtro de T1-293.
- **Leer sin el candado (optativo, recomendado).** Además del tope, la verificación puede leer filas y registros en una transacción `repeatable read` (una sola foto de la base, en la que una carga o comunicación en curso se ve entera o no se ve, porque fila y registro se escriben en la misma transacción) en vez de esperar `candadoDelActa`: el tope acota cuántas veces por ventana un usuario frena la carga del acta, pero no lo que tarda cada verificación con el candado tomado, ni suma entre usuarios distintos. Si se hace, el comentario de la línea 423 se corrige con el porqué; si `repeatable read` choca con `auditar` (el candado de la cabeza de la cadena) o con el registro `verificar`, la tarea lo prueba y lo explica, y el registro va en una transacción aparte después de leer. Si no se hace, la PR dice por qué el tope alcanza.
- Tests contra PostgreSQL y MinIO reales, con `REQ-BIE-006` en el título, en `src/http/verificacionDelInventario.test.ts`:
  - con más de `LIMITES_DEL_HISTORIAL.registros` (1000) registros `verificar` del inventario en la auditoría (insertados con `auditar` en el test, no con 1000 POST), la verificación da el mismo resultado que sin ellos y lee una sola página del historial (se comprueba contando las llamadas a la lectura del historial o las consultas a `auditoria.registro`; el test dice cómo);
  - si la tarea deja de esperar el candado (opción optativa): con `candadoDelActa` tomado por otra transacción abierta que ya insertó la fila de una comunicación y su registro `comunicar-huella` sin confirmar, la verificación termina sin esperarla (con un `statement_timeout` o un tope de tiempo en el test que fallaría si esperara) y da `integro: true` sin esa comunicación; confirmada la otra, la verificación siguiente la ve;
  - el tope: la llamada `tope + 1` del mismo usuario sobre el mismo inventario da 429 sin leer el almacén; la de otro usuario o de otro inventario, no; una segunda llamada rechazada en la misma ventana no deja otro registro; pasada la ventana (con el reloj inyectado), vuelve a pasar;
  - el tope con llamadas concurrentes: `tope + k` llamadas simultáneas del mismo usuario sobre el mismo inventario (`Promise.all`, cada una con su conexión) dan exactamente `tope` respuestas 200 y `k` 429;
  - los tests de la #300 (`verificacionDelInventario.test.ts`, líneas 186 a 345 en `c7ac32f`) siguen pasando sin cambiar sus asserts. Ningún test existente se afloja.
- La verificación sigue diciendo qué comprobó y contra qué (REQ-BIE-006) y sigue comparando las columnas de la línea de base con el registro del congelamiento (REQ-BIE-007; contrato 9.6.7): ninguna comprobación se saca para ganar velocidad.
- `modulos/bienes/SPEC.md` («Verificación», en «Inventario inicial del Acta de TdP») dice cuál es el tope (y su porqué) y, si la verificación ya no espera el candado, cómo se evita que frene la carga del acta.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #300 (T1-216), sesión del 2026-12-14, hallazgo medio (seguridad y disponibilidad).
- REQ-BIE-006 y REQ-BIE-007; contrato 5.4.2, 9.6.7 y 34.3; ADR 0017 (A + D); contrato 7.2.10.2 (autorización por recurso).
- `origin/tarea/T1-216` (`c7ac32f`): `modulos/bienes/src/aplicacion/inventarioInicial.ts` (`verificarInventarioInicial`, líneas 405 a 470: `leerArchivos` antes de la transacción en 421, `candadoDelActa` en 424, `auditar` con `verificar` en 462 a 467), `src/aplicacion/actaDelInventario.ts` (`ACCIONES_ENCADENADAS`, 66 a 70; `candadoDelActa`, 229 y 230; el candado en la carga y en la comunicación, 281 y 373; `historialDeBienes`, 502; `registrosEncadenados`, 514 a 536; la llamada en `pruebaDelInventario`, 687), `src/http/index.ts` (`leerInventarios`, 694; la ruta, 750 a 766) y `src/http/verificacionDelInventario.test.ts`.
- `origin/desarrollo` (`56a085b`): `plataforma/auditoria/src/terceros.ts` (el tope de la verificación para terceros, líneas 35 a 44; el intento serializado por usuario con `pg_advisory_xact_lock`, 164 a 167, y el candado, 284 a 286; el precedente de T1-212, T1-224 y T1-226 en `plan/decisiones.md`) y `plataforma/auditoria/src/auditar.ts` (`auditar` toma la cabeza global de la cadena, líneas 32 a 47).
- Revisión independiente de la PR de plan #298 (T1-282), 2026-12-14: el tope pasa a obligatorio (medio) y la cuenta se serializa (bajo).

## Notas

- Creada el 2026-12-14 por [T1-282](T1-282-plan-seguimientos-de-la-revision-de-294-295-y-297.md).
- **Humana:** depende de T1-216, humana y sin integrar (la #300 está abierta; en `desarrollo` T1-216 sigue `lista`), y de T1-293, humana (`plataforma/auditoria`): por la instrucción 9 de T0-30 no puede ser automática. Además toca la verificación de una constancia ante el Concedente (instrucción 8). Ninguna tarea automática depende de esta.
- Se toma cuando T1-216 y T1-293 estén hechas. Si la #300 se integra con otras líneas, las citas se actualizan al tomarla.
- El filtro saca el crecimiento de la lectura, pero cada llamada sigue leyendo el almacén, tomando la cabeza de la cadena y dejando un registro `verificar`: sin tope, la cadena crece con cada POST aunque ya no se lea. Por eso el tope es obligatorio y la lectura sin candado, optativa (corregido el 2026-12-14 por la revisión de la #298: antes bastaba una de las dos).
