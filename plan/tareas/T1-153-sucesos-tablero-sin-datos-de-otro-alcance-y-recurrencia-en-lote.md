---
id: T1-153
titulo: Sucesos: tablero sin datos de otro alcance, Ver más con reintento, foco al cargar y recurrencia en lote
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-38, T1-142, T1-156]
requisitos: []
requiere_humano: true
---

## Objetivo

Cerrar lo que encontró la revisión de la PR #163 (T1-38, pantalla del tablero de relojes). Al cambiar de línea o ramal, el tablero sigue mostrando la línea anterior como si fuera la elegida; «Ver más» falla en silencio; el foco no acompaña a lo que se carga; cada tarjeta pide su recurrencia aparte; y la región de estado aparece y desaparece, así que los lectores de pantalla no siempre la anuncian.

## Criterio de aceptación

Pantalla (`src/web/TableroDeSucesos.tsx`, `src/web/tablero.ts`, `src/web/sucesos.css`):

- **Cambio de alcance.** Con `placeholderData: keepPreviousData` el tablero muestra la página del alcance anterior mientras carga la nueva. Se elige una y se escribe en Notas: (a) mientras `isPlaceholderData` sea verdadero, la lista lleva `aria-busy="true"`, se atenúa y muestra la marca «Actualizando…» con el alcance nuevo, y ningún dato se rotula con la línea elegida hasta que llega; o (b) `keepPreviousData` se limita al cambio de escenario de peaje (la clave de la consulta compara el alcance: si cambia la línea o el ramal, se vacía y se ve el estado de carga). Test: al cambiar de Belgrano a San Martín, nunca hay un suceso de Belgrano bajo el título de San Martín sin la marca de actualización.
- **«Ver más» que falla.** Si falla la página siguiente (`isFetchNextPageError`), se muestra un aviso con el error y un botón «Reintentar» que vuelve a pedir esa página; lo ya cargado se conserva. Test.
- **Foco al cargar más.** Al llegar la página siguiente, el foco va al primer suceso nuevo (con `tabIndex={-1}` si hace falta), y no se queda en un botón que desaparece. Test.
- **Refresco periódico solo de la primera página.** El `refetchInterval` no vuelve a pedir todas las páginas cargadas: la consulta infinita no lleva `refetchInterval`, y una **consulta aparte** (`useQuery`, con su propia clave) pide solo la primera página cada intervalo y actualiza la cabecera y los relojes de esa página; lo demás queda hasta que el usuario lo pida. No se usan `refetchPage` ni `maxPages`: en TanStack Query v5 `refetchPage` ya no existe y `maxPages` limita cuántas páginas se guardan, no cuáles se refrescan. Test con un servidor de prueba que cuenta las llamadas: con tres páginas cargadas, cada intervalo pide una sola.
- **Región de estado siempre montada.** La región `role="status"` (hoy `sucesos-tablero__desactualizado`, que se monta solo cuando hay algo que decir) queda siempre en el DOM, vacía cuando no hay novedad, para que el anuncio llegue. Test.
- **Insignia y cinta coinciden.** Cada `RelojDePlazo` del tablero recibe el `avisoDesde` de la API (T1-156), así la insignia (`estadoDelReloj`) y la cinta dicen el mismo estado. Test con un reloj entre el inicio del aviso de la API y la fracción fija de `plataforma/ui`.

API (`src/aplicacion/tablero.ts`, `src/http/tablero.ts`, `src/http/esquemasDelTablero.ts`):

- **Recurrencia en lote.** `GET /sucesos/tablero` devuelve, por suceso de la página, un resumen de la recurrencia (`recurrente`, cantidad de antecedentes y `truncado`, con el criterio de T1-142), calculado para toda la página con un número fijo de consultas (no una por suceso), filtrado por el alcance del usuario con `condicionDe(usuario, "leer", "s", { ramal: true })` (`src/aplicacion/comun.ts`), como las demás consultas del módulo y `GET /sucesos/:id/recurrencia` (T1-142), y la web deja de pedir `GET /sucesos/:id/recurrencia` por tarjeta (`rutaDeRecurrencia` queda para el detalle). OpenAPI y `SPEC.md` actualizados. Test: el resultado de cada suceso coincide con el de `GET /sucesos/:id/recurrencia`, y la cantidad de consultas no crece con el tamaño de la página; un usuario restringido a una línea y un ramal no ve contados antecedentes de otra línea, otro ramal ni otra empresa (ni en la cantidad, ni en `recurrente`).
- `pnpm verificar` y el e2e de sucesos pasan.

## Fuentes

- Revisión de la PR #163 (T1-38), 2026-12-01.
- REQ-SUC-035; SO-PE-001 V.2.1 y V.3.3.7; WCAG 2.2: 2.4.3 (orden del foco), 4.1.3 (mensajes de estado); TanStack Query v5 (`isPlaceholderData`, `isFetchNextPageError`).

## Notas

- Ajustada por T1-150 (2026-12-01, revisión de la PR #171): la recurrencia en lote filtra por el alcance del usuario, con test; el refresco de la primera página va en una consulta aparte (sin `refetchPage` ni `maxPages`).
- Creada por T1-150 (2026-12-01). Depende de T1-142 (cambia el criterio y el límite de la recurrencia, en el mismo módulo) y de T1-156 (`avisoDesde` en `RelojDePlazo`).
- **Ajuste de la revisión de la PR #265 sobre 5d9c5c5 (2026-12-10), por delegación de Lorenzo:** pasa a `requiere_humano: true`. Depende de T1-142 por el criterio y el límite de la recurrencia, y T1-142 pasó a humana (su plazo del registro semestral en días hábiles cambia `expect` existentes). Por la instrucción 9 de T0-30 y el ADR 0012 (consecuencias), ninguna automática depende de una humana. Alternativa que no se tomó, para quien revise: separar de T1-142 el plazo del registro en una tarea humana aparte y dejar T1-142 (recurrencia, fila al corte y parte) y esta automáticas; la revisión pidió que T1-142 entera pase a humana.
- **Ajuste de la revisión de la PR #265 sobre 0810d8b (2026-12-10), por delegación de Lorenzo:** el plazo del registro semestral salió de T1-142 a T1-275 (humana: la primera mitad de la alternativa de la nota anterior) y la revisión pidió volver esta automática si T1-142, sin el plazo, ya no cambiaba `expect` existentes. Los sigue cambiando (la recurrencia por distancia real y el reemplazo de `kilometro` por `toleranciaKm`: `src/dominio/recurrencia.test.ts`, `src/http/indicadores.test.ts` y `src/web/tablero.test.ts`, ver la nota de T1-142), así que T1-142 sigue humana y esta también (instrucción 9 de T0-30). No depende de T1-275.

**Plan y resultado (2026-12-23)**

- **Cambio de alcance: opción (b).** `keepPreviousData` queda solo para el cambio de escenario de peaje (la clave se compara por línea y ramal): al elegir otra línea o ramal, la lista se vacía y se ve «Cargando el tablero…». Es la que hace imposible mostrar un suceso bajo el nombre de otra línea. Mientras cambia el escenario, la región de estado dice «Actualizando con el escenario elegido…».
- **«Ver más» que falla:** aviso con el error y «Reintentar» (sin él si es 401 o 403); lo cargado queda. El error se guarda en el componente porque el refresco de la primera página lo borraría de la consulta.
- **Foco:** con «Ver más» va al primer suceso nuevo; si falla, a «Reintentar». Con «Actualizar la lista» va al primer suceso; si falla, sigue en el botón, que usa `BotonOcupable` (pasó de `AvisoNuevo.tsx` a `comun.tsx`, sin cambios para el alta). Si la persona ya siguió por otro lado, no se toca.
- **Refresco:** una `useQuery` aparte pide solo la primera página cada intervalo. Los sucesos que esa página corre hacia abajo siguen a la vista. Con más de una página cargada, la bajada dice que se actualizan solos los primeros sucesos (los de la primera página) y siempre está «Actualizar la lista», que vuelve a pedir todas. Si además cambia qué sucesos trae la primera, puede faltar alguno que cambió de lugar: la región de estado lo dice y la cuenta pasa a «a la vista (puede haber más)»; «(hay más)» queda solo para cuando hay página siguiente. Eso no lo pedía el criterio; sin eso, un suceso abierto podía salir de la vista sin aviso. Si falla la primera lectura no hay páginas que repetir: la consulta infinita se vuelve a pedir sola cada intervalo, al volver a la ventana o al recuperar la conexión, hasta que llega. Al volver a la ventana también se refresca solo la primera.
- **Región de estado** siempre montada, la misma en carga, error y lista. **Insignia y cinta** usan el `avisoDesde` de la API.
- **Recurrencia en lote:** `recurrencia` en cada suceso de `GET /sucesos/tablero` (`resumenesDeRecurrencia` de `src/aplicacion/indicadores.ts`). La ruta de un suceso y el tablero usan la misma función (`recurrenciasDe`), con el alcance adentro. La web ya no pide `GET /sucesos/:id/recurrencia`; `rutaDeRecurrencia` queda sin uso hasta que el detalle la muestre.
- **Se corrigió de paso:** en 375 px la insignia de la recurrencia ensanchaba la página 100 px (medido con Playwright); ahora parte en renglones. La descripción OpenAPI de la recurrencia todavía decía «mismo km entero» (T1-142 lo había cambiado a 100 m).
- **Criterio que queda sin cumplir: la cantidad fija de consultas.** Se hace una consulta al puerto de red por cada paso a nivel distinto, en serie. Las consultas propias de sucesos son fijas (cuatro para la página, con test), pero los pasos a nivel los da `ConsultasDeRed.pasosANivelCercanos`, que contesta de a una ubicación. Se le pide uno por cada ramal, km y fecha distintos, solo de los sucesos en un paso a nivel con otro visible anterior a 200 m o menos: en el peor caso crece con la página. Para que sea fija hace falta un método opcional en lote en el puerto (ADR 0009 §2), que es de `modulos/red-ferroviaria`: queda para una tarea que crea la próxima PR de plan (acá no se crea el archivo). En sucesos se cambia después un solo lugar (`recurrenciasDe`).
- **Tests existentes:** ningún `expect` de los que ya estaban en `desarrollo` cambió ni se quitó. Uno propio de esta tarea sí, en las correcciones de la revisión: «si cambia qué sucesos trae la primera página…» esperaba que «Actualizar la lista» desapareciera al terminar, y ahora, con dos páginas, tiene que quedar. En `src/web/TableroDeSucesos.test.tsx` los datos de prueba de la recurrencia pasaron de la ruta por suceso al tablero, y el test «marca el suceso recurrente…» usa el km 12 en el suceso (antes venía en la respuesta de esa ruta).
- **Fuera de alcance, para otras tareas:** (1) la API falsa de los e2e (`apps/web/e2e/api-sucesos-falsa.ts`) no manda `recurrencia`, así que ahí el tablero dice «Recurrencia sin datos», y no hay un journey permanente de «Ver más»: se probó a 375 y 1280 px con un test temporal de Playwright (falla, reintento, foco, axe y sin scroll horizontal), que no se subió. (2) `escenarioPorOmision` no encuentra el tope de San Martín: los escenarios usan `san_martin` y los sucesos `san-martin`, así que sin escenario elegido esos relojes se valúan con el tope más alto de las tres líneas. Ya estaba así.
- **Revisión:** la sesión que implementó no tenía herramienta para lanzar subagentes, así que no hubo revisión independiente: la hizo el mismo agente sobre su diff con los criterios de `revisor-codigo`, `revisor-seguridad` y `revisor-ui`. Después hubo una independiente sobre la PR #415: encontró cinco problemas en la pantalla (recuperación de la primera lectura, páginas que no se actualizan solas, foco si falla «Actualizar la lista», «(hay más)» de más y un aviso de error viejo), corregidos con un test cada uno. La segunda vuelta encontró dos más, corregidos con sus tests: si falla «Actualizar la lista» también se dice junto al botón, y una segunda falla se vuelve a anunciar; y mientras se reintenta una primera lectura que falló, la pantalla de error y el foco en «Reintentar» quedan en su lugar (sin permiso o sin sesión no se reintenta sola).

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** el tablero de sucesos trae en cada suceso si es recurrente y cuántos antecedentes tiene, contados solo con los sucesos que ve quien consulta. Al cambiar de línea o de ramal, la lista se vacía hasta que llega la nueva. Con más de una página cargada, solo los primeros sucesos se actualizan solos: la pantalla lo dice y ofrece «Actualizar la lista». Queda un criterio sin cumplir: la recurrencia de la página hace una consulta al módulo de la red por cada paso a nivel distinto, en lugar de una cantidad fija. Afecta la velocidad, no el resultado. El método en lote es de `modulos/red-ferroviaria` y queda para una tarea que crea la próxima PR de plan.
- **Por qué es sensible:** una cuenta hecha con sucesos de otra empresa le diría a un subcontratista que esos sucesos existen, aunque no los vea (contrato 7.2.10.2: cada empresa ve solo lo suyo). No son datos personales: es el tema más cercano de la lista.
- **Qué mirar:** si está bien que dos personas vean cantidades distintas para el mismo suceso: el concesionario cuenta los antecedentes de su empresa y la CNRT los de todas. La pantalla no aclara que la cuenta es de lo que cada uno puede ver.
- **Si está mal:** se cambia el filtro en `recurrenciasDe` y `resumenesDeRecurrencia` (`src/aplicacion/indicadores.ts`) o el texto de la insignia. Son lecturas: no hay datos guardados que corregir.
