// Producción arranca con una base nueva: sin sucesos y con líneas que pueden quedar sin cargar (T1-375 y T1-376). Ninguna lista
// principal falla sobre una base recién migrada, para ningún rol.
import path from "node:path";
import { configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NombreDeUsuario } from "./casos.ts";
import { type Aplicacion, montarAplicacion } from "./montaje.ts";

const LISTAS = [
  "/red/ramales",
  "/red/tramos?fecha=2027-03-01",
  "/red/capa?fecha=2027-03-01",
  "/red/importaciones",
  "/red/relevar/huecos?fecha=2027-03-01",
  "/red/relevar/sin-dato?fecha=2027-03-01",
  "/red/relevar/calibracion?fecha=2027-03-01&umbralM=100",
  "/sucesos",
  "/sucesos/tablero",
  "/sucesos/indicadores?desde=2026-01-01&hasta=2026-12-31",
  "/sucesos/avisos",
  "/sucesos/comunicaciones",
  "/sucesos/expedientes",
  "/sucesos/evidencias",
  "/sucesos/investigaciones",
  "/sucesos/medidas",
  "/sucesos/normalizaciones",
  "/sucesos/interrupciones-por-ramal",
  "/sucesos/pedidos-de-informe",
  "/sucesos/danos",
  "/sucesos/arrollamientos",
  "/sucesos/demandas",
  "/sucesos/convenios-de-pasajeros",
  "/sucesos/plan-de-respuesta/versiones",
  "/sucesos/plan-de-respuesta/simulacros",
  "/sucesos/contactos-de-emergencia",
  "/sucesos/recursos-de-auxilio",
  "/sucesos/registro-semestral/semestres",
  "/bienes/inventario",
  "/bienes/relevamientos",
  "/bienes/ocupaciones",
  "/bienes/observaciones",
  "/bienes/informes-conjuntos",
  "/bienes/inventarios-iniciales",
  "/bienes/reclamos",
  "/bienes/capa",
  "/ambiente/linea-de-base/puntos",
  "/ambiente/linea-de-base/pasivos",
  "/ambiente/linea-de-base/versiones",
  "/ambiente/sgas/versiones",
  "/ambiente/licencias",
  "/ambiente/licencias/tablero",
  "/ambiente/legajos",
  "/ambiente/pasivos-detectados",
  "/ambiente/remediaciones",
  "/ambiente/inspecciones",
  "/ambiente/inspecciones/aspectos",
  "/ambiente/desvios",
  "/ambiente/acciones-correctivas",
  "/ambiente/incidentes",
  "/ambiente/residuos/retiros",
  "/ambiente/residuos/tipos",
  "/ambiente/gestion-social/registros",
  "/ambiente/gestion-social/reclamos",
  "/ambiente/pedidos-de-informacion",
  "/acceso/procedimiento/versiones",
  "/acceso/convenio-modelo/versiones",
  "/acceso/operadores",
  "/acceso/solicitudes",
  "/acceso/convenios",
  "/peaje/peaje-maximo",
  "/trafico/decisiones-de-sistema",
  "/stc/sistemas-conectados",
];
const USUARIOS: NombreDeUsuario[] = ["concesionario", "subcontratista", "operador", "cnrt"];

let base: BaseDePrueba;
let aplicacion: Aplicacion;

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar(path.resolve(import.meta.dirname, "../../.."));
  aplicacion = await montarAplicacion({
    pool: base.poolApp,
    // No se conecta al crearlo, y ninguna lista lo usa.
    almacen: crearAlmacen(
      configuracionDesdeEntorno({ ARCHIVOS_S3_ENDPOINT: "http://localhost:1", ARCHIVOS_S3_BUCKET: "ninguno" }),
    ),
    tamanoMaximoDeArchivo: 1024,
    concesion: {
      empresa: "concesionaria",
      tomaDePosesion: new Date("2027-03-01T00:00:00-03:00"),
      finDeConcesion: "2077-02-28",
    },
  });
});

afterAll(async () => {
  await aplicacion?.cerrar();
  await base?.cerrar();
});

describe("arranque vacío", () => {
  it.each(LISTAS)("%s responde sin datos a cada rol", async (url) => {
    for (const usuario of USUARIOS) {
      const { estado, cuerpo } = await aplicacion.pedir({ usuario, metodo: "GET", url });
      expect(estado, `${usuario}: ${JSON.stringify(cuerpo)}`).toBe(200);
    }
  });

  it("los pendientes de la transición responden al concesionario, el único que los ve", async () => {
    const { estado } = await aplicacion.pedir({
      usuario: "concesionario",
      metodo: "GET",
      url: "/acceso/pendientes-de-transicion",
    });
    expect(estado).toBe(200);
  });

  it.each(["belgrano", "san-martin", "urquiza"])("la línea %s puede quedar sin cargar", async (linea) => {
    for (const url of [
      `/red/tramos?fecha=2027-03-01&linea=${linea}`,
      `/red/capa?fecha=2027-03-01&linea=${linea}`,
      `/sucesos?linea=${linea}`,
      `/sucesos/plan-de-respuesta/situacion?linea=${linea}`,
      `/bienes/inventario?linea=${linea}`,
      `/bienes/capa?linea=${linea}`,
      `/ambiente/linea-de-base/puntos?linea=${linea}`,
      `/ambiente/remediaciones/pasivos-abiertos?linea=${linea}`,
      `/acceso/solicitudes?linea=${linea}`,
      `/peaje/peaje-maximo?linea=${linea}`,
      `/trafico/decisiones-de-sistema?linea=${linea}`,
      `/stc/sistemas-conectados?linea=${linea}`,
    ]) {
      for (const usuario of ["concesionario", "cnrt"] as const) {
        const { estado, cuerpo } = await aplicacion.pedir({ usuario, metodo: "GET", url });
        expect(estado, `${usuario} ${url}: ${JSON.stringify(cuerpo)}`).toBe(200);
      }
    }
  });

  it.each([
    ["/sucesos", "sucesos"],
    ["/sucesos/tablero", "sucesos"],
    ["/sucesos/expedientes", "expedientes"],
    ["/sucesos/evidencias", "evidencias"],
    ["/sucesos/medidas", "medidas"],
    ["/red/tramos?fecha=2027-03-01", "tramos"],
    ["/red/importaciones", "importaciones"],
    ["/bienes/inventario", "bienes"],
    ["/bienes/reclamos", "reclamos"],
    ["/ambiente/pedidos-de-informacion", "pedidos"],
    ["/ambiente/linea-de-base/versiones", "versiones"],
    ["/acceso/solicitudes", "solicitudes"],
    ["/acceso/operadores", "operadores"],
    ["/peaje/peaje-maximo", "valores"],
    ["/trafico/decisiones-de-sistema", "decisiones"],
    ["/stc/sistemas-conectados", "sistemas"],
  ])("%s no trae ninguna fila", async (url, lista) => {
    const { cuerpo } = await aplicacion.pedir({ usuario: "concesionario", metodo: "GET", url });
    expect(cuerpo).toMatchObject({ [lista]: [] });
  });
});
