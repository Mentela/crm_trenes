---
id: T1-07
titulo: Red ferroviaria: capas de atributos por segmento y clase de vía recibida, actual, exigida y meta
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-05]
requisitos: [REQ-RED-008, REQ-RED-009]
requiere_humano: false
---

## Objetivo

Guardar cada atributo de la vía como una capa de segmentos con su propia partición e importar las del anexo III del técnico, con la clase de vía en sus tres versiones y la meta a una fecha.

## Criterio de aceptación

- Cada capa (clase, velocidad, carga por eje, superestructura, intervención, régimen) es independiente; dos segmentos vigentes de una capa no se superponen en un ramal; la consulta por ramal y km devuelve el valor de cada capa o «sin dato», y el listado de huecos por capa y línea sale con sus km.
- Cada segmento guarda la clase recibida, la actual por velocidad y la exigida (de la columna que corresponde a la línea), más la intervención; la exigida no se edita sin un acto de la AC.
- Dada una fecha, el dominio devuelve la clase meta (recibida antes de TdP + 2 años o con OO u OP comprometida sin habilitar; exigida después) y la brecha en km por línea; un segmento sin dato no cuenta como cumplido.
- La importación usa el informe de carga de T1-05.
- El puerto `ConsultasDeRed` crece con clase, velocidad y carga por eje.
- Pasa REQ-RED-008 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-RED-009 a `Estado: hecho`, con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/RED.md](../requisitos/RED.md)
- Técnico anexo III, p. 511 a 531; 26.2.6 y 26.4.5
- Contrato 9.6.7 y 28.3.1.1 inc. 10; circular 5, C121 a C127

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-07): (1) dominio de capas (`dominio/capas.ts`): las seis capas con su valor, superposición por capa y vía, valor en un km o «sin dato», huecos por capa y línea; (2) dominio de clase de vía (`dominio/claseDeVia.ts`): plazo TdP + 2 años, meta (recibida, recibida por OO u OP pendiente o exigida), estado y brecha en km por línea, cambio de clase con acto obligatorio para la exigida; (3) lectura del anexo III (`dominio/anexoIII.ts`) con la columna de la exigida de cada línea y el informe de carga de T1-05; (4) migración `0007-capas-de-atributos.sql` (`segmentos_de_capa` versionados con exclusión por ramal, capa, vía, km y vigencia; `filas_del_anexo_iii`; `importaciones.listado` suma `anexo-iii`); (5) casos de uso `registrarSegmentoDeCapa`, `cambiarClaseDeVia`, `importarAnexoIII` y las lecturas; (6) el puerto `ConsultasDeRed.tramo` suma `clase`, `velocidad` y `cargaPorEje`; (7) SPEC, arquitectura y fixtures.
- Hecho: todo lo del plan. Tests: `dominio/capas.test.ts`, `dominio/claseDeVia.test.ts`, `dominio/anexoIII.test.ts`, `aplicacion/capas.test.ts` y `aplicacion/anexoIII.test.ts` (base real), `db/capas.test.ts` y `consultas.test.ts`. `pnpm verificar` en verde.
- Decisiones: (a) una sola tabla de segmentos con la capa como discriminador y el valor en `jsonb` validado por capa en el dominio (y la clase también en la base); cada capa tiene su partición porque la exclusión incluye la capa. (b) Doble vía (San Martín, Pilar – D. Cabred): la ascendente y la descendente son segmentos distintos y la vía única ocupa las dos; la consulta por km devuelve uno por vía. (c) La clase recibida no está en el anexo III: la importación la deja en `null` y se carga con `cambiarClaseDeVia` y el fundamento del inventario inicial; hasta entonces, antes del plazo, la meta queda «sin dato». (d) La TdP y las obras comprometidas (OO, OP) no son datos de este módulo: `brechaDeClaseDeVia` las recibe explícitas; el módulo de obras las dará por su puerto. (e) «Acto de la AC»: se exige acto y su fecha; el módulo no puede verificar quién emitió el acto. (f) IV es la clase más exigente (la renovación deja IV) y una exigida menor que la actual se cumple («Interpretación: validar con el asesor», 9.2.3). (g) El puerto crece con campos opcionales en la respuesta de `tramo` para no romper las implementaciones en memoria de bienes y sucesos.
- Fixtures: no hay en el repo una transcripción fila por fila del anexo III; los extractos de `fixtures/anexo-iii/` usan los casos que cita el hallazgo 09 y las filas marcadas «cotejar» se cotejan con el PDF antes de usarlas como dato. La carga de producción es un paso operativo aparte.
- Fuera del alcance de la tarea pero en el módulo: el test de concurrencia de `db/limites.test.ts` (T1-04) dejaba un rechazo sin manejar una de cada cinco corridas (el rechazo llegaba antes de que `expect(...).rejects` le enganchara el manejador) y rompía `pnpm verificar`; se le engancha un manejador vacío al crear la promesa, sin cambiar la aserción.
- Revisión: esta sesión no tiene herramienta de subagentes; la revisión de código y seguridad se hizo en la misma sesión con los criterios de `agents/revisor-codigo.md` y `agents/revisor-seguridad.md`. Sin problemas confirmados (no hay rutas HTTP; todo el SQL va con parámetros).
