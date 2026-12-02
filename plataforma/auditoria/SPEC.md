# @crm/auditoria

Registro de auditoría encadenado e inalterable de la plataforma (REQ-PLA-003; técnico 9.1.4 y 9.2.5; contrato 7.2.9.1). Esquema `auditoria`, de `crm_auditoria` (ADR 0011); la aplicación (`crm_app`) solo inserta y lee el registro y ejecuta `tomar_cabeza()` y `asegurar_particiones_siguientes()`. `crear_particiones(desde, meses)` es solo del dueño (migraciones y tests, T1-94).

## Entradas

- `auditar(db, entrada)` y `auditarConsulta(db, consulta)`: agregan un registro al final de la cadena, en la transacción del llamador.
- `verificarCadena(db)` y `anclarCabeza(db)`: recorren la cadena y publican la cabeza fuera de la base.
- `comprobarRegistro(db, { secuencia, huella }, { anclajes? })`: comprueba un registro de la cadena y devuelve su contenido (ver abajo).
- `historialDelModulo(modulo)`: la lectura del historial de un conjunto de recursos del módulo, atada a él (ver abajo).
- `asegurarParticiones(db)`: particiones mensuales por adelantado, las del mes actual de la base (UTC) y los 12 siguientes; la aplicación no elige desde cuándo ni cuántas.

## Comprobar un registro desde un módulo

Un módulo no lee `auditoria.registro` (nunca tablas de otro esquema; lo verifica `pnpm limites`). Para dejar algo encadenado y comprobarlo después (por ejemplo la huella de un acta y la de su comunicación fehaciente, ADR 0017 opción D):

1. En la transacción del caso de uso, `const { secuencia, huella } = await auditar(trx, { actor, accion, recurso, despues })`, y se guardan `secuencia` y `huella` en la tabla propia del módulo.
2. Más tarde, `await comprobarRegistro(db, { secuencia, huella }, { anclajes })`, con los anclajes publicados por `anclarCabeza()` si los hay.

Lee en una foto consistente (REPEATABLE READ, o la transacción del llamador si `db` ya lo es) con el SELECT que `crm_app` ya tiene; no escribe nada. Recorre la cadena desde el génesis, o desde el último anclaje que no sea posterior al registro (que tiene que seguir con la huella publicada), hasta el registro y, si hay un anclaje posterior, hasta el primero de ellos. Devuelve, sin lanzar por un registro alterado:

| `estado` | Cuándo | Trae |
| --- | --- | --- |
| `coincide` | El contenido da la huella, que es la guardada; los enlaces y los anclajes del tramo coinciden | `registro` (actor, acción, recurso, `antes`, `despues`, `registradoEn`, huellas) |
| `huella-distinta` | El contenido ya no da su huella, o su huella no es la que guardó el módulo | `registro` como está ahora y `motivo` |
| `no-existe` | No hay registro con esa secuencia | `secuencia` |
| `cadena-rota` | Un registro anterior alterado, borrado o repetido, el enlace del registro roto, un anclaje que no coincide o un anclaje posterior al final de la cadena | `registro` y `primerError` (`secuencia`, `motivo`) |

Una secuencia, huella o anclaje mal formado es un error de uso y lanza. Mismo límite que `verificarCadena()`: si el dueño de las tablas reescribe la cadena desde el registro y también lo que guardó el módulo, contra la base sola coincide; lo delata un anclaje publicado posterior al registro.

## Historial de recursos desde un módulo

Para incluir el historial de auditoría de sus recursos en algo que entrega (por ejemplo, el expediente de un suceso para la JST: REQ-SUC-017, técnico 8.4.2, contrato 7.6.4.2), un módulo no lee `auditoria.registro`: usa la lectura atada a él.

1. En la composición del módulo, una sola vez: `const historialDeRecursos = historialDelModulo("sucesos")`, con el nombre con el que audita (el de su esquema). El módulo nunca arma una lectura con el nombre de otro; un nombre mal formado lanza. Lo controla `src/historial-usos.test.ts` (corre en `pnpm verificar`): en `modulos/<m>/src`, todo uso de `historialDelModulo` es una llamada con el literal `"<m>"`; otro nombre, una variable, un alias, pasarlo como valor, desestructurarlo (`{ historialDelModulo }`) o leerlo por acceso computado (`auditoria["historialDelModulo"]`) hace fallar el test. Analiza el AST de TypeScript (la API de `typescript` 7 sobre un sistema de archivos virtual), no el texto: un `//` o un `/*` dentro de un string no lo saltean. Revisa `.ts`, `.tsx`, `.mts` y `.cts`.
2. En el caso de uso, después de cargar sus recursos y pasar su `exigir`:

```ts
const { registros, siguiente } = await historialDeRecursos(trx, {
  modulo: "sucesos",
  tipo: "suceso", // sin prefijo de módulo: el recurso es `sucesos.suceso/<id>`
  recursos: [{ id: suceso.id, empresa: suceso.empresa, ramal: suceso.ramal }],
  empresa: usuario.empresa,
  ramales: ["C3"], // opcional: sin ramales, todos los de la empresa
  autoridad: "JST", // opcional: sus propios pedidos salen completos
  limite: 500, // opcional: de 1 a LIMITES_DEL_HISTORIAL.registros (1000, el valor por defecto)
  despuesDe: 0, // opcional: el `siguiente` de la página anterior
});
```

- **Recibe la conexión o la transacción del que llama** y lee con ella (una sola consulta), así queda en la misma foto que el resto de la exportación. Solo lee, con el SELECT que `crm_app` ya tiene; no se audita: lo audita la exportación que lo usa.
- **Módulo y tipo** (CLAUDE.md: un módulo no lee datos de otro): un `modulo` distinto del atado o un `tipo` con prefijo de módulo (`bienes.bien`, `bienes/bien`, cualquier cosa fuera de `[a-z][a-z0-9-]*`) se rechazan con `prohibido` (403) sin tocar la base.
- **Empresa y ramal** (contrato 7.2.10.2): el registro no guarda empresa ni ramal, así que cada recurso viaja con la empresa y el ramal que el módulo leyó de su propia tabla. Se descartan, antes de leer, los de otra `empresa` y los de un ramal fuera de `ramales` (`ramales: []` no ve nada). El contrato del que llama es pasar los datos reales de cada recurso, nunca los del usuario.
- **Pedidos de otra autoridad** (Ley 25.326, art. 4 y 5): un `antes` o `despues` con un `autoridad` de texto es el de un pedido de una autoridad. Si no es la `autoridad` pedida (comparada sin espacios a los lados), o si no se pasa `autoridad`, sale sin `motivo` ni `solicitante` (`CAMPOS_DEL_PEDIDO_DE_AUTORIDAD`) y el registro va marcado `depurado: true`, sin `huella`; el registro que lo sigue en la cadena (`secuencia + 1`, sea del recurso que sea y venga en la página que venga) sale sin `huellaAnterior`. Es SHA-256 sin sal sobre un contenido que sale casi entero: con la huella, un motivo previsible se confirmaría probando valores (revisión de la PR #214, decidido por delegación de Lorenzo el 2026-12-02). **Límite abierto, pendiente de decisión humana:** no alcanza, porque el registro siguiente sale con su `huella`, que es SHA-256 de la huella del depurado más su propio contenido; con un motivo previsible se calcula huella(N), luego huella(N+1), y se compara con la publicada. Cerrarlo exige no devolver huellas posteriores a un depurado (y verificar la cadena por un servicio aparte) o un compromiso con clave (HMAC o sal guardada aparte, con ADR). `comprobarRegistro` no reemplaza esto para una autoridad: devuelve el registro completo (con `motivo`, `solicitante` y `huella`), no audita y dice si una huella candidata coincide. Es de uso interno y no se expone a una autoridad; una verificación de la cadena para terceros (que devuelva solo el estado, se audite y tenga tope de llamadas) es otra tarea. Un módulo que registra un pedido de una autoridad guarda los datos de quien lo pidió en `solicitante`.
- **Tope y paginación**: hasta `LIMITES_DEL_HISTORIAL.registros` (1000) por página, en orden de `secuencia`; `siguiente` es el `despuesDe` de la página que sigue, o `null`. Hasta `LIMITES_DEL_HISTORIAL.recursos` (1000) recursos por pedido. Un pedido mal formado (empresa vacía, límite fuera de rango, recurso sin id, empresa o ramal, autoridad vacía) es un `ErrorDeDominio` `historial-invalido` (422).
- Cada registro trae `secuencia`, `registradoEn`, `actor`, `accion`, `recurso`, `antes`, `despues`, `huellaAnterior` y `huella` (estas dos, salvo lo dicho para los depurados). El recorte de lo reservado de cada módulo (personas, pedidos de informe, descargos) sigue en el módulo: esta lectura no conoce su dominio.

## Límites de un registro

La cabeza de la cadena (`auditoria.cabeza`) es un lock global: mientras una transacción la tiene, ninguna otra escritura auditada avanza. Por eso `antes` y `despues` se acotan **antes** de tomarla (T0-44):

| Límite | Valor | Dónde se controla | Error |
| --- | --- | --- | --- |
| Niveles de anidamiento por campo (`[]` y `{}` cuentan 1; un escalar, 0) | 32 | `auditar()` (`LIMITES_DE_AUDITORIA.profundidad`) y `auditoria.encadenar()` | `ErrorDeDominio` `auditoria-fuera-de-limite` (422, RFC 9457) con el campo; en la base, `check_violation` |
| Bytes por campo, del JSON que se guarda (`JSON.stringify`, UTF-8) | 131072 (128 KiB) | `auditar()` (`LIMITES_DE_AUDITORIA.bytes`) | ídem |
| Bytes por campo, del texto de `jsonb` | 262144 (el doble) | `auditar()` lo estima (`bytesDeJsonb()`, `BYTES_DE_JSONB_EN_LA_BASE`) y `auditoria.encadenar()` lo mide; la base es la red para el INSERT directo | en `auditar()`, el mismo `ErrorDeDominio`; en la base, `check_violation` |

Son holgados: los registros reales de los módulos son objetos planos de pocos niveles y pocos KB. Con 128 KiB, la huella en la base (`auditoria.json_canonico()`) tarda menos de medio segundo aun si el campo es solo números; sin límite, un millón de números la retenía unos 40 s y unos 600 niveles desbordaban la pila. La base mide el texto de `jsonb`, que suma espacios y escribe los números sin exponente, por eso su tope es el doble.

Como el texto de `jsonb` puede pasar el doble aun con un JSON de JS chico (mil `1e300` ocupan 6 KB en JS y unos 300 KB en `jsonb`, porque `numeric` escribe `1` y 300 ceros), `auditar()` también estima ese texto antes de tomar la cabeza: separadores `", "` y `": "`, textos escapados como `JSON.stringify` en UTF-8 y cada número sin exponente, con los decimales de la entrada (`1e-7` → `0.0000001`). La estimación nunca es menor que `octet_length(valor::text)` de la base, así que lo que pasa `auditar()` no lo rechaza `encadenar()`. Además, `auditar()` rechaza con el mismo `ErrorDeDominio` un texto o una clave con U+0000 o con un surrogate sin pareja, que PostgreSQL no admite en `jsonb` (22P05 y 22P02): sin ese control llegarían al INSERT con la cabeza ya tomada y saldrían como un 500.

## Hora del registro

`registrado_en` la pone la base, en milisegundos: es la precisión de la huella (`toISOString()`) y de `verificarCadena()`. `encadenar()` rechaza con `check_violation` un `registrado_en` con resto menor al milisegundo, uno que retrocede respecto del anterior y uno posterior a la hora de la base.
