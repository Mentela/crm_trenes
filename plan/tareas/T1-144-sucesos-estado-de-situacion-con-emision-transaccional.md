---
id: T1-144
titulo: Sucesos: el estado de situación se emite, audita y publica en una sola transacción
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-141]
requisitos: []
requiere_humano: false
---

## Objetivo

Fijar del lado del consumidor el contrato de la emisión transaccional de `@crm/informes` y pasar `emitirEstadoDeSituacion` (`src/aplicacion/tablero.ts`, T1-34) a usarlo, para que no quede un estado de situación emitido sin auditar ni publicar (hallazgo de la revisión de la PR #158). Hoy `emitir` (`plataforma/informes/src/informes.ts`) inserta en `informes.emitidos` con su propia conexión y el módulo audita después, en otra transacción. El cambio en `plataforma/informes` es de T1-143 (humana), que depende de esta y cumple el contrato que fija acá; esta tarea no toca `plataforma/`.

## Criterio de aceptación

- **Contrato (fijado por el consumidor, ADR 0012 §1).** Un tipo en el módulo (p. ej. `EmisionTransaccional` en `src/aplicacion/informes.ts`) describe lo que sucesos espera de `emitir`: la entrada de hoy más `alRegistrar?: (trx, informe) => Promise<void>`. `emitir` sube el PDF antes y fuera de la transacción, y después, solo si el informe es nuevo, inserta en `informes.emitidos` y llama a `alRegistrar` con la misma `trx`; si `alRegistrar` falla, no queda fila y el error se propaga. Una emisión repetida devuelve `nuevo: false` y no llama a `alRegistrar`. El resultado trae `registradoEnTransaccion: true` cuando lo cumplió. El contrato queda escrito en `modulos/sucesos/SPEC.md` (o el documento del módulo) para que T1-143 lo copie.
- **Adaptador mientras no esté T1-143.** Una función del módulo (p. ej. `emitirConRegistro(informes, entrada, alRegistrar)`) pasa `alRegistrar` a `emitir`; si el resultado no trae `registradoEnTransaccion: true` (la versión actual de `@crm/informes`), corre `alRegistrar` en una transacción propia después, solo si `nuevo` (el comportamiento de hoy, sin pérdida). Así la tarea se integra antes que T1-143 y, cuando T1-143 esté, el camino atómico se activa sin cambiar sucesos.
- `emitirEstadoDeSituacion` audita la emisión y publica su evento (outbox) dentro de `alRegistrar`, juntos.
- Tests del módulo con un doble de `Informes` que cumple el contrato sobre la base real (inserta en una tabla de prueba o simula la fila dentro de la `trx`): si la auditoría o la publicación fallan, no queda informe registrado ni auditoría; emitir dos veces el mismo corte deja una sola auditoría y un solo evento. Y con el `@crm/informes` real (sin el contrato): sigue auditando una vez por emisión nueva, como hoy.
- `pnpm verificar` pasa.

## Fuentes

- Revisión de la PR #158 (T1-34), 2026-11-30; revisión de la PR #162.
- REQ-SUC-034; [ADR 0012](../../docs/adr/0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md) §1 (contrato fijado por el consumidor, aplicado por analogía como en T1-113 y T1-112).

## Notas

- Creada por T1-139 (2026-11-30). Depende de T1-141 porque las dos tocan `src/aplicacion/tablero.ts`.
- Invertida en la revisión de la PR #162: antes dependía de T1-143 (humana), lo que violaba T0-30 instrucción 9 y ADR 0012 (una automática no depende de una humana). Es viable porque sucesos ya recibe `Informes` por `informesDe` y puede inyectar un doble en los tests; el adaptador conserva el comportamiento actual hasta que T1-143 cumpla el contrato. Quitar el camino de respaldo del adaptador queda para una tarea posterior a T1-143.
- Hecho (T1-144, 2026-12-15). Plan: (1) tests del contrato con un doble de `Informes` sobre la base real y del respaldo con el `@crm/informes` real; (2) contrato y adaptador en `src/aplicacion/informes.ts`; (3) `emitirEstadoDeSituacion` audita y publica en `alRegistrar`; (4) SPEC y arquitectura. TDD contra PostgreSQL y MinIO reales.
- Contrato: `EmisionTransaccional` y `AlRegistrar` en `src/aplicacion/informes.ts`, escrito en `SPEC.md` («Emisión transaccional de informes») para que T1-143 lo copie. Adaptador: `emitirConRegistro(db, informes, entrada, alRegistrar)`; si el resultado no trae `registradoEnTransaccion: true` y es `nuevo`, corre `alRegistrar` en una transacción propia (lo de antes).
- Evento nuevo `sucesos.estado-de-situacion-emitido` v1 (`contratos.ts` y SPEC), publicado junto con la auditoría solo en la emisión nueva. `emitirEstadoDeSituacion` recibe un `informes` opcional (el doble de los tests); sin él usa `informesDe(deps)`, después de `exigirLinea` como antes.
- Tests en `src/aplicacion/emisionTransaccional.test.ts`: el doble registra en una tabla de prueba (`sucesos.informes_del_doble`, creada por el test en su base) y las fallas de auditoría y outbox se provocan con triggers de prueba que rechazan un corte dado. Sin migración nueva; sin cambios en `plataforma/` (el cumplimiento del contrato es de T1-143).
- Para T1-143: el tipo de `trx` del contrato es `Transaction<TablasDeSucesos>` del lado de sucesos; `plataforma/informes` puede tiparlo como `Transaction<unknown>` y la misma base lo hace válido. Con el contrato cumplido, el PDF subido queda huérfano si `alRegistrar` falla (igual que hoy si falla el registro).
- El enlace a ADR 0012 de «Fuentes» apunta a `0012-contrato-de-eventos-y-designaciones.md`; el archivo real es `0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md` (no se corrigió: fuera del cambio pedido).
- Revisión: hecha en la misma sesión siguiendo los roles de revisor (sin herramienta de subagentes disponible en esta corrida); sin hallazgos críticos ni altos.
- Correcciones de la revisión de la PR #350 (2026-12-15), cada una con su test REQ-SUC-034 en `src/aplicacion/emisionTransaccional.test.ts`, que fallaba antes:
  - El doble que cumple el contrato decide si el informe es nuevo con `insert … on conflict do nothing` dentro de la transacción (antes, un select fuera y un insert después: la emisión que perdía la carrera tiraba 23505). Test de la carrera: la primera retiene su transacción hasta que la otra espera el índice único (`pg_stat_activity`), y la perdedora devuelve `nuevo: false`, sin registrar, auditar ni publicar.
  - Test de una falla en la transacción de `emitir` después de `alRegistrar`: no queda informe, auditoría ni evento (detecta publicar en una transacción propia; mutación M5 comprobada).
  - Respaldo con el `@crm/informes` real: `emitirConRegistro` corre `alRegistrar` una sola vez por informe con la fila de `sucesos.informes_registrados` (migración 0023, con empresa, línea y `conservar_hasta`, sin borrado; la exportación del módulo la filtra como registro de la línea), y en el respaldo también con `nuevo: false`: si auditar o publicar falla después de registrar, la reemisión del mismo corte lo completa una vez. Firma nueva: `emitirConRegistro({ db, conservarHasta }, informes, entrada, alRegistrar)`. Los informes emitidos antes de 0023 se auditarían otra vez si se reemiten (no se completa desde `auditoria`, que es de otro esquema).
  - Test de que la CNRT (lee la línea, no escribe) recibe 403 al emitir, sin registrar, auditar ni publicar (detecta bajar la guarda a «leer»; mutación M7 comprobada).
- Ajustada por T1-339 (2026-12-16, revisión de la PR #350): el enlace de «Fuentes» al ADR 0012 pasa al archivo real (`0012-contrato-de-eventos-fijado-por-el-consumidor-y-designaciones.md`). Y la sugerencia de arriba para T1-143 (tipar la `trx` como `Transaction<unknown>`) no compila: Kysely es invariante en el esquema y sucesos la tipa `Transaction<TablasDeSucesos>`; hace falta `Transaction<any>` con `biome-ignore lint/suspicious/noExplicitAny`, como lo dejó escrito [T1-143](T1-143-informes-emitir-en-la-transaccion-del-llamador.md) en sus Notas.
