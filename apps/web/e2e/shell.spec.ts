import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { conSesionIniciada } from "./oidc-falso.ts";

// Smoke de la shell a 375 y 1280 px (proyectos de playwright.config.ts) con axe en WCAG 2.2 AA (ADR 0005).
// La API se simula por test: el smoke de la web no depende de que la API esté levantada.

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

async function contornoDeFoco(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    const estilo = getComputedStyle(el);
    return { estilo: estilo.outlineStyle, ancho: estilo.outlineWidth, visible: el.matches(":focus-visible") };
  });
}

// La shell exige sesión (T0-13): cada test arranca con la del concesionario ya iniciada. El journey de acceso está
// en acceso.spec.ts.
test.beforeEach(async ({ page }) => {
  await conSesionIniciada(page, "concesionario");
  await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
});

test("la shell abre en el panorama con las etapas y el estado del servidor", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Panorama · CRM ferroviario");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
  const etapas = page.getByRole("table", { name: "Etapas de construcción" });
  await expect(etapas.getByRole("row")).toHaveCount(7);
  await expect(etapas.getByRole("row").nth(1)).toContainText("Fundaciones");
  await expect(page.getByTestId("estado-servidor")).toHaveText(/En línea/);
  await expect(page.getByRole("timer", { name: /Hora oficial/ })).toHaveCount(esTelefono(page) ? 0 : 1);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
});

test("la navegación por módulo lleva a la página del módulo y marca el actual", async ({ page }) => {
  // Un módulo todavía sin pantallas (ERP, etapa 4): sucesos ya monta las suyas (T1-65).
  await page.goto("/");
  if (esTelefono(page)) {
    await expect(page.getByRole("navigation", { name: "Módulos" })).toHaveCount(0);
    await page.getByRole("button", { name: "Menú" }).click();
    const panel = page.getByRole("dialog", { name: "Menú" });
    await expect(panel).toBeVisible();
    await sinViolacionesDeAxe(page);
    await panel.getByRole("link", { name: /Integración con el ERP/ }).click();
    await expect(panel).toBeHidden();
  } else {
    await expect(page.getByRole("button", { name: "Menú" })).toBeHidden();
    await page
      .getByRole("navigation", { name: "Módulos" })
      .getByRole("link", { name: /Integración con el ERP/ })
      .click();
    await expect(
      page.getByRole("navigation", { name: "Módulos" }).getByRole("link", { name: /Integración con el ERP/ }),
    ).toHaveAttribute("aria-current", "page");
  }
  await expect(page).toHaveURL(/\/modulos\/erp$/);
  await expect(page).toHaveTitle("Integración con el ERP · CRM ferroviario");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Integración con el ERP");
  await expect(page.getByRole("heading", { name: "Integración con el ERP todavía no tiene pantallas" })).toHaveText(
    "Integración con el ERP todavía no tiene pantallas",
  );
  await expect(page.getByText("Técnico 9.3.1")).toHaveText("Técnico 9.3.1");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
});

test("en el teléfono el menú se cierra con Escape y devuelve el foco al botón", async ({ page }) => {
  await page.goto("/");
  const boton = page.getByRole("button", { name: "Menú" });
  if (!esTelefono(page)) {
    // En escritorio la navegación está siempre a la vista: no hay menú que abrir.
    await expect(boton).toBeHidden();
    await expect(page.getByRole("navigation", { name: "Módulos" }).getByRole("link")).toHaveCount(19);
    return;
  }
  await boton.click();
  await expect(
    page.getByRole("dialog", { name: "Menú" }).getByRole("navigation", { name: "Módulos" }).getByRole("link"),
  ).toHaveCount(19);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Menú" })).toBeHidden();
  await expect(boton).toBeFocused();
});

test("el sistema de diseño muestra los componentes base con sus estados, en tema claro y oscuro", async ({ page }) => {
  await page.goto("/sistema-de-diseno");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sistema de diseño");
  for (const seccion of ["Botones", "Campos", "Tabla", "Estados", "Relojes de plazo"]) {
    await expect(page.getByRole("heading", { level: 2, name: seccion })).toHaveText(seccion);
  }
  await expect(page.getByRole("status").filter({ hasText: "Cargando pasos a nivel…" })).toHaveText(
    "Cargando pasos a nivel…",
  );
  await expect(page.getByRole("alert").filter({ hasText: "No pudimos cargar pasos a nivel" })).toContainText(
    "Reintentar",
  );
  await expect(page.getByRole("heading", { name: "Todavía no hay pasos a nivel" })).toHaveText(
    "Todavía no hay pasos a nivel",
  );
  await expect(page.getByRole("button", { name: "Enviando" })).toHaveAttribute("aria-busy", "true");
  await expect(page.getByLabel("Ramal", { exact: true })).toHaveAttribute("aria-invalid", "true");
  for (const estado of ["corriendo", "por-vencer", "vencido", "cumplido"]) {
    await expect(page.locator(`.reloj--${estado}`)).toHaveCount(1);
  }
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // El tema está en el menú de cuenta (T0-35); en el teléfono, dentro del panel de la barra.
  if (esTelefono(page)) await page.getByRole("button", { name: "Menú" }).click();
  await page.getByRole("button", { name: /^Cuenta:/ }).click();
  const temaOscuro = page.getByRole("menuitemradio", { name: "Oscuro" });
  await expect(temaOscuro).toHaveAttribute("aria-checked", "false");
  await temaOscuro.click();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "oscuro");
  await expect(temaOscuro).toHaveAttribute("aria-checked", "true");
  await sinViolacionesDeAxe(page);

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "oscuro");
});

test("el foco se ve en enlaces, botones y campos usados con teclado", async ({ page }) => {
  await page.goto("/sistema-de-diseno");
  // La página baja su código al entrar (T0-35): se espera a que esté pintada antes del primer Tab.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sistema de diseño");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Saltar al contenido" })).toBeFocused();
  expect(await contornoDeFoco(page)).toEqual({ estilo: "solid", ancho: "2px", visible: true });

  await page.getByRole("button", { name: "Guardar cambios" }).focus();
  expect(await contornoDeFoco(page)).toEqual({ estilo: "solid", ancho: "2px", visible: true });

  await page.getByLabel("Kilómetro").focus();
  // El anillo entra con una transición: se espera al valor final, no al de un cuadro intermedio.
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.activeElement as HTMLElement).boxShadow))
    .toMatch(/0px 0px 0px 3px/);
});

test("una dirección que no existe muestra el error con una salida", async ({ page }) => {
  await page.goto("/modulos/no-existe");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("No encontramos esta página");
  await page.getByRole("link", { name: "Ir al panorama" }).click();
  await expect(page).toHaveURL(/\/$/);
  await sinViolacionesDeAxe(page);
});

test("sin servidor, el panorama lo avisa y permite reintentar", async ({ page }) => {
  let disponible = false;
  await page.route("**/api/salud", (ruta) =>
    disponible
      ? ruta.fulfill({ json: { estado: "ok" } })
      : ruta.fulfill({ status: 503, contentType: "application/problem+json", body: "{}" }),
  );
  await page.goto("/");
  const alerta = page.getByRole("alert").filter({ hasText: "Sin conexión con el servidor" });
  await expect(alerta).toContainText("Reintentar");
  await sinViolacionesDeAxe(page);
  disponible = true;
  await alerta.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByTestId("estado-servidor")).toHaveText(/En línea/);
});
