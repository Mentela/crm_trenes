import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { sinAnimaciones } from "./animaciones.ts";
import { ApiDeDocumentosFalsa } from "./api-documentos-a-la-cnrt-falsa.ts";
import { ApiDeRedFalsa } from "./api-red-falsa.ts";
import { ApiDeSucesosFalsa } from "./api-sucesos-falsa.ts";
import { conSesionIniciada, type NombreDeUsuario } from "./oidc-falso.ts";

// La presentación del parte diario y del registro semestral a la CNRT (T1-451; REQ-SUC-014 y REQ-SUC-018), de punta a
// punta en el navegador: el concesionario emite, baja y registra el envío; un Jefe de UP decide sobre uno cargado tarde;
// se anula con su causa; y la CNRT solo mira. Se entra por el módulo, a 375 y 1280 px, en los dos temas.

const AHORA = "2026-11-30T12:00:00-03:00";
const AL_DIA_SIGUIENTE = "2026-12-01T09:00:00-03:00";
const VENCE_EL_PARTE = "2026-12-01T02:59:59.999Z";
const PARTE = { tipo: "parte_diario", linea: "belgrano", periodo: "2026-11-29", vence: VENCE_EL_PARTE };

const principal = (page: Page) => page.getByRole("main");
const remision = (page: Page) => principal(page).getByRole("region", { name: "Remisión a la CNRT", exact: true });
const hecho = (page: Page) => remision(page).locator(".sucesos-remision__hecho");

async function ingresarComo(page: Page, usuario: NombreDeUsuario, ahora = AHORA) {
  await page.clock.setFixedTime(new Date(ahora));
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("crm.tema", "sistema"));
  const { access_token } = await conSesionIniciada(page, usuario);
  await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
  await new ApiDeRedFalsa(page, access_token).instalar();
  const sucesos = await new ApiDeSucesosFalsa(page, access_token).instalar();
  const documentos = await new ApiDeDocumentosFalsa(page, access_token).instalar();
  sucesos.ahora = documentos.ahora = () => Date.parse(ahora);
  return documentos;
}

/** Del módulo a una de sus páginas, con su enlace. */
async function ir(page: Page, enlace: string) {
  await page.goto("/modulos/sucesos");
  await principal(page).getByRole("link", { name: enlace }).click();
}

/** El parte del 29/11, que vence el 30/11 a las 23:59: hoy, o ayer si se mira desde el 1/12 (`diasAtras`: 2). */
async function irAlParteDeAyer(page: Page, diasAtras = 1) {
  await ir(page, "Parte diario");
  for (let i = 0; i < diasAtras; i++) await page.getByRole("button", { name: "Día anterior" }).click();
  await expect(principal(page).getByRole("paragraph").first()).toContainText("Parte del 29/11/2026");
}

const anchos = (page: Page) =>
  page.evaluate(() => ({
    visible: document.documentElement.clientWidth,
    total: document.documentElement.scrollWidth,
  }));

/** A 320 px tampoco hay scroll horizontal (WCAG 2.2 AA 1.4.10). Se mide en el proyecto móvil: el estado es el mismo. */
async function entraEn320(page: Page) {
  const propio = page.viewportSize();
  if (!propio || propio.width > 640) return;
  await page.setViewportSize({ width: 320, height: propio.height });
  await expect.poll(() => anchos(page)).toEqual({ visible: 320, total: 320 });
  await page.setViewportSize(propio);
  await expect.poll(async () => (await anchos(page)).visible).toBe(propio.width);
}

/** Sin violaciones de axe (WCAG 2.2 AA) ni scroll horizontal, en los dos temas. */
async function accesible(page: Page) {
  for (const tema of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: tema });
    const html = page.locator("html");
    if (tema === "dark") await expect(html).toHaveAttribute("data-tema", "oscuro");
    else await expect(html).not.toHaveAttribute("data-tema", "oscuro");
    await sinAnimaciones(html);
    await page.evaluate(() => window.scrollTo(0, 0));
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    const { visible, total } = await anchos(page);
    expect(total).toBe(visible);
  }
  await entraEn320(page);
}

test("REQ-SUC-018: el concesionario emite el parte, baja el PDF y registra el envío con su acuse", async ({ page }) => {
  const api = await ingresarComo(page, "concesionario");
  await irAlParteDeAyer(page);
  const panel = remision(page);
  // Todavía no se emitió: se dice cómo está la remisión.
  await expect(panel).toContainText("Vence el 30/11/2026 23:59");
  await expect(panel).toContainText("No hay ningún parte emitido de Belgrano");
  await expect(panel).toContainText("Estado: Pendiente");
  // La región de lo que quedó hecho ya existe, vacía, para el lector de pantalla (WCAG 4.1.3).
  await expect(panel.getByRole("status")).toHaveText("");
  await accesible(page);

  // Emitir: el corte arranca en la hora de ahora, en hora argentina.
  await panel.getByRole("button", { name: "Emitir el parte de Belgrano" }).click();
  await expect(panel.getByLabel("Fecha de corte", { exact: true })).toBeFocused();
  await expect(panel.getByLabel("Fecha de corte", { exact: true })).toHaveValue("2026-11-30T12:00");
  await panel.getByRole("button", { name: "Emitir", exact: true }).click();
  await expect(hecho(page)).toBeFocused();
  await expect(hecho(page)).toContainText("Emitimos el parte del 29/11/2026 de Belgrano, con corte 30/11/2026 12:00.");

  const descarga = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Bajar el PDF" }).click();
  expect((await descarga).suggestedFilename()).toMatch(/^parte-diario-belgrano-2026-11-29-.+\.pdf$/);

  // Registrar el envío: primero vacío, que dice qué falta; después completo.
  await panel.getByRole("button", { name: "Registrar el envío" }).click();
  const envio = panel.getByRole("form", { name: "Registrar el envío a la CNRT" });
  await envio.getByRole("button", { name: "Registrar el envío" }).click();
  await expect(envio.getByLabel("Cuándo se mandó", { exact: true })).toBeFocused();
  await accesible(page);
  await envio.getByRole("button", { name: "Ahora en «Cuándo se mandó»" }).click();
  await envio.getByRole("combobox", { name: "Canal" }).selectOption({ label: "Correo electrónico" });
  await envio.getByRole("textbox", { name: "Destinatario" }).fill("partes@cnrt.example");
  await envio.getByRole("textbox", { name: "Constancia" }).fill("Acuse 4471");
  await envio
    .getByLabel("Archivo del acuse (opcional)")
    .setInputFiles({ name: "acuse.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7") });
  await envio.getByRole("button", { name: "Registrar el envío" }).click();
  await expect(hecho(page)).toContainText("La remisión quedó cumplida el 30/11/2026 12:00.");
  await expect(panel).toContainText("Estado: Cumplida");
  await expect(panel.getByRole("article", { name: "Envío del 30/11/2026 12:00" })).toContainText("Vos");
  await accesible(page);

  expect(api.escrituras.map((e) => e.cuerpo)).toEqual([
    { tipo: "parte_diario", linea: "belgrano", periodo: "2026-11-29", corte: "2026-11-30T12:00:00-03:00" },
    {
      huella: api.documentos[0]?.huella,
      enviadoEn: "2026-11-30T12:00:00-03:00",
      canal: "correo_electronico",
      destinatario: "partes@cnrt.example",
      constancia: "Acuse 4471",
      archivo: { tipo: "application/pdf", contenido: Buffer.from("%PDF-1.7").toString("base64") },
    },
  ]);
});

test("REQ-SUC-014: el concesionario anula un envío que rebotó, con la causa que ve la CNRT y el motivo", async ({
  page,
}) => {
  const api = await ingresarComo(page, "concesionario");
  const envio = api.enviado(api.emitido(PARTE), {});
  await irAlParteDeAyer(page);
  const panel = remision(page);
  await expect(panel).toContainText("Estado: Cumplida");
  await panel.getByRole("button", { name: "Anular el envío" }).click();
  const anulacion = panel.getByRole("form", { name: "Anular el envío" });
  await anulacion.getByRole("combobox", { name: "Causa" }).selectOption({ label: "Rebotó" });
  await anulacion.getByRole("textbox", { name: "Motivo" }).fill("El correo volvió con error de casilla");
  await accesible(page);
  await anulacion.getByRole("button", { name: "Anular el envío" }).click();
  await expect(hecho(page)).toContainText("Anulaste el envío. La remisión sigue pendiente");
  await expect(panel).toContainText("Estado: Pendiente");
  expect(api.escrituras).toEqual([
    {
      ruta: `/envios-a-la-cnrt/${envio.id}/anulacion`,
      cuerpo: { causa: "rebotado", motivo: "El correo volvió con error de casilla" },
    },
  ]);
});

test("REQ-SUC-014: el registro muestra lo que salió «[reservado]» y no registra el envío sin confirmar la lectura", async ({
  page,
}) => {
  const api = await ingresarComo(page, "concesionario");
  api.emitido({
    tipo: "registro_semestral",
    linea: "belgrano",
    periodo: "1",
    vence: "2026-10-15T02:59:59.999Z",
    sucesos: 3,
    textosReservados: [
      { numero: "BEL-2026-0003", campo: "causas" },
      { numero: "BEL-2026-0003", campo: "medidas" },
    ],
  });
  await ir(page, "Registro semestral");
  const panel = remision(page);
  await expect(panel).toContainText("Estado: Vencida");
  await expect(panel).toContainText("BEL-2026-0003: causas presuntas y medidas adoptadas");
  await panel.getByRole("button", { name: "Registrar el envío" }).click();
  const envio = panel.getByRole("form", { name: "Registrar el envío a la CNRT" });
  await envio.getByRole("button", { name: "Ahora en «Cuándo se mandó»" }).click();
  await envio.getByRole("combobox", { name: "Canal" }).selectOption("nota");
  await envio.getByRole("textbox", { name: "Destinatario" }).fill("Mesa de entradas de la CNRT");
  await envio.getByRole("textbox", { name: "Constancia" }).fill("Nota 118");
  await envio.getByRole("button", { name: "Registrar el envío" }).click();
  const casilla = envio.getByRole("checkbox", { name: /Leí en el PDF todas las causas/ });
  await expect(casilla).toBeFocused();
  await expect(casilla).toHaveAccessibleDescription(/Leé todas las causas y las medidas/);
  expect(api.escrituras).toEqual([]);
  await accesible(page);
  await casilla.check();
  await envio.getByRole("button", { name: "Registrar el envío" }).click();
  await expect(hecho(page)).toContainText("La remisión quedó cumplida con atraso");
});

test("REQ-SUC-014: el Jefe de UP aprueba la hora de un envío cargado tarde; si otro ya decidió, lo dice sin perder lo escrito", async ({
  page,
}) => {
  // Emitido y mandado en plazo, y cargado al día siguiente, ya vencido: por eso espera la decisión (contrato 24).
  const api = await ingresarComo(page, "jefe-up-belgrano", AL_DIA_SIGUIENTE);
  const documento = api.emitido({ ...PARTE, corte: "2026-11-30T10:30:00.000Z", emitidoEn: "2026-11-30T10:30:00.000Z" });
  const envio = api.enviado(documento, {
    enviadoEn: "2026-11-30T11:00:00.000Z",
    aValidar: true,
    archivo: { huella: "0".repeat(64), tipo: "application/pdf" },
  });
  await irAlParteDeAyer(page, 2);
  const panel = remision(page);
  await expect(panel.getByRole("group", { name: "Parte diario a la CNRT" })).toContainText("A validar");
  await panel.getByRole("button", { name: "Aprobar o rechazar la hora" }).click();
  const decision = panel.getByRole("form", { name: "Decidir sobre la hora declarada" });
  await expect(decision.getByRole("combobox", { name: "Decisión" })).toBeFocused();
  await decision.getByRole("combobox", { name: "Decisión" }).selectOption("aprobada");
  const fundamento = decision.getByRole("textbox", { name: "Fundamento" });
  await fundamento.fill("El acuse muestra la hora declarada");
  await accesible(page);

  // Otra persona decide mientras tanto.
  envio.aValidar = false;
  envio.validacion = {
    id: "vec_otra",
    decision: "rechazada",
    decididaEn: AL_DIA_SIGUIENTE,
    fundamento: "La fecha del sello es otra",
  };
  await decision.getByRole("button", { name: "Guardar la decisión" }).click();
  await expect(decision.getByRole("alert")).toContainText("El envío ya se validó");
  await expect(panel).toContainText("Rechazada el 01/12/2026 09:00. La fecha del sello es otra");
  await expect(fundamento).toHaveValue("El acuse muestra la hora declarada");
  await accesible(page);
  // El botón que abría el formulario ya no está: el foco queda en el envío (WCAG 2.4.3).
  await decision.getByRole("button", { name: "Cerrar" }).click();
  await expect(panel.getByRole("article", { name: "Envío del 30/11/2026 08:00" })).toBeFocused();

  // De nuevo desde el principio, sin que nadie haya decidido: la aprobación deja la remisión cumplida a la hora declarada.
  envio.aValidar = true;
  envio.validacion = null;
  await irAlParteDeAyer(page, 2);
  await panel.getByRole("button", { name: "Aprobar o rechazar la hora" }).click();
  await decision.getByRole("combobox", { name: "Decisión" }).selectOption("aprobada");
  await fundamento.fill("El acuse muestra la hora declarada");
  await decision.getByRole("button", { name: "Guardar la decisión" }).click();
  await expect(hecho(page)).toContainText(
    "Aprobaste la hora declarada. La remisión quedó cumplida el 30/11/2026 08:00.",
  );
});

test("REQ-SUC-018: un concesionario limitado a su empresa ve el vencimiento y que no puede ver los documentos, sin estado ni «Emitir»", async ({
  page,
}) => {
  const api = await ingresarComo(page, "jefe-via-belgrano");
  api.enviado(api.emitido(PARTE), {});
  await irAlParteDeAyer(page);
  const panel = remision(page);
  await expect(panel).toContainText("con tu alcance no se ve si ya se emitió o se envió");
  await expect(panel).toContainText("Vence el 30/11/2026 23:59");
  await expect(panel).not.toContainText("Estado:");
  await expect(panel.getByRole("button")).toHaveCount(0);
  await accesible(page);
});

test("REQ-SUC-014: la CNRT ve el documento, el envío y la causa de la anulación, sin acciones que escriban", async ({
  page,
}) => {
  const api = await ingresarComo(page, "cnrt");
  api.enviado(api.emitido(PARTE), {
    anulacion: { id: "ane_1", anuladoEn: AHORA, causa: "documento_equivocado", motivo: "Interno", anuladoPor: "x" },
  });
  await irAlParteDeAyer(page);
  const panel = remision(page);
  await expect(panel).toContainText("Documento equivocado");
  await expect(panel).not.toContainText("Interno");
  await expect(panel.getByRole("button")).toHaveText(["Bajar el PDF"]);
  await accesible(page);
});

test("REQ-SUC-014: la CNRT ve que se anuló el único envío del período, cuándo y la causa, aunque no vea el documento", async ({
  page,
}) => {
  const api = await ingresarComo(page, "cnrt", AL_DIA_SIGUIENTE);
  const { tipo, linea, periodo } = PARTE;
  api.anulados.push({
    ...{ tipo, linea, periodo },
    registradoEn: "2026-11-30T15:00:00.000Z",
    anuladoEn: "2026-11-30T18:20:00.000Z",
    causa: "documento_equivocado",
  });
  await irAlParteDeAyer(page, 2);
  const panel = remision(page);
  await expect(panel).toContainText("Estado: Vencida");
  await expect(panel).toContainText("No hay ningún parte de Belgrano a la vista: el envío registrado se anuló.");
  const envio = panel.getByRole("list", { name: "Envíos anulados de Belgrano" }).getByRole("listitem");
  await expect(envio).toHaveCount(1);
  await expect(envio).toContainText("30/11/2026 12:00");
  await expect(envio).toContainText("30/11/2026 15:20");
  await expect(envio).toContainText("Documento equivocado");
  await expect(panel.getByRole("button")).toHaveCount(0);
  await accesible(page);
});
