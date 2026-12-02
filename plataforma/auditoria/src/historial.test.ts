import { fileURLToPath } from "node:url";
import { crearDb, crearPool, enTransaccion, type Kysely } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { ErrorDeDominio } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  auditar,
  historialDelModulo,
  LIMITES_DEL_HISTORIAL,
  type PedidoDeHistorial,
  type RecursoDelHistorial,
  type RegistroDeAuditoria,
} from "./index.ts";

const carpeta = fileURLToPath(new URL("../db/migraciones", import.meta.url));
let base: BaseDePrueba;

// Dos empresas y dos ramales: lo que el módulo sabe de cada recurso después de su `exigir` (contrato 7.2.10.2).
const S1: RecursoDelHistorial = { id: "S-1", empresa: "via-norte", ramal: "C" };
const S2: RecursoDelHistorial = { id: "S-2", empresa: "via-norte", ramal: "C3" };
const S3: RecursoDelHistorial = { id: "S-3", empresa: "via-sur", ramal: "C" };
const TODOS = [S1, S2, S3];

const historialDeSucesos = historialDelModulo("sucesos");
let registros: RegistroDeAuditoria[] = [];

const registrar = (recurso: string, despues: unknown, accion = "modificar") =>
  auditar(base.db, { actor: "usuario:ana", accion, recurso, antes: null, despues });

beforeAll(async () => {
  base = await crearBaseDePrueba();
  await base.migrar([{ esquema: "auditoria", carpeta }]);
  registros = [
    await registrar("sucesos.suceso/S-1", { estado: "abierto" }, "crear"),
    await registrar("sucesos.suceso/S-2", { estado: "abierto" }, "crear"),
    // Mismo id, otro tipo y otro módulo: nunca salen por `sucesos.suceso`.
    await registrar("bienes.bien/S-1", { estado: "alta" }, "crear"),
    await registrar("sucesos.documento/S-1", { titulo: "acta" }, "crear"),
    await registrar("sucesos.suceso/S-3", { estado: "abierto" }, "crear"),
    await registrar("sucesos.suceso/S-1", { estado: "en-analisis" }),
    // Prefijo del id que no es el id: `S-10` no es `S-1`.
    await registrar("sucesos.suceso/S-10", { estado: "abierto" }, "crear"),
    await registrar(
      "sucesos.suceso/S-1",
      {
        autoridad: "JST",
        motivo: "Nota JST 12/2026: investigación del descarrilamiento",
        solicitante: { nombre: "Investigadora a cargo", correo: "investigacion@jst.example" },
        formato: "csv",
      },
      "exportar",
    ),
    await registrar("sucesos.suceso/S-1", { estado: "cerrado" }),
  ];
});

afterAll(async () => {
  await base?.cerrar();
});

const pedido = (cambios: Partial<PedidoDeHistorial> = {}): PedidoDeHistorial => ({
  modulo: "sucesos",
  tipo: "suceso",
  recursos: TODOS,
  empresa: "via-norte",
  ...cambios,
});

const secuencias = (pagina: { registros: { secuencia: number }[] }) => pagina.registros.map((r) => r.secuencia);

/** Lo que lanza `promesa`, o falla si no lanza. */
async function rechazo(promesa: Promise<unknown>): Promise<unknown> {
  try {
    await promesa;
  } catch (error) {
    return error;
  }
  throw new Error("se esperaba un rechazo");
}

describe("historialDelModulo", () => {
  it("REQ-PLA-003: devuelve solo los registros de los recursos pedidos, en el orden de la cadena y con su contenido y huella, como crm_app", async () => {
    const pagina = await historialDeSucesos(base.dbApp, pedido({ recursos: [S1], autoridad: "JST" }));
    expect(secuencias(pagina)).toEqual([1, 6, 8, 9]);
    expect(pagina.siguiente).toBeNull();
    const [primero] = pagina.registros;
    const original = registros[0];
    if (!original) throw new Error("falta el primer registro");
    expect(primero).toEqual({
      secuencia: 1,
      registradoEn: original.registradoEn,
      actor: "usuario:ana",
      accion: "crear",
      recurso: "sucesos.suceso/S-1",
      antes: null,
      despues: { estado: "abierto" },
      huellaAnterior: original.huellaAnterior,
      huella: original.huella,
    });
    expect(pagina.registros.map((r) => r.huella)).toEqual([0, 5, 7, 8].map((i) => registros[i]?.huella));
  });

  it("REQ-PLA-003: el tipo queda atado al módulo que lo pide; lee en la transacción del que llama", async () => {
    const documentos = await historialDeSucesos(base.db, pedido({ tipo: "documento", recursos: [S1] }));
    expect(documentos.registros.map((r) => r.recurso)).toEqual(["sucesos.documento/S-1"]);

    // En la transacción del que llama ve lo que esa transacción escribió; al revertirse, ya no está.
    const revertir = new Error("revertir");
    let visto: number[] = [];
    let nuevo = 0;
    const error = await rechazo(
      enTransaccion(base.db, async (trx) => {
        nuevo = (await auditar(trx, { actor: "usuario:ana", accion: "crear", recurso: "sucesos.documento/S-2" }))
          .secuencia;
        visto = secuencias(await historialDeSucesos(trx, pedido({ tipo: "documento", recursos: [S2] })));
        throw revertir;
      }),
    );
    expect(error).toBe(revertir);
    expect(visto).toEqual([nuevo]);
    expect((await historialDeSucesos(base.db, pedido({ tipo: "documento", recursos: [S2] }))).registros).toEqual([]);
  });

  it("REQ-PLA-003: un tipo con prefijo de otro módulo, o un módulo que no es el del que llama, se rechaza sin leer", async () => {
    // Una conexión cerrada: si la función leyera, fallaría por la conexión y no por el pedido.
    const cerrada: Kysely<unknown> = crearDb(crearPool({ url: base.urlApp }));
    await cerrada.destroy();
    for (const cambios of [
      { tipo: "bienes.bien" },
      { tipo: "bienes/bien" },
      { tipo: "suceso/../bien" },
      { modulo: "bienes", tipo: "bien" },
    ]) {
      const error = await rechazo(historialDeSucesos(cerrada, pedido(cambios)));
      expect(error, JSON.stringify(cambios)).toBeInstanceOf(ErrorDeDominio);
      expect((error as ErrorDeDominio).codigo).toBe("prohibido");
      expect((error as ErrorDeDominio).estado).toBe(403);
    }
    expect(() => historialDelModulo("Sucesos.otro")).toThrow();
  });

  it("REQ-PLA-003: dos empresas y dos ramales: cada una ve solo lo suyo (contrato 7.2.10.2)", async () => {
    const deViaNorte = await historialDeSucesos(base.db, pedido());
    expect(deViaNorte.registros.map((r) => r.recurso)).toEqual([
      "sucesos.suceso/S-1",
      "sucesos.suceso/S-2",
      "sucesos.suceso/S-1",
      "sucesos.suceso/S-1",
      "sucesos.suceso/S-1",
    ]);
    const deViaSur = await historialDeSucesos(base.db, pedido({ empresa: "via-sur" }));
    expect(deViaSur.registros.map((r) => r.recurso)).toEqual(["sucesos.suceso/S-3"]);

    const ramalC = await historialDeSucesos(base.db, pedido({ ramales: ["C"] }));
    expect(new Set(ramalC.registros.map((r) => r.recurso))).toEqual(new Set(["sucesos.suceso/S-1"]));
    const ramalC3 = await historialDeSucesos(base.db, pedido({ ramales: ["C3"] }));
    expect(ramalC3.registros.map((r) => r.recurso)).toEqual(["sucesos.suceso/S-2"]);
    const viaSurEnC3 = await historialDeSucesos(base.db, pedido({ empresa: "via-sur", ramales: ["C3"] }));
    expect(viaSurEnC3.registros).toEqual([]);
    const sinRamales = await historialDeSucesos(base.db, pedido({ ramales: [] }));
    expect(sinRamales.registros).toEqual([]);
  });

  it("REQ-PLA-003: una exportación hecha para otra autoridad sale sin su motivo ni los datos de quien la pidió (Ley 25.326, art. 4 y 5)", async () => {
    for (const autoridad of ["CNRT", undefined]) {
      const pagina = await historialDeSucesos(base.db, pedido({ recursos: [S1], autoridad }));
      const exportacion = pagina.registros.find((r) => r.accion === "exportar");
      expect(exportacion?.despues, String(autoridad)).toEqual({ autoridad: "JST", formato: "csv" });
      expect(exportacion?.depurado).toBe(true);
      // La huella es la de la cadena: quien recibe ve que el registro existe, aunque no lo pueda recalcular.
      expect(exportacion?.huella).toBe(registros[7]?.huella);
      expect(JSON.stringify(pagina)).not.toContain("Nota JST");
      expect(JSON.stringify(pagina)).not.toContain("jst.example");
      // Los demás registros salen completos.
      expect(pagina.registros.filter((r) => r.depurado)).toHaveLength(1);
    }
  });

  it("REQ-PLA-003: la exportación de la misma autoridad sale completa, con su motivo", async () => {
    const pagina = await historialDeSucesos(base.db, pedido({ recursos: [S1], autoridad: " JST " }));
    const exportacion = pagina.registros.find((r) => r.accion === "exportar");
    expect(exportacion).toEqual(registros[7]);
    expect(exportacion?.depurado).toBeUndefined();
  });

  it("REQ-PLA-003: el tope de registros se respeta y se pagina por secuencia", async () => {
    const primera = await historialDeSucesos(base.db, pedido({ recursos: [S1], limite: 2 }));
    expect(secuencias(primera)).toEqual([1, 6]);
    expect(primera.siguiente).toBe(6);
    const segunda = await historialDeSucesos(
      base.db,
      pedido({ recursos: [S1], limite: 2, despuesDe: primera.siguiente ?? 0 }),
    );
    expect(secuencias(segunda)).toEqual([8, 9]);
    expect(segunda.siguiente).toBeNull();

    for (const cambios of [
      { limite: LIMITES_DEL_HISTORIAL.registros + 1 },
      { limite: 0 },
      { limite: 1.5 },
      { despuesDe: -1 },
      { recursos: Array.from({ length: LIMITES_DEL_HISTORIAL.recursos + 1 }, (_, i) => ({ ...S1, id: `S-${i}` })) },
      { recursos: [{ ...S1, id: "" }] },
      { empresa: "" },
      { autoridad: "  " },
    ]) {
      const error = await rechazo(historialDeSucesos(base.db, pedido(cambios)));
      expect(error, JSON.stringify(cambios).slice(0, 80)).toBeInstanceOf(ErrorDeDominio);
      expect((error as ErrorDeDominio).codigo).toBe("historial-invalido");
    }
  });
});
