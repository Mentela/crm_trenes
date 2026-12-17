import { expect, type Locator, type Page, test } from "@playwright/test";
import { conSesionIniciada } from "./oidc-falso.ts";

// Áreas táctiles (T0-19): en el teléfono, cada control base mide al menos 44 × 44 px (WCAG 2.2, 2.5.5 AAA; lo piden
// las cuadrillas que operan con guantes o en movimiento). En escritorio los controles conservan su tamaño visual
// (34 px el botón, 28 el chico, 36 el campo y el ítem de navegación 30, para que la barra lateral entre sin scroll a
// 900 px de alto; apps/web/DESIGN.md).

const MINIMO_TACTIL = 44;

// Controles base del design system: botones (también los enlaces con forma de botón), campos, enlaces de la
// navegación, la marca de la banda del acceso, la identidad de la barra lateral (enlaces al panorama), el «atrás» y
// la búsqueda de la cabecera, el enlace del pie, el menú de cuenta y el cierre de un aviso flotante.
const CONTROLES_BASE =
  ".boton, .campo__control, .nav__enlace, .banda__marca, .identidad, .cabecera__vuelta, .buscar, .pie__enlace, " +
  ".cuenta__boton, .menu-cuenta__opcion-tema, .menu-cuenta__item, .flotante__cerrar";

const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 0) < 960;

type Medida = { control: string; ancho: number; alto: number };

/** Mide cada control visible dentro de `region`; devuelve nombre y área para que una falla diga cuál es. */
async function medir(region: Locator): Promise<Medida[]> {
  return region.locator(CONTROLES_BASE).evaluateAll((elementos) =>
    elementos
      .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden")
      .map((el) => {
        const caja = el.getBoundingClientRect();
        const nombre =
          el.getAttribute("aria-label") ||
          (el as HTMLInputElement).labels?.[0]?.textContent?.trim() ||
          (el.textContent ?? "").trim().replace(/\s+/g, " ") ||
          el.getAttribute("placeholder") ||
          el.id;
        return {
          control: `${el.tagName.toLowerCase()}.${el.className.split(" ")[0]} «${nombre}»`,
          // Sin redondear: 43,99 px no cuenta como 44.
          ancho: caja.width,
          alto: caja.height,
        };
      }),
  );
}

/** Falla con la lista de controles por debajo del mínimo, y también si midió menos de los esperados. */
async function todosTactiles(region: Locator, esperados: number) {
  const medidas = await medir(region);
  expect(medidas.length).toBeGreaterThanOrEqual(esperados);
  const chicos = medidas
    .filter((m) => m.ancho < MINIMO_TACTIL || m.alto < MINIMO_TACTIL)
    .map((m) => `${m.control}: ${m.ancho.toFixed(2)} × ${m.alto.toFixed(2)}`);
  expect(chicos).toEqual([]);
}

/**
 * Espera a que terminen las animaciones de entrada de `region` y de lo que contiene antes de medir (T1-333): el aviso
 * flotante, el cajón del menú y el menú de cuenta entran desplazándose (`translate`), y una medida tomada a mitad de
 * camino dio 43,99 px en CI. Se elige esperar y no emular `reducedMotion: "reduce"` para medir lo que ve quien no
 * pidió menos movimiento. Las animaciones infinitas (giro del botón ocupado, esqueleto) no terminan: no se esperan.
 */
async function sinAnimaciones(region: Locator) {
  await region.evaluate((el) =>
    Promise.all(
      el
        .getAnimations({ subtree: true })
        .filter((animacion) =>
          Number.isFinite(animacion.effect?.getComputedTiming().endTime ?? Number.POSITIVE_INFINITY),
        )
        // Una animación cancelada (el elemento se fue) rechaza `finished`: ya no hay nada que esperar.
        .map((animacion) => animacion.finished.catch(() => undefined)),
    ),
  );
}

/** Altos distintos que miden los elementos de un selector (uno solo si todos son iguales). */
async function altos(page: Page, selector: string): Promise<number[]> {
  const medidos = await page
    .locator(selector)
    .evaluateAll((els) =>
      els.filter((el) => el.getClientRects().length > 0).map((el) => el.getBoundingClientRect().height),
    );
  return [...new Set(medidos)];
}

test.describe("con sesión", () => {
  test.beforeEach(async ({ page }) => {
    await conSesionIniciada(page, "concesionario");
    await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
  });

  test("los controles base miden 44 × 44 px en el teléfono y conservan su tamaño en escritorio", async ({ page }) => {
    await page.goto("/sistema-de-diseno");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sistema de diseño");

    if (!esTelefono(page)) {
      expect(await altos(page, "main .boton:not(.boton--chico)")).toEqual([34]);
      expect(await altos(page, "main .boton--chico")).toEqual([28]);
      expect(await altos(page, "main .campo__control")).toEqual([36]);
      expect(await altos(page, ".marco__lateral .nav__enlace")).toEqual([30]);
      return;
    }

    // Los botones de la sección (siete), los de estados y tablas, los cuatro campos, la banda y el pie.
    await todosTactiles(page.getByRole("main"), 15);
    // «Menú», «atrás» (al panorama) y «Buscar».
    await todosTactiles(page.getByRole("banner"), 3);
    await todosTactiles(page.getByRole("contentinfo"), 1);
  });

  test("en el teléfono, el menú tiene enlaces, cuenta y cierre de 44 × 44 px", async ({ page }) => {
    await page.goto("/");
    const abrir = page.getByRole("button", { name: "Menú" });
    if (!esTelefono(page)) {
      // En escritorio no hay menú: la barra lateral está a la vista con sus ítems de 30 px.
      await expect(abrir).toBeHidden();
      expect(await altos(page, ".marco__lateral .nav__enlace")).toEqual([30]);
      return;
    }
    await abrir.click();
    const menu = page.getByRole("dialog", { name: "Menú" });
    await expect(menu).toBeVisible();
    // Con el menú de cuenta abierto (T0-35): los 19 enlaces de navegación, la identidad, «Cerrar», «Ayuda», el botón
    // de la cuenta, los tres temas, «Atajos de teclado» y «Cerrar sesión».
    await menu.getByRole("button", { name: /^Cuenta:/ }).click();
    await expect(menu.getByRole("menuitem", { name: "Cerrar sesión" })).toBeVisible();
    await sinAnimaciones(menu);
    await todosTactiles(menu, 28);
  });

  test("en el teléfono, un aviso flotante se cierra con un botón de 44 × 44 px", async ({ page }) => {
    await page.goto("/sistema-de-diseno");
    await page.getByRole("button", { name: "Aviso de error" }).click();
    const avisos = page.getByRole("list", { name: "Avisos" });
    await expect(avisos.getByRole("listitem")).toHaveCount(1);
    if (!esTelefono(page)) {
      expect(await altos(page, ".flotante__cerrar")).toEqual([28]);
      return;
    }
    await sinAnimaciones(avisos);
    await todosTactiles(avisos, 1);
  });
});

// La banda del acceso ya no lleva el conmutador de tema (T0-35: el tema se elige en el menú de cuenta): quedan la marca
// y «Ingresar».
test("en el teléfono, el acceso tiene la marca e «Ingresar» de 44 × 44 px", async ({ page }) => {
  await page.goto("/acceso");
  await expect(page.getByRole("button", { name: "Ingresar" })).toBeVisible();
  if (!esTelefono(page)) {
    expect(await altos(page, ".boton")).toEqual([34]);
    return;
  }
  await todosTactiles(page.locator("body"), 2);
});
