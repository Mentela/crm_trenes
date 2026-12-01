---
id: T1-66
titulo: Web: e2e del journey de sucesos, del aviso a la normalización, el expediente, el tablero y el parte
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-37, T1-38, T1-39, T1-40, T1-65]
requisitos: []
requiere_humano: false
---

## Objetivo

Ampliar el e2e de sucesos con el resto de sus pantallas, ya montadas por el descriptor del módulo.

## Criterio de aceptación

- e2e a 375 y 1280 px con axe: aviso → detalle → inicio de trabajos y normalización → expediente con documentos y evidencias → tablero con sus relojes → parte del día.
- Monta las páginas de sucesos completas: `apps/web/src/modulos.ts` importa `paginasDelModulo` de `@crm/sucesos/web` en lugar de `paginas` (que hoy solo tiene `/nuevo`, así que el detalle `/$id` de T1-37 y las páginas que sumen T1-38, T1-39 y T1-40 quedan fuera), y el test `apps/web/src/modulos.test.tsx` («monta las páginas de sucesos bajo /modulos/sucesos…») fija el inventario nuevo (ruta, miga, ancho y permiso de cada página) y compara con `paginasDelModulo`.

## Fuentes

- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ampliada por T1-139 (2026-11-30): el criterio de montar `paginasDelModulo` sale de la revisión de la PR #161 (T1-37).
- Hecha por el agente autónomo (2026-12-01). Plan seguido: (1) fijar en `modulos.test.tsx` el inventario nuevo contra `paginasDelModulo` (rojo); (2) montar `paginasDelModulo` en `apps/web/src/modulos.ts` (verde); (3) ampliar la API de prueba `apps/web/e2e/api-sucesos-falsa.ts` con las lecturas del detalle, el expediente, el tablero, los indicadores y el parte, con estado y hora fija; (4) escribir el journey en `apps/web/e2e/sucesos.spec.ts`; (5) adaptar los e2e que daban por hecha la ficha genérica en `/modulos/sucesos`.
- Montaje: `/modulos/sucesos` pasa a ser el tablero (portada del módulo); se montan también `/$id`, `/$id/expediente`, `/parte-diario`, `/registro-semestral` y `/plan-de-respuesta`. Solo `/nuevo` es de escritura.
- e2e nuevo «journey de un suceso» (375 y 1280 px, axe y sin scroll horizontal en cada pantalla): tablero vacío → aviso con los once, registrado e informado → detalle con los tres relojes y sin normalizar → inicio de los trabajos y normalización con boletín de precaución (los carga el test con métodos de la API falsa que respetan las reglas de `aplicacion/normalizacion.ts`: solo informado, con daños en la vía exige boletín) → expediente con el informe sectorial firmado, la evidencia y la verificación de huellas → tablero con los relojes cumplidos y en curso → parte del día con la novedad normalizada, las dos ampliaciones y sin cortes. Hora fija con `page.clock.setFixedTime` y `api.ahora`.
- e2e ajustados porque la portada cambió (de la ficha genérica al tablero), sin aflojar asserts: el journey del aviso entra por «Registrar un aviso» del tablero vacío; el de la CNRT ve el tablero sin esa acción; `acceso.spec.ts` espera el título «Tablero de sucesos»; `comandos.spec.ts` espera que llegue el tablero antes de abrir el menú (como ya hace con la tira del ramal desde T1-63).
- Verificación: `pnpm verificar` en verde (362 archivos, 3459 tests) y `pnpm --filter @crm/web e2e` completo en verde.
- Pendientes fuera del alcance (módulo `sucesos`, otra tarea): el comentario de `modulos/sucesos/src/web/index.ts` todavía dice que la web monta `paginas`, y ese export quedó sin uso en la web; la navegación entre pantallas tiene huecos: el resultado del aviso no enlaza al detalle, el detalle no enlaza al expediente y el tablero no enlaza al parte diario, al registro semestral ni al plan de respuesta (hoy se llega por URL, o al detalle desde el tablero y el parte). Con el tablero de portada, la ficha genérica que listaba esas páginas ya no se ve.
- Revisión: el plugin no estaba registrado y la sesión no tenía herramienta para lanzar subagentes; la revisión de código y de UI se hizo siguiendo los roles de `agents/revisor-codigo.md` y `agents/revisor-ui.md` sobre el diff, sin hallazgos críticos ni altos.
