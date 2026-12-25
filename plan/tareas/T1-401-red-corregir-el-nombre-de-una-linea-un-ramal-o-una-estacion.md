---
id: T1-401
titulo: Red: corregir el nombre de una línea, un ramal o una estación
etapa: 1
modulo: plataforma/red
estado: hecha
depende: [T1-378]
requisitos: [REQ-RED-001]
requiere_humano: true
---

## Objetivo

[T1-378](T1-378-red-crm-app-escribe-en-la-red-lo-que-piden-las-rutas-de-red-ferroviaria.md) le dio a la aplicación permiso para cargar la red, pero no para corregir un nombre mal escrito: la base no lo permite. [T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md) lo necesita para la corrección de atributos.

## Criterio de aceptación

- Una función de `@crm/red` corrige el nombre de una línea, un ramal o una estación, con motivo obligatorio, y audita el valor anterior, el nuevo y el motivo en la misma transacción.
- `crm_app` recibe `UPDATE` solo sobre la columna del nombre de esas tres tablas. Un test con `crm_app` comprueba que cambiar cualquier otra columna, el código incluido, sigue dando 42501.
- El código no cambia nunca: es la identidad con la que la nombran los demás módulos.
- `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; REQ-RED-001 ([plan/requisitos/RED.md](../requisitos/RED.md)).

## Notas

- **Sensible:** amplía los permisos de la aplicación sobre la red de la concesión. Seguimiento de la PR #423.
- **Plan (2026-12-24).** 1) Tests en rojo: `plataforma/red/src/correccion.test.ts` (la función, como `crm_app` y con el `auditar` real) y `permisos.test.ts`. 2) Migración `0005-app-corrige-nombres.sql` y `corregirNombre` en `src/escritura.ts`. 3) Verde, `SPEC.md`, revisión.
- **Hecho.** `corregirNombre(trx, { de, id, nombre, motivo, actor }, auditar)` corrige el nombre, exige el motivo (422) y audita el anterior, el nuevo y el motivo en la misma transacción. Repetir la corrección o usar un nombre ocupado da 409. `crm_app` recibe UPDATE solo de `nombre` en `lineas`, `ramales` y `estaciones`. Cómo usarla: `plataforma/red/SPEC.md`, que es nuevo.
- **Cómo audita.** El ADR 0009 §1 deja a `plataforma/red` sin auditoría propia y `escritura.test.ts` fija que no dependa de `@crm/auditoria`. Por eso la función recibe `auditar` del caso de uso y la llama ella, igual que `@crm/informes` con `AlRegistrarInforme`: sin ese argumento no corrige. `@crm/auditoria` se suma solo en `devDependencies`, para los tests (cambia `pnpm-lock.yaml`).
- **Asserts que cambian en `permisos.test.ts`, uno por uno:**
  - «update en `<tabla>`» (42501) para `lineas`, `ramales` y `estaciones`: probaba la columna `nombre`; ahora prueba `codigo`, `linea` y `ramal`. Un test nuevo prueba todas las columnas de esas tres tablas que no son el nombre, solas y junto con él.
  - Catálogo, esas tres tablas: `update_columna` pasa de falso a verdadero.
  - Lista cerrada de columnas que `crm_app` puede cambiar: eran las tres `vigente_hasta`; se suman `lineas.nombre`, `ramales.nombre` y `estaciones.nombre`.
- **Para T1-379:** el nombre no guarda versiones, así que una lectura a una fecha anterior a la corrección ya devuelve el nombre corregido; el anterior está en la auditoría. La función no controla el rol ni el alcance y no publica eventos: eso va en la ruta y su caso de uso.
- **Límite conocido.** La base no obliga a auditar: un `update` del nombre hecho por fuera de `corregirNombre` con la credencial `crm_app` no dejaría registro. `crm_worker` hereda el permiso (ADR 0018).
- **Revisión.** La sesión no tenía herramienta de subagentes: los roles `revisor-codigo` y `revisor-seguridad` se aplicaron en el mismo contexto, no en uno limpio. Un hallazgo, corregido con su test: un id de estación con ceros adelante se auditaba con un recurso distinto del guardado.
- **Actualización (2026-12-24):** la revisión independiente se hizo después, sobre `f27638b`: código y seguridad en contexto limpio, sin hallazgos, más la sesión de revisión.
- **Verificación.** Lint, tipos, límites y trazabilidad en verde. En la corrida completa de tests fallaron 40 archivos de 513: PostgreSQL y MinIO, compartidos con otros agentes, se reiniciaron en el medio. Repetidos esos 40, pasaron 39. El otro, `modulos/sucesos/src/web/TableroDeSucesos.test.tsx` («vuelve a leer el tablero solo cada tanto»), falló dos veces con la máquina cargada y pasó tres de tres solo: refresca cada 30 ms y a veces ya leyó la segunda página cuando mira la primera. Es de otro módulo y no se tocó: pide una tarea propia. No hubo una corrida completa en verde de punta a punta en esta sesión; la hace CI.

## Para la revisión final

- **Tema:** 8. Identidad y permisos de la base
- **Prioridad:** alta
- **Qué cambió:** la credencial con que atiende la aplicación ahora puede cambiar el nombre de una línea, un ramal o una estación ya cargados. No puede cambiar su código ni ninguna otra columna de esas tres tablas. La función que lo hace exige un motivo y deja en la auditoría el nombre anterior, el nuevo y el motivo. El worker hereda el permiso.
  En `plataforma/red/src/permisos.test.ts` se exigía que la aplicación no pudiera cambiar ninguna columna de esas tres tablas; ahora se exige que pueda cambiar solo el nombre. El caso de cambio rechazado de cada una probaba el nombre y ahora prueba las demás columnas.
- **Por qué es sensible:** el nombre es lo que se lee en el inventario de la concesión. Hasta ahora la base impedía que la aplicación lo cambiara; desde ahora, quién puede hacerlo lo controla solo la ruta de T1-379.
- **Qué mirar:** ¿se acepta que un nombre corregido reemplace al anterior también en las consultas a fechas pasadas, y que el anterior quede solo en la auditoría?
- **Si está mal:** los informes de una fecha pasada mostrarían un nombre que ese día no figuraba. El nombre anterior se recupera de la auditoría y se vuelve a poner con otra corrección. El permiso se retira con una migración; ninguna ruta lo usa al integrar esta tarea.
