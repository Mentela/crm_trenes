# Plan de construcción del CRM ferroviario

Nov 26, 2026 · @Lorenzo

## Respuesta: alcanza para decidir

Sí. El relevamiento de los pliegos define el alcance completo: 16 módulos propios, la integración con el sistema de control de trenes (STC) y la integración con un ERP argentino para contabilidad, impuestos y sueldos. Lo que queda abierto cambia el diseño de algunas piezas, no la decisión de construir:

- Cómo se conecta el STC: falta su manual y saber si Belgrano Cargas cede la licencia.
- Qué disponibilidad se exige al sistema de tráfico (técnico 9.2.2).
- El texto de la Res. MEC 1984/2026 sobre neutralidad del acceso abierto.
- La validación legal de la frontera con el ERP (técnico 9.3.1).

La demo actual sirve como primer módulo, pero no como base de producción: usa SQLite, no tiene login y fue armada para mostrar. El plan parte de una arquitectura nueva y migra a ella el dominio de sucesos, que sí está probado.

El calendario manda: la toma de posesión sería hacia mediados de 2027 y ese día tienen que estar el tráfico, los operadores y el peaje. Son unos siete meses para las etapas 0 a 3.

## Arquitectura recomendada

&#91;embedded content: arquitectura · 15 módulos de negocio, plataforma común e integraciones\]

Los módulos de negocio no se tocan entre sí: usan la plataforma común y se avisan por eventos. Por eso cada agente puede trabajar en un módulo sin romper los otros, y un módulo puede pasarse a servicio aparte el día que lo necesite.

## Stack

Recomendamos un monolito modular en TypeScript sobre PostgreSQL: un solo despliegue, con cada módulo aislado en su propio paquete y su propio esquema de base. Es lo que mejor funciona con un equipo chico más agentes: cada agente trabaja en un módulo sin pisar a los otros, y no hay que operar veinte servicios.

| Componente | Decisión | Descartado y por qué |
| --- | --- | --- |
| Lenguaje | TypeScript en todo el sistema, con los tipos del dominio compartidos | Varios lenguajes: duplica tipos y reglas, y los agentes rinden menos |
| Backend | Node 24 con Fastify, monolito modular con límites controlados por CI | Microservicios: costo operativo alto sin necesidad hasta muchos más usuarios |
| Base de datos | PostgreSQL 17 con PostGIS: un esquema por módulo, geometría y referencia por km | SQLite de la demo: no escala ni soporta alta disponibilidad |
| Series de datos | Posiciones de trenes y auditoría en tablas particionadas por mes | Una base de series aparte: se suma solo si el volumen lo exige |
| Eventos y tareas | Outbox en PostgreSQL y cola pg-boss | Kafka o RabbitMQ: otro sistema que operar, innecesario al principio |
| Identidad | OIDC con Keycloak: roles por empresa, línea y ramal; MFA; usuarios de la CNRT de solo lectura | Login propio: más riesgo y sin federación |
| Archivos y evidencias | Almacenamiento compatible con S3 con bloqueo de objetos (inalterable) | Archivos en disco: no garantizan inalterabilidad ni respaldo |
| Web | React con Vite, TanStack Router y Query, MapLibre GL para mapas | Leaflet de la demo: lento con miles de pasos a nivel y tramos |
| Campo | Aplicación instalable (PWA) que funciona sin conexión para cuadrillas y conductores | App nativa: doble código; la PWA ya la probamos en GEMA |
| Informes | Plantillas versionadas por informe, generadas a PDF en el servidor | Informes armados a mano: no son reproducibles ante un sumario |
| Integraciones | API OpenAPI y webhooks firmados (ya en la demo), con adaptadores para STC, ERP, firma digital y BIM | Integraciones punto a punto sin contrato |
| Infraestructura | Contenedores en la nube, con base gestionada y réplica en otra zona | Servidores propios: no llegan a 24 h con recuperación ante desastres |
| Observabilidad | OpenTelemetry, métricas y alertas, registro de errores | Solo logs |
| Pruebas | Vitest, contenedores de PostgreSQL para integración y Playwright de punta a punta | Pruebas solo manuales |

**Rapidez.** Metas de respuesta de 300 ms para el 95% de las consultas y alertas en menos de 5 segundos. Se logra con vistas de lectura precalculadas por módulo y caché de la red ferroviaria, que cambia poco.

**Dónde alojarlo.** Por la Ley 25.326, la nube tiene que estar en Argentina o en un país adecuado, como los de la Unión Europea, o usar cláusulas modelo. Es una decisión pendiente.

## Etapas

&#91;embedded content: etapas · 6 etapas, de las fundaciones al año 2\]

El orden sale de los plazos del pliego, no de la comodidad técnica. La etapa 2 se construye antes de que el cliente firme, porque la transición dura solo 120 días y el sistema de tráfico tiene que funcionar desde la toma (técnico 9.1.3).

## El plan raíz

El plan vive dentro del repositorio, en archivos que leen las personas y los agentes. Cada obligación de la matriz de los pliegos se vuelve un requisito con identificador, y cada requisito termina en una prueba automática que lo demuestra.

```
plan/
  PLAN.md              etapas, orden de módulos y estado de cada uno
  requisitos/          un archivo por módulo con sus requisitos
  decisiones/          registro de decisiones de arquitectura (ADR)
  tareas/              tareas chicas, con dependencias y criterio de aceptación
modulos/
  sucesos/  SPEC.md, dominio, API, pantallas, pruebas
  peaje/    ...
plataforma/            identidad, auditoría, archivos, eventos, plazos, mapas, informes
CLAUDE.md              reglas para todos los agentes
```

Cada requisito lleva estos campos:

| Campo | Ejemplo |
| --- | --- |
| Identificador | REQ-REG-012 |
| Fuente | Contrato 24.3.1 |
| Obligación | Informar hechos relevantes al Concedente y a la CNRT |
| Plazo y multa | 24 h desde el conocimiento; 100 UP por día |
| Criterio de aceptación | El reloj corre desde la hora de conocimiento y avisa a las 18 h; el envío queda con constancia |
| Etapa | 2 |
| Estado | pendiente, en curso, hecho o bloqueado |

Las reglas que hacen posible la automatización:

1. **Tareas chicas.** Cada tarea se termina en menos de un día de agente y toca un solo módulo.
2. **Contratos entre módulos.** Los módulos se hablan por eventos y por la API publicada, nunca por tablas ajenas; la integración continua rechaza un import prohibido.
3. **Trazabilidad.** Cada prueba nombra el requisito que cubre. Un requisito no puede pasar a "hecho" sin una prueba que lo nombre.
4. **Decisiones escritas.** Si un agente necesita decidir algo de arquitectura, abre una propuesta de ADR y espera; no decide solo.

El backlog puede vivir en Linear, que ya está conectado: una tarea por issue, con el identificador del requisito. Los agentes toman la próxima tarea lista y actualizan su estado.

## Construcción con agentes

&#91;embedded content: ciclo de los agentes · 7 pasos, 1 control, 1 decisión humana\]

Cómo se arma con las herramientas de Claude Code que ya tenemos:

1. **Orquestador.** Un flujo de trabajo multiagente lee el plan raíz, toma las tareas sin dependencias pendientes y reparte una por agente, cada uno en su propia copia del repositorio (worktree) para que no se pisen.
2. **Implementación.** Cada agente escribe primero las pruebas del criterio de aceptación y después el código, dentro de su módulo.
3. **Revisión.** Los revisores de código, seguridad e interfaz leen el cambio sin el contexto del autor; lo grave vuelve al agente.
4. **Integración.** Commit, push y pull request; con la integración continua en verde, se integra solo a la rama de desarrollo y se publica en el entorno de prueba.
5. **Vuelta al plan.** El estado del requisito pasa a "hecho" y el orquestador toma la siguiente tarea. Una tarea programada lo relanza cada pocas horas y retoma lo que se cortó.

La rama principal y producción quedan fuera de este ciclo: se mueven solo con la aprobación del fin de etapa.

## Controles de calidad y decisiones humanas

Todo cambio pasa por los mismos controles antes de entrar a la rama de integración. Si un control falla, el agente corrige; si falla tres veces, la tarea queda bloqueada y se avisa a una persona.

1. Tipos, lint y límites entre módulos.
2. Pruebas unitarias y de integración contra PostgreSQL real, con cobertura mínima del 80% en el dominio.
3. Cada requisito tocado tiene su prueba.
4. Revisión en contexto limpio de código, seguridad e interfaz, con los revisores del plugin delta4c-dev que ya usamos.
5. Pruebas de punta a punta con Playwright sobre los flujos del módulo.
6. Rendimiento: las consultas nuevas no superan la meta de 300 ms con datos de las tres líneas.

Una persona decide en estos puntos, y el sistema se detiene hasta que lo haga:

- Aprobar cada decisión de arquitectura (ADR).
- Aceptar el cierre de cada etapa, con una demo.
- Pasar a producción. Los agentes publican solos en el entorno de prueba, nunca en producción.
- Todo cambio en el adaptador del STC o en la emisión de boletines de vía, porque están al lado de la seguridad vital.
- Migraciones de datos reales de un cliente.
- Textos con efecto legal: plantillas de informes a la CNRT, actas y descargos.

## Riesgos, límites y costos

| Riesgo | Qué hacemos |
| --- | --- |
| Límite de uso: en la lectura de los pliegos, 19 agentes en paralelo agotaron el cupo de 5 horas en 25 minutos | Entre 4 y 6 agentes a la vez, corridas programadas y retomar donde se cortó |
| Los agentes se desvían del requisito o reescriben lo que otro hizo | Tareas chicas, un módulo por agente, contratos y pruebas de trazabilidad |
| Calidad pareja en apariencia pero frágil | Revisores en contexto limpio y pruebas de punta a punta antes de integrar |
| Conflictos al integrar ramas en paralelo | Una rama por tarea, integración frecuente y un agente que resuelve conflictos |
| Falta el manual del STC | Adaptador con una interfaz propia y un simulador; se conecta al real cuando llegue el manual |
| El costo en tokens crece con el contexto de cada agente | Specs cortas por módulo y lectura solo de lo necesario |
| Seguridad de un sistema que maneja datos personales y evidencias | ISO 27001 de PREVI extendida al producto y revisión de seguridad en cada cambio |

El costo en tokens depende del ritmo elegido. Conviene medirlo en la etapa 0, con un módulo real, antes de proyectarlo al resto.

## Decisiones para arrancar

- [ ] Aprobar el stack: monolito modular en TypeScript sobre PostgreSQL con PostGIS.
- [ ] Elegir dónde se aloja: nube en Argentina o en un país adecuado para la Ley 25.326.
- [ ] Elegir dónde vive el código (por ejemplo, GitHub) y dónde el backlog (Linear u otro).
- [ ] Definir el ritmo: cuántos agentes en paralelo y en qué horarios.
- [ ] Nombrar a la persona que aprueba cada etapa y cada pase a producción.
- [ ] Arrancar la etapa 0 y medir costo y velocidad con el primer módulo.
