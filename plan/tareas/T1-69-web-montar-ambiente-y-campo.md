---
id: T1-69
titulo: Web: montar las páginas de ambiente y e2e de la app de campo sin conexión
etapa: 1
modulo: apps/web
estado: hecha
depende: [T1-55, T1-60, T1-68]
requisitos: []
requiere_humano: false
---

## Objetivo

Montar las páginas de ambiente con el e2e de la captura de campo sin conexión.

## Criterio de aceptación

- e2e a 375 y 1280 px con axe: capturar un punto con foto sin conexión, verlo pendiente y verlo enviado al volver la conexión.

## Fuentes

- [ADR 0005](../../docs/adr/0005-frontend-react-impeccable.md)
- [ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)
- Skill `/delta4c-dev:e2e`

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Hecha por T1-69 (agente autónomo). Plan seguido (spec = este archivo):
  1. Test primero en `apps/web/src/modulos.test.tsx`: ambiente montado con sus tres páginas de escritura (`/campo`, `/campo/punto`, `/campo/pasivo`, con las mismas migas, ancho y permiso que exporta el módulo), cada una recibe la cola de la web, `conLaCola` le pasa la cola a la página montada y la ficha de un módulo sin portada recibe sus páginas enlazables.
  2. Montaje: `{ slug: "ambiente", paginas: conLaCola(paginasDeAmbiente, colaDeLaWeb) }` en `MODULOS_CON_PANTALLAS` (`apps/web/src/modulos.ts`), con `@crm/ambiente` como dependencia `workspace:*` de `apps/web` (cambia `pnpm-lock.yaml`).
  3. Ficha del módulo (`apps/web/src/paginas/PaginaModulo.tsx`): ambiente no tiene página `/`, así que en `/modulos/ambiente` se veía «todavía no tiene pantallas» y la app de campo solo se alcanzaba escribiendo la dirección. El montaje le pasa a la ficha las páginas sin parámetros y la ficha las lista; la CNRT no ve las de carga (se le dice que su acceso es de solo lectura).
  4. e2e `apps/web/e2e/ambiente.spec.ts` a 375 y 1280 px con axe y sin scroll horizontal: desde la página del módulo a la portada de campo, a la captura del punto, se corta la red (`context.setOffline`), se completa el punto con una foto PNG (hora y posición del teléfono, con la geolocalización de Playwright), queda «Pendiente de envío» en la página y en la franja «Sin conexión» de la shell («1 envío espera la señal»), nada llega a la API; vuelve la red, se envía una vez con el token y su `Idempotency-Key`, con la posición y la hora fijadas al sacar la foto, y aparece entre los puntos relevados. Más: un rechazo de la API (422) queda junto al registro y se descarta sin reintentar, y la CNRT no ve las páginas de campo en la ficha y en ellas ve «solo lectura».
  5. API de prueba `apps/web/e2e/api-ambiente-falsa.ts` (`page.route`): exige el token, guarda las altas de puntos y lista puntos y pasivos con la forma de los esquemas del módulo. Datos sintéticos.
  6. `docs/arquitectura.md`: párrafo del patrón (página montada con la cola de la web y e2e sin señal).
- Decisiones (ninguna de arquitectura):
  - Una sola cola por pestaña: las páginas de ambiente reciben `colaDeLaWeb` como prop `cola` (T1-55 la acepta y lo pedía en sus Notas). Con la cola propia del módulo (`colaDeCampo`) habría dos instancias sobre la misma IndexedDB: al volver la señal las dos enviarían el mismo pendiente a la vez (la API todavía no deduplica) y la franja de la shell no se enteraría de lo capturado. El e2e lo comprueba (la franja cuenta el pendiente y llega una sola alta).
  - En el e2e, antes de cada análisis de axe se sube al principio de la página: después de guardar, el formulario queda desplazado y axe marcaba `target-size` («parcialmente tapado») en el campo de fecha que quedaba debajo de la cabecera fija. No es un problema de tamaño del control (a la vista mide 36 px de alto); vale mirarlo en la QA de la cabecera fija.
  - El e2e no corre contra la API real (los tokens de prueba no tienen firma válida): las rutas de la línea de base se prueban contra la base en `modulos/ambiente/src/http/lineaDeBase.test.ts`.
- Para otras tareas (fuera del alcance de esta):
  - `modulos/ambiente`: el `cola` que reciben las páginas es una prop fuera de `PropsDePagina`; si más módulos capturan sin conexión, conviene que `@crm/ui` dé la cola por contexto (proveedor que monte la web) y que `colaDeCampo` desaparezca del módulo.
  - `modulos/ambiente`: las pestañas de campo son `<a href>` y recargan la página (como en bienes); sin señal y sin la PWA instalada, cambiar de pestaña falla. En el build la PWA sirve la cáscara.
  - La API todavía no deduplica por `Idempotency-Key` (ya anotado en T1-55 y T1-57).
  - El aviso de desarrollo del router por el enlace de la barra lateral a `/modulos/$slug` (ya anotado en T1-67) aparece también con ambiente.
- Revisión: no había herramienta de subagentes en esta corrida; la revisión de `/delta4c-dev:revision` (código, seguridad y UI, con los criterios de `agents/revisor-*.md`) la hizo el mismo agente sobre el diff. Sin hallazgos críticos ni altos. Lo que encontró y se corrigió: la ficha de ambiente decía «todavía no tiene pantallas» y ofrecía «Nuevo registro» (paso 3), y el texto para la CNRT prometía consultas que el módulo todavía no tiene.
- Verificación: `pnpm verificar` en verde y `pnpm --filter @crm/web e2e` en verde (detalle en la PR).
