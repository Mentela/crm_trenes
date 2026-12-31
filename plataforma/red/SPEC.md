# @crm/red

Ubicación por ramal y km como fuente de verdad (REQ-PLA-007; técnico 25.2.14.2; [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §1). Esquema `red`: líneas, ramales, versiones del eje, puntos fijos y estaciones como punto de la red. Los atributos, las rutas y las pantallas son de `modulos/red-ferroviaria`.

## Escritura

Las funciones de [src/escritura.ts](src/escritura.ts) reciben la `Transaction` del caso de uso y no abren otra. Quién puede llamarlas (rol, alcance, acto del Concedente, confirmación) lo controla la ruta: la base no distingue al usuario. Las altas, los cambios por versión y las bajas no auditan: lo hace el caso de uso, que también publica el evento.

### Corregir un nombre

`corregirNombre(trx, { de, id, nombre, motivo, actor }, auditar)` corrige el nombre mal escrito de una línea, un ramal o una estación (T1-401) y devuelve `{ anterior, nombre }`.

- `de` es `linea`, `ramal` o `estacion`; `id` es el código de la línea o el id del ramal o de la estación. El código o el id no cambia nunca: es la identidad con la que la nombran los demás módulos.
- `auditar` es la función de `@crm/auditoria`. La pasa el caso de uso porque este paquete no depende de la auditoría. `corregirNombre` la llama en la misma transacción con la acción `corregir-nombre`, el recurso `red.linea/<código>`, `red.ramal/<id>` o `red.estacion/<id>`, el nombre anterior en `antes`, y el nuevo y el motivo en `despues`. Si falla y el caso de uso deja pasar el error, no queda ni la corrección ni el registro.
- El nombre no guarda versiones: una consulta a una fecha anterior a la corrección ya devuelve el nombre corregido. El anterior se lee en la auditoría.
- No publica ningún evento: si hace falta, lo publica el caso de uso en la misma transacción con lo que devuelve.
- No es para un cambio de nombre real con acto y fecha: eso pide guardar la historia del nombre, que hoy no existe.

| Rechazo | Código | Estado |
| --- | --- | --- |
| Sin motivo, o en blanco | `motivo-obligatorio` | 422 |
| Nombre vacío, o `de` desconocido | `ubicacion-invalida` | 400 |
| No está en la red | `no-encontrado` | 404 |
| Ya se llama así, o el nombre lo usa otra línea, otro ramal de la línea u otra estación del ramal | `conflicto` | 409 |

```ts
await enTransaccion(db, (trx) =>
  corregirNombre(trx, { de: "ramal", id, nombre, motivo, actor: contexto.actor }, auditar<Tablas>),
);
```

### Liberar el nombre de una estación mal cargada

`liberarNombreDeEstacion(trx, { estacion, motivo, actor }, auditar)` deja que otra estación del ramal use el nombre de una que se cargó mal (T1-528, REQ-RED-012) y devuelve `{ ramal, nombre }`.

- Es un acto explícito de quien llama: ni la baja ni el alta liberan nada. `registrarEstacion` con el nombre de una estación que no se liberó sigue dando 409.
- La estación queda guardada con su nombre y su km, marcada con `nombre_liberado`. Desde ahí ya no cuenta para este paquete: no sale en `tramoEntre`, y corregirle el nombre, cambiarle el km o darla de baja responde 404. No tiene vuelta atrás.
- **Quien llama comprueba antes, en la misma transacción, que la estación está dada de baja por mal cargada.** Este paquete no puede: esa baja la guarda `modulos/red-ferroviaria`.
- Audita como `corregirNombre`: acción `liberar-nombre`, recurso `red.estacion/<id>`, el motivo en `despues`. No publica ningún evento.
- La base impide que dos que valen se llamen igual en un ramal (índice único parcial `estaciones_nombre_que_vale`, `0006`), que un nombre liberado se vuelva a ocupar o se cambie, y que una estación nazca liberada.

| Rechazo | Código | Estado |
| --- | --- | --- |
| Sin motivo, o en blanco | `motivo-obligatorio` | 422 |
| No está en la red | `no-encontrado` | 404 |
| Ya se liberó, o la estación existió y se cerró con fecha (sigue contando para los días de antes) | `conflicto` | 409 |

Quien lea `red.estaciones` por nombre puede encontrar, además de la que vale, las liberadas: si espera una sola, agrega `and not nombre_liberado`.

### Corregir un km mal cargado

`corregirKmMalCargado(trx, { estacion, km, dia, motivo, actor }, { exigirSinActa, auditar })` corrige un km que estaba mal desde que rige, también desde el primer día de la estación (T1-613, REQ-RED-012). Devuelve `{ linea, ramal, kmAnterior, km, vigenteDesde, vigenteHasta }`. Si la estación cambió de km un día, va `cambiarKmDeEstacion`.

- `dia` es cualquier día en que regía la versión equivocada. La nueva rige sus mismos días, que copia la base, y las demás versiones no cambian. Si hay varias mal cargadas, se corrige cada una.
- La versión equivocada no se borra ni se le cambia nada: queda marcada con el motivo, quién la corrigió y cuándo (`mal_cargado_motivo`, `mal_cargado_por`, `mal_cargado_en`). La marca no se saca. `reemplaza_a`, en la nueva, dice cuál reemplaza.
- **Solo hasta el Acta de Toma de Posesión de la línea, y nunca con una pendiente** (contrato 5.4.2 y 9.6.7). Este paquete no conoce las actas: la función exige `exigirSinActa(trx, { linea, ramal, estacion })`, que toma el candado del acta de la línea, después la busca y falla si hay una confirmada o pendiente. Corre antes de leer lo que se corrige. Hoy el inventario que congela el acta no guarda las estaciones (`TIPOS_DE_ELEMENTO` de `modulos/red-ferroviaria`; las suma T1-611): su km solo entra en la huella que se compara al confirmar un acta pendiente, así que un cambio posterior no saltaría al comparar con el inventario. Por eso el control es este.
- Quien llama controla además lo que este paquete no sabe: que la estación no esté dada de baja por mal cargada, el límite de la concesión y los límites de un patio.
- Audita con la acción `corregir-km-mal-cargado` y el recurso `red.estacion/<id>`. No publica ningún evento.
- La base impide marcar una versión sin otra que la reemplace, reemplazar dos veces la misma, que una versión nazca marcada y cambiar una marcada (`0007`).

| Rechazo | Código | Estado |
| --- | --- | --- |
| Sin motivo, o en blanco | `motivo-obligatorio` | 422 |
| Km o día inválidos | `ubicacion-invalida` | 400 |
| No está en la red, se liberó su nombre o no regía ese día | `no-encontrado` | 404 |
| Ya está en ese km | `conflicto` | 409 |

**Dar de baja mientras otro cambia el km** (T1-652): si `darDeBajaEstacion` espera a una corrección o a un cambio de km sin confirmar, después busca de nuevo la versión que vale y responde como si hubiera llegado después. Da 404 solo si no queda ninguna abierta (por ejemplo, porque esperaba a otra baja) o si se liberó el nombre. Si se la cambian cinco veces seguidas mientras espera, da 409 y no cambia nada: alcanza con repetir la baja.

**Dónde se leen los km:** en `red.km_de_estaciones`, una vista con las versiones que valen y las columnas de siempre. La tabla `red.versiones_de_km_de_estaciones` tiene además las mal cargadas: sirve para ver qué se corrigió, no para saber dónde está una estación. Se agrega y se pone la baja por la vista, como antes. Una vista no admite `truncate` ni guarda estadísticas: eso va sobre la tabla. Tampoco respeta `on conflict do nothing`: el alta la hace un trigger, la cláusula se ignora y una versión que se superpone falla con `23P01`.

## Permisos de `crm_app`

Los fijan las migraciones `0003` a `0007` y los comprueba [src/permisos.test.ts](src/permisos.test.ts) ([ADR 0011](../../docs/adr/0011-roles-de-base-separados.md)). `crm_worker` los hereda (ADR 0018).

| Tablas | Leer | Agregar | Cambiar |
| --- | --- | --- | --- |
| `lineas`, `ramales` | Sí | Sí | Solo `nombre` |
| `estaciones` | Sí | Sí, sin el nombre liberado | Solo `nombre` y `nombre_liberado` |
| `ejes`, `puntos_fijos`, `km_de_estaciones` | Sí | Sí, sin `vigente_hasta` | Solo `vigente_hasta` |
| `versiones_de_km_de_estaciones` | Sí | Sí, sin `vigente_hasta` ni la marca | Solo `vigente_hasta`, `mal_cargado_motivo` y `mal_cargado_por` |
| `calibracion` | Sí | No: la escriben los triggers | No |

Nunca borra ni vacía.
