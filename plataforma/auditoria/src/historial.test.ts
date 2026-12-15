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

/** Los campos de un registro del historial, ordenados: los que salen y los que no. */
const campos = (registro: object | undefined) => Object.keys(registro ?? {}).sort();
/**
 * Los campos de todo registro del historial, depurado o no: sin `huella` ni `huellaAnterior` (revisión de la PR #214,
 * decidido por delegación de Lorenzo el 2026-12-02). La integridad de la cadena se acredita aparte (T1-212).
 */
const CAMPOS_DEL_REGISTRO = ["secuencia", "registradoEn", "actor", "accion", "recurso", "antes", "despues"].sort();

/** Un registro de la cadena como lo devuelve el historial: sin sus huellas. */
const sinHuellas = (registro: RegistroDeAuditoria | undefined) => {
  if (!registro) throw new Error("falta el registro");
  const { huella: _huella, huellaAnterior: _huellaAnterior, ...resto } = registro;
  return resto;
};

/** Un hash SHA-256 en hexadecimal: no puede salir ninguno en el historial. */
const HASH = /^[0-9a-f]{64}$/i;

/** Los textos con forma de hash en `valor`, recorriéndolo entero (todos los campos, en cualquier nivel). */
function hashesEn(valor: unknown, ruta = "$"): string[] {
  if (typeof valor === "string") return HASH.test(valor) ? [ruta] : [];
  if (Array.isArray(valor)) return valor.flatMap((item, i) => hashesEn(item, `${ruta}[${i}]`));
  if (typeof valor === "object" && valor !== null && !(valor instanceof Date)) {
    return Object.entries(valor).flatMap(([clave, item]) => [
      ...(HASH.test(clave) ? [`${ruta} (clave)`] : []),
      ...hashesEn(item, `${ruta}.${clave}`),
    ]);
  }
  return [];
}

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
  it("REQ-PLA-003: devuelve solo los registros de los recursos pedidos, en el orden de la cadena y con su contenido, sin huellas, como crm_app", async () => {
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
    });
    for (const registro of pagina.registros) expect(campos(registro)).toEqual(CAMPOS_DEL_REGISTRO);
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
      // Ninguna huella sale (revisión de la PR #214): son SHA-256 sin sal sobre un contenido que sale casi entero, y
      // la del registro siguiente encadena la del depurado, así que con cualquiera de ellas un motivo previsible se
      // confirmaría por fuerza bruta. `comprobarRegistro` no sirve para que una autoridad verifique la cadena: SÍ
      // expone el contenido (con motivo, solicitante y huella), es de uso interno y no se audita; la verificación
      // para terceros (solo el estado) es T1-212.
      expect(campos(exportacion)).toEqual([...CAMPOS_DEL_REGISTRO, "depurado"].sort());
      const siguiente = pagina.registros.find((r) => r.secuencia === (exportacion?.secuencia ?? 0) + 1);
      expect(campos(siguiente)).toEqual(CAMPOS_DEL_REGISTRO);
      expect(siguiente).not.toHaveProperty("huella");
      expect(JSON.stringify(pagina)).not.toContain(registros[7]?.huella ?? "falta el registro 8");
      expect(JSON.stringify(pagina)).not.toContain(registros[8]?.huella ?? "falta el registro 9");
      expect(JSON.stringify(pagina)).not.toContain("Nota JST");
      expect(JSON.stringify(pagina)).not.toContain("jst.example");
      // Los demás registros salen completos.
      expect(pagina.registros.filter((r) => r.depurado)).toHaveLength(1);
    }
  });

  it("REQ-PLA-003: la exportación de la misma autoridad sale completa, con su motivo", async () => {
    const pagina = await historialDeSucesos(base.db, pedido({ recursos: [S1], autoridad: " JST " }));
    const exportacion = pagina.registros.find((r) => r.accion === "exportar");
    expect(exportacion).toEqual(sinHuellas(registros[7]));
    expect(exportacion?.depurado).toBeUndefined();
    // Completa, pero sin huellas: tampoco las del registro siguiente.
    expect(campos(pagina.registros.find((r) => r.secuencia === 9))).toEqual(CAMPOS_DEL_REGISTRO);
  });

  it("REQ-PLA-003: el registro que sigue a uno depurado sale sin huellas aunque venga en otra página o de otro recurso", async () => {
    // El depurado (8) cierra la primera página; el 9 viene en la segunda y no tiene que delatar su huella ni la suya,
    // que la encadena.
    const primera = await historialDeSucesos(base.db, pedido({ recursos: [S1], limite: 3 }));
    expect(secuencias(primera)).toEqual([1, 6, 8]);
    const segunda = await historialDeSucesos(
      base.db,
      pedido({ recursos: [S1], limite: 3, despuesDe: primera.siguiente ?? 0 }),
    );
    expect(secuencias(segunda)).toEqual([9]);
    expect(campos(segunda.registros[0])).toEqual(CAMPOS_DEL_REGISTRO);
    expect(segunda.registros[0]).not.toHaveProperty("huella");

    // Un depurado de otro recurso (no pedido): el que lo sigue en la cadena tampoco lleva su huella.
    const depurado = await registrar("sucesos.suceso/S-3", {
      autoridad: "JST",
      motivo: "Oficio 13/2026",
      formato: "pdf",
    });
    const despues = await registrar("sucesos.suceso/S-2", { estado: "cerrado" });
    const deS2 = await historialDeSucesos(base.db, pedido({ recursos: [S2], despuesDe: depurado.secuencia - 1 }));
    expect(deS2.registros.map((r) => r.secuencia)).toEqual([despues.secuencia]);
    expect(campos(deS2.registros[0])).toEqual(CAMPOS_DEL_REGISTRO);
    expect(JSON.stringify(deS2)).not.toContain(depurado.huella);
    expect(JSON.stringify(deS2)).not.toContain(despues.huella);
    // Para la misma autoridad tampoco salen huellas.
    const paraJst = await historialDeSucesos(
      base.db,
      pedido({ recursos: [S2], autoridad: "JST", despuesDe: depurado.secuencia - 1 }),
    );
    expect(campos(paraJst.registros[0])).toEqual(CAMPOS_DEL_REGISTRO);
  });

  it("REQ-PLA-003: ninguna salida del historial trae un hash (64 caracteres hex) en ningún campo ni nivel", async () => {
    // Con cualquier huella a la vista, un motivo depurado se confirma por fuerza bruta a través de la cadena (la de
    // N+1 encadena la de N; también vía N+2 y entre páginas): no sale ninguna (revisión de la PR #214).
    expect(hashesEn({ a: [{ b: "a".repeat(64) }] })).toEqual(["$.a[0].b"]);
    const recursos = [...TODOS, { ...S1, id: "S-10" }];
    for (const autoridad of ["JST", " JST ", "CNRT", undefined]) {
      for (const limite of [1, 2, 3, LIMITES_DEL_HISTORIAL.registros]) {
        for (const tipo of ["suceso", "documento"]) {
          let despuesDe: number | undefined;
          do {
            const pagina = await historialDeSucesos(base.db, pedido({ tipo, recursos, autoridad, limite, despuesDe }));
            expect(hashesEn(pagina), `${String(autoridad)} ${limite} ${tipo} ${String(despuesDe)}`).toEqual([]);
            despuesDe = pagina.siguiente ?? undefined;
          } while (despuesDe !== undefined);
        }
      }
    }
    // Y como crm_app, en una sola página.
    expect(hashesEn(await historialDeSucesos(base.dbApp, pedido({ recursos })))).toEqual([]);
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

describe("historialDelModulo con acciones", () => {
  // Recursos propios de este bloque: no cambian lo que ven los tests de arriba (ningún test existente cambia).
  const A1: RecursoDelHistorial = { id: "A-1", empresa: "via-norte", ramal: "C" };
  const A2: RecursoDelHistorial = { id: "A-2", empresa: "via-norte", ramal: "C3" };
  const A3: RecursoDelHistorial = { id: "A-3", empresa: "via-sur", ramal: "C" };
  const ENCADENADAS = ["cargar-acta", "comunicar-huella"] as const;
  /** Secuencias de A-1 con una acción encadenada, en el orden de la cadena. */
  const pedidas: number[] = [];
  const deA1: number[] = [];

  beforeAll(async () => {
    const acciones = [
      "crear",
      "cargar-acta",
      "verificar",
      "verificar",
      "verificar",
      "comunicar-huella",
      "verificar",
      "verificar",
      "verificar",
      "cargar-acta",
      "verificar",
    ];
    for (const accion of acciones) {
      const registro = await registrar("sucesos.suceso/A-1", { paso: accion }, accion);
      deA1.push(registro.secuencia);
      if ((ENCADENADAS as readonly string[]).includes(accion)) pedidas.push(registro.secuencia);
      // Intercalados: la misma acción en otros recursos, tipos y módulos.
      if (accion === "cargar-acta") {
        await registrar("sucesos.suceso/A-2", { paso: accion }, accion);
        await registrar("sucesos.suceso/A-3", { paso: accion }, accion);
        await registrar("sucesos.documento/A-1", { paso: accion }, accion);
        await registrar("bienes.inventario/A-1", { paso: accion }, accion);
      }
    }
  });

  const deA = (cambios: Partial<PedidoDeHistorial> = {}) =>
    pedido({ recursos: [A1, A2, A3], ramales: ["C"], acciones: ENCADENADAS, ...cambios });

  it("REQ-PLA-003: con acciones sale solo lo pedido, en el orden de la cadena; sin ellas, todo", async () => {
    const pagina = await historialDeSucesos(base.dbApp, deA());
    expect(pagina.registros.map((r) => r.accion)).toEqual(["cargar-acta", "comunicar-huella", "cargar-acta"]);
    expect(secuencias(pagina)).toEqual(pedidas);
    expect(pagina.siguiente).toBeNull();
    for (const registro of pagina.registros) expect(campos(registro)).toEqual(CAMPOS_DEL_REGISTRO);

    const todo = await historialDeSucesos(base.db, deA({ acciones: undefined }));
    expect(secuencias(todo)).toEqual(deA1);
  });

  it("REQ-PLA-003: la página, el límite y el siguiente cuentan solo los registros que pasan el filtro", async () => {
    const primera = await historialDeSucesos(base.db, deA({ limite: 2 }));
    expect(secuencias(primera)).toEqual(pedidas.slice(0, 2));
    expect(primera.siguiente).toBe(pedidas[1]);
    const segunda = await historialDeSucesos(base.db, deA({ limite: 2, despuesDe: primera.siguiente ?? 0 }));
    expect(secuencias(segunda)).toEqual(pedidas.slice(2));
    expect(segunda.siguiente).toBeNull();

    const solo = await historialDeSucesos(base.db, deA({ limite: 1, acciones: ["comunicar-huella"] }));
    expect(secuencias(solo)).toEqual([pedidas[1]]);
    expect(solo.siguiente).toBeNull();
  });

  it("REQ-PLA-003: el filtro no saca registros de otra empresa ni de otro ramal (contrato 7.2.10.2) ni de otro tipo o módulo", async () => {
    const pagina = await historialDeSucesos(base.db, deA({ acciones: ["cargar-acta"] }));
    expect(new Set(pagina.registros.map((r) => r.recurso))).toEqual(new Set(["sucesos.suceso/A-1"]));
    const enC3 = await historialDeSucesos(base.db, deA({ ramales: ["C3"], acciones: ["cargar-acta"] }));
    expect(enC3.registros.map((r) => r.recurso)).toEqual(["sucesos.suceso/A-2", "sucesos.suceso/A-2"]);
    const deViaSur = await historialDeSucesos(base.db, deA({ empresa: "via-sur", acciones: ["cargar-acta"] }));
    expect(deViaSur.registros.map((r) => r.recurso)).toEqual(["sucesos.suceso/A-3", "sucesos.suceso/A-3"]);
    const documentos = await historialDeSucesos(base.db, deA({ tipo: "documento", acciones: ["cargar-acta"] }));
    expect(documentos.registros.map((r) => r.recurso)).toEqual(["sucesos.documento/A-1", "sucesos.documento/A-1"]);
    const deOtroModulo = await rechazo(historialDeSucesos(base.db, deA({ tipo: "bienes.inventario" })));
    expect((deOtroModulo as ErrorDeDominio).codigo).toBe("prohibido");
  });

  it("REQ-PLA-003: acciones vacías, con una acción vacía o de otro formato, o más largas que el tope, se rechazan sin leer la base", async () => {
    // Una conexión cerrada: si la función leyera, fallaría por la conexión y no por el pedido.
    const cerrada: Kysely<unknown> = crearDb(crearPool({ url: base.urlApp }));
    await cerrada.destroy();
    const demasiadas = Array.from({ length: LIMITES_DEL_HISTORIAL.acciones + 1 }, (_, i) => `accion-${i}`);
    for (const acciones of [
      [],
      [""],
      ["  "],
      ["cargar-acta", ""],
      ["Cargar-Acta"],
      ["cargar acta"],
      ["cargar-acta%"],
      ["a".repeat(LIMITES_DEL_HISTORIAL.accion + 1)],
      [7],
      "cargar-acta",
      demasiadas,
    ]) {
      const error = await rechazo(historialDeSucesos(cerrada, deA({ acciones: acciones as unknown as string[] })));
      expect(error, JSON.stringify(acciones).slice(0, 80)).toBeInstanceOf(ErrorDeDominio);
      expect((error as ErrorDeDominio).codigo).toBe("historial-invalido");
      expect((error as ErrorDeDominio).estado).toBe(422);
    }
    // El tope justo pasa la validación (y lee).
    const enElTope = demasiadas.slice(0, LIMITES_DEL_HISTORIAL.acciones);
    expect((await historialDeSucesos(base.db, deA({ acciones: enElTope }))).registros).toEqual([]);
  });

  it("REQ-PLA-003: con acciones, el registro que sigue a uno depurado sale sin huellas aunque el depurado no pase el filtro (Ley 25.326, art. 4 y 5)", async () => {
    const depurado = await registrar(
      "sucesos.suceso/A-1",
      { autoridad: "JST", motivo: "Oficio 14/2026", solicitante: { nombre: "Perito" }, formato: "pdf" },
      "exportar",
    );
    const siguiente = await registrar("sucesos.suceso/A-1", { paso: "cargar-acta" }, "cargar-acta");
    for (const autoridad of ["CNRT", "JST", undefined]) {
      const pagina = await historialDeSucesos(
        base.db,
        deA({ autoridad, acciones: ["cargar-acta"], despuesDe: depurado.secuencia - 1 }),
      );
      expect(secuencias(pagina), String(autoridad)).toEqual([siguiente.secuencia]);
      expect(campos(pagina.registros[0])).toEqual(CAMPOS_DEL_REGISTRO);
      expect(hashesEn(pagina)).toEqual([]);
      expect(JSON.stringify(pagina)).not.toContain(depurado.huella);
      expect(JSON.stringify(pagina)).not.toContain(siguiente.huella);
      expect(JSON.stringify(pagina)).not.toContain("Oficio 14/2026");
    }
    // Pedido con la acción del depurado, para otra autoridad: sale depurado.
    const exportaciones = await historialDeSucesos(
      base.db,
      deA({ autoridad: "CNRT", acciones: ["exportar"], despuesDe: depurado.secuencia - 1 }),
    );
    expect(exportaciones.registros).toHaveLength(1);
    expect(exportaciones.registros[0]?.depurado).toBe(true);
    expect(exportaciones.registros[0]?.despues).toEqual({ autoridad: "JST", formato: "pdf" });
  });
});
