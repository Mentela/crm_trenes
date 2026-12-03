import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type Route, test } from "@playwright/test";
import { claveDe, EMISOR, KeycloakFalso, type NombreDeUsuario } from "./oidc-falso.ts";

// Journey de acceso (T0-13) a 375 y 1280 px: login OIDC con PKCE contra el realm `crm`, cliente HTTP con el token,
// guardas por rol, sesión vencida y cierre de sesión. Keycloak lo atiende el Keycloak de prueba (oidc-falso.ts).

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

/** Desde la pantalla de acceso: «Ingresar», el formulario de Keycloak y de vuelta en la web. */
async function ingresarComo(page: Page, usuario: NombreDeUsuario, boton = "Ingresar") {
  await page.getByRole("button", { name: boton }).click();
  await expect(page.getByRole("heading", { name: /Keycloak de prueba/ })).toBeVisible();
  await page.getByLabel("Usuario").fill(usuario);
  await page.getByLabel("Contraseña").fill(claveDe(usuario));
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

/** Nombre y rol de quien está conectado: al pie de la barra lateral (escritorio) o del menú (teléfono). */
async function quienSoy(page: Page) {
  if (!esTelefono(page)) return page.getByRole("complementary", { name: "Barra lateral" }).locator(".cuenta");
  await page.getByRole("button", { name: "Menú" }).click();
  return page.getByRole("dialog", { name: "Menú" }).locator(".cuenta");
}

let keycloak: KeycloakFalso;
const autorizaciones: (string | null)[] = [];

test.beforeEach(async ({ page }) => {
  autorizaciones.length = 0;
  keycloak = await new KeycloakFalso(page).instalar();
  await page.route("**/api/salud", (ruta) => {
    autorizaciones.push(ruta.request().headers().authorization ?? null);
    return ruta.fulfill({ json: { estado: "ok" } });
  });
});

test("login con el usuario de ejemplo del concesionario y logout", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/acceso\?volver=%2F$/);
  await expect(page).toHaveTitle("Acceso · CRM ferroviario");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ingresá al CRM ferroviario");
  await expect(page.getByRole("heading", { level: 2, name: "Qué ve cada cuenta" })).toBeVisible();
  // La banda del acceso ya no tiene el botón de tema (T0-35): el tema se elige en el menú de cuenta.
  await expect(page.getByRole("banner").getByRole("button")).toHaveCount(0);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  await ingresarComo(page, "concesionario");

  // De vuelta en el panorama, con el código canjeado con PKCE y fuera de la URL.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
  await expect(page).toHaveURL(/\/$/);
  expect(keycloak.canjes).toEqual([{ pkceValido: true }]);
  // El pedido llevó un nonce (32 bytes en base64url) y el ID token que lo devolvió pasó la comparación.
  expect(keycloak.nonces).toEqual([expect.stringMatching(/^[A-Za-z0-9_-]{43}$/)]);
  await expect(page.getByTestId("estado-servidor")).toHaveText(/En línea/);
  // El cliente HTTP adjunta el token de acceso que emitió Keycloak.
  expect(autorizaciones.at(-1)).toBe(`Bearer ${keycloak.tokensEmitidos.at(-1)}`);
  const usuario = await quienSoy(page);
  await expect(usuario).toContainText("Centro de Control");
  await expect(usuario).toContainText("Concesionario");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // «Cerrar sesión» está en el menú de cuenta (T0-35): en el teléfono, dentro del panel que quedó abierto.
  await page.getByRole("button", { name: /^Cuenta:/ }).click();
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/acceso\?motivo=salida/);
  await expect(page.getByRole("status").filter({ hasText: "Cerraste la sesión" })).toBeVisible();
  expect(keycloak.cierres).toHaveLength(1);
  expect(keycloak.cierres[0]?.idTokenHint).toBeTruthy();
  await sinViolacionesDeAxe(page);

  // Sin sesión, la web vuelve a pedir el ingreso.
  await page.goto("/modulos/sucesos");
  await expect(page).toHaveURL(/\/acceso\?volver=%2Fmodulos%2Fsucesos$/);
});

test("REQ-PLA-006: el usuario CNRT no ve acciones de escritura", async ({ page }) => {
  // Un módulo todavía sin pantallas (ERP, etapa 4): sucesos ya monta las suyas (T1-65).
  await page.goto("/modulos/erp");
  await ingresarComo(page, "cnrt");

  // Vuelve a la ruta que había pedido, sin la acción de alta.
  await expect(page).toHaveURL(/\/modulos\/erp$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Integración con el ERP");
  await expect(page.getByText("Sin habilitar")).toBeVisible();
  await expect(page.getByRole("link", { name: "Nuevo registro" })).toHaveCount(0);
  const usuario = await quienSoy(page);
  await expect(usuario).toContainText("Inspección CNRT");
  await expect(usuario).toContainText("CNRT · solo lectura");
  if (esTelefono(page)) await page.keyboard.press("Escape");

  // Aunque llegue a la ruta de escritura con un enlace, la guarda por rol le muestra solo lectura.
  await page.goto("/modulos/erp/nuevo");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tu acceso es de solo lectura");
  await expect(page.getByText(/técnico 10\.2/)).toBeVisible();
  await page.getByRole("link", { name: "Volver al módulo" }).click();
  await expect(page).toHaveURL(/\/modulos\/erp$/);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
});

test("REQ-PLA-006: el concesionario ve la acción de alta y llega a su ruta", async ({ page }) => {
  await page.goto("/modulos/erp");
  await ingresarComo(page, "concesionario");
  await expect(page).toHaveURL(/\/modulos\/erp$/);
  await page.getByRole("link", { name: "Nuevo registro" }).click();
  await expect(page).toHaveURL(/\/modulos\/erp\/nuevo$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Nuevo registro · Integración con el ERP");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
});

test("sesión vencida → vuelve al login sin perder la ruta", async ({ page }) => {
  await page.clock.install();
  await page.goto("/modulos/sucesos?pagina=2");
  await ingresarComo(page, "concesionario");
  // Desde T1-66 la portada de /modulos/sucesos es el tablero.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tablero de sucesos");

  // Keycloak cerró la sesión (inactividad): el token vence y el refresco ya no se acepta.
  keycloak.refrescoHabilitado = false;
  await page.clock.fastForward("05:30");

  await expect(page).toHaveURL(/\/acceso\?motivo=vencida&volver=%2Fmodulos%2Fsucesos%3Fpagina%3D2$/);
  const aviso = page.getByRole("alert").filter({ hasText: "Tu sesión venció" });
  await expect(aviso).toContainText("Sucesos y emergencias");
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  keycloak.refrescoHabilitado = true;
  await ingresarComo(page, "concesionario", "Ingresar de nuevo");
  await expect(page).toHaveURL(/\/modulos\/sucesos\?pagina=2$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Tablero de sucesos");
});

test("si la API rechaza el token y no se puede renovar, vuelve al login sin perder la ruta", async ({ page }) => {
  await page.goto("/");
  await ingresarComo(page, "concesionario");
  await expect(page.getByTestId("estado-servidor")).toHaveText(/En línea/);

  keycloak.refrescoHabilitado = false;
  await page.route("**/api/salud", (ruta) => ruta.fulfill({ status: 401, json: {} }));
  await page.reload();
  await expect(page).toHaveURL(/\/acceso\?motivo=vencida&volver=%2F$/);
  await expect(page.getByRole("alert")).toContainText("volvés al panorama");
});

test("si Keycloak devuelve un error al volver, el acceso lo dice y permite reintentar", async ({ page }) => {
  await page.goto("/acceso/retorno?error=access_denied&state=desconocido");
  await expect(page).toHaveURL(/\/acceso\?motivo=error$/);
  await expect(page.getByRole("alert")).toContainText("No pudimos completar el ingreso");
  await ingresarComo(page, "operador", "Reintentar el ingreso");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
  await sinViolacionesDeAxe(page);
});

test("REQ-PLA-006: si Keycloak no responde al salir, el acceso no dice «Cerraste la sesión» y deja reintentar el cierre", async ({
  page,
}) => {
  await page.goto("/");
  await ingresarComo(page, "concesionario");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");

  // Pestaña recargada (sin el descubrimiento en memoria) y el acceso único caído: el cierre no llega a Keycloak.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Panorama");
  const caido = (ruta: Route) => ruta.abort("connectionrefused");
  await page.route(`${EMISOR}/.well-known/openid-configuration`, caido);
  if (esTelefono(page)) await page.getByRole("button", { name: "Menú" }).click();
  await page.getByRole("button", { name: /^Cuenta:/ }).click();
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click();

  await expect(page).toHaveURL(/\/acceso\?motivo=cierre-incompleto$/);
  const aviso = page.getByRole("alert");
  await expect(aviso).toContainText("No pudimos cerrar la sesión en el acceso único");
  await expect(aviso).toContainText("Reintentá o cerrá el navegador");
  // El aviso existe desde la carga: tiene el foco para que lo lea el lector de pantalla.
  await expect(aviso).toBeFocused();
  await expect(page.getByText("Cerraste la sesión")).toHaveCount(0);
  await expect(page.getByRole("status")).toHaveCount(0);
  expect(keycloak.cierres).toHaveLength(0);
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);

  // Reintento con el acceso único todavía caído: lo dice y deja volver a intentar.
  await page.getByRole("button", { name: "Reintentar el cierre" }).click();
  await expect(page.getByRole("alert")).toContainText("Seguimos sin poder cerrar la sesión en el acceso único");
  await expect(page.getByRole("button", { name: "Reintentar el cierre" })).toBeEnabled();

  // Vuelve el acceso único: el reintento cierra la sesión ahí (con el ID token como pista) y recién ahí confirma.
  await page.unroute(`${EMISOR}/.well-known/openid-configuration`, caido);
  await page.getByRole("button", { name: "Reintentar el cierre" }).click();
  await expect(page).toHaveURL(/\/acceso\?motivo=salida/);
  await expect(page.getByRole("status").filter({ hasText: "Cerraste la sesión" })).toBeVisible();
  expect(keycloak.cierres).toHaveLength(1);
  expect(keycloak.cierres[0]?.idTokenHint).toBe(keycloak.idTokensEmitidos.at(-1));
});
