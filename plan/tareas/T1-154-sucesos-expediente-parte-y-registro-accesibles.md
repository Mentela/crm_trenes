---
id: T1-154
titulo: Sucesos: expediente, parte diario y registro accesibles, con reintento que conserva el resultado y corte del servidor
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-39, T1-40]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar la parte de accesibilidad y de estado de las pantallas que encontraron las revisiones de las PR #164 (T1-39, expediente) y #165 (T1-40, parte, registro y plan). La paginación de los listados del plan va en T1-155.

## Criterio de aceptación

Expediente (`src/web/ExpedienteDelSuceso.tsx`, `src/web/expediente.ts`), REQ-SUC-010:

- **Región viva siempre presente.** La región que anuncia el resultado de la verificación no se oculta con `display: none` (`src/web/sucesos.css`): queda montada y visible para los lectores de pantalla (vacía o con clase de solo lectores) y cambia su texto, así el anuncio llega (WCAG 4.1.3). Test.
- **«Reintentar» que conserva el error y el foco.** Si la verificación falla, el mensaje de error sigue a la vista mientras se reintenta (no se borra al apretar), el botón mantiene el foco (o el foco vuelve a él al terminar) y el resultado nuevo reemplaza al error recién cuando llega. Test.
- **Re-verificar sin perder el resultado anterior.** Mientras corre una nueva verificación se sigue viendo el resultado anterior, marcado como «verificando…» (con `aria-busy`), y no un estado vacío. Test.
- **Huella completa sin hover.** La huella SHA-256 de cada evidencia se puede leer entera sin pasar el mouse: texto completo accesible (p. ej. un `<details>` o un botón «Ver huella completa» y un botón de copiar con su anuncio), no solo un `title`. Test con teclado.

Parte diario (`src/web/ParteDiario.tsx`, `src/web/sucesos.css`), REQ-SUC-018:

- **Foco al deshabilitar «Día siguiente».** Cuando se llega al día de hoy y «Día siguiente» queda deshabilitado, el foco no se pierde: pasa al campo Día o a «Día anterior». Test.
- **Orden del DOM igual al visual a 375 px.** En el campo Día, el orden de lectura y de tabulación coincide con el orden visual en pantallas angostas (sin `order` ni posiciones que lo inviertan; WCAG 1.3.2 y 2.4.3). Test o e2e a 375 px.

Registro semestral (`src/web/RegistroSemestral.tsx`), REQ-SUC-014:

- **Corte sin depender del reloj del navegador.** Hoy el corte sale de `new Date()` del navegador. Se elige una y se escribe en Notas: (a) el corte lo fija el servidor (la respuesta del registro devuelve el `corte` que usó y la pantalla lo muestra y lo reusa para descargar), o (b) la pantalla manda el corte con un margen documentado y el servidor lo acota a su hora. Test con el reloj del navegador adelantado: el registro no incluye sucesos posteriores a la hora del servidor.

- `pnpm verificar` y el e2e de sucesos pasan.

## Fuentes

- Revisiones de las PR #164 (T1-39) y #165 (T1-40), 2026-12-01.
- REQ-SUC-010, REQ-SUC-014, REQ-SUC-018; WCAG 2.2: 1.3.2, 2.4.3, 4.1.3; skill `delta4c-dev:ui`.

## Notas

- Creada por T1-150 (2026-12-01), primera mitad del seguimiento de las pantallas de expediente y plan; la segunda es T1-155.
- 2026-12-15 (implementación, agente autónomo). Plan: tests de cada criterio primero (rojos), después el código mínimo
  en `src/web` (sin tocar `aplicacion/`, `http/` ni `db/`, que cambia T1-129 en paralelo, ni `AvisoNuevo.tsx`,
  `api.ts`, `comun.tsx`, `modelo.ts` y `sucesos.css`, que cambia la #340 / T1-105).
  - **Expediente (REQ-SUC-010).** El último desenlace de la verificación (resultado o error) se guarda en el estado
    del componente desde `onSuccess`/`onError` (la mutación lo borra al volver a correr): mientras se verifica de nuevo
    se sigue viendo lo anterior, con «Verificando las huellas…» y `aria-busy`, y el nuevo lo reemplaza al llegar. La
    región `role="status"` está siempre montada: vacía lleva `oculto-visual` (no `display: none`) y no usa más la clase
    `sucesos-expediente__vivo`. «Reintentar» no se deshabilita mientras corre (conserva el foco; la acción ignora el
    doble clic); si al terminar el foco quedó en el `body` (el botón se fue o se deshabilitó), vuelve a «Reintentar» si
    falló otra vez o a «Verificar de nuevo». La huella de cada evidencia se lee entera en el texto de la celda
    («Completa: …», en grupos de 16 con `<wbr>`, `gruposDeHuella` en `expediente.ts`), además de la corta con su
    `title`. Se eligió texto visible en vez de un `<details>` o un botón de copiar porque el test existente «se recorre
    con el teclado en el orden de la página» fija las paradas de Tab y un control nuevo en la tabla lo rompería; el
    prefijo no va con `oculto-visual` porque, con posición absoluta, se escapa del desplazamiento de la tabla y desborda
    la página a 375 px (lo detectó el e2e).
  - **Parte diario (REQ-SUC-018).** Al llegar a hoy con «Día siguiente» el foco pasa al campo Día. El orden visual del
    día es el del DOM en cualquier ancho: los estilos pasan a `src/web/parte.css` (clases `sucesos-parte__dia` y
    `sucesos-parte__campo-dia`, sin `order`: en el teléfono uno debajo del otro, desde 640 px en fila). Se probó con un
    test de componente que lee las hojas del módulo (`estilos.test-utils.ts`); el e2e de sucesos a 375 px pasa, pero un
    e2e propio del orden iría en `apps/web/e2e`, fuera del alcance de esta tarea.
  - **Registro semestral (REQ-SUC-014), corte: opción (a) sin cambiar la API.** El corte lo fija el reloj del
    servidor: la pantalla mide el desfase con la cabecera `Date` de la respuesta de los semestres (al segundo y al
    llegar, así nunca adelanta al servidor), fija el corte una vez (apertura + desfase), muestra el `corte` que devuelve
    la API y lo reusa al cambiar de semestre (no hay descarga en esta pantalla). Sin cabecera `Date` queda el reloj del
    navegador. La variante «la respuesta fija el corte» (el servidor lo pone si no viene) necesita tocar `http/` y
    `aplicacion/`, que cambia T1-129: queda para una tarea aparte si se prefiere.
  - Pendiente para después de la #340 (no se tocó `sucesos.css`): quedan sin uso las reglas
    `.sucesos-expediente__vivo:empty`, `.sucesos-dia`, `.sucesos-dia__campo` y `.sucesos-dia > .boton`; se pueden borrar.
  - Revisión: la sesión no tiene herramienta de subagentes; se hizo la revisión de código y de UI con los roles de
    `revisor-codigo` y `revisor-ui` en esta misma sesión (ver la PR).
- 2026-12-15 (ajustes de la revisión de la PR #344).
  - **Evidencias de a páginas (REQ-SUC-010).** La #343 (T1-129) pagina `GET /sucesos/:id/evidencias` (`despuesDe`,
    `siguiente` solo si hay otra página). La sección Evidencias del expediente pasa a `useInfiniteQuery`: la primera
    página se pide igual que antes (sin parámetros) y, si viene `siguiente`, aparece «Cargar más evidencias» (un `Boton`
    con su estado de carga) que pide `?despuesDe=<siguiente>` y suma las filas a la misma tabla. Sin `siguiente` (la API
    actual) no hay botón y se ve la lista entera. Si falla una página siguiente, lo leído queda y el error se dice
    debajo (`role="alert"`); se reintenta con el mismo botón. `EvidenciasDelSuceso` suma `siguiente?`. Test con dos
    páginas que muestra la evidencia 51 y otro sin `siguiente`.
  - **Progreso de la verificación sin depender de `aria-busy` (WCAG 4.1.3).** «Verificando las huellas…» se anuncia en
    un `<p aria-live="polite" class="oculto-visual">` aparte, siempre montado y fuera de la región `role="status"` con
    `aria-busy`. En la región ocupada el texto sigue visible pero con `aria-hidden`, así no se oye dos veces en los
    lectores que no respetan `aria-busy`. Los tests existentes (la región `status` con `aria-busy` y el texto) no
    cambiaron.
