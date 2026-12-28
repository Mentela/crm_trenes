---
id: T1-338
titulo: Sucesos: el contrato de la emisión del estado de situación se prueba con el @crm/informes real
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-143, T1-337]
requisitos: [REQ-SUC-034]
requiere_humano: true
---

## Objetivo

Cerrar la cobertura con el `@crm/informes` real de los dos caminos de `emitirConRegistro` (`modulos/sucesos/src/aplicacion/`): T1-337 deja el respaldo (sin `alRegistrar`) probado con el real envuelto; esta tarea suma el camino del contrato de T1-144 con el real completo, una vez que T1-143 lo implemente. Pedido de la sesión de revisión sobre la PR #354, 2026-12-16, por delegación de Lorenzo.

## Criterio de aceptación

- Test nuevo en `modulos/sucesos/src/aplicacion/emisionTransaccional.test.ts`, con `REQ-SUC-034` en el título, que use el `@crm/informes` real **sin envolver** (con `alRegistrar`): si la auditoría o la publicación fallan (mismo trigger de prueba que el caso del respaldo), la emisión se rechaza y **no queda** fila en `informes.emitidos`, ni auditoría ni evento; la reemisión del mismo corte, ya sin la falla, es `nuevo: true` y audita y publica exactamente una vez.
- Otro caso del mismo describe: la emisión nueva con el real devuelve `registradoEnTransaccion: true`, y la repetida, `nuevo: false` sin volver a auditar ni publicar.
- Sin cambiar títulos ni asserts de tests existentes (los de T1-337 incluidos).
- `pnpm verificar` en verde.

## Fuentes

- Sesión de revisión, PR #354 (T1-143), 2026-12-16.
- REQ-SUC-034; contrato de T1-144 (ADR 0012).

## Notas

- Creada por la sesión principal (2026-12-16). Humana porque depende de T1-143, que es humana (una automática no depende de una humana).
- **Hecha (2026-12-25, corrida autónoma).** Plan: solo tests, en `emisionTransaccional.test.ts`; el código ya cumplía y no se cambió. Describe nuevo «con el @crm/informes real, que cumple el contrato», contra PostgreSQL y MinIO reales:
  - Un caso para la falla de la auditoría y otro para la de la publicación, sin inyectar ningún `Informes`: usan el que arma `tablero.ts`, el mismo de la aplicación. La emisión se rechaza sin dejar fila en `informes.emitidos`, auditoría ni evento; quitado el trigger, la reemisión del mismo corte es `nuevo: true` y queda una sola fila, una auditoría y un evento.
  - Un caso para la emisión nueva y la repetida. `emitirEstadoDeSituacion` no devuelve `registradoEnTransaccion`, así que se lee con `vi.spyOn` sobre el `emitir` real, que lo llama tal cual: no lo reemplaza ni cambia lo que recibe o devuelve.
  - Se separó el armado del real (`real()`) de `realSinContrato()`, para no escribirlo dos veces. Los títulos y asserts existentes no cambian.
- **Los tests muerden** (código roto a propósito, uno por vez, y deshecho): si sucesos no pasa `alRegistrar`, fallan los tres casos nuevos; si `@crm/informes` lo corre después de confirmar la fila, o se traga su error, fallan los dos de las fallas; si no devuelve la marca, falla el de la repetida; si la repetida vuelve a llamar a `alRegistrar` y además se quita la guarda de `sucesos.informes_registrados`, falla el de la repetida. Con una sola de esas dos defensas quitada no hay auditoría doble en este camino: la otra la evita.
- **Verificación local:** los 11 tests del archivo, lint, tipos, límites y trazabilidad, por separado. La corrida completa (`pnpm verificar`) no se hizo acá: queda para el CI, por indicación de la sesión principal (equipo compartido).
- **Revisión:** contra los criterios del rol `revisor-codigo`, hecha por el mismo agente que escribió los tests, porque en esa corrida no había herramienta de subagentes. Después la leyeron dos revisores en contexto limpio, uno de código y uno de seguridad, sobre `4a323b3`: encontraron solo una frase inexacta en «Por qué es sensible», corregida.
- **Sin cambiar, queda anotado:** `src/aplicacion/informes.ts`, `SPEC.md` y el título del describe del respaldo todavía hablan del `@crm/informes` «de hoy» como si no cumpliera el contrato. Corresponde actualizarlos en la tarea que quite el respaldo. Un PDF ya subido cuya emisión falla queda en el almacén sin fila (así lo define el contrato); estos tests no lo miran.
- REQ-SUC-034 ya estaba en `Estado: hecho`; no cambia.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** media
- **Qué cambió:** solo pruebas automáticas; el sistema funciona igual que antes. Ahora se prueba, con el generador de informes verdadero, que emitir el estado de situación de los sucesos de una línea es todo o nada: si falla el registro de auditoría o el aviso interno de que se emitió, el informe no queda como emitido, y al pedirlo de nuevo sale una sola vez. No cambió ninguna comprobación de las pruebas que ya existían.
- **Por qué es sensible:** el estado de situación es el informe con el que se sigue cada suceso hasta su cierre ante la gerencia de línea y la alta dirección (SO-001 IV.4.8). No es una comunicación a la autoridad: el tema 2 es el más cercano. Un informe emitido sin su auditoría no permitiría demostrar quién lo emitió; la fecha y la hora sí quedan en el informe.
- **Qué mirar:** si al emitir el informe falla el registro de auditoría, ¿está bien que la emisión se rechace entera y haya que pedirla de nuevo, en vez de entregar el informe y completar la auditoría después?
- **Si está mal:** hay que abrir una tarea que cambie cómo se emite el informe. Esta tarea no modifica datos ni informes ya emitidos, y deshacerla solo quita pruebas.
