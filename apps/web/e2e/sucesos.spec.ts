import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { sinAnimaciones } from "./animaciones.ts";
import { ApiDeDocumentosFalsa } from "./api-documentos-a-la-cnrt-falsa.ts";
import { ApiDeRedFalsa } from "./api-red-falsa.ts";
import {
  type AltaDeSuceso,
  ApiDeSucesosFalsa,
  type DatosReservadosFalsos,
  type DocumentoFalso,
  type EvidenciaFalsa,
} from "./api-sucesos-falsa.ts";
import { conSesionIniciada, type NombreDeUsuario } from "./oidc-falso.ts";

// Páginas de sucesos montadas en la web (ADR 0010): todas las que declara el módulo (`paginasDelModulo`, T1-66). El
// tablero (T1-38) es la portada de /modulos/sucesos; el aviso nuevo (T1-26) es la única de escritura; el detalle
// (T1-37), el expediente (T1-39) y el parte diario (T1-40) son de lectura; emitir el parte y registrar su envío (T1-451) está en
// `remision-a-la-cnrt.spec.ts`. Los journeys: cargar un aviso con los datos
// mínimos y registrarlo sin informar (REQ-SUC-001: los relojes corren desde el alta, aunque falten datos); seguir un
// suceso del aviso a la normalización, el expediente, el tablero y el parte del día; y la CNRT, de solo lectura, que
// ve el tablero pero no la acción del aviso (técnico 10.2; REQ-PLA-006); y «Ver datos reservados» del detalle (T1-87 y
// T1-214; REQ-SUC-024), que solo tiene quien tiene el rol `datos_reservados`. Cada test corre a 375 y 1280 px
// (playwright.config.ts). Solo se entra por dirección al módulo (el tablero y el aviso nuevo): al detalle, al
// expediente y al parte diario se llega con clics en sus enlaces, como una persona, para que un enlace roto o ausente
// haga fallar el journey (T1-159 y T1-161).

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

/** Lo que se mira en cada pantalla del journey: sin violaciones de axe y sin scroll horizontal. */
async function accesibleYSinDesborde(page: Page) {
  await sinViolacionesDeAxe(page);
  await sinScrollHorizontal(page);
}

async function ingresarComo(page: Page, usuario: NombreDeUsuario) {
  const tokens = await conSesionIniciada(page, usuario);
  await page.route("**/api/salud", (ruta) => ruta.fulfill({ json: { estado: "ok" } }));
  // El aviso ubica el suceso por ramal y km con los ramales que la red deja ver al usuario.
  const red = await new ApiDeRedFalsa(page, tokens.access_token).instalar();
  const api = await new ApiDeSucesosFalsa(page, tokens.access_token).instalar();
  // La remisión del parte a la CNRT (T1-451): sin documentos emitidos.
  await new ApiDeDocumentosFalsa(page, tokens.access_token).instalar();
  return { api, red, token: tokens.access_token };
}

const titulo = (page: Page) => page.getByRole("heading", { level: 1 });
const principal = (page: Page) => page.getByRole("main");
const esTelefono = (page: Page) => (page.viewportSize()?.width ?? 0) < 960;

/**
 * Dónde dice la cabecera que está: en escritorio, la ruta de navegación entera; en el teléfono, solo el último tramo y
 * la vuelta al anterior.
 */
async function enLaMiga(page: Page, tramos: readonly string[]) {
  const cabecera = page.getByRole("banner");
  if (esTelefono(page)) {
    await expect(cabecera.getByRole("paragraph")).toHaveText(tramos.at(-1) ?? "");
    await expect(cabecera.getByRole("link", { name: /^Volver a / })).toHaveAccessibleName(`Volver a ${tramos.at(-2)}`);
    return;
  }
  await expect(cabecera.getByRole("navigation", { name: "Ruta de navegación" }).getByRole("listitem")).toHaveText([
    ...tramos,
  ]);
}

/**
 * El tramo de la miga que lleva a la página anterior: en escritorio, su enlace en la ruta de navegación; en el
 * teléfono, la flecha «Volver» de la cabecera.
 */
function enlaceDeLaMiga(page: Page, tramo: string) {
  const cabecera = page.getByRole("banner");
  return esTelefono(page)
    ? cabecera.getByRole("link", { name: `Volver a ${tramo}` })
    : cabecera.getByRole("navigation", { name: "Ruta de navegación" }).getByRole("link", { name: tramo });
}
const formulario = (page: Page) => page.getByRole("form", { name: "Aviso inicial" });
const estadoDeLosOnce = (page: Page) => page.getByRole("complementary", { name: "Estado de los once" });
const panel = (page: Page, nombre: string) => principal(page).getByRole("region", { name: nombre, exact: true });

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

/** La ayuda de los datos del aviso que quedan a la vista en las exportaciones (T1-586; Ley 25.326, arts. 4 y 9). */
const SIN_NOMBRES = "No escribas nombres de personas: lo que pongas acá queda a la vista.";

/** Lugar, hora y clasificación: lo que exige el alta (REQ-SUC-001). */
async function cargarLoMinimo(page: Page, hora: string) {
  const form = formulario(page);
  await form.getByRole("combobox", { name: "Línea" }).selectOption({ label: "Belgrano" });
  await form.getByRole("combobox", { name: "Ramal" }).selectOption({ label: "C3" });
  await form.getByRole("textbox", { name: "Km" }).fill("12,400");
  await form.getByLabel("Fecha y hora del suceso").fill(hora);
  await form.getByRole("combobox", { name: "Clase" }).selectOption({ label: "Accidente ferroviario" });
  await form.getByRole("combobox", { name: "Tipo de accidente" }).selectOption("descarrilamiento");
  await form.getByRole("combobox", { name: "Gravedad" }).selectOption("accidente_leve");
}

test("journey del aviso nuevo: cargar los datos mínimos, ver los faltantes y registrarlo", async ({ page }) => {
  const { api, red, token } = await ingresarComo(page, "concesionario");

  // 1. Desde el módulo: el tablero, todavía sin sucesos abiertos, ofrece registrar un aviso.
  await page.goto("/modulos/sucesos");
  await expect(titulo(page)).toHaveText("Tablero de sucesos");
  await expect(panel(page, "Sucesos abiertos").getByRole("heading", { level: 3 })).toHaveText(
    "No hay sucesos abiertos",
  );
  await panel(page, "Sucesos abiertos").getByRole("link", { name: "Registrar un aviso" }).click();

  // 2. El formulario, con los once en «falta».
  await expect(page).toHaveURL(/\/modulos\/sucesos\/nuevo$/);
  await expect(titulo(page)).toHaveText("Aviso nuevo");
  await expect(page).toHaveTitle("Aviso nuevo · CRM ferroviario");
  const form = formulario(page);
  await expect(estadoDeLosOnce(page).getByRole("status")).toHaveText("Faltan 11 datos para informar.");
  // REQ-SUC-004 y REQ-PLA-003 (T1-586): los datos que quedan a la vista piden no escribir nombres. Se ve sin puntero, una
  // vez por grupo, y cada campo la lleva en su descripción.
  await expect(form.getByText(SIN_NOMBRES)).toHaveCount(4);
  for (const ayuda of await form.getByText(SIN_NOMBRES).all()) await expect(ayuda).toBeVisible();
  for (const campo of ["Tren", "Locomotora", "Origen", "Destino", "Estado del tiempo"]) {
    await expect(form.getByRole("textbox", { name: campo, exact: true })).toHaveAccessibleDescription(SIN_NOMBRES);
  }
  await expect(form.getByRole("textbox", { name: "Vagones afectados y su posición" })).toHaveAccessibleDescription(
    `Por ejemplo: vagones 4 y 5 descarrilados, en posición 12 y 13. ${SIN_NOMBRES}`,
  );
  await accesibleYSinDesborde(page);

  // 3. Los datos mínimos: la hora y el lugar (datos 1 y 5), y la clasificación.
  await cargarLoMinimo(page, "2026-11-30T08:15");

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
  await accesibleYSinDesborde(page);

  // 5. Se guarda sin informar: queda registrado con su número y la lista de lo que falta para informarlo.
  await form.getByRole("button", { name: "Registrar sin informar" }).click();
  const resultado = page.getByRole("region", { name: "Suceso registrado" });
  await expect(resultado.getByRole("heading", { name: "Suceso registrado" })).toBeFocused();
  await expect(resultado).toContainText("BEL-2026-0001");
  await expect(resultado).toContainText("Ramal C3, km 12,400");
  await expect(resultado).toContainText("Registrado");
  await expect(resultado).toContainText("Para informarlo faltan 9 datos de los once:");
  await expect(resultado.getByRole("listitem")).toHaveText(FALTANTES);
  await accesibleYSinDesborde(page);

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

const VERIFICACION = "/sucesos/altas-propias/verificacion";

/**
 * Carga el aviso mínimo y lo registra sin que haya respuesta (503): la pantalla no afirma que no se registró, ofrece
 * «Verificar y reenviar» y el foco va al mensaje, que se lee por él y no se anuncia dos veces (T1-327; WCAG 2.4.3 y
 * 4.1.3). Devuelve el botón.
 */
async function registrarSinRespuesta(page: Page) {
  await page.goto("/modulos/sucesos/nuevo");
  await cargarLoMinimo(page, "2026-11-30T08:15");
  const form = formulario(page);
  await form.getByRole("button", { name: "Registrar sin informar" }).click();
  const mensaje = form.getByRole("region", { name: /^No se pudo confirmar si se registró\./ });
  await expect(mensaje).toBeFocused();
  await expect(form.getByRole("alert")).toHaveCount(0);
  await accesibleYSinDesborde(page);
  return mensaje.getByRole("button", { name: "Verificar y reenviar" });
}

/** El resultado, con el foco en su título, que lee el número del suceso (y lo demás de `describe`). */
async function resultadoAnunciado(page: Page, descripcion: string) {
  const resultado = page.getByRole("region", { name: "Suceso registrado" });
  const encabezado = resultado.getByRole("heading", { name: "Suceso registrado" });
  await expect(encabezado).toBeFocused();
  await expect(encabezado).toHaveAccessibleDescription(descripcion);
  await accesibleYSinDesborde(page);
}

test("REQ-SUC-001: el alta da 503 pero quedó guardada: «Verificar y reenviar» muestra el resultado sin registrar otra", async ({
  page,
}) => {
  const { api } = await ingresarComo(page, "concesionario");
  api.fallarLaProximaAlta("guardada");
  const verificar = await registrarSinRespuesta(page);
  expect(api.sucesos.size).toBe(1);

  await verificar.click();
  await resultadoAnunciado(
    page,
    "Número BEL-2026-0001 El alta anterior sí había llegado: no se volvió a enviar. Este es el suceso que quedó registrado.",
  );

  // Se verificó el mismo cuerpo que se envió y no hubo otro `POST /sucesos`.
  expect(api.sucesos.size).toBe(1);
  expect(api.escrituras.map((p) => p.ruta)).toEqual(["/sucesos"]);
  const verificaciones = api.pedidos.filter((p) => p.ruta === VERIFICACION);
  expect(verificaciones).toHaveLength(1);
  expect(verificaciones[0]?.cuerpo).toMatchObject({ alta: api.escrituras[0]?.cuerpo });
});

test("REQ-SUC-001: el alta da 503 y no se guardó: «Verificar y reenviar» la registra una sola vez", async ({
  page,
}) => {
  const { api } = await ingresarComo(page, "concesionario");
  api.fallarLaProximaAlta("sin-guardar");
  const verificar = await registrarSinRespuesta(page);
  expect(api.sucesos.size).toBe(0);

  await verificar.click();
  // Sin la nota del alta anterior: esta es la que se reenvió.
  await resultadoAnunciado(page, "Número BEL-2026-0001");

  // Primero verificó y recién después reenvió, una vez y con el mismo cuerpo.
  expect(api.sucesos.size).toBe(1);
  expect(api.pedidos.filter((p) => p.metodo === "POST").map((p) => p.ruta)).toEqual([
    "/sucesos",
    VERIFICACION,
    "/sucesos",
  ]);
  expect(api.escrituras[1]?.cuerpo).toEqual(api.escrituras[0]?.cuerpo);
});

/** Las 12:00 del 30/11/2026 en la hora oficial: la hora del navegador y la del servidor durante el journey. */
const AHORA = "2026-11-30T12:00:00-03:00";
const SUCESO = "suc_e2e_1";

test("journey de un suceso: del aviso a la normalización, el expediente, el tablero y el parte del día", async ({
  page,
}) => {
  // Recorre cinco pantallas con axe en cada una: más largo que los demás.
  test.slow();
  // La hora queda fija (los timers siguen corriendo): los relojes y el corte del parte no dependen de cuándo corre.
  await page.clock.setFixedTime(new Date(AHORA));
  const { api, token } = await ingresarComo(page, "concesionario");
  api.ahora = () => Date.parse(AHORA);

  // 1. El tablero arranca sin sucesos abiertos y lleva al aviso nuevo.
  await page.goto("/modulos/sucesos");
  await expect(titulo(page)).toHaveText("Tablero de sucesos");
  await expect(page).toHaveTitle("Tablero de sucesos · CRM ferroviario");
  await enLaMiga(page, ["Todas las líneas", "Tablero"]);
  await expect(panel(page, "Sucesos abiertos").getByRole("heading", { level: 3 })).toHaveText(
    "No hay sucesos abiertos",
  );
  await accesibleYSinDesborde(page);
  await panel(page, "Sucesos abiertos").getByRole("link", { name: "Registrar un aviso" }).click();

  // 2. El aviso con los once datos: un descarrilamiento que corta la vía y la daña (15 m), registrado e informado.
  await expect(titulo(page)).toHaveText("Aviso nuevo");
  await cargarLoMinimo(page, "2026-11-30T08:15");
  const form = formulario(page);
  await form.getByLabel("Interrumpe la circulación").check();
  await form.getByRole("textbox", { name: "Tren", exact: true }).fill("2410");
  await form.getByRole("textbox", { name: "Locomotora" }).fill("A-912");
  await form.getByRole("textbox", { name: "Conductor" }).fill("Legajo 1234");
  await form.getByRole("textbox", { name: "Jefe de tren" }).fill("Legajo 5678");
  await form.getByRole("textbox", { name: "Origen" }).fill("Rosario");
  await form.getByRole("textbox", { name: "Destino" }).fill("Tucumán");
  await form.getByRole("group", { name: "¿Afecta la vía principal?" }).getByRole("radio", { name: "Sí" }).check();
  await form.getByRole("textbox", { name: "Vagones afectados y su posición" }).fill("Vagones 4 y 5");
  await form.getByRole("textbox", { name: "Metros de vía dañada" }).fill("15");
  await form.getByRole("textbox", { name: "Estado del tiempo" }).fill("Despejado");
  await form.getByRole("group", { name: "¿Hay acceso vehicular al lugar?" }).getByRole("radio", { name: "No" }).check();
  await form.getByRole("checkbox", { name: "«Otra información útil» no aplica" }).check();
  await form.getByRole("textbox", { name: "Por qué no aplica" }).fill("No hay más datos en el aviso");
  await expect(estadoDeLosOnce(page).getByRole("status")).toHaveText("Están los once: se puede informar.");
  await form.getByRole("button", { name: "Registrar e informar" }).click();
  const resultado = page.getByRole("region", { name: "Suceso registrado e informado" });
  await expect(resultado.getByRole("heading", { name: "Suceso registrado e informado" })).toBeFocused();
  await expect(resultado).toContainText("BEL-2026-0001");
  expect(api.escrituras.map((p) => p.ruta)).toEqual(["/sucesos", `/sucesos/${SUCESO}/informar`]);
  expect(api.escrituras[0]?.cuerpo).toMatchObject({ interrumpe: true, danosViaM: 15 });

  // 3. El detalle, por el enlace de la confirmación del aviso (T1-159): informado, con los relojes de la restitución,
  // el restablecimiento y el expediente corriendo (técnico 8.3.1 a 8.3.3; contrato 7.6.4.1), y todavía sin normalizar.
  await resultado.getByRole("link", { name: "Ver el detalle del suceso" }).click();
  await expect(page).toHaveURL(new RegExp(`/modulos/sucesos/${SUCESO}$`));
  await expect(titulo(page)).toHaveText("Suceso BEL-2026-0001");
  await expect(page).toHaveTitle("Suceso BEL-2026-0001 · CRM ferroviario");
  await enLaMiga(page, ["Todas las líneas", "Sucesos y emergencias", "Detalle del suceso"]);
  await expect(principal(page).getByRole("paragraph").first()).toContainText("Informado");
  const relojes = panel(page, "Relojes");
  const restitucion = relojes.getByRole("group", { name: "Iniciar la restitución" });
  const restablecimiento = relojes.getByRole("group", { name: "Restablecer la circulación" });
  const expediente = relojes.getByRole("group", { name: "Presentar el expediente" });
  await expect(restitucion).toContainText(/20 h 15 min\s*restan/);
  await expect(restitucion).toContainText("Vence el 01/12/2026 08:15");
  await expect(restablecimiento).toContainText("Vence el 01/12/2026 08:15");
  await expect(expediente).toContainText("Vence el 07/12/2026 23:59");
  const normalizacion = panel(page, "Normalización");
  await expect(normalizacion.getByRole("heading", { level: 3 })).toHaveText("Todavía no se normalizó");
  await expect(panel(page, "Datos del suceso").getByRole("list", { name: "Datos que faltan" })).toHaveCount(0);
  await accesibleYSinDesborde(page);

  // 4. En el lugar se inician los trabajos (09:00) y se normaliza con precaución de velocidad (11:30): la vía quedó
  // dañada, así que no se normaliza sin el boletín (anexo IV 5.2). El detalle lo muestra al volver a leerlo.
  const boletin = "Precaución de 30 km/h entre los km 12 y 13 (boletín 45/2026)";
  api.iniciarTrabajos(SUCESO, "2026-11-30T09:00:00-03:00");
  api.normalizar(SUCESO, "2026-11-30T11:30:00-03:00", boletin);
  await page.reload();
  await expect(principal(page).getByRole("paragraph").first()).toContainText("Normalizado");
  await expect(restitucion).toContainText(/30\/11 09:00\s*cumplido/);
  await expect(restitucion).toContainText("Vencía el 01/12/2026 08:15");
  await expect(restablecimiento).toContainText(/30\/11 11:30\s*cumplido/);
  await expect(expediente).toContainText("restan");
  const ficha = normalizacion.getByRole("definition");
  await expect(normalizacion.getByRole("term")).toHaveText([
    "Normalizado",
    "Inicio de los trabajos",
    "Interrupción",
    "Precaución de velocidad",
  ]);
  await expect(ficha).toHaveText(["30/11/2026 11:30", "30/11/2026 09:00", "3 h 15 min", boletin]);
  await accesibleYSinDesborde(page);

  // 5. El expediente, con el informe sectorial firmado y la foto del vagón preservada (T1-24 y T1-30): se verifican
  // las huellas sin cambiar nada (REQ-SUC-010; técnico 8.3.4).
  api.documentar(
    SUCESO,
    {
      id: "doc_e2e_1",
      tipo: "informe_descarrilamiento",
      nombre: "Informe sectorial de descarrilamiento",
      formulario: "SO-PE-001/02",
      contenido: { hechos: "Descarrilaron los vagones 4 y 5 en el km 12,400" },
      firmas: ["jefe_via_y_obras", "jefe_transporte", "jefe_mecanica", "jefe_up"],
      registradoEn: "2026-11-30T11:40:00-03:00",
    },
    {
      id: "evi_e2e_1",
      nombreDeArchivo: "vagon-4.jpg",
      descripcion: "El vagón 4 fuera de la vía",
      tipo: "image/jpeg",
      contenido: "foto sintética del vagón 4",
      capturadaEn: "2026-11-30T09:10:00-03:00",
    },
  );
  // Se llega desde el detalle, por su enlace al expediente (T1-159).
  await panel(page, "Expediente").getByRole("link", { name: "Ver el expediente" }).click();
  await expect(page).toHaveURL(new RegExp(`/modulos/sucesos/${SUCESO}/expediente$`));
  await expect(titulo(page)).toHaveText("Expediente BEL-2026-0001");
  // El expediente cuelga del detalle del suceso: la miga pasa por él y la vuelta del teléfono lleva ahí (T1-160).
  await enLaMiga(page, ["Todas las líneas", "Sucesos y emergencias", "Detalle del suceso", "Expediente"]);
  const haciaElDetalle = enlaceDeLaMiga(page, "Detalle del suceso");
  await expect(haciaElDetalle).toHaveAttribute("href", `/modulos/sucesos/${SUCESO}`);
  await expect(panel(page, "Presentación")).toContainText("Listo para presentar");
  await expect(panel(page, "Presentación").getByRole("group", { name: "Presentar el expediente" })).toContainText(
    "Vence el 07/12/2026 23:59",
  );
  const documento = panel(page, "Documentos")
    .getByRole("list", { name: "Documentos del expediente" })
    .getByRole("listitem");
  await expect(documento).toHaveCount(1);
  await expect(documento).toContainText(/^Informe sectorial de descarrilamiento\s*SO-PE-001\/02\s*Versión 1/);
  await expect(documento).toContainText(
    "Firmado por Jefe de Vía y Obras (30/11/2026 11:40), Jefe de Transporte (30/11/2026 11:40), Jefe de Mecánica (30/11/2026 11:40), Jefe de UP (30/11/2026 11:40).",
  );
  const evidencias = panel(page, "Evidencias").getByRole("table", { name: "Evidencias preservadas" });
  await expect(evidencias.getByRole("row")).toHaveCount(2);
  await expect(evidencias.getByRole("row").nth(1)).toContainText("vagon-4.jpg");
  await expect(evidencias.getByRole("row").nth(1)).toContainText("El vagón 4 fuera de la vía");
  await expect(evidencias.getByRole("row").nth(1)).toContainText("30/11/2026 09:10");
  await accesibleYSinDesborde(page);
  const verificacion = panel(page, "Verificación de huellas");
  await verificacion.getByRole("button", { name: "Verificar huellas" }).click();
  await expect(verificacion.getByRole("status")).toHaveText(
    "Todas las huellas coinciden" +
      "Se recalcularon las huellas de 1 evidencia y 1 versión de documento. Verificado el 30/11/2026 12:00.",
  );
  await expect(verificacion.getByRole("button")).toHaveText("Verificar de nuevo");
  await accesibleYSinDesborde(page);
  await expect(page.getByRole("link", { name: "Volver al suceso" })).toHaveAttribute(
    "href",
    `/modulos/sucesos/${SUCESO}`,
  );
  // La miga vuelve al detalle: en el teléfono, con «Volver» (T1-160).
  await haciaElDetalle.click();
  await expect(page).toHaveURL(new RegExp(`/modulos/sucesos/${SUCESO}$`));
  await expect(titulo(page)).toHaveText("Suceso BEL-2026-0001");

  // 6. El tablero: el suceso abierto con sus tres relojes, lo pendiente primero (SO-PE-001 V.7), y el indicador.
  await page.goto("/modulos/sucesos");
  await expect(titulo(page)).toHaveText("Tablero de sucesos");
  await expect(principal(page).getByRole("paragraph").first()).toContainText(
    "1 suceso abierto con 0 relojes vencidos y 0 por vencer. Relojes a las 30/11/2026 12:00",
  );
  const tarjeta = panel(page, "Sucesos abiertos").getByRole("article", { name: "Suceso BEL-2026-0001" });
  await expect(tarjeta).toContainText("Normalizado");
  await expect(tarjeta).toContainText(
    "Accidente leve o importante · Belgrano · ramal c3 · km 12,400 · 30/11/2026 08:15",
  );
  const relojesDelTablero = tarjeta.getByRole("list", { name: "Relojes de BEL-2026-0001" }).getByRole("listitem");
  await expect(relojesDelTablero).toHaveCount(3);
  await expect(relojesDelTablero.nth(0)).toContainText("En curso");
  await expect(relojesDelTablero.nth(0)).toContainText("Presentar el expediente");
  await expect(relojesDelTablero.nth(1)).toContainText("Cumplido");
  await expect(relojesDelTablero.nth(1)).toContainText("Iniciar la restitución");
  await expect(relojesDelTablero.nth(2)).toContainText("Cumplido");
  await expect(relojesDelTablero.nth(2)).toContainText("Restablecer la circulación");
  const indicadores = panel(page, "Indicadores");
  await expect(indicadores.getByRole("term")).toHaveText(["Total de sucesos", "Accidente", "Accidente leve"]);
  await expect(indicadores.getByRole("definition")).toHaveText(["1", "1", "1"]);
  await accesibleYSinDesborde(page);
  await tarjeta.getByRole("link", { name: "Suceso BEL-2026-0001" }).click();
  await expect(page).toHaveURL(new RegExp(`/modulos/sucesos/${SUCESO}$`));
  await expect(titulo(page)).toHaveText("Suceso BEL-2026-0001");
  await enlaceDeLaMiga(page, "Sucesos y emergencias").click();
  await expect(titulo(page)).toHaveText("Tablero de sucesos");

  // 7. El parte del día (SO-PE-001 V.1.12), por las consultas del tablero (T1-159): el suceso como novedad, ya
  // normalizado, con el inicio de los trabajos y la normalización como ampliaciones y sin cortes de vía vigentes.
  await page
    .getByRole("navigation", { name: "Consultas del módulo" })
    .getByRole("link", { name: "Parte diario" })
    .click();
  await expect(page).toHaveURL(/\/modulos\/sucesos\/parte-diario$/);
  await expect(titulo(page)).toHaveText("Parte diario de novedades");
  await enLaMiga(page, ["Todas las líneas", "Sucesos y emergencias", "Parte diario"]);
  await expect(principal(page).getByRole("paragraph").first()).toHaveText(
    "Parte del 30/11/2026. 1 novedad del día, 0 sucesos anteriores abiertos y 0 cortes de vía vigentes. En curso: llega hasta las 12:00.",
  );
  const novedades = panel(page, "Del día").getByRole("table", { name: "Novedades del día" }).getByRole("row");
  await expect(novedades).toHaveCount(2);
  await expect(novedades.nth(1).getByRole("cell")).toHaveText([
    "BEL-2026-0001",
    "30/11/2026 08:15",
    "Belgrano · ramal c3 · km 12,400",
    "Accidente · Descarrilamientos · Accidente leve o importante",
    "Sin víctimas",
    "Normalizado",
  ]);
  const ampliaciones = panel(page, "Novedades de los sucesos").getByRole("table", { name: "Ampliaciones" });
  await expect(ampliaciones.getByRole("row")).toHaveText([
    "SucesoNovedadHora",
    "BEL-2026-0001Inicio de los trabajos de restitución30/11/2026 09:00",
    "BEL-2026-0001Normalización de la circulación30/11/2026 11:30",
  ]);
  await expect(panel(page, "Cortes de vía")).toContainText("No hay cortes de vía vigentes.");
  await expect(panel(page, "Remisión a la CNRT")).toContainText(
    "El parte de este día se emite el 01/12/2026 y vence al terminar ese día",
  );
  await accesibleYSinDesborde(page);

  // El día anterior no tiene novedades: el suceso es de este día.
  await page.getByRole("button", { name: "Día anterior" }).click();
  await expect(principal(page).getByRole("paragraph").first()).toContainText(
    "Parte del 29/11/2026. Sin novedades del día ni sucesos anteriores abiertos.",
  );

  // Ninguna escritura más que el alta y el informe, todo con el token de la sesión y sin hablar con otra API.
  expect(api.escrituras.map((p) => p.ruta)).toEqual(["/sucesos", `/sucesos/${SUCESO}/informar`]);
  expect(api.pedidos.every((p) => p.autorizacion === `Bearer ${token}`)).toBe(true);
  expect(api.pedidos.filter((p) => p.metodo === "POST").map((p) => p.ruta)).toContain(
    `/sucesos/${SUCESO}/expediente/verificacion`,
  );
});

test("REQ-PLA-006: la CNRT ve el tablero sin la acción del aviso nuevo y la ruta le muestra «solo lectura»", async ({
  page,
}) => {
  const { api } = await ingresarComo(page, "cnrt");

  // El tablero es de lectura: lo ve, pero sin «Registrar un aviso» (técnico 10.2).
  await page.goto("/modulos/sucesos");
  await expect(titulo(page)).toHaveText("Tablero de sucesos");
  await expect(panel(page, "Sucesos abiertos").getByRole("heading", { level: 3 })).toHaveText(
    "No hay sucesos abiertos",
  );
  await expect(page.getByRole("link", { name: "Registrar un aviso" })).toHaveCount(0);
  await accesibleYSinDesborde(page);

  // Por la URL tampoco llega al formulario: la ruta le dice que su acceso es de solo lectura.
  await page.goto("/modulos/sucesos/nuevo");
  await expect(titulo(page)).toHaveText("Tu acceso es de solo lectura");
  await expect(formulario(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Registrar/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Volver al módulo" })).toHaveAttribute("href", "/modulos/sucesos");
  await accesibleYSinDesborde(page);
  expect(api.escrituras).toEqual([]);
});

// --- El filtro por investigación del tablero (T1-384 y T1-407; contrato 7.6.4.1 a 7.6.4.3) ------------------------

const filtroDeInvestigacion = (page: Page) =>
  principal(page).getByRole("search", { name: "Qué muestra el tablero" }).getByLabel("Investigación");
const sucesosDelTablero = (page: Page) => panel(page, "Sucesos abiertos").getByRole("article");
const resumenDelTablero = (page: Page) => principal(page).getByRole("paragraph").first();

test("REQ-SUC-034: el tablero filtra por la investigación, muestra el resultado, lo limpia y entra al detalle", async ({
  page,
}) => {
  // Cuatro pantallas con axe en cada una: más largo que los demás.
  test.slow();
  await page.clock.setFixedTime(new Date(AHORA));
  const { api } = await ingresarComo(page, "concesionario");
  api.ahora = () => Date.parse(AHORA);
  // Uno en cada situación. Las tres por lo guardado, como en la API: nadie la elige (contrato 7.6.4.1 a 7.6.4.3).
  const sinAbrir = await api.cargarSuceso(altaEnElKm(12.4, "2026-11-30T08:15:00-03:00"));
  const enCurso = await api.cargarSuceso(altaEnElKm(48.1, "2026-11-30T09:40:00-03:00"));
  const concluida = await api.cargarSuceso(altaEnElKm(63.7, "2026-11-30T10:20:00-03:00"));
  api.abrirInvestigacion(enCurso.id);
  api.documentar(concluida.id, DOCUMENTO_DEL_EXPEDIENTE, EVIDENCIA_DEL_EXPEDIENTE);
  api.abrirInvestigacion(concluida.id);
  api.firmarInvestigacion(concluida.id);

  // 1. Sin filtro están los tres, cada uno con su investigación aparte de su estado.
  await page.goto("/modulos/sucesos");
  const tarjeta = (numero: string) => sucesosDelTablero(page).filter({ hasText: `Suceso ${numero}` });
  await expect(sucesosDelTablero(page)).toHaveCount(3);
  await expect(filtroDeInvestigacion(page)).toHaveValue("");
  for (const [suceso, texto] of [
    [sinAbrir, "Investigación sin abrir"],
    [enCurso, "Investigación en curso"],
    [concluida, "Investigación concluida"],
  ] as const) {
    await expect(tarjeta(suceso.numero)).toContainText("Registrado");
    await expect(tarjeta(suceso.numero)).toContainText(texto);
  }
  await accesibleYSinDesborde(page);

  // 2. Cada opción deja solo el suceso que la cumple, y la página lo dice y lo anuncia (WCAG 4.1.3).
  for (const [suceso, opcion] of [
    [sinAbrir, "Investigación sin abrir"],
    [concluida, "Investigación concluida"],
    [enCurso, "Investigación en curso"],
  ] as const) {
    await filtroDeInvestigacion(page).selectOption({ label: opcion });
    await expect(sucesosDelTablero(page)).toHaveCount(1);
    await expect(sucesosDelTablero(page)).toHaveAccessibleName(`Suceso ${suceso.numero}`);
    await expect(sucesosDelTablero(page)).toContainText(opcion);
    await expect(resumenDelTablero(page)).toContainText(`1 suceso abierto (solo con la ${opcion.toLowerCase()})`);
    await expect(resumenDelTablero(page).getByRole("status")).toHaveText(
      `Se ven solo los sucesos con la ${opcion.toLowerCase()}.`,
    );
  }
  await accesibleYSinDesborde(page);

  // 3. «Todas» limpia el filtro: vuelven los tres.
  await filtroDeInvestigacion(page).selectOption({ label: "Todas" });
  await expect(sucesosDelTablero(page)).toHaveCount(3);
  await expect(resumenDelTablero(page)).toContainText("3 sucesos abiertos con");
  await expect(resumenDelTablero(page).getByRole("status")).toHaveText("");
  await accesibleYSinDesborde(page);

  // 4. El detalle, por el enlace del suceso: dice la misma investigación que el tablero, aparte de su estado.
  await tarjeta(enCurso.numero)
    .getByRole("link", { name: `Suceso ${enCurso.numero}` })
    .click();
  await expect(page).toHaveURL(new RegExp(`/modulos/sucesos/${enCurso.id}$`));
  await expect(titulo(page)).toHaveText(`Suceso ${enCurso.numero}`);
  await expect(principal(page).getByRole("paragraph").first()).toContainText("Registrado");
  await expect(principal(page).getByRole("paragraph").first()).toContainText("Investigación en curso");
  await accesibleYSinDesborde(page);
  expect(api.escrituras).toEqual([]);
});

test("REQ-SUC-034: si ningún suceso tiene esa investigación, el tablero lo dice y «Ver todos los sucesos abiertos» limpia el filtro", async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(AHORA));
  const { api } = await ingresarComo(page, "concesionario");
  api.ahora = () => Date.parse(AHORA);
  // Con el informe firmado pero sin expediente todavía no consta si hubo un operador: sigue en curso (técnico 8.3.6).
  const suceso = await api.cargarSuceso(altaEnElKm(12.4, "2026-11-30T08:15:00-03:00"));
  api.abrirInvestigacion(suceso.id);
  api.firmarInvestigacion(suceso.id);

  await page.goto("/modulos/sucesos");
  await expect(sucesosDelTablero(page)).toContainText("Investigación en curso");
  await filtroDeInvestigacion(page).selectOption({ label: "Investigación concluida" });
  const abiertos = panel(page, "Sucesos abiertos");
  await expect(abiertos.getByRole("heading", { level: 3 })).toHaveText(
    "Ningún suceso abierto con la investigación concluida",
  );
  await expect(sucesosDelTablero(page)).toHaveCount(0);
  await accesibleYSinDesborde(page);

  // El botón se va con el filtro: el foco queda en el título de la página, no en la nada (WCAG 2.4.3).
  await abiertos.getByRole("button", { name: "Ver todos los sucesos abiertos" }).click();
  await expect(sucesosDelTablero(page)).toHaveCount(1);
  await expect(filtroDeInvestigacion(page)).toHaveValue("");
  await expect(titulo(page)).toBeFocused();
  await accesibleYSinDesborde(page);
});

// --- «Ver datos reservados» en el detalle del suceso (T1-87 y T1-214; REQ-SUC-024; Ley 25.326) -------------------

/** Un alta como la que manda el aviso nuevo, con lo mínimo y sin interrumpir la circulación. */
const altaEnElKm = (km: number, hora: string): AltaDeSuceso => ({
  linea: "belgrano",
  ramal: "c3",
  km,
  horaSuceso: hora,
  horaConocimiento: hora,
  clase: "accidente",
  categoria: "colision",
  gravedad: "accidente_leve",
  interrumpe: false,
  afectaViaPrincipal: null,
  tren: null,
  locomotora: null,
  conductor: null,
  jefeTren: null,
  origen: null,
  destino: null,
  magnitud: null,
  danosViaM: null,
  clima: null,
  accesoVehicular: null,
  otrosDatos: null,
  noAplica: [],
});

/** Un documento y una evidencia sintéticos: con ellos el suceso tiene el expediente abierto (SO-PE-001 V.1.6 a V.1.11). */
const DOCUMENTO_DEL_EXPEDIENTE: DocumentoFalso = {
  id: "doc_e2e_1",
  tipo: "informe_descarrilamiento",
  nombre: "Informe sectorial de descarrilamiento",
  formulario: "SO-PE-001/02",
  contenido: { hechos: "Hechos sintéticos" },
  firmas: ["jefe_via_y_obras", "jefe_transporte", "jefe_mecanica", "jefe_up"],
  registradoEn: "2026-11-30T11:00:00-03:00",
};
const EVIDENCIA_DEL_EXPEDIENTE: EvidenciaFalsa = {
  id: "evi_e2e_1",
  nombreDeArchivo: "lugar.jpg",
  descripcion: "El lugar del suceso",
  tipo: "image/jpeg",
  contenido: "foto sintética del lugar",
  capturadaEn: "2026-11-30T10:40:00-03:00",
};

/** Datos reservados sintéticos: nombres, documentos y domicilios inventados, nunca de personas reales (Ley 25.326). */
const RESERVADOS_DEL_PRIMERO: DatosReservadosFalsos = {
  personas: [
    {
      id: "per_e2e_1",
      rol: "testigo",
      nombre: "Persona Sintética A",
      documento: "DNI 00.000.001",
      legajo: null,
      domicilio: "Calle Inventada 100, Rosario",
      contacto: "0341 000-0001",
      lesiones: null,
      registradaEn: "2026-11-30T09:00:00-03:00",
    },
    {
      id: "per_e2e_2",
      rol: "victima",
      nombre: "Persona Sintética B",
      documento: "DNI 00.000.002",
      legajo: null,
      domicilio: null,
      contacto: null,
      lesiones: "Contusión en el brazo izquierdo",
      registradaEn: "2026-11-30T09:05:00-03:00",
    },
  ],
  documentos: [
    {
      id: "res_e2e_1",
      tipo: "denuncia",
      nombre: "Denuncia policial o exposición civil",
      formulario: "Denuncia o exposición civil",
      versiones: [
        {
          numero: 1,
          contenido: { comisaria: "Comisaría Inventada 1ª", fecha: "2026-11-30", numero: "0001/2026" },
          motivo: null,
          registradaEn: "2026-11-30T10:00:00-03:00",
        },
        {
          numero: 2,
          contenido: { comisaria: "Comisaría Inventada 1ª", fecha: "2026-11-30", numero: "0002/2026" },
          motivo: "Se corrigió el número de la denuncia",
          registradaEn: "2026-11-30T10:30:00-03:00",
        },
      ],
    },
  ],
  pedidosDeInforme: [
    {
      id: "ped_e2e_1",
      notificadoEn: "2026-11-30T10:00:00-03:00",
      agente: { nombre: null, legajo: "9001" },
      contenido: { preguntas: "Qué vio desde la cabina" },
      descargo: {
        id: "des_e2e_1",
        firmadoEn: "2026-11-30T10:55:00-03:00",
        recibidoEn: "2026-11-30T11:00:00-03:00",
        contenido: { relato: "Relato sintético del agente" },
      },
    },
  ],
};

const RESERVADOS_DEL_SEGUNDO: DatosReservadosFalsos = {
  personas: [
    {
      id: "per_e2e_3",
      rol: "testigo",
      nombre: "Persona Sintética C",
      documento: "DNI 00.000.003",
      legajo: null,
      domicilio: null,
      contacto: null,
      lesiones: null,
      registradaEn: "2026-11-30T10:10:00-03:00",
    },
  ],
  documentos: [],
  pedidosDeInforme: [],
};

/**
 * axe sin violaciones y sin scroll horizontal en el tema oscuro y en el claro, sin recargar (lo leído vive solo en el
 * estado de la pantalla): la preferencia es «Sistema» y se cambia el esquema de color que informa el navegador.
 */
async function accesibleEnLosDosTemas(page: Page) {
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-tema", "oscuro");
  // El cambio de tema pasa los colores con una transición: a mitad de camino axe mide un contraste que no es de ninguno.
  await sinAnimaciones(page.locator("html"));
  await accesibleYSinDesborde(page);
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).not.toHaveAttribute("data-tema", "oscuro");
  await sinAnimaciones(page.locator("html"));
  await accesibleYSinDesborde(page);
}

/** Con la preferencia de tema en «Sistema», el sistema en claro y dos sucesos con sus datos reservados cargados. */
async function detalleConReservados(page: Page, usuario: NombreDeUsuario) {
  await page.clock.setFixedTime(new Date(AHORA));
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("crm.tema", "sistema"));
  const sesion = await ingresarComo(page, usuario);
  sesion.api.ahora = () => Date.parse(AHORA);
  const primero = await sesion.api.cargarSuceso(altaEnElKm(12.4, "2026-11-30T08:15:00-03:00"));
  const segundo = await sesion.api.cargarSuceso(altaEnElKm(48.1, "2026-11-30T09:40:00-03:00"));
  sesion.api.reservar(primero.id, RESERVADOS_DEL_PRIMERO);
  sesion.api.reservar(segundo.id, RESERVADOS_DEL_SEGUNDO);
  return { ...sesion, primero, segundo };
}

/** Lo que responde la API de sucesos a un POST hecho desde la página, con el token de la sesión. */
async function postDesdeLaPagina(page: Page, ruta: string, token: string, cuerpo: unknown) {
  return page.evaluate(
    async ([ruta, token, cuerpo]) => {
      const r = await fetch(ruta, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(cuerpo),
      });
      return { estado: r.status, cuerpo: (await r.json()) as { codigo?: string } };
    },
    [ruta, token, cuerpo] as const,
  );
}

test("REQ-SUC-024: con el rol de datos reservados, «Ver datos reservados» pide el motivo, muestra lo leído y no lo deja al ocultarlo ni en otro suceso", async ({
  page,
}) => {
  // Seis estados con axe en los dos temas (dos en el paso a otro suceso, T1-245): el triple del tiempo de `test.slow()`
  // no alcanza con la máquina cargada (cada pasada de axe en los dos temas tarda unos 9 s), así que se le da 150 s.
  test.setTimeout(150_000);
  const { api, token, primero, segundo } = await detalleConReservados(page, "proteccion-de-datos");

  // 1. Desde el tablero (la navegación queda dentro de la aplicación): el primer suceso.
  await page.goto("/modulos/sucesos");
  const sucesos = panel(page, "Sucesos abiertos");
  await sucesos.getByRole("link", { name: "Suceso BEL-2026-0001" }).click();
  await expect(page).toHaveURL(new RegExp(`/modulos/sucesos/${primero.id}$`));
  await expect(titulo(page)).toHaveText("Suceso BEL-2026-0001");

  // 2. El panel cuenta cuántos hay, dice que con el rol se pueden ver y ofrece el botón.
  const reservados = panel(page, "Datos reservados");
  await expect(reservados.getByRole("term")).toHaveText([
    "Testigos",
    "Víctimas",
    "Personas con lesiones",
    "Pedidos de informe",
    "Descargos",
  ]);
  await expect(reservados.getByRole("definition")).toHaveText(["1", "1", "1", "1", "1"]);
  await expect(reservados).toContainText("Con tu rol podés verlos diciendo para qué");
  const ver = reservados.getByRole("button", { name: "Ver datos reservados" });
  await expect(ver).toBeVisible();
  await expect(reservados).not.toContainText("Persona Sintética");
  await accesibleEnLosDosTemas(page);

  // 3. Pide el motivo; sin motivo no le pregunta a la API y el error se anuncia en el campo, que recibe el foco.
  await ver.click();
  const motivo = reservados.getByRole("textbox", { name: "Motivo de la consulta" });
  await expect(motivo).toBeFocused();
  await expect(motivo).toHaveAccessibleDescription(/Queda en la auditoría con tu usuario \(Ley 25\.326\)/);
  const verLosDatos = reservados.getByRole("button", { name: "Ver los datos" });
  await verLosDatos.click();
  await expect(motivo).toHaveAttribute("aria-invalid", "true");
  await expect(motivo).toHaveAccessibleDescription(/Escribí para qué necesitás verlos/);
  await expect(motivo).toBeFocused();
  expect(api.lecturas).toEqual([]);
  await accesibleEnLosDosTemas(page);

  // 4. Con el motivo: la lectura lo lleva y vuelve sin caché; el foco pasa al título de lo leído.
  await motivo.fill("Respuesta al pedido de la fiscalía 12/2026");
  const respuesta = page.waitForResponse((r) => r.url().endsWith(`/sucesos/${primero.id}/datos-reservados/lecturas`));
  await verLosDatos.click();
  expect((await respuesta).headers()["cache-control"]).toBe("no-store");
  const leidos = reservados.getByRole("region", { name: "Datos reservados leídos" });
  await expect(leidos.getByRole("heading", { name: "Datos reservados leídos" })).toBeFocused();
  await expect(leidos).toContainText("Esta consulta quedó en la auditoría. No copies estos datos fuera del sistema.");
  const personas = leidos.getByRole("list", { name: "Personas del suceso" }).getByRole("listitem");
  await expect(personas.getByRole("heading", { level: 5 })).toHaveText([
    "Testigo: Persona Sintética A",
    "Víctima: Persona Sintética B",
  ]);
  await expect(personas.nth(0).getByRole("definition")).toHaveText([
    "Persona Sintética A",
    "DNI 00.000.001",
    "Calle Inventada 100, Rosario",
    "0341 000-0001",
  ]);
  await expect(personas.nth(1).getByRole("term")).toHaveText(["Nombre", "Documento", "Lesiones"]);
  await expect(personas.nth(1)).toContainText("Contusión en el brazo izquierdo");
  const documento = leidos.getByRole("list", { name: "Documentos reservados" }).getByRole("listitem");
  await expect(documento).toHaveCount(1);
  await expect(documento).toContainText("Versión 2 de 2: Se corrigió el número de la denuncia");
  await expect(documento.getByRole("definition")).toHaveText(["Comisaría Inventada 1ª", "2026-11-30", "0002/2026"]);
  const pedido = leidos.getByRole("list", { name: "Pedidos de informe" }).getByRole("listitem");
  await expect(pedido.getByRole("heading", { level: 5 })).toHaveText("legajo 9001");
  await expect(pedido.getByRole("term")).toHaveText([
    "Notificado",
    "Pedido: preguntas",
    "Descargo recibido",
    "Descargo: relato",
  ]);
  await expect(pedido.getByRole("definition")).toHaveText([
    "30/11/2026 10:00",
    "Qué vio desde la cabina",
    "30/11/2026 11:00",
    "Relato sintético del agente",
  ]);
  expect(api.lecturas).toEqual([{ sucesoId: primero.id, motivo: "Respuesta al pedido de la fiscalía 12/2026" }]);
  await accesibleEnLosDosTemas(page);

  // 5. Al ocultarlos se van de la pantalla y el foco vuelve al botón.
  await leidos.getByRole("button", { name: "Ocultar datos reservados" }).click();
  await expect(leidos).toHaveCount(0);
  await expect(principal(page)).not.toContainText("Persona Sintética");
  await expect(ver).toBeFocused();
  await accesibleEnLosDosTemas(page);

  // 6. Al pasar a otro suceso dentro de la aplicación, lo leído del anterior no queda bajo el encabezado del nuevo y
  // lo que se lee ahí es solo lo del nuevo (revisión de la PR #219). El historial queda: segundo, tablero, primero;
  // volver dos pasos lleva del primero al segundo de una vez. Cubre lo que ve la persona en ese recorrido, pero NO
  // protege la `key={ruta}` de `<LecturaReservada>` en `DetalleDelSuceso.tsx`: en la revisión de la PR #243 se probó
  // sacando la key y este paso pasa igual. La key la cubre T1-244 (módulo sucesos) con un test de componentes que hace
  // `rerender` del detalle con otra ruta en `DetalleDelSuceso.test.tsx`.
  await page.goto("/modulos/sucesos");
  await sucesos.getByRole("link", { name: "Suceso BEL-2026-0002" }).click();
  await expect(titulo(page)).toHaveText("Suceso BEL-2026-0002");
  const cabecera = page.getByRole("banner");
  const haciaElTablero = esTelefono(page)
    ? cabecera.getByRole("link", { name: "Volver a Sucesos y emergencias" })
    : cabecera
        .getByRole("navigation", { name: "Ruta de navegación" })
        .getByRole("link", { name: "Sucesos y emergencias" });
  await haciaElTablero.click();
  await expect(titulo(page)).toHaveText("Tablero de sucesos");
  await sucesos.getByRole("link", { name: "Suceso BEL-2026-0001" }).click();
  await expect(titulo(page)).toHaveText("Suceso BEL-2026-0001");
  await ver.click();
  await motivo.fill("Cruce con el otro suceso del ramal");
  await verLosDatos.click();
  await expect(personas).toHaveCount(2);
  await page.evaluate(() => history.go(-2));
  await expect(page).toHaveURL(new RegExp(`/modulos/sucesos/${segundo.id}$`));
  await expect(titulo(page)).toHaveText("Suceso BEL-2026-0002");
  await expect(reservados.getByRole("definition")).toHaveText(["1", "0", "0", "0", "0"]);
  await expect(leidos).toHaveCount(0);
  await expect(principal(page)).not.toContainText("Persona Sintética");
  await expect(ver).toBeVisible();
  // axe también en el suceso al que se pasó, sin nada leído (revisión de la PR #243, T1-245).
  await accesibleEnLosDosTemas(page);

  // Y lo que se lee ahí es solo lo del segundo.
  await ver.click();
  await motivo.fill("Cruce con el otro suceso del ramal");
  await verLosDatos.click();
  await expect(personas.getByRole("heading", { level: 5 })).toHaveText(["Testigo: Persona Sintética C"]);
  await accesibleEnLosDosTemas(page);
  await expect(principal(page)).not.toContainText("Persona Sintética A");
  expect(api.lecturas.map((l) => l.sucesoId)).toEqual([primero.id, primero.id, segundo.id]);

  // La API de prueba, como la real, exige el motivo (422) aunque la pantalla no deje mandarlo vacío.
  const sinMotivo = await postDesdeLaPagina(page, `/api/sucesos/${segundo.id}/datos-reservados/lecturas`, token, {
    motivo: "   ",
  });
  expect(sinMotivo).toEqual({ estado: 422, cuerpo: expect.objectContaining({ codigo: "motivo-obligatorio" }) });
  expect(api.escrituras).toEqual([]);
});

test("REQ-SUC-024: sin el rol de datos reservados, el detalle cuenta cuántos hay pero no ofrece verlos", async ({
  page,
}) => {
  const { api, token, primero } = await detalleConReservados(page, "concesionario");

  // Desde el tablero, por la tarjeta del suceso: se entra por dirección solo al módulo.
  await page.goto("/modulos/sucesos");
  await panel(page, "Sucesos abiertos").getByRole("link", { name: "Suceso BEL-2026-0001" }).click();
  await expect(page).toHaveURL(new RegExp(`/modulos/sucesos/${primero.id}$`));
  await expect(titulo(page)).toHaveText("Suceso BEL-2026-0001");
  const reservados = panel(page, "Datos reservados");
  await expect(reservados.getByRole("definition")).toHaveText(["1", "1", "1", "1", "1"]);
  await expect(reservados).toContainText("esta pantalla solo dice cuántos hay, nunca quiénes son ni qué declararon");
  await expect(page.getByRole("button", { name: "Ver datos reservados" })).toHaveCount(0);
  await expect(reservados.getByRole("textbox")).toHaveCount(0);
  await expect(principal(page)).not.toContainText("Persona Sintética");
  await accesibleEnLosDosTemas(page);

  // Esconder el botón es comodidad: la API de prueba, como la real, rechaza la lectura sin el rol (ADR 0004).
  const sinRol = await postDesdeLaPagina(page, `/api/sucesos/${primero.id}/datos-reservados/lecturas`, token, {
    motivo: "Control de rutina",
  });
  expect(sinRol).toEqual({ estado: 403, cuerpo: expect.objectContaining({ codigo: "prohibido" }) });
  expect(api.lecturas).toEqual([]);
});

// ---------- Foco no tapado y orden visual (T1-330) ----------
// T1-105 sacó la barra pegada de las acciones del aviso nuevo (tapaba el campo con foco en el teléfono) y T1-154 dejó
// el orden visual del día del parte igual al del DOM; las dos lo probaron leyendo las hojas de estilo. Estas pruebas lo
// miden en el navegador: la caja del control enfocado con el teclado y la posición de los controles del día.

/** Dónde quedó el foco, medido en la ventana: su caja, la ventana y qué elemento hay en el centro de la caja. */
type FocoMedido = {
  control: string;
  /** El foco avanzó en el orden del documento desde la parada anterior (no volvió atrás ni cayó en el body). */
  avanzo: boolean;
  /** Sigue en el mismo control (un campo de fecha recorre día, mes y año con Tab sin cambiar de elemento). */
  mismo: boolean;
  enElBody: boolean;
  caja: { arriba: number; izquierda: number; abajo: number; derecha: number };
  ventana: { alto: number; ancho: number };
  /** El elemento que está en el centro de la caja cuando no es el control ni uno de sus descendientes. */
  tapadoPor: string | null;
};

/** Mide el elemento con foco y lo compara con la parada anterior que se midió con esta función. */
async function medirElFoco(page: Page): Promise<FocoMedido> {
  return page.evaluate(() => {
    const describir = (el: Element | null) => {
      if (!el) return "nada";
      const nombre =
        el.getAttribute("aria-label") ||
        (el as HTMLInputElement).labels?.[0]?.textContent?.trim() ||
        (el.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 60) ||
        el.id;
      return `${el.tagName.toLowerCase()} «${nombre}»`;
    };
    const ventana = window as unknown as { focoPrevioE2e?: Element };
    const previo = ventana.focoPrevioE2e;
    const actual = document.activeElement ?? document.body;
    ventana.focoPrevioE2e = actual;
    const caja = actual.getBoundingClientRect();
    const encima = document.elementFromPoint(caja.left + caja.width / 2, caja.top + caja.height / 2);
    const enElBody = actual === document.body || actual === document.documentElement;
    return {
      control: describir(actual),
      avanzo:
        !enElBody &&
        (!previo ||
          (previo !== actual && Boolean(previo.compareDocumentPosition(actual) & Node.DOCUMENT_POSITION_FOLLOWING))),
      mismo: previo === actual,
      enElBody,
      caja: { arriba: caja.top, izquierda: caja.left, abajo: caja.bottom, derecha: caja.right },
      ventana: { alto: window.innerHeight, ancho: window.innerWidth },
      tapadoPor: encima && (encima === actual || actual.contains(encima)) ? null : describir(encima),
    };
  });
}

/**
 * WCAG 2.4.11: la caja del control enfocado queda entera dentro de la ventana y nada la tapa (en su centro está el
 * propio control o un descendiente). Falla con el nombre del control y lo que lo tapa.
 */
function enteroYNoTapado(foco: FocoMedido) {
  const { caja, ventana } = foco;
  expect(
    {
      control: foco.control,
      dentro: caja.arriba >= 0 && caja.izquierda >= 0 && caja.abajo <= ventana.alto && caja.derecha <= ventana.ancho,
      tapadoPor: foco.tapadoPor,
    },
    `caja de ${foco.control}: ${JSON.stringify(caja)} en una ventana de ${ventana.ancho} × ${ventana.alto}`,
  ).toEqual({ control: foco.control, dentro: true, tapadoPor: null });
}

/** Tantas paradas de Tab como para recorrer el aviso nuevo entero (unos 50 controles) con margen. */
const MAXIMO_DE_TABS = 150;

test("REQ-SUC-001: a 390 px el teclado recorre el aviso nuevo sin que la barra de acciones ni la cabecera tapen el control con foco", async ({
  page,
}) => {
  // Un teléfono de 390 × 844 (WCAG 2.4.11): el ancho donde la barra pegada tapaba el campo (T1-105).
  await page.setViewportSize({ width: 390, height: 844 });
  await ingresarComo(page, "concesionario");
  await page.goto("/modulos/sucesos/nuevo");
  await expect(titulo(page)).toHaveText("Aviso nuevo");
  const form = formulario(page);
  const primeraAccion = form.getByRole("button", { name: "Registrar e informar" });
  await expect(primeraAccion).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));

  // Con Tab desde arriba, como una persona con teclado. Se mide cada parada: con la barra pegada, el control que ya
  // estaba en la ventana sin desplazarla quedaba debajo de ella (Chromium solo desplaza si el foco sale de la ventana,
  // y entonces lo centra). Se recorre hasta la última parada de la página: después el foco sale de la página o vuelve
  // al principio.
  const paradas: FocoMedido[] = [];
  let anteriorALasAcciones: FocoMedido | undefined;
  let llegoAlFinal = false;
  for (let i = 0; i < MAXIMO_DE_TABS && !llegoAlFinal; i++) {
    await page.keyboard.press("Tab");
    const foco = await medirElFoco(page);
    if (foco.mismo) continue;
    if (!foco.avanzo) {
      llegoAlFinal = true;
      continue;
    }
    if (!anteriorALasAcciones && (await primeraAccion.evaluate((boton) => boton === document.activeElement))) {
      anteriorALasAcciones = paradas.at(-1);
    }
    paradas.push(foco);
  }
  expect(llegoAlFinal, "el Tab no llegó al final de la página").toBe(true);
  // El último control del formulario antes de la barra de acciones y el último de la página, con nombre: si cambian,
  // que se vea qué se está midiendo.
  expect(anteriorALasAcciones?.control).toBe("a «11Otra información útil»");
  expect(paradas.at(-1)?.control).toBe("a «Sistema de diseño»");
  // Cada parada, sin nada encima (WCAG 2.4.11): Chromium no desplaza por una fracción de píxel fuera de la ventana
  // (el borde de «Destino» queda a 0,34 px del fondo), así que acá se pide el centro adentro y sin tapar; las dos
  // paradas nombradas, enteras.
  const tapadas = paradas
    .filter((p) => {
      const x = (p.caja.izquierda + p.caja.derecha) / 2;
      const y = (p.caja.arriba + p.caja.abajo) / 2;
      return p.tapadoPor !== null || x < 0 || y < 0 || x > p.ventana.ancho || y > p.ventana.alto;
    })
    .map((p) => `${p.control} tapado por ${p.tapadoPor ?? "el borde de la ventana"}`);
  expect(tapadas).toEqual([]);
  if (anteriorALasAcciones) enteroYNoTapado(anteriorALasAcciones);
  enteroYNoTapado(paradas.at(-1) as FocoMedido);

  // WCAG 2.4.3: después de «Cargar otro aviso» el foco no queda en el body, sino en la línea, visible y sin tapar.
  await cargarLoMinimo(page, "2026-11-30T08:15");
  await form.getByRole("button", { name: "Registrar sin informar" }).click();
  const resultado = page.getByRole("region", { name: "Suceso registrado" });
  await expect(resultado.getByRole("heading", { name: "Suceso registrado" })).toBeFocused();
  await resultado.getByRole("button", { name: "Cargar otro aviso" }).click();
  await expect(form.getByRole("combobox", { name: "Ramal" })).toHaveValue("c3");
  await expect(form.getByRole("combobox", { name: "Línea" })).toBeFocused();
  const trasCargarOtro = await medirElFoco(page);
  expect(trasCargarOtro.enElBody).toBe(false);
  enteroYNoTapado(trasCargarOtro);
});

test("REQ-SUC-001: a 390 px el teclado recorre el aviso nuevo hacia atrás con Shift+Tab sin que la cabecera tape el control con foco", async ({
  page,
}) => {
  // La cabecera es pegada arriba (shell.css, .cabecera): con Tab hacia adelante nunca tapa nada, porque Chromium centra
  // el control que sale por abajo. Hacia atrás, el control que quedó a medias debajo de ella es el que se tapaba
  // (WCAG 2.4.11), así que se recorre de «Registrar e informar» hacia el principio.
  await page.setViewportSize({ width: 390, height: 844 });
  await ingresarComo(page, "concesionario");
  await page.goto("/modulos/sucesos/nuevo");
  await expect(titulo(page)).toHaveText("Aviso nuevo");
  const primeraAccion = formulario(page).getByRole("button", { name: "Registrar e informar" });
  await expect(primeraAccion).toBeVisible();
  await primeraAccion.focus();
  await medirElFoco(page); // la parada de partida, para que cada Shift+Tab se compare con la anterior

  const paradas: FocoMedido[] = [];
  const vistos = new Set<string>();
  for (let i = 0; i < MAXIMO_DE_TABS; i++) {
    await page.keyboard.press("Shift+Tab");
    const foco = await medirElFoco(page);
    if (foco.mismo) continue;
    if (foco.enElBody || foco.avanzo) break; // salió de la página o dio la vuelta hasta el final
    paradas.push(foco);
    vistos.add(foco.control);
  }
  // Que el recorrido de verdad haya subido por el formulario hasta la cabecera, no que haya cortado al principio.
  expect([...vistos].some((c) => c.includes("Destino"))).toBe(true);
  expect(paradas.length).toBeGreaterThan(20);
  const tapadas = paradas
    .filter((p) => {
      const x = (p.caja.izquierda + p.caja.derecha) / 2;
      const y = (p.caja.arriba + p.caja.abajo) / 2;
      return p.tapadoPor !== null || x < 0 || y < 0 || x > p.ventana.ancho || y > p.ventana.alto;
    })
    .map(
      (p) => `${p.control} (arriba ${Math.round(p.caja.arriba)}) tapado por ${p.tapadoPor ?? "el borde de la ventana"}`,
    );
  expect(tapadas).toEqual([]);
});

type Caja = { nombre: string; arriba: number; izquierda: number; abajo: number; derecha: number };

/** Dos cajas están en la misma fila si se solapan en vertical. */
const mismaFila = (a: Caja, b: Caja) => Math.min(a.abajo, b.abajo) > Math.max(a.arriba, b.arriba);

/** Las cajas en el orden en que se leen: de arriba abajo y, en una misma fila, de izquierda a derecha. */
function enOrdenDeLectura(cajas: readonly Caja[]): string[] {
  return [...cajas]
    .sort((a, b) => (mismaFila(a, b) ? a.izquierda - b.izquierda : a.arriba - b.arriba))
    .map((c) => c.nombre);
}

test("REQ-SUC-018: el día del parte diario se ve en el mismo orden en que se recorre con Tab, a 375 px y desde 640 px en una fila", async ({
  page,
}) => {
  // La hora fija hace que «hoy» no dependa de cuándo corre: con el día anterior elegido, «Día siguiente» se puede usar.
  await page.clock.setFixedTime(new Date(AHORA));
  const { api } = await ingresarComo(page, "concesionario");
  api.ahora = () => Date.parse(AHORA);
  await page.goto("/modulos/sucesos");
  await expect(titulo(page)).toHaveText("Tablero de sucesos");
  await page
    .getByRole("navigation", { name: "Consultas del módulo" })
    .getByRole("link", { name: "Parte diario" })
    .click();
  await expect(titulo(page)).toHaveText("Parte diario de novedades");

  const anterior = principal(page).getByRole("button", { name: "Día anterior" });
  const campo = principal(page).getByLabel("Día", { exact: true });
  const siguiente = principal(page).getByRole("button", { name: "Día siguiente" });
  await anterior.click();
  await expect(principal(page).getByRole("paragraph").first()).toContainText("Parte del 29/11/2026.");
  await expect(siguiente).toBeEnabled();
  const controles = [
    { nombre: "Día anterior", control: anterior },
    { nombre: "Día", control: campo },
    { nombre: "Día siguiente", control: siguiente },
  ];

  for (const ancho of [375, 640, 1280]) {
    await page.setViewportSize({ width: ancho, height: 812 });

    // El orden de Tab, desde «Día anterior» hasta «Día siguiente» (el campo Día recorre día, mes y año sin salir).
    await anterior.focus();
    const recorrido = ["Día anterior"];
    for (let i = 0; i < 10 && recorrido.at(-1) !== "Día siguiente"; i++) {
      await page.keyboard.press("Tab");
      for (const { nombre, control } of controles) {
        if (nombre !== recorrido.at(-1) && (await control.evaluate((el) => el === document.activeElement))) {
          recorrido.push(nombre);
        }
      }
    }
    expect(recorrido, `orden de Tab a ${ancho} px`).toEqual(["Día anterior", "Día", "Día siguiente"]);

    // El orden visual, por la posición de las cajas: el mismo que el de Tab (WCAG 1.3.2 y 2.4.3).
    const cajas: Caja[] = [];
    for (const { nombre, control } of controles) {
      const caja = await control.boundingBox();
      expect(caja, `${nombre} sin caja a ${ancho} px`).not.toBeNull();
      if (caja) {
        cajas.push({
          nombre,
          arriba: caja.y,
          izquierda: caja.x,
          abajo: caja.y + caja.height,
          derecha: caja.x + caja.width,
        });
      }
    }
    expect(enOrdenDeLectura(cajas), `orden visual a ${ancho} px`).toEqual(recorrido);

    // Desde 640 px, los tres en una fila: cada par se solapa en vertical.
    if (ancho >= 640) {
      const pares = cajas.flatMap((caja, i) => cajas.slice(i + 1).map((otra) => [caja, otra] as const));
      const enOtraFila = pares
        .filter(([caja, otra]) => !mismaFila(caja, otra))
        .map(([c, o]) => `${c.nombre} y ${o.nombre}`);
      expect(enOtraFila, `los tres en una fila a ${ancho} px: ${JSON.stringify(cajas)}`).toEqual([]);
    }
  }
});
