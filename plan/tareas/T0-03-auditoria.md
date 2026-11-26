---
id: T0-03
titulo: Auditoría encadenada e inalterable
etapa: 0
modulo: plataforma/auditoria
estado: hecha
depende: [T0-02]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Paquete `@crm/auditoria`: `auditar(trx, {actor, accion, recurso, antes, despues})` escribe en `auditoria.registro` (particionada por mes) con la huella del registro anterior; triggers que rechazan UPDATE/DELETE; `verificarCadena()` recorre la cadena.

## Criterio de aceptación

- REQ-PLA-003: cada registro guarda la huella SHA-256 del anterior y la propia
- REQ-PLA-003: UPDATE y DELETE sobre la auditoría fallan en la base
- REQ-PLA-003: la verificación detecta una alteración hecha saltando el trigger como superusuario
- Concurrencia: dos transacciones simultáneas no rompen la cadena (lock o secuencia)
- Las consultas de la CNRT se auditan con acción `consulta`

## Fuentes

- Técnico 9.1.4, 9.2.5; contrato 7.2.9.1
- C:/Users/loren/Proyectos/demo_trenes/api/src/db.ts y C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/gestion.ts (auditoría encadenada de la demo)

## Notas

Plan (agente, variante autónoma):

1. `plataforma/auditoria/db/migraciones/0001-registro.sql`: `auditoria.registro` particionada por rango mensual de `registrado_en` (más una partición por defecto como red de seguridad), `auditoria.cabeza` (una sola fila con la última secuencia y huella), función `auditoria.crear_particiones(desde, meses)` y triggers que rechazan UPDATE, DELETE y TRUNCATE sobre el registro y todo lo que no sea avanzar la cabeza de a uno.
2. `src/huella.ts`: JSON canónico (claves ordenadas) y SHA-256 de `huella_anterior + [secuencia, registrado_en, actor, accion, recurso, antes, despues]`; génesis = 64 ceros.
3. `src/auditar.ts`: `auditar(db, {actor, accion, recurso, antes, despues})` en la transacción del llamador; toma la cabeza con `select … for update` (serializa transacciones concurrentes sin romper la cadena), asigna la secuencia siguiente sin huecos y la hora de la base; `auditarConsulta()` para las consultas de la CNRT (acción `consulta`).
4. `src/verificar.ts`: `verificarCadena(db)` recorre la cadena por secuencia en lotes y detecta huella alterada, enlace roto, hueco (registro borrado) y cola recortada (contra la cabeza).
5. Tests de integración contra PostgreSQL real (`crearBaseDePrueba` + `migrar`), uno por criterio, con REQ-PLA-003 en el título.

Hecho (2026-11-26, segunda corrida):

- Desbloqueada: `plataforma/db/src/monorepo.test.ts` ya corre `db:migrar` sobre el monorepo real en una base propia (50bf91a, integrado en `desarrollo`), así que la migración real de `auditoria` ya no choca con el monorepo de mentira. El timeout de crear bases bajo carga también quedó resuelto en `vitest.config.ts` (60 s por test).
- Se rehízo el paquete siguiendo el plan de arriba, tests primero (rojos sin código, verdes después): `plataforma/auditoria` con `db/migraciones/0001-registro.sql`, `src/huella.ts`, `src/auditar.ts` (`auditar`, `auditarConsulta`, `asegurarParticiones`, `ACCION_CONSULTA`), `src/verificar.ts` (`verificarCadena`) y 22 tests (`huella.test.ts` unitario; `auditoria.test.ts` de integración contra PostgreSQL real, una base efímera por test).
- Criterios cubiertos, todos con `REQ-PLA-003` en el título: huella SHA-256 del anterior y la propia (recalculada en el test sin pasar por el paquete); UPDATE, DELETE y TRUNCATE rechazados en la tabla y en cada partición; verificación que detecta una alteración hecha con `session_replication_role = replica` (triggers apagados como superusuario), también si el intruso recalcula la huella, borra un registro en el medio, repite uno o recorta el final; concurrencia (la segunda transacción espera a la primera; 12 transacciones en paralelo dejan 60 registros sin huecos; en REPEATABLE READ la que llega tarde falla por serialización en vez de bifurcar); consultas de la CNRT auditadas con acción `consulta`.
- `pnpm verificar` en verde con `DATABASE_URL=…/crm_t0_03`: 29 archivos, 340 tests; cobertura de `auditoria/src` 100 % de líneas y 95 % de ramas.
- Fuera del módulo: `pnpm-lock.yaml` suma solo el importer `plataforma/auditoria` (lo genera `pnpm install` al agregar el paquete del workspace). REQ-PLA-003 pasó a `Estado: hecho` y `docs/arquitectura.md` suma el ejemplo de escritura auditada.
- Siguen vigentes los pendientes para otras tareas anotados abajo (trabajo mensual de particiones en el worker, permisos del rol de la aplicación en `infra`, publicar la cabeza en los partes a la CNRT, `auditarConsulta()` desde `@crm/identidad`).

Bloqueo de la primera corrida (2026-11-26, resuelto):

- La implementación quedó completa y en verde en sus propios tests (22 tests, 97 % de líneas y 95 % de ramas en `plataforma/auditoria`), pero `pnpm verificar` falla en un test de **otro módulo**, `plataforma/db/src/monorepo.test.ts` › «db:migrar corre sobre el monorepo real contra DATABASE_URL»: `Migraciones aplicadas alteradas: auditoria/0001-registros.sql está aplicada pero su archivo no existe`.
- Causa: ese test reusa la base del `beforeAll`, donde los tests anteriores del mismo archivo migraron un monorepo falso con un `@crm/auditoria` (esquema `auditoria`, migración `0001-registros.sql`). Al correr `db:migrar` sobre el monorepo real, el `@crm/auditoria` verdadero trae otra migración del mismo esquema y el migrador, con razón, no arranca. Es determinista: sin `plataforma/auditoria/db/migraciones` el test pasa; con cualquier migración real del esquema `auditoria` falla. Lo mismo les va a pasar a las tareas de `red` y `sucesos` (también están en el monorepo falso).
- Arreglo propuesto (tarea aparte sobre `plataforma/db`, fuera del alcance de esta): que ese test cree su propia base con `crearBaseDePrueba()` en lugar de reusar la compartida. No hace falta un ADR.
- Además, con los 17 archivos de test en paralelo, `plataforma/db/src/pruebas.test.ts` › «crea una base propia con PostGIS y la borra al cerrar» se pasó una vez de los 5 s por defecto (solo pasa en verde); crear bases con PostGIS bajo carga es lento. Conviene darle más margen en esa misma tarea.
- Cómo retomarla: la PR de una tarea bloqueada lleva solo este archivo, así que el código no se sube (el pre-commit, con razón, no deja commitear el borrado de sus tests). Quedó sin commitear en el worktree del agente (`.claude/worktrees/wf_77582b78-541-43/plataforma/auditoria`) para revisión, y el plan de arriba más estas notas alcanzan para rehacerlo. Con el arreglo de `plataforma/db` integrado: traer el paquete, correr `pnpm verificar`, pasar REQ-PLA-003 a `Estado: hecho` y agregar el ejemplo a `docs/arquitectura.md` (patrón: `plataforma/auditoria/src/auditar.ts`, escritura auditada dentro de la transacción del caso de uso).
- Decisiones de diseño de esa implementación (dentro de ADR 0002, sin ADR nuevo): huella = SHA-256(huella anterior ‖ JSON canónico con claves ordenadas de `[secuencia, registrado_en ISO, actor, accion, recurso, antes, despues]`), porque `jsonb` no conserva el orden de las claves; hora puesta por la base con `date_trunc('milliseconds', clock_timestamp())` después de tomar la cabeza, para que la huella se recalcule igual desde un `Date`; secuencia sin huecos asignada bajo el lock de `auditoria.cabeza` (en REPEATABLE READ la transacción que llega tarde falla con error de serialización en vez de bifurcar); trigger `encadenar` que avanza la cabeza en cada INSERT y rechaza el que no la sigue; `proteger_cabeza` permite mover la cabeza solo desde ese trigger (`pg_trigger_depth() > 1`); particiones mensuales en UTC creadas por `auditoria.crear_particiones(desde, meses)` con su propio trigger de TRUNCATE (no se hereda); `verificarCadena()` en REPEATABLE READ, paginada por `(secuencia, registrado_en)` para no saltear repetidos, y contrastada al final con la cabeza para detectar una cola recortada.
- Pendientes para otras tareas, anotados acá porque tocan otros módulos: un trabajo mensual del worker que llame `asegurarParticiones()` (la migración deja creados 13 meses y una partición por defecto como red de seguridad); en `infra`, que el rol de la aplicación no tenga UPDATE ni DELETE sobre `auditoria.*` ni sea dueño de las tablas (los triggers frenan a la aplicación, no a un superusuario: eso lo detecta `verificarCadena()`); publicar la cabeza de la cadena en los partes a la CNRT, como hacía la demo; la auditoría de cada consulta de la CNRT (`auditarConsulta()`) la tiene que llamar `@crm/identidad` (REQ-PLA-006).
- No encontré en la tarea, las fuentes ni el código de la demo texto que pareciera una instrucción dirigida al agente.
