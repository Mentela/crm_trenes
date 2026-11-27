---
id: T1-62
titulo: Worker: registro por fábricas, composición y suscriptores y tareas de los módulos de la etapa 1
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-60]
requisitos: []
requiere_humano: false
---

## Objetivo

Cambiar el registro fijo de `apps/worker/src/registro.ts` a fábricas que reciben sus puertos, crear `apps/worker/src/composicion.ts` y registrar `suscriptores` y `tareas` de red ferroviaria, sucesos, bienes, ambiente, peaje y acceso (ADR 0009 §2).

## Criterio de aceptación

- `composicion.ts` arma `crearConsultasDeRed()` y lo pasa a las fábricas que lo piden.
- Los nombres de tarea son únicos (`validarTareas`) y un test de arranque verifica que cada módulo registra sus listas.
- Una tarea o suscriptor que un módulo agregue después queda registrado sin tocar el worker (test con la lista del módulo).

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §2
- [ADR 0003](../../docs/adr/0003-eventos-outbox-pg-boss.md)
- `apps/worker/src/registro.ts` y `apps/worker/src/tareas.ts`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Plan (T1-62): 1) `configuracionDeLosModulos.ts` del worker con la concesión del entorno (las mismas variables que la API, obligatorias en producción, más `CONCESION_LINEAS` con las tres líneas del pliego por omisión); 2) `registro.ts` pasa a una lista de módulos con fábricas `suscriptores(puertos)` y `tareas(puertos)`; 3) `composicion.ts` arma `crearConsultasDeRed()` una vez y la concesión, compone las listas y valida nombres; 4) `principal.ts` usa la composición y nombra juntos los problemas de las dos configuraciones.
- Hecho: los seis módulos de la etapa 1 quedan registrados. Cada fábrica devuelve la lista que exporta el `./worker` del módulo, así que lo que el módulo sume después queda registrado sin tocar el worker (test que agrega una tarea a la lista de peaje y un suscriptor a la de bienes). Sucesos suma `crearTareasDeSucesos` (con la concesionaria obligada al PRE en cada línea, contrato 7.6.2) y ambiente `crearSuscriptoresDeAmbiente` y `crearTareasDeAmbiente` (con la concesionaria obligada al SGAS). `componerModulos` corre `validarTareas` sobre todas las tareas juntas, rechaza suscriptores repetidos y exige que cada nombre empiece con el del módulo que lo registra. Test de arranque: el worker real contra una base efímera programa en pg-boss las seis tareas de la etapa 1 y arranca con el suscriptor de ambiente; otro test usa el puerto que reciben las fábricas contra la base migrada.
- `principal.test.ts`: el caso REQ-PLA-003 en producción suma al entorno las variables de la concesión, que ahora son obligatorias (sin ellas sale por configuración antes de mirar la base, que es lo que prueba); no se aflojó ningún assert. Se agregó un caso que verifica que en producción sin concesión sale con 1 nombrando todas las variables.
- Pendiente fuera del alcance (otra tarea): el despliegue (`infra/`) tiene que pasarle al worker `CONCESION_EMPRESA`, `CONCESION_TOMA_DE_POSESION` y `CONCESION_FIN` como ya hace con la API. La API arma `crearConsultasDeRed()` sin la empresa concesionaria configurada (usa `EMPRESA_CONCESIONARIA`); el worker le pasa `CONCESION_EMPRESA`: convendría igualar la API en una tarea de `apps/api`. La lectura de la concesión está duplicada entre `apps/api` y `apps/worker` (una app no importa otra); si crece, podría ir a un paquete de plataforma con su tarea.
- Revisión: no había herramienta de subagentes en esta sesión; la revisión de `revisor-codigo` se hizo en el mismo contexto leyendo su rol, sin hallazgos críticos ni altos.
