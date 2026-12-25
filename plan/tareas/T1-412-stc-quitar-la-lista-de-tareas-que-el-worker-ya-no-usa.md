---
id: T1-412
titulo: STC: quitar la lista de tareas que el worker ya no usa
etapa: 1
modulo: modulos/stc
estado: hecha
depende: [T1-389]
requisitos: []
requiere_humano: true
---

## Objetivo

Desde [T1-389](T1-389-worker-prioridad-alta-pasa-los-datos-de-la-concesion-a-stc-y-trafico.md) el worker arma los avisos con `crearTareasDeStc`, que recibe los datos de la concesión. El módulo conserva la lista `tareas`, sin esos datos, y su `SPEC.md` y sus comentarios dicen que es la que corre. Si alguien la vuelve a registrar, faltan avisos.

## Criterio de aceptación

- `modulos/stc/src/worker.ts` deja de exportar `tareas` y sus comentarios no la nombran.
- `src/http/sistemas.test.ts` usa la lista: pasa a armar la tarea con `crearTareasDeStc` y conserva sus asserts. Si alguno cambia, la PR lo explica.
- `SPEC.md` (línea 22 y la tabla de archivos) dice que `apps/worker` registra lo que arma `crearTareasDeStc`.
- Ningún aviso cambia de texto, de día ni de destinatario. `pnpm verificar` en verde.

## Notas

- **Sensible** por el módulo que toca. No cambia el comportamiento.
- Seguimiento de la PR #434.
- **Plan y resultado (2026-12-25, corrida autónoma):** quitar la lista, armar los tests con `crearTareasDeStc` y corregir `SPEC.md`. La función auxiliar que compartían la lista y `crearTareasDeStc` quedaba con un solo uso, así que su contenido pasó adentro de `crearTareasDeStc`, con el mismo nombre de tarea, horario, zona horaria y orden de llamadas.
- **Quién usaba la lista:** búsqueda de `stc/worker` y `stc/src/worker` en todo el repo, antes de quitarla. Fuera del módulo solo importan esa entrada `apps/worker/src/registro.ts` (`crearTareasDeStc` y `suscriptores`) y `apps/api/src/avisosDeStc.test.ts` (`crearTareasDeStc`). La lista la usaban solo dos tests del módulo: `src/http/sistemas.test.ts` y `src/http/plugin.test.ts`; este último no lo nombraba la tarea.
- **Tests existentes que cambiaron:**
  - `sistemas.test.ts`: la tarea se arma con `crearTareasDeStc`, con las tres líneas y la TdP a un año para que ninguna línea llegue a sus umbrales. Los asserts son los mismos.
  - `plugin.test.ts`: el assert del nombre, el horario y la zona horaria conserva sus valores y ahora se aplica a `crearTareasDeStc`. Cambió un assert: exigía que `crearTareasDeStc` y la lista tuvieran el mismo nombre y horario; sin la lista, exige que `crearTareasDeStc` dé ese mismo nombre y horario con otra concesión, otro reloj y otro calendario. El assert de la TdP mal escrita no cambió.
- No hay un `it` nuevo: no hay comportamiento nuevo. Que nadie vuelva a importar la lista lo controla `pnpm typecheck`.
- **Sin cumplir o fuera de alcance:** `docs/arquitectura.md` (párrafo «Tarea programada de un módulo, idempotente») todavía dice que `modulos/stc/src/worker.ts` exporta la tarea en `tareas`. No se corrigió porque esta tarea solo puede agregar líneas ahí; queda para otra tarea.
- **Revisión:** dos revisores en contexto limpio, de código y de seguridad, sobre 1464b1d. Encontraron un solo problema, de gravedad baja: el calendario «distinto» del test era el mismo que se usa por omisión. Se cambió por el bancario; esa corrección no la miró otro revisor.
- **Verificación:** lint, tipos, límites y trazabilidad en verde. Tests: `modulos/stc` completo, `composicion`, `stcYTrafico` y `avisosDeLaConcesion` de `apps/worker` y `avisosDeStc` de `apps/api`, 173 de 173. La corrida completa con cobertura no se hizo en esta máquina, compartida con otros agentes: queda a cargo del CI de la PR.

## Para la revisión final

- **Tema:** 5. STC y sistema de tráfico
- **Prioridad:** alta
- **Qué cambió:** se quitó del módulo STC una versión vieja de la tarea de avisos, que no conocía los datos de la concesión y que el proceso de avisos ya no usaba. No cambia ningún aviso: ni el texto, ni el día, ni el destinatario; la tarea sigue corriendo a las 6:17, hora argentina.
  Cambió un test existente, `modulos/stc/src/http/plugin.test.ts`: antes exigía que la versión vieja y la que se usa tuvieran el mismo nombre y horario; ahora exige que la única que queda tenga el mismo nombre y horario con cualquiera de dos concesiones de ejemplo. El nombre y el horario exactos se siguen exigiendo, con los mismos valores. En `modulos/stc/src/http/sistemas.test.ts` cambió cómo se arma la tarea, no lo que se exige.
- **Por qué es sensible:** es el módulo del STC, y esa tarea emite los avisos de la licencia por vencer, la vencida y la línea sin un sistema que pueda operar (contrato 5.2.1 inc. 7 y 7.7.2).
- **Qué mirar:** ¿está bien que quede una sola versión de la tarea, la que avisa las tres cosas, y que ya no se pueda usar la que avisaba solo a 90 y 30 días del vencimiento?
- **Si está mal:** podrían dejar de salir los avisos diarios del STC. Se vuelve atrás revirtiendo esta PR: no toca la base ni los avisos ya emitidos.
