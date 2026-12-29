---
id: T1-586
titulo: Sucesos: una ayuda pide no escribir nombres de personas en los datos que quedan a la vista
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-567]
requisitos: [REQ-SUC-004, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

El tren, la locomotora, el origen, el destino, el clima y los vagones de un suceso se escriben a mano y su valor vigente sale en claro en las exportaciones. También el tren del vínculo con un convenio de pasajeros, que además no se edita: un nombre escrito ahí no se puede sacar. Ninguna pantalla avisa que no hay que escribir nombres. **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- Una ayuda visible, sin tener que pasar el puntero, dice que no se escriban nombres de personas en el tren, la locomotora, el origen, el destino, el clima, el estado de los vagones y el tren del convenio.
- Aparece en el alta y en la edición, en cada pantalla que cargue uno de esos datos. Si alguno todavía no tiene pantalla, la nota dice cuál.
- En el tren del convenio dice además que después no se puede cambiar.
- Está ligada a su campo para un lector de pantalla y no bloquea el guardado.
- Tests de los componentes y e2e. Los asserts existentes no se aflojan. `pnpm verificar` y e2e en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #592, 2026-12-29, por delegación.

### Qué quedó

- La ayuda dice: «No escribas nombres de personas: lo que pongas acá queda a la vista.» Es `AyudaSinNombres`, en `modulos/sucesos/src/web/comun.tsx`.
- Está en el aviso nuevo, la única pantalla de hoy que carga estos datos. Sale cuatro veces: una para el tren y la locomotora, una para el origen y el destino, una para los vagones y una para el estado del tiempo. Cada campo la nombra en su `aria-describedby`. El conductor y el jefe de tren no la llevan: ahí sí va un nombre, y es reservado.
- No valida nada: con un nombre escrito, el aviso se guarda igual.
- `Campo` de `@crm/ui` solo se describe con una ayuda propia. Para compartir una entre dos campos, el módulo tiene `CampoDeTexto`, con la misma forma. Los vagones conservan su ejemplo.

### Lo que todavía no tiene pantalla

Se buscaron todas las escrituras de `modulos/*/src/web`. No tienen pantalla:

- la edición del suceso (`PATCH /sucesos/:id`): el tren, la locomotora, el origen, el destino, el clima y los vagones se corrigen solo por la API;
- la lista de vagones con número, posición y estado (`magnitud.vagones`): el aviso nuevo guarda los vagones en un solo texto (`magnitud.detalle`), que las exportaciones sin reservados ya tapan. Igual lleva la ayuda, porque se ve en el detalle del suceso;
- el tren del vínculo con un convenio de pasajeros (`POST /sucesos/:id/convenio-de-pasajeros`): el detalle del suceso solo lo muestra. Por eso no está el aviso de que después no se puede cambiar.

`modulos/sucesos/SPEC.md`, «Rutas del suceso», pide la ayuda a la pantalla que se haga para cualquiera de los tres, y a la del convenio, que diga además que no se puede cambiar. Quien cargue por la API no ve ninguna ayuda.

### Verificación

- Cuatro tests nuevos en `AvisoNuevo.test.tsx`; tres en rojo antes del código. El cuarto, que el aviso se guarda igual, ya pasaba y queda para que nadie la convierta en validación. El journey del aviso nuevo de `apps/web/e2e/sucesos.spec.ts` suma que la ayuda se ve y describe a cada campo, con axe a 375 y a 1280 px. Ningún assert existente cambió.
- La página quedó más alta, y el e2e del recorrido con Tab a 390 px encontró un enlace de «Estado de los once» que se salía 0,09 px por abajo: Chromium no desplaza por una fracción de píxel. Se corrigió el estilo (`scroll-margin-block` en `sucesos.css`), no el test.
- Con Node 24: lint, tipos, límites y trazabilidad en verde. Vitest de `modulos/sucesos/src/web` y `apps/web`, 756 en verde. Playwright de sucesos, remisión y táctil, 44 en verde. Con la base y el almacén reales, `modulos/sucesos`, `apps/api` y `apps/worker`: 191 archivos y 3189 tests en verde.
- Se miraron capturas en escritorio y en celular, sin errores y con errores. La corrida completa queda para el CI. La revisión la hizo el mismo agente: no es independiente.

## Para la revisión final

- **Tema:** 3. Datos personales y reservados
- **Prioridad:** media
- **Qué cambió:** la pantalla del aviso nuevo pide no escribir nombres de personas en el tren, la locomotora, el origen, el destino, los vagones y el estado del tiempo. Se ve siempre, debajo de los campos, y un lector de pantalla la lee con cada uno. No impide guardar.
- **Por qué es sensible:** esos datos se escriben a mano y el tren, la locomotora, el origen, el destino y el clima salen a la vista en las exportaciones (Ley 25.326). La ayuda es lo único que evita que alguien ponga ahí un nombre: el sistema no lo detecta.
- **Qué mirar:** ¿se entiende el texto «No escribas nombres de personas: lo que pongas acá queda a la vista.»? El tren del convenio de pasajeros y la corrección de un suceso todavía no tienen pantalla: quien los cargue por la API no ve ningún aviso. ¿Alcanza con que lo lleve la pantalla cuando se haga?
- **Si está mal:** cambiar el texto es una línea, sin migración. Un nombre que se haya escrito en un suceso se puede corregir mientras no esté cerrado, pero lo que decía antes queda guardado en la lista de cambios; en el tren del convenio no se puede corregir.
