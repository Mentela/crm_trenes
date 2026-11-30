# @crm/auditoria

Registro de auditoría encadenado e inalterable de la plataforma (REQ-PLA-003; técnico 9.1.4 y 9.2.5; contrato 7.2.9.1). Esquema `auditoria`, de `crm_auditoria` (ADR 0011); la aplicación (`crm_app`) solo inserta y lee el registro y ejecuta `tomar_cabeza()` y `asegurar_particiones_siguientes()`. `crear_particiones(desde, meses)` es solo del dueño (migraciones y tests, T1-94).

## Entradas

- `auditar(db, entrada)` y `auditarConsulta(db, consulta)`: agregan un registro al final de la cadena, en la transacción del llamador.
- `verificarCadena(db)` y `anclarCabeza(db)`: recorren la cadena y publican la cabeza fuera de la base.
- `asegurarParticiones(db)`: particiones mensuales por adelantado, las del mes actual de la base (UTC) y los 12 siguientes; la aplicación no elige desde cuándo ni cuántas.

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
