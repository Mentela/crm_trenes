import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { conSesionIniciada } from "./oidc-falso.ts";

// Marco tipo panel (T0-32, docs/diseno/layout-panel.md): barra lateral con la identidad de previ, colapsable y
// recordada; cabecera fina con migas; dos anchos de contenido; en el teléfono, cabecera con menú, título y búsqueda.
// Cada test corre a 375 y 1280 px (playwright.config.ts) y verifica lo que corresponde a cada ancho.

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

const barra = (page: Page) => page.getByRole("complementary", { name: "Barra lateral" });
const migas = (page: Page) => page.getByRole("navigation", { name: "Ruta de navegación" });

/** La barra lateral completa: fija en escritorio; en el teléfono, el panel que abre «Menú». */
async function barraCompleta(page: Page): Promise<Locator> {
  if (!esTelefono(page)) return barra(page);
  await page.getByRole("banner").getByRole("button", { name: "Menú" }).click();
  const panel = page.getByRole("dialog", { name: "Menú" });
  await expect(panel).toBeVisible();
  return panel;
}

test.beforeEach(async ({ page }) => {
  await conSesionIniciada(page, "concesionario");
  await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
});

test("la identidad de previ vive arriba de la barra lateral y la banda a todo el ancho desaparece", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".banda")).toHaveCount(0);
  // La cabecera es fina, sin color de marca: superficie con filete inferior.
  await expect(page.getByRole("banner")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const identidad = (await barraCompleta(page)).getByRole("link", { name: /CRM ferroviario/ });
  await expect(identidad).toContainText("Belgrano · San Martín · Urquiza");
  // Isologo blanco sobre la baldosa en azul noche de previ, sin recolorear (compromiso de marca).
  const isologo = identidad.getByRole("img", { name: "previ" });
  await expect(isologo).toHaveAttribute("src", "/marca/previ-isologo-blanco.svg");
  expect(await isologo.evaluate((img) => getComputedStyle(img).filter)).toBe("none");
  await expect(identidad.locator(".identidad__baldosa")).toHaveCSS("background-color", "rgb(8, 16, 37)");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
});

test("la barra se colapsa con su botón y con Ctrl+B, muestra tooltips y lo recuerda al recargar", async ({ page }) => {
  await page.goto("/modulos/sucesos");
  if (esTelefono(page)) {
    // En el teléfono la barra es un panel que se abre y se cierra: no hay columna que colapsar.
    const panel = await barraCompleta(page);
    await expect(panel.getByRole("button", { name: /barra lateral/ })).toHaveCount(0);
    return;
  }
  const boton = page.getByRole("button", { name: "Contraer barra lateral" });
  await expect(boton).toHaveAttribute("aria-expanded", "true");
  await expect(boton).toHaveAttribute("aria-controls", "barra-lateral");
  const anchoAbierta = (await barra(page).boundingBox())?.width ?? 0;
  await boton.click();

  const expandir = page.getByRole("button", { name: "Expandir barra lateral" });
  await expect(expandir).toHaveAttribute("aria-expanded", "false");
  await expect.poll(async () => (await barra(page).boundingBox())?.width ?? 0).toBeLessThan(anchoAbierta / 3);
  // Columna de íconos: los nombres siguen siendo el nombre accesible y aparecen como tooltip al pasar.
  const trafico = barra(page).getByRole("link", { name: /Tráfico/ });
  await trafico.hover();
  const tooltip = trafico.locator(".nav__nombre");
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toHaveCSS("opacity", "1");
  const caja = await tooltip.boundingBox();
  const columna = await barra(page).boundingBox();
  expect(caja?.x ?? 0).toBeGreaterThanOrEqual((columna?.x ?? 0) + (columna?.width ?? 0));
  await sinViolacionesDeAxe(page);

  await page.reload();
  await expect(page.getByRole("button", { name: "Expandir barra lateral" })).toHaveAttribute("aria-expanded", "false");

  await page.locator("body").press("Control+b");
  await expect(page.getByRole("button", { name: "Contraer barra lateral" })).toHaveAttribute("aria-expanded", "true");
  await page.reload();
  await expect(page.getByRole("button", { name: "Contraer barra lateral" })).toBeVisible();
});

test("el ítem activo lleva aria-current, fondo sutil, texto más pesado y filete de 2 px de acción", async ({
  page,
}) => {
  await page.goto("/modulos/trafico");
  const navegacion = (await barraCompleta(page)).getByRole("navigation", { name: "Módulos" });
  const activo = navegacion.getByRole("link", { name: /Tráfico/ });
  await expect(activo).toHaveAttribute("aria-current", "page");
  await expect(navegacion.locator('[aria-current="page"]')).toHaveCount(1);
  const estilo = await activo.evaluate((el) => {
    const e = getComputedStyle(el);
    return { fondo: e.backgroundColor, peso: Number(e.fontWeight), sombra: e.boxShadow };
  });
  expect(estilo.fondo).toBe("rgb(243, 245, 248)");
  expect(estilo.peso).toBeGreaterThanOrEqual(500);
  // Filete de 2 px del azul de acción (#1f3fbf) a la izquierda.
  expect(estilo.sombra).toBe("rgb(31, 63, 191) 2px 0px 0px 0px inset");
});

test("las migas son navegables y cada ruta usa su ancho", async ({ page }) => {
  // Un módulo todavía sin pantallas (ERP, etapa 4): sucesos ya monta las suyas (T1-65).
  await page.goto("/modulos/erp/nuevo");
  await expect(page.getByRole("main")).toHaveAttribute("data-ancho", "lectura");
  if (esTelefono(page)) {
    // En el teléfono las migas se reducen al último tramo con «atrás» (test de la cabecera del teléfono).
    await expect(migas(page)).toBeHidden();
    await expect(page.getByRole("banner").locator(".cabecera__titulo")).toHaveText("Nuevo registro");
    return;
  }
  const ruta = migas(page);
  await expect(ruta.getByRole("listitem")).toHaveText(["Todas las líneas", "Integración con el ERP", "Nuevo registro"]);
  await expect(ruta.getByText("Nuevo registro")).toHaveAttribute("aria-current", "page");

  await ruta.getByRole("link", { name: "Integración con el ERP" }).click();
  await expect(page).toHaveURL(/\/modulos\/erp$/);
  await expect(ruta.getByRole("listitem")).toHaveText(["Todas las líneas", "Integración con el ERP"]);

  await ruta.getByRole("link", { name: "Todas las líneas" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(ruta.getByRole("listitem")).toHaveText(["Todas las líneas", "Panorama"]);
  await expect(page.getByRole("main")).toHaveAttribute("data-ancho", "completo");
  // El panorama es un tablero: el contenido usa todo el ancho que deja la barra.
  const main = await page.getByRole("main").boundingBox();
  const cabecera = await page.getByRole("banner").boundingBox();
  expect(Math.round(main?.width ?? 0)).toBe(Math.round(cabecera?.width ?? 0));
  // La cabecera tiene el disparador del menú de comandos (T0-34) y la hora oficial.
  await expect(page.getByRole("banner").getByRole("button", { name: /Buscar/ })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("timer", { name: /Hora oficial/ })).toBeVisible();
});

test("a 1280 × 900 la barra entra sin scroll; más baja, la navegación se desplaza sola", async ({ page }) => {
  await page.goto("/");
  if (esTelefono(page)) {
    // En el teléfono la barra no está fija: abre como panel, que se desplaza entero.
    await expect(barra(page)).toBeHidden();
    return;
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  const nav = barra(page).getByRole("navigation", { name: "Módulos" });
  const medir = () =>
    nav.evaluate((el) => {
      const contenedor = el.closest(".lateral__desplazable") as HTMLElement;
      return { alto: contenedor.clientHeight, contenido: contenedor.scrollHeight };
    });
  const alto900 = await medir();
  expect(alto900.contenido).toBeLessThanOrEqual(alto900.alto);
  // El pie de la barra (cuenta y colapsar) queda a la vista.
  await expect(page.getByRole("button", { name: "Contraer barra lateral" })).toBeInViewport();

  await page.setViewportSize({ width: 1280, height: 560 });
  const alto560 = await medir();
  expect(alto560.contenido).toBeGreaterThan(alto560.alto);
  const antes = await page.getByRole("banner").boundingBox();
  await nav.getByRole("link", { name: /Publicación web/ }).scrollIntoViewIfNeeded();
  await expect(nav.getByRole("link", { name: /Publicación web/ })).toBeInViewport();
  expect(await page.getByRole("banner").boundingBox()).toEqual(antes);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page.getByRole("button", { name: "Contraer barra lateral" })).toBeInViewport();
});

test("en el teléfono: cabecera con menú, título con «atrás» y búsqueda como ícono; la barra abre como panel", async ({
  page,
}) => {
  await page.goto("/modulos/erp/nuevo");
  const cabecera = page.getByRole("banner");
  if (!esTelefono(page)) {
    // En escritorio la barra está a la vista y la cabecera lleva las migas: no hay menú, título ni «atrás».
    await expect(cabecera.getByRole("button", { name: "Menú" })).toBeHidden();
    await expect(cabecera.locator(".cabecera__titulo")).toBeHidden();
    await expect(migas(page)).toBeVisible();
    return;
  }
  await expect(cabecera.locator(".cabecera__titulo")).toHaveText("Nuevo registro");
  await expect(migas(page)).toBeHidden();
  await expect(cabecera.getByRole("button", { name: "Buscar" })).toBeVisible();
  await expect(cabecera.getByRole("timer")).toHaveCount(0);
  await expect(barra(page)).toBeHidden();
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  await cabecera.getByRole("link", { name: "Volver a Integración con el ERP" }).click();
  await expect(page).toHaveURL(/\/modulos\/erp$/);
  await expect(cabecera.locator(".cabecera__titulo")).toHaveText("Integración con el ERP");

  const menu = cabecera.getByRole("button", { name: "Menú" });
  await menu.click();
  const panel = page.getByRole("dialog", { name: "Menú" });
  await expect(panel).toBeVisible();
  // Adentro: la identidad, el alcance, la navegación y la cuenta.
  await expect(panel.getByRole("link", { name: /CRM ferroviario/ })).toBeVisible();
  await expect(panel.getByText("Todas las líneas")).toBeVisible();
  await expect(panel.getByRole("navigation", { name: "Módulos" }).getByRole("link")).toHaveCount(19);
  await expect(panel.getByText("Centro de Control")).toBeVisible();
  await expect(panel.getByRole("link", { name: /Integración con el ERP/ })).toHaveAttribute("aria-current", "page");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(menu).toBeFocused();
});

test("en el panorama no hay a dónde volver y nada se desborda", async ({ page }) => {
  await page.goto("/");
  const cabecera = page.getByRole("banner");
  await expect(cabecera.getByRole("link", { name: /^Volver a/ })).toHaveCount(0);
  if (esTelefono(page)) await expect(cabecera.locator(".cabecera__titulo")).toHaveText("Panorama");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
});

test("la hoja de atajos abre con «?» y con «Ayuda», y lista el de la barra", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("heading", { level: 1 }).click();
  await page.keyboard.press("?");
  const hoja = page.getByRole("dialog", { name: "Atajos de teclado" });
  await expect(hoja).toBeVisible();
  await expect(hoja).toContainText("Contraer o expandir la barra lateral");
  await sinViolacionesDeAxe(page);
  await page.keyboard.press("Escape");
  await expect(hoja).toBeHidden();

  const ayuda = (await barraCompleta(page)).getByRole("button", { name: "Ayuda" });
  await ayuda.click();
  await expect(hoja).toBeVisible();
  await hoja.getByRole("button", { name: "Cerrar" }).click();
  await expect(hoja).toBeHidden();
});

test("una dirección que no existe lo dice en las migas o en el título", async ({ page }) => {
  await page.goto("/modulos/no-existe");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No encontramos esta página");
  if (esTelefono(page)) {
    await expect(page.getByRole("banner").locator(".cabecera__titulo")).toHaveText("Página no encontrada");
    return;
  }
  await expect(migas(page).getByRole("listitem")).toHaveText(["Todas las líneas", "Página no encontrada"]);
});
