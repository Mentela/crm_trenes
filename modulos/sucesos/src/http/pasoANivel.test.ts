// Paso a nivel y cruce irregular después del accidente (T1-25; REQ-SUC-032) contra PostgreSQL real (ADR 0006) con
// `fastify.inject`: el accidente emite la orden de relevamiento (y, en un cruce irregular, la de cierre) una sola vez,
// el expediente no se presenta sin el relevamiento, y el cierre del cruce exige la constancia de escribano y publica
// `sucesos.cruce-irregular-cerrado` con la forma de SPEC.md. Cada escenario usa su propia empresa.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  prepararEntorno,
  RED_DEL_ESCENARIO,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import { crearRedEnMemoria } from "../redEnMemoria.test-utils.ts";

let entorno: Entorno;

const HOY = "2027-07-08T12:00:00-03:00";
const HORA_DEL_SUCESO = "2027-07-06T10:00:00-03:00";

/**
 * Los pasos a nivel de la red del escenario (T1-118): el del suceso (C3 km 312,75), otro del ramal en otro km, uno del
 * mismo km en otro ramal y en otra línea, y uno dado de baja antes del cierre.
 */
const PASOS = [
  { pasoANivelId: "pan-c3-312", ramal: "c3", km: 312.75, denominacion: "Calle 12" },
  { pasoANivelId: "pan-c3-400", ramal: "c3", km: 400, denominacion: "Ruta 9" },
  { pasoANivelId: "pan-c14-312", ramal: "c14", km: 312.75, denominacion: "Calle 3" },
  { pasoANivelId: "pan-sm-312", linea: "san_martin", ramal: "c3", km: 312.75, denominacion: "Calle 7" },
  { pasoANivelId: "pan-c3-baja", ramal: "c3", km: 312.75, denominacion: "Calle 13", vigenteHasta: "2027-07-07" },
  // De otra línea y otro ramal, en otro km y dado de baja: no tiene que filtrarse nada de él en el 422.
  {
    pasoANivelId: "pan-sm-m7-287",
    linea: "san_martin",
    ramal: "m7",
    km: 287.5,
    denominacion: "Calle 21",
    vigenteHasta: "2027-07-07",
  },
];

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), red: crearRedEnMemoria(RED_DEL_ESCENARIO, [], PASOS) });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();

/** Colisión con un vehículo en un paso a nivel: con terceros, pide el informe /03, la denuncia y el relevamiento. */
const enPasoANivel = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 312.75,
  horaSuceso: HORA_DEL_SUCESO,
  horaConocimiento: "2027-07-06T10:10:00-03:00",
  clase: "accidente",
  categoria: "colision",
  subtipo: "paso_nivel",
  gravedad: "accidente_leve",
  interrumpe: false,
  ...cambios,
});

async function alta(usuario: Usuario, cuerpo: Record<string, unknown> = enPasoANivel()) {
  const r = await pedir(usuario, "POST", "/sucesos", cuerpo);
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as { id: string; numero: string; version: number };
}

async function abrirExpediente(usuario: Usuario, id: string, pasoANivel: string | null) {
  const r = await pedir(usuario, "POST", `/sucesos/${id}/expediente`, {
    conOperador: false,
    conDanos: false,
    pasoANivel,
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

async function documento(usuario: Usuario, id: string, tipo: string, contenido: Record<string, string> = {}) {
  const r = await pedir(usuario, "POST", `/sucesos/${id}/expediente/documentos`, { tipo, contenido });
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

const ordenes = (id: string) => entorno.eventos("sucesos.orden-de-paso-a-nivel-emitida", "sucesoId", id);

/** Un accidente en un cruce irregular con su expediente abierto. */
async function enCruceIrregular(usuario: Usuario) {
  const suceso = await alta(usuario);
  await abrirExpediente(usuario, suceso.id, "cruce_irregular");
  return suceso;
}

const cerrar = (usuario: Usuario, id: string, cuerpo: Record<string, unknown> = {}) =>
  pedir(usuario, "POST", `/sucesos/${id}/paso-a-nivel/cierre`, {
    cerradoEn: "2027-07-08T09:30:00-03:00",
    ...cuerpo,
  });

describe("orden de relevamiento o de cierre", () => {
  it("REQ-SUC-032: un accidente en un paso a nivel publica una sola vez la orden de relevamiento para mantenimiento", async () => {
    const usuario = concesionarioDe("emp-pan-relevamiento");
    const suceso = await alta(usuario);
    expect(await ordenes(suceso.id)).toEqual([
      {
        sucesoId: suceso.id,
        numero: suceso.numero,
        empresaId: "emp-pan-relevamiento",
        linea: "belgrano",
        ramal: "c3",
        km: 312.75,
        ordenId: expect.stringMatching(/^ord_/),
        orden: "relevamiento",
        area: "infraestructura",
        pasoANivel: null,
        horaSuceso: iso(HORA_DEL_SUCESO),
        norma: "SO-PE-001 V.3.3.3",
      },
    ]);
    // Abrir el expediente con el paso regular y editar el suceso no la repiten.
    await abrirExpediente(usuario, suceso.id, "regular");
    const editado = await pedir(usuario, "PATCH", `/sucesos/${suceso.id}`, {
      version: suceso.version,
      clima: "Lluvia",
    });
    expect(editado.statusCode, editado.body).toBe(200);
    expect((await ordenes(suceso.id)).map((o) => o.orden)).toEqual(["relevamiento"]);

    const situacion = await pedir(usuario, "GET", `/sucesos/${suceso.id}/paso-a-nivel`);
    expect(situacion.statusCode, situacion.body).toBe(200);
    expect(situacion.json()).toEqual({
      sucesoId: suceso.id,
      pasoANivel: "regular",
      ordenes: [
        {
          id: expect.stringMatching(/^ord_/),
          orden: "relevamiento",
          area: "infraestructura",
          norma: "SO-PE-001 V.3.3.3",
          descripcion: expect.stringContaining("Relevar"),
          emitidaEn: expect.any(String),
        },
      ],
      cierre: null,
    });
  });

  it("REQ-SUC-032: en un cruce irregular publica además la orden de cierre, una sola vez", async () => {
    const usuario = concesionarioDe("emp-pan-cierre");
    const suceso = await alta(usuario, enPasoANivel({ categoria: "colision", subtipo: "zona_via" }));
    // Fuera del paso, ninguna orden.
    expect(await ordenes(suceso.id)).toEqual([]);
    const expediente = await abrirExpediente(usuario, suceso.id, "cruce_irregular");
    expect((await ordenes(suceso.id)).map((o) => [o.orden, o.area, o.pasoANivel])).toEqual([
      ["relevamiento", "infraestructura", "cruce_irregular"],
      ["cierre", "via_y_obras", "cruce_irregular"],
    ]);
    const editado = await pedir(usuario, "PATCH", `/sucesos/${suceso.id}/expediente`, {
      version: expediente.version,
      conDanos: true,
    });
    expect(editado.statusCode, editado.body).toBe(200);
    expect(await ordenes(suceso.id)).toHaveLength(2);
    for (const orden of await ordenes(suceso.id)) {
      expect((await entorno.auditados(`sucesos.orden-de-paso/${orden.ordenId}`)).map((a) => a.accion)).toEqual([
        "emitir",
      ]);
    }
  });

  it("REQ-SUC-032: un incidente en un cruce no autorizado no abre ninguna orden", async () => {
    const usuario = concesionarioDe("emp-pan-incidente");
    const suceso = await alta(
      usuario,
      enPasoANivel({
        clase: "incidente",
        categoria: "incidencia",
        subtipo: "cruce_no_autorizado",
        gravedad: "incidente",
      }),
    );
    await abrirExpediente(usuario, suceso.id, "cruce_irregular");
    expect(await ordenes(suceso.id)).toEqual([]);
  });

  it("REQ-SUC-032: el expediente no se presenta sin el relevamiento adjunto", async () => {
    const usuario = concesionarioDe("emp-pan-presentar");
    const suceso = await alta(usuario);
    const expediente = await abrirExpediente(usuario, suceso.id, "regular");
    await documento(usuario, suceso.id, "informe_tercero", { testigos: "x" });
    await documento(usuario, suceso.id, "denuncia", { comisaria: "1ra", fecha: "2027-07-06", numero: "123" });
    const sinRelevamiento = await pedir(usuario, "POST", `/sucesos/${suceso.id}/expediente/presentar`, {
      version: expediente.version,
    });
    expect(sinRelevamiento.statusCode).toBe(422);
    expect(sinRelevamiento.json().errores.map((e: { campo: string }) => e.campo)).toContain("relevamiento");
    await documento(usuario, suceso.id, "relevamiento");
    const leido = (await pedir(usuario, "GET", `/sucesos/${suceso.id}/expediente`)).json();
    expect(leido.faltantes.map((f: { tipo: string }) => f.tipo)).not.toContain("relevamiento");
  });
});

describe("cierre del cruce irregular", () => {
  it("REQ-SUC-032: el cierre exige la constancia de escribano y publica sucesos.cruce-irregular-cerrado con ramal, km, fecha y PaN", async () => {
    const usuario = concesionarioDe("emp-pan-cruce");
    const suceso = await enCruceIrregular(usuario);

    const sinConstancia = await cerrar(usuario, suceso.id);
    expect(sinConstancia.statusCode).toBe(422);
    expect(sinConstancia.json()).toMatchObject({ codigo: "constancia-faltante" });
    expect(sinConstancia.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["constancia_escribano"]);

    // La constancia sin el escribano está incompleta.
    await documento(usuario, suceso.id, "constancia_escribano");
    expect((await cerrar(usuario, suceso.id)).statusCode).toBe(422);
    const constancia = await documento(usuario, suceso.id, "constancia_escribano", { escribano: "Reg. 1234" });

    const cerrado = await cerrar(usuario, suceso.id, { cruceId: "pan-c3-312" });
    expect(cerrado.statusCode, cerrado.body).toBe(201);
    expect(cerrado.json()).toEqual({
      id: expect.stringMatching(/^cie_/),
      sucesoId: suceso.id,
      cruceId: "pan-c3-312",
      cerradoEn: iso("2027-07-08T09:30:00-03:00"),
      documentoId: constancia.id,
      registradoPor: `usuario:${usuario.id}`,
      registradoEn: expect.any(String),
    });

    expect(await entorno.eventos("sucesos.cruce-irregular-cerrado", "sucesoId", suceso.id)).toEqual([
      {
        sucesoId: suceso.id,
        numero: suceso.numero,
        empresaId: "emp-pan-cruce",
        linea: "belgrano",
        ramal: "c3",
        km: 312.75,
        cruceId: "pan-c3-312",
        cerradoEn: iso("2027-07-08T09:30:00-03:00"),
        actaDeCierre: constancia.id,
      },
    ]);
    expect((await entorno.auditados(`sucesos.cierre-de-cruce/${cerrado.json().id}`)).map((a) => a.accion)).toEqual([
      "crear",
    ]);
    expect((await pedir(usuario, "GET", `/sucesos/${suceso.id}/paso-a-nivel`)).json().cierre).toEqual(cerrado.json());

    // Una sola vez.
    expect((await cerrar(usuario, suceso.id)).statusCode).toBe(409);
  });

  it("REQ-SUC-032: sin referencia al PaN, el evento lleva cruceId null y vale el ramal y km", async () => {
    const usuario = concesionarioDe("emp-pan-sin-pan");
    const suceso = await enCruceIrregular(usuario);
    await documento(usuario, suceso.id, "constancia_escribano", { escribano: "Reg. 99" });
    expect((await cerrar(usuario, suceso.id)).statusCode).toBe(201);
    expect(await entorno.eventos("sucesos.cruce-irregular-cerrado", "sucesoId", suceso.id)).toEqual([
      expect.objectContaining({ cruceId: null, ramal: "c3", km: 312.75 }),
    ]);
  });

  it("REQ-SUC-032: no se cierra un paso a nivel regular, un suceso sin expediente ni con una fecha fuera de rango", async () => {
    const usuario = concesionarioDe("emp-pan-rechazos");
    const sinExpediente = await alta(usuario);
    expect((await cerrar(usuario, sinExpediente.id)).statusCode).toBe(409);

    const regular = await alta(usuario);
    await abrirExpediente(usuario, regular.id, "regular");
    await documento(usuario, regular.id, "constancia_escribano", { escribano: "Reg. 1" });
    const r = await cerrar(usuario, regular.id);
    expect(r.statusCode).toBe(422);
    expect(r.json().codigo).toBe("sin-cruce-irregular");

    const cruce = await enCruceIrregular(usuario);
    await documento(usuario, cruce.id, "constancia_escribano", { escribano: "Reg. 2" });
    for (const cerradoEn of ["2027-07-06T09:00:00-03:00", "2027-07-09T09:00:00-03:00"]) {
      const fuera = await cerrar(usuario, cruce.id, { cerradoEn });
      expect(fuera.statusCode).toBe(422);
      expect(fuera.json().errores).toEqual([{ campo: "cerradoEn", mensaje: expect.any(String) }]);
    }
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from sucesos.cierres_de_cruce_del_suceso
      where suceso_id in (${sinExpediente.id}, ${regular.id}, ${cruce.id})`.execute(entorno.db);
    expect(rows).toEqual([{ n: 0 }]);
  });

  it("REQ-SUC-032: otra empresa y otro ramal reciben 404, y la CNRT lee pero no cierra", async () => {
    const duenio = concesionarioDe("emp-pan-alcance");
    const suceso = await enCruceIrregular(duenio);
    await documento(duenio, suceso.id, "constancia_escribano", { escribano: "Reg. 3" });
    for (const usuario of [concesionarioDe("emp-pan-ajena"), subcontratistaDe("emp-pan-alcance", ["c14"])]) {
      for (const r of [
        await pedir(usuario, "GET", `/sucesos/${suceso.id}/paso-a-nivel`),
        await cerrar(usuario, suceso.id),
      ]) {
        expect(r.statusCode, r.body).toBe(404);
      }
    }
    expect((await pedir(CNRT, "GET", `/sucesos/${suceso.id}/paso-a-nivel`)).statusCode).toBe(200);
    expect((await cerrar(CNRT, suceso.id)).statusCode).toBe(403);
    expect(await entorno.eventos("sucesos.cruce-irregular-cerrado", "sucesoId", suceso.id)).toEqual([]);
  });
});

describe("cruce del cierre validado contra la red (T1-118)", () => {
  /** Un cruce irregular con su constancia completa, listo para cerrar. */
  async function listoParaCerrar(empresa: string) {
    const usuario = concesionarioDe(empresa);
    const suceso = await enCruceIrregular(usuario);
    await documento(usuario, suceso.id, "constancia_escribano", { escribano: "Reg. 77" });
    return { usuario, suceso };
  }

  async function sinCierre(sucesoId: string) {
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from sucesos.cierres_de_cruce_del_suceso where suceso_id = ${sucesoId}`.execute(
      entorno.db,
    );
    expect(rows).toEqual([{ n: 0 }]);
    expect(await entorno.eventos("sucesos.cruce-irregular-cerrado", "sucesoId", sucesoId)).toEqual([]);
  }

  it("REQ-SUC-032: el PaN vigente de la línea, el ramal y el km del suceso se acepta, consultado a la fecha del cierre", async () => {
    const { usuario, suceso } = await listoParaCerrar("emp-cruce-mismo");
    const antes = entorno.red.consultasDePaso.length;
    const r = await cerrar(usuario, suceso.id, { cruceId: " pan-c3-312 ", cerradoEn: "2027-07-07T22:30:00-03:00" });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().cruceId).toBe("pan-c3-312");
    // La fecha del cierre en Argentina (en UTC ya es el 8), dentro de la transacción del cierre.
    expect(entorno.red.consultasDePaso.slice(antes)).toEqual([
      { id: "pan-c3-312", fecha: "2027-07-07", enTransaccion: true },
    ]);
    expect(await entorno.eventos("sucesos.cruce-irregular-cerrado", "sucesoId", suceso.id)).toEqual([
      expect.objectContaining({ cruceId: "pan-c3-312", ramal: "c3", km: 312.75 }),
    ]);
  });

  it("REQ-SUC-032: sin la consulta de PaN por id en el puerto, el cierre con cruce responde 503 y no publica", async () => {
    const { usuario, suceso } = await listoParaCerrar("emp-cruce-sin-consulta");
    const consulta = entorno.red.pasoANivel;
    delete entorno.red.pasoANivel;
    try {
      const r = await cerrar(usuario, suceso.id, { cruceId: "pan-c3-312" });
      expect(r.statusCode, r.body).toBe(503);
      expect(r.json().codigo).toBe("red-no-disponible");
    } finally {
      entorno.red.pasoANivel = consulta;
    }
    await sinCierre(suceso.id);
  });

  for (const [caso, cruceId, codigo] of [
    ["otro PaN del ramal en otro km", "pan-c3-400", "cruce-en-otro-km"],
    ["un PaN vigente de otro ramal con el mismo km", "pan-c14-312", "cruce-de-otro-ramal"],
    ["un PaN vigente de otra línea con el mismo km", "pan-sm-312", "cruce-de-otro-ramal"],
    ["un PaN inexistente", "pan-que-no-existe", "cruce-inexistente"],
    ["un PaN dado de baja", "pan-c3-baja", "cruce-dado-de-baja"],
  ] as const) {
    it(`REQ-SUC-032: con ${caso}, el cierre responde 422 ${codigo} y no se registra ni se publica`, async () => {
      const { usuario, suceso } = await listoParaCerrar(`emp-${cruceId}`);
      const r = await cerrar(usuario, suceso.id, { cruceId });
      expect(r.statusCode, r.body).toBe(422);
      expect(r.json()).toMatchObject({ codigo, errores: [{ campo: "cruceId", mensaje: expect.any(String) }] });
      await sinCierre(suceso.id);
      // Corregido el cruce, el cierre se acepta.
      expect((await cerrar(usuario, suceso.id, { cruceId: "pan-c3-312" })).statusCode).toBe(201);
    });
  }

  it("REQ-SUC-032: un PaN dado de baja de otra línea y ramal responde 422 cruce-de-otro-ramal sin mostrar sus datos", async () => {
    const { usuario, suceso } = await listoParaCerrar("emp-cruce-ajeno-baja");
    const r = await cerrar(usuario, suceso.id, { cruceId: "pan-sm-m7-287" });
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json()).toMatchObject({ codigo: "cruce-de-otro-ramal", errores: [{ campo: "cruceId" }] });
    // Sin `instance` ni `traceId`, que llevan el id del suceso y de la petición (un uuid puede tener esos dígitos).
    const { instance: _i, traceId: _t, ...cuerpo } = r.json();
    const texto = JSON.stringify(cuerpo);
    expect(texto).not.toContain("san_martin");
    expect(texto).not.toContain("m7");
    expect(texto).not.toContain("287");
    await sinCierre(suceso.id);
  });

  it("REQ-SUC-032: el 422 de un PaN del ramal en otro km no muestra su km", async () => {
    const { usuario, suceso } = await listoParaCerrar("emp-cruce-otro-km-sin-dato");
    const r = await cerrar(usuario, suceso.id, { cruceId: "pan-c3-400" });
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().codigo).toBe("cruce-en-otro-km");
    const { instance: _i, traceId: _t, ...cuerpo } = r.json();
    expect(JSON.stringify(cuerpo)).not.toContain("400");
    await sinCierre(suceso.id);
  });
});

describe("contrato publicado", () => {
  it("las rutas del paso a nivel tienen su esquema, sus errores RFC 9457 y su permiso en el OpenAPI", async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, Record<string, unknown>>>;
    };
    for (const [ruta, metodo] of [
      ["/sucesos/{id}/paso-a-nivel", "get"],
      ["/sucesos/{id}/paso-a-nivel/cierre", "post"],
    ] as const) {
      const operacion = documento.paths[ruta]?.[metodo] as { responses: Record<string, unknown>; summary: string };
      expect(operacion, `${metodo} ${ruta}`).toBeDefined();
      expect(operacion.summary).toBeTruthy();
      expect(Object.keys(operacion.responses)).toEqual(expect.arrayContaining(["400", "401", "403", "404"]));
    }
  });
});
