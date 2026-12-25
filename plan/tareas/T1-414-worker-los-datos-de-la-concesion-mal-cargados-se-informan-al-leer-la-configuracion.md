---
id: T1-414
titulo: Worker: los datos de la concesión mal cargados se informan al leer la configuración
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-389]
requisitos: []
requiere_humano: true
---

## Objetivo

Desde [T1-389](T1-389-worker-prioridad-alta-pasa-los-datos-de-la-concesion-a-stc-y-trafico.md) el worker no arranca si la toma de posesión no es posterior a la firma o si hay una línea que no es de las tres. Lo rechaza `crearTareasDeTrafico`, después de leer la configuración, y el mensaje no nombra la variable. Quien despliega corrige un problema y recién entonces se entera del siguiente.

## Criterio de aceptación

- Los dos errores salen al leer la configuración, junto con los demás problemas y en un solo mensaje que nombra la variable: `CONCESION_TOMA_DE_POSESION`, `CONCESION_FIRMA_DEL_CONTRATO` o `CONCESION_LINEAS`.
- La regla es la misma que usa `crearTareasDeTrafico`: la comparación es en fecha civil argentina.
- El test de REQ-BIE-003 que admite la firma y la toma de posesión el mismo día no se toca sin explicarlo en la PR: si las dos reglas no conviven, la tarea queda `bloqueada` con el motivo.
- Con datos válidos, el worker arranca igual que antes. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.2.1 inc. 1 y 7; 5.2.2 inc. 2.

## Notas

- **Sensible:** decide si arrancan los avisos de plazos.
- Seguimiento de la PR #434.
- **Plan y resultado (2026-12-24, corrida autónoma):**
  - `apps/worker/src/configuracionDeLosModulos.ts`: nueva `leerConfiguracionDelArranque`, que lee lo mismo que `leerConfiguracionDeLosModulos` y suma los dos problemas a los demás. `principal.ts` arranca con ella.
  - La regla no se copió: `@crm/trafico/contratos` no la exporta, pero el worker ya usa `@crm/trafico/worker`, así que la lectura le pregunta a la propia `crearTareasDeTrafico`, que solo valida y arma objetos. El día de la TdP sale de `fechaCivilDeLaTomaDePosesion`, la misma conversión que usa la composición.
  - Un test con siete casos exige que leer y componer decidan lo mismo: falla si las dos reglas se separan.
  - El mensaje nombra la variable y las líneas admitidas, no el valor cargado. Si la firma o las líneas ya tienen otro problema, no se suma un segundo mensaje por lo mismo.
- **Las dos reglas conviven, sin cambiar asserts existentes:** el test de REQ-BIE-003 sigue igual, porque `leerConfiguracionDeLosModulos` admite la firma y la TdP el mismo día. El proceso, en cambio, no arranca con esos datos; eso ya pasaba desde T1-389 y ahora se informa antes. El control posterior de `crearTareasDeTrafico` sigue en su lugar.
- **Sin cumplir o fuera de alcance:** la API lee las mismas variables con su propia configuración y no se tocó. Los requisitos no cambian de estado.
- **Revisión:** en esta sesión no hubo herramienta para lanzar subagentes, así que no hay revisión independiente. Quien implementó releyó el diff contra los criterios.
- **Verificación:** en esta máquina, compartida, lint, tipos, límites y trazabilidad del repo en verde, y los tests de `apps/worker` completos (18 archivos, 164 tests). No se corrió la suite completa ni la cobertura: quedan para el CI de la PR.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** alta
- **Qué cambió:** el proceso que corre los avisos de plazos informa al leer la configuración, en un solo mensaje con los demás problemas, si la toma de posesión no es posterior a la firma del contrato o si hay una línea que no es belgrano, san-martin o urquiza. El mensaje nombra la variable. Con esos datos el proceso ya no arrancaba; lo que cambia es cuándo y cómo se informa. No cambió ningún assert de tests existentes.
- **Por qué es sensible:** decide si arranca el proceso que emite los avisos de plazos de todos los módulos (contrato 5.2.1 inc. 1 y 7; 5.2.2 inc. 2).
- **Qué mirar:** ¿puede el contrato firmarse el mismo día de la toma de posesión? Si puede, el proceso de avisos hoy no arranca con esas fechas.
- **Si está mal:** no sale ningún aviso hasta corregir la configuración y reiniciar el proceso. Si la firma y la toma de posesión pueden ser el mismo día, hay que cambiar la regla en el módulo de tráfico, y la lectura del worker la sigue sin otro cambio.
