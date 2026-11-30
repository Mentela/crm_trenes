import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { ApiDeRedFalsa } from "./api-red-falsa.ts";
import { ApiDeSucesosFalsa } from "./api-sucesos-falsa.ts";
import { conSesionIniciada, type NombreDeUsuario } from "./oidc-falso.ts";

// Páginas de sucesos montadas en la web (T1-65, ADR 0010): por ahora el aviso nuevo (T1-26) en
// /modulos/sucesos/nuevo, de escritura. El journey: cargar un aviso con los datos mínimos (hora, ramal y km, y la
// clasificación), ver los datos de los once que faltan y registrarlo sin informar (REQ-SUC-001: los relojes corren
// desde el alta, aunque falten datos). La CNRT, de solo lectura, no ve la acción (técnico 10.2; REQ-PLA-006). Cada test
// corre a 375 y 1280 px (playwright.config.ts).

const NORMAS_AXE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function sinViolacionesDeAxe(page: Page) {
  // Desde arriba de la página: con el formulario desplazado, axe cuenta como «tapado» (target-size) lo que quedó
  // debajo de la cabecera fija.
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
  // El aviso ubica el suceso por ramal y km con los ramales que la red deja ver al usuario.
  const red = await new ApiDeRedFalsa(page, tokens.access_token).instalar();
  const api = await new ApiDeSucesosFalsa(page, tokens.access_token).instalar();
  return { api, red, token: tokens.access_token };
}

const titulo = (page: Page) => page.getByRole("heading", { level: 1 });
const formulario = (page: Page) => page.getByRole("form", { name: "Aviso inicial" });
const estadoDeLosOnce = (page: Page) => page.getByRole("complementary", { name: "Estado de los once" });

/** Los nueve datos de los once que no carga el aviso mínimo, en el orden de SO-PE-001 V.1.1.1. */
const FALTANTES = [
  "Tren y locomotora",
  "Conductor y jefe de tren",
  "Origen y destino",
  "Si afecta la vía principal",
  "Magnitud: vagones afectados y posición",
  "Daños en la vía y longitud",
  "Estado del tiempo",
  "Acceso vehicular",
  "Otra información útil",
];

test("journey del aviso nuevo: cargar los datos mínimos, ver los faltantes y registrarlo", async ({ page }) => {
  const { api, red, token } = await ingresarComo(page, "concesionario");

  // 1. Desde el módulo: sin portada propia todavía, la ficha enlaza el aviso nuevo.
  await page.goto("/modulos/sucesos");
  await expect(titulo(page)).toHaveText("Sucesos y emergencias");
  const pantallas = page.getByRole("list", { name: "Pantallas de Sucesos y emergencias" });
  await expect(pantallas.getByRole("link")).toHaveText(["Aviso nuevo"]);
  await pantallas.getByRole("link", { name: "Aviso nuevo" }).click();

  // 2. El formulario, con los once en «falta».
  await expect(page).toHaveURL(/\/modulos\/sucesos\/nuevo$/);
  await expect(titulo(page)).toHaveText("Aviso nuevo");
  await expect(page).toHaveTitle("Aviso nuevo · CRM ferroviario");
  const form = formulario(page);
  await expect(estadoDeLosOnce(page).getByRole("status")).toHaveText("Faltan 11 datos para informar.");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 3. Los datos mínimos: la hora y el lugar (datos 1 y 5), y la clasificación.
  await form.getByRole("combobox", { name: "Línea" }).selectOption({ label: "Belgrano" });
  await form.getByRole("combobox", { name: "Ramal" }).selectOption({ label: "C3" });
  await form.getByRole("textbox", { name: "Km" }).fill("12,400");
  await form.getByLabel("Fecha y hora del suceso").fill("2026-11-30T08:15");
  await form.getByRole("combobox", { name: "Clase" }).selectOption({ label: "Accidente ferroviario" });
  await form.getByRole("combobox", { name: "Tipo de accidente" }).selectOption("descarrilamiento");
  await form.getByRole("combobox", { name: "Gravedad" }).selectOption("accidente_leve");

  // 4. Los faltantes: la lista de los once dice cuáles faltan, y no deja informar sin ellos.
  await expect(estadoDeLosOnce(page).getByRole("status")).toHaveText("Faltan 9 datos para informar.");
  for (const dato of ["Fecha y hora", "Lugar: ramal y kilómetro"]) {
    await expect(estadoDeLosOnce(page).getByRole("listitem").filter({ hasText: dato })).toContainText("Completo");
  }
  for (const dato of FALTANTES) {
    await expect(estadoDeLosOnce(page).getByRole("listitem").filter({ hasText: dato })).toContainText("Falta");
  }
  await form.getByRole("button", { name: "Registrar e informar" }).click();
  await expect(form.getByRole("alert")).toHaveText(
    "No se puede informar: faltan 9 datos de los once. Completalos o marcá «no aplica» con su fundamento.",
  );
  expect(api.escrituras).toEqual([]);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // 5. Se guarda sin informar: queda registrado con su número y la lista de lo que falta para informarlo.
  await form.getByRole("button", { name: "Registrar sin informar" }).click();
  const resultado = page.getByRole("region", { name: "Suceso registrado" });
  await expect(resultado.getByRole("heading", { name: "Suceso registrado" })).toBeFocused();
  await expect(resultado).toContainText("BEL-2026-0001");
  await expect(resultado).toContainText("Ramal c3, km 12,400");
  await expect(resultado).toContainText("Registrado");
  await expect(resultado).toContainText("Para informarlo faltan 9 datos de los once:");
  await expect(resultado.getByRole("listitem")).toHaveText(FALTANTES);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // Un solo alta, sin pasar a informado, con lo cargado y el token de la sesión.
  expect(api.escrituras.map((p) => p.ruta)).toEqual(["/sucesos"]);
  expect(api.escrituras[0]?.cuerpo).toMatchObject({
    linea: "belgrano",
    ramal: "c3",
    km: 12.4,
    horaSuceso: "2026-11-30T08:15:00-03:00",
    clase: "accidente",
    categoria: "descarrilamiento",
    gravedad: "accidente_leve",
  });
  expect(api.pedidos.every((p) => p.autorizacion === `Bearer ${token}`)).toBe(true);
  expect(red.pedidos.some((p) => p.ruta === "/red/ramales")).toBe(true);

  // 6. «Cargar otro aviso» vuelve al formulario y conserva el lugar.
  await resultado.getByRole("button", { name: "Cargar otro aviso" }).click();
  await expect(form.getByRole("combobox", { name: "Ramal" })).toHaveValue("c3");
  await expect(form.getByRole("textbox", { name: "Km" })).toHaveValue("");
});

test("REQ-PLA-006: la CNRT no ve la acción del aviso nuevo y la ruta le muestra «solo lectura»", async ({ page }) => {
  const { api } = await ingresarComo(page, "cnrt");

  // En el módulo no aparece el enlace al aviso: la única pantalla es de carga.
  await page.goto("/modulos/sucesos");
  await expect(titulo(page)).toHaveText("Sucesos y emergencias");
  await expect(page.getByRole("heading", { name: "Estas pantallas son de carga" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Aviso nuevo" })).toHaveCount(0);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // Por la URL tampoco llega al formulario: la ruta le dice que su acceso es de solo lectura.
  await page.goto("/modulos/sucesos/nuevo");
  await expect(titulo(page)).toHaveText("Tu acceso es de solo lectura");
  await expect(formulario(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Registrar/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Volver al módulo" })).toHaveAttribute("href", "/modulos/sucesos");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
  expect(api.escrituras).toEqual([]);
});
