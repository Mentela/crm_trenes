import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { sinAnimaciones } from "./animaciones.ts";
import { conSesionIniciada } from "./oidc-falso.ts";

// Menú de cuenta, tema de tres estados, avisos flotantes, barra de progreso y esqueletos (T0-35,
// docs/diseno/layout-panel.md §3 y §6). Cada test corre a 375 y 1280 px (playwright.config.ts) con axe en WCAG 2.2 AA.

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

/** La barra lateral completa: fija en escritorio; en el teléfono, el panel que abre «Menú». */
async function barraCompleta(page: Page): Promise<Locator> {
  if (!esTelefono(page)) return page.getByRole("complementary", { name: "Barra lateral" });
  await page.getByRole("banner").getByRole("button", { name: "Menú" }).click();
  const panel = page.getByRole("dialog", { name: "Menú" });
  await expect(panel).toBeVisible();
  return panel;
}

/** Abre el menú de cuenta desde el pie de la barra (o del panel del teléfono). */
async function abrirCuenta(page: Page) {
  const barra = await barraCompleta(page);
  const boton = barra.getByRole("button", { name: /^Cuenta:/ });
  await boton.click();
  const menu = page.getByRole("menu", { name: "Cuenta" });
  await expect(menu).toBeVisible();
  return { barra, boton, menu };
}

const html = (page: Page) => page.locator("html");

test.beforeEach(async ({ page }) => {
  await conSesionIniciada(page, "concesionario");
  await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
});

test.describe("menú de cuenta", () => {
  test("al pie de la barra: avatar con iniciales, nombre, rol y empresa del login", async ({ page }) => {
    await page.goto("/");
    const { barra, boton, menu } = await abrirCuenta(page);
    await expect(boton.locator(".cuenta__avatar")).toHaveText("CC");
    await expect(boton).toContainText("Centro de Control");
    await expect(boton).toContainText("Concesionario");
    await expect(boton).toHaveAttribute("aria-expanded", "true");
    const quien = barra.locator(".menu-cuenta__quien");
    await expect(quien).toContainText("Centro de Control");
    await expect(quien).toContainText("Concesionario");
    await expect(quien.locator(".menu-cuenta__empresa")).toHaveText("Empresa concesionaria");
    await expect(menu.getByRole("menuitemradio")).toHaveText(["Claro", "Oscuro", "Sistema"]);
    await expect(menu.getByRole("menuitem")).toHaveText(["Atajos de teclado?", "Cerrar sesión"]);
    // El botón de tema de la barra (el de la banda vieja) ya no está: el tema vive en este menú.
    await expect(page.getByRole("button", { name: "Tema oscuro" })).toHaveCount(0);
    await sinViolacionesDeAxe(page);
    await sinScrollHorizontal(page);

    // Esc cierra el menú (no el panel del teléfono) y devuelve el foco al botón.
    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect(boton).toBeFocused();
    if (esTelefono(page)) await expect(page.getByRole("dialog", { name: "Menú" })).toBeVisible();
  });

  test("con el teclado: flechas recorren, «Atajos de teclado» abre la hoja y la cierra de vuelta en el botón", async ({
    page,
  }) => {
    await page.goto("/");
    const { boton, menu } = await abrirCuenta(page);
    await expect(menu.getByRole("menuitemradio", { name: "Claro" })).toBeFocused();
    await page.keyboard.press("End");
    await expect(menu.getByRole("menuitem", { name: "Cerrar sesión" })).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(menu.getByRole("menuitem", { name: /Atajos de teclado/ })).toBeFocused();
    await page.keyboard.press("Enter");
    const hoja = page.getByRole("dialog", { name: "Atajos de teclado" });
    await expect(hoja).toBeVisible();
    await expect(menu).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(hoja).toBeHidden();
    if (!esTelefono(page)) await expect(boton).toBeFocused();
  });

  test("con la barra colapsada, el menú abre al costado del avatar", async ({ page }) => {
    await page.goto("/");
    if (esTelefono(page)) {
      // En el teléfono la barra no se colapsa: el menú abre dentro del panel, sobre el botón de la cuenta.
      const { boton, menu } = await abrirCuenta(page);
      const cajaBoton = await boton.boundingBox();
      const cajaMenu = await menu.boundingBox();
      expect((cajaMenu?.y ?? 0) + (cajaMenu?.height ?? 0)).toBeLessThanOrEqual(cajaBoton?.y ?? 0);
      return;
    }
    const barra = page.getByRole("complementary", { name: "Barra lateral" });
    const boton = barra.getByRole("button", { name: /^Cuenta:/ });
    // El atajo lo escucha el shell: recién con la barra montada. Y se mide con la barra ya quieta.
    await expect(boton).toBeVisible();
    await page.keyboard.press("Control+b");
    await expect(barra.getByRole("button", { name: "Expandir barra lateral" })).toBeVisible();
    await sinAnimaciones(barra);
    await boton.click();
    const caja = await page.locator(".menu-cuenta").boundingBox();
    const ancho = (await barra.boundingBox())?.width ?? 0;
    expect(caja?.x ?? 0).toBeGreaterThan(ancho);
    await expect(page.getByRole("menu", { name: "Cuenta" })).toBeInViewport();
    await sinViolacionesDeAxe(page);
  });
  // «Cerrar sesión» se recorre en acceso.spec.ts, con el login completo: acá la sesión se siembra en cada carga.
});

test.describe("tema claro, oscuro o sistema", () => {
  test("Oscuro se aplica y se recuerda al recargar", async ({ page }) => {
    await page.goto("/");
    await expect(html(page)).not.toHaveAttribute("data-tema", "oscuro");
    const { menu } = await abrirCuenta(page);
    await expect(menu.getByRole("menuitemradio", { name: "Claro" })).toHaveAttribute("aria-checked", "true");
    await menu.getByRole("menuitemradio", { name: "Oscuro" }).click();
    await expect(html(page)).toHaveAttribute("data-tema", "oscuro");
    // Elegir un tema no cierra el menú: se ve el cambio.
    await expect(menu.getByRole("menuitemradio", { name: "Oscuro" })).toHaveAttribute("aria-checked", "true");
    // El tema nuevo pasa los colores con una transición: axe mide recién al terminar.
    await sinAnimaciones(html(page));
    await sinViolacionesDeAxe(page);

    await page.reload();
    await expect(html(page)).toHaveAttribute("data-tema", "oscuro");
    const { menu: deNuevo } = await abrirCuenta(page);
    await expect(deNuevo.getByRole("menuitemradio", { name: "Oscuro" })).toHaveAttribute("aria-checked", "true");
  });

  test("Sistema sigue prefers-color-scheme y reacciona cuando cambia", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    const { menu } = await abrirCuenta(page);
    await menu.getByRole("menuitemradio", { name: "Sistema" }).click();
    await expect(menu.getByRole("menuitemradio", { name: "Sistema" })).toHaveAttribute("aria-checked", "true");
    await expect(html(page)).not.toHaveAttribute("data-tema", "oscuro");

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html(page)).toHaveAttribute("data-tema", "oscuro");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(html(page)).not.toHaveAttribute("data-tema", "oscuro");

    // Al recargar con el sistema en oscuro, arranca oscuro desde el primer pintado.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.reload();
    await expect(html(page)).toHaveAttribute("data-tema", "oscuro");
    // El tema nuevo pasa los colores con una transición: axe mide recién al terminar.
    await sinAnimaciones(html(page));
    await sinViolacionesDeAxe(page);
  });
});

test.describe("avisos flotantes", () => {
  /**
   * Abre el sistema de diseño con el reloj de la página detenido (T1-425): el tiempo de los avisos pasa solo cuando el
   * test llama a `page.clock.runFor`. Con `install()` a secas el reloj sigue andando, y en una máquina cargada el aviso
   * de éxito se iba antes de que el test llegara a cerrarlo. Se detiene antes de navegar para que no haya un rato con
   * el reloj en marcha; el minuto de margen es para estas dos llamadas (`pauseAt` no vuelve atrás).
   */
  async function abrirConElRelojDetenido(page: Page) {
    const ahora = Date.now();
    await page.clock.install({ time: ahora });
    await page.clock.pauseAt(ahora + 60_000);
    await page.goto("/sistema-de-diseno");
  }

  /**
   * axe reparte su análisis en `setTimeout(…, 0)` encadenados, que con el reloj detenido no se disparan: hay que
   * adelantarlo de a un milisegundo (`runFor(0)` no alcanza a los encadenados). Cada milisegundo de la página cuesta
   * al menos veinte reales: antes de que a un aviso se le vayan los seis segundos, el test ya habría vencido (30 s).
   */
  async function sinViolacionesDeAxeConElRelojDetenido(page: Page) {
    let termino = false;
    const analisis = sinViolacionesDeAxe(page).finally(() => {
      termino = true;
    });
    const empujar = async () => {
      while (!termino) {
        await page.clock.runFor(1);
        await new Promise((listo) => setTimeout(listo, 20));
      }
    };
    await Promise.all([analisis, empujar()]);
  }

  test("se apilan abajo a la derecha en una región polite, se cierran con su botón o con Esc", async ({ page }) => {
    await abrirConElRelojDetenido(page);
    const avisos = page.getByRole("list", { name: "Avisos" });
    await expect(avisos).toHaveAttribute("aria-live", "polite");
    await page.getByRole("button", { name: "Aviso de éxito" }).click();
    await page.getByRole("button", { name: "Aviso de error" }).click();
    await expect(avisos.getByRole("listitem")).toHaveCount(2);
    await expect(avisos.getByRole("listitem").nth(0)).toContainText("Guardamos el boletín de vía");
    await expect(avisos.getByRole("listitem").nth(1)).toContainText("No pudimos enviar el informe");

    // Abajo a la derecha (en el teléfono, a todo el ancho con el margen de la página).
    const vista = page.viewportSize() ?? { width: 0, height: 0 };
    const caja = await avisos.getByRole("listitem").nth(1).boundingBox();
    expect(vista.width - ((caja?.x ?? 0) + (caja?.width ?? 0))).toBeLessThanOrEqual(24);
    expect(vista.height - ((caja?.y ?? 0) + (caja?.height ?? 0))).toBeLessThanOrEqual(32);
    await sinViolacionesDeAxeConElRelojDetenido(page);
    await sinScrollHorizontal(page);

    // Esc cierra el más nuevo; el botón, el que se elija.
    await page.locator("main h1").click();
    await page.keyboard.press("Escape");
    await expect(avisos.getByRole("listitem")).toHaveCount(1);
    await expect(avisos.getByRole("listitem")).toContainText("Guardamos el boletín de vía");
    await avisos.getByRole("button", { name: "Cerrar aviso" }).click();
    await expect(avisos.getByRole("listitem")).toHaveCount(0);
  });

  test("los de error no se van solos; los demás, a los seis segundos", async ({ page }) => {
    await abrirConElRelojDetenido(page);
    const avisos = page.getByRole("list", { name: "Avisos" });
    await page.getByRole("button", { name: "Aviso de error" }).click();
    await page.getByRole("button", { name: "Aviso de éxito" }).click();
    await expect(avisos.getByRole("listitem")).toHaveCount(2);
    // El puntero queda lejos de la pila: con él encima, el tiempo se detiene.
    await page.mouse.move(0, 0);
    await page.clock.runFor(5999);
    await expect(avisos.getByRole("listitem")).toHaveCount(2);
    await page.clock.runFor(1);
    await expect(avisos.getByRole("listitem")).toHaveCount(1);
    await expect(avisos.getByRole("listitem")).toContainText("No pudimos enviar el informe");
    await page.clock.runFor(60_000);
    await expect(avisos.getByRole("listitem")).toHaveCount(1);
  });
});

test.describe("barra de progreso y esqueletos", () => {
  /** Retiene el código de la página del sistema de diseño (se carga al entrar) hasta que el test lo suelte. */
  async function retenerSistemaDeDiseno(page: Page) {
    let soltar: () => void = () => undefined;
    const suelto = new Promise<void>((r) => {
      soltar = r;
    });
    await page.route(/\/src\/paginas\/SistemaDeDiseno\.tsx/, async (ruta) => {
      await suelto;
      await ruta.continue();
    });
    return () => soltar();
  }

  test("al navegar a una ruta que tarda, una barra fina arriba hasta que llega", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
    const soltar = await retenerSistemaDeDiseno(page);
    await page.getByRole("contentinfo").getByRole("link", { name: "Sistema de diseño" }).click();
    const barra = page.getByRole("progressbar", { name: "Cargando la página" });
    await expect(barra).toBeVisible();
    const caja = await barra.boundingBox();
    expect(caja?.y).toBe(0);
    expect(caja?.height).toBe(2);
    expect(await barra.locator(".progreso__barra").evaluate((el) => getComputedStyle(el).animationName)).toBe(
      "progreso-avanza",
    );
    soltar();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sistema de diseño");
    await expect(barra).toHaveCount(0);
  });

  test("con prefers-reduced-motion la barra queda quieta", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
    const soltar = await retenerSistemaDeDiseno(page);
    await page.getByRole("contentinfo").getByRole("link", { name: "Sistema de diseño" }).click();
    const barra = page.getByRole("progressbar", { name: "Cargando la página" });
    await expect(barra).toBeVisible();
    const estilo = await barra
      .locator(".progreso__barra")
      .evaluate((el) => ({ animacion: getComputedStyle(el).animationName, forma: getComputedStyle(el).transform }));
    expect(estilo).toEqual({ animacion: "none", forma: "none" });
    soltar();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sistema de diseño");
    await expect(barra).toHaveCount(0);
  });

  test("el panorama muestra un esqueleto mientras consulta el servidor, no un spinner", async ({ page }) => {
    let responder: () => void = () => undefined;
    const respondido = new Promise<void>((r) => {
      responder = r;
    });
    await page.route("**/api/salud", async (ruta) => {
      await respondido;
      await ruta.fulfill({ json: { estado: "ok" } });
    });
    await page.goto("/");
    const cargando = page.getByTestId("servidor-cargando");
    await expect(cargando.getByRole("status")).toHaveText("Consultando el servidor…");
    await expect(cargando.locator(".esqueleto")).toHaveCount(2);
    await expect(page.locator(".boton__giro")).toHaveCount(0);
    await sinViolacionesDeAxe(page);
    responder();
    await expect(page.getByTestId("estado-servidor")).toHaveText(/En línea/);
    await expect(cargando).toHaveCount(0);
  });
});
