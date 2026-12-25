import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { conSesionIniciada, type NombreDeUsuario } from "./oidc-falso.ts";

// Selector de alcance línea › ramal (T0-33, docs/diseno/layout-panel.md §3 y §5): botón con línea y ramal que abre un
// buscador con la lista (combobox + listbox), solo con lo que permite el login (REQ-PLA-006), recordado por usuario,
// leído por las migas y las rutas. Cada test corre a 375 y 1280 px (playwright.config.ts).
//
// Acá el selector se prueba con lo que dice el token y la red ferroviaria sin responder: los ramales salen de los
// claims y el selector dice por qué no hay listado. Con el listado de la red (T1-63, ADR 0014), red.spec.ts.

const NORMAS_AXE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 0) < 960;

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
  await conSesionIniciada(page, usuario);
  await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
  await page.route("**/api/red/ramales", (ruta) =>
    ruta.fulfill({ status: 503, contentType: "application/problem+json", body: '{"status":503}' }),
  );
}

const SIN_LISTADO = "No se pudieron cargar los ramales. El servidor no respondió. Probá de nuevo en un momento.";

/** La barra con el selector: fija en escritorio; en el teléfono, el panel que abre «Menú». */
async function barra(page: Page): Promise<Locator> {
  if (!esTelefono(page)) return page.getByRole("complementary", { name: "Barra lateral" });
  await page.getByRole("banner").getByRole("button", { name: "Menú" }).click();
  const panel = page.getByRole("dialog", { name: "Menú" });
  await expect(panel).toBeVisible();
  return panel;
}

const disparador = (barra: Locator) => barra.getByRole("button", { name: /^Alcance:/ });
const buscador = (page: Page) => page.getByRole("combobox", { name: "Buscar línea o ramal" });
const lista = (page: Page) => page.getByRole("listbox", { name: "Líneas y ramales" });
const migas = (page: Page) => page.getByRole("navigation", { name: "Ruta de navegación" });

/** Las opciones que se pueden elegir, con su línea y su ramal. */
const habilitadas = (page: Page) => lista(page).locator('[role="option"]:not([aria-disabled="true"])');

test("se elige línea con el teclado, lo leen las migas y la página, y se recuerda al recargar", async ({ page }) => {
  // Un módulo todavía sin pantallas (ERP, etapa 4): sucesos ya monta las suyas (T1-65).
  await ingresarComo(page, "concesionario");
  await page.goto("/modulos/erp");
  let lateral = await barra(page);
  const boton = disparador(lateral);
  await expect(boton).toHaveAccessibleName("Alcance: Todas las líneas Todos los ramales");
  await expect(boton).toHaveAttribute("aria-expanded", "false");

  await boton.focus();
  await page.keyboard.press("Enter");
  await expect(buscador(page)).toBeFocused();
  await expect(boton).toHaveAttribute("aria-expanded", "true");
  await expect(habilitadas(page)).toHaveCount(4);
  await expect(lista(page).getByRole("option", { selected: true })).toContainText("Todas las líneas");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // Esc cierra sin cambiar nada y devuelve el foco (en el teléfono, sin cerrar el panel).
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(lista(page)).toBeHidden();
  await expect(boton).toBeFocused();
  await expect(boton).toHaveAccessibleName("Alcance: Todas las líneas Todos los ramales");
  if (esTelefono(page)) await expect(page.getByRole("dialog", { name: "Menú" })).toBeVisible();

  // Flecha abajo en el botón también abre; dos flechas y Enter eligen San Martín.
  await page.keyboard.press("ArrowDown");
  await expect(buscador(page)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const activa = await buscador(page).getAttribute("aria-activedescendant");
  await expect(page.locator(`[id="${activa}"]`)).toContainText("San Martín");
  await page.keyboard.press("Enter");
  await expect(lista(page)).toBeHidden();
  await expect(boton).toBeFocused();
  await expect(boton).toHaveAccessibleName("Alcance: San Martín Todos los ramales");

  // La página y las migas leen el mismo alcance.
  await expect(page.getByRole("main")).toContainText("Va a mostrar lo de San Martín");
  if (!esTelefono(page)) {
    await expect(migas(page).getByRole("listitem")).toHaveText(["San Martín", "Integración con el ERP"]);
  }

  await page.reload();
  lateral = await barra(page);
  await expect(disparador(lateral)).toHaveAccessibleName("Alcance: San Martín Todos los ramales");
  await expect(page.getByRole("main")).toContainText("Va a mostrar lo de San Martín");
});

test("el buscador ignora tildes y dice cuando no encuentra nada", async ({ page }) => {
  await ingresarComo(page, "concesionario");
  await page.goto("/");
  await disparador(await barra(page)).click();
  await buscador(page).fill("martin");
  await expect(habilitadas(page)).toHaveCount(1);
  await expect(habilitadas(page)).toContainText("San Martín");
  await buscador(page).fill("roca");
  await expect(page.getByRole("status").filter({ hasText: "Sin resultados para «roca»." })).toBeVisible();
  await expect(lista(page)).toHaveCount(0);
  await sinViolacionesDeAxe(page);
  await buscador(page).fill("urq");
  await page.keyboard.press("Enter");
  if (!esTelefono(page)) await expect(migas(page).getByRole("listitem").first()).toHaveText("Urquiza");
});

test("REQ-PLA-006: la CNRT ve las tres líneas y, sin el listado de la red, el motivo en lugar de ramales de ejemplo", async ({
  page,
}) => {
  await ingresarComo(page, "cnrt");
  await page.goto("/");
  await disparador(await barra(page)).click();
  await expect(habilitadas(page)).toHaveText([/Todas las líneas/, /Belgrano/, /San Martín/, /Urquiza/]);
  // T0-33 dejaba «Todos los ramales» deshabilitado hasta que existiera el listado; desde T1-63 se pide a la red y,
  // si no responde, el selector lo dice y ofrece reintentar.
  await expect(lista(page).getByRole("option", { name: "Todos los ramales", exact: true })).toHaveCount(0);
  await expect(buscador(page)).toHaveAccessibleDescription(SIN_LISTADO);
  await expect(page.getByRole("dialog", { name: "Elegir alcance" }).getByRole("button")).toHaveText(["Reintentar"]);
  await expect(lista(page).getByText(/Ramal /)).toHaveCount(0);
  await sinViolacionesDeAxe(page);
});

test("REQ-PLA-006: el subcontratista solo ve Belgrano y su ramal c3", async ({ page }) => {
  await ingresarComo(page, "subcontratista");
  await page.goto("/modulos/erp");
  const boton = disparador(await barra(page));
  await expect(boton).toHaveAccessibleName("Alcance: Belgrano Ramal c3");
  await boton.click();
  await expect(habilitadas(page)).toHaveCount(1);
  await expect(habilitadas(page)).toContainText("Belgrano");
  await expect(habilitadas(page)).toContainText("Ramal c3");
  await expect(lista(page).getByRole("option", { name: "Todos los ramales", exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("main")).toContainText("Va a mostrar lo de Belgrano · Ramal c3");
});

test("REQ-PLA-006: el operador solo ve sus líneas, sin San Martín", async ({ page }) => {
  await ingresarComo(page, "operador");
  await page.goto("/");
  await disparador(await barra(page)).click();
  await expect(habilitadas(page)).toHaveText([/Todas tus líneas/, /Belgrano/, /Urquiza/]);
});

test("colapsada la barra, el selector es la sigla de la línea y el popover abre al costado", async ({ page }) => {
  await ingresarComo(page, "concesionario");
  await page.goto("/");
  if (esTelefono(page)) {
    // En el teléfono la barra es un panel que no se colapsa: el selector muestra línea y ramal completos.
    await expect(disparador(await barra(page))).toHaveAccessibleName("Alcance: Todas las líneas Todos los ramales");
    return;
  }
  await page.locator("body").press("Control+b");
  const lateral = page.getByRole("complementary", { name: "Barra lateral" });
  const boton = disparador(lateral);
  await expect(boton.getByText("Todas", { exact: true })).toBeVisible();
  await boton.click();
  await buscador(page).fill("belgrano");
  await page.keyboard.press("Enter");
  await expect(boton.getByText("LB", { exact: true })).toBeVisible();
  await expect(boton).toHaveAccessibleName("Alcance: Belgrano Todos los ramales");

  await boton.click();
  const popover = page.getByRole("dialog", { name: "Elegir alcance" });
  const caja = await popover.boundingBox();
  const columna = await lateral.boundingBox();
  expect(caja?.x ?? 0).toBeGreaterThanOrEqual((columna?.x ?? 0) + (columna?.width ?? 0));
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
});
