// Producción arranca con una base nueva: sin sucesos y con líneas que pueden quedar sin cargar (T1-375). Ninguna lista
// principal de red ni de sucesos falla sobre una base recién migrada, para ningún rol.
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

  it.each(["belgrano", "san-martin", "urquiza"])("la línea %s puede quedar sin cargar", async (linea) => {
    for (const url of [
      `/red/tramos?fecha=2027-03-01&linea=${linea}`,
      `/red/capa?fecha=2027-03-01&linea=${linea}`,
      `/sucesos?linea=${linea}`,
      `/sucesos/plan-de-respuesta/situacion?linea=${linea}`,
    ]) {
      for (const usuario of ["concesionario", "cnrt"] as const) {
        const { estado, cuerpo } = await aplicacion.pedir({ usuario, metodo: "GET", url });
        expect(estado, `${usuario} ${url}: ${JSON.stringify(cuerpo)}`).toBe(200);
      }
    }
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

  it.each(["belgrano", "san-martin", "urquiza"])("la línea %s puede quedar sin cargar", async (linea) => {
    for (const url of [
      `/red/tramos?fecha=2027-03-01&linea=${linea}`,
      `/red/capa?fecha=2027-03-01&linea=${linea}`,
      `/sucesos?linea=${linea}`,
      `/sucesos/plan-de-respuesta/situacion?linea=${linea}`,
    ]) {
      for (const usuario of ["concesionario", "cnrt"] as const) {
        const { estado, cuerpo } = await aplicacion.pedir({ usuario, metodo: "GET", url });
        expect(estado, `${usuario} ${url}: ${JSON.stringify(cuerpo)}`).toBe(200);
      }
    }
  });
});
