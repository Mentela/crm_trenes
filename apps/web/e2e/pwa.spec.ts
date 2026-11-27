import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { conSesionIniciada } from "./oidc-falso.ts";

// PWA instalable (T1-68, ADR 0005), sobre el build (proyectos pwa-* de playwright.config.ts) a 375 y 1280 px: se
// instala, abre sin conexión en su cáscara, nunca sirve la API desde la caché del worker y activa una versión nueva
// solo cuando quien opera la pide, recargando la pantalla completa.

// El build que sirve la vista previa (webServer de playwright.config.ts). `vite preview` lee cada archivo al pedirlo.
const WORKER_DEL_BUILD = path.resolve(import.meta.dirname, "../dist/e2e/sw.js");

const NORMAS_AXE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function sinViolacionesDeAxe(page: Page) {
  const resultado = await new AxeBuilder({ page }).withTags(NORMAS_AXE).analyze();
  expect(resultado.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

/** Espera a que el worker esté activo y controle la página (la primera instalación toma el control sola). */
async function conWorkerActivo(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((listo) => navigator.serviceWorker.addEventListener("controllerchange", listo, { once: true }));
    }
  });
}

test.beforeEach(async ({ page }) => {
  await conSesionIniciada(page, "concesionario");
  await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
});

test("se puede instalar: manifiesto con íconos de 192 y 512 px y un worker que controla la página", async ({
  page,
}) => {
  await conWorkerActivo(page);
  const enlace = await page.locator('link[rel="manifest"]').getAttribute("href");
  expect(enlace).toBe("/manifest.webmanifest");
  const respuesta = await page.request.get(enlace ?? "");
  expect(respuesta.ok()).toBe(true);
  const manifiesto = await respuesta.json();
  expect(manifiesto).toMatchObject({
    name: "CRM ferroviario",
    lang: "es-AR",
    start_url: "/",
    scope: "/",
    display: "standalone",
  });
  const iconos = manifiesto.icons as { src: string; sizes: string; type: string; purpose: string }[];
  for (const tamano of ["192x192", "512x512"]) {
    const icono = iconos.find((i) => i.sizes === tamano && i.purpose === "any" && i.type === "image/png");
    expect(icono, `ícono ${tamano}`).toBeTruthy();
    const imagen = await page.request.get(icono?.src ?? "");
    expect(imagen.headers()["content-type"]).toContain("image/png");
  }
  expect(iconos.some((i) => i.purpose === "maskable")).toBe(true);
  expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL)).toMatch(/\/sw\.js$/);
});

test("sin conexión abre la cáscara con el aviso, y al volver la señal se va el aviso", async ({ page, context }) => {
  await conWorkerActivo(page);
  const franja = page.getByRole("status", { name: "Estado de la conexión" });
  await expect(franja).toHaveCount(0);

  await context.setOffline(true);
  await page.route("**/api/salud", (ruta) => ruta.abort("internetdisconnected"));
  // Una dirección interna cualquiera abre desde la cáscara instalada (el router resuelve la ruta).
  await page.goto("/sistema-de-diseno");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
  await expect(franja).toContainText("Sin conexión.");
  await expect(page.getByRole("alert").filter({ hasText: "Sin conexión con el servidor" })).toBeVisible();
  await sinViolacionesDeAxe(page);
  const anchos = await page.evaluate(() => ({
    visible: document.documentElement.clientWidth,
    total: document.documentElement.scrollWidth,
  }));
  expect(anchos.total).toBe(anchos.visible);

  await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
  await context.setOffline(false);
  await expect(franja).toHaveCount(0);
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByTestId("estado-servidor")).toHaveText(/En línea/);
});

test("los pedidos a la API nunca salen de la caché del worker; la cáscara sí", async ({ page, context }) => {
  await conWorkerActivo(page);
  const respuestas: { url: string; delWorker: boolean }[] = [];
  page.on("response", (r) => respuestas.push({ url: new URL(r.url()).pathname, delWorker: r.fromServiceWorker() }));
  await page.reload();
  await expect(page.getByTestId("estado-servidor")).toHaveText(/En línea/);

  const api = respuestas.filter((r) => r.url.startsWith("/api/"));
  expect(api.length).toBeGreaterThan(0);
  expect(api.every((r) => !r.delWorker)).toBe(true);
  expect(respuestas.find((r) => r.url === "/")?.delWorker).toBe(true);
  expect(respuestas.some((r) => r.url.startsWith("/assets/") && r.delWorker)).toBe(true);

  // Sin conexión, la API falla (la pantalla lo dice) en vez de devolver una respuesta vieja guardada.
  await page.unroute("**/api/salud");
  await context.setOffline(true);
  const resultado = await page.evaluate(() =>
    fetch("/api/salud").then(
      (r) => `respondió ${r.status}`,
      () => "falló",
    ),
  );
  expect(resultado).toBe("falló");
  await context.setOffline(false);
});

test("una versión nueva espera al aviso y, al actualizar, recarga la pantalla completa", async ({ page }) => {
  await conWorkerActivo(page);
  // Se publica una versión nueva: el mismo worker con otro contenido (el navegador lo compara byte a byte). Cada test
  // agrega su propia marca, así otro proyecto en paralelo nunca deja el archivo igual al que ya está instalado.
  appendFileSync(WORKER_DEL_BUILD, `\n// versión nueva del e2e ${randomUUID()}\n`);
  await page.evaluate(() => {
    (window as unknown as { marca: string }).marca = "versión anterior";
  });
  await page.evaluate(async () => {
    const registro = await navigator.serviceWorker.getRegistration();
    await registro?.update();
  });

  const aviso = page.getByRole("status", { name: "Versión nueva" });
  await expect(aviso).toContainText("Hay una versión nueva del CRM.");
  // Mientras no la piden, la página sigue siendo la misma y con el worker anterior.
  expect(await page.evaluate(() => (window as unknown as { marca?: string }).marca)).toBe("versión anterior");
  await sinViolacionesDeAxe(page);

  await aviso.getByRole("button", { name: "Actualizar ahora" }).click();
  await expect(aviso).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
  await expect.poll(() => page.evaluate(() => (window as unknown as { marca?: string }).marca)).toBeUndefined();
  expect(
    await page.evaluate(async () => {
      const registro = await navigator.serviceWorker.getRegistration();
      return { esperando: Boolean(registro?.waiting), controlada: Boolean(navigator.serviceWorker.controller) };
    }),
  ).toEqual({ esperando: false, controlada: true });
});
