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
