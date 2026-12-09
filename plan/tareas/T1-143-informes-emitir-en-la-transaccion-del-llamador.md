---
id: T1-143
titulo: Informes: emitir registra, audita y publica en la transacción del llamador
etapa: 1
modulo: plataforma/informes
estado: lista
depende: [T1-144, T1-227, T1-231]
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
