// Lo que no se deshace (cerrar el informe conjunto, congelar el inventario inicial, firmar un documento) no se hace
// sobre el trabajo de una persona (T1-380). Con un cliente falso: una carga entera por condición llevaría minutos.
import { describe, expect, it } from "vitest";
import { congelar } from "./bienes.ts";
import { type Caso, generarCasos } from "./casos.ts";
import { type Contexto, diaDeHace, haceDias } from "./contexto.ts";
import { texto, textoConClave } from "./ficticios.ts";
import { cargarGestionAmbiental } from "./gestionAmbiental.ts";
import { USUARIOS } from "./montaje.ts";
import { cargarPlanDeRespuesta } from "./planDeRespuesta.ts";
import { cargarSeguimiento } from "./seguimientoDeSucesos.ts";
import { type Cliente, cargarCaso, cargarExpediente, type Suceso, sucesosDeLaCarga } from "./sucesos.ts";

const CARGA = `usuario:${USUARIOS.concesionario.id}`;
const CONFIRMA = `usuario:${USUARIOS["jefe-via-belgrano"].id}`;
const PERSONA = "usuario:alguien-de-verdad";
const PEDIDOS = "/bienes/pedidos-de-congelamiento";
const INICIAL = "/bienes/inventarios-iniciales/ini_1";
const contexto = { referencia: new Date("2026-06-01T12:00:00Z") } as Contexto;

/** Contesta cada lectura con lo que se le da por ruta y anota lo que se manda. */
function clienteFalso(lecturas: Record<string, object>) {
  const mandado: { usuario: string; url: string }[] = [];
  const leer = async (_usuario: string, url: string) => {
    const cuerpo = lecturas[url.split("?")[0] as string];
    if (!cuerpo) throw new Error(`lectura no prevista: ${url}`);
    return cuerpo;
  };
  const cuerpos = new Map<string, unknown>();
  const hacer = async (usuario: string, url: string, cuerpo?: unknown) => {
    mandado.push({ usuario, url });
    cuerpos.set(url, cuerpo);
    if (url === PEDIDOS) return { id: "pci_1" };
    return url === `${PEDIDOS}/pci_1/confirmacion` ? { inventarioId: "ini_1" } : {};
  };
  return { cliente: { leer, buscar: leer, hacer } as unknown as Cliente, mandado, cuerpos };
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

/** El acta con la que la carga pide congelar: 25 días antes de la referencia. */
const ACTA = { fechaDelActa: "2026-05-07", referenciaDelActa: texto("acta inventada") };
const PEDIDO = { id: "pci_1", estado: "abierto", pedidoPor: CARGA, ...ACTA };
const CONGELADO = { id: "ini_1", congeladoPor: CONFIRMA, pedidoPor: CARGA, huella: "h", ...ACTA };
type Congelamiento = { pedidos?: object[]; inventario?: object; acta?: object | null };

async function congelarCon(
  cambios: Partes,
  informe?: object,
  actas: { estado: string }[] = [],
  { pedidos = [], inventario, acta = null }: Congelamiento = {},
) {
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
    [PEDIDOS]: { pedidos, siguiente: null },
    "/bienes/inventarios-iniciales": { inventarios: inventario ? [inventario] : [], siguiente: null },
    [INICIAL]: { ...(inventario ?? CONGELADO), acta, comunicaciones: [] },
  });
  const pendientes: string[] = [];
  await congelar(cliente, contexto, pendientes);
  // Lo pide el usuario de la carga y lo confirma otro: ninguna otra escritura es de un segundo usuario.
  for (const { usuario, url } of mandado) {
    if (url === "/bienes/informes-conjuntos") continue;
    expect(usuario, url).toBe(url.endsWith("/confirmacion") ? "jefe-via-belgrano" : "concesionario");
  }
  return { pendientes, mandado: mandado.map((m) => m.url) };
}

const FIRMAR = [`${INICIAL}/acta`, `${INICIAL}/comunicaciones`];
const CONGELAR = [PEDIDOS, `${PEDIDOS}/pci_1/confirmacion`, ...FIRMAR];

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

describe("el pedido de congelar Belgrano y lo congelado (T1-477)", () => {
  it("retoma el pedido que ella misma dejó abierto: lo confirma otra persona y no lo pide de nuevo", async () => {
    expect(await congelarCon({}, CERRADO, [], { pedidos: [PEDIDO] })).toEqual({
      pendientes: [],
      mandado: CONGELAR.slice(1),
    });
  });

  it.each([
    ["lo pidió otro usuario", { pedidoPor: PERSONA }],
    ["lo pidió quien confirma en la carga", { pedidoPor: CONFIRMA }],
    ["lleva otra referencia del acta", { referenciaDelActa: "Acta de TdP 1/2026" }],
    ["lleva otra fecha del acta", { fechaDelActa: "2026-05-08" }],
    ["lo rechazó una persona", { estado: "rechazado" }],
    ["lo retiró una persona", { estado: "retirado" }],
  ])("con un pedido que no es el suyo porque %s, no pide, no responde ni congela", async (_caso, cambio) => {
    const { pendientes, mandado } = await congelarCon({}, CERRADO, [], { pedidos: [{ ...PEDIDO, ...cambio }] });
    expect(mandado).toEqual([]);
    expect(pendientes).toEqual([expect.stringContaining("el pedido de congelar Belgrano lo hizo o lo respondió")]);
  });

  it("con su pedido abierto y algo de una persona en el medio, no lo confirma y avisa que quedó abierto", async () => {
    const conBien = await congelarCon({ bien: { version: 2 } }, CERRADO, [], { pedidos: [PEDIDO] });
    const conActa = await congelarCon({}, CERRADO, [{ estado: "confirmada" }], { pedidos: [PEDIDO] });
    for (const { pendientes, mandado } of [conBien, conActa]) {
      expect(mandado).toEqual([]);
      expect(pendientes).toEqual([expect.stringMatching(/Belgrano.*el pedido de la carga quedó abierto/)]);
    }
  });

  it("completa lo que congeló con dos personas, y lo que congeló en un solo paso antes de T1-477", async () => {
    const enUnPaso = { ...CONGELADO, congeladoPor: CARGA, pedidoPor: null };
    for (const inventario of [CONGELADO, enUnPaso]) {
      expect(await congelarCon({}, CERRADO, [], { inventario })).toEqual({ pendientes: [], mandado: FIRMAR });
    }
  });

  it.each([
    ["lo pidió otra persona", { pedidoPor: PERSONA }],
    ["lo confirmó otra persona", { congeladoPor: PERSONA }],
    ["lo congeló en un solo paso otra persona", { congeladoPor: CONFIRMA, pedidoPor: null }],
    ["lleva otra referencia del acta", { referenciaDelActa: "Acta de TdP 1/2026" }],
    ["lleva otra fecha del acta", { fechaDelActa: "2026-05-08" }],
  ])("no le pone el acta ni comunica un inventario que no congeló ella: %s", async (_caso, cambio) => {
    const { pendientes, mandado } = await congelarCon({}, CERRADO, [], { inventario: { ...CONGELADO, ...cambio } });
    expect(mandado).toEqual([]);
    expect(pendientes).toEqual([expect.stringContaining("el inventario o su acta los cargó una persona")]);
  });

  it("reconoce su acta firmada por el cargo inventado, y no solo por quién la cargó", async () => {
    const con = (acta: object) => congelarCon({}, CERRADO, [], { inventario: CONGELADO, acta });
    const suya = { cargo: texto("cargo inventado") };
    expect(await con({ cargadaPor: CARGA, constancias: [suya, suya, suya] })).toEqual({
      pendientes: [],
      mandado: FIRMAR.slice(1),
    });
    for (const acta of [
      { cargadaPor: CARGA, constancias: [suya, { cargo: "Subsecretaria de Transporte" }, suya] },
      { cargadaPor: PERSONA, constancias: [suya, suya, suya] },
    ]) {
      expect(await con(acta)).toEqual({
        pendientes: [expect.stringContaining("el inventario o su acta los cargó una persona")],
        mandado: [],
      });
    }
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

// Lo que falta de cada módulo se intenta cargar igual y el cliente falso no lo devuelve: cada test mira solo lo suyo.
const REFERENCIA = new Date("2026-06-01T12:00:00Z");
const conocido = haceDias(REFERENCIA, 30).toISOString();
const SUCESO = { id: "suc_1", km: 5, horaConocimiento: conocido, sinCambios: true };
const contextoDelSeguimiento = (clave: string, cambios: object = {}) =>
  ({
    referencia: REFERENCIA,
    tomaDePosesion: new Date("2027-03-01T00:00:00Z"),
    sucesos: new Map([[clave, { ...SUCESO, ...cambios }]]),
  }) as unknown as Contexto;
const SEGUIMIENTO = {
  "/sucesos/avisos": { avisos: [], siguiente: null },
  "/sucesos/pedidos-de-informe": { pedidos: [], siguiente: null },
  "/sucesos/danos": { danos: [], siguiente: null },
  "/sucesos/convenios-de-pasajeros/vinculos": { vinculos: [], siguiente: null },
  "/sucesos/demandas": { demandas: [], siguiente: null },
  "/sucesos/documentos-a-la-cnrt": { documentos: [], siguiente: null },
};

describe("qué suceso sigue como lo registró la carga", () => {
  const caso = generarCasos({ semilla: "s", referencia: REFERENCIA }).find((c) => c.clave === "HR-A-TIEMPO") as Caso;
  // Lo que devuelve la API: todos los datos, con `null` o vacío en lo que no se cargó, y sin el conductor ni el jefe de
  // tren, que son reservados.
  const { conductor: _conductor, jefeTren: _jefeTren, ...alta } = caso.alta;
  const comoQuedo = {
    noConformidad: null,
    noAplica: [],
    ...alta,
    id: "suc_1",
    estado: "informado",
    inicioTrabajos: null,
    normalizadoEn: null,
    registradoPor: `usuario:${USUARIOS[caso.registra].id}`,
  };
  const sinCambios = (cambios: object) =>
    sucesosDeLaCarga([caso], [{ ...comoQuedo, ...cambios } as unknown as Suceso]).get(caso.clave)?.sinCambios;

  it("el que nadie tocó, también con las claves de un dato en otro orden", () => {
    expect(sinCambios({})).toBe(true);
    expect(sinCambios({ victimas: { heridosLeves: 0, heridosGraves: 0, fatales: 0, ...Object(alta.victimas) } })).toBe(
      true,
    );
  });

  it.each([
    ["las víctimas", { victimas: { fatales: 9, heridosGraves: 0, heridosLeves: 0 } }],
    ["las marcas", { marcas: { incendio: true, derrame: true, danoAmbiental: true } }],
    ["la magnitud", { magnitud: { vagones: [], detalle: "otro" } }],
    ["la vía dañada", { danosViaM: 9999 }],
    ["el tren", { tren: "otro" }],
    ["la locomotora", { locomotora: null }],
    ["el origen", { origen: "otro" }],
    ["el destino", { destino: "otro" }],
    ["el clima", { clima: "otro" }],
    ["el acceso vehicular", { accesoVehicular: !alta.accesoVehicular }],
    ["si afecta la vía principal", { afectaViaPrincipal: !alta.afectaViaPrincipal }],
    ["la no conformidad", { noConformidad: "mayor" }],
    ["lo que no aplica", { noAplica: [{ dato: "clima", fundamento: "de una persona" }] }],
    ["el km", { km: caso.alta.km + 1 }],
    ["lo normalizó", { estado: "normalizado", normalizadoEn: REFERENCIA.toISOString() }],
    ["lo cerró", { estado: "cerrado", normalizadoEn: REFERENCIA.toISOString() }],
    ["le registró el inicio de los trabajos", { inicioTrabajos: REFERENCIA.toISOString() }],
  ])("no el que una persona cambió: %s", (_que, cambios) => {
    expect(sinCambios(cambios)).toBe(false);
  });

  const casos = generarCasos({ semilla: "s", referencia: REFERENCIA });
  const deClave = (clave: string) => casos.find((c) => c.clave === clave) as Caso;

  /** Las rutas del suceso, que recuerdan lo que se les manda. Corta antes del pedido número `corte`. */
  function rutasDelSuceso(caso: Caso, corte = Number.POSITIVE_INFINITY) {
    const mandado: string[] = [];
    const suceso = {
      ...caso.alta,
      id: "suc_1",
      registradoPor: `usuario:${USUARIOS[caso.registra].id}`,
      estado: "registrado",
      inicioTrabajos: null as string | null,
      normalizadoEn: null as string | null,
      motivosDeHechoRelevante: [],
      relojes: [],
      version: 1,
    };
    const hechos: Record<string, object[]> = { evidencias: [], medidas: [] };
    let expediente: object | null = null;
    let informe: { id: string; version: number; firmado: boolean } | null = null;
    const estado = { corte };
    const leer = async (_usuario: string, url: string) => {
      const cual = url.replace("/sucesos/suc_1", "").split("?")[0] as string;
      if (cual === "") return { ...suceso };
      if (cual === "/expediente") return expediente;
      if (cual === "/investigacion") return informe;
      return hechos;
    };
    const hacer = async (_usuario: string, url: string, cuerpo: Record<string, string>) => {
      if (mandado.length === estado.corte) throw new Error("corte");
      mandado.push(url);
      const que = url.split("/").at(-1) as string;
      const pasos: Record<string, () => unknown> = {
        sucesos: () => suceso,
        informar: () => Object.assign(suceso, { estado: "informado" }),
        "inicio-de-trabajos": () => Object.assign(suceso, cuerpo),
        normalizacion: () => Object.assign(suceso, { estado: "normalizado", normalizadoEn: cuerpo.normalizadoEn }),
        cierre: () => Object.assign(suceso, { estado: "cerrado" }),
        evidencias: () => hechos.evidencias?.push(cuerpo),
        medidas: () => hechos.medidas?.push(cuerpo),
        expediente: () => {
          expediente = { version: 1, presentadoEn: null, documentos: [] };
        },
        presentar: () => Object.assign(expediente ?? {}, { presentadoEn: "hoy" }),
        investigacion: () => {
          informe = { id: "inf_1", version: 1, firmado: false };
          return informe;
        },
        firma: () => Object.assign(informe ?? {}, { firmado: true }),
      };
      const paso = pasos[que];
      if (!paso) throw new Error(`pedido no previsto: ${url}`);
      return paso() ?? {};
    };
    return { cliente: { leer, buscar: leer, hacer } as unknown as Cliente, mandado, suceso, estado };
  }
  const reconocido = (caso: Caso, suceso: object) =>
    sucesosDeLaCarga([caso], [suceso as Suceso]).get(caso.clave)?.sinCambios;

  it.each([
    ["queda registrado", "OPERADOR-2", "registrado"],
    ["informa", "OPERADOR-1", "informado"],
    ["normaliza", "HR-TARDE", "normalizado"],
    ["cierra", "CERRADO-1", "cerrado"],
  ])("el que la propia carga %s, y también si se cortó en cualquier paso", async (_que, clave, termina) => {
    // El hecho relevante no cambia ninguno de estos datos: las rutas de acá no lo abren.
    const caso = deClave(clave);
    const entera = rutasDelSuceso(caso);
    await cargarCaso(entera.cliente, caso, undefined);
    expect(entera.suceso.estado).toBe(termina);
    expect(reconocido(caso, entera.suceso)).toBe(true);
    for (let corte = 1; corte < entera.mandado.length; corte += 1) {
      const cortada = rutasDelSuceso(caso, corte);
      await expect(cargarCaso(cortada.cliente, caso, undefined)).rejects.toThrow("corte");
      cortada.estado.corte = Number.POSITIVE_INFINITY;
      await cargarCaso(cortada.cliente, caso, "suc_1");
      expect(cortada.mandado, `cortada en ${corte}`).toEqual(entera.mandado);
      expect(reconocido(caso, cortada.suceso), `cortada en ${corte}`).toBe(true);
    }
  });

  it.each([
    ["normalizó a otra hora", { normalizadoEn: REFERENCIA.toISOString() }],
    ["empezó a otra hora", { inicioTrabajos: REFERENCIA.toISOString() }],
    ["cerró", { estado: "cerrado" }],
  ])("no el que la carga normaliza y una persona %s", async (_que, cambios) => {
    const caso = deClave("HR-TARDE");
    const { cliente, suceso } = rutasDelSuceso(caso);
    await cargarCaso(cliente, caso, undefined);
    expect(reconocido(caso, { ...suceso, ...cambios })).toBe(false);
  });
});

describe("el descargo de un pedido de informe (SO-PE-001/07)", () => {
  const PEDIDO_DE_INFORME = {
    id: "p1",
    sucesoId: "suc_1",
    notificadoEn: new Date(Date.parse(conocido) + 3_600_000).toISOString(),
    descargo: null,
    estado: "vencido",
  };
  const contestar = async (delPedido: object, delSuceso: object) => {
    const { cliente, mandado } = clienteFalso({
      ...SEGUIMIENTO,
      "/sucesos/pedidos-de-informe": { pedidos: [{ ...PEDIDO_DE_INFORME, ...delPedido }], siguiente: null },
    });
    const clave = "EXPEDIENTE-DESCARRILAMIENTO";
    const { pendientes } = await cargarSeguimiento(cliente, contextoDelSeguimiento(clave, delSuceso));
    return { mandado, avisos: pendientes.filter((p) => p.includes(clave)) };
  };

  it("completa el pedido que cargó", async () => {
    expect(await contestar({}, {})).toEqual({
      mandado: [{ usuario: "concesionario", url: "/sucesos/pedidos-de-informe/p1/descargo" }],
      avisos: [],
    });
  });

  it("no lo agrega si una persona cambió el suceso, y lo dice una vez", async () => {
    expect(await contestar({}, { sinCambios: false })).toEqual({
      mandado: [],
      avisos: [expect.stringContaining("el suceso lo cambió una persona")],
    });
  });

  it("si ya estaba contestado no falta nada, y no dice nada", async () => {
    expect(await contestar({ descargo: {} }, { sinCambios: false })).toEqual({ mandado: [], avisos: [] });
  });
});

describe("la planilla de costos de un daño (SO-PE-001/04)", () => {
  const COSTO = { area: "infraestructura", rubro: texto("fijaciones"), cantidad: 40, unidad: "unidades" };
  const HORAS = { area: "personal", rubro: texto("cuadrilla"), cantidad: 12, unidad: "HH", precioUnitario: "500.50" };
  const DANO = {
    id: "d1",
    sucesoId: "suc_1",
    descripcion: textoConClave("DANO-S16", "daño inventado de terceros"),
    bienes: [{ descripcion: texto("tramo de vía inventado") }],
    costos: [{ ...COSTO, precioUnitario: "1000.00" }, HORAS],
    planilla: { firmadoPor: null, inicio: null, fin: null },
    reconstruccion: { estado: "cerrada", iniciadaEn: null },
    registradoPor: CARGA,
    version: 4,
  };
  const inicio = new Date(Date.parse(conocido) + 24 * 3_600_000).toISOString();
  const JEFE = `usuario:${USUARIOS["jefe-up-belgrano"].id}`;
  const fin = new Date(Date.parse(conocido) + 72 * 3_600_000).toISOString();
  const FIRMADA = { firmadoPor: JEFE, inicio, fin };
  const EN_CURSO = { estado: "en_curso", iniciadaEn: inicio };
  const seguir = async (cambios: object, delSuceso: object = {}) => {
    const { cliente, mandado } = clienteFalso({
      ...SEGUIMIENTO,
      "/sucesos/danos": { danos: [{ ...DANO, ...cambios }], siguiente: null },
    });
    const { pendientes } = await cargarSeguimiento(cliente, contextoDelSeguimiento("S16", delSuceso));
    return { mandado, delDano: pendientes.filter((p) => p.includes("de S16")) };
  };

  it("cierra la reconstrucción que abrió, con la planilla que firmó el Jefe de UP", async () => {
    expect(await seguir({ planilla: FIRMADA, reconstruccion: EN_CURSO })).toEqual({
      mandado: [{ usuario: "concesionario", url: "/sucesos/danos/d1/reconstruccion" }],
      delDano: [],
    });
  });

  it.each([
    ["que cargó una persona", { registradoPor: PERSONA }],
    ["con otra descripción", { descripcion: "la cambió una persona" }],
    ["con un bien de más", { bienes: [...DANO.bienes, ...DANO.bienes] }],
    ["con un bien de una persona", { bienes: [{ descripcion: "el alambrado" }] }],
    ["con un costo de una persona", { costos: [{ ...HORAS, cantidad: 13 }] }],
    ["con la planilla que firmó una persona", { planilla: { ...FIRMADA, firmadoPor: PERSONA } }],
    ["con otro inicio en la planilla", { planilla: { ...FIRMADA, inicio: conocido } }],
    ["con otro fin en la planilla", { planilla: { ...FIRMADA, fin: inicio } }],
    ["con la reconstrucción que abrió una persona", { reconstruccion: { ...EN_CURSO, iniciadaEn: conocido } }],
  ])("no firma ni cierra el daño %s, y lo dice", async (_caso, cambios) => {
    const { mandado, delDano } = await seguir({ planilla: FIRMADA, reconstruccion: EN_CURSO, ...cambios });
    expect(mandado).toEqual([]);
    expect(delDano).toHaveLength(1);
  });

  it.each([
    ["sin todos sus costos", { costos: [DANO.costos[0]] }],
    ["sin su bien", { bienes: [] }],
  ])("con la planilla firmada %s, no la completa, lo dice y sigue con lo demás", async (_caso, cambios) => {
    const { mandado, delDano } = await seguir({
      planilla: FIRMADA,
      reconstruccion: { estado: "pendiente", iniciadaEn: null },
      ...cambios,
    });
    expect(mandado).toEqual([]);
    expect(delDano).toEqual([expect.stringContaining("se firmó antes de que estuviera completa")]);
  });

  it.each([
    ["inicio", { inicio: conocido }],
    ["fin", { fin: inicio }],
  ])("no empieza la reconstrucción de una planilla firmada con otro %s, y lo dice", async (_caso, fechas) => {
    const { mandado, delDano } = await seguir({
      planilla: { ...FIRMADA, ...fechas },
      reconstruccion: { estado: "pendiente", iniciadaEn: null },
    });
    expect(mandado).toEqual([]);
    expect(delDano).toHaveLength(1);
  });

  it("no firma la planilla de una reconstrucción que ya empezó una persona, y lo dice", async () => {
    const { mandado, delDano } = await seguir({ reconstruccion: EN_CURSO });
    expect(mandado).toEqual([]);
    expect(delDano).toHaveLength(1);
  });

  it("no toca el daño de un suceso que cambió una persona", async () => {
    const { mandado, delDano } = await seguir({ planilla: FIRMADA, reconstruccion: EN_CURSO }, { sinCambios: false });
    expect(mandado).toEqual([]);
    expect(delDano).toEqual([expect.stringContaining("el suceso lo cambió una persona")]);
  });
});

describe("el aviso de una demanda al operador (anexo 4 de los PBCP)", () => {
  const VINCULO = {
    sucesoId: "suc_1",
    convenio: { id: "retiro-rufino" },
    tren: texto("tren de pasajeros inventado"),
    registradoPor: CARGA,
  };
  const demanda = (clave: string, cambios: object = {}) => ({
    id: clave,
    referencia: textoConClave(clave, "expediente inventado"),
    recibidaEn: haceDias(REFERENCIA, 30).toISOString(),
    estado: "en_curso",
    aviso: null,
    registradoPor: CARGA,
    ...cambios,
  });
  type Convenio = { vinculo?: object | null; demanda?: object; demandas?: object[]; suceso?: object };
  const avisar = async ({ vinculo = {}, demanda: cambios = {}, demandas, suceso }: Convenio) => {
    const { cliente, mandado } = clienteFalso({
      ...SEGUIMIENTO,
      "/sucesos/convenios-de-pasajeros/vinculos": {
        vinculos: vinculo ? [{ ...VINCULO, ...vinculo }] : [],
        siguiente: null,
      },
      "/sucesos/demandas": {
        demandas: demandas ?? [demanda("DEMANDA-AVISADA", cambios), demanda("DEMANDA-EN-CURSO")],
        siguiente: null,
      },
    });
    const { pendientes } = await cargarSeguimiento(cliente, contextoDelSeguimiento("S11", suceso));
    return { mandado, avisos: pendientes.filter((p) => /S11|DEMANDA/.test(p)) };
  };

  it("avisa la que registró", async () => {
    expect(await avisar({})).toEqual({
      mandado: [{ usuario: "concesionario", url: "/sucesos/demandas/DEMANDA-AVISADA/aviso" }],
      avisos: [],
    });
  });

  it.each([
    ["una demanda que registró una persona", { demanda: { registradoPor: PERSONA } }],
    ["una demanda recibida otro día", { demanda: { recibidaEn: conocido.replace("T12", "T13") } }],
    ["la de un convenio que vinculó una persona", { vinculo: { registradoPor: PERSONA } }],
    ["la de otro convenio", { vinculo: { convenio: { id: "acuerdo-marco-sofse-2014" } } }],
    ["la de otro tren", { vinculo: { tren: "el tren de una persona" } }],
    ["la de un suceso que cambió una persona", { suceso: { sinCambios: false } }],
  ])("no avisa %s, y lo dice", async (_caso, cambios) => {
    const { mandado, avisos } = await avisar(cambios);
    expect(mandado).toEqual([]);
    expect(avisos).toHaveLength(1);
  });

  it.each([
    ["no vincula un convenio", { vinculo: null, demandas: [] }],
    ["no registra las demandas del convenio que ya vinculó", { demandas: [] }],
  ])("%s si una persona cambió el suceso, y lo dice una vez", async (_caso, cambios) => {
    const conCambios = await avisar({ ...cambios, suceso: { sinCambios: false } });
    expect(conCambios).toEqual({ mandado: [], avisos: [expect.stringContaining("el suceso lo cambió una persona")] });
    // Sin ese cambio, sí lo haría.
    expect((await avisar(cambios)).mandado).not.toEqual([]);
  });

  it("con todo cargado no falta nada: no dice nada aunque una persona haya cambiado el suceso después", async () => {
    expect(await avisar({ demanda: { aviso: {} }, suceso: { sinCambios: false } })).toEqual({
      mandado: [],
      avisos: [],
    });
  });
});

describe("la comunicación del plan de respuesta a la CNRT (contrato 7.6.2.3)", () => {
  const VERSION = {
    id: "v1",
    linea: "belgrano",
    titulo: textoConClave("PLAN-VIGENTE", "plan de respuesta inventado"),
    comunicadaEl: null,
    coordinaciones: [{ operador: texto("operador inventado"), registradoPor: CARGA }],
    registradoPor: CARGA,
    version: 1,
  };
  const PLAN = "/sucesos/plan-de-respuesta";
  const comunicar = async (cambios: object) => {
    const { cliente, mandado } = clienteFalso({
      [`${PLAN}/cambios-significativos`]: { cambios: [], siguiente: null },
      [`${PLAN}/versiones`]: { versiones: [{ ...VERSION, ...cambios }], siguiente: null },
      [`${PLAN}/simulacros`]: { simulacros: [], siguiente: null },
      [`${PLAN}/personal`]: { personal: [], siguiente: null },
      [`${PLAN}/capacitaciones`]: { capacitaciones: [], siguiente: null },
      "/sucesos/contactos-de-emergencia": { contactos: [], siguiente: null },
      "/sucesos/recursos-de-auxilio": { recursos: [], siguiente: null },
    });
    const tramos = { belgrano: [], "san-martin": [], urquiza: [] };
    const { pendientes } = await cargarPlanDeRespuesta(cliente, { referencia: REFERENCIA, tramos } as never);
    return {
      comunicadas: mandado.filter((m) => m.url.endsWith("/comunicacion")),
      cambios: mandado.filter((m) => m.url.endsWith("/cambios-significativos")).length,
      avisos: pendientes.filter((p) => !p.includes("su red no está cargada")),
    };
  };

  it("comunica la versión que cargó", async () => {
    expect(await comunicar({})).toEqual({
      comunicadas: [{ usuario: "concesionario", url: `${PLAN}/versiones/v1/comunicacion` }],
      cambios: 2,
      avisos: [],
    });
  });

  it.each([
    ["que cargó una persona", { registradoPor: PERSONA }],
    ["que cambió desde que se cargó", { version: 2 }],
    ["que coordinó una persona", { coordinaciones: [{ ...VERSION.coordinaciones[0], registradoPor: PERSONA }] }],
    ["coordinada con otro operador", { coordinaciones: [{ operador: "otro", registradoPor: CARGA }] }],
    ["con un título de una persona", { titulo: "el plan de una persona" }],
  ])("no comunica la versión %s, y lo dice", async (_caso, cambios) => {
    const { comunicadas, avisos } = await comunicar(cambios);
    expect(comunicadas).toEqual([]);
    expect(avisos).toHaveLength(1);
  });

  it.each(["belgrano", "urquiza"])(
    "si %s ya tiene el plan de una persona, no le agrega un cambio que le abra una revisión, y lo dice una vez",
    async (linea) => {
      const { cambios, avisos } = await comunicar({ linea, titulo: "el plan de una persona" });
      // Solo entra el de la otra línea (técnico 8.1.4).
      expect(cambios).toBe(1);
      const delPlan = avisos.filter((a) => a.includes("versiones de una persona"));
      expect(delPlan).toEqual([expect.stringMatching(new RegExp(`de ${linea}: .*cambios significativos`))]);
    },
  );
});

describe("lo que se cierra o se contesta en la gestión ambiental (contrato 19)", () => {
  const CC = { linea: "belgrano", ramal: "cc", kmDesde: 537.5, kmHasta: 600 };
  const contextoAmbiental = {
    referencia: REFERENCIA,
    tomaDePosesion: haceDias(REFERENCIA, 60),
    tramos: { belgrano: [CC], "san-martin": [], urquiza: [] },
  } as unknown as Contexto;
  const INSPECCION = {
    id: "i1",
    observaciones: textoConClave("INSPECCION-CORREGIDA", "inspección inventada"),
    desvioId: "dsv_1",
    registradoPor: CARGA,
    version: 1,
  };
  const ACCION = {
    id: "a1",
    desvioId: "dsv_1",
    descripcion: textoConClave("INSPECCION-CORREGIDA", "acción correctiva inventada"),
    estado: "implementada",
    implementadaEl: diaDeHace(REFERENCIA, 45),
    implementadaPor: CARGA,
    registradoPor: CARGA,
    version: 2,
  };
  const RETIRO = {
    id: "r1",
    obra: textoConClave("RETIRO-DISPUESTO", "obra inventada"),
    destino: "",
    estado: "abierto",
    registradoPor: CARGA,
    version: 1,
  };
  const RECLAMO = {
    id: "c1",
    descripcion: textoConClave("COMUNIDAD-RESPONDIDO", "ruido inventado de noche"),
    recibidoEl: diaDeHace(REFERENCIA, 40),
    estado: "recibido",
    registradoPor: CARGA,
    version: 1,
  };
  const PASIVO = {
    id: "p1",
    descripcion: textoConClave("PASIVO-REMEDIADO", "derrame inventado de una obra"),
    detectadoEn: haceDias(REFERENCIA, 20).toISOString(),
    clasificacion: "generado_por_obras_o_servicios",
    fundamento: texto("fundamento inventado"),
    clasificadoPor: CARGA,
    registradoPor: CARGA,
    version: 2,
  };
  const REMEDIACION = {
    id: "m1",
    pasivoDetectadoId: "p1",
    acciones: "",
    estado: "planificada",
    registradoPor: CARGA,
    version: 1,
  };
  type Cambios = Partial<Record<"inspeccion" | "accion" | "retiro" | "reclamo" | "pasivo" | "remediacion", object>> & {
    otraAccion?: object;
    pasivos?: object[];
    remediaciones?: object[];
  };
  const seguir = async (cambios: Cambios = {}) => {
    const acciones = [{ ...ACCION, ...cambios.accion }, ...(cambios.otraAccion ? [cambios.otraAccion] : [])];
    const { cliente, mandado, cuerpos } = clienteFalso({
      "/ambiente/licencias": { licencias: [], siguiente: null },
      "/ambiente/inspecciones": { inspecciones: [{ ...INSPECCION, ...cambios.inspeccion }], siguiente: null },
      "/ambiente/desvios": { desvios: [], siguiente: null },
      "/ambiente/acciones-correctivas": { acciones, siguiente: null },
      "/ambiente/residuos/retiros": { retiros: [{ ...RETIRO, ...cambios.retiro }], siguiente: null },
      "/ambiente/gestion-social/registros": { registros: [], siguiente: null },
      "/ambiente/gestion-social/reclamos": { reclamos: [{ ...RECLAMO, ...cambios.reclamo }], siguiente: null },
      "/ambiente/pasivos-detectados": {
        pasivos: cambios.pasivos ?? [{ ...PASIVO, ...cambios.pasivo }],
        siguiente: null,
      },
      "/ambiente/remediaciones": {
        remediaciones: cambios.remediaciones ?? [{ ...REMEDIACION, ...cambios.remediacion }],
        siguiente: null,
      },
      // El primero de la línea no es el del pasivo.
      "/red/capa": {
        features: [
          { geometry: { coordinates: [[-60, -31]] }, properties: { ...CC, ramal: "c", kmDesde: 0, kmHasta: 100 } },
          { geometry: { coordinates: [[-61, -31]] }, properties: { ...CC, kmDesde: 0, kmHasta: 537.5 } },
          { geometry: { coordinates: [[-62, -31]] }, properties: CC },
        ],
      },
    });
    const { pendientes } = await cargarGestionAmbiental(cliente, contextoAmbiental);
    return {
      cierres: mandado.filter((m) => /verificacion$|implementacion$|cierre$|respuesta$/.test(m.url)).map((m) => m.url),
      reclamos: mandado.filter((m) => m.url.startsWith("/ambiente/gestion-social/reclamos")).map((m) => m.url),
      cuerpos,
      delPasivo: mandado.filter((m) => /pasivos-detectados|remediaciones/.test(m.url)).map((m) => m.url),
      pendientes,
    };
  };
  const VERIFICA = "/ambiente/acciones-correctivas/a1/verificacion";
  const RETIRA = "/ambiente/residuos/retiros/r1/cierre";
  const RESPONDE = "/ambiente/gestion-social/reclamos/c1/respuesta";
  const REMEDIA = "/ambiente/remediaciones/m1/cierre";
  const TODOS = [VERIFICA, RETIRA, RESPONDE, REMEDIA];

  it("termina lo que cargó y nadie tocó", async () => {
    expect((await seguir()).cierres).toEqual(TODOS);
  });

  it.each<[string, Cambios, string, string]>([
    [
      "la acción que implementó una persona",
      { accion: { implementadaPor: PERSONA } },
      VERIFICA,
      "INSPECCION-CORREGIDA",
    ],
    ["la acción implementada otro día", { accion: { implementadaEl: "2026-05-01" } }, VERIFICA, "INSPECCION-CORREGIDA"],
    ["la acción que cambió una persona", { accion: { version: 3 } }, VERIFICA, "INSPECCION-CORREGIDA"],
    ["la de un desvío con otra acción", { otraAccion: { ...ACCION, id: "a2" } }, VERIFICA, "INSPECCION-CORREGIDA"],
    ["la de una inspección que cambió una persona", { inspeccion: { version: 2 } }, VERIFICA, "INSPECCION-CORREGIDA"],
    ["el retiro que cambió una persona", { retiro: { version: 2 } }, RETIRA, "RETIRO-DISPUESTO"],
    ["el retiro que cargó una persona", { retiro: { registradoPor: PERSONA } }, RETIRA, "RETIRO-DISPUESTO"],
    ["el reclamo que trata una persona", { reclamo: { estado: "en_tratamiento", version: 2 } }, RESPONDE, "COMUNIDAD"],
    ["el reclamo que cargó una persona", { reclamo: { registradoPor: PERSONA } }, RESPONDE, "COMUNIDAD"],
    ["el pasivo que cambió una persona", { pasivo: { version: 3 } }, REMEDIA, "PASIVO-REMEDIADO"],
    ["el pasivo que clasificó una persona", { pasivo: { clasificadoPor: PERSONA } }, REMEDIA, "PASIVO-REMEDIADO"],
    ["el pasivo con otra descripción", { pasivo: { descripcion: "la de una persona" } }, REMEDIA, "PASIVO-REMEDIADO"],
    ["el pasivo con otra clasificación", { pasivo: { clasificacion: "por_clasificar" } }, REMEDIA, "PASIVO-REMEDIADO"],
    ["el pasivo con otro fundamento", { pasivo: { fundamento: "el de una persona" } }, REMEDIA, "PASIVO-REMEDIADO"],
    ["el plan que cambió una persona", { remediacion: { version: 2 } }, REMEDIA, "PASIVO-REMEDIADO"],
    ["el plan que cargó una persona", { remediacion: { registradoPor: PERSONA } }, REMEDIA, "PASIVO-REMEDIADO"],
  ])("no cierra ni contesta %s, y lo dice", async (_caso, cambios, suyo, clave) => {
    const { cierres, pendientes } = await seguir(cambios);
    expect(cierres).toEqual(TODOS.filter((url) => url !== suyo));
    expect(pendientes).toContainEqual(expect.stringContaining(clave));
  });

  it("la foto del cierre es del lugar del pasivo, no del primer tramo de la línea", async () => {
    expect((await seguir()).cuerpos.get(REMEDIA)).toMatchObject({
      fotos: [{ dispositivo: { posicion: { lon: -62, lat: -31 } } }],
    });
  });

  it("reconoce el reclamo al que una persona le cambió la descripción: ni lo carga de nuevo ni lo contesta", async () => {
    const { reclamos, pendientes } = await seguir({ reclamo: { descripcion: "la de una persona", version: 2 } });
    // Solo entra el que faltaba, el vencido.
    expect(reclamos).toEqual(["/ambiente/gestion-social/reclamos"]);
    expect(pendientes).toContainEqual(expect.stringContaining("COMUNIDAD-RESPONDIDO"));
  });

  it("no contesta un reclamo del mismo día con otro texto, aunque lo registrara el usuario de la carga", async () => {
    const { cierres, pendientes } = await seguir({ reclamo: { descripcion: "el de una persona" } });
    expect(cierres).toEqual(TODOS.filter((url) => url !== RESPONDE));
    expect(pendientes).toContainEqual(expect.stringContaining("COMUNIDAD-RESPONDIDO"));
  });

  const A_REMEDIAR = {
    ...PASIVO,
    id: "p2",
    descripcion: textoConClave("PASIVO-A-REMEDIAR", "derrame inventado de una obra"),
    detectadoEn: haceDias(REFERENCIA, 15).toISOString(),
  };
  const SIN_CLASIFICAR = { clasificacion: null, fundamento: null, clasificadoPor: null, version: 1 };

  it("clasifica y remedia el pasivo que cargó y nadie tocó", async () => {
    const { delPasivo } = await seguir({ pasivos: [{ ...PASIVO, ...SIN_CLASIFICAR }, A_REMEDIAR], remediaciones: [] });
    expect(delPasivo.slice(0, 2)).toEqual(["/ambiente/pasivos-detectados/p1/clasificacion", "/ambiente/remediaciones"]);
  });

  it.each([
    ["que cambió una persona", { version: 2 }],
    ["que cargó una persona", { registradoPor: PERSONA }],
  ])("no clasifica ni remedia un pasivo sin clasificar %s, y lo dice", async (_caso, cambios) => {
    const { delPasivo, pendientes } = await seguir({
      pasivos: [{ ...PASIVO, ...SIN_CLASIFICAR, ...cambios }, A_REMEDIAR],
      remediaciones: [{ ...REMEDIACION, id: "m2", pasivoDetectadoId: "p2" }],
    });
    expect(delPasivo).toEqual([]);
    expect(pendientes).toContainEqual(expect.stringContaining("PASIVO-REMEDIADO"));
  });

  it("reconoce los pasivos a los que una persona les cambió la descripción: no los carga de nuevo", async () => {
    const descripcion = "la de una persona";
    const { delPasivo } = await seguir({
      pasivos: [
        { ...PASIVO, descripcion },
        { ...A_REMEDIAR, descripcion },
      ],
      remediaciones: [
        { ...REMEDIACION, estado: "remediada" },
        { ...REMEDIACION, id: "m2", pasivoDetectadoId: "p2" },
      ],
    });
    expect(delPasivo).toEqual([]);
  });
});
