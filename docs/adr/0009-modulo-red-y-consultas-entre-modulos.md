# 0009. Dónde vive la red ferroviaria y cómo la consultan los demás módulos

Estado: Aceptada · Fecha: 2026-11-26 · Decide: Lorenzo (por delegación, la sesión principal; revisable con un ADR nuevo)

## Contexto

Al planificar la etapa 1 (T0-30) aparecen dos decisiones que el plan raíz no resuelve y sin las que no se pueden escribir las tareas de RED, SUC, BIE y AMB con «un solo módulo por tarea»:

1. **Carpeta, paquete y esquema del módulo de red.** [PLAN.md](../../plan/PLAN.md) ubica RED en `plataforma/red` + `modulos/red`. `plataforma/red` ya existe (T0-07) como paquete `@crm/red` con el esquema `red` (líneas, ramales, eje calibrado, puntos fijos, estaciones). Un `modulos/red` chocaría en las dos cosas: el nombre de paquete `@crm/red` ya está tomado, y el migrador deriva el esquema del nombre de la carpeta, así que los dos migrarían `red` y `descubrirFuentes` lo rechaza. T0-07 lo dejó anotado: «hay que decidir el nombre del esquema del módulo antes de crearlo».
2. **Lecturas sincrónicas de datos de otro módulo.** ADR 0001 dice que un módulo solo importa `@crm/<otro>/contratos` y nunca consulta tablas de otro esquema; ADR 0003 cubre reaccionar a eventos. Ninguno dice cómo un módulo **lee en el momento** un dato maestro de otro. La etapa 1 lo necesita en varios lugares:
   - SUC, al dar de alta y derivar un suceso: si el km está dentro de la concesión (REQ-RED-001), la provincia de la jurisdicción (REQ-RED-020, para REQ-SUC-003 y REQ-SUC-023), los pasos a nivel cercanos (REQ-RED-013, para REQ-SUC-032 y REQ-SUC-035) y quién mantiene y opera el tramo (REQ-RED-006).
   - BIE, al dar de alta un bien: rechazarlo si cae fuera del anexo I (REQ-BIE-008, «según RED»).
   - Cualquier módulo: la ficha de una ubicación (REQ-RED-035, «que cualquier módulo pueda saber qué hay y qué rige en un punto de la red»), a una fecha (REQ-RED-033).

   Lo mismo va a pasar en la etapa 2 (BOL y TRA leen la red; ACC lee la clase de vía para REQ-RED-028).

## Opciones consideradas

| Opción | A favor | En contra | Costo de operar |
| --- | --- | --- | --- |
| A. Toda la red en `plataforma/red` (esquema `red`): catálogo de tramos, capas de atributos, PaN, OdA, importación, discrepancias, inventario de inicio, rutas HTTP y pantallas | Cualquier módulo importa `@crm/red` y consulta directo, sin patrón nuevo; coincide con «la ubicación es de la plataforma» (REQ-PLA-007) | La plataforma pasa a tener flujos de negocio, rutas, pantallas y eventos propios; contradice «la plataforma la define una persona, los módulos la usan»; RED queda fuera del control de límites entre módulos | Bajo |
| B. Módulo `modulos/red-ferroviaria` (paquete `@crm/red-ferroviaria`, esquema `red_ferroviaria`) dueño del catálogo y sus flujos; `plataforma/red` queda como núcleo de ubicación (ramal, eje, calibración, conversión de coordenadas). Las lecturas de otro módulo pasan por un **puerto de consulta**: `contratos.ts` exporta la interfaz y sus tipos (por ejemplo `ConsultasDeRed.ubicacion(ramal, km, fecha)`), el módulo la implementa y las apps (`apps/api`, `apps/worker`) la inyectan al registrar al consumidor | Respeta ADR 0001 tal como está escrito (solo se importan tipos de `contratos`); el consumidor se prueba con una implementación de la interfaz contra su propia base; el módulo se podría separar en servicio sin cambiar consumidores | Patrón nuevo de composición en las apps; cada consumidor recibe dependencias al registrarse | Bajo |
| C. Como B, pero `contratos.ts` exporta funciones de consulta que reciben la transacción (`ubicacion(trx, ramal, km, fecha)`) | Más simple que B: sin inyección | `contratos` deja de ser solo tipos y eventos: el consumidor arrastra código del otro módulo; separar el módulo después obliga a tocar a todos los consumidores | Bajo |
| D. Como B, pero sin lecturas sincrónicas: cada consumidor mantiene su propia proyección alimentada por los eventos de RED | Desacople máximo | Datos duplicados en cada consumidor, consistencia eventual en validaciones de alta (REQ-BIE-008), y la consulta «a una fecha» (REQ-RED-033) replicada en cada uno | Medio |

## Decisión

**Opción B**, completada con las reglas que pidió la revisión adversarial de la PR #32. Complementa al ADR 0001 y al 0003: «los módulos no se llaman entre sí» (0003) sigue valiendo para toda escritura y todo comando; la única excepción sincrónica es la **lectura de datos maestros por un puerto de consulta**, que nunca escribe.

### 1. Nombres y reparto de tablas

- `modulos/red-ferroviaria`, paquete `@crm/red-ferroviaria`, esquema `red_ferroviaria`. Es dueño de tramos, alcance, situación, responsables, capas de atributos (clase, velocidad, carga, superestructura, régimen), los atributos de estaciones (tipo, patios, desvíos particulares), PaN, OdA, otros activos, jurisdicción, zonas, límites, importación de los listados del pliego, discrepancias e inventario de inicio.
- `plataforma/red` (esquema `red`) sigue siendo el núcleo de ubicación y es dueño de **líneas, ramales, eje, puntos fijos y estaciones como punto de la red** (ramal, km, nombre). No hay una segunda tabla de estaciones: el módulo guarda los atributos de la estación con el `id` de `red.estaciones` como referencia.
- `plataforma/red` suma (una tarea propia, antes de cualquier tarea del módulo que cargue ramales):
  - **eje opcional**: un ramal se puede dar de alta sin georreferenciar (todo sigue funcionando por km; la conversión a coordenadas devuelve «sin eje»). El eje real llega después y recalibra.
  - **vigencia** de la calibración y de las estaciones: los puntos fijos, el eje y el km de cada estación guardan `vigente_desde` (y la baja) y no se pisan; la conversión km ↔ coordenadas y `tramoEntre` reciben la fecha, y una ubicación guardada antes de un cambio de progresivas se sigue leyendo con la versión vigente a su fecha (REQ-RED-003 y REQ-RED-033).
  - funciones de escritura que reciben la transacción del llamador (sin auditoría propia); `modulos/red-ferroviaria` las llama dentro de su caso de uso, que audita y publica.
  - la salida de coordenadas en la faja POSGAR 07 que corresponda.

### 2. Puerto de consulta

- **Dónde:** la interfaz y sus tipos van en `contratos.ts` del módulo dueño (por ejemplo `ConsultasDeRed`); la implementación, en `src/consultas.ts` del mismo módulo, con una fábrica `crearConsultasDeRed()`. `contratos.ts` solo puede tener tipos, eventos e interfaces de puertos, más funciones puras de `dominio/`; nunca reexporta la implementación.
- **Firma:** cada método es `async`, recibe primero el ejecutor como `Conexion` (`QueryExecutorProvider`, el mismo tipo que ya usa `@crm/red`: acepta el `Kysely` o la `Transaction` del consumidor sin importar con qué tablas está tipado; la implementación tipa las suyas por dentro) para que una validación de alta lea dentro de la misma transacción, y después un objeto con la **fecha de vigencia explícita** (sin «ahora» implícito). Devuelve objetos planos de solo lectura, sin tipos de Kysely ni filas de la base.
- **Alcance:** el puerto devuelve datos maestros de la red, que no son reservados; no filtra por el usuario. Autorizar es tarea del caso de uso consumidor, que ya controla el alcance de su propio recurso. **Nunca** sale un dato personal reservado por un puerto.
- **Estabilidad:** la interfaz puede crecer agregando métodos o campos opcionales; quitar o cambiar uno es un cambio incompatible que actualiza a todos los consumidores en la misma tarea del dueño. Por eso el puerto nace con lo mínimo que usan los primeros consumidores (tramo, alcance, jurisdicción) y crece con las tareas que agregan cada dato.
- **Pruebas:** el consumidor prueba contra una implementación en memoria de la interfaz, escrita en sus propios tests. El dueño prueba su implementación contra la base.
- **Inyección:** las apps arman las dependencias en un único punto de composición (`apps/api/src/composicion.ts`, `apps/worker/src/composicion.ts`). El registro de un módulo pasa a ser una fábrica que recibe sus puertos: `registrarSucesos({ consultasDeRed })`. El registro fijo de `apps/worker/src/registro.ts` se cambia a fábricas en la tarea de la etapa 1 que monta el primer consumidor.

### 3. Sin ciclos entre módulos

- Las dependencias entre módulos van de lo **maestro a lo transaccional**: sucesos, bienes, ambiente, peaje y tráfico pueden importar `@crm/red-ferroviaria/contratos`; red-ferroviaria nunca importa los contratos de ellos.
- Cuando el maestro tiene que reaccionar a un hecho de un consumidor (por ejemplo REQ-RED-014: el cierre de un cruce irregular informado por sucesos da de baja el cruce), se suscribe al evento **por su nombre** y valida el contenido con un esquema propio (lector tolerante), sin importar los contratos del que publica. El nombre y la forma del evento quedan documentados en el `SPEC.md` del que publica, y cualquier cambio incompatible sube la versión del evento.
- Dos paquetes que se importan entre sí son un error. Hasta que `herramientas/limites.mjs` lo controle (cambio pendiente de una persona, porque `herramientas/` es un archivo de control), lo controla la revisión.

### 4. Autorización por responsables del tramo (REQ-RED-006)

La plataforma no puede importar módulos, y la autorización de `@crm/identidad` es sincrónica y filtra los listados en SQL con el `Alcance` (empresas, líneas, ramales). REQ-RED-006 pide la pregunta inversa a «quién mantiene este punto»: **qué ramales le tocan a una empresa**, para que un subcontratista vea solo los suyos. Por eso:

- `plataforma/identidad` **define** una interfaz `AsignacionesDeRed` con `ramalesAsignados(conexion, { empresa, fecha })`, que devuelve la lista de `{ linea, ramal }` que esa empresa mantiene u opera a esa fecha. `modulos/red-ferroviaria` la **implementa** (sale de los responsables de cada tramo) y las apps la **inyectan** al registrar el plugin de identidad. Es inversión de dependencias, no un import de un módulo.
- El plugin la resuelve **una vez por request**, de forma asíncrona, al armar `usuario.alcance`, para las empresas cuyo alcance por ramal se deriva de la red (subcontratistas de ramal). `exigir`, `puede` y `filtroDeAlcance` siguen siendo sincrónicas y puras, y los listados se siguen filtrando en SQL.
- Solo **achica** el alcance: nunca suma una empresa ni una línea que el token no tenga. Si la consulta falla, el alcance queda vacío (se niega; nunca se abre).
- La granularidad es el **ramal**. Un responsable por tramo de km dentro de un ramal queda registrado en el módulo, pero la autorización por rango de km queda para cuando un caso real lo pida (con un ADR nuevo).
- La tarea de `plataforma/identidad` requiere una persona (es SIEMPRE_HUMANO).

## Consecuencias

- Positivas: las tareas de la etapa 1 quedan con un solo módulo cada una, y SUC, BIE, AMB y PEA se pueden construir en paralelo a RED probando contra una implementación en memoria de la interfaz.
- Negativas o riesgos: patrón nuevo de composición en las apps; la frontera de `contratos.ts` y los ciclos dependen de la revisión hasta que `limites` los controle.
- Qué tiene que respetar el código: un módulo nunca importa la implementación de otro, solo la interfaz de su `contratos.ts`; la consulta recibe la fecha de vigencia explícita; los datos personales reservados nunca salen por un puerto; ningún puerto escribe.
- `plan/PLAN.md` pasa de `modulos/red` a `modulos/red-ferroviaria`, y `docs/arquitectura.md` documenta el puerto de consulta.
- Cuándo revisar: si una consulta entre módulos aparece en un camino caliente (más de 300 ms p95) y conviene una proyección local (opción D) para ese caso puntual.
