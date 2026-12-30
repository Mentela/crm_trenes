---
id: T1-573
titulo: Eventos: un módulo declara externos solo sus propios eventos
etapa: 1
modulo: plataforma/eventos
estado: hecha
depende: [T1-550]
requisitos: [REQ-PLA-004]
requiere_humano: true
---

## Objetivo

Seguimientos de [T1-550](T1-550-eventos-un-evento-interno-no-sale-a-un-sistema-externo.md). Un módulo puede declarar externo el evento de otro: con `eventoExterno({ tipo: "sucesos.suceso-actualizado", … })` en el contrato de ambiente pasan el test y `pnpm limites`, y el evento sale. Hoy ningún módulo declara eventos. **Tiene que estar antes de que alguno lo haga ([T1-551](T1-551-sucesos-los-eventos-que-no-tiene-que-recibir-un-externo-son-internos.md)).**

## Criterio de aceptación

- El prefijo del tipo tiene que ser el del módulo que declara. Con otro falla, y un test lo muestra.
- El control de qué archivos importan `@crm/eventos/definicion` también detecta comillas invertidas, un `.mts`, un archivo de `plataforma/eventos/src` y un `export *` en su índice. Un comentario que nombra la ruta no lo hace fallar.
- Un test que falle si se quita cada uno de estos controles: el filtro `o.externo = true` de `devolverALaCola`; que un despacho vacío en el medio no repita el aviso de un tipo no declarado, y que una suscripción que ya no está activa se olvide; que la versión sea un entero (1.5, `NaN`).
- El título de `permisosDelWorker.test.ts` que dice «seis columnas» dice siete, sin cambiar sus asserts.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.5.1; técnico 9.2.1 inc. 4; REQ-PLA-004.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #577, 2026-12-28, por delegación.
- Si el prefijo no se puede comprobar sin tocar `herramientas/` ni otro módulo, se escribe en la nota y se frena: `pnpm limites` es un archivo de control.

### Qué se hizo (2026-12-29)

- **El módulo que declara sale de la carpeta del archivo**, no de un parámetro. Un test lee todo el código de `apps/`, `plataforma/` y `modulos/`: en `modulos/<m>/src/contratos.ts` o `dominio/eventos.ts`, cada `eventoExterno` tiene que declarar un tipo que empieza con `<m>.`. El punto cuenta, así que `bienes` no puede declarar `bienes-raices.alta`, ni al revés.
- **El tipo se lee en la llamada.** Un contrato importa `eventoExterno` solo por su nombre y lo llama con un objeto y el `tipo` como texto fijo. Con una constante, `...otraDefinicion`, un alias, un `export *` u otra forma de esconderlo, falla. Así se cierra también el límite que había dejado T1-550: un contrato que reexportara la entrada.
- **El control de imports** lee el árbol de sintaxis (`parseAst`, que ya trae Vitest; no hay dependencia nueva), no el texto. Ve comillas invertidas, `import()`, `require`, `createRequire`, `.mts`, `.cts` y `.tsx`, un archivo de `plataforma/eventos/src`, un `export *` en su índice y una ruta que empieza con `@crm/eventos/` y se completa al correr. Un comentario no cuenta. También mira los archivos que no están en `src`, y que `package.json` llegue a `definicion.ts` por una sola entrada.
- No hizo falta una migración, ni tocar `herramientas/` u otro módulo. `eventoExterno`, `publicar` y el despachador no cambian: en `definicion.ts` solo cambia el comentario. El control está en `src/declaraciones.test-utils.ts`.

### Prefijo de los eventos que publica cada módulo

Todos usan el nombre de su carpeta: no hace falta ninguna excepción y no hay lista de excepciones.

| Módulo | Prefijo | Tipos definidos |
| --- | --- | --- |
| `modulos/acceso` | `acceso` | 12 |
| `modulos/ambiente` | `ambiente` | 55 |
| `modulos/bienes` | `bienes` | 35 |
| `modulos/exportacion` | `exportacion` (en `dominio/eventos.ts`) | 2 |
| `modulos/peaje` | `peaje` | 1 |
| `modulos/red-ferroviaria` | `red-ferroviaria` | 56 |
| `modulos/stc` | `stc` | 7 |
| `modulos/sucesos` | `sucesos` | 53 |
| `modulos/trafico` | `trafico` | 4 |
| `plataforma/*` y `apps/*` | no publican eventos en el outbox | 0 |

### Límites

- **Es un control de los tests, no del sistema andando.** `eventoExterno` no sabe quién lo llama y lo usa también la web, donde no hay ruta de archivo. Una declaración ajena no se integra porque falla `pnpm verificar`, pero `pnpm limites` solo no la ve.
- Una ruta armada entera al correr, sin nombrar `@crm/eventos/` ni `eventos/definicion`, no se detecta. Tampoco se miran los archivos `*.test.ts` y `*.test-utils.ts`, como antes.
- Sigue lo que anotó T1-550: un `insert` directo en el outbox como `crm_app` puede poner `externo` en `true`. Lo frena `pnpm limites`.

### Tests y verificación

- Con el control anterior fallaban 34 de los tests nuevos. **Mutación:** se quitó cada control por separado y se corrieron `definicion.test.ts` y `externos.test.ts` (80 tests).

| Qué se quitó o se puso | Tests que fallan |
| --- | --- |
| La comparación del prefijo con la carpeta | 5 |
| El punto del prefijo (`bienes` y `bienes-raices`) | 2 |
| Exigir el tipo escrito en la llamada; sin `...` ni claves calculadas; una sola vez | 11; 2; 1 |
| Ver comillas invertidas; rutas armadas; rutas relativas | 3; 2; 7 |
| El import exacto en un contrato; en `publicar.ts` | 6; 1 |
| Rechazar la entrada fuera de un contrato | 20 |
| Leer `plataforma/eventos/src` | 1 |
| En el código real: `ambiente` declara `sucesos.suceso-actualizado`; `export *` en el índice; otra entrada en `package.json` | 1; 1; 1 |
| La versión entera (`Number.isInteger`); cambiarla por una cuenta que deja pasar `NaN` | 2; 1 |
| El filtro `o.externo = true` de `devolverALaCola` | 1 |
| No avisar en un despacho vacío (`if (cantidad)`) | 1 |
| Olvidar la suscripción que ya no está activa | 1 |

- El filtro de `devolverALaCola` solo importa si la entrega empieza a esperar después de `cerrarNoExternas`: el test la deja en pausa justo ahí.
- **Asserts existentes que cambian, todos en `definicion.test.ts`; los dos exigen lo mismo o más.** «Solo la definición…» exigía que ningún archivo fuera de un contrato importara la entrada con comillas simples o dobles; ahora exige que no haya ningún problema, tampoco de prefijo ni de forma, y suma al título «y solo los suyos». «El control anterior reconoce el import…» exigía que una expresión regular encontrara el import; ahora, que el control lo rechace en `apps/worker/src/worker.ts`. Los demás quedan iguales.
- El título de `permisosDelWorker.test.ts` dice «siete columnas», sin tocar sus asserts.
- En verde con Node 24: lint, límites, trazabilidad, los tipos de `@crm/eventos`, `@crm/api` y `@crm/worker`, y Vitest sobre `plataforma/eventos` (17 archivos, 364 tests), `apps/api` y `apps/worker` (57 archivos, 757 tests). `pnpm verificar` entero queda para el CI.
- **Corregido en la revisión independiente:** un import relativo que pasa por `node_modules/@crm/eventos` lleva al mismo archivo y el control no lo veía. Ahora lo rechaza, con dos tests vistos en rojo antes del arreglo. `apps/api` y `apps/worker` se corrieron antes de este cambio, que solo toca el control y su test.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** un módulo puede declarar que salen a un sistema externo solo sus propios eventos. Lo comprueba un test que compara el tipo del evento con la carpeta del módulo. Hoy ninguno declara eventos externos, así que no sale nada, y el funcionamiento del sistema no cambia.
- **Por qué es sensible:** un módulo podía abrir hacia afuera los eventos de otro sin que lo decidiera quien conoce sus datos; por ejemplo, los de un accidente (contrato 7.6.5.1; Ley 25.326).
- **Qué mirar:** es un control de los tests, no del sistema andando: frena la integración, no un envío. Los nueve módulos publican con el nombre de su carpeta y no hay excepciones.
- **Si está mal:** un evento de otro módulo podría salir a un sistema externo suscripto. Se corrige quitando la declaración, pero lo ya enviado no vuelve.
