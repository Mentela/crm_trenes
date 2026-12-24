---
id: T1-375
titulo: Datos de prueba: paquete que carga por las rutas de los módulos una concesión ficticia, con la red y los sucesos
etapa: 1
modulo: apps/datos-de-prueba
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Pedido de Lorenzo, 2026-12-22: los datos reales van a venir de la operación de los trenes. Hasta entonces, todo el entorno es de testing, con datos de prueba realistas y sin valor productivo. Producción arranca después con una base nueva: nada de lo que carga esta tarea pasa a producción. Hoy no hay ninguno: al abrir la aplicación en local, todas las pantallas están vacías. Sirven para usar el sistema, mostrarlo en la demo de cierre de etapa y encontrar problemas que los tests no ven.

## Criterio de aceptación

- Paquete nuevo `@crm/datos-de-prueba` en `apps/datos-de-prueba`. `pnpm --filter @crm/datos-de-prueba cargar` deja la base local con una concesión ficticia y termina con un resumen de lo que cargó.
- **Carga por las rutas de los módulos** (`@crm/<modulo>/http`, montadas en el propio paquete), con usuarios que tienen el rol que pide cada acción. Nunca con SQL ni salteando un permiso: así quedan la auditoría encadenada y los eventos, igual que en el uso real. Un test verifica la cadena de auditoría después de cargar.
- **No puede tocar una base que importe: solo listas blancas.** Producción arranca con los maestros cargados y sin sucesos, y un túnel la muestra como `localhost`: buscar señales de peligro no alcanza. Lo cargado va a la auditoría encadenada y a un almacén COMPLIANCE, de donde ya no se borra. Se niega sin escribir nada, en ninguna parte, si no se cumplen **todas** estas condiciones, sin variable ni opción que las saltee:
  - `NODE_ENV` es `development` o `test` (sin definir, se niega);
  - la base escucha en loopback o en un socket unix, y se llama `crm` o `crm_*`;
  - la base tiene la marca `entorno=pruebas`. La marca se guarda en un esquema propio del paquete y se crea solo si **ningún** módulo tiene datos. Una base con `entorno=produccion`, o con cualquier dato y sin marca, se rechaza;
  - el almacén S3 y Keycloak están en loopback, y el STC es el simulador.
  Un test por cada caso, incluidos «maestros cargados sin sucesos» y «túnel a localhost sin `NODE_ENV`».
- **Qué cuenta como dato:** toda fila que no esté en una base recién migrada. Las migraciones ya siembran algunas (la cabeza de la auditoría, los aspectos de ambiente, el cursor de sucesos, pg-boss), y esas no cuentan. Se comprueba migrando una base vacía y comparándola con la de destino, tabla por tabla y en **todos** los esquemas; un test lo prueba. Una tabla que la comparación no conoce hace que se niegue.
- **Con la credencial de la aplicación.** Se conecta con el rol `crm_app` (test sobre `current_user`); solo la marca y las migraciones usan otra. La identidad sale de tokens del realm de desarrollo o del verificador de pruebas que ya existe: no se crea otro modo de autenticación. Quien registra y quien aprueba son usuarios distintos.
- **Fuera de producción.** `apps/api` y `apps/worker` no dependen de `@crm/datos-de-prueba`, y el paquete no entra en la imagen de producción. Un test mira los `package.json`.
- **Repetible:** la misma semilla da los mismos datos. Correrlo dos veces no duplica nada. Las fechas son relativas a una fecha de referencia que se puede pasar, para que siempre haya relojes corriendo, por vencer y vencidos.
- **Red:** tramos, estaciones, pasos a nivel y obras de arte de las tres líneas (Belgrano, San Martín y Urquiza). Los nombres y las progresivas salen de `docs/fuentes/` cuando están; lo inventado se reconoce como tal.
- **Sucesos:** al menos 40, repartidos en las tres líneas y en los últimos 12 meses, de los distintos tipos y gravedades, en todos los estados. Incluye por lo menos: un hecho relevante comunicado a tiempo, uno fuera de plazo y uno con el reloj corriendo (contrato 24.3.1); un arrollamiento en un paso a nivel; un paso a nivel con recurrencia; un expediente completo y firmado; y uno con datos reservados.
- **Nadie es real, y se puede comprobar** (Ley 25.326, arts. 2 y 4). Un test por cada campo recorre lo cargado:
  - DNI en un rango fijo que no se asigna;
  - CUIT y CUIL con un prefijo inexistente o el dígito verificador inválido; si un módulo valida el dígito, el README dice qué se usa en su lugar;
  - legajos y patentes que empiezan con «PRUEBA-», y teléfonos con una característica inexistente; si un módulo exige otro formato, se usa el más cercano que no pueda ser de nadie y se anota;
  - correos solo en `example.org`, `example.com` o `.example`;
  - nombres de una lista ficticia del paquete, nunca tomados de `docs/fuentes/`;
  - «DATO DE PRUEBA» al principio de todo texto libre y de todo PDF, y en cada entidad raíz (cada suceso, tramo y demás).
- **Arranque vacío:** un test abre las listas principales de red y sucesos sobre una base recién migrada y sin datos, y ninguna falla. Producción arranca sin sucesos, y una línea puede quedar sin cargar.
- `README.md` del paquete: cómo cargar, con qué usuario entrar para ver cada cosa y cómo volver a empezar.

## Notas

- **Sensible** (sesión de revisión, 2026-12-22): escribe en la auditoría encadenada y en un almacén COMPLIANCE, usa identidad, y sus controles protegen producción. Necesita «apta» y la sección «Para la revisión final».
- Los usuarios son los del realm de desarrollo (`plataforma/identidad/keycloak/realm-crm.json`), para que quien entra a la web vea lo cargado. Si falta un usuario para un rol, se anota acá y se abre una tarea de `plataforma/identidad`; no se agrega en esta.
- Los PDF van al MinIO local, donde quedan retenidos. No apuntar nunca a un almacén que no sea local.
- No se agrega un comando al `package.json` de la raíz: es un archivo de control.
- Fecha de referencia por omisión: hoy. Si un módulo no acepta una fecha pasada, se respeta su regla y se anota; no se la esquiva.
- **Hecha, con tres criterios sin cumplir enteros** (2026-12-23). No se esquivó ninguna regla de los módulos: se cargó lo más cercano. El detalle está en el `README.md` del paquete, «Lo que falta».
  - **La red no se carga:** ni tramos, ni estaciones, ni pasos a nivel, ni obras de arte. `@crm/red-ferroviaria/http` solo tiene lecturas y `crm_app` solo puede leer el esquema `red`. El resumen dice «0 ramales», las pantallas de la red quedan vacías y todos los sucesos figuran fuera de la concesión. Los ramales y las progresivas de los sucesos sí salen de `docs/fuentes/`, salvo los `prueba-…` de San Martín.
  - **No hay un expediente completo y firmado.** Los tres completos (`CERRADO-*`) son de accidentes que no exigen documentos: lo único firmado es la investigación. Los dos expedientes con firmas tienen solo una cada uno, porque al realm le faltan los otros cargos.
  - **Ningún suceso queda «en investigación».** El estado está en el catálogo, pero ninguna ruta de sucesos lo asigna. Los otros cuatro estados están.
  - La red y el expediente van a la futura T1-380, que depende de T1-377 (cargos en el realm), T1-378 (permisos sobre `red`) y T1-379 (rutas de escritura de la red). Las cuatro todavía no están en `plan/tareas/`: las crea una PR de plan. El estado «en investigación» no tiene tarea.
- **La admisión es más estricta que lo pedido,** con acuerdo de la sesión de revisión. El criterio pedía comparar la base con una recién migrada, tabla por tabla. Sin la marca se acepta solo una base **sin migrar**, sin nada fuera de PostgreSQL y PostGIS. Esa comparación no existe: una base migrada se rechaza aunque esté vacía, porque así arranca producción. Quien ya migró su base `crm` de desarrollo tiene que crear otra con los pasos del README. T1-376 todavía define «dato» con la comparación: hay que ajustarla.
- **DNI:** no se carga ninguno. El criterio pedía un rango que no se asigna, y no hay fuente que lo asegure para ninguno. El documento de las personas es un CUIL con el dígito verificador inválido, que no puede ser de nadie (revisión de la PR #412).
- **Límite conocido:** una base de producción creada y todavía sin migrar, vista por un túnel, no se distingue de una local si se llama `crm` o `crm_*` y tiene los mismos roles. Se cierra creando la marca `entorno=produccion` en el despliegue, antes de migrar. La carga ya la rechaza, pero nada del repo la crea todavía.
- **Carga real** (2026-12-23), con los pasos del README sobre una base nueva, después borrada: la primera registró 51 sucesos (Belgrano 20, San Martín 14, Urquiza 17) y las repeticiones, 0. Entre la segunda y la tercera, ninguna tabla cambió de cantidad de filas. La cadena de auditoría quedó íntegra, con 277 registros.
- **Qué no se probó:**
  - entrar a la web con los usuarios de Keycloak y ver lo cargado: la tabla de usuarios del README sale de los permisos y de los datos, no de mirar las pantallas;
  - un túnel de verdad: el test usa un proxy TCP local que cambia de base a mitad de la carga;
  - conectarse por un socket unix: el test solo controla que la URL se acepte;
  - la imagen de producción, que no está en el repo: el test mira que ningún `package.json` dependa del paquete.

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas. Es el más cercano: no hay un tema para los datos de prueba, y lo que no se podría deshacer es que lleguen a la auditoría de producción.
- **Prioridad:** alta
- **Qué cambió:** hay un comando, solo de desarrollo, que carga 51 sucesos ficticios en una base local. Se niega si la base no está marcada como de pruebas o sin migrar.
- **Por qué es sensible:** escribe en la auditoría encadenada y en un almacén del que no se puede borrar hasta que vence la retención (REQ-PLA-003 y REQ-PLA-008). En producción quedarían accidentes falsos, con víctimas, en el registro que lee la CNRT.
- **Qué mirar:** ¿el despliegue de producción va a crear la marca `entorno=produccion` antes de migrar la base? Hasta que esté migrada o marcada, este comando no la distingue de una local si la ve por un túnel. Está en el README del paquete, «Límite conocido».
- **Si está mal:** se suma la marca al procedimiento de despliegue, antes de la primera migración. Si ya se cargó algo en producción antes de la puesta en marcha, se descarta esa base y se crea otra; después, los registros de la auditoría no se pueden borrar.
