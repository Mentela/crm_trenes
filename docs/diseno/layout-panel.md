# Brief de diseño: layout tipo panel

Estado: confirmado por Lorenzo el 2026-11-26 · Fuente: `impeccable shape` · Lo construyen las tareas T0-32 a T0-35 (`apps/web`).

Referencia de estructura y comportamiento: el dashboard actual de Vercel. Se toman sus **patrones de interacción** (barra lateral con selector de alcance, cabecera fina con breadcrumbs, menú de comandos, densidad), **no su marca**: nada de su logo, su negro sobre blanco ni sus textos. La identidad sigue siendo la de previ y el estilo «Informe de gestión» de `apps/web/DESIGN.md`.

No se pudo ver el dashboard logueado (no hay sesión en esta máquina): lo que no está en este brief no se inventa «porque Vercel lo hace»; se decide con el estándar `/delta4c-dev:ui` y se anota.

## 1. Trabajo y personas

- **Modo Operate.** Quien llega viene a hacer algo: el CCT registra un suceso o emite un boletín bajo presión, las áreas siguen plazos y arman informes, la CNRT audita en solo lectura, las cuadrillas usan el teléfono en campo.
- **Lo que tiene que resolver el layout:** saber siempre *en qué alcance estoy* (línea y ramal), llegar a cualquier pantalla en dos gestos (clic o ⌘K) y dejarle todo el ancho al trabajo denso (tablas, mapas, relojes).

## 2. Resultado

- Desde cualquier pantalla: cambiar de línea o ramal en un gesto, abrir el menú de comandos con ⌘K / Ctrl+K e ir a un módulo escribiendo dos letras, colapsar la barra lateral para ganar ancho y que lo recuerde.
- Verdad del producto que el layout muestra: el **alcance** (línea › ramal) que filtra todo, la **hora oficial** (los plazos corren contra ella) y la **etapa** de cada módulo mientras se construye.

## 3. Dirección

### Marco

```text
┌───────────────┬──────────────────────────────────────────────────────────┐
│ [isologo] CRM │ Belgrano › Sucesos › SUC-2027-0012     ⌕ Buscar… ⌘K  10:42 │  ← cabecera fina
│ ferroviario   ├──────────────────────────────────────────────────────────┤
│ ┌───────────┐ │ Título de la página                        [Acción]      │  ← encabezado
│ │Belgrano ▾ │ │ Bajada                                                   │
│ │Ramal F1   │ │ Resumen · Expediente · Medidas · Auditoría               │  ← pestañas
│ └───────────┘ ├──────────────────────────────────────────────────────────┤
│ ▣ Panorama    │                                                          │
│ OPERACIÓN     │                     contenido                            │
│ ◫ Sucesos  1  │                                                          │
│ ◫ Tráfico  2  │                                                          │
│ …             │                                                          │
│───────────────│                                                          │
│ ? Ayuda       │                                                          │
│ (LB) L. Benítez│                                                         │
└───────────────┴──────────────────────────────────────────────────────────┘
```

- **Barra lateral (izquierda, a todo el alto):**
  - **Arriba, identidad:** una baldosa chica en azul noche de previ con su isologo blanco (sin recolorear: compromiso de marca) y al lado «CRM ferroviario» con «Belgrano · San Martín · Urquiza» en tenue. La banda azul de arriba a todo el ancho **desaparece**: la identidad de previ vive acá.
  - **Debajo, selector de alcance:** un botón que muestra «Línea» y «Ramal» en dos renglones y abre un popover con buscador (ver T0-33).
  - **Medio, navegación:** Panorama y los módulos agrupados por área (el catálogo actual), con ícono, nombre y la etapa en tenue mientras el módulo no esté habilitado. Ítem activo: fondo sutil, texto más pesado y un filete de 2 px del azul de acción a la izquierda.
  - **Abajo:** Ayuda (atajos de teclado con «?») y el menú de cuenta (avatar con iniciales, nombre, rol y empresa; ver T0-35).
  - **Colapsada:** queda una columna de íconos; nombres en tooltip; el selector de alcance pasa a un botón con la sigla de la línea (LB, LSM, LU). Se alterna con un botón al pie de la barra y con ⌘B / Ctrl+B. El estado se recuerda.
- **Cabecera fina (arriba del contenido, no de la barra):** breadcrumbs navegables «Alcance › Módulo › Pantalla › Registro»; a la derecha, el disparador del menú de comandos («Buscar… ⌘K») y la hora oficial (el componente actual, más chico). Sin color de marca: superficie con filete inferior.
- **Contenido:** encabezado de página con título, bajada y acciones a la derecha; pestañas opcionales por módulo, pegadas bajo la cabecera al hacer scroll. Dos anchos: **de lectura** (formularios, informes, expedientes, hasta ~1200 px) y **completo** (tablas, mapas, tableros). Cada ruta declara cuál usa.

### Comportamiento

- **Menú de comandos (T0-34):** ⌘K / Ctrl+K desde cualquier lado. Grupos: *Ir a* (Panorama, módulos y sus pantallas), *Alcance* (cambiar de línea o ramal), *Acciones* (tema; las acciones de cada módulo se registran cuando existan, como «Nuevo suceso») y *Recientes*. Búsqueda que ignora tildes y mayúsculas («sucesos» = «Sucesos», «tráfico» = «trafico»). Flechas, Enter, Esc; vuelve el foco a donde estaba.
- **Atajos:** ⌘K / Ctrl+K menú, ⌘B / Ctrl+B barra lateral, «?» hoja de atajos. Ningún atajo de una sola letra que pise la escritura en un campo.
- **Feedback (T0-35):** toasts abajo a la derecha (`aria-live="polite"`, se apilan, se pueden cerrar, los de error no se van solos); barra fina de progreso arriba al navegar entre rutas; esqueletos en las cargas de datos, no spinners de página entera.
- **Persistencia (por usuario, en el navegador por ahora):** barra colapsada, tema (claro, oscuro o sistema) y último alcance elegido.

### Teléfono (< 768 px)

- Cabecera con botón de menú, el título de la página (los breadcrumbs se reducen al último tramo con «atrás») y el disparador de búsqueda como ícono.
- La barra lateral completa abre como panel (el `<dialog>` actual), con el selector de alcance y el menú de cuenta adentro.
- El menú de comandos ocupa toda la pantalla. Áreas táctiles de 44 px (T0-19).

## 4. Alcance y límites

- **Se toca:** el shell (`apps/web/src/shell/`), las rutas para declarar ancho y breadcrumbs, el encabezado de página, `DESIGN.md` y `PRODUCT.md` de `apps/web` (el compromiso de marca pasa de «banda de cabecera» a «identidad en la barra lateral»).
- **No se toca:** los tokens de color existentes (se pueden agregar), Geist y Geist Mono, la hora oficial como componente, los componentes base (botón, campo, tabla, estados, reloj de plazo), las rutas actuales y su contenido.
- **Anti-objetivos:** clonar la apariencia de Vercel; datos inventados (si no hay ramales todavía, el selector lo dice); dependencias de UI nuevas sin justificar en Notas (preferir `<dialog>`, popover y ARIA propios); animaciones que no respeten `prefers-reduced-motion`.

## 5. Estados y rangos

- Alcance: 3 líneas; ramales por línea de 1 a ~40 (Belgrano tiene unos 427 tramos en el anexo III). Hasta que exista el endpoint de red (`GET /red/ramales`, todavía no está), el selector ofrece solo la línea y muestra «Todos los ramales» deshabilitado con el motivo; no siembra ramales de ejemplo.
- Navegación: 19 módulos en 5 áreas; la barra tiene que entrar sin scroll a 900 px de alto en escritorio (con scroll interno si no).
- Menú de comandos: con 0 resultados, «Sin resultados para "…"» y sugerencias; con usuario sin permisos (CNRT), no ofrece acciones de escritura.
- Breadcrumbs largos: se recortan por el medio con «…», el último tramo nunca.

## 6. Accesibilidad

WCAG 2.2 AA y axe sin violaciones a 375 y 1280 px. Landmarks (`nav`, `banner`, `main`), «Saltar al contenido» se mantiene, `aria-current="page"` en el ítem activo, botón de colapsar con `aria-expanded` y `aria-controls`, selector de alcance y menú de comandos con el patrón combobox/listbox (`aria-activedescendant`), foco visible en todo y foco devuelto al cerrar.

## 7. Decisiones que el constructor no inventa

- Los atajos son los de arriba.
- La identidad de previ: isologo blanco sobre azul noche, sin recolorear ni deformar.
- El alcance sale del login cuando exista (T0-13): un subcontratista u operador solo ve sus líneas y ramales; la CNRT ve todo en solo lectura.
- Si hace falta un endpoint (ramales, preferencias en el servidor), se anota en Notas como tarea de otro módulo; no se hace desde `apps/web`.
