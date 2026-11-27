# Módulo de peaje y servicios

Paquete `@crm/peaje`, esquema `peaje`. Lleva la remuneración del concesionario: el peaje máximo de cada línea con su historial y su causa, y el valor de la UP a una fecha (esta etapa); después, el precio del peaje de cada convenio, la base declarada, la liquidación mensual, el informe mensual y el peaje del ramal C-14. Requisitos: [plan/requisitos/PEA.md](../../plan/requisitos/PEA.md). Fuentes: PBCG 2.1.1.108 a 2.1.1.110, 3.2.6 y 10.4; circular 3, consulta 51; PBCP de cada línea, art. 7; contrato 13; anexo IV 3.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: el peaje máximo, su piso y tope, sus causas, la secuencia del historial, el valor vigente y la UP (`peajeMaximo.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento (`peajeMaximo.ts`) |
| `src/http/` | `crearPluginDePeaje(dependencias)`: el plugin de Fastify que monta `apps/api`, con sus esquemas (`esquemas.ts`) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` (vacías por ahora) |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos, tipos públicos y `upDe` |

## Montaje

`crearPluginDePeaje({ db })` recibe de la app el Kysely de la base única. Las migraciones se descubren solas (`./migraciones`), después de las de `@crm/red`.

## Peaje máximo (REQ-PEA-001)

- **Inicial**: causa `adjudicacion`, una sola por línea y la primera de su historial, con el acto de adjudicación. El valor va en US$ por TKM con hasta 5 decimales (circular 3, consulta 51) y tiene que quedar entre el piso y el tope del art. 7.1 y 7.2 del PBCP de su línea: Belgrano 0,00755 a 0,02163; San Martín 0,00708 a 0,02034; Urquiza 0,00821 a 0,02477 (inclusive). Las líneas son `belgrano`, `san-martin` y `urquiza`.
- **Valores posteriores**: cada uno es un registro nuevo con `vigenteDesde`, causa, acto (descripción y fecha) y valor. Causas de toda la línea: `actualizacion_anual`, `suba_oo`, `recomposicion` (con `componenteRecomposicion` obligatorio, distinto de 0; ninguna otra causa lo lleva). Un valor de la línea rige desde su fecha hasta que empieza el siguiente y tiene que empezar después del último: el historial no se reescribe hacia atrás. El piso y el tope del PBCP son de la oferta: no limitan las actualizaciones.
- **Tramos**: `incremento_temporal_tramo` y `ramal_c14` (solo Belgrano, contrato 13.3.1) llevan `tramo` (`ramal`, `kmDesde` inclusive, `kmHasta` exclusive; el ramal tiene que ser de la línea en `plataforma/red`) y `vigenteHasta` (exclusive), y empiezan después de la adjudicación. Dos incrementos del mismo tramo no se superponen en km y fechas (la base lo rechaza: 409).
- **Vigente**: para una línea, una fecha y, opcionalmente, un punto (`ramal` y `km`), el del incremento de tramo que cubre ese punto y esa fecha; si no hay, el último valor de la línea que empezó a regir hasta esa fecha. Antes de la adjudicación no hay (404).
- **UP**: 100 × el peaje máximo de la línea vigente a la fecha (anexo IV 3), en US$ con 3 decimales exactos. Los incrementos de tramo no la mueven.
- Los montos se reciben, se guardan (`numeric(12, 5)`) y se devuelven como texto decimal con 5 decimales; el cálculo se hace en enteros de cienmilésimos, nunca en coma flotante.
- Las faltas salen todas juntas en un 422 `peaje-maximo-invalido` con `errores[]` por campo.

## Autorización

- Registrar exige el rol `concesionario` (separación de funciones: un operador o un subcontratista no fija el tope de su propio peaje; 403 aunque tenga la línea en su alcance) y `exigir(usuario, "escribir", { tipo, empresa, linea, ramal? })`, donde la empresa es la de la adjudicación de la línea (la concesionaria) o, para la adjudicación, la del usuario. Un usuario de otra empresa recibe 404.
- Leer filtra en SQL con `filtroDeAlcance` (`condicionDeAlcance` de `@crm/db`). Un valor de toda la línea no tiene ramal: un usuario con los ramales restringidos no lo ve (misma semántica que `exigir`).

## Rutas

| Ruta | Permiso | Qué hace |
| --- | --- | --- |
| `GET /peaje/peaje-maximo` | leer `peaje.peaje-maximo` | Historial filtrado por el alcance en SQL, por `linea`, en orden de línea y vigencia, paginado con cursor (`despuesDe`, `limite` hasta 200) |
| `POST /peaje/peaje-maximo` | escribir `peaje.peaje-maximo` | Registra un valor (201 con `location`); 403 sin el rol `concesionario`, 404 fuera del alcance, 409 si choca con otro, 422 si no cumple |
| `GET /peaje/peaje-maximo/vigente` | leer `peaje.peaje-maximo` | El único valor vigente para `linea`, `fecha` y, opcionalmente, `ramal` y `km` (los dos juntos) |
| `GET /peaje/peaje-maximo/:id` | leer `peaje.peaje-maximo` | Un valor; 404 si no existe o es de otro alcance |
| `GET /peaje/unidad-de-penalizacion` | leer `peaje.peaje-maximo` | La UP a una `fecha` en una `linea`, con el peaje máximo del que sale |

No hay rutas para editar ni borrar: un valor registrado no cambia.

## Datos

- `peaje.valores_peaje_maximo`: un registro por valor, con `empresa_id`, `linea` y, en un tramo, `ramal`, con índice por los tres (contrato 7.2.10.2) y por línea y vigencia.
- La base rechaza `UPDATE`, `DELETE` y `TRUNCATE` (`peaje.rechazar_cambio()`, migración `0001-inalterabilidad.sql`), exige la forma de cada causa (componente, tramo y fin de vigencia), una adjudicación por línea, un valor de la línea por día y ningún incremento superpuesto en el mismo tramo (exclusión con `btree_gist`).
- `crm_app` solo tiene `select` e `insert`.
- REQ-PEA-001 no pide fecha de conservación propia: los valores no se borran nunca. Si un requisito de peaje la pide, su tabla lleva `conservar_hasta` como en `ambiente`.

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_PEAJE`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Las fechas van como `AAAA-MM-DD`; los montos, como texto decimal (nunca número de coma flotante).

### `peaje.peaje-maximo-registrado` · versión 1

Lo publica cada valor nuevo del peaje máximo, sea la adjudicación o un cambio posterior (REQ-PEA-001). Lo leen ACC (tope del precio de cada convenio, REQ-PEA-002 y REQ-ACC-005), WEB (publicación), REG (informes) y SUC (valor de la UP para la exposición a multas). Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `valorId` | string | Id del valor (`pmx_…`) |
| `empresaId` | string | La concesionaria de la línea (autorización por recurso, contrato 7.2.10.2) |
| `linea` | string | `belgrano`, `san-martin` o `urquiza` |
| `causa` | `adjudicacion` \| `actualizacion_anual` \| `suba_oo` \| `recomposicion` \| `incremento_temporal_tramo` \| `ramal_c14` | Por qué se fija o cambia |
| `valor` | string | US$ por TKM con 5 decimales (`"0.01500"`) |
| `componenteRecomposicion` | string \| null | En la recomposición, su componente con 5 decimales; `null` en las demás |
| `acto` | `{ descripcion: string, fecha: string }` | El acto que lo aprueba |
| `vigenteDesde` | string | Desde cuándo rige, inclusive |
| `vigenteHasta` | string \| null | En un incremento de tramo, hasta cuándo (exclusive); `null` en un valor de la línea, que rige hasta el siguiente |
| `tramo` | `{ ramal: string, kmDesde: number, kmHasta: number }` \| null | El tramo de un incremento; `null` en un valor de la línea |
| `up` | string \| null | UP en US$ desde `vigenteDesde` (100 × `valor`, 3 decimales) si es un valor de la línea; `null` en un tramo |

Reservados: ninguno.
