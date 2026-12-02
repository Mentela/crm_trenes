import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { ApiDeBienesFalsa } from "./api-bienes-falsa.ts";
import { conSesionIniciada, type NombreDeUsuario } from "./oidc-falso.ts";

// Páginas de bienes montadas en la web (T1-67, ADR 0010): el inventario a una fecha en /modulos/bienes, el relevamiento
// de los bienes transferidos y la capa geográfica, con el journey del relevamiento de un bien: buscarlo en el
// inventario, registrar su relevamiento y verlo en la capa. Cada test corre a 375 y 1280 px (playwright.config.ts).
//
// El alta del relevamiento todavía no tiene formulario en el módulo (T1-45 dejó las pantallas de lectura): el test lo
// registra con el mismo pedido que hará ese formulario, POST /api/bienes/relevamientos con el token de la sesión.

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
  const api = await new ApiDeBienesFalsa(page, tokens.access_token).instalar();
  return { api, token: tokens.access_token };
}

const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 0) < 960;
const titulo = (page: Page) => page.getByRole("heading", { level: 1 });
const pestanas = (page: Page) => page.getByRole("navigation", { name: "Secciones de bienes" });
const migas = (page: Page) => page.getByRole("navigation", { name: "Ruta de navegación" });
const filaDe = (page: Page, tabla: string, texto: string) =>
  page.getByRole("table", { name: tabla }).getByRole("row").filter({ hasText: texto });

const PUENTE = "Puente ferroviario sobre arroyo Las Garzas";
/** El bien sintético ubicado por ramal y km fuera de todo tramo del anexo I (api-bienes-falsa.ts). */
const TERRAPLEN = "Terraplén de un desvío fuera del anexo I";

/** El relevamiento sintético del puente, como lo mandará el formulario de alta (contrato 6.1.1 a 6.1.6). */
const RELEVAMIENTO_DEL_PUENTE = {
  bienId: "bie_puente_c3",
  existencia: "verificada",
  estadoFisico: "Bueno, con óxido superficial en barandas",
  estadoJuridico: "Dominio del Estado Nacional",
  contratosYGravamenes: [{ tipo: "contrato", descripcion: "Cruce de fibra óptica", referencia: "CT-0001" }],
  fecha: "2026-11-20",
  responsable: "Equipo de relevamiento de prueba",
};

/** Registra el relevamiento desde la página, con el token de la sesión: el pedido que hará el formulario de alta. */
async function registrarRelevamiento(page: Page, token: string, cuerpo: unknown) {
  return page.evaluate(
    async ([token, cuerpo]) => {
      const respuesta = await fetch("/api/bienes/relevamientos", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(cuerpo),
      });
      return respuesta.status;
    },
    [token, cuerpo] as const,
  );
}

test("journey del relevamiento: buscar un bien en el inventario, registrar su relevamiento y verlo en la capa", async ({
  page,
}) => {
  const { api, token } = await ingresarComo(page, "concesionario");

  // 1. Inventario: la portada del módulo, con las migas y las pestañas del módulo.
  await page.goto("/modulos/bienes");
  await expect(titulo(page)).toHaveText("Inventario de bienes");
  await expect(page).toHaveTitle("Inventario de bienes · CRM ferroviario");
  if (esTelefono(page)) {
    // En el teléfono la cabecera muestra el último tramo de las migas y la vuelta al anterior.
    await expect(page.getByRole("banner")).toContainText("Inventario");
  } else {
    await expect(migas(page)).toHaveText(/Todas las líneas\s*›?\s*Inventario/);
  }
  await expect(pestanas(page).getByRole("link", { name: "Inventario" })).toHaveAttribute("aria-current", "page");
  await expect(filaDe(page, "Inventario de bienes", "Nivel óptico de vía")).toHaveCount(1);

  // Se busca el puente: los transferidos de tipo obra de arte.
  await page.getByLabel("Clase").selectOption({ label: "Transferido" });
  await page.getByLabel("Tipo").selectOption({ label: "Obra de arte" });
  await expect(filaDe(page, "Inventario de bienes", "Nivel óptico de vía")).toHaveCount(0);
  await expect(filaDe(page, "Inventario de bienes", "Estación Villa Prueba")).toHaveCount(0);
  const puente = filaDe(page, "Inventario de bienes", PUENTE);
  await expect(puente).toHaveCount(1);
  await expect(puente).toContainText("bie_puente_c3");
  await expect(puente).toContainText("C3 · km 120,500");
  await expect(puente).toContainText("c3-100-150");
  const ultimo = api.pedidos.filter((p) => p.ruta === "/bienes/inventario").at(-1);
  expect(ultimo?.consulta.get("clase")).toBe("transferido");
  expect(ultimo?.consulta.get("tipo")).toBe("obra_de_arte");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 2. Relevamiento: el puente todavía «sin relevar».
  await pestanas(page).getByRole("link", { name: "Relevamiento" }).click();
  await expect(page).toHaveURL(/\/modulos\/bienes\/relevamiento$/);
  await expect(titulo(page)).toHaveText("Relevamiento de bienes transferidos");
  await expect(filaDe(page, "Relevamiento de los bienes transferidos", PUENTE)).toContainText("Sin relevar");

  // Se registra el relevamiento con el token de la sesión; la página lo muestra al volver a pedir el listado.
  expect(await registrarRelevamiento(page, token, RELEVAMIENTO_DEL_PUENTE)).toBe(201);
  // Uno por bien: el segundo alta se rechaza.
  expect(await registrarRelevamiento(page, token, RELEVAMIENTO_DEL_PUENTE)).toBe(409);
  await page.reload();
  const relevado = filaDe(page, "Relevamiento de los bienes transferidos", PUENTE);
  await expect(relevado).toContainText("Verificada");
  await expect(relevado).toContainText("Bueno, con óxido superficial en barandas");
  await expect(relevado).toContainText("Dominio del Estado Nacional");
  await expect(relevado).toContainText("Contrato: Cruce de fibra óptica · CT-0001");
  await expect(relevado).toContainText("20/11/2026");
  await expect(relevado).toContainText("Equipo de relevamiento de prueba");
  await expect(page.getByRole("list", { name: "Resumen de lo que se ve" })).toContainText("1 verificado");

  // El filtro de existencia deja solo los verificados.
  await page.getByLabel("Existencia").selectOption({ label: "Verificada" });
  await expect(
    page.getByRole("table", { name: "Relevamiento de los bienes transferidos" }).getByRole("row"),
  ).toHaveCount(2);
  await expect(filaDe(page, "Relevamiento de los bienes transferidos", PUENTE)).toHaveCount(1);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 3. Capa: el puente en su tramo del ramal C3, en operación, dibujado por km y en la tabla.
  await pestanas(page).getByRole("link", { name: "Capa de bienes" }).click();
  await expect(page).toHaveURL(/\/modulos\/bienes\/capa$/);
  await expect(titulo(page)).toHaveText("Capa geográfica de bienes");
  if (!esTelefono(page)) await expect(migas(page)).toHaveText(/Bienes e inmuebles\s*›?\s*Capa de bienes/);
  await expect(page.getByRole("img", { name: /^Ramal C3 de Belgrano/ })).toHaveAccessibleName(
    "Ramal C3 de Belgrano, del km 100,000 al 200,000: km 100,000 a 150,000 en operación (2 bienes); " +
      "km 150,000 a 200,000 sin operación (1 bien)",
  );
  const tramo = filaDe(page, "Tramos y bienes", "c3-100-150");
  await expect(tramo).toContainText("En operación");
  await expect(tramo).toContainText(`${PUENTE} · km 120,500`);
  await expect(filaDe(page, "Tramos y bienes", "c3-150-200")).toContainText("Sin operación");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // Cada pedido a la API llevó el token de la sesión.
  expect(api.pedidos.every((p) => p.autorizacion === `Bearer ${token}`)).toBe(true);
});

test("la CNRT ve las páginas de bienes: son de lectura", async ({ page }) => {
  await ingresarComo(page, "cnrt");
  for (const [ruta, encabezado] of [
    ["/modulos/bienes", "Inventario de bienes"],
    ["/modulos/bienes/relevamiento", "Relevamiento de bienes transferidos"],
    ["/modulos/bienes/capa", "Capa geográfica de bienes"],
  ] as const) {
    await page.goto(ruta);
    await expect(titulo(page)).toHaveText(encabezado);
    await expect(page.getByText("Tu acceso es de solo lectura")).toHaveCount(0);
  }
});

test("si la API de bienes no responde, el inventario lo dice y deja reintentar", async ({ page }) => {
  const { api } = await ingresarComo(page, "concesionario");
  let caida = true;
  await page.route("**/api/bienes/inventario*", (ruta) =>
    caida
      ? ruta.fulfill({ status: 503, contentType: "application/problem+json", body: '{"title":"Caída","status":503}' })
      : ruta.fallback(),
  );
  await page.goto("/modulos/bienes");
  const alerta = page.getByRole("alert");
  await expect(alerta).toContainText("El servidor no respondió. Probá de nuevo en un momento.");
  caida = false;
  await alerta.getByRole("button", { name: "Reintentar" }).click();
  await expect(filaDe(page, "Inventario de bienes", PUENTE)).toHaveCount(1);
  expect(api.pedidos.some((p) => p.ruta === "/bienes/inventario")).toBe(true);
  await sinViolacionesDeAxe(page);
});

test("REQ-BIE-008: un bien fuera de la concesión se ve en la capa como un rombo en su km, con su nombre accesible", async ({
  page,
}) => {
  const { token } = await ingresarComo(page, "concesionario");
  await page.goto("/modulos/bienes/capa");
  await expect(titulo(page)).toHaveText("Capa geográfica de bienes");

  // La API de prueba lo responde como la real (modulos/bienes/src/aplicacion/capa.ts): sin tramo ni situación.
  const capa = await page.evaluate(async (token) => {
    const respuesta = await fetch("/api/bienes/capa", { headers: { authorization: `Bearer ${token}` } });
    return (await respuesta.json()) as { bienes: Record<string, unknown>[] };
  }, token);
  expect(capa.bienes.find((b) => b.descripcion === TERRAPLEN)).toMatchObject({
    ramal: "c12",
    km: 45.3,
    tramo: null,
    situacion: null,
    estado: "fuera_de_la_concesion",
  });

  // El terraplén del ramal C12 no cae en ningún tramo del anexo I: la tira lo dice en palabras, con su km.
  const tira = page.getByRole("img", { name: /^Ramal C12 de Belgrano/ });
  await expect(tira).toHaveAccessibleName(
    "Ramal C12 de Belgrano, del km 45,300 al 45,300: km 45,300 fuera de la concesión (1 bien)",
  );
  // El estado se reconoce por la marca además del color (WCAG 1.4.1): un rombo en el km, sin rango, a la vista.
  const rombo = tira.locator(".capa__tramo--fuera_de_la_concesion");
  await expect(rombo).toHaveCount(1);
  await expect(rombo).toHaveClass(/capa__marca--rombo/);
  await expect(rombo).toBeVisible();
  const giro = await rombo.evaluate((el) => {
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
    return Math.round((Math.atan2(m.b, m.a) * 180) / Math.PI);
  });
  expect(giro).toBe(45);
  await expect(page.getByRole("list", { name: "Estados del tramo" })).toContainText("Fuera de la concesión");

  // En la tabla: un punto en el km, sin tramo, fuera del anexo I.
  const fila = filaDe(page, "Tramos y bienes", TERRAPLEN);
  await expect(fila).toHaveCount(1);
  await expect(fila).toContainText("C12");
  await expect(fila).toContainText("km 45,300");
  await expect(fila).toContainText("Fuera de la concesión");
  await expect(fila).toContainText("Fuera del anexo I");
  await expect(fila).toContainText(`${TERRAPLEN} · km 45,300`);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
});
