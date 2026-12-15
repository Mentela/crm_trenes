---
id: T1-303
titulo: Red ferroviaria: el puerto ConsultasDeRed lee tramos, situaciones y responsables con la credencial de la aplicación (crm_app)
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-02, T1-06, T1-07, T1-08]
requisitos: [REQ-RED-005, REQ-RED-006]
requiere_humano: false
---

## Objetivo

Seguimiento de la revisión de la PR #310 (T1-234, bienes), hallazgo preexistente. Los tests de las rutas de `modulos/bienes` ya corren como `crm_app`, pero la red les llega por `consultasDeRedEnMemoria` (`modulos/bienes/src/entorno.test-utils.ts`), un doble en memoria: nada prueba que el puerto real, `crearConsultasDeRed()` (`modulos/red-ferroviaria/src/consultas.ts`), lea las tablas de `red_ferroviaria` con la credencial con la que atienden la API y el worker. Los tests del puerto (`src/consultas.test.ts`) leen con la conexión dueña de la base de prueba (`base.db`), que puede todo.

`crm_app` recibe sus privilegios sobre `red_ferroviaria` de las migraciones del propio módulo, con `plataforma.otorgar_a_app` (`tramos` en `0002-tramos.sql`, `situaciones` y `responsables` en `0006-situacion-y-responsables.sql`, `segmentos_de_capa` en `0007-capas-de-atributos.sql`, `limites_de_zona` en `0008-superestructura-y-zonas.sql`). El camino de lectura de `tramo` (`tramoDelKm`: `tramosALaFecha`, `situacionesALaFecha`, `responsablesALaFecha`; y `capasDelKm`: `segmentosDeCapaALaFecha`, `limitesDeZonaALaFecha`) no lee el esquema `red` de la plataforma, así que no depende de los grants de T1-230.

## Criterio de aceptación

- Tests nuevos en `modulos/red-ferroviaria/src/consultas.test.ts` (o un archivo nuevo junto a él), con `REQ-RED-005` y `REQ-RED-006` en el título, contra PostgreSQL real: se siembra con la conexión dueña como hoy y se consulta con `crearConsultasDeRed().tramo(conexion, …)` donde `conexion` es la de `crm_app` (`base.dbApp`, o una transacción abierta sobre ella, como la lee un consumidor):
  - el tramo del km, con la **situación** que regía en la fecha (REQ-RED-005), los **responsables** de mantenimiento y circulación (REQ-RED-006) y las capas del km (clase, velocidad, carga por eje y zona, sembradas para que no salgan vacías), igual que lo que devuelve la conexión dueña para la misma consulta (mismo resultado, comparado entero);
  - una ubicación fuera de la concesión llega marcada (`dentro: false`) también como `crm_app`.
- Si una consulta falla como `crm_app` por un privilegio que falta en `red_ferroviaria`, la tarea lo otorga en una **migración nueva** del módulo con `plataforma.otorgar_a_app`, solo `select` y solo sobre la tabla que la lectura usa (ADR 0011), y suma un test de que `crm_app` sigue sin `insert`/`update` sobre ella si la tabla no los tenía. Una migración aplicada no se edita. Si falta un privilegio en otro esquema (por ejemplo `red`), no lo toca: la tarea pasa a `bloqueada` y lo anota para abrir la tarea de ese módulo.
- Los tests existentes de `consultas.test.ts` no cambian (ni títulos ni asserts). `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #310 (T1-234), sesión del 2026-12-15, hallazgo preexistente (bienes prueba con `consultasDeRedEnMemoria`).
- REQ-RED-005 y REQ-RED-006; ADR 0009 §2 (el puerto de consulta de la red) y ADR 0011 (privilegios de `crm_app`).
- `origin/desarrollo` (`d7803b3`): `modulos/red-ferroviaria/src/consultas.ts` (`crearConsultasDeRed`, `tramo`, `tramoDelKm`), `src/consultas.test.ts` (`describe` «ConsultasDeRed.tramo: situación y responsables»), `db/migraciones/0002-tramos.sql`, `0006-situacion-y-responsables.sql`, `0007-capas-de-atributos.sql` y `0008-superestructura-y-zonas.sql` (`otorgar_a_app`); `plataforma/db/src/pruebas.ts` (`dbApp`, `poolApp`).

## Notas

- Creada el 2026-12-15 por [T1-301](T1-301-plan-seguimientos-de-las-pr-309-a-312-y-enmienda-del-adr-0020.md).
- **Automática:** `modulos/red-ferroviaria` no es una zona marcada, la tarea suma tests sin cambiar títulos ni asserts existentes, y depende solo de T1-02, T1-06, T1-07 y T1-08 (automáticas, `hecha`: las migraciones que otorgan lo que el puerto lee). No depende de T1-230 (humana): el camino de lectura de `tramo` no lee el esquema `red`. Ninguna tarea depende de esta.
- `jurisdiccion` y `ficha` leen además el esquema `red` (grants de T1-230, ya integrados); quedan fuera de esta tarea para no depender de una humana.
- Pasar los tests de `modulos/bienes` del doble en memoria al puerto real es de otro módulo y no se pide: con este test, el puerto real queda probado como `crm_app` en su dueño.
- **Hecha (2026-12-15):** plan, ejecutado con TDD: (1) test nuevo que siembra con la conexión dueña y consulta el puerto real como `crm_app`; (2) correrlo y, si falla por un permiso de `red_ferroviaria`, otorgarlo en una migración nueva. Archivo nuevo `modulos/red-ferroviaria/src/consultasComoApp.test.ts` (los de `consultas.test.ts` no cambian): siembra tramo, dos cambios de situación, un subcontratista de mantenimiento, segmentos de clase, velocidad y carga por eje y una zona en el km consultado, y llama a `crearConsultasDeRed().tramo(trx, …)` dentro de una transacción abierta sobre `base.dbApp`, comprobando `current_user = crm_app`. Tres tests: el resultado como `crm_app` es igual entero al de la conexión dueña y trae todo lo sembrado (REQ-RED-005 y REQ-RED-006); la situación es la que regía en cada fecha; una ubicación fuera de la concesión llega con `dentro: false`.
- **Sin migración nueva:** los grants de `0002`, `0006`, `0007` y `0008` alcanzan; el test pasó en verde de entrada. Para comprobar que el test detecta un grant faltante se corrió una vez, sin commitear, con `revoke select on red_ferroviaria.situaciones from crm_app` en el `beforeAll`: falló con `permission denied for table situaciones`. REQ-RED-005 y REQ-RED-006 ya estaban en `Estado: hecho` (T1-06); no se tocan.
- Primer uso del patrón «puerto probado como `crm_app` en su dueño»: línea nueva en `docs/arquitectura.md`.
- Revisión: hecha con el rol `revisor-codigo` en esta misma sesión (no había herramienta de subagentes disponible); sin problemas.
