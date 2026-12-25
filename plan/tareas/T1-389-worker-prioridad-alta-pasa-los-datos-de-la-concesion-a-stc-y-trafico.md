---
id: T1-389
titulo: Worker: prioridad alta: pasa los datos de la concesión a los relojes de STC y tráfico
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-387, T1-388]
requisitos: [REQ-STC-002, REQ-TRA-002]
requiere_humano: true
---

## Objetivo

Los relojes de T1-387 y T1-388 necesitan la firma del contrato, la TdP y las líneas de la concesión. El worker ya las lee (`src/configuracionDeLosModulos.ts`), pero registra las tareas de los dos módulos sin pasárselas.

## Criterio de aceptación

- `src/registro.ts` arma las tareas de STC y de tráfico con los datos de la concesión.
- Test de integración con el worker real y como `crm_worker`: una licencia vencida, una línea con el simulador a 30 días de la TdP y una línea sin decisión de tráfico dejan cada una su aviso. Una segunda corrida el mismo día no suma ninguno.
- El día de la TdP se calcula en hora argentina a partir de `CONCESION_TOMA_DE_POSESION`. Test con un instante que cae en otro día en UTC.
- No cambian los nombres ni los horarios de las dos tareas. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; ADR 0009 §2.

## Notas

- **Sensible, prioridad alta:** pone en marcha los avisos de STC y tráfico.
- **Plan y resultado (2026-12-24, corrida autónoma):**
  - `apps/worker/src/registro.ts`: STC usa `crearTareasDeStc` y tráfico `crearTareasDeTrafico`, las dos con el mismo objeto (empresa, líneas, firma, día de la TdP y reloj). No se pasa calendario: las dos usan por omisión los días hábiles administrativos de `@crm/plazos`.
  - `apps/worker/src/composicion.ts`: el día de la TdP sale de `CONCESION_TOMA_DE_POSESION` con `fechaCivilDeLaTomaDePosesion`, la misma conversión que ya usaba la red. `componerModulos` acepta un `reloj` opcional, que solo usan los tests; `principal.ts` no lo pasa y corre con el del sistema.
  - `apps/worker/src/avisosDeLaConcesion.test.ts`: los criterios 2 y 3, con el worker real como `crm_worker`. El reloj es fijo y los datos se cargan antes de arrancar, así que el resultado no cambia si el cron real corre durante el test.
  - `apps/worker/src/composicion.test.ts`: nombres y horarios de las dos tareas, y la configuración que no sirve.
- **Test existente que cambió de preparación, sin tocar ningún assert:** `stcYTrafico.test.ts` configura ahora una concesión de otra empresa, firmada hoy y con la TdP a un año. Con la concesión de ejemplo, las decisiones que siembra pasarían a contar con las fechas de la configuración y no con las propias, que es lo que ese test prueba.
- **El worker entero no arranca** si, en hora argentina, la TdP no es posterior a la firma, o si `CONCESION_LINEAS` tiene una línea que no es belgrano, san-martin o urquiza: lo rechaza `crearTareasDeTrafico` y el mensaje dice cuál es el dato (sin nombrar la variable). Hasta ahora esos dos casos arrancaban. `configuracionDeLosModulos.ts` los sigue aceptando al leer, porque un test de REQ-BIE-003 exige que la firma y la TdP puedan ser el mismo día; unificar las dos reglas es otra tarea.
- **Sin cumplir o fuera de alcance:**
  - REQ-STC-002 y REQ-TRA-002 siguen `en-curso`: ninguna persona ve todavía los avisos. Los pasa a `hecho` [T1-390](T1-390-web-prioridad-alta-los-avisos-de-stc-y-trafico-le-llegan-a-una-persona.md).
  - `modulos/stc` y `modulos/trafico` conservan la lista `tareas`, que ya no usa el worker, y sus `SPEC.md` y comentarios dicen que se usa hasta T1-389. Se limpian en una tarea de cada módulo.
  - Los feriados puente y los asuetos no están cargados en el calendario: esos días avisa igual.
- **Revisión:** en esta sesión no hubo herramienta para lanzar subagentes, así que no hay revisión independiente. Quien implementó releyó el diff contra los criterios. Falta la revisión en contexto limpio antes de integrar.
- **Actualización (2026-12-24):** la revisión independiente se hizo después, sobre `a421c56`: código y seguridad en contexto limpio, más la sesión de revisión. Los seguimientos son [T1-412](T1-412-stc-quitar-la-lista-de-tareas-que-el-worker-ya-no-usa.md), [T1-413](T1-413-trafico-quitar-la-lista-de-tareas-que-el-worker-ya-no-usa.md) y [T1-414](T1-414-worker-los-datos-de-la-concesion-mal-cargados-se-informan-al-leer-la-configuracion.md).
- Los tests nuevos se escribieron antes que el código. El de nombres y horarios ya pasaba, porque fija lo que no tenía que cambiar.
- **Verificación:** lint, tipos, límites y trazabilidad en verde. La corrida completa de tests, con la máquina compartida con otros agentes, dio 6397 de 6406: fallaron 8 de `apps/datos-de-prueba/src/cargarConRed.test.ts` y 1 de `modulos/sucesos/src/web/TableroDeSucesos.test.tsx`, archivos que esta tarea no toca. Repetidos aparte, los dos archivos completos pasaron (181 de 181). No hubo una corrida completa en verde en esta máquina, y por eso tampoco se evaluaron los umbrales de cobertura; el control es el CI de la PR.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** el proceso que corre los avisos diarios ahora conoce la firma del contrato, la toma de posesión y las líneas de la concesión. Con eso avisa la licencia del STC vencida, la línea que llega a la toma de posesión sin un STC que pueda operar y la línea que no cargó su decisión del sistema de tráfico. En la decisión de tráfico de la concesionaria mandan las fechas de la configuración, no las que se cargaron con la decisión.
  Los horarios no cambiaron: 6:17 para STC y 6:23 para tráfico, hora argentina. No cambió ningún assert de tests existentes.
- **Por qué es sensible:** pone en marcha los avisos de plazos con consecuencias contractuales (contrato 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2). Además, con una toma de posesión que no es posterior a la firma, o con una línea que no es de las tres, el proceso no arranca y se detienen también los avisos de los demás módulos.
- **Qué mirar:** ¿las fechas de firma y de toma de posesión y las líneas configuradas en producción son las del contrato firmado? ¿Está bien que, con esos datos mal cargados, el proceso no arranque en lugar de seguir con los otros avisos?
- **Si está mal:** los avisos salen en días equivocados o para líneas que no corresponden, y los ya emitidos no se borran. Se corrige la configuración y se reinicia el proceso; los avisos siguientes salen con las fechas nuevas.
