---
id: T1-143
titulo: Informes: emitir registra, audita y publica en la transacción del llamador
etapa: 1
modulo: plataforma/informes
estado: lista
depende: [T1-144, T1-227, T1-231, T1-337]
requisitos: []
requiere_humano: true
---

## Objetivo

La revisión de la PR #158 (T1-34) encontró que el estado de situación se emite con `emitir` (`plataforma/informes/src/informes.ts`), que inserta en `informes.emitidos` con su propia conexión, y el módulo audita y publica después, en otra transacción: si la auditoría o el outbox fallan, queda un informe emitido sin auditar. Cambia la transaccionalidad de un paquete de plataforma, así que la integra una persona.

## Criterio de aceptación

- Cumple el contrato que fijó T1-144 del lado del consumidor (`modulos/sucesos`, ver su documento): `alRegistrar?: (trx, informe) => Promise<void>` en la entrada de `emitir` y `registradoEnTransaccion: true` en el resultado cuando lo corrió dentro de la transacción. Lo copia a la documentación de `plataforma/informes`.
- `emitir` acepta la transacción del llamador (p. ej. `trx` en la entrada) o un callback (`alRegistrar(trx, informe)`) que corre dentro de la transacción del insert: el PDF se sigue subiendo antes y fuera de la transacción (no se llama a S3 con una transacción abierta), y después el registro en `informes.emitidos`, la auditoría y la publicación del evento van juntos. Si el callback falla, no queda fila en `informes.emitidos`.
- Se mantiene la idempotencia: la misma clave (empresa, plantilla, versión, corte, huella de datos) devuelve el ya emitido con `nuevo: false` y sin volver a auditar ni publicar; la carrera del `onConflict` sigue cubierta.
- Los permisos de `crm_app` sobre `informes.emitidos` (solo `SELECT` e `INSERT`, con su test como `crm_app`) los da T1-231; esta tarea no otorga nada más. Los tests nuevos de `informes.test.ts` que corren dentro de la transacción del llamador lo hacen también como `crm_app` (`base.dbApp`), así se prueba que la emisión, la auditoría y la publicación confirman juntas con la credencial de la aplicación.
- Tests en `plataforma/informes/src/informes.test.ts`: callback que falla → sin fila y con el PDF huérfano documentado; emisión repetida → un solo registro y un solo callback; la versión sin transacción sigue andando para los llamadores actuales.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #158 (T1-34), 2026-11-30.
- ADR de arquitectura: toda escritura en una transacción que audita y publica (outbox); REQ-SUC-034.

## Notas

- Creada por T1-139 (2026-11-30). `plataforma/informes` no está en `SIEMPRE_HUMANO`, pero se marca humana por cambiar la transaccionalidad de un paquete de plataforma. Depende de T1-144, que fija el contrato del lado del consumidor (revisión de la PR #162: una automática no depende de una humana, T0-30 instrucción 9 y ADR 0012); es hoja del grafo.
- T1-229 (2026-12-09, revisión de la PR #236, por delegación de Lorenzo): el grant a `crm_app` sobre `informes.emitidos` pasa a T1-231 (humana, prioridad alta, sin dependencias), porque es un fallo de producción que no tiene que esperar a T1-144 ni a T1-141; se suman a `depende` T1-231, porque las dos tocan `plataforma/informes/db/migraciones/`, y T1-227, porque los tests nuevos publican en el outbox como `crm_app`.
- **Bloqueada (2026-12-16, corrida autónoma).** Motivo: con `emitir` cumpliendo el contrato, `pnpm verificar` falla en un test de otro módulo que fija el comportamiento anterior: `modulos/sucesos/src/aplicacion/emisionTransaccional.test.ts`, describe «con el @crm/informes de hoy, que no cumple el contrato», «REQ-SUC-034: si auditar o publicar falla después de registrar, la reemisión del mismo corte audita y publica una sola vez» (`expected true to be false` en `expect(reintento.nuevo).toBe(false)`). Ese test usa el `@crm/informes` real y supone que la falla de la auditoría deja el informe registrado; con T1-143 la falla no deja fila y la reemisión es `nuevo: true`, que es justo lo que pide esta tarea. El resto de `pnpm verificar` (lint, tipos, límites, trazabilidad y los otros 5066 tests) pasó. No se tocó sucesos (fuera del alcance) ni se aflojó el test; el código de `plataforma/informes` se descartó de la PR.
- **Para desbloquear:** T1-337 (creada en esta misma PR), una tarea automática de `modulos/sucesos`, previa a esta (sumarla a `depende`), que haga ese test independiente de la versión de `@crm/informes`: que el «@crm/informes de hoy» sea el real envuelto para ocultar el contrato (p. ej. `{ ...real, emitir: ({ alRegistrar: _a, ...entrada }) => real.emitir(entrada) }`), así sigue probando el respaldo de `emitirConRegistro` antes y después de T1-143. No hace falta ADR: no hay decisión de arquitectura nueva.
- **Implementación lista para rehacer (probada en esta corrida, con `pnpm verificar` verde salvo ese test):**
  - `src/informes.ts`: `emitir(entrada: EntradaDeInforme & { alRegistrar?: AlRegistrarInforme })`, con `AlRegistrarInforme = (trx: Transaction<any>, informe: InformeEmitido) => Promise<void>` (con `biome-ignore lint/suspicious/noExplicitAny`, como `plataforma/db/src/exportacion.ts`). `Transaction<unknown>`, como sugerían las Notas de T1-144, no compila: Kysely es invariante en el esquema y sucesos tipa la `trx` como `Transaction<TablasDeSucesos>` (además `EntradaDeEmision = Parameters<Informes["emitir"]>[0]` intersecta las dos firmas de `alRegistrar`). Resultado `ResultadoDeEmision = InformeEmitido & { nuevo; registradoEnTransaccion?: true }`.
  - Flujo: generar → `yaEmitido` (si está, `nuevo: false` sin callback) → subir el PDF fuera de la transacción → `enTransaccion(db, trx => insert … on conflict do nothing returning *; si insertó, await alRegistrar?.(trx, aInforme(fila)))` → si no insertó, releer (`nuevo: false`, sin callback). `registradoEnTransaccion: true` solo cuando se pasó `alRegistrar` (sin él, el resultado queda igual que antes: los tests existentes comparan con `toEqual` contra `obtener`).
  - Tests en `src/informes.test.ts`, describe «emitir en la transacción del llamador», con base propia migrada como crm_migrador (auditoría, eventos e informes) e `informes` sobre `base.dbApp`; el callback audita con `auditar` y publica con `publicar` reales (devDependencies `@crm/auditoria` y `@crm/eventos` en `package.json` del paquete, el lockfile cambia solo su importer): (1) nuevo: fila, auditoría y evento juntos, el callback recibe una `trx` que ya ve la fila; (2) callback que falla: el error se propaga tal cual, sin fila, auditoría ni evento, el PDF queda huérfano en el almacén (se lee) y la reemisión del mismo corte es `nuevo: true`; (3) repetida: `nuevo: false`, un solo callback, una auditoría y un evento; (4) carrera: la ganadora retiene su transacción hasta que la otra espera el índice único (`pg_stat_activity`), un solo callback; (5) si la ganadora falla, la otra registra como nueva y corre su callback; (6) sin `alRegistrar` emite como antes, sin `registradoEnTransaccion`. Mutación comprobada: correr `alRegistrar` en una transacción aparte después del insert hace fallar (2), (4) y (5).
  - Documentación (a hacer al retomar): copiar el contrato al JSDoc de `Informes.emitir` (en el código descartado ya estaba) y sumar una línea a `docs/arquitectura.md` (emisión en la transacción del llamador con callback, ejemplo `plataforma/informes/src/informes.ts`).
- Revisión: no se abrió con código (PR solo con esta nota); se hizo la autorrevisión del diff descartado según el rol de revisor de código, sin hallazgos críticos ni altos (sin herramienta de subagentes en esta corrida).
- 2026-12-16, sesión de revisión (por delegación de Lorenzo): alcanza con envolver el real (T1-337). El camino del contrato con el `@crm/informes` real completo lo prueba T1-338, que depende de esta.
- 2026-12-16, revisión de la PR #354: vuelve a `lista` con T1-337 en `depende`, para que el orquestador la retome sola cuando T1-337 esté hecha.
