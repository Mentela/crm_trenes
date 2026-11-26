---
id: T0-04
titulo: Eventos: outbox, pg-boss y webhooks firmados
etapa: 0
modulo: plataforma/eventos
estado: hecha
depende: [T0-02]
requisitos: [REQ-PLA-004]
requiere_humano: false
---

## Objetivo

Paquete `@crm/eventos`: `publicar(trx, evento)` en `eventos.outbox`, despachador con pg-boss hacia suscriptores internos (registrados por módulo) y suscripciones externas con firma HMAC (`x-crm-firma`) y reintentos con backoff. Tipos de evento genéricos: `{id, tipo, version, ocurrido, datos}`.

## Criterio de aceptación

- REQ-PLA-004: el evento existe si y solo si la transacción hace commit
- REQ-PLA-004: un handler interno recibe cada evento una sola vez aunque el despacho se repita (idempotencia por id)
- REQ-PLA-004: la entrega externa lleva firma HMAC verificable y se reintenta ante 5xx
- Los datos marcados como reservados nunca salen en una entrega externa

## Fuentes

- docs/adr/0003
- C:/Users/loren/Proyectos/demo_trenes/api/src/integraciones/despachador.ts y servicio.ts

## Notas

### Plan (variante autónoma: este archivo es la spec)

Paquete `@crm/eventos` en `plataforma/eventos`, con esquema propio `eventos` (migración `db/migraciones/0001-eventos.sql`). Depende de `@crm/db`, `@crm/nucleo`, `kysely` (misma versión que `@crm/db`, para pasarle la transacción a pg-boss) y `pg-boss` 12.38.1.

1. Migración: `eventos.outbox` (id, tipo, versión, ocurrido, datos jsonb, rutas reservadas, `despachado_en`), `eventos.recepciones` (suscriptor + evento: la marca de idempotencia de los handlers internos), `eventos.suscripciones` (webhooks externos con su secreto) y `eventos.entregas` (una por suscripción y evento, única, con estado, intentos y último código).
2. `publicar(trx, evento)`: exige una transacción de Kysely (fuera de una, rechaza) e inserta en el outbox; valida tipo (`modulo.hecho`), versión, datos y rutas reservadas. Tipo genérico `Evento = {id, tipo, version, ocurrido, datos, reservados}`.
3. `quitarReservados(datos, rutas)`: función pura que saca las rutas marcadas (también dentro de listas) antes de cualquier entrega externa.
4. `firmar` / `verificarFirma`: HMAC-SHA256 de `timestamp.cuerpo` en `x-crm-firma` (`sha256=<hex>`), como la demo, con comparación en tiempo constante y tolerancia de timestamp contra repeticiones.
5. Suscripciones externas: `crearSuscripcion` (URL http/https, filtros de tipo; el secreto se devuelve una sola vez) y `cambiarActividad`.
6. `crearDespachador({db, boss, suscriptores, …})`: `despacharOutbox()` toma los eventos pendientes con `for update skip locked`, crea las entregas externas y encola en pg-boss (en la misma transacción, con el adaptador `db` de pg-boss) un trabajo por suscriptor interno y uno por entrega; `procesarInterno()` marca la recepción y corre el handler en una sola transacción (si la recepción ya existe, no lo corre: idempotencia por `evento.id`); `entregar()` envía el webhook firmado fuera de transacción y decide: 2xx entregada, 5xx/408/429/red reintenta (pg-boss con backoff exponencial), otro 4xx o intentos agotados fallida. `iniciar()`/`detener()` para el worker (T0-12).
7. Tests primero, por criterio, con `REQ-PLA-004` en el título: `publicar.test.ts` (commit/rollback/fuera de transacción), `despachador.test.ts` (idempotencia con despacho repetido y concurrente, firma verificable, reintento ante 5xx, reservados que no salen, recorrido completo con pg-boss y un servidor HTTP local), `firma.test.ts` y `reservados.test.ts` (unitarios). Integración contra base efímera real (`crearBaseDePrueba`).

Fuera de alcance: rutas HTTP para administrar suscripciones (T0-11 o el módulo que las exponga), el proceso del worker (T0-12), la auditoría de las altas de suscripciones (T0-03 todavía no existe) y el cifrado del secreto en reposo.

### Qué se hizo

- `plataforma/eventos` (`@crm/eventos`): `tipos.ts` (`Evento` y `NuevoEvento` genéricos), `tablas.ts` (tipos de Kysely del esquema `eventos`), `publicar.ts`, `reservados.ts`, `firma.ts`, `filtros.ts`, `suscripciones.ts` y `despachador.ts`; migración `db/migraciones/0001-eventos.sql` (el migrador de `@crm/db` la descubre sola por la carpeta).
- `publicar(trx, evento)` rechaza si no recibe una transacción y valida con `ErrorDeDominio` `evento-invalido` (400, por campo). Los datos se guardan como JSON y el evento devuelto es el que van a ver los handlers.
- Despacho: `despacharOutbox()` (lote de 100, `for update skip locked`) encola con `boss.insert(…, { db })` sobre la misma transacción de Kysely, así encolar y marcar `despachado_en` se confirman juntos. Cada trabajo lleva su política de reintentos (`retryLimit` = `maxIntentos`, backoff exponencial desde `esperaBaseSegundos`, tope `esperaMaximaSegundos`). Colas: `eventos-internos` y `eventos-webhooks`.
- Idempotencia: `procesarInterno()` inserta `(suscriptor, evento_id)` en `eventos.recepciones` con `on conflict do nothing` y corre el handler en esa misma transacción; si el handler falla se revierte la marca y pg-boss reintenta. Probado con despacho repetido, con el mismo trabajo dos veces a la vez y con un handler que falla y después anda.
- Webhooks: sobre `{id, tipo, version, ocurrido, datos}` sin las rutas reservadas; headers `x-crm-evento`, `x-crm-evento-id`, `x-crm-entrega`, `x-crm-suscripcion`, `x-crm-timestamp` y `x-crm-firma`. No sigue redirecciones y corta a los 10 s. Una entrega ya hecha o fallida no se vuelve a enviar.
- `quitarReservados` solo recorre claves propias (una ruta `__proto__.x` no toca prototipos).
- Tests: `publicar.test.ts`, `despachador.test.ts`, `ciclo.test.ts` (pg-boss real con workers, reintento ante 500 y entrega final), `firma.test.ts` y `reservados.test.ts`: 40 casos, los de los criterios con `REQ-PLA-004` en el título, contra bases efímeras de PostgreSQL. Cobertura del paquete: 97,6 % de líneas y 96,6 % de ramas.
- Revisión propia del diff (no había subagentes revisores disponibles en esta corrida): corregidos el recorrido de prototipos en las rutas reservadas y el reinicio de `iniciar()` si falla la creación de colas.
- `pnpm verificar` en verde contra la base `crm_t0_04`. No hay pantallas: no aplica e2e.

### Para validar con una persona o resolver en otra tarea

- El secreto de cada suscripción se guarda en claro en `eventos.suscripciones` (hace falta para firmar). Cifrarlo en reposo con una clave de entorno es una decisión de arquitectura (gestión de claves): no se tomó acá.
- La URL del webhook acepta cualquier host http/https. Cuando haya rutas para administrar suscripciones (T0-11 o el módulo que las exponga), conviene exigir https en producción, restringirlo a un rol administrador y decidir si se bloquean direcciones internas (SSRF).
- El orden de entrega entre eventos no está garantizado (pg-boss procesa en paralelo): los handlers no pueden depender del orden. Un trabajo que agota sus reintentos queda `failed` en pg-boss (y la entrega `fallida` en `eventos.entregas`); falta una vista o alerta para reprocesarlos (observabilidad, T0-14).
- Pausar una suscripción evita que se le creen entregas nuevas; las que ya estaban pendientes se siguen intentando.
- El alta y la pausa de suscripciones todavía no se auditan: cuando exista `@crm/auditoria` (T0-03), la ruta que las exponga tiene que auditar en la misma transacción.
- T0-12 (worker) usa `crearDespachador({ db, boss, suscriptores })`, `iniciar()` y `detener()`; los módulos exportan sus `Suscriptor` y declaran sus tipos de evento en `contratos.ts`.
