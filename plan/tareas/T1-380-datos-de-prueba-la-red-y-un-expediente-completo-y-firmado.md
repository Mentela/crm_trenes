---
id: T1-380
titulo: Datos de prueba: la red de las tres líneas y un expediente completo con todas sus firmas
etapa: 1
modulo: apps/datos-de-prueba
estado: hecha
depende: [T1-377, T1-379]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar los dos criterios de T1-375 que quedaron **sin cumplir** porque los módulos y el realm no lo permitían: «Red» (hoy la carga termina con 0 ramales y todos los sucesos figuran fuera de la concesión) y «un expediente completo y firmado» (los `CERRADO-*` están completos pero no llevan documentos, y los que llevan firmas están incompletos).

## Criterio de aceptación

- **Red:** tramos, estaciones, pasos a nivel y obras de arte de Belgrano, San Martín y Urquiza, por las rutas de [T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md). Los nombres y las progresivas salen de `docs/fuentes/` cuando están; lo inventado se reconoce como tal. Cada entidad raíz lleva «DATO DE PRUEBA».
- **Subcontratista:** la red de prueba tiene a `via-norte` como responsable vigente de un tramo del ramal c3 de Belgrano, con su autorización. Sin eso, el usuario `subcontratista` no ve nada (`alcanceSegunRed`, REQ-RED-006). Un test entra como ese usuario: ve lo del c3 y nada de otro ramal.
- La red se carga antes que los sucesos. Un test comprueba que los sucesos en ramales cargados figuran dentro de la concesión, y que las pantallas de la red (`/red/ramales`, `/red/tramos`, `/red/capa`) devuelven datos de las tres líneas.
- **Expediente:** un suceso con al menos un documento que exige firmas queda `completo: true`, con todas puestas por usuarios de [T1-377](T1-377-identidad-usuarios-del-realm-de-desarrollo-con-los-cargos-que-firman-el-expediente.md) distintos de quien registró. Un test lo comprueba.
- **Bienes** (criterios que [T1-376](T1-376-datos-de-prueba-bienes-ambiente-acceso-peaje-trafico-y-stc.md) no pudo cumplir): el relevamiento conjunto de Belgrano queda cerrado, y el inventario inicial, congelado con su acta. Cierra el informe un usuario con `datos_reservados` de T1-377. Un test comprueba que los 60 bienes se cargan con la red que carga esta tarea, y no con la que siembra el test.
- Vale todo lo que exige T1-375: por las rutas y con `crm_app`, las mismas listas blancas, repetible, y una regla por campo en «nadie es real».
- Si la marca de pruebas es de otro dueño y no se pudo dar el permiso para leerla, la carga lo avisa al terminar y dice quién lo tiene que dar ([T1-402](T1-402-datos-de-prueba-la-aplicacion-puede-leer-la-marca-de-pruebas.md)).
- `README.md`: se quitan de «Lo que falta» los puntos resueltos, y la tabla de usuarios dice que el ramal del subcontratista es `c3` ([T1-404](T1-404-identidad-el-subcontratista-de-desarrollo-ve-el-ramal-c3.md)). `pnpm verificar` en verde.

## Notas

- **Sensible**, como T1-375: escribe en la auditoría encadenada y en un almacén COMPLIANCE, y usa identidad.
- `cargar.test.ts` afirma hoy que los expedientes con firmas están incompletos: es el estado que esta tarea cambia, y la PR lo explica.
- El criterio del subcontratista se sumó el 2026-12-24, por la revisión de la PR #440, y el del aviso de la marca, por la de la PR #446.
- Mientras no se haga, la demo de cierre de etapa no muestra la red.

### Qué se hizo (2026-12-24)

Plan: la red en un módulo propio de la carga (`src/red.ts`, con sus lugares en `src/lugaresDeLaRed.ts`), antes que los sucesos; las firmas que faltaban; el cierre de Belgrano en `src/bienes.ts`; el aviso de la marca en `src/base.ts`; y los tests sobre la red de esta carga, sin sembrar ninguna.

- **Red:** 3 líneas, 15 ramales, 21 tramos, 31 estaciones con su posición, 48 pasos a nivel, 25 obras de arte y un eje por ramal. Las estaciones se cargan antes que el anexo 2 y con su nombre: no hizo falta ninguna corrección. Un test busca en `docs/fuentes/hallazgos` cada progresiva que cita una fuente: tramos, estaciones, límites, pasos a nivel y obras. Otro exige que una estación cite una fuente solo si esa fuente la nombra en el renglón de su km; las demás dicen «progresiva aproximada». Las del C14 y las del CC7 son inventadas, y lo dice el nombre del tramo. Lo inventado lo dice: los ramales `PRUEBA-…`, los «camino inventado» y las «obra inventada». Las coordenadas son las aproximadas de cada localidad.
- **Subcontratista:** `via-norte` mantiene el C3 entre el km 964 y el 986,4, con la autorización inventada del Concedente. El test entra con el ramal `c3`, sin depender de la PR #440. **Para verlo entrando por Keycloak hace falta que se integre la PR #440 (T1-404).**
- **Expediente:** `EXPEDIENTE-DESCARRILAMIENTO` queda completo, con las firmas de cuatro personas distintas de quien registró. No se presenta a la CNRT.
- **Bienes:** el informe conjunto de Belgrano lo cierra `lector-datos-reservados`. El inventario inicial se congela por su propia ruta, con su acta y su comunicación. Si Belgrano tiene algo de una persona (un bien, un relevamiento, una observación, una foto o una ocupación que registró o cambió), la carga no cierra ni congela y lo dice. Lo mira también con el informe ya cerrado, porque una persona lo puede haber cerrado con el mismo usuario. Tampoco firma un documento que cargó o corrigió una persona. Cada condición tiene su test, con un cliente falso (`loDeUnaPersona.test.ts`).
- **Marca:** si es de otro dueño y `crm_app` no la puede leer, el comando termina con un `AVISO` que dice quién tiene que dar el permiso y con qué sentencias.

### La carga a mano

Con el comando del README, sobre una base nueva y la máquina compartida: **22 segundos** la primera vez y 7 al repetirla, que no registró ningún suceso. Las pantallas se comprobaron por las rutas de lectura que usan, no en el navegador ni entrando por Keycloak. Con `concesionario`:

- **Red:** las tres líneas en ramales, tramos y mapa, con todos los tramos dibujados. 12 importaciones, sin filas rechazadas. El control de calibración, con un umbral de 100 m, marca 11 estaciones, porque el eje va en línea recta (contado antes de corregir las progresivas).
- **Sucesos:** 52, todos dentro de la concesión. También tienen datos el tablero, los indicadores, las comunicaciones, los expedientes, las evidencias, las investigaciones, las medidas, las normalizaciones, los arrollamientos y las interrupciones por ramal.
- **Bienes:** 66 bienes, 9 observaciones, 7 ocupaciones, 1 informe cerrado, 1 inventario inicial y 4 reclamos.
- **Ambiente:** 2 versiones del SGAS, 3 pedidos y la línea de base presentada. **Acceso:** 4 operadores, 4 solicitudes y 1 convenio. **Peaje:** 8 valores. **Tráfico:** 3 decisiones. **STC:** 3 simuladores.
- **Subcontratista con `c3`:** 1 línea, 2 tramos, 6 sucesos y 4 bienes, contra 21 tramos, 52 sucesos y 66 bienes de la concesión.

**Quedan vacías** porque ninguna tarea pidió cargarlas: en Sucesos, avisos, pedidos de informe, daños, demandas, plan de respuesta, simulacros, contactos, recursos de auxilio y registro semestral; en Ambiente, licencias, legajos, remediaciones, inspecciones, desvíos, acciones correctivas, incidentes, residuos y gestión social. Los pasivos detectados quedan vacíos mientras no pase la toma de posesión (README). Entonces no se cumple del todo que «cada pantalla tenga algo».

**Una base cargada antes, sin red:** se cargó una con el código de `desarrollo` y se repitió con el de esta tarea, con la misma semilla. Sumó la red, los bienes y las firmas del expediente, y registró un solo suceso, el nuevo `RAMAL-C3`. Los 51 sucesos que ya tenía siguen marcados fuera de la concesión. Para verlos adentro hace falta una base nueva.

### Sin cumplir, sin probar o de otro módulo

- La ficha de la red no muestra las observaciones de las obras de arte ni la fuente de las estaciones, donde está la marca «DATO DE PRUEBA», y presenta el origen de cada tramo como «Anexo I del PBCP, p. 1, fila N» aunque la planilla sea inventada. Tarea pedida por la sesión de revisión.
- No se registra el Acta de TdP de la red: ninguna ruta lo hace (T1-421). El inventario inicial de Belgrano queda congelado con la fecha y la referencia de un acta inventada: cuando existan T1-421 y T1-432, esta carga va a tener que usar la misma en las dos.
- `modulos/sucesos/src/aplicacion/sucesos.ts` guarda «fuera de la concesión» al registrar el suceso y no lo revisa cuando la red se carga después. Tarea propuesta: «Sucesos: revisar los que se registraron antes de cargar la red».
- Ninguna ruta lee una línea sin ramales ni los límites de la concesión. Si la carga se corta justo ahí, los vuelve a pedir y acepta el 409. Si en ese momento una persona había dado de alta la misma línea, todavía sin ramales, la carga la completa como propia. Tarea propuesta: «Red ferroviaria: leer las líneas sin ramales y los límites».
- La carga no pone clase de vía, velocidades, zonas ni jurisdicciones, porque la carga inicial no tiene rutas para eso: la ficha dice «sin dato». Tarea propuesta: «Red ferroviaria: cargar las capas y la jurisdicción por una ruta».
- `@crm/red` queda en las `devDependencies` del paquete sin que nadie lo use: quitarlo cambia `pnpm-lock.yaml`, que está fuera del alcance.

### Tests existentes que cambiaron

- `cargar.test.ts`:
  - «sin la red cargada…» exigía que Bienes quedara vacío y con 4 pendientes, y que faltara la línea de base. Ahora la red está, y exige el informe cerrado, el inventario congelado, la línea de base presentada, los operadores, las solicitudes, el convenio y dos valores más del peaje. El único pendiente de Ambiente es el pasivo.
  - El de los expedientes exigía `EXPEDIENTE-DESCARRILAMIENTO` incompleto y con la firma de Vía y Obras sola. Ahora lo exige completo, con las cinco firmas de cuatro personas. `EXPEDIENTE-OPERADOR` sigue incompleto.
  - Las reglas de «nadie es real» pasaron a `reglas.test-utils.ts`, una sola lista para los dos archivos, con las de la red. Este exige todas menos las del pasivo detectado, que ahí no se carga.
- `cargarConRed.test.ts`:
  - Usaba una red sembrada por el test. Ahora parte de una base con 3 sucesos y sin red, y la completa con la carga. Exigía que esa segunda carga no registrara sucesos; ahora exige que registre los que faltan y ninguno de los 3.
  - Los pendientes eran tres y ahora son dos: se fue el del rol `datos_reservados`.
  - Los reclamos eran todos «sin línea de base». Ahora cada uno tiene su calificación, y solo `RECLAMO-SIN-ESTADO` sigue así.
  - El tramo del peaje era el del ramal sembrado (`a-prueba`, 0 a 11) y ahora es el del C (0 a 38,5). El caso de progresivas al revés se comprueba en los bienes del F1, no en el peaje.
  - El de los cortes se separó en dos, la red y los módulos. Los casos con una persona parten de una copia de la base con la red y los sucesos ya cargados, y no cargan todo de nuevo. No se subió ningún tiempo máximo, y la carga se corta cada 23 pedidos, como antes.

### Verificación y revisión

- Se corrió la suite de `apps/datos-de-prueba` y, por separado, lint, tipos, límites y trazabilidad. La suite completa y la cobertura quedan para el CI.
- La revisión de código y la de seguridad se hicieron en el mismo contexto, con la lista de cada rol: no había herramienta para lanzar subagentes, así que **no hubo una mirada independiente**. Corrigió un comentario falso sobre el alcance del subcontratista y sacó un cambio del lockfile que se salía del alcance.

- **Segunda revisión, 2026-12-24:** código y seguridad, en contexto aparte, sobre 83d1304. Sin hallazgos críticos ni altos. Se corrigieron los dos que marcó: el test de los cortes había pasado de 23 a 28 pedidos sin decirlo y volvió a 23, y el de las progresivas no miraba los pasos a nivel ni las obras de las fuentes. Con la máquina cargada, el de los cortes tarda unos 45 s de los 60 que tiene.
- **Sesión de revisión, 2026-12-24, sobre f031dc5:** pidió dos correcciones, hechas en esta PR. La carga podía cerrar, congelar o firmar lo de una persona en cuatro casos; los tests nuevos fallaban con el código anterior. Y varias progresivas citaban una fuente que ahí nombra el extremo de una obra y no la estación: se corrigieron Rufino (421,066), General Güemes (1086) y Recreo (987,769, aproximada).

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** la carga de datos de prueba suma la red de las tres líneas, completa las firmas de un expediente, cierra el informe conjunto de Belgrano y congela su inventario inicial con un acta inventada. En `cargar.test.ts`, `EXPEDIENTE-DESCARRILAMIENTO` se exigía incompleto y ahora completo, y Bienes se exigía vacío y ahora cargado. En `cargarConRed.test.ts`, los reclamos se exigían todos «sin línea de base» y ahora cada uno con su calificación; la segunda carga no podía registrar sucesos y ahora registra los que faltan; los pendientes pasaron de tres a dos; y el tramo del peaje es otro.
- **Por qué es sensible:** crea un acta, firmas y comunicaciones ficticias que en el sistema se ven como las verdaderas, y uno de los reclamos queda «no sancionable» por el contrato 9.6.7. Solo se carga en una base local marcada como de pruebas.
- **Qué mirar:** en la base de demostración, ¿se reconoce a simple vista que el acta del inventario inicial, su PDF y las firmas del expediente son inventados?
- **Si está mal:** se borra la base de demostración y se carga otra después de corregir los textos. Los PDF quedan retenidos un día en el MinIO local.
