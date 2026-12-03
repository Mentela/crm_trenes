import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { conSesionIniciada } from "./oidc-falso.ts";

// T1-109: con un rol reservado mal asignado la API responde 403 `rol-reservado-no-habilitado` (contrato en
// plataforma/ui/SPEC.md, T1-113; lo emite el verificador en T1-112, acá la API está simulada). La web muestra un aviso
// propio y no reinicia la sesión: nada de «Tu sesión venció» ni vuelta al acceso. Corre a 375 y 1280 px con axe.

const NORMAS_AXE = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const TEXTO = "Tu usuario tiene un rol que no corresponde a tu empresa: pedí que revisen tu asignación de roles";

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

const problema = (codigo: string) => ({
  status: 403,
  contentType: "application/problem+json",
  body: JSON.stringify({ type: "about:blank", title: "Prohibido", status: 403, codigo }),
});

test.beforeEach(async ({ page }) => {
  await conSesionIniciada(page, "concesionario");
});

test("ante el 403 rol-reservado-no-habilitado avisa de la asignación de roles y la sesión sigue abierta", async ({
  page,
}) => {
  let pedidos = 0;
  await page.route("**/api/salud", (ruta) => {
    pedidos++;
    return ruta.fulfill(problema("rol-reservado-no-habilitado"));
  });
  await page.goto("/");

  const aviso = page.getByRole("alert", { name: "Asignación de roles" });
  await expect(aviso).toContainText(TEXTO);
  await expect(aviso).toContainText("Tu sesión sigue abierta");
  expect(pedidos).toBeGreaterThan(0);

  // Sigue adentro: el panorama a la vista, sin pasar por el acceso ni hablar de sesión vencida.
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
  await expect(page.getByText("Tu sesión venció")).toHaveCount(0);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // Recargar no la reinicia: sigue la misma sesión y el aviso vuelve con el próximo 403.
  await page.reload();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("alert", { name: "Asignación de roles" })).toContainText(TEXTO);
});

test("un 403 con otro código no muestra el aviso de asignación de roles", async ({ page }) => {
  await page.route("**/api/salud", (ruta) => ruta.fulfill(problema("sin-permiso")));
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
  // El panorama ya recibió el 403 (lo muestra como error de la consulta) y no hay aviso de roles.
  await expect(page.getByRole("alert").filter({ hasText: "Sin conexión con el servidor" })).toBeVisible();
  await expect(page.getByRole("alert", { name: "Asignación de roles" })).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});

test("T1-138: ante el 403 rol-reservado-no-habilitado queda una sola alerta, la de asignación de roles", async ({
  page,
}, info) => {
  // Las dos consultas de la shell (la salud del panorama y los ramales del selector) chocan con el mismo 403.
  await page.route("**/api/salud", (ruta) => ruta.fulfill(problema("rol-reservado-no-habilitado")));
  await page.route("**/api/red/ramales", (ruta) => ruta.fulfill(problema("rol-reservado-no-habilitado")));
  await page.goto("/");

  await expect(page.getByRole("alert", { name: "Asignación de roles" })).toContainText(TEXTO);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
  // La API respondió: el panorama la da en línea y no suma «Sin conexión con el servidor».
  await expect(page.getByTestId("estado-servidor")).toContainText("En línea");
  await expect(page.getByRole("alert")).toHaveCount(1);

  // El selector de alcance no suma «No se pudieron cargar los ramales» ni «Tu rol no permite…»: remite a la franja.
  if (info.project.name.startsWith("movil")) {
    await page.getByRole("banner").getByRole("button", { name: "Menú" }).click();
  }
  await page.getByRole("button", { name: /^Alcance:/ }).click();
  const lista = page.getByRole("listbox", { name: "Líneas y ramales" });
  await expect(lista.getByRole("option", { name: "Todos los ramales", exact: true })).toHaveAccessibleDescription(
    "Los ramales se eligen cuando corrijan tu asignación de roles.",
  );
  await expect(page.getByText("No se pudieron cargar los ramales")).toHaveCount(0);
  await expect(page.getByText(/Tu rol no permite/)).toHaveCount(0);
  await expect(page.getByText("Tu sesión venció")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(1);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
  await page.screenshot({ path: info.outputPath(`una-sola-alerta-${info.project.name}.png`) });
});
