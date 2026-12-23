import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { sinAnimaciones } from "./animaciones.ts";
import { conSesionIniciada, type NombreDeUsuario } from "./oidc-falso.ts";

// Menú de comandos ⌘K y hoja de atajos (T0-34, docs/diseno/layout-panel.md §3): abre con Ctrl+K o con «Buscar…»,
// busca destinos, alcance y acciones sin tildes ni mayúsculas, recuerda los recientes y devuelve el foco al cerrar.
// Cada test corre a 375 y 1280 px (playwright.config.ts).

const NORMAS_AXE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 0) < 960;

async function sinViolacionesDeAxe(page: Page) {
  const resultado = await new AxeBuilder({ page }).withTags(NORMAS_AXE).analyze();
  const violaciones = resultado.violations.map(
    (v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`,
  );
  expect(violaciones).toEqual([]);
}

async function ingresarComo(page: Page, usuario: NombreDeUsuario = "concesionario") {
  await conSesionIniciada(page, usuario);
  await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
}

const menu = (page: Page) => page.getByRole("dialog", { name: "Menú de comandos" });
const buscador = (page: Page) => page.getByRole("combobox", { name: "Buscar destinos y acciones" });
const lista = (page: Page) => page.getByRole("listbox", { name: "Destinos y acciones" });
const disparador = (page: Page) => page.getByRole("banner").getByRole("button", { name: /Buscar/ });

/** La opción que el combobox marca como activa (aria-activedescendant). */
async function activa(page: Page) {
  const id = await buscador(page).getAttribute("aria-activedescendant");
  return page.locator(`[id="${id}"]`);
}

/**
 * Abre la dirección y espera la pantalla: el atajo lo escucha el shell y la visita se recuerda al montarse, después de
 * que `goto` termina con el documento. Sin esperar, en una máquina cargada el Ctrl+K se pierde.
 */
async function abrir(page: Page, ruta: string) {
  await page.goto(ruta);
  await pantallaLista(page);
}
async function pantallaLista(page: Page) {
  await expect(disparador(page)).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

/** Los grupos visibles, por su nombre. */
const grupos = (page: Page) => lista(page).getByRole("group");

test("Ctrl+K abre el menú desde la página, Esc lo cierra y el foco vuelve a donde estaba", async ({ page }) => {
  // Un módulo todavía sin pantallas (ERP, etapa 4): sucesos ya monta las suyas (T1-65).
  await ingresarComo(page);
  await abrir(page, "/");
  await abrir(page, "/modulos/erp");
  const enlace = page.getByRole("main").getByRole("link", { name: "Ver el panorama" });
  await enlace.focus();

  await page.keyboard.press("Control+k");
  await expect(menu(page)).toBeVisible();
  await expect(buscador(page)).toBeFocused();
  await expect(disparador(page)).toHaveAttribute("aria-expanded", "true");
  // Patrón combobox + listbox con aria-activedescendant, en grupos.
  await expect(buscador(page)).toHaveAttribute("aria-controls", (await lista(page).getAttribute("id")) ?? "");
  await expect(await activa(page)).toHaveAttribute("aria-selected", "true");
  await expect(grupos(page)).toHaveText([/^Recientes/, /^Ir a/, /^Alcance/, /^Acciones/]);
  await sinViolacionesDeAxe(page);

  if (esTelefono(page)) {
    // En el teléfono ocupa toda la pantalla y se cierra también con «Cerrar».
    const caja = await menu(page).boundingBox();
    expect(caja).toEqual({ x: 0, y: 0, width: 375, height: 812 });
    await expect(menu(page).getByRole("button", { name: "Cerrar" })).toBeVisible();
    // Áreas táctiles de 44 px (T0-19): el cierre y cada opción.
    const cerrar = await menu(page).getByRole("button", { name: "Cerrar" }).boundingBox();
    expect(cerrar?.height ?? 0).toBeGreaterThanOrEqual(44);
    const altos = await lista(page)
      .getByRole("option")
      .evaluateAll((opciones) => opciones.map((o) => o.getBoundingClientRect().height));
    expect(Math.min(...altos)).toBeGreaterThanOrEqual(44);
  } else {
    const caja = await menu(page).boundingBox();
    expect(caja?.width ?? 0).toBeLessThan(700);
  }

  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await expect(enlace).toBeFocused();
  await expect(disparador(page)).toHaveAttribute("aria-expanded", "false");

  // Ctrl+K también lo cierra si está abierto.
  await page.keyboard.press("Control+k");
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press("Control+k");
  await expect(menu(page)).toBeHidden();
  await expect(enlace).toBeFocused();
});

test("«trafico» encuentra «Tráfico» y Enter va; «SUC» encuentra Sucesos; flechas y ratón eligen", async ({ page }) => {
  await ingresarComo(page);
  await abrir(page, "/");
  await disparador(page).click();
  await expect(buscador(page)).toBeFocused();

  await buscador(page).fill("trafico");
  await expect(await activa(page)).toContainText("Tráfico");
  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeHidden();
  await expect(page).toHaveURL(/\/modulos\/trafico$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tráfico");
  await expect(disparador(page)).toBeFocused();

  await page.keyboard.press("Control+k");
  await buscador(page).fill("SUC");
  await expect(lista(page).getByRole("option").first()).toContainText("Sucesos y emergencias");
  await expect(await activa(page)).toContainText("Sucesos y emergencias");
  // Flecha abajo pasa a la siguiente; flecha arriba vuelve.
  await buscador(page).fill("operacion");
  const opciones = lista(page).getByRole("option");
  await expect(buscador(page)).toHaveAttribute(
    "aria-activedescendant",
    (await opciones.nth(0).getAttribute("id")) ?? "",
  );
  await page.keyboard.press("ArrowDown");
  await expect(buscador(page)).toHaveAttribute(
    "aria-activedescendant",
    (await opciones.nth(1).getAttribute("id")) ?? "",
  );
  await expect(opciones.nth(1)).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await expect(buscador(page)).toHaveAttribute(
    "aria-activedescendant",
    (await opciones.nth(0).getAttribute("id")) ?? "",
  );

  // Con el ratón: un clic en la opción también la elige.
  await lista(page)
    .getByRole("option", { name: /Sucesos y emergencias/ })
    .click();
  await expect(page).toHaveURL(/\/modulos\/sucesos$/);
});

test("sin resultados lo dice con lo buscado y sugiere qué probar", async ({ page }) => {
  await ingresarComo(page);
  await abrir(page, "/");
  await page.keyboard.press("Control+k");
  await buscador(page).fill("roca");
  await expect(lista(page)).toHaveCount(0);
  await expect(buscador(page)).toHaveAttribute("aria-expanded", "false");
  const estado = menu(page).getByRole("status");
  await expect(estado).toContainText("Sin resultados para «roca».");
  await expect(estado).toContainText("Probá con el nombre o el código de un módulo");
  await sinViolacionesDeAxe(page);
});

test("Recientes recuerda los últimos destinos, sin el de la pantalla, también al recargar", async ({ page }) => {
  await ingresarComo(page);
  await page.goto("/modulos/red");
  // Desde T1-63 /modulos/red es la tira del ramal, que se carga recién al visitarla: la visita cuenta cuando la página
  // llegó (antes, la ficha genérica del módulo estaba lista al terminar de cargar el documento).
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tira del ramal");
  await abrir(page, "/modulos/trafico");
  await abrir(page, "/");
  await page.keyboard.press("Control+k");
  const recientes = lista(page).getByRole("group", { name: "Recientes" });
  await expect(recientes.getByRole("option")).toHaveText([/Tráfico/, /Red ferroviaria/]);

  await page.keyboard.press("Escape");
  await page.reload();
  await pantallaLista(page);
  await page.keyboard.press("Control+k");
  await expect(recientes.getByRole("option")).toHaveText([/Tráfico/, /Red ferroviaria/]);
});

test("Alcance cambia la línea y Acciones cambia el tema", async ({ page }) => {
  await ingresarComo(page);
  await abrir(page, "/modulos/erp");
  await page.keyboard.press("Control+k");
  const alcance = lista(page).getByRole("group", { name: "Alcance" });
  await expect(alcance.getByRole("option", { name: /Todas las líneas/ })).toContainText("Actual");
  await buscador(page).fill("san martin");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toContainText("Va a mostrar lo de San Martín");

  await page.keyboard.press("Control+k");
  await buscador(page).fill("tema");
  await expect(await activa(page)).toContainText("Cambiar al tema oscuro");
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-tema", "oscuro");
  await page.keyboard.press("Control+k");
  // El tema nuevo pasa los colores con una transición: axe mide recién al terminar.
  await sinAnimaciones(page.locator("html"));
  await sinViolacionesDeAxe(page);
});

test("REQ-PLA-006: la CNRT no ve acciones de escritura; el concesionario sí", async ({ page }) => {
  await ingresarComo(page, "cnrt");
  await page.goto("/modulos/sucesos");
  // Desde T1-66 /modulos/sucesos es el tablero, que se carga recién al visitarlo: el menú se abre cuando la página llegó
  // (antes, la ficha genérica del módulo estaba lista al terminar de cargar el documento).
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tablero de sucesos");
  await page.keyboard.press("Control+k");
  await buscador(page).fill("nuevo registro");
  await expect(menu(page).getByRole("status")).toContainText("Sin resultados para «nuevo registro».");
});

test("el concesionario tiene «Nuevo registro» del módulo en pantalla", async ({ page }) => {
  await ingresarComo(page, "concesionario");
  await page.goto("/modulos/sucesos");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tablero de sucesos");
  await page.keyboard.press("Control+k");
  await buscador(page).fill("nuevo registro");
  await expect(await activa(page)).toContainText("Nuevo registro en Sucesos y emergencias");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/modulos\/sucesos\/nuevo$/);
});

test("«?» abre la hoja de atajos con ⌘K, ⌘B y ?, y no se dispara mientras se escribe", async ({ page }) => {
  await ingresarComo(page);
  await abrir(page, "/");
  const hoja = page.getByRole("dialog", { name: "Atajos de teclado" });

  // Escribir «?» en el buscador del menú no abre la hoja.
  await page.keyboard.press("Control+k");
  await page.keyboard.type("¿qué?");
  await expect(buscador(page)).toHaveValue("¿qué?");
  await expect(hoja).toBeHidden();
  await page.keyboard.press("Escape");

  await page.getByRole("heading", { level: 1 }).click();
  await page.keyboard.press("?");
  await expect(hoja).toBeVisible();
  await expect(hoja.getByRole("term")).toHaveText([
    "Abrir el menú de comandos",
    "Contraer o expandir la barra lateral",
    "Abrir esta hoja de atajos",
  ]);
  await sinViolacionesDeAxe(page);
  await page.keyboard.press("Escape");

  // Desde el menú: «Ver atajos de teclado» cierra el menú y abre la hoja.
  await page.keyboard.press("Control+k");
  await buscador(page).fill("atajos");
  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeHidden();
  await expect(hoja).toBeVisible();
});
