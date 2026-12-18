// La planilla de costos /04 la firma quien ocupa el cargo de Jefe de UP en la línea y el ramal del suceso (T1-240;
// REQ-SUC-027; SO-PE-001 V.1.6 a V.1.10 y V.3.7; ADR 0013, opción A), contra PostgreSQL real (ADR 0006), con
// `fastify.inject`. Cada escenario usa su propia empresa.
import { sql } from "@crm/db";
import type { CargoOcupado, Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

/** Un vandalismo (con terceros) en Belgrano C3 con los once datos del aviso completos. */
const suceso = {
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-07-06T10:00:00-03:00",
  horaConocimiento: "2027-07-06T10:10:00-03:00",
  clase: "accidente",
  categoria: "otros",
  subtipo: "vandalismo_hurto",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: true,
  interrumpe: false,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Robo de cable de señales" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
};

const costo = {
  area: "infraestructura",
  rubro: "Cable de señales",
  cantidad: 120,
  unidad: "m",
  precioUnitario: "1500.25",
};

const firma = (version: number) => ({
  inicio: "2027-07-06T11:00:00-03:00",
  fin: "2027-07-07T18:00:00-03:00",
  version,
});

/** Un usuario `concesionario` de la empresa que ocupa esos cargos. */
const conCargos = (empresa: string, id: string, cargos: CargoOcupado[]): Usuario => ({
  ...concesionarioDe(empresa),
  id,
  cargos,
});

/** Un daño en un suceso de Belgrano C3 de la empresa, con un costo y un bien cargados (versión 3), listo para firmar. */
async function danoParaFirmar(empresa: string) {
  const editor = concesionarioDe(empresa);
  const { id } = await ok(pedir(editor, "POST", "/sucesos", suceso), 201);
  const dano = await ok(pedir(editor, "POST", `/sucesos/${id}/dano`, { descripcion: "Robo de cable" }), 201);
  const ruta = `/sucesos/danos/${dano.id}`;
  await ok(pedir(editor, "POST", `${ruta}/costos`, costo), 201);
  await ok(pedir(editor, "POST", `${ruta}/bienes`, { tipo: "senalamiento", descripcion: "Señal 14", km: 210.5 }), 201);
  return { editor, sucesoId: id as string, danoId: dano.id as string, ruta };
}

const filaDelDano = async (danoId: string) =>
  (
    await sql<{ firmado_en: Date | null; cargo_ocupado: string | null }>`
      select firmado_en, cargo_ocupado from sucesos.danos_de_terceros where id = ${danoId}`.execute(entorno.db)
  ).rows[0];

describe("firma de la planilla /04 con el cargo de Jefe de UP", () => {
  it("REQ-SUC-027: sin el cargo jefe_up, o con el de otra línea u otro ramal, la firma responde 403 y la planilla sigue sin firmar, sin auditoría ni evento", async () => {
    const empresa = "emp-p04-sin-cargo";
    const { editor, sucesoId, danoId, ruta } = await danoParaFirmar(empresa);
    const sinCargo = editor;
    const otroCargo = conCargos(empresa, "u-p04-via", [{ cargo: "jefe_via_y_obras", linea: "belgrano" }]);
    const otraLinea = conCargos(empresa, "u-p04-sm", [{ cargo: "jefe_up", linea: "san-martin" }]);
    const otroRamal = conCargos(empresa, "u-p04-c14", [{ cargo: "jefe_up", linea: "belgrano", ramal: "c14" }]);
    // Ocupa el cargo en la línea, pero es de otra empresa: no ve el suceso (404, como todo lo que no está en su alcance).
    const otraEmpresa = conCargos("emp-p04-otra", "u-p04-otra", [{ cargo: "jefe_up", linea: "belgrano" }]);

    const auditados = (await entorno.auditados(`sucesos.dano-de-terceros/${danoId}`)).length;
    for (const usuario of [sinCargo, otroCargo, otraLinea, otroRamal]) {
      const r = await pedir(usuario, "POST", `${ruta}/planilla/firma`, firma(3));
      expect(r.statusCode, `${usuario.id}: ${r.body}`).toBe(403);
      expect(r.json().detail, usuario.id).toBe(
        "Jefe de UP lo firma quien ocupa ese cargo en la línea belgrano, el ramal c3; tu usuario no lo ocupa",
      );
    }
    expect((await pedir(otraEmpresa, "POST", `${ruta}/planilla/firma`, firma(3))).statusCode).toBe(404);

    expect(await ok(pedir(editor, "GET", ruta))).toMatchObject({
      version: 3,
      planilla: { firmada: false, firmadoPor: null, cargoOcupado: null },
    });
    expect(await filaDelDano(danoId)).toEqual({ firmado_en: null, cargo_ocupado: null });
    expect(await entorno.auditados(`sucesos.dano-de-terceros/${danoId}`)).toHaveLength(auditados);
    expect(await entorno.eventos("sucesos.planilla-de-costos-firmada", "sucesoId", sucesoId)).toEqual([]);
  });

  it("REQ-SUC-027: el Jefe de UP del ramal, de la línea o de toda la concesión firma, y la fila, la auditoría y la lectura guardan el cargo ocupado más específico", async () => {
    const casos: [string, CargoOcupado[], string][] = [
      // Del más específico al más general: ocupa el cargo en varias ubicaciones y se guarda la del ramal.
      [
        "ramal",
        [
          { cargo: "jefe_up" },
          { cargo: "jefe_up", linea: "belgrano" },
          { cargo: "jefe_up", linea: "belgrano", ramal: "c3" },
        ],
        "jefe_up@belgrano/c3",
      ],
      ["linea", [{ cargo: "jefe_up" }, { cargo: "jefe_up", linea: "belgrano" }], "jefe_up@belgrano"],
      ["concesion", [{ cargo: "jefe_up" }, { cargo: "jefe_up", linea: "san-martin" }], "jefe_up"],
    ];
    for (const [donde, cargos, esperado] of casos) {
      const empresa = `emp-p04-jefe-${donde}`;
      const { sucesoId, danoId, ruta } = await danoParaFirmar(empresa);
      const jefe = conCargos(empresa, `u-p04-jefe-${donde}`, cargos);

      const firmada = await ok(pedir(jefe, "POST", `${ruta}/planilla/firma`, firma(3)));
      expect(firmada.planilla, donde).toEqual({
        firmada: true,
        inicio: iso("2027-07-06T11:00:00-03:00"),
        fin: iso("2027-07-07T18:00:00-03:00"),
        firmadoPor: `usuario:${jefe.id}`,
        cargoOcupado: esperado,
        firmadoEn: iso(HOY),
        huella: expect.stringMatching(/^[0-9a-f]{64}$/),
      });
      expect(await ok(pedir(jefe, "GET", ruta)), donde).toEqual(firmada);
      expect(await filaDelDano(danoId), donde).toEqual({ firmado_en: new Date(HOY), cargo_ocupado: esperado });

      const { rows: auditoria } = await sql<{ actor: string; despues: Record<string, unknown> }>`
        select actor, despues from auditoria.registro
        where recurso = ${`sucesos.dano-de-terceros/${danoId}`} and accion = 'firmar'`.execute(entorno.db);
      expect(auditoria, donde).toHaveLength(1);
      expect(auditoria[0]?.actor, donde).toBe(`usuario:${jefe.id}`);
      expect(auditoria[0]?.despues, donde).toMatchObject({
        cargo: "jefe_up",
        cargoOcupado: esperado,
        firmadoPor: `usuario:${jefe.id}`,
      });

      // El evento para el ERP no cambia (ADR 0012): no lleva el cargo.
      const [evento] = await entorno.eventos("sucesos.planilla-de-costos-firmada", "sucesoId", sucesoId);
      expect(evento, donde).toMatchObject({ danoId, firmadoEn: iso(HOY), huella: firmada.planilla.huella });
      expect(evento, donde).not.toHaveProperty("cargoOcupado");
    }
  });
});

describe("la base exige el cargo de la firma de la planilla /04", () => {
  /** Firma la planilla en la base, a mano, con el cargo que se pase. */
  const firmarEnLaBase = (danoId: string, cargo: string | null) =>
    sql`update sucesos.danos_de_terceros
      set planilla_inicio = now() - interval '1 day', planilla_fin = now(), firmado_por = 'usuario:u-base',
        firmado_en = now(), huella = ${"a".repeat(64)}, cargo_ocupado = ${cargo}
      where id = ${danoId}`.execute(entorno.db);

  it("REQ-SUC-027: la base rechaza una firma sin cargo, un cargo que no es jefe_up, un cargo en una planilla sin firmar y el cambio del cargo de una planilla firmada", async () => {
    const empresa = "emp-p04-base";
    const { danoId } = await danoParaFirmar(empresa);

    // El trigger: la firma (la transición a firmada) exige el cargo.
    await expect(firmarEnLaBase(danoId, null)).rejects.toMatchObject({ code: "23514" });
    // El CHECK de forma: si hay cargo, es jefe_up y la planilla está firmada.
    await expect(firmarEnLaBase(danoId, "jefe_via_y_obras@belgrano")).rejects.toMatchObject({ code: "23514" });
    await expect(firmarEnLaBase(danoId, "jefe_up@belgrano@c3")).rejects.toMatchObject({ code: "23514" });
    await expect(
      sql`update sucesos.danos_de_terceros set cargo_ocupado = 'jefe_up' where id = ${danoId}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "23514" });
    expect(await filaDelDano(danoId)).toEqual({ firmado_en: null, cargo_ocupado: null });

    // Firmada con su cargo, el cargo no cambia (ni se borra).
    await firmarEnLaBase(danoId, "jefe_up@belgrano/c3");
    for (const otro of ["jefe_up", null]) {
      await expect(
        sql`update sucesos.danos_de_terceros set cargo_ocupado = ${otro} where id = ${danoId}`.execute(entorno.db),
      ).rejects.toMatchObject({ code: "42501" });
    }
    expect((await filaDelDano(danoId))?.cargo_ocupado).toBe("jefe_up@belgrano/c3");
  });

  it("REQ-SUC-027: una planilla firmada antes de exigir el cargo (con el cargo nulo) se sigue actualizando: su reconstrucción se inicia y se cierra", async () => {
    const empresa = "emp-p04-vieja";
    const { editor, danoId, ruta } = await danoParaFirmar(empresa);
    // Firmada como antes de T1-240: sin cargo. Con los triggers apagados en una conexión propia, para no tomar un lock
    // de tabla (`alter table … disable trigger`) que frenaría los otros archivos de test.
    const cliente = await entorno.base.pool.connect();
    try {
      await cliente.query("set session_replication_role = replica");
      await cliente.query(
        `update sucesos.danos_de_terceros
          set planilla_inicio = $2, planilla_fin = $3, firmado_por = 'usuario:u-antes', firmado_en = $4,
            huella = $5, version = version + 1
          where id = $1`,
        [danoId, "2027-07-06T11:00:00-03:00", "2027-07-07T18:00:00-03:00", "2027-07-07T19:00:00-03:00", "b".repeat(64)],
      );
    } finally {
      await cliente.query("reset session_replication_role");
      cliente.release();
    }
    expect(await filaDelDano(danoId)).toEqual({
      firmado_en: new Date("2027-07-07T19:00:00-03:00"),
      cargo_ocupado: null,
    });

    const enCurso = await ok(
      pedir(editor, "POST", `${ruta}/reconstruccion`, {
        estado: "en_curso",
        en: "2027-07-07T08:00:00-03:00",
        version: 4,
      }),
    );
    expect(enCurso.planilla).toMatchObject({ firmada: true, cargoOcupado: null });
    const cerrada = await ok(
      pedir(editor, "POST", `${ruta}/reconstruccion`, {
        estado: "cerrada",
        en: "2027-07-08T09:00:00-03:00",
        version: enCurso.version,
      }),
    );
    expect(cerrada.reconstruccion).toEqual({
      estado: "cerrada",
      iniciadaEn: iso("2027-07-07T08:00:00-03:00"),
      cerradaEn: iso("2027-07-08T09:00:00-03:00"),
    });
    expect(await filaDelDano(danoId)).toMatchObject({ cargo_ocupado: null });
  });
});
