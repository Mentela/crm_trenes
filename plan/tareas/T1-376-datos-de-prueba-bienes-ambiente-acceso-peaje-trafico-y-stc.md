---
id: T1-376
titulo: Datos de prueba: bienes, ambiente, acceso, peaje, tráfico y STC de la concesión ficticia
etapa: 1
modulo: apps/datos-de-prueba
estado: hecha
depende: [T1-375]
requisitos: []
requiere_humano: true
---

## Objetivo

Completar los datos de prueba de [T1-375](T1-375-datos-de-prueba-paquete-y-carga-de-la-red-y-los-sucesos.md) con el resto de los módulos de la etapa 1.

## Criterio de aceptación

- **Bienes:** al menos 60 bienes de clases y estados distintos, con un relevamiento conjunto cerrado, un inventario inicial con su acta, observaciones con foto, ocupaciones, y reclamos en cada estado (uno con acta de constatación).
- **Ambiente:** línea de base y SGAS presentados, un pasivo preexistente comunicado y un pedido de la AC con respuesta y otro sin responder.
- **Acceso, peaje y tráfico:** un registro de cada cosa que sus rutas permiten cargar hoy, con casos en cada estado.
- **STC:** un sistema conectado con el simulador y su licencia. Nunca un sistema real.
- **Vale todo lo que exige T1-375, en cada módulo:** por sus rutas y con `crm_app`, repetible, quien registra y quien aprueba distintos, sin personas reales (un test por campo) y marcado como dato de prueba.
- **Las mismas listas blancas, sin excepción,** y la misma admisión de T1-375: solo una base con la marca `entorno=pruebas` o sin migrar. No hay comparación de tablas. Una base marcada por una versión anterior del paquete se completa con lo nuevo.
- **Arranque vacío:** el test de T1-375 sobre una base sin datos suma las listas de estos módulos.
- El `README.md` del paquete suma con qué usuario se ve cada cosa.

## Notas

- **Sensible** (sesión de revisión, 2026-12-22): escribe en la auditoría encadenada y en un almacén COMPLIANCE, usa identidad, y sus controles protegen producción. Necesita «apta» y la sección «Para la revisión final».
- Si a un módulo le falta la ruta para cargar algo, no se carga por otro lado: se anota acá.
- **Cómo quedó:** un archivo por módulo en `apps/datos-de-prueba/src` (`bienes.ts`, `ambiente.ts`, `acceso.ts`, `peaje.ts`, `trafico.ts`, `stc.ts`). Van después de los sucesos, por las rutas y con `crm_app`. Cada uno mira lo que ya hay y agrega lo que falta. El resumen dice qué quedó sin cargar y por qué. `entorno.ts` y `base.ts` (listas blancas y admisión) no cambiaron.
- **Lo que no se puede cargar en una base de verdad porque la red está vacía** (no hay rutas para cargarla: T1-379): los bienes con su relevamiento, observaciones, ocupaciones y reclamos; la línea de base y el pasivo preexistente; los operadores, las solicitudes y los convenios; y los incrementos de peaje por tramo. El código está y se prueba con una red que siembra el test. T1-380 carga la red: al repetir la carga aparecen.
- **Criterios que no se cumplen ni con la red cargada:**
  - el relevamiento conjunto **cerrado**, el inventario inicial y su acta: cerrar el informe pide el rol `datos_reservados`, que ningún usuario del realm tiene (T1-377). Belgrano queda con todos sus bienes relevados y sin cerrar. Falta escribir ese paso cuando exista el usuario, y hoy ninguna tarea lo pide: hay que sumarlo a T1-380 o abrir otra;
  - los reclamos «en cada estado»: hay uno sin estado constatado, uno sin acta, uno con el acta sin confirmar y uno con el acta confirmada. Sin el inventario inicial, la calificación de todos es `sin_linea_de_base`;
  - la licencia del simulador: el módulo la rechaza (contrato 7.7.2: respalda un STC real).
- **También queda afuera:** la adenda de un convenio (pide un modelo aprobado después de la firma, que es la del día de la carga). De ambiente se cargó lo que nombra el criterio: no hay licencias, legajos, residuos, inspecciones, incidentes, gestión social ni remediaciones.
- **El pasivo preexistente** se detecta después de la toma de posesión, que por omisión es el 2027-03-01: para verlo, `CONCESION_TOMA_DE_POSESION` tiene que ser al menos 10 días anterior a la fecha de referencia de la base, que no cambia al repetir la carga (README).
- **Tests existentes:** en `cargar.test.ts` las reglas de «nadie es real» pasaron a `reglas.test-utils.ts`, para usarlas también en `cargarConRed.test.ts`. No cambió lo que exigen, salvo una cosa: la búsqueda de documentos, correos y patentes saltea ahora todo campo que se llame `contenido` y no solo `archivo.contenido`, porque son archivos en base64. Cada uno tiene su regla, que lo abre y busca «DATO DE PRUEBA».
- **Sin probar:** la web y `pnpm dev` con estos datos; Keycloak de verdad (los tests usan el emisor de tokens de prueba); y la red como la vaya a cargar T1-379, porque el test la siembra directo en la base.
- **Si una persona cambió los datos de prueba,** repetir la carga no los duplica ni los pisa. No presenta la línea de base si una persona cargó o cambió un registro, o si congeló la versión con otro usuario o antes de que estuvieran los dos registros de la carga. Si entró como `concesionario` y la congeló sin cambiar nada, no se distingue de la carga y se presenta. Tampoco responde un pedido de la AC, avisa un pasivo, confirma ni comunica un acta de constatación, ni comunica una decisión de tráfico si el registro no es el que dejó la carga (otra versión, otro usuario u otro contenido): el resumen dice cuál quedó sin comunicar. Un pedido se vuelve a cargar solo si se editaron todos los textos que llevan su clave.
- **Revisión:** la de código se hizo dos veces con la skill `code-review`, en contexto aparte. Encontró nueve problemas al repetir la carga después de que alguien tocara los datos, o con una red menos prolija que la del test; están corregidos. El último arreglo no se volvió a revisar aparte. La de seguridad la hizo la misma sesión que escribió el código, con la lista del rol `revisor-seguridad`: no había forma de lanzarlo aparte, y la skill `security-review` falló al arrancar. Conviene una revisión de seguridad independiente.
- **Criterios que pasaron a otra tarea** (T1-399, 2026-12-24): el relevamiento conjunto cerrado, el inventario inicial con su acta y los bienes con la red cargada pasaron a [T1-380](T1-380-datos-de-prueba-la-red-y-un-expediente-completo-y-firmado.md).

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas. Es el más cercano, como en T1-375: no hay un tema para los datos de prueba, y lo que no se podría deshacer es que lleguen a la auditoría de producción.
- **Prioridad:** alta
- **Qué cambió:** el comando de datos de prueba, solo de desarrollo, carga también ambiente, acceso, peaje, la decisión del sistema de tráfico y el simulador de STC. Los bienes y todo lo que va por ramal y km están preparados y se cargan cuando la red esté cargada.
- **Por qué es sensible:** escribe más registros ficticios en la auditoría encadenada y más archivos en un almacén del que no se pueden borrar hasta que vence la retención (REQ-PLA-003 y REQ-PLA-008). Los controles que lo mantienen fuera de producción son los de T1-375 y no cambiaron.
- **Qué mirar:** ¿alcanza con dar esta tarea por hecha sin el relevamiento conjunto cerrado, el inventario inicial con su acta y los bienes visibles en una base de verdad, y dejar los bienes para T1-380 y el resto para una tarea que todavía no existe? La lista completa de lo que falta está en las Notas.
- **Si está mal:** se vuelve a abrir la tarea, o se suman esos puntos al criterio de T1-380, que carga la red. Lo cargado en una base local se descarta borrando esa base.
