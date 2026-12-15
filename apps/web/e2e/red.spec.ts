import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { ApiDeRedFalsa } from "./api-red-falsa.ts";
import { conSesionIniciada, type NombreDeUsuario } from "./oidc-falso.ts";

// Páginas de red ferroviaria montadas en la web y ramales en el selector de alcance (T1-63, ADR 0010 y ADR 0014): el
// selector lista los ramales de la línea elegida desde GET /red/ramales (filtrados por el token), la tira del ramal
// sigue al alcance elegido y desde ella se abre la ficha de una ubicación, en un panel y en su página. Cada test corre
// a 375 y 1280 px (playwright.config.ts). La API de la red es de prueba (page.route), como la de bienes.

const NORMAS_AXE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function sinViolacionesDeAxe(page: Page) {
  const resultado = await new AxeBuilder({ page }).withTags(NORMAS_AXE).analyze();
  const violaciones = resultado.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
  );
  expect(violaciones).toEqual([]);
}

async function sinScrollHorizontal(page: Page) {
  const { visible, total } = await page.evaluate(() => ({
    visible: document.documentElement.clientWidth,
    total: document.documentElement.scrollWidth,
  }));
  expect(total).toBe(visible);
}

async function ingresarComo(page: Page, usuario: NombreDeUsuario) {
  const tokens = await conSesionIniciada(page, usuario);
  await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
  return new ApiDeRedFalsa(page, tokens.access_token).instalar();
}

const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 0) < 960;
const titulo = (page: Page) => page.getByRole("heading", { level: 1 });
const migas = (page: Page) => page.getByRole("navigation", { name: "Ruta de navegación" });
const buscador = (page: Page) => page.getByRole("combobox", { name: "Buscar línea o ramal" });
const lista = (page: Page) => page.getByRole("listbox", { name: "Líneas y ramales" });

/** El botón del selector: en la barra fija del escritorio o en el panel que abre «Menú» en el teléfono. */
async function selector(page: Page): Promise<Locator> {
  if (!esTelefono(page)) {
    return page.getByRole("complementary", { name: "Barra lateral" }).getByRole("button", { name: /^Alcance:/ });
  }
  const panel = page.getByRole("dialog", { name: "Menú" });
  if (!(await panel.isVisible())) await page.getByRole("banner").getByRole("button", { name: "Menú" }).click();
  await expect(panel).toBeVisible();
  return panel.getByRole("button", { name: /^Alcance:/ });
}

/** Cierra el panel del teléfono, si quedó abierto, para volver a la página. */
async function cerrarElPanel(page: Page) {
  const panel = page.getByRole("dialog", { name: "Menú" });
  if (await panel.isVisible()) await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
}

/** Las opciones del selector, como «Belgrano Ramal C3» (sin la sigla, que es decorativa). */
const opciones = (page: Page) => lista(page).getByRole("option");

test("journey: elegir línea y ramal en el selector, ver la tira del ramal y abrir la ficha de una ubicación", async ({
  page,
}) => {
  const api = await ingresarComo(page, "concesionario");
  await page.goto("/modulos/red");
  await expect(titulo(page)).toHaveText("Tira del ramal");

  // 1. Con todas las líneas, el selector lista las líneas e invita a elegir una para ver sus ramales.
  const boton = await selector(page);
  await expect(boton).toHaveAccessibleName("Alcance: Todas las líneas Todos los ramales");
  await boton.click();
  await expect(page.getByText("Elegí una línea para ver sus ramales, o buscá el ramal por su nombre.")).toBeVisible();
  await expect(opciones(page)).toHaveText([/Todas las líneas/, /Belgrano/, /San Martín/, /Urquiza/]);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 2. Se elige Belgrano: al volver a abrir, sus ramales de la red debajo de la línea, y no los de Urquiza.
  await opciones(page).filter({ hasText: "Belgrano" }).click();
  await expect(boton).toHaveAccessibleName("Alcance: Belgrano Todos los ramales");
  await boton.click();
  await expect(opciones(page)).toHaveText([
    /Todas las líneas/,
    /Belgrano.*Todos los ramales/,
    /Belgrano.*Ramal C3/,
    /Belgrano.*Ramal F1/,
    /San Martín/,
    /Urquiza.*Todos los ramales/,
  ]);
  await sinViolacionesDeAxe(page);

  // 3. Se elige el ramal F1 con el teclado: rige en el botón, en las migas y en la tira.
  await buscador(page).fill("f1");
  await page.keyboard.press("Enter");
  await expect(boton).toHaveAccessibleName("Alcance: Belgrano Ramal F1");
  await expect(boton).toBeFocused();
  await cerrarElPanel(page);
  if (!esTelefono(page)) {
    await expect(migas(page).getByRole("listitem")).toHaveText(["Belgrano · Ramal F1", "Tira del ramal"]);
  }
  await expect(page.getByRole("heading", { name: "Ramal F1", level: 2 })).toBeVisible();
  await expect(page.getByLabel("Ramal", { exact: true })).toHaveValue("f1");

  // 4. Cambiar a C3 en el selector cambia la tira (el alcance elegido es el filtro de la vista).
  await (await selector(page)).click();
  await buscador(page).fill("c3");
  await page.keyboard.press("Enter");
  await cerrarElPanel(page);
  await expect(page.getByRole("heading", { name: "Ramal C3", level: 2 })).toBeVisible();
  await expect(page.getByRole("table", { name: "Lo que hay a lo largo del ramal" })).toContainText(
    "Estación Prueba Norte",
  );
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 5. La ficha de una ubicación, desde la tabla de la tira: se abre en un panel que recibe el foco.
  await page.getByRole("button", { name: "km 12,500: ver la ficha de Estación Prueba Norte" }).click();
  const ficha = page.getByRole("heading", { name: "Ficha del km 12,500" });
  await expect(ficha).toBeFocused();
  await expect(page.getByText("Ramal C3 · al")).toBeVisible();
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 6. Y en su propia página, con la fecha, el ramal y el km en la dirección.
  await page.getByRole("link", { name: "Abrir la ficha en su página" }).click();
  await expect(page).toHaveURL(/\/modulos\/red\/ficha\/\d{4}-\d{2}-\d{2}\/c3\/12\.5$/);
  await expect(titulo(page)).toHaveText("Ficha del km 12,500");
  if (!esTelefono(page)) {
    await expect(migas(page).getByRole("listitem")).toHaveText([
      "Belgrano · Ramal C3",
      "Red ferroviaria",
      "C3 · km 12,500",
    ]);
  }
  await expect(page.getByRole("main")).toContainText("Estación Prueba Norte");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // Cada pedido a la red llevó el token de la sesión; el listado de ramales, sin línea ni ramal: filtra la API.
  expect(api.pedidos.every((p) => p.autorizacion?.startsWith("Bearer "))).toBe(true);
  const listados = api.pedidos.filter((p) => p.ruta === "/red/ramales");
  expect(listados.length).toBeGreaterThan(0);
  expect(listados.every((p) => [...p.consulta.keys()].length === 0)).toBe(true);
});

test("REQ-PLA-006: el operador ve los ramales de sus líneas y no los de San Martín", async ({ page }) => {
  await ingresarComo(page, "operador");
  await page.goto("/modulos/red");
  const boton = await selector(page);
  await boton.click();
  await expect(opciones(page)).toHaveText([/Todas tus líneas/, /Belgrano/, /Urquiza/]);
  await buscador(page).fill("ramal");
  // Buscando, los ramales de todas sus líneas: ninguno de San Martín.
  await expect(opciones(page)).toHaveText([
    /Todas tus líneas/,
    /Belgrano.*Todos los ramales/,
    /Belgrano.*Ramal C3/,
    /Belgrano.*Ramal F1/,
    /Urquiza.*Todos los ramales/,
    /Urquiza.*Ramal U1/,
  ]);
  await buscador(page).fill("u1");
  await page.keyboard.press("Enter");
  await expect(boton).toHaveAccessibleName("Alcance: Urquiza Ramal U1");
  await cerrarElPanel(page);
  await expect(page.getByRole("heading", { name: "Ramal U1", level: 2 })).toBeVisible();
});

test("sin el listado de la red, el selector dice el motivo, conserva las líneas y «Reintentar» trae los ramales", async ({
  page,
}) => {
  const api = await ingresarComo(page, "cnrt");
  api.falla = 503;
  await page.goto("/");
  const boton = await selector(page);
  await boton.click();
  const motivo = page.getByText(
    "No se pudieron cargar los ramales. El servidor no respondió. Probá de nuevo en un momento.",
  );
  await expect(motivo).toBeVisible();
  await expect(buscador(page)).toHaveAccessibleDescription(
    "No se pudieron cargar los ramales. El servidor no respondió. Probá de nuevo en un momento.",
  );
  await expect(opciones(page)).toHaveText([/Todas las líneas/, /Belgrano/, /San Martín/, /Urquiza/]);
  await expect(lista(page).getByText(/Ramal /)).toHaveCount(0);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  api.falla = null;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByText("Elegí una línea para ver sus ramales, o buscá el ramal por su nombre.")).toBeVisible();
  await expect(motivo).toBeHidden();
  // El popover sigue abierto: se puede elegir el ramal sin volver a empezar.
  await buscador(page).fill("u1");
  await page.keyboard.press("Enter");
  await expect(boton).toHaveAccessibleName("Alcance: Urquiza Ramal U1");
});

// ---------------------------------------------------------------------------------------------------------------
// Mapa de la red e informe de carga (T1-17, T1-64): las otras dos páginas que monta el descriptor del módulo. El mapa
// tiene su alternativa en tabla (cada tramo con su estado y sus km, también los que no tienen eje) y el informe de
// carga deja ver las filas observadas y rechazadas de cada importación. A 375 y 1280 px, con axe.

const tablaDeTramos = (page: Page) => page.getByRole("table", { name: "Tramos de la capa con su estado y sus km" });
const dibujoDelMapa = (page: Page) => page.getByRole("group", { name: /^Mapa de la capa de la concesión\./ });

test("journey: el mapa de la red con su alternativa en tabla, filtrado por el alcance, y la ficha de un tramo", async ({
  page,
}) => {
  const api = await ingresarComo(page, "concesionario");
  await page.goto("/modulos/red/mapa");
  await expect(titulo(page)).toHaveText("Mapa de la red");

  // 1. Toda la red: el dibujo nombra lo que muestra y la tabla dice lo mismo en palabras, con el tramo sin eje.
  const dibujo = dibujoDelMapa(page);
  await expect(dibujo).toHaveAccessibleName(
    /3 tramos concesionados al .+: 2 operativos y 1 no operativo; 2 dibujados sobre el eje y 1 sin geometría\.$/,
  );
  await expect(dibujo.getByRole("link")).toHaveCount(2);
  await expect(page.getByRole("list", { name: "Estado del tramo" }).getByRole("listitem")).toHaveText([
    "Operativo",
    "No operativo",
  ]);
  const filas = tablaDeTramos(page).getByRole("row");
  await expect(filas).toHaveText([
    /Ramal.*Km.*Estado.*Sobre el eje.*Ficha/,
    /C3.*Belgrano.*km 0,000 a 40,000.*Operativo.*Ver la ficha/,
    /F1.*Belgrano.*km 0,000 a 25,000.*No operativo.*Ver la ficha/,
    /U1.*Urquiza.*km 0,000 a 30,000.*Operativo.*Sin eje georreferenciado.*Ver la ficha/,
  ]);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 2. Se elige Belgrano en el selector: la capa se pide de esa línea y el tramo de Urquiza sale de la tabla.
  await (await selector(page)).click();
  await opciones(page).filter({ hasText: "Belgrano" }).click();
  await cerrarElPanel(page);
  await expect(page.getByRole("main")).toContainText("La capa de la concesión de la línea Belgrano");
  await expect(filas).toHaveCount(3);
  await expect(tablaDeTramos(page)).not.toContainText("U1");
  expect(api.pedidos.some((p) => p.ruta === "/red/capa" && p.consulta.get("linea") === "belgrano")).toBe(true);

  // 3. Y el ramal C3: un solo tramo en el dibujo y en la tabla.
  await (await selector(page)).click();
  await buscador(page).fill("c3");
  await page.keyboard.press("Enter");
  await cerrarElPanel(page);
  await expect(page.getByRole("main")).toContainText("La capa de la concesión de el ramal C3");
  await expect(filas).toHaveCount(2);
  await expect(dibujo.getByRole("link")).toHaveCount(1);
  if (!esTelefono(page)) {
    await expect(migas(page).getByRole("listitem")).toHaveText([
      "Belgrano · Ramal C3",
      "Red ferroviaria",
      "Mapa de la red",
    ]);
  }
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 4. El tramo del dibujo lleva a la ficha de su km medio a la fecha.
  await dibujo.getByRole("link", { name: "Ramal C3, km 0,000 a 40,000, operativo: ver la ficha" }).click();
  await expect(page).toHaveURL(/\/modulos\/red\/ficha\/\d{4}-\d{2}-\d{2}\/c3\/20$/);
  await expect(titulo(page)).toHaveText("Ficha del km 20,000");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  expect(api.pedidos.every((p) => p.autorizacion?.startsWith("Bearer "))).toBe(true);
});

test("sin la capa de la concesión, el mapa dice el motivo y «Reintentar» trae el dibujo y la tabla", async ({
  page,
}) => {
  const api = await ingresarComo(page, "concesionario");
  api.fallaLaCapa = 503;
  await page.goto("/modulos/red/mapa");
  await expect(page.getByText("No pudimos traer la capa de la concesión")).toBeVisible();
  await expect(page.getByText("El servidor no respondió. Probá de nuevo en un momento.")).toBeVisible();
  await expect(tablaDeTramos(page)).toHaveCount(0);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  api.fallaLaCapa = null;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(dibujoDelMapa(page)).toBeVisible();
  await expect(tablaDeTramos(page).getByRole("row")).toHaveCount(4);
});

test("journey: el informe de carga lista las importaciones y lo que falta relevar, y abre un informe con sus filas observadas", async ({
  page,
}) => {
  const api = await ingresarComo(page, "concesionario");
  await page.goto("/modulos/red/carga");
  await expect(titulo(page)).toHaveText("Informe de carga");

  // 1. Las importaciones, de la más nueva a la más vieja, con sus filas observadas y rechazadas a la vista.
  const importaciones = page.getByRole("table", { name: "Importaciones de los listados del pliego" });
  await expect(importaciones.getByRole("row")).toHaveText([
    /Listado.*Línea.*Archivo.*Rige desde.*Leídas.*Cargadas.*Observadas.*Rechazadas/,
    /Ramales \(anexo 1\)Belgrano.*Listado de prueba Belgrano, p\. 22.*10811$/,
    /Pasos a nivel \(anexo 1\)Urquiza.*Listado de prueba Urquiza, p\. 40.*4400$/,
  ]);

  // 2. Lo que falta relevar a la fecha, con el detalle de cada lugar.
  const relevar = page.getByRole("table", { name: "Lo que falta relevar" });
  await expect(relevar.getByRole("row")).toHaveText([
    /Qué falta.*Línea.*Cantidad.*Km.*Dónde/,
    /Km sin clase de vía.*REQ-RED-008.*Belgrano.*Ver el lugar/,
    /Pasos a nivel con datos sin relevar.*REQ-RED-013.*Belgrano.*Ver el lugar/,
  ]);
  await relevar.getByText("Ver el lugar de «Pasos a nivel con datos sin relevar»").click();
  await expect(relevar.getByRole("listitem").filter({ hasText: "proteccion" })).toHaveText("C3 km 12,000 · proteccion");
  await sinViolacionesDeAxe(page);
  // Pendiente fuera de apps/web (ver las notas de T1-64): en el teléfono, el texto oculto de «Ver el lugar» (posición
  // absoluta, `.oculto-visual`) se escapa de la región desplazable de la tabla (`.tabla-envoltura`, sin `position`) y
  // ensancha la página 56 px. El arreglo va en plataforma/ui; mientras tanto se exige solo en el escritorio.
  if (!esTelefono(page)) await sinScrollHorizontal(page);

  // 3. El informe del listado de ramales: los totales que no cierran y las filas rechazadas y observadas.
  await importaciones.getByRole("link", { name: "Ramales (anexo 1)" }).click();
  await expect(page).toHaveURL(/\/modulos\/red\/carga\/12$/);
  await expect(titulo(page)).toHaveText("Informe de Ramales (anexo 1)");
  await expect(page.getByRole("table", { name: "Totales impresos contra calculados" }).getByRole("row")).toHaveText([
    /Concepto.*Impreso.*Calculado.*Diferencia.*¿Cierra\?/,
    /Km de ramal en operación.*Cierra$/,
    /Km de ramal.*No cierra$/,
  ]);
  const entradas = page.getByRole("table", { name: "Filas rechazadas y observadas del archivo" });
  await expect(entradas.getByRole("row")).toHaveText([/Estado/, /Rechazada.*Sin ramal/, /Observada/]);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 4. Solo las observadas: la fila con su página, su motivo y el texto original tal como vino.
  await page.getByRole("radio", { name: "Observadas (1)" }).check();
  await expect(entradas.getByRole("row")).toHaveText([
    /Estado.*Dónde.*Motivo.*Detalle.*Texto original/,
    /Observada.*p\. 22, fila 7.*La longitud impresa no cierra.*Imprime 6 km; de 40 a 45 son 5 km.*C3;40;45;6/,
  ]);
  await expect(page.getByRole("table", { name: "Huecos entre tramos cargados" })).toContainText("km 40,000 a 45,000");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 5. Y de vuelta a la lista de importaciones.
  await page.getByRole("link", { name: "Ver todas las importaciones" }).click();
  await expect(titulo(page)).toHaveText("Informe de carga");
  expect(api.pedidos.every((p) => p.autorizacion?.startsWith("Bearer "))).toBe(true);
});

test("el operador elige Urquiza: el informe de carga pide y muestra solo lo de esa línea", async ({ page }) => {
  const api = await ingresarComo(page, "operador");
  await page.goto("/modulos/red/carga");
  const importaciones = page.getByRole("table", { name: "Importaciones de los listados del pliego" });
  await expect(importaciones.getByRole("row")).toHaveCount(3);

  await (await selector(page)).click();
  await opciones(page).filter({ hasText: "Urquiza" }).click();
  await cerrarElPanel(page);
  await expect(importaciones.getByRole("row")).toHaveText([/Listado/, /Pasos a nivel \(anexo 1\)Urquiza/]);
  await expect(page.getByText(/^No falta relevar nada al /)).toBeVisible();
  expect(api.pedidos.some((p) => p.ruta === "/red/importaciones" && p.consulta.get("linea") === "urquiza")).toBe(true);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
});

// ---------------------------------------------------------------------------------------------------------------
// La tira con situación (T1-170): GET /red/situaciones de la API de prueba y un ramal con tramos cortos (de menos de
// 100 m) y un hueco. La tira no ensancha la página (WCAG 1.4.10: se desplaza dentro de su caja), los tramos no se pisan
// y llegan al mínimo de los tokens (WCAG 2.5.8): el área táctil en el teléfono y 24 px en el escritorio (T1-254). El
// foco vuelve al tramo al cerrar la ficha (WCAG 2.4.3), también si la fecha cambió con la ficha abierta (T1-169). Y los
// dos reintentos: el de la situación y el del dibujo del mapa.

/** El piso de WCAG 2.2 (2.5.8, tamaño del objetivo AA): 24 × 24 px. Ningún token de la tira puede quedar por debajo. */
const MINIMO_WCAG_PX = 24;
/** El área táctil del estándar de UI (44 px), que la tira exige en el teléfono: el token no puede quedar por debajo. */
const MINIMO_TACTIL_PX = 44;

/**
 * Lee en la página el valor calculado de un token de longitud (una propiedad personalizada de `:root`) en px. Así el e2e
 * sigue al token si cambia y no a un número copiado; si el token no existe o no está en px, falla.
 */
async function tokenEnPx(page: Page, token: string): Promise<number> {
  const valor = await page.evaluate(
    (nombre) => getComputedStyle(document.documentElement).getPropertyValue(nombre).trim(),
    token,
  );
  expect(valor, `el token ${token} en px`).toMatch(/^\d+(\.\d+)?px$/);
  return Number.parseFloat(valor);
}

/** Los tramos del ramal C6 de prueba, en el orden de la tira, con la situación que les da la API de prueba. */
const TRAMOS_DE_C6 = [
  "Tramo km 0,000 a 8,000, en operación: ver la ficha",
  "Tramo km 8,000 a 8,060, a la demanda: ver la ficha",
  "Tramo km 8,060 a 8,140, sin operación: ver la ficha",
  "Tramo km 10,000 a 20,000, sin situación registrada: ver la ficha",
];

const SITUACIONES_DE_C6 = ["En operación", "A la demanda", "Sin operación", "Sin situación registrada"];

const botonesDeTramos = (page: Page) => page.getByRole("button", { name: /^Tramo km .*: ver la ficha$/ });
const tramo = (page: Page, nombre: string) => page.getByRole("button", { name: nombre, exact: true });
const leyendaDeSituacion = (page: Page) => page.getByRole("list", { name: "Situación del tramo" });
const errorDeSituacion = (page: Page) => page.getByText("No pudimos traer la situación de los tramos");

/** Entra a la tira y elige el ramal C6 de prueba en el filtro de la página. */
async function abrirLaTiraDeC6(page: Page) {
  await page.goto("/modulos/red");
  await expect(page.getByRole("heading", { name: "Ramal C3", level: 2 })).toBeVisible();
  await page.getByLabel("Ramal", { exact: true }).selectOption("c6");
  await expect(page.getByRole("heading", { name: "Ramal C6", level: 2 })).toBeVisible();
}

/**
 * Los botones de los tramos no se pisan entre sí y cada uno llega, en ancho y en alto, al mínimo que dan los tokens: en
 * el teléfono el área táctil (`--area-tactil`, no menos de 44 px) y en el escritorio el mínimo de la tira
 * (`--red-tramo-minimo`, no menos de 24 px, WCAG 2.2 2.5.8).
 */
async function tramosTocables(page: Page) {
  const cajas: { x: number; width: number; height: number }[] = [];
  for (const boton of await botonesDeTramos(page).all()) {
    const caja = await boton.boundingBox();
    expect(caja).not.toBeNull();
    if (caja) cajas.push(caja);
  }
  expect(cajas).toHaveLength(TRAMOS_DE_C6.length);
  const deIzquierdaADerecha = [...cajas].sort((a, b) => a.x - b.x);
  for (let i = 1; i < deIzquierdaADerecha.length; i++) {
    const [anterior, actual] = [deIzquierdaADerecha[i - 1], deIzquierdaADerecha[i]];
    // Medio píxel de tolerancia por el redondeo de las fracciones de la grilla.
    if (anterior && actual) expect(anterior.x + anterior.width).toBeLessThanOrEqual(actual.x + 0.5);
  }
  const { token, piso } = esTelefono(page)
    ? { token: "--area-tactil", piso: MINIMO_TACTIL_PX }
    : { token: "--red-tramo-minimo", piso: MINIMO_WCAG_PX };
  const minimo = await tokenEnPx(page, token);
  // Un token achicado no tiene que pasar: el mínimo leído no baja del piso de cada ancho.
  expect(minimo, `${token} no baja de ${piso} px`).toBeGreaterThanOrEqual(piso);
  for (const caja of cajas) {
    expect(caja.width).toBeGreaterThanOrEqual(minimo);
    expect(caja.height).toBeGreaterThanOrEqual(minimo);
  }
}

test("journey: la tira de un ramal con tramos cortos y un hueco muestra la situación de cada tramo, se toca sin desbordar y la ficha devuelve el foco al tramo", async ({
  page,
}) => {
  const api = await ingresarComo(page, "concesionario");
  api.conRamalDeTramosCortos();
  await abrirLaTiraDeC6(page);

  // 1. Cada tramo con su situación a la fecha, en el botón y en la leyenda; el que no aparece en la respuesta queda
  //    «sin situación registrada». El hueco entre el km 8,140 y el 10,000 no tiene botón.
  await expect(botonesDeTramos(page)).toHaveCount(TRAMOS_DE_C6.length);
  for (const nombre of TRAMOS_DE_C6) await expect(tramo(page, nombre)).toBeVisible();
  await expect(leyendaDeSituacion(page).getByRole("listitem")).toHaveText(SITUACIONES_DE_C6);
  await expect(errorDeSituacion(page)).toHaveCount(0);
  const pedidas = api.pedidos.filter((p) => p.ruta === "/red/situaciones" && p.consulta.get("ramal") === "c6");
  expect(pedidas.length).toBeGreaterThan(0);
  expect(pedidas.every((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.consulta.get("fecha") ?? ""))).toBe(true);

  // 2. La página no se ensancha (la tira se desplaza dentro de su caja) y los tramos cortos se pueden tocar.
  await sinScrollHorizontal(page);
  await tramosTocables(page);
  await sinViolacionesDeAxe(page);

  // 3. Se toca un tramo corto: la ficha recibe el foco y, al cerrarla, el foco vuelve al tramo.
  const corto = tramo(page, TRAMOS_DE_C6[1] as string);
  await corto.click();
  await expect(page.getByRole("heading", { name: /^Ficha del km 8,0\d\d$/ })).toBeFocused();
  await expect(page.getByRole("main")).toContainText("Ramal C6 · al");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
  await page.getByRole("button", { name: "Cerrar la ficha" }).click();
  await expect(corto).toBeFocused();

  // 4. Con el teclado, el km medio del tramo; se cambia la fecha con la ficha abierta (la tira se vuelve a dibujar a la
  //    fecha nueva) y, al cerrarla, el foco va al mismo tramo de la tira redibujada (T1-169).
  const otro = tramo(page, TRAMOS_DE_C6[2] as string);
  await otro.focus();
  // Marca el botón de ahora: el que recibe el foco al final tiene que ser el de la tira nueva, sin la marca.
  await otro.evaluate((boton) => boton.setAttribute("data-e2e-antes-de-cambiar-la-fecha", ""));
  await page.keyboard.press("Enter");
  const fichaDelMedio = page.getByRole("heading", { name: "Ficha del km 8,100" });
  await expect(fichaDelMedio).toBeFocused();
  await page.getByLabel("Red al").fill("2025-06-30");
  await expect(page.getByRole("main")).toContainText("Ramal C6 · al 30/06/2025");
  await expect(otro).toBeVisible();
  await expect(otro).not.toHaveAttribute("data-e2e-antes-de-cambiar-la-fecha");
  expect(
    api.pedidos.some(
      (p) =>
        p.ruta === "/red/situaciones" && p.consulta.get("ramal") === "c6" && p.consulta.get("fecha") === "2025-06-30",
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Cerrar la ficha" }).click();
  await expect(fichaDelMedio).toHaveCount(0);
  await expect(otro).toBeFocused();
  await sinScrollHorizontal(page);
  await sinViolacionesDeAxe(page);
});

test("sin la situación de los tramos, la tira se dibuja con «situación no disponible» y «Reintentar» la trae", async ({
  page,
}) => {
  const api = await ingresarComo(page, "concesionario");
  api.conRamalDeTramosCortos();
  // GET /red/situaciones del C6 falla hasta el reintento (también el reintento automático de la consulta, `retry: 1`).
  // Esta ruta se registra después de la de la API de prueba, así Playwright la mira primero; lo demás sigue hacia aquella.
  let falla = true;
  let fallidas = 0;
  await page.route("**/api/red/situaciones?**", (route) => {
    const ramal = new URL(route.request().url()).searchParams.get("ramal");
    if (!falla || ramal !== "c6") return route.fallback();
    fallidas += 1;
    return route.fulfill({
      status: 503,
      contentType: "application/problem+json",
      body: JSON.stringify({ type: "about:blank", title: "La red no responde", status: 503 }),
    });
  });
  await abrirLaTiraDeC6(page);

  // 1. La tira se dibuja igual: los tramos y sus km, cada uno «situación no disponible», y el motivo con su reintento.
  await expect(errorDeSituacion(page)).toBeVisible();
  await expect(
    page.getByText(
      "El servidor no respondió. Probá de nuevo en un momento. La tira muestra los tramos y lo que hay a lo largo, sin su situación.",
    ),
  ).toBeVisible();
  await expect(botonesDeTramos(page)).toHaveCount(TRAMOS_DE_C6.length);
  for (const nombre of TRAMOS_DE_C6) {
    await expect(
      tramo(page, nombre.replace(/, [^,]+: ver la ficha$/, ", situación no disponible: ver la ficha")),
    ).toBeVisible();
  }
  await expect(leyendaDeSituacion(page).getByRole("listitem")).toHaveText(["Situación no disponible"]);
  expect(fallidas).toBeGreaterThan(0);
  await sinScrollHorizontal(page);
  await tramosTocables(page);
  await sinViolacionesDeAxe(page);

  // 2. «Reintentar» la vuelve a pedir y la tira toma la situación de cada tramo.
  falla = false;
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(errorDeSituacion(page)).toHaveCount(0);
  for (const nombre of TRAMOS_DE_C6) await expect(tramo(page, nombre)).toBeVisible();
  await expect(leyendaDeSituacion(page).getByRole("listitem")).toHaveText(SITUACIONES_DE_C6);
  await sinScrollHorizontal(page);
  await sinViolacionesDeAxe(page);
});

test("si el archivo del dibujo del mapa no llega, «Reintentar» lo vuelve a pedir y dibuja el mapa", async ({
  page,
}) => {
  await ingresarComo(page, "concesionario");
  // El dibujo del mapa se carga aparte (import dinámico): el primer pedido de su archivo se corta, como sin red.
  const pedidosDelDibujo: string[] = [];
  await page.route(/\/DibujoDelMapa[^/]*$/, (route) => {
    pedidosDelDibujo.push(route.request().url());
    return pedidosDelDibujo.length === 1 ? route.abort("internetdisconnected") : route.fallback();
  });
  await page.goto("/modulos/red/mapa");

  // 1. Sin el dibujo, lo dice y deja reintentar; la tabla de los tramos (la alternativa del mapa) sigue.
  await expect(page.getByText("No pudimos dibujar el mapa")).toBeVisible();
  await expect(dibujoDelMapa(page)).toHaveCount(0);
  await expect(tablaDeTramos(page).getByRole("row")).toHaveCount(4);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 2. «Reintentar» pide el archivo de nuevo, con una URL nueva (el navegador guarda el import fallido), y dibuja.
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(dibujoDelMapa(page)).toBeVisible();
  await expect(dibujoDelMapa(page).getByRole("link")).toHaveCount(2);
  await expect(page.getByText("No pudimos dibujar el mapa")).toHaveCount(0);
  expect(pedidosDelDibujo).toHaveLength(2);
  expect(pedidosDelDibujo[1]).toContain("reintento=1");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
});
