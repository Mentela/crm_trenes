---
name: CRM ferroviario
description: Sistema de gestión de la concesión Belgrano, San Martín y Urquiza, compuesto como un informe de gestión.
colors:
  fondo: "#f8f9fb"
  superficie: "#ffffff"
  superficie-2: "#f3f5f8"
  superficie-3: "#e9edf2"
  filete: "#e4e8ee"
  filete-2: "#d2d8e0"
  tinta: "#0f172a"
  tinta-2: "#334155"
  tenue: "#5b6779"
  sutil: "#8e98a9"
  marca: "#0b4395"
  titulo: "#0b2f6b"
  accion: "#1f3fbf"
  accion-hover: "#142c8d"
  accion-suave: "#ebf0fc"
  accion-tinta: "#143f92"
  regla: "#0e8a4f"
  regla-suave: "#e7f5ed"
  regla-tinta: "#0b6b3e"
  trigo: "#e3a020"
  trigo-suave: "#fdf4df"
  trigo-tinta: "#8a4b00"
  alerta: "#d92d20"
  alerta-suave: "#fdeceb"
  alerta-tinta: "#b42318"
  previ-noche: "#081025"
  previ-celeste: "#8ccbff"
  previ-azul: "#1f3fbf"
typography:
  headline:
    fontFamily: "Geist Variable, Geist, 'Segoe UI', system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 600
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  title-sm:
    fontFamily: "Geist Variable, Geist, 'Segoe UI', system-ui, sans-serif"
    fontSize: "14.5px"
    fontWeight: 600
    letterSpacing: "-0.01em"
  lead:
    fontFamily: "Geist Variable, Geist, 'Segoe UI', system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  body:
    fontFamily: "Geist Variable, Geist, 'Segoe UI', system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "'ss01' 1"
  control:
    fontFamily: "Geist Variable, Geist, 'Segoe UI', system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 500
    letterSpacing: "-0.005em"
  label:
    fontFamily: "Geist Variable, Geist, 'Segoe UI', system-ui, sans-serif"
    fontSize: "12.5px"
    fontWeight: 500
  caption:
    fontFamily: "Geist Variable, Geist, 'Segoe UI', system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
  data:
    fontFamily: "Geist Mono Variable, 'Geist Mono', 'Cascadia Mono', ui-monospace, monospace"
    fontSize: "14px"
    fontWeight: 500
    letterSpacing: "-0.02em"
    fontFeature: "'tnum' 1"
  data-lg:
    fontFamily: "Geist Mono Variable, 'Geist Mono', 'Cascadia Mono', ui-monospace, monospace"
    fontSize: "19px"
    fontWeight: 500
    lineHeight: 1.1
    letterSpacing: "-0.03em"
    fontFeature: "'tnum' 1"
  band-title:
    fontFamily: "Previ Sans, Geist, sans-serif"
    fontSize: "17px"
    fontWeight: 640
    letterSpacing: "-0.015em"
rounded:
  hoja: "4px"
  chico: "6px"
  base: "8px"
  panel: "12px"
  pildora: "999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "4-5": "18px"
  "6": "24px"
  "8": "32px"
  "18": "72px"
components:
  button-primary:
    backgroundColor: "{colors.accion}"
    textColor: "#ffffff"
    typography: "{typography.control}"
    rounded: "{rounded.base}"
    padding: "0 13px"
    height: "34px"
  button-primary-hover:
    backgroundColor: "{colors.accion-hover}"
  button-secondary:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    typography: "{typography.control}"
    rounded: "{rounded.base}"
    height: "34px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.tinta-2}"
    rounded: "{rounded.base}"
    height: "34px"
  button-danger:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.alerta-tinta}"
    rounded: "{rounded.base}"
    height: "34px"
  button-small:
    height: "28px"
    padding: "0 10px"
  input:
    backgroundColor: "{colors.superficie}"
    textColor: "{colors.tinta}"
    typography: "{typography.body}"
    rounded: "{rounded.base}"
    padding: "0 11px"
    height: "36px"
  input-disabled:
    backgroundColor: "{colors.superficie-2}"
    textColor: "{colors.tenue}"
  badge:
    backgroundColor: "{colors.superficie-2}"
    textColor: "{colors.tinta-2}"
    rounded: "{rounded.pildora}"
    height: "22px"
  badge-alerta:
    backgroundColor: "{colors.alerta-suave}"
    textColor: "{colors.alerta-tinta}"
  badge-atencion:
    backgroundColor: "{colors.trigo-suave}"
    textColor: "{colors.trigo-tinta}"
  badge-exito:
    backgroundColor: "{colors.regla-suave}"
    textColor: "{colors.regla-tinta}"
  badge-info:
    backgroundColor: "{colors.accion-suave}"
    textColor: "{colors.accion-tinta}"
  panel:
    backgroundColor: "{colors.superficie}"
    rounded: "{rounded.panel}"
  nav-item-active:
    backgroundColor: "{colors.superficie-2}"
    textColor: "{colors.tinta}"
    rounded: "{rounded.base}"
    height: "30px"
  sidebar:
    backgroundColor: "{colors.superficie}"
    width: "288px"
  sidebar-collapsed:
    backgroundColor: "{colors.superficie}"
    width: "56px"
  brand-tile:
    backgroundColor: "{colors.previ-noche}"
    rounded: "{rounded.base}"
    size: "32px"
  header:
    backgroundColor: "{colors.superficie}"
    height: "52px"
  band:
    backgroundColor: "{colors.previ-noche}"
    textColor: "#ffffff"
    height: "58px"
  deadline-tape:
    backgroundColor: "{colors.superficie-3}"
    rounded: "{rounded.pildora}"
    height: "6px"
    width: "220px"
  deadline-figure:
    typography: "{typography.data-lg}"
    width: "150px"
---

# Design System: CRM ferroviario

**Dónde vive el design system** ([ADR 0010](../../docs/adr/0010-interfaz-de-los-modulos.md)): en el paquete `@crm/ui` (`plataforma/ui`), no en `apps/web`. Ahí están los tokens y la base (`plataforma/ui/src/estilo/tokens.css` y `base.css`), los componentes (`plataforma/ui/src/componentes/`: botón, campo, tabla, panel, insignia, reloj de plazo, estados y esqueletos), los avisos (`plataforma/ui/src/avisos/`) y la lógica de presentación (hora oficial, plazos). Las pantallas de los módulos (`modulos/<m>/src/web`) y el shell lo importan de `@crm/ui`; `apps/web` se queda con el shell (barra lateral, cabecera, menú de comandos, cuenta), el router, la sesión OIDC, las fuentes Geist y el montaje de las páginas de los módulos (`src/modulos.ts`). Este archivo y `PRODUCT.md` siguen siendo el contexto de diseño de todas las pantallas, también las de los módulos.

Fuente de verdad de los valores: `plataforma/ui/src/estilo/tokens.css`. Este archivo explica cómo se usan; si difieren, manda `tokens.css` y se corrige este. Ningún componente usa colores, tamaños ni duraciones fuera de los tokens: lo verifican `plataforma/ui/src/estilo/tokens.test.ts` para el paquete y `apps/web/src/estilo/tokens.test.ts` para el shell (ADR 0005). La referencia viva de cada componente con sus estados está en `/sistema-de-diseno`.

## Overview

**Estrella del norte: «El informe de gestión».** Cada pantalla se lee como una página de un informe: el estado que importa arriba, el detalle compuesto debajo y cada cifra puesta para que se pueda verificar. El fondo es mate y callado, la letra es una sola neo-grotesca (Geist) con una mono reservada para los datos, y la estructura sale de filetes de 1 px, no de cajas. El color se gasta en significado: el azul noche de previ nombra al proveedor, el azul de acción marca lo que se puede hacer, y verde, trigo y rojo dicen si un plazo está cumplido, por vencer o vencido.

La densidad es la de un documento de trabajo. Las filas van con filete, las cifras son tabulares y alineadas a la derecha, y cada reloj de plazo lleva el artículo del contrato o del procedimiento del que sale. El tema claro es el de siempre; el oscuro es un modo nocturno con la misma estructura, no una sala de control.

Es la identidad de la demo de sucesos (`demo_trenes/web/DESIGN.md`) llevada a la aplicación completa: la shell suma la navegación por módulo y deja afuera lo que era de la demo (el marco simulado de Bitrix24, el recorrido guiado, la hoja de papel, que vuelve con los informes).

**Rasgos clave:**
- Fondo mate claro, superficies blancas y filetes de 1 px como recurso estructural principal.
- El encabezado de cada página cierra con un doble filete de 3 px.
- Geist para el lenguaje y Geist Mono solo para datos (km, horas, códigos, carpetas, cifras).
- Cuatro colores de estado con significado estricto; el texto de color usa siempre la variante «-tinta».
- Plazos como renglones con cinta de ancho fijo y cifra tabular a la derecha.
- Esquinas suaves (6 / 8 / 12 px, píldoras de 999 px) e íconos Lucide de 16 px y trazo 1,6.

## Colors

Paleta contenida: grises mate llevan la página, el azul de previ lleva la acción y la banda, y los cuatro tonos de estado llevan significado y nada más.

### Primary
- **Azul de acción** (`accion`, el azul de previ): botón primario, foco, borde del campo enfocado, cursor de texto, relleno de la cinta de un plazo que corre. Su hover es `accion-hover`. **Lavado y tinta azul** (`accion-suave` / `accion-tinta`): insignia «en curso», selección de texto.
- **Azul informe** (`titulo`): solo los títulos de página (h1). Es tinta, no enlace.
- **Noche de previ** (`previ-noche`): la baldosa de la identidad arriba de la barra lateral (con el isologo blanco) y la banda de las pantallas sin sesión, igual en los dos temas, con el **celeste** (`previ-celeste`) como color de detalle: el filete de la baldosa y, en la banda, separadores, filete al pie y contorno de foco. El celeste es siempre luz sobre oscuro, nunca texto sobre claro.

### Secondary
- **Verde en regla** (`regla`): cumplido. Cinta y cifra de un plazo cumplido; insignia «En línea» o «Cumplido» con `regla-suave` / `regla-tinta`.

### Tertiary
- **Trigo** (`trigo`): por vencer o pide atención. Cinta en el último cuarto del plazo, insignia «Datos de ejemplo» y «Por vencer» con `trigo-suave` / `trigo-tinta`.
- **Rojo señal** (`alerta`): vencido o cortado. Cinta vencida, borde del campo con error, insignia «Sin conexión»; el texto va en `alerta-tinta` sobre `alerta-suave`, y el renglón vencido lleva un lavado rojo que se apaga al 60 % de su ancho.

### Neutral
- **Fondo mate** (`fondo`), **superficie** (`superficie`), **superficie hundida** (`superficie-2`: encabezados de tabla, hover, ítem activo de la navegación), **superficie profunda** (`superficie-3`: pista vacía de la cinta).
- **Filete** y **filete fuerte** (`filete`, `filete-2`): toda regla; `filete-2` bordea botones y campos y dibuja el doble filete.
- **Tinta** (`tinta`), **tinta 2** (`tinta-2`, texto secundario), **tenue** (`tenue`, etiquetas, bajadas, leyendas y placeholders: el color más bajo para texto que hay que leer).
- **Sutil** (`sutil`): íconos en reposo y marcas decorativas. No es color de texto (2,9:1 sobre blanco).

El tema oscuro (`:root[data-tema="oscuro"]`) cambia valores y conserva roles. Se elige en el menú de cuenta entre **Claro** (el de siempre y el que rige sin elección), **Oscuro** y **Sistema** (sigue `prefers-color-scheme` y cambia en el momento en que cambia el del sistema operativo); la elección queda en el navegador e `index.html` la aplica antes del primer pintado. El oscuro es grafito casi negro, estados más luminosos, lavados al 14 % y texto oscuro sobre el botón primario (`sobre-accion`).

### Named Rules
**Regla de los cuatro estados.** Verde es cumplido, trigo es por vencer, rojo es vencido o cortado, azul es un plazo que corre con holgura o una acción. Ningún color de estado decora.

**Regla de la tinta profunda.** El texto en un color de estado usa su variante «-tinta», en general sobre su «-suave». El tono base es para cintas, puntos y bordes.

**La marca no es un botón.** El azul noche y el azul informe nombran; el azul de acción actúa.

## Typography

**Fuente:** Geist (variable, autoalojada con Fontsource) con Segoe UI y system-ui de respaldo.
**Datos:** Geist Mono (variable, autoalojada) con Cascadia Mono de respaldo.
**Identidad:** Previ Sans (la letra de previ, en `public/marca`, licencia OFL), solo en el nombre del sistema: arriba de la barra lateral (15 px, 640, azul informe) y en la banda del acceso.

**Carácter:** una neo-grotesca tranquila habla siempre; la mono es la voz del registro.

### Hierarchy
- **Titular** (600, 28 px, 1,15, −0,025 em, azul informe): el h1 de cada página; 24 px en el teléfono.
- **Título chico** (600, 14,5 px, −0,01 em): encabezados de panel, títulos de estado vacío, nombre de un plazo.
- **Bajada** (400, 15 px, 1,55, tenue, hasta 72 ch): la frase de estado bajo el título; los datos clave van en negrita y en tinta.
- **Cuerpo** (400, 14 px, 1,5, conjunto estilístico ss01).
- **Control** (500, 13,5 px): botones, navegación, celdas de tabla.
- **Etiqueta** (500, 12,5 px) y **leyenda** (400, 12 px, tenue): etiquetas de campo, encabezados de tabla, áreas de la navegación, notas.
- **Dato** (Geist Mono 500, 14 px, −0,02 em, tabular): códigos, km, horas, carpetas. **Dato grande** (19 px, 1,1) para la cifra de un reloj de plazo.

### Named Rules
**La mono es para datos.** Geist Mono solo para valores que alguien copia o compara: km, códigos de módulo, horas, rutas de carpeta, cifras. Nunca prosa, etiquetas ni títulos.

**Regla tabular.** Toda cifra que cambia o se compara usa números tabulares en una celda fija, para que un reloj que corre no mueva su fila.

**Sin mayúsculas sostenidas en la aplicación.** Las versalitas condensadas son de la hoja de papel (informes impresos) y no se usan en la shell.

## Layout

La shell es un **marco tipo panel** (T0-32, brief en `docs/diseno/layout-panel.md`) con tres piezas:

- **Barra lateral** a todo el alto, pegada a la izquierda: 288 px abierta, 56 px colapsada (columna de íconos; se alterna con su botón o con ⌘B / Ctrl+B y se recuerda en el navegador). Arriba la identidad de previ y el lugar del selector de alcance; en el medio la navegación por área, con su propio desplazamiento si no entra (a 1280 × 900 entra entera: ítems de 30 px); abajo «Ayuda», el botón de colapsar y el menú de cuenta (con el tema). Identidad, alcance y pie no se mueven.
- **Cabecera fina** de 52 px sobre el contenido (no sobre la barra), pegada arriba: superficie con filete inferior, sin color de marca. Migas a la izquierda; a la derecha el disparador del menú de comandos y la hora oficial.
- **Contenido** en dos anchos que declara cada ruta (`staticData.ancho` en `rutas.tsx`, junto con su tramo de las migas): **de lectura**, hasta 1240 px (formularios, informes, expedientes; el de siempre), y **completo**, todo lo que deja la barra (tablas, mapas, tableros: el panorama). 32 px de margen lateral, 24 px entre bloques y 72 px de aire al pie. Cada página abre con su encabezado (título, bajada, acciones a la derecha) cerrado por el doble filete; las pestañas de un módulo van debajo y se pegan bajo la cabecera al hacer scroll.

Ritmo de 4 px con valores de la casa: 8, 12 y 16 para separaciones, 18 para el relleno de paneles, 24 entre bloques, 32 para márgenes de página.

En pantallas táctiles (puntero grueso, o por debajo de 960 px) todo control base mide al menos 44 × 44 px: botones, campos, ítems de navegación, la identidad, el «atrás» y la búsqueda de la cabecera, la marca de la banda del acceso y el enlace del pie; en escritorio con mouse conservan su tamaño (lo mide `e2e/tactil.spec.ts`). Por debajo de 960 px la barra lateral desaparece y abre como panel (`<dialog>` modal) con el botón «Menú» de la cabecera, con la identidad, el alcance, la navegación y la cuenta adentro; la cabecera muestra el menú, el título de la página (el último tramo de las migas) con «atrás» al tramo anterior y la búsqueda como ícono; se va la hora oficial, las acciones del encabezado bajan a su propio renglón y el margen lateral pasa a 16 px. El corte queda en 960 px y no en los 768 del brief, para coincidir con el de las áreas táctiles (T0-19). Por debajo de 1100 px las columnas laterales de una página se apilan; por debajo de 640 px las grillas de campos pasan a una columna y el reloj de plazo pone la cinta en su propio renglón. Las tablas anchas se desplazan dentro de su región, nunca la página.

### Named Rules
**Regla de los renglones.** Los plazos son renglones de un informe, no tarjetas: nombre y norma a la izquierda, cinta de ancho fijo (220 px) y cifra tabular a la derecha en una celda fija (150 px).

**Regla de la navegación por área.** Los módulos se agrupan por área de trabajo (Operación, Red e infraestructura, Comercial, Cumplimiento, Administración), no por etapa; la etapa se lee al lado de cada nombre mientras el módulo no está habilitado.

## Elevation & Depth

La profundidad es casi toda filete. Los paneles llevan una sombra de dos capas apenas presente (`--sombra`) para que el blanco se asiente sobre el mate; la sombra alta (`--sombra-alta`) aparece solo en lo que flota: el panel del teléfono, la hoja de atajos, el menú de cuenta, los avisos flotantes, los rótulos y el enlace «Saltar al contenido» (solo mientras se ve). Botones y campos llevan un píxel de peso (`--sombra-control`). El foco es un contorno de 2 px en azul de acción separado 2 px (celeste sobre la banda); los campos suman un anillo lavado de 3 px.

### Named Rules
**Sin tarjetas dentro de tarjetas.** Un panel dentro de otro pierde borde, radio, sombra y fondo, y queda como sección con filete.

**Primero el filete.** Se separa con una regla de 1 px antes de recurrir a una sombra o un relleno.

## Shapes

Redondeo suave y parejo: controles e ítems de navegación 8 px, piezas dentro de controles 6 px, paneles 12 px, insignias, cintas y esqueletos en píldora (999 px). Los puntos de estado son círculos de 6 px; el pulso de la hora oficial, de 8 px.

## Components

### Buttons
Callados, compactos y sólidos.
- **Forma:** 34 px de alto, 13 px de relleno lateral, 7 px entre ícono y texto, radio 8 px. Chico: 28 px. Nunca más angosto que alto. Siempre `<button type="button">` salvo que envíe un formulario.
- **Táctil:** con puntero grueso o por debajo de 960 px, botón y botón chico miden 44 px de alto (`--area-tactil`, WCAG 2.5.5); relleno, tipografía y radio no cambian.
- **Primario:** azul de acción, texto blanco (oscuro en el tema nocturno); uno por vista.
- **Secundario:** superficie blanca, filete fuerte, tinta. **Fantasma:** transparente, tinta 2, superficie hundida al pasar. **Peligro:** blanco con texto y borde rojos, lavado rojo al pasar.
- **Estados:** hover cambia el fondo en 150 ms; apretar baja medio píxel; deshabilitado al 50 %; **cargando** queda deshabilitado con `aria-busy`, un giro en lugar del ícono y el mismo texto.

### Chips (insignias)
Píldoras de 22 px, 12 px de texto, con punto opcional. Neutra: superficie hundida con filete interno. De estado: lavado más tinta profunda (info, éxito, atención, alerta).

### Cards / Containers (paneles)
Superficie blanca, filete de 1 px, radio 12 px, sombra de reposo. Cabecera con título chico (h2) a 14 × 18 px y filete abajo; cuerpo a 16 × 18 px, o al ras para tablas y renglones.

### Inputs / Fields
36 px, radio 8 px, 11 px de relleno, filete fuerte y un píxel de sombra. Etiqueta arriba (12,5 px, tinta 2), ayuda abajo (leyenda tenue). Foco: borde de acción y anillo lavado de 3 px. Error: borde rojo, mensaje abajo con ícono en tinta roja, `aria-invalid` y el mensaje ligado con `aria-describedby` (la demo usaba solo una caja de error; acá el error queda pegado al campo). Deshabilitado: superficie hundida y texto tenue. El campo de km pone el valor en mono a 17 px. Táctil (puntero grueso o menos de 960 px): 44 px de alto y el valor a 16 px, para que el teléfono no acerque la vista al enfocarlo.

### Tables
Región desplazable propia (enfocable, con nombre), caption (visible u oculto), encabezado hundido en leyenda tenue, celdas de 11 × 14 px con filete abajo, columnas numéricas en mono alineadas a la derecha. Estados que reemplazan las filas: **cargando** (renglones de esqueleto, `aria-busy` y un aviso único), **vacía** (estado vacío con acción) y **error** (alerta con reintento).

### Estados de una región
- **Vacío:** ícono en una caja hundida de 44 px, título chico, texto que dice qué va a aparecer y la acción sugerida.
- **Error:** igual, con caja y título en rojo, `role="alert"` y botón «Reintentar»; dice qué falló y qué hacer.
- **Cargando:** renglones de esqueleto con un brillo lento, ocultos a lectores de pantalla, y un `role="status"` que dice qué carga. La pieza es `Esqueleto` (T0-35): renglón de 12 px o lugar de insignia de 22 px, en píldora, en cuatro anchos (completo, largo, medio, corto); la usan `Cargando`, la fila de carga de `Tabla` y el estado del servidor del panorama. Nunca un spinner de página entera.

### Navigation
- **Identidad (arriba de la barra):** baldosa de 32 px en noche de previ con el isologo blanco sin recolorear y un filete celeste interno; al lado «CRM ferroviario» en Previ Sans y azul informe, y «Belgrano · San Martín · Urquiza» en leyenda tenue. Es un enlace al panorama. Colapsada, queda la baldosa.
- **Selector de alcance (T0-33):** bajo la identidad, un botón sobre superficie hundida con filete: a la izquierda la placa de la línea (LB, LSM, LU o «Todas»: Geist Mono 11,5 px, 600, azul informe, en una caja de 28 × 22 px con filete fuerte y radio 6 px, porque es un código), al lado la línea en control y el ramal en leyenda tenue, y a la derecha un `ChevronsUpDown` en sutil. Hover: superficie profunda; abierto: superficie y filete fuerte. Abre un popover (superficie, filete, radio 10 px, sombra alta, entrada de 150 ms que respeta `prefers-reduced-motion`) con un buscador sin caja sobre un filete que pasa a 2 px del azul de acción al enfocarse, y la lista: cada opción con su placa, la línea en control y el ramal en leyenda; la activa en superficie hundida, la elegida con la placa en lavado y tinta de acción, texto 600 y un `Check` de acción. Mientras no haya ramales que elegir, «Todos los ramales» va al pie, deshabilitado (placa punteada con candado, texto tenue), separado por un filete y con el motivo debajo. Solo ofrece las líneas y ramales del login. Colapsada la barra, el botón queda en la placa sin caja, el nombre en un rótulo y el popover abre a la derecha (300 px).
- **Navegación por área:** «Panorama» y luego los módulos por área (el área en leyenda tenue). Ítem de 30 px (44 en táctil): ícono Lucide en sutil, nombre en control y «etapa N» en leyenda tenue a la derecha. Hover: superficie hundida. Actual: `aria-current="page"`, superficie hundida, peso 500, ícono en el azul de subrayado de previ (celeste en el tema oscuro) y un filete de 2 px del azul de acción a la izquierda. Colapsada: solo íconos, el área pasa a un filete entre grupos y el nombre aparece como rótulo.
- **Pie de la barra:** «Ayuda» (abre la hoja de atajos; también con «?») y el botón de colapsar (`aria-expanded`, `aria-controls`, ⌘B / Ctrl+B) como botones chicos con rótulo; debajo, el menú de cuenta.
- **Menú de cuenta (T0-35):** un botón a todo el ancho del pie (alto de control, 44 px en táctil) con el avatar de 28 px (iniciales en el lavado de acción), el nombre en control, el rol en leyenda tenue y un `ChevronsUpDown` en sutil; hover en superficie hundida, abierto en superficie con filete fuerte. Abre hacia arriba un menú (patrón menu de ARIA; superficie, filete, radio 10 px, sombra alta, entrada de 150 ms que respeta `prefers-reduced-motion`): arriba quién es (nombre en 600, rol y la empresa del login con su identificador en mono, porque es un código), con un filete abajo; el **tema** como control segmentado de tres `menuitemradio` (Claro, Oscuro, Sistema, con `Sun`, `Moon` y `Monitor`) en una pista hundida, la opción elegida levantada en superficie con filete y un píxel de sombra; un filete; «Atajos de teclado» con su tecla «?» y «Cerrar sesión». Flechas, Inicio y Fin recorren en círculo, Enter o Espacio eligen, Esc cierra y devuelve el foco al botón; elegir un tema no cierra el menú. Colapsada la barra, queda el avatar con el nombre en un rótulo y el menú abre a la derecha (264 px), pegado al pie.
- **Rótulos (tooltips):** el texto de un control de solo ícono queda dentro del control (es su nombre accesible) y se ve al pasar o al enfocar: superficie sobre tinta, 12 px, radio 6 px y sombra alta, a la derecha del control. Van con `position: fixed` en su posición estática para que el desplazamiento de la barra no los recorte.
- **Cabecera:** migas «Alcance › Módulo › Pantalla» en control: los tramos con enlace en tenue, hasta 240 px con puntos suspensivos; el actual en tinta, peso 500 y `aria-current="page"`, nunca recortado; con más de cuatro tramos se recortan por el medio con «…». A la derecha, «Buscar… ⌘K» (deshabilitado hasta el menú de comandos de T0-34) y la hora oficial chica: mono, segundos en tenue y un pulso del azul de acción (Argentina, UTC−3).
- **Panel del teléfono:** `<dialog>` modal de hasta 320 px desde la izquierda con la barra completa, velo oscuro y cabecera pegada con «Cerrar»; se cierra con Escape, con el velo, al elegir un destino y al cambiar de ruta, y devuelve el foco al botón «Menú».
- **Hoja de atajos:** `<dialog>` modal de 360 px con los atajos que ya andan (⌘B / Ctrl+B y «?»); cada tecla es un `kbd` de 18 px con filete.
- **Banda de previ (pantallas sin sesión):** el acceso y el retorno de Keycloak no tienen barra lateral: la firma va en una banda de 58 px en noche de previ con el logo blanco sin recolorear, filete celeste, «**CRM ferroviario** · Belgrano · San Martín · Urquiza» en Previ Sans. Sin controles: el tema se elige en el menú de cuenta (T0-35) y en el acceso rige el guardado (o el del sistema, con «Sistema»).
- **Saltar al contenido:** primer elemento enfocable de la página.

### Avisos flotantes (toasts)
La API única es `avisar({ titulo, detalle, tono })` de `@crm/ui` (`plataforma/ui/src/avisos/avisos.ts`): cualquier pantalla la llama sin montar nada. La pila vive abajo a la derecha (24 px del borde; en el teléfono, a todo el ancho con 16 px de margen y sobre el borde inferior seguro), sobre el contenido y debajo de los diálogos, en una lista con `aria-live="polite"` que está siempre en la página. Cada aviso es una hoja de 360 px: superficie, filete, radio 10 px y sombra alta; a la izquierda el ícono del tono en una caja de 28 px con su lavado y su tinta (éxito, info, atención, error), el título en control y el detalle en leyenda tenue, y a la derecha «Cerrar aviso» (botón chico de solo ícono, 44 px en táctil). El tono también se dice en palabras para lectores de pantalla. El de error suma un filete apenas rojo y no se va solo; los demás se van a los 6 s, con el tiempo detenido mientras el puntero está encima o el foco adentro. Entran subiendo 8 px en 220 ms (salida exponencial; sin movimiento con `prefers-reduced-motion`). Se apilan del más viejo al más nuevo, hasta cuatro: el quinto saca al más viejo que no sea de error. Esc cierra el más nuevo (o el que tiene el foco) si no hay un diálogo o un menú abierto que lo use. Nunca un filete grueso de color al costado.

### Barra de progreso de navegación
2 px del azul de acción pegados al borde de arriba, sobre todo. Aparece solo si una navegación sigue pendiente a los 150 ms (las rutas que resuelven al instante no la muestran), avanza con salida exponencial hasta el 90 % en 8 s (no sabe cuánto falta y no lo finge) y al terminar se llena y se desvanece en 220 ms. Con `prefers-reduced-motion` queda entera y quieta, y se va sin transición. `role="progressbar"` con el nombre «Cargando la página».

### Reloj de plazo (firma)
Renglón con el nombre en título chico y la norma en etiqueta tenue en la misma línea; una cinta de 6 px sobre superficie profunda dividida en cuartos por filetes del color de la superficie; el relleno escala desde la izquierda en el color de su estado con una transición de 600 ms (salida exponencial); la cifra en dato grande alineada a la derecha con una leyenda debajo («restan», «vencido hace», «cumplido», «cumplido con atraso»). Pasa a trigo en el último cuarto del plazo. El cumplido muestra en verde la hora oficial en que se cumplió. Pie opcional con cuándo vence y qué lo cumple. Variante compacta para listas, sin pie.

### Named Rules
**La norma al lado del reloj.** Ninguna cifra de plazo aparece sin el artículo del que sale en el mismo renglón.

**El estado se dice en palabras.** Ningún estado depende solo del color: la cifra lleva su leyenda y las insignias su texto.

## Do's and Don'ts

### Do:
- **Do** tomar todo valor de `tokens.css`; si falta uno, se agrega ahí con nombre de rol, no en el componente.
- **Do** cerrar el encabezado de cada página con el doble filete y poner el estado clave en la bajada, en negrita.
- **Do** armar los plazos como renglones con cinta fija y cifra tabular, el más comprometido primero.
- **Do** usar la variante «-tinta» para todo texto de color y el tono base solo para cintas, puntos y bordes.
- **Do** dar a cada región sus estados de carga, vacío y error con los componentes base.
- **Do** marcar como «Datos de ejemplo» (insignia trigo) todo dato que no sea real.
- **Do** apagar pulsos, giros, brillos y la cinta animada con `prefers-reduced-motion`.

### Don't:
- **Don't** escribir colores, tamaños ni duraciones sueltos en un componente: el test los rechaza.
- **Don't** armar filas de tarjetas de KPI iguales ni anidar tarjetas.
- **Don't** hacer del modo oscuro el de siempre.
- **Don't** poner prosa, etiquetas ni títulos en Geist Mono.
- **Don't** usar verde, trigo o rojo para decorar, ni el trigo base como color de texto.
- **Don't** usar `sutil` para texto que hay que leer.
- **Don't** recolorear el logo de previ ni usar el celeste como texto sobre fondo claro.
- **Don't** volver a la banda azul a todo el ancho con sesión: la identidad de previ vive arriba de la barra lateral.
- **Don't** mostrar logos de terceros.
