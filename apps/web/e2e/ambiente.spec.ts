import AxeBuilder from "@axe-core/playwright";
import { type BrowserContext, expect, type Page, test } from "@playwright/test";
import { type AltaDePasivo, type AltaDePunto, ApiDeAmbienteFalsa } from "./api-ambiente-falsa.ts";
import { conSesionIniciada, type NombreDeUsuario } from "./oidc-falso.ts";

// App de campo de ambiente montada en la web (T1-55, T1-69, ADR 0010): el relevamiento de la línea de base en
// /modulos/ambiente/campo y la captura de puntos y pasivos con fotos, que funcionan sin conexión con la cola de la
// web (T1-57, ADR 0005). El journey: capturar un punto con foto sin conexión, verlo pendiente y verlo enviado al
// volver la conexión. Cada test corre a 375 y 1280 px (playwright.config.ts).

const NORMAS_AXE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/** Dónde dice el GPS de prueba que está el teléfono (sintético, en la zona del ramal C3). */
const POSICION = { latitude: -31.41, longitude: -64.19 };

/** Una foto PNG de 1×1 px: la captura acepta JPEG o PNG; sin EXIF, la hora y la posición son las del teléfono. */
const FOTO_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

test.use({ geolocation: POSICION, permissions: ["geolocation"] });

async function sinViolacionesDeAxe(page: Page) {
  // Desde arriba de la página: después de guardar, el navegador deja el formulario desplazado y axe cuenta como
  // «tapado» (target-size) el campo que quedó debajo de la cabecera fija, que se ve al volver a subir.
  await page.evaluate(() => window.scrollTo(0, 0));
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
  const api = await new ApiDeAmbienteFalsa(page, tokens.access_token).instalar();
  return { api, token: tokens.access_token };
}

const titulo = (page: Page) => page.getByRole("heading", { level: 1 });
const pestanas = (page: Page) => page.getByRole("navigation", { name: "Secciones de campo" });
const pendientes = (page: Page) => page.getByRole("list", { name: "Registros guardados en el teléfono" });
const franjaSinConexion = (page: Page) => page.getByRole("status", { name: "Estado de la conexión" });

const DESCRIPCION_DEL_PUNTO = "Punto en el ramal c3, km 120,500";

/** Completa la captura de un punto en el ramal C3 con una foto, sin guardarla. */
async function completarPunto(page: Page) {
  await page.getByLabel("Línea").selectOption("belgrano");
  await page.getByLabel("Ramal").fill("c3");
  await page.getByLabel("Km", { exact: true }).fill("120,500");
  await page.getByLabel("Descripción").fill("Cuneta con residuos sólidos dispersos junto al alambrado");
  await page.getByLabel("Sacar o elegir fotos").setInputFiles({
    name: "cuneta.png",
    mimeType: "image/png",
    buffer: FOTO_PNG,
  });
  // La hora y la posición se fijan al adjuntarla: las del teléfono, porque el PNG no trae EXIF.
  const foto = page.getByRole("list", { name: "Fotos adjuntas" }).getByRole("listitem");
  await expect(foto).toHaveCount(1);
  await expect(foto).toContainText("cuneta.png");
  await expect(foto).toContainText("hora del teléfono");
  await expect(foto).toContainText("-31,41000; -64,19000 · posición del teléfono");
}

async function sinConexion(context: BrowserContext, page: Page) {
  await context.setOffline(true);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false);
}

test("journey de campo: capturar un punto con foto sin conexión, verlo pendiente y verlo enviado al volver la señal", async ({
  page,
  context,
}) => {
  const { api, token } = await ingresarComo(page, "concesionario");

  // 1. Desde la página del módulo, que lista sus pantallas, a la portada del relevamiento, con conexión: nada
  // relevado ni pendiente todavía.
  await page.goto("/modulos/ambiente");
  await expect(titulo(page)).toHaveText("Ambiente y social");
  const pantallas = page.getByRole("list", { name: "Pantallas de Ambiente y social" });
  await expect(pantallas.getByRole("link")).toHaveText(["Relevamiento de campo", "Capturar punto", "Capturar pasivo"]);
  await expect(page.getByText("todavía no tiene pantallas")).toHaveCount(0);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
  await pantallas.getByRole("link", { name: "Relevamiento de campo" }).click();
  await expect(page).toHaveURL(/\/modulos\/ambiente\/campo$/);
  await expect(titulo(page)).toHaveText("Relevamiento de campo");
  await expect(page).toHaveTitle("Relevamiento de campo · CRM ferroviario");
  await expect(pestanas(page).getByRole("link", { name: "Relevamiento de campo" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(page.getByText("Todavía no hay puntos relevados")).toBeVisible();
  await expect(page.getByText("Nada pendiente de envío")).toBeVisible();
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 2. A la captura del punto; ya en la vía, se pierde la señal.
  await page.getByRole("link", { name: "Capturar punto" }).first().click();
  await expect(page).toHaveURL(/\/modulos\/ambiente\/campo\/punto$/);
  await expect(titulo(page)).toHaveText("Capturar punto");
  await sinConexion(context, page);
  await expect(franjaSinConexion(page)).toContainText("Sin conexión.");

  await completarPunto(page);
  await page.getByRole("button", { name: "Guardar punto" }).click();

  // 3. Queda pendiente en el teléfono: el formulario lo dice, la lista lo muestra y la franja de la shell lo cuenta
  // (la página y la shell usan la misma cola). Nada llegó a la API.
  await expect(page.getByText("Sin conexión: quedó guardado en el teléfono como pendiente")).toBeVisible();
  const pendiente = pendientes(page).getByRole("listitem").filter({ hasText: DESCRIPCION_DEL_PUNTO });
  await expect(pendiente).toHaveCount(1);
  await expect(pendiente).toContainText("Pendiente de envío");
  await expect(franjaSinConexion(page)).toContainText("1 envío espera la señal");
  await expect(page.getByRole("list", { name: "Fotos adjuntas" })).toHaveCount(0);
  expect(api.altasDePuntos()).toHaveLength(0);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 4. Vuelve la señal: la cola lo envía sola, una vez, y sale de la lista de pendientes.
  await context.setOffline(false);
  await expect(page.getByText("Nada pendiente de envío")).toBeVisible();
  await expect(pendientes(page)).toHaveCount(0);
  await expect(franjaSinConexion(page)).toHaveCount(0);
  await expect.poll(() => api.altasDePuntos().length).toBe(1);
  const [alta] = api.altasDePuntos();
  expect(alta?.autorizacion).toBe(`Bearer ${token}`);
  expect(alta?.claveDeIdempotencia).toMatch(/^[0-9a-f-]{36}$/);
  const cuerpo = alta?.cuerpo as AltaDePunto;
  expect(cuerpo).toMatchObject({ linea: "belgrano", ramal: "c3", km: 120.5 });
  expect(cuerpo.fotos).toHaveLength(1);
  // La hora y la posición viajan como se fijaron al sacar la foto, no las del envío.
  expect(cuerpo.fotos[0]?.dispositivo.posicion).toEqual({ lat: POSICION.latitude, lon: POSICION.longitude });
  expect(cuerpo.fotos[0]?.dispositivo.tomadaEn).toEqual(expect.any(String));

  // 5. Enviado: aparece entre los puntos relevados de la portada.
  await pestanas(page).getByRole("link", { name: "Relevamiento de campo" }).click();
  await expect(titulo(page)).toHaveText("Relevamiento de campo");
  const fila = page.getByRole("table", { name: "Puntos de la línea de base" }).getByRole("row").filter({
    hasText: "Cuneta con residuos sólidos",
  });
  await expect(fila).toHaveCount(1);
  await expect(fila).toContainText("Ramal c3");
  await expect(fila).toContainText("km 120,500");
  await expect(page.getByText("Nada pendiente de envío")).toBeVisible();
  // Una sola alta en todo el recorrido: ni la shell ni la página la volvieron a mandar.
  expect(api.altasDePuntos()).toHaveLength(1);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
});

test("si la API rechaza lo capturado sin conexión, el motivo queda junto al registro y se puede descartar", async ({
  page,
  context,
}) => {
  const { api } = await ingresarComo(page, "concesionario");
  await page.goto("/modulos/ambiente/campo/punto");
  await expect(titulo(page)).toHaveText("Capturar punto");
  await sinConexion(context, page);
  await completarPunto(page);
  await page.getByRole("button", { name: "Guardar punto" }).click();
  await expect(pendientes(page).getByRole("listitem")).toContainText("Pendiente de envío");

  api.rechazarElProximo = { estado: 422, detalle: "El ramal c3 está fuera de tu alcance." };
  await context.setOffline(false);
  const rechazado = pendientes(page).getByRole("listitem").filter({ hasText: DESCRIPCION_DEL_PUNTO });
  await expect(rechazado).toContainText("Rechazado");
  await expect(rechazado).toContainText("La API lo rechazó (422): El ramal c3 está fuera de tu alcance.");
  await sinViolacionesDeAxe(page);

  await rechazado.getByRole("button", { name: `Descartar «${DESCRIPCION_DEL_PUNTO}»` }).click();
  await expect(page.getByText("Nada pendiente de envío")).toBeVisible();
  // No se reintenta: un rechazo de la API es definitivo.
  expect(api.altasDePuntos()).toHaveLength(1);
});

const LIMITES_DE_LA_EXTENSION = "Con dos decimales como máximo, como 12,35, y hasta 9.999.999.999,99 metros";
const extension = (page: Page) => page.getByLabel("Extensión estimada (m)");

/** La captura de un pasivo en el ramal C3 con una foto y sin señal, a falta de la extensión. */
async function completarPasivoSinConexion(page: Page, context: BrowserContext) {
  await page.goto("/modulos/ambiente/campo/pasivo");
  await expect(titulo(page)).toHaveText("Capturar pasivo");
  await sinConexion(context, page);
  await page.getByLabel("Línea").selectOption("belgrano");
  await page.getByLabel("Ramal").fill("c3");
  await page.getByLabel("Km de inicio").fill("120,5");
  await page.getByLabel("Km de fin").fill("120,75");
  await page.getByLabel("Tipo", { exact: true }).selectOption("basural");
  await page
    .getByLabel("Sacar o elegir fotos")
    .setInputFiles({ name: "basural.png", mimeType: "image/png", buffer: FOTO_PNG });
  await expect(page.getByRole("list", { name: "Fotos adjuntas" }).getByRole("listitem")).toHaveCount(1);
}

test("REQ-AMB-002: una extensión que no entra se avisa junto al campo, sin señal, y no llega a la cola", async ({
  page,
  context,
}) => {
  await ingresarComo(page, "concesionario");
  await completarPasivoSinConexion(page, context);
  for (const texto of ["0,004", "12345678901"]) {
    await extension(page).fill(texto);
    await page.getByRole("button", { name: "Guardar pasivo" }).click();
    await expect(extension(page)).toHaveAccessibleDescription(new RegExp(LIMITES_DE_LA_EXTENSION));
    await expect(extension(page)).toBeFocused();
    await expect(extension(page)).toHaveValue(texto);
  }
  await expect(pendientes(page)).toHaveCount(0);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  await extension(page).fill("0,01");
  await page.getByRole("button", { name: "Guardar pasivo" }).click();
  await expect(pendientes(page).getByRole("listitem")).toContainText("Pendiente de envío");
});

test("REQ-AMB-002: un pasivo que la API rechaza se abre desde la lista con su foto, se corrige y sale", async ({
  page,
  context,
}) => {
  const { api } = await ingresarComo(page, "concesionario");
  await completarPasivoSinConexion(page, context);
  await extension(page).fill("12,34");
  await page.getByRole("button", { name: "Guardar pasivo" }).click();
  await expect(pendientes(page).getByRole("listitem")).toContainText("Pendiente de envío");

  // 1. Como lo que se cargó con una versión anterior de la pantalla: la API lo rechaza y se ve el motivo.
  api.rechazarElProximo = { estado: 422, detalle: `extensionEstimadaM: ${LIMITES_DE_LA_EXTENSION}` };
  await context.setOffline(false);
  const rechazado = pendientes(page).getByRole("listitem");
  await expect(rechazado).toContainText(`La API lo rechazó (422): Extensión estimada: ${LIMITES_DE_LA_EXTENSION}`);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 2. Se abre con lo que se había cargado y la misma foto.
  await rechazado.getByRole("link", { name: /^Corregir/ }).click();
  await expect(
    page.getByText("Estás corrigiendo «Pasivo (basural) en el ramal c3, km 120,500 a 120,750»"),
  ).toBeVisible();
  await expect(extension(page)).toHaveValue("12,34");
  await expect(page.getByRole("list", { name: "Fotos adjuntas" }).getByRole("listitem")).toHaveCount(1);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 3. Corregido, sale con la misma foto y el rechazado deja la lista.
  await extension(page).fill("12,35");
  await page.getByRole("button", { name: "Guardar pasivo" }).click();
  await expect(page.getByText("Pasivo registrado en la línea de base.")).toBeVisible();
  await expect(page.getByText("Nada pendiente de envío")).toBeVisible();
  expect(api.altasDePasivos()).toHaveLength(2);
  const [primera, segunda] = api.altasDePasivos().map((p) => p.cuerpo as AltaDePasivo);
  expect(segunda).toEqual({ ...primera, extensionEstimadaM: 12.35 });
});

test("la CNRT no captura: la página del módulo no le ofrece las de campo, y estas le muestran «solo lectura»", async ({
  page,
}) => {
  await ingresarComo(page, "cnrt");
  await page.goto("/modulos/ambiente");
  await expect(titulo(page)).toHaveText("Ambiente y social");
  await expect(page.getByRole("heading", { name: "Estas pantallas son de carga" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Capturar punto" })).toHaveCount(0);
  await sinViolacionesDeAxe(page);
  for (const ruta of ["/modulos/ambiente/campo", "/modulos/ambiente/campo/punto", "/modulos/ambiente/campo/pasivo"]) {
    await page.goto(ruta);
    await expect(titulo(page)).toHaveText("Tu acceso es de solo lectura");
    await expect(page.getByRole("button", { name: /Guardar/ })).toHaveCount(0);
  }
});
