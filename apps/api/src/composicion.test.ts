// Punto de composición de la API (ADR 0009 §2): monta los módulos de la etapa 1 con sus puertos, contra la base real.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import SwaggerParser from "@apidevtools/swagger-parser";
import type { BaseDePrueba } from "@crm/db/pruebas";
import type { PermisoDeRuta } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { darDeAltaLinea, darDeAltaRamal } from "@crm/red";
import type { FastifyInstance, FastifyPluginAsync, RouteOptions } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos, montarBajoSuPrefijo } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import { RUTA_OPENAPI } from "./openapi.ts";
import { baseMigrada, identidadDePrueba } from "./pruebas.test-utils.ts";
import { modulos } from "./registro.ts";

/** Los módulos de la etapa 1 (T1-60, T1-61 y T1-84), cada uno con el prefijo de sus rutas. */
const ESPERADOS = [
  { nombre: "red-ferroviaria", prefijo: "/red" },
  { nombre: "sucesos", prefijo: "/sucesos" },
  { nombre: "bienes", prefijo: "/bienes" },
  { nombre: "ambiente", prefijo: "/ambiente" },
  { nombre: "peaje", prefijo: "/peaje" },
  { nombre: "acceso", prefijo: "/acceso" },
  // El pedido de exportación completa (ADR 0016; T1-61): la API solo monta el plugin del módulo.
  { nombre: "exportacion", prefijo: "/exportacion" },
  // El sistema conectado de cada línea (REQ-STC-002) y la decisión del sistema de tráfico (REQ-TRA-002): T1-84.
  { nombre: "stc", prefijo: "/stc" },
  { nombre: "trafico", prefijo: "/trafico" },
  // Los avisos para quien opera el sistema (ADR 0024; T1-571): rutas de la API sobre `plataforma/operacion`.
  { nombre: "operacion", prefijo: "/operacion" },
];

/** Las rutas propias de la API, que no son de ningún módulo. */
const DE_LA_API = ["/salud", RUTA_OPENAPI];

let base: BaseDePrueba;
let app: FastifyInstance;
let token: string;
const rutas: RouteOptions[] = [];

beforeAll(async () => {
  base = await baseMigrada();
  await base.db.transaction().execute(async (trx) => {
    await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano" });
    await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C-3" });
  });
  const { verificar, emisor } = await identidadDePrueba();
  token = await emisor.tokenDe(USUARIOS_DE_EJEMPLO.concesionario);
  app = crearApp({
    db: base.db,
    verificar,
    // La configuración de desarrollo: el almacén no se toca al montar (ninguna de estas pruebas sube un archivo).
    modulos: componerModulos({ pool: base.pool, configuracion: leerConfiguracionDeLosModulos({}) }),
  });
  app.addHook("onRoute", (ruta) => void rutas.push(ruta));
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await base?.cerrar();
});

const deModulo = () => rutas.filter((r) => !DE_LA_API.includes(r.url) && r.method !== "HEAD");
const bajo = (prefijo: string, url: string) => url === prefijo || url.startsWith(`${prefijo}/`);

describe("composición de la API (ADR 0009 §2)", () => {
  it("registro.ts monta los nueve módulos de la etapa 1 y los avisos de operación, cada uno con su prefijo", () => {
    expect(modulos.map(({ nombre, prefijo }) => ({ nombre, prefijo }))).toEqual(ESPERADOS);
  });

  it("cada ruta de un módulo queda bajo el prefijo de ese módulo y cada módulo con rutas las registra", () => {
    const propias = deModulo();
    expect(propias.length).toBeGreaterThan(0);
    for (const ruta of propias) {
      const duenos = ESPERADOS.filter((m) => bajo(m.prefijo, ruta.url));
      expect(duenos, `${ruta.method} ${ruta.url}`).toHaveLength(1);
    }
    // Red ferroviaria también: registro.ts le pasa la base (T1-99), sin la que su plugin no monta rutas.
    for (const { prefijo } of ESPERADOS) {
      expect(
        propias.some((r) => bajo(prefijo, r.url)),
        prefijo,
      ).toBe(true);
    }
    expect(app.printPlugins()).toContain("redFerroviaria");
  });

  it("una ruta fuera del prefijo de su módulo impide arrancar la API", async () => {
    const { verificar } = await identidadDePrueba();
    const desubicado: FastifyPluginAsync = async (instancia) => {
      instancia.get("/otra-cosa", { config: { permiso: { accion: "leer", recurso: "peaje.peaje-maximo" } } }, () => []);
    };
    const otra = crearApp({
      db: base.db,
      verificar,
      modulos: [montarBajoSuPrefijo({ nombre: "peaje", prefijo: "/peaje" }, desubicado)],
    });
    await expect(otra.ready()).rejects.toThrow(/GET \/otra-cosa del módulo peaje no está bajo su prefijo \/peaje/);
    await otra.close().catch(() => {});
  });

  it("toda ruta de los módulos declara config.permiso con acción y recurso del módulo", () => {
    for (const ruta of deModulo()) {
      const permiso = ruta.config?.permiso as PermisoDeRuta | undefined;
      expect(permiso, `${ruta.method} ${ruta.url}`).toBeDefined();
      expect(permiso).not.toBe("publico");
      const { recurso } = permiso as Exclude<PermisoDeRuta, "publico">;
      const modulo = ESPERADOS.find((m) => bajo(m.prefijo, ruta.url));
      expect(recurso.split(".")[0], `${ruta.method} ${ruta.url}`).toBe(modulo?.nombre);
    }
  });

  it("el OpenAPI es válido e incluye las rutas de los módulos", async () => {
    const respuesta = await app.inject({ method: "GET", url: RUTA_OPENAPI });
    expect(respuesta.statusCode).toBe(200);
    const documento = respuesta.json();
    await expect(SwaggerParser.validate(structuredClone(documento))).resolves.toBeTruthy();
    expect(Object.keys(documento.paths)).toEqual(
      expect.arrayContaining([
        "/red/ramales",
        "/red/ficha",
        "/sucesos",
        "/bienes/inventario",
        "/ambiente/linea-de-base/puntos",
        "/peaje/peaje-maximo",
        "/acceso/operadores",
        "/stc/sistemas-conectados",
        "/stc/sistemas-conectados/{id}/renovaciones",
        "/trafico/decisiones-de-sistema",
      ]),
    );
    for (const ruta of deModulo()) {
      const camino = ruta.url.replace(/:([A-Za-z]+)/g, "{$1}");
      expect(documento.paths[camino], camino).toBeDefined();
    }
  });

  it("las rutas montadas atienden contra la base con el token del usuario", async () => {
    const sinToken = await app.inject({ method: "GET", url: "/peaje/peaje-maximo" });
    expect(sinToken.statusCode).toBe(401);
    const autorizacion = { authorization: `Bearer ${token}` };
    for (const url of [
      "/sucesos",
      "/bienes/inventario",
      "/peaje/peaje-maximo",
      "/acceso/operadores",
      "/stc/sistemas-conectados",
      "/trafico/decisiones-de-sistema",
    ]) {
      const respuesta = await app.inject({ method: "GET", url, headers: autorizacion });
      expect(respuesta.statusCode, `${url}: ${respuesta.body}`).toBe(200);
    }
  });

  it("REQ-STC-002: STC y tráfico quedan montados con config.permiso de su módulo en cada ruta", () => {
    for (const [prefijo, recurso] of [
      ["/stc", "stc.sistema-conectado"],
      ["/trafico", "trafico.decision-de-sistema"],
    ] as const) {
      const delModulo = deModulo().filter((r) => bajo(prefijo, r.url));
      expect(delModulo.length, prefijo).toBeGreaterThan(0);
      for (const ruta of delModulo) {
        const permiso = ruta.config?.permiso as Exclude<PermisoDeRuta, "publico">;
        expect(permiso, `${ruta.method} ${ruta.url}`).toMatchObject({ recurso });
        expect(["leer", "escribir"], `${ruta.method} ${ruta.url}`).toContain(permiso.accion);
      }
    }
  });

  it("REQ-STC-002: el concesionario registra el sistema conectado de una línea por la API compuesta", async () => {
    const autorizacion = { authorization: `Bearer ${token}` };
    const alta = await app.inject({
      method: "POST",
      url: "/stc/sistemas-conectados",
      headers: autorizacion,
      payload: {
        linea: "belgrano",
        tipo: "stc_bcyl",
        nombre: "STC de Belgrano Cargas y Logística",
        instrumento: { tipo: "licencia", referencia: "LIC-T1-84", vigenteDesde: "2027-01-01", venceEl: "2028-12-31" },
        rigeDesde: "2027-03-01",
      },
    });
    expect(alta.statusCode, alta.body).toBe(201);
    // El fin de la concesión de la configuración llega al módulo: de él sale la conservación (contrato 24.3.3).
    expect(alta.json().conservarHasta).toBe("2087-02-28");
    const sinToken = await app.inject({ method: "GET", url: "/stc/sistemas-conectados" });
    expect(sinToken.statusCode).toBe(401);
  });

  it("bienes recibe la implementación real de ConsultasDeRed: un km sin tramo del anexo I se rechaza", async () => {
    const respuesta = await app.inject({
      method: "POST",
      url: "/bienes/inventario",
      headers: { authorization: `Bearer ${token}` },
      payload: { clase: "transferido", linea: "belgrano", tipo: "otro", descripcion: "Galpón", ramal: "c3", km: 5 },
    });
    expect(respuesta.statusCode, respuesta.body).toBe(422);
    expect(respuesta.json().codigo).toBe("fuera-del-anexo-i");
  });
});

describe("revisión de imports del punto de composición (ADR 0009 §2)", () => {
  const carpeta = import.meta.dirname;
  const importsDe = async (archivo: string) =>
    [...(await readFile(path.join(carpeta, archivo), "utf8")).matchAll(/from "(@crm\/[^"]+)"/g)].map((m) => m[1]);

  it("solo composicion.ts arma la implementación de un puerto (`@crm/<módulo>/consultas`)", async () => {
    const archivos = (await readdir(carpeta)).filter((a) => a.endsWith(".ts") && !a.endsWith(".test.ts"));
    for (const archivo of archivos) {
      const deConsultas = (await importsDe(archivo)).filter((i) => i?.endsWith("/consultas"));
      // De bienes, la lectura del acta de su inventario inicial, que la red recibe por su puerto (T1-440).
      if (archivo === "composicion.ts") {
        expect(deConsultas).toEqual(["@crm/bienes/consultas", "@crm/red-ferroviaria/consultas"]);
      } else expect(deConsultas, archivo).toEqual([]);
    }
  });

  it("registro.ts usa solo la fábrica (`/http`) de cada módulo y los tipos de sus contratos", async () => {
    const deModulos = (await importsDe("registro.ts")).filter((i) =>
      ESPERADOS.some((m) => i?.startsWith(`@crm/${m.nombre}`)),
    );
    expect(deModulos.length).toBeGreaterThan(0);
    for (const especificador of deModulos) expect(especificador).toMatch(/^@crm\/[a-z-]+\/(http|contratos)$/);
  });
});
