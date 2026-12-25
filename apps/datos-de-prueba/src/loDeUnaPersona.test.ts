// Lo que no se deshace (cerrar el informe conjunto, congelar el inventario inicial, firmar un documento) no se hace
// sobre el trabajo de una persona (T1-380). Con un cliente falso: una carga entera por condición llevaría minutos.
import { describe, expect, it } from "vitest";
import { congelar } from "./bienes.ts";
import type { Caso } from "./casos.ts";
import type { Contexto } from "./contexto.ts";
import { textoConClave } from "./ficticios.ts";
import { USUARIOS } from "./montaje.ts";
import { type Cliente, cargarExpediente } from "./sucesos.ts";

const CARGA = `usuario:${USUARIOS.concesionario.id}`;
const PERSONA = "usuario:alguien-de-verdad";
const contexto = { referencia: new Date("2026-06-01T12:00:00Z") } as Contexto;

/** Contesta cada lectura con lo que se le da por ruta y anota lo que se manda. */
function clienteFalso(lecturas: Record<string, object>) {
  const mandado: { usuario: string; url: string }[] = [];
  const leer = async (_usuario: string, url: string) => {
    const cuerpo = lecturas[url.split("?")[0] as string];
    if (!cuerpo) throw new Error(`lectura no prevista: ${url}`);
    return cuerpo;
  };
  const hacer = async (usuario: string, url: string) => {
    mandado.push({ usuario, url });
    return { id: "ini_1", congeladoPor: CARGA, huella: "h" };
  };
  return { cliente: { leer, buscar: leer, hacer } as unknown as Cliente, mandado };
}

const deLaCarga = {
  bien: { descripcion: textoConClave("BIEN-belgrano-01", "vía"), version: 1 },
  relevamiento: { registradoPor: CARGA, version: 1 },
  observacion: {
    texto: textoConClave("OBSERVACION-belgrano-1", "deterioro"),
    registradaPor: CARGA,
    fotos: [{ registradaPor: CARGA }],
  },
  ocupacion: { registradaPor: CARGA, version: 1 },
};
type Partes = { [P in keyof typeof deLaCarga]?: Partial<(typeof deLaCarga)[P]> };

const CERRADO = { cerradoPor: `usuario:${USUARIOS["lector-datos-reservados"].id}` };

async function congelarCon(cambios: Partes, informe?: object, actas: { estado: string }[] = []) {
  const { cliente, mandado } = clienteFalso({
    "/bienes/inventario": { bienes: [{ ...deLaCarga.bien, ...cambios.bien }], siguiente: null },
    "/bienes/relevamientos": {
      bienes: [{ relevamiento: null }, { relevamiento: { ...deLaCarga.relevamiento, ...cambios.relevamiento } }],
      siguiente: null,
    },
    "/bienes/observaciones": {
      observaciones: [{ ...deLaCarga.observacion, ...cambios.observacion }],
      siguiente: null,
    },
    "/bienes/ocupaciones": { ocupaciones: [{ ...deLaCarga.ocupacion, ...cambios.ocupacion }], siguiente: null },
    "/red/actas-de-tdp": { actas, siguiente: null },
    "/bienes/informes-conjuntos": { informes: informe ? [informe] : [], siguiente: null },
    "/bienes/inventarios-iniciales": { inventarios: [], siguiente: null },
    "/bienes/inventarios-iniciales/ini_1": { acta: null, comunicaciones: [] },
  });
  const pendientes: string[] = [];
  await congelar(cliente, contexto, pendientes);
  return { pendientes, mandado: mandado.map((m) => m.url) };
}

const CONGELAR = [
  "/bienes/inventarios-iniciales",
  "/bienes/inventarios-iniciales/ini_1/acta",
  "/bienes/inventarios-iniciales/ini_1/comunicaciones",
];

describe("el informe conjunto y el inventario inicial de Belgrano", () => {
  it("con todo de esta carga, cierra, congela, le pone el acta y lo comunica", async () => {
    expect(await congelarCon({})).toEqual({
      pendientes: [],
      mandado: ["/bienes/informes-conjuntos", ...CONGELAR],
    });
    expect(await congelarCon({}, CERRADO)).toEqual({ pendientes: [], mandado: CONGELAR });
  });

  const casos: [string, Partes][] = [
    ["un bien que registró", { bien: { descripcion: "Galpón de Tafí Viejo" } }],
    ["un bien que cambió", { bien: { version: 2 } }],
    ["un relevamiento que registró", { relevamiento: { registradoPor: PERSONA } }],
    ["un relevamiento que corrigió", { relevamiento: { version: 2 } }],
    ["una observación con su texto", { observacion: { texto: "Falta el techo" } }],
    ["una observación que registró", { observacion: { registradaPor: PERSONA } }],
    ["una foto que sumó", { observacion: { fotos: [...deLaCarga.observacion.fotos, { registradaPor: PERSONA }] } }],
    ["una ocupación que registró", { ocupacion: { registradaPor: PERSONA } }],
    ["una ocupación que cambió", { ocupacion: { version: 2 } }],
  ];

  it.each(casos)("con %s una persona, no cierra el informe ni congela", async (_caso, cambios) => {
    const { pendientes, mandado } = await congelarCon(cambios);
    expect(mandado).toEqual([]);
    expect(pendientes).toEqual([expect.stringContaining("cierre del informe conjunto: Belgrano tiene")]);
  });

  it.each(casos)(
    "con %s una persona y el informe ya cerrado con el mismo usuario, no congela",
    async (_caso, cambios) => {
      const { pendientes, mandado } = await congelarCon(cambios, CERRADO);
      expect(mandado).toEqual([]);
      expect(pendientes).toEqual([expect.stringContaining("inventario inicial: Belgrano tiene")]);
    },
  );

  it.each(["pendiente", "confirmada"])("con un acta de la red %s, no cierra el informe ni congela", async (estado) => {
    const actas = [{ estado: "descartada" }, { estado }];
    const sinCerrar = await congelarCon({}, undefined, actas);
    expect(sinCerrar.mandado).toEqual([]);
    expect(sinCerrar.pendientes).toEqual([
      expect.stringContaining("cierre del informe conjunto e inventario inicial: la red de Belgrano"),
    ]);
    const cerrado = await congelarCon({}, CERRADO, actas);
    expect(cerrado.mandado).toEqual([]);
    expect(cerrado.pendientes).toEqual([expect.stringContaining("Bienes, inventario inicial: la red de Belgrano")]);
  });

  it("con un acta de la red descartada, congela igual", async () => {
    expect(await congelarCon({}, CERRADO, [{ estado: "descartada" }])).toEqual({ pendientes: [], mandado: CONGELAR });
  });

  it("si el informe lo cerró otro usuario, no congela", async () => {
    const { pendientes, mandado } = await congelarCon({}, { cerradoPor: PERSONA });
    expect(mandado).toEqual([]);
    expect(pendientes).toEqual([expect.stringContaining("lo cerró una persona")]);
  });
});

describe("las firmas de un expediente", () => {
  const caso = {
    registra: "concesionario",
    expediente: {
      abrir: {},
      documentos: [
        { tipo: "planilla_recursos", contenido: {}, firmas: [{ usuario: "jefe-up-belgrano", firmante: "jefe_up" }] },
      ],
    },
  } as unknown as Caso;
  const firmarCon = async (documento: object) => {
    const { cliente, mandado } = clienteFalso({
      "/sucesos/s1/expediente": {
        version: 1,
        presentadoEn: null,
        documentos: [
          { id: "d1", tipo: "planilla_recursos", version: 1, registradoPor: CARGA, firmas: [], ...documento },
        ],
      },
    });
    await cargarExpediente(cliente, caso, "/sucesos/s1");
    return mandado;
  };

  it("firma el documento que cargó", async () => {
    expect(await firmarCon({})).toEqual([{ usuario: "jefe-up-belgrano", url: "/sucesos/documentos/d1/firmas" }]);
  });

  it.each([
    ["una versión nueva, que es la corrección de una persona", { version: 2 }],
    ["la primera versión que cargó una persona", { registradoPor: PERSONA }],
  ])("no firma %s", async (_caso, documento) => {
    expect(await firmarCon(documento)).toEqual([]);
  });
});
