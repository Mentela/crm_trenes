import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { sinAnimaciones } from "./animaciones.ts";
import { conSesionIniciada } from "./oidc-falso.ts";

// T1-572 (ADR 0024, punto 7 y enmienda 3; Ley 25.326, art. 9): quien tiene el rol `administracion` ve en Panorama los
// avisos de operación. La API está simulada con la forma de `GET /operacion/avisos` y su cierre (T1-571). Corre a 375 y
// 1280 px, en claro y en oscuro, con axe.

const NORMAS_AXE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const MAQUINA = "worker-norte-7";
const RUTA = "/var/lib/crm/exportaciones/temporales/crm-exportacion-9f2c1a7be4";

const ABIERTO = {
  id: "avi_11111111-1111-4111-8111-111111111111",
  tipo: "resto-de-exportacion-sin-borrar",
  maquina: MAQUINA,
  disco: "3f0a5c1e-77b2-4c0d-9a51-2d1f6be0c901",
  ruta: RUTA,
  codigo: "EACCES",
  desde: "2026-12-28T02:30:00.000Z",
  ultimaRevision: "2026-12-30T11:10:00.000Z",
  resueltoEn: null,
  resolucion: null,
  cerradoPor: null,
};
const RESUELTO = {
  ...ABIERTO,
  id: "avi_22222222-2222-4222-8222-222222222222",
  tipo: "carpeta-de-exportacion-ilegible",
  maquina: "worker-sur-2",
  ruta: "/var/lib/crm/exportaciones/temporales",
  resueltoEn: "2026-12-29T18:00:00.000Z",
  resolucion: "ya-no-esta",
  cerradoPor: "sistema:operacion",
};

/** La API de prueba: guarda cada pedido de los avisos y recuerda lo que se cerró. */
async function conLaApi(page: Page) {
  const pedidos: string[] = [];
  await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
  await page.route("**/api/red/ramales", (ruta) => ruta.fulfill({ json: { lineas: [] } }));
  await page.route("**/api/operacion/avisos**", (ruta) => {
    const pedido = ruta.request();
    pedidos.push(`${pedido.method()} ${new URL(pedido.url()).pathname} ${pedido.postData() ?? ""}`.trim());
    if (pedido.method() === "POST") return ruta.fulfill({ status: 204 });
    return ruta.fulfill({
      headers: { "cache-control": "no-store" },
      json: { avisos: [ABIERTO, RESUELTO], siguiente: null, consultadoEn: "2026-12-30T15:00:00.000Z" },
    });
  });
  return pedidos;
}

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

const panel = (page: Page) => page.getByRole("region", { name: "Avisos de operación" });

test("quien opera el sistema ve los avisos, pedidos una sola vez, y los vuelve a pedir con el botón", async ({
  page,
}, info) => {
  const consola: string[] = [];
  page.on("console", (mensaje) => consola.push(mensaje.text()));
  await conSesionIniciada(page, "operacion-del-sistema");
  const pedidos = await conLaApi(page);
  await page.goto("/");

  const [abierto, resuelto] = [
    panel(page).getByRole("article", { name: "Quedó una carpeta de exportación sin borrar" }),
    panel(page).getByRole("article", { name: "No se pudo revisar la carpeta de exportaciones" }),
  ];
  await expect(abierto).toContainText(MAQUINA);
  await expect(abierto).toContainText(RUTA);
  await expect(abierto).toContainText("27/12/2026 23:30");
  await expect(abierto).toContainText("La última revisión fue hace más de una hora");
  await expect(resuelto).toContainText("El sistema, solo");

  // Volver a la ventana es lo que hace repetir a TanStack Query por omisión: acá no (ADR 0024, enmienda 3).
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
  });
  await page.waitForTimeout(300);
  expect(pedidos).toEqual(["GET /api/operacion/avisos"]);
  await panel(page).getByRole("button", { name: "Volver a pedir" }).click();
  await expect.poll(() => pedidos).toEqual(["GET /api/operacion/avisos", "GET /api/operacion/avisos"]);

  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
  await page.screenshot({ path: info.outputPath(`avisos-claro-${info.project.name}.png`), fullPage: true });

  await page.evaluate(() => localStorage.setItem("crm.tema", "oscuro"));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-tema", "oscuro");
  await expect(abierto).toContainText(MAQUINA);
  await sinViolacionesDeAxe(page);
  await page.screenshot({ path: info.outputPath(`avisos-oscuro-${info.project.name}.png`), fullPage: true });

  // Ley 25.326, art. 9 (ADR 0024, punto 8): la máquina y la carpeta no quedan en ningún lado del navegador.
  const guardado = await page.evaluate(async () => {
    const enCache = await Promise.all(
      (await caches.keys()).map(async (c) => (await (await caches.open(c)).keys()).map((r) => r.url)),
    );
    const bases = (await indexedDB.databases()).map((b) => b.name);
    return JSON.stringify([{ ...localStorage }, { ...sessionStorage }, enCache, bases, location.href, document.title]);
  });
  for (const reservado of [MAQUINA, RUTA]) {
    expect(guardado).not.toContain(reservado);
    expect(consola.join("\n")).not.toContain(reservado);
  }
});

test("los otros roles no ven los avisos, y la pantalla no los pide por ellos", async ({ page }) => {
  await conSesionIniciada(page, "concesionario");
  const pedidos = await conLaApi(page);
  await page.goto("/");
  await expect(page.getByTestId("estado-servidor")).toContainText("En línea");
  await expect(panel(page)).toHaveCount(0);
  expect(pedidos).toEqual([]);
});

test("con el alcance limitado (404) lo explica sin mostrar un error", async ({ page }) => {
  await conSesionIniciada(page, "operacion-del-sistema");
  await conLaApi(page);
  await page.route("**/api/operacion/avisos**", (ruta) =>
    ruta.fulfill({
      status: 404,
      contentType: "application/problem+json",
      body: JSON.stringify({ title: "No encontrado", status: 404, codigo: "no-encontrado" }),
    }),
  );
  await page.goto("/");
  await expect(panel(page)).toContainText("Los avisos de operación son de toda la concesión");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await sinViolacionesDeAxe(page);
});

test("cerrar a mano, con teclado: pide confirmación, dice que no se deshace y muestra el aviso resuelto", async ({
  page,
}, info) => {
  await conSesionIniciada(page, "operacion-del-sistema");
  const pedidos = await conLaApi(page);
  await page.goto("/");
  const boton = panel(page).getByRole("button", { name: `Cerrar a mano el aviso de ${MAQUINA}, en ${RUTA}` });
  await boton.focus();
  await page.keyboard.press("Enter");

  const dialogo = page.getByRole("dialog", { name: "Cerrar el aviso a mano" });
  await expect(dialogo.getByRole("heading", { name: "Cerrar el aviso a mano" })).toBeFocused();
  await expect(dialogo).toHaveAccessibleDescription(/se tiene que borrar.*no se deshace/);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
  await page.screenshot({ path: info.outputPath(`cierre-${info.project.name}.png`) });

  // Escape lo cancela y devuelve el foco al botón.
  await page.keyboard.press("Escape");
  await expect(dialogo).toBeHidden();
  await expect(boton).toBeFocused();
  await page.keyboard.press("Enter");

  // Sin motivo no manda nada: lo señala y lleva el foco a la primera opción.
  await dialogo.getByRole("button", { name: "Cerrar el aviso" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialogo).toContainText("Elegí qué se hizo con la carpeta.");
  await expect(dialogo.getByRole("radio", { name: "Se borró la carpeta" })).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await expect(dialogo.getByRole("button", { name: "Cancelar" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");

  await expect(dialogo).toBeHidden();
  const cerrado = panel(page).getByRole("article", { name: "Quedó una carpeta de exportación sin borrar" });
  await expect(cerrado).toContainText("Resuelto");
  await expect(cerrado).toContainText("Se borró la carpeta");
  await expect(cerrado).toBeFocused();
  // El cierre no vuelve a pedir la lista.
  expect(pedidos).toEqual([
    "GET /api/operacion/avisos",
    `POST /api/operacion/avisos/${ABIERTO.id}/cierre {"motivo":"carpeta-borrada-a-mano"}`,
  ]);
  await sinViolacionesDeAxe(page);
});

test("el cierre de la carpeta que no se pudo leer dice que no se borre entera", async ({ page }, info) => {
  const ilegible = { ...ABIERTO, tipo: "carpeta-de-exportacion-ilegible", ruta: "/tmp" };
  await conSesionIniciada(page, "operacion-del-sistema");
  await conLaApi(page);
  await page.route("**/api/operacion/avisos**", (ruta) =>
    ruta.fulfill({ json: { avisos: [ilegible], siguiente: null, consultadoEn: "2026-12-30T15:00:00.000Z" } }),
  );
  await page.goto("/");
  await panel(page)
    .getByRole("button", { name: /Cerrar a mano/ })
    .click();
  const dialogo = page.getByRole("dialog", { name: "Cerrar el aviso a mano" });
  await expect(dialogo).toHaveAccessibleDescription(/No borres la carpeta entera.*no se deshace/);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
  await page.screenshot({ path: info.outputPath(`cierre-ilegible-${info.project.name}.png`) });
});

test("si al cerrar uno la API ya no permite verlos (403), el diálogo se va y no queda ningún aviso", async ({
  page,
}, info) => {
  await conSesionIniciada(page, "operacion-del-sistema");
  const pedidos = await conLaApi(page);
  await page.route("**/api/operacion/avisos/*/cierre", (ruta) => {
    pedidos.push("cierre");
    return ruta.fulfill({
      status: 403,
      contentType: "application/problem+json",
      body: JSON.stringify({ title: "Acción no permitida", status: 403, codigo: "prohibido" }),
    });
  });
  await page.goto("/");
  await panel(page)
    .getByRole("button", { name: /Cerrar a mano/ })
    .click();
  const dialogo = page.getByRole("dialog", { name: "Cerrar el aviso a mano" });
  await dialogo.getByRole("radio", { name: "Se borró la carpeta" }).check();
  await dialogo.getByRole("button", { name: "Cerrar el aviso" }).click();

  await expect(dialogo).toHaveCount(0);
  await expect(panel(page)).toContainText("No se cerró: tu usuario no puede hacerlo.");
  await expect(panel(page)).toContainText("Tu rol no permite ver los avisos de operación.");
  await expect(panel(page).getByRole("article")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(MAQUINA);
  await expect(panel(page).getByRole("button", { name: "Volver a pedir" })).toBeFocused();
  expect(pedidos).toEqual(["GET /api/operacion/avisos", "cierre"]);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
  await page.screenshot({ path: info.outputPath(`sin-acceso-${info.project.name}.png`) });
});

test("en el teléfono, los controles de los avisos miden al menos 44 px de alto", async ({ page }) => {
  await conSesionIniciada(page, "operacion-del-sistema");
  await conLaApi(page);
  await page.goto("/");
  await panel(page)
    .getByRole("button", { name: /Cerrar a mano/ })
    .click();
  const dialogo = page.getByRole("dialog", { name: "Cerrar el aviso a mano" });
  await sinAnimaciones(dialogo);
  const minimo = (page.viewportSize()?.width ?? 0) < 960 ? 44 : 34;
  for (const control of [
    panel(page).getByRole("button", { name: "Volver a pedir", includeHidden: true }),
    dialogo.getByRole("button", { name: "Cancelar" }),
    dialogo.getByRole("button", { name: "Cerrar el aviso" }),
    dialogo.locator("label").first(),
  ]) {
    expect((await control.boundingBox())?.height).toBeGreaterThanOrEqual(minimo);
  }
});
