# Módulo de red ferroviaria

Paquete `@crm/red-ferroviaria`, esquema `red_ferroviaria` ([ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md)). Es el dueño del catálogo de la red concesionada: tramos con su origen en el anexo I y alcance de la concesión, situación, responsables, capas de atributos (clase, velocidad, carga, superestructura, régimen), atributos de las estaciones, pasos a nivel, obras de arte, otros activos, jurisdicción, zonas, límites, importación de los listados del pliego, discrepancias e inventario de inicio. Requisitos: [plan/requisitos/RED.md](../../plan/requisitos/RED.md). Fuentes: PBCG 3.2.2.1; PBCP de cada línea, art. 3.1 y anexo 1 («Ramales objeto de la Concesión»); contrato 6.2.1; técnico 24.1.3 y 25.3.7.10.

Las líneas, los ramales, el eje calibrado, los puntos fijos y las estaciones como punto de la red siguen en `plataforma/red` (`@crm/red`, esquema `red`): el módulo los escribe y los lee con sus funciones, dentro de la transacción de su caso de uso, que audita y publica.

## Estructura

| Carpeta | Qué tiene |
| --- | --- |
| `src/dominio/` | Reglas puras con tests, cada una con su artículo: tramos y alcance de la concesión (`tramos.ts`) |
| `src/aplicacion/` | Casos de uso: toda escritura, en una transacción que audita y publica el evento. Hoy: `registrarTramo` |
| `src/http/` | `crearPluginDeRedFerroviaria(dependencias)`: el plugin de Fastify que monta `apps/api` (sin rutas hasta T1-15) |
| `src/db/` | Tipos de Kysely del esquema y la fuente de migraciones (`db/migraciones/`) |
| `src/web/` | Pantallas: `paginas` (descriptores de `@crm/ui`) que monta `apps/web` (sin páginas hasta T1-16) |
| `src/worker.ts` | `suscriptores` y `tareas` que registra `apps/worker` |
| `src/contratos.ts` | Lo único que puede importar otro módulo: eventos, tipos públicos y, desde T1-04, el puerto `ConsultasDeRed` |

## Datos

- Todo registro del esquema rechaza `DELETE` y `TRUNCATE` en la base (`red_ferroviaria.rechazar_borrado()`, migración `0001-inalterabilidad.sql`): se conserva durante la concesión y 10 años más (contrato 24.3.3). Una versión no se pisa: solo se le pone la baja, una vez (`red_ferroviaria.proteger_historia()`).
- `tramos` (`0002-tramos.sql`, REQ-RED-001): línea y ramal (de `plataforma/red`), km desde y km hasta (progresivas globales del ramal en milésimas de km, que pueden ser descendentes), origen y vigencia (`vigente_desde` inclusive, `vigente_hasta` exclusive). El origen es la línea, página y fila del listado del anexo I del PBCP de la línea del ramal, o el acto de afectación posterior del Concedente con su fecha (el tramo no rige antes del acto). La base rechaza un tramo sin origen y dos tramos del mismo ramal que comparten km mientras rigen a la vez; los contiguos (que comparten solo un extremo) valen.
- REQ-RED-001 no pide una fecha de conservación propia: un tramo se conserva como todo registro y nunca se borra.
- La ubicación es siempre ramal y km; las coordenadas se derivan (`plataforma/red`).
- La red no guarda datos personales reservados; ningún evento ni puerto los expone.

## Alcance de la concesión

Dados un ramal, un km y una fecha, `situacionEnLaConcesion` (`src/dominio/tramos.ts`) devuelve el tramo concesionado vigente ese día que contiene el km (con sus extremos, comparando a la milésima) o la marca «fuera de la concesión» (`FUERA_DE_LA_CONCESION` de `src/contratos.ts`). Los demás módulos la van a recibir por el puerto `ConsultasDeRed` (T1-04).

## Eventos que publica

Cada evento se publica con `publicar(trx, { tipo, version, datos })` de `@crm/eventos`, dentro de la transacción del caso de uso. El nombre sigue la regla de la plataforma (`<modulo>.<hecho>`, minúsculas y guiones). Los tipos de TypeScript están en `src/contratos.ts` (`EVENTOS_DE_RED_FERROVIARIA`). Un suscriptor de otro módulo valida los datos con su propio esquema y tolera campos de más (ADR 0009 §3); un cambio incompatible sube la versión y convive con la anterior hasta que todos los suscriptores migran.

Las fechas de vigencia van como `AAAA-MM-DD`. Los km son números con tres decimales.

### `red-ferroviaria.tramo-registrado` · versión 1

Lo publica el alta de un tramo concesionado (`registrarTramo`, T1-02). Lo usan la capa de la concesión, los totales por línea y los módulos que cachean el alcance. Datos:

| Campo | Tipo | Qué es |
| --- | --- | --- |
| `tramoId` | string | Id del tramo |
| `linea` | string | Línea del ramal |
| `ramal` | string | Ramal |
| `kmDesde` | number | Progresiva de inicio del tramo |
| `kmHasta` | number | Progresiva de fin del tramo (puede ser menor que `kmDesde`) |
| `origen` | `{ tipo: "anexo-i", linea, pagina, fila }` \| `{ tipo: "acto-de-afectacion", acto, fecha }` | De dónde sale el tramo: la fila del listado del anexo I o el acto de afectación con su fecha |
| `vigenteDesde` | string | Desde cuándo rige (inclusive) |
| `vigenteHasta` | string \| null | Su baja (exclusive); `null` mientras rige |

Reservados: ninguno.
