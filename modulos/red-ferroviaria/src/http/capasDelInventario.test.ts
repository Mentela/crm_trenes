// Cargar y corregir por HTTP las capas de la vía que congela el Acta de TdP (T1-444), con el rol `crm_app`. HOY es
// 2026-06-15 y lo importado rige desde el 2026-01-01. El caso del acta ya confirmada congela la red y va al final; lo que
// frena la confirmación se prueba en `actaDeTdP.test.ts`.

import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { atributosALaFecha } from "../aplicacion/capas.ts";
import type { SegmentoPublico } from "../aplicacion/capasDelInventario.ts";
import { inventarioDeInicio, registrarActaDeTdP } from "../aplicacion/inventarioDeInicio.ts";
import { crearEntorno, type Entorno, HOY, importacion, RAMALES_DE_URQUIZA, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const SEGMENTOS = `${CARGA}/segmentos-de-capa`;
const RECIBIDA = `${CARGA}/clase-de-via-recibida`;
const CORRIGE = "/red/correcciones/segmentos-de-capa";
const motivo = "Relevamiento de campo, planilla 12";
const fundamento = "Acta de TdP, anexo de vía, fila 3";
const DESDE = "2026-01-01";

const ANEXO_III = importacion(
  "urquiza",
  "urquiza-anexo3.csv",
  [
    "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima",
    "528;1;UC;Concordia – Federal;;231,000;350,000;119,000;20;30;II;ML;III",
    "528;2;UC;Federal – Garupá;;350,000;500,000;150,000;20;15;I;Renovación;IV",
    "528;3;UC;Fuera del ramal;;590,000;600,000;10,000;20;15;I;Mant.;III",
    "",
  ].join("\n"),
);
const ACTIVOS = importacion(
  "urquiza",
  "urquiza-lineales.csv",
  [
    "pagina;fila;ramal;via;km_desde;km_hasta;longitud;division;corredor;categoria;nombre;conservacion;balasto;perfil_riel;durmientes_por_km;toneladas_por_eje",
    "24;1;UC;;231,000;350,000;119,000;5;Troncal;U.(B);Concordia – Federal;Bueno;Piedra;42,18;1.500;20",
    "24;2;UC;;350,000;500,000;150,000;5;Troncal;U.(B);Federal – Santo Tomé;Regular;Piedra;37;1.500;No Informa",
    "24;3;UC;;200,000;231,000;31,000;5;Troncal;U.(B);Fuera del ramal;Regular;Piedra;37;1.500;20",
    "",
  ].join("\n"),
);

let e: Entorno;
const leer = async (fecha: string, capa: string, ramal = "uc"): Promise<SegmentoPublico[]> =>
  (await e.leer(`/red/segmentos-de-capa?ramal=${ramal}&fecha=${fecha}&capa=${capa}`)).segmentos;
const vigente = async (capa: string, km: number, fecha = HOY, ramal = "uc") => {
  const s = (await leer(fecha, capa, ramal)).find((x) => x.kmDesde === km);
  if (!s) throw new Error(`no hay segmento de ${capa} que empiece en el km ${km} el ${fecha}`);
  return s;
};
const alta = (capa: string, kmDesde: number, kmHasta: number, valor: object, mas: object = {}) => ({
  ramal: "u2",
  capa,
  kmDesde,
  kmHasta,
  valor,
  vigenteDesde: DESDE,
  fundamento,
  ...mas,
});
const sinDato = { sinDato: true, texto: "" };

beforeAll(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
});
afterAll(() => e?.cerrar());

describe("importar los listados", () => {
  for (const [ruta, archivo, capas, filas] of [
    ["anexo-iii", ANEXO_III, ["clase", "velocidad", "carga-por-eje", "intervencion"], 2],
    ["activos-lineales", ACTIVOS, ["superestructura"], 2],
  ] as const) {
    it(`REQ-RED-008: ${ruta} se importa con su informe, sin las filas fuera del ramal; repetido no duplica nada`, async () => {
      const antes = await e.asentados();
      const cargada = await e.escribir(`${CARGA}/${ruta}`, archivo);
      expect(cargada.nuevos).toBe(capas.length * filas);
      const rechazadas = cargada.informe.entradas.filter((x: { estado: string }) => x.estado === "rechazada");
      expect(rechazadas).toMatchObject([
        {
          estado: "rechazada",
          motivo: "fuera-de-la-concesion",
          detalle: expect.stringContaining("ningún tramo del ramal uc"),
        },
      ]);
      expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 1 });
      expect(JSON.stringify(cargada)).not.toContain("u-concesionario");
      const primera = await Promise.all(capas.map((capa) => leer(HOY, capa)));
      expect((await e.escribir(`${CARGA}/${ruta}`, archivo)).nuevos).toBe(0);
      expect(await Promise.all(capas.map((capa) => leer(HOY, capa)))).toEqual(primera);
    });
  }

  it("REQ-RED-009: del anexo III salen la actual y la exigida; la recibida queda sin dato", async () => {
    expect((await vigente("clase", 231)).valor).toEqual({ recibida: null, actual: "II", exigida: "III" });
  });
});

describe("POST /red/carga-inicial/segmentos-de-capa", () => {
  it("REQ-RED-008: carga un segmento de cada una de las cuatro capas, con su auditoría y su evento", async () => {
    for (const [capa, valor, queda] of [
      ["clase", { recibida: "II", actual: "II" }, { recibida: "II", actual: "II", exigida: null }],
      ["velocidad", { kmPorHora: 30 }, { kmPorHora: 30 }],
      ["carga-por-eje", { toneladas: 17.5 }, { toneladas: 17.5 }],
      ["superestructura", { balasto: "Ripio" }, expect.objectContaining({ balasto: "Ripio", conservacion: sinDato })],
    ] as const) {
      const antes = await e.asentados();
      const cargado = await e.escribir(SEGMENTOS, alta(capa, 3.35, 10, valor));
      expect(cargado).toMatchObject({ linea: "urquiza", ramal: "u2", capa, via: "unica", vigenteHasta: null });
      expect(cargado.valor).toEqual(queda);
      expect(cargado.cambio).not.toHaveProperty("autor");
      expect(await leer(HOY, capa, "u2")).toEqual([cargado]);
      expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 1 });
      expect((await e.ultimoEvento())?.tipo).toBe("red-ferroviaria.segmento-de-capa-registrado");
    }
  });

  it("REQ-RED-008: rechaza una progresiva fuera del ramal, un segmento encimado y un valor que no se conoce", async () => {
    const antes = await e.asentados();
    const velocidad = { kmPorHora: 30 };
    const fuera = await e.rechazar(422, SEGMENTOS, alta("velocidad", 15, 22.029, velocidad));
    expect(fuera.errores).toMatchObject([{ campo: "kmHasta" }]);
    await e.rechazar(422, SEGMENTOS, alta("velocidad", 3.349, 3.35, velocidad));
    // El ramal rige desde el 2026-01-01.
    await e.rechazar(422, SEGMENTOS, alta("velocidad", 15, 20, velocidad, { vigenteDesde: "2025-12-31" }));
    await e.rechazar(409, SEGMENTOS, alta("velocidad", 9, 12, velocidad));
    await e.rechazar(409, SEGMENTOS, alta("velocidad", 9, 12, velocidad, { via: "ascendente" }));
    for (const [capa, valor] of [
      ["clase", { actual: "V" }],
      ["clase", { actual: "II", otra: "I" }],
      ["clase", { recibida: null, actual: null }],
      ["velocidad", { kmPorHora: 0 }],
      ["velocidad", { kmPorHora: "30" }],
      ["carga-por-eje", { toneladas: -1 }],
      ["superestructura", { fijaciones: "Clavo" }],
    ] as const) {
      await e.rechazar(422, SEGMENTOS, alta(capa, 12, 15, valor));
    }
    await e.rechazar(400, SEGMENTOS, alta("intervencion", 12, 15, { intervencion: "mantener" }));
    await e.rechazar(400, SEGMENTOS, alta("velocidad", 12, 15, {}));
    await e.rechazar(404, SEGMENTOS, alta("velocidad", 12, 15, velocidad, { ramal: "zz" }));
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-009: la exigida pide el acto de la AC, y la recibida, su fundamento aunque haya acto", async () => {
    await e.rechazar(422, SEGMENTOS, alta("clase", 10, 12, { actual: "II", exigida: "III" }));
    const acto = { acto: "Resolución AC 3/2026", actoFecha: "2026-01-01" };
    const sinFundamento = { ...acto, fundamento: undefined };
    await e.rechazar(422, SEGMENTOS, alta("clase", 10, 12, { recibida: "II" }, sinFundamento));
    const cargado = await e.escribir(SEGMENTOS, alta("clase", 10, 12, { actual: "II", exigida: "III" }, acto));
    expect(cargado.valor).toEqual({ recibida: null, actual: "II", exigida: "III" });
  });
});

describe("POST /red/carga-inicial/clase-de-via-recibida", () => {
  it("REQ-RED-009: se carga aparte, con su fundamento y desde el principio, sin tocar la actual ni la exigida", async () => {
    const { versionId, segmentoId } = await vigente("clase", 231);
    for (const mal of [{}, { fundamento: "" }, { fundamento: "  " }, { fundamento: null }]) {
      await e.rechazar(422, RECIBIDA, { versionId, recibida: "II", ...mal });
    }
    await e.rechazar(400, RECIBIDA, { versionId, recibida: "V", fundamento });
    await e.rechazar(404, RECIBIDA, { versionId: "999999", recibida: "II", fundamento });
    await e.rechazar(422, RECIBIDA, {
      versionId: (await vigente("velocidad", 231)).versionId,
      recibida: "II",
      fundamento,
    });
    const cargada = await e.escribir(RECIBIDA, { versionId, recibida: "II", fundamento });
    expect(cargada).toMatchObject({
      segmentoId,
      caso: "mal-cargado",
      corregidos: [{ campo: "valor/recibida", anterior: null, valor: "II", vigenteDesde: DESDE, vigenteHasta: null }],
      motivo: fundamento,
    });
    const ahora = await vigente("clase", 231, DESDE);
    expect(ahora.valor).toEqual({ recibida: "II", actual: "II", exigida: "III" });
    expect(ahora.cambio.fundamento).toBe(fundamento);
    // Sigue saliendo de la fila del anexo III.
    expect(ahora.origen).toMatchObject({ fila: 1 });
    expect((await e.auditoriaDe(`red-ferroviaria.segmento-de-capa/${segmentoId}`)).at(-1)?.accion).toBe(
      "cargar-clase-de-via-recibida",
    );
    await e.rechazar(409, RECIBIDA, { versionId: ahora.versionId, recibida: "I", fundamento });
  });

  it("REQ-RED-004: importar otra vez el anexo III no pisa la recibida ni una corrección", async () => {
    const antes = await leer(HOY, "clase");
    expect((await e.escribir(`${CARGA}/anexo-iii`, ANEXO_III)).nuevos).toBe(0);
    expect(await leer(HOY, "clase")).toEqual(antes);
  });
});

describe("POST /red/correcciones/segmentos-de-capa", () => {
  it("REQ-RED-033: lo mal cargado se corrige desde el principio, con su auditoría y su evento, y no se borra", async () => {
    const mala = await vigente("velocidad", 231);
    const antes = await e.asentados();
    // Sube, así que además del motivo lleva el acto que respalda el valor correcto (anexo IV 5.2).
    const acto = { acto: "Nota AC 9/2026", actoFecha: "2026-01-01" };
    const pedido = { versionId: mala.versionId, caso: "mal-cargado", valor: { kmPorHora: 35 }, motivo };
    expect((await e.rechazar(422, CORRIGE, pedido)).errores).toMatchObject([{ campo: "acto" }]);
    const corregida = await e.escribir(CORRIGE, { ...pedido, ...acto });
    const { versiones, ...datos } = corregida;
    expect(datos).toEqual({
      segmentoId: mala.segmentoId,
      linea: "urquiza",
      ramal: "uc",
      capa: "velocidad",
      caso: "mal-cargado",
      corregidos: [{ campo: "valor/kmPorHora", anterior: 30, valor: 35, vigenteDesde: DESDE, vigenteHasta: null }],
      ...acto,
      motivo,
    });
    expect((await vigente("velocidad", 231, DESDE)).valor).toEqual({ kmPorHora: 35 });
    expect(versiones).toEqual([await vigente("velocidad", 231)]);
    expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 1 });
    // Es el fundamento del RTV: lo recibe quien corrige, y el evento, que va a otros módulos, no lo lleva (T2-01).
    const publicado = { ...datos, motivo: "[reservado]" };
    expect(await e.ultimoEvento()).toEqual({ tipo: "red-ferroviaria.segmento-de-capa-corregido", datos: publicado });
    expect((await e.auditoriaDe(`red-ferroviaria.segmento-de-capa/${mala.segmentoId}`)).at(-1)).toMatchObject({
      actor: "usuario:u-concesionario",
      accion: "corregir-segmento-de-capa",
      antes: { versiones: [{ valor: { kmPorHora: 30 } }] },
      despues: datos,
    });
    const { rows } = await e.base.pool.query(
      "select valor, reemplazada_por from red_ferroviaria.segmentos_de_capa where id = $1",
      [mala.versionId],
    );
    expect(rows).toEqual([{ valor: { kmPorHora: 30 }, reemplazada_por: expect.any(String) }]);
    // Quien había leído la versión equivocada no pisa la corrección.
    const vieja = { versionId: mala.versionId, caso: "mal-cargado", valor: { kmPorHora: 40 }, motivo };
    expect((await e.rechazar(409, CORRIGE, vieja)).codigo).toBe("segmento-concurrente");
  });

  it("REQ-RED-033: lo que cambió tal día rige desde ese día; a cada fecha se lee lo que regía, en las cuatro capas", async () => {
    for (const [capa, valor] of [
      ["clase", { actual: "I" }],
      ["velocidad", { kmPorHora: 20 }],
      ["carga-por-eje", { toneladas: 17 }],
      ["superestructura", { conservacion: "Malo" }],
    ] as const) {
      const antes = await vigente(capa, 231);
      const pedido = { versionId: antes.versionId, caso: "cambio", vigenteDesde: "2026-05-01", valor, motivo };
      const { versiones } = await e.escribir(CORRIGE, pedido);
      expect(versiones, capa).toHaveLength(2);
      expect((await vigente(capa, 231, "2026-04-30")).valor, capa).toEqual(antes.valor);
      expect((await vigente(capa, 231, "2026-05-01")).valor, capa).toEqual({ ...antes.valor, ...valor });
      await e.rechazar(409, CORRIGE, pedido);
    }
    // Los demás lectores del mismo dato también dan el de cada fecha.
    for (const [fecha, kmPorHora] of [
      ["2026-04-30", 35],
      ["2026-05-01", 20],
    ] as const) {
      const atributos = await atributosALaFecha(e.base.db, { ramal: "uc", km: 240, fecha });
      expect(JSON.stringify(atributos)).toContain(`"kmPorHora":${kmPorHora}`);
    }
  });

  it("REQ-RED-009: con la clase actual ya cambiada, la recibida mal cargada se corrige en las dos versiones", async () => {
    const { versionId } = await vigente("clase", 231);
    await e.escribir(CORRIGE, { versionId, caso: "mal-cargado", valor: { recibida: "III" }, motivo });
    expect((await vigente("clase", 231, "2026-04-30")).valor).toEqual({
      recibida: "III",
      actual: "II",
      exigida: "III",
    });
    expect((await vigente("clase", 231)).valor).toEqual({ recibida: "III", actual: "I", exigida: "III" });
  });

  it("REQ-RED-009: la exigida no se corrige sin el acto de la AC, y la recibida no «cambia» (422)", async () => {
    const { versionId } = await vigente("clase", 350);
    const pedido = { versionId, caso: "mal-cargado", valor: { exigida: "III" }, motivo };
    expect((await e.rechazar(422, CORRIGE, pedido)).errores).toEqual([
      { campo: "acto", mensaje: "La clase exigida no cambia sin un acto de la AC" },
    ]);
    await e.rechazar(422, CORRIGE, { ...pedido, acto: "Resolución AC 4/2026" });
    const cambia = { versionId, caso: "cambio", vigenteDesde: "2026-05-01", motivo };
    await e.rechazar(422, CORRIGE, { ...cambia, valor: { exigida: "III" } });
    await e.rechazar(422, CORRIGE, { ...cambia, valor: { recibida: "III" } });
    expect((await vigente("clase", 350)).versionId).toBe(versionId);
    const acto = { acto: "Resolución AC 4/2026", actoFecha: "2026-01-01" };
    expect(await e.escribir(CORRIGE, { ...pedido, ...acto })).toMatchObject(acto);
    expect((await vigente("clase", 350)).valor).toEqual({ recibida: null, actual: "I", exigida: "III" });
  });

  it("REQ-RED-010: subir la velocidad o la carga por eje pide el acto que lo autoriza (422)", async () => {
    for (const [capa, valor] of [
      ["velocidad", { kmPorHora: 40 }],
      ["carga-por-eje", { toneladas: 25 }],
    ] as const) {
      const { versionId } = await vigente(capa, 350);
      const pedido = { versionId, caso: "cambio", vigenteDesde: "2026-05-01", valor, motivo };
      await e.rechazar(422, CORRIGE, pedido);
      await e.escribir(CORRIGE, { ...pedido, acto: "Nota AC 9/2026", actoFecha: "2026-04-20" });
      expect((await vigente(capa, 350)).valor).toEqual(valor);
    }
  });

  it("REQ-RED-008: los km corregidos caen en el ramal (422) y no se enciman con otro segmento (409)", async () => {
    const { versionId } = await vigente("superestructura", 350);
    const pedido = { versionId, caso: "mal-cargado", motivo };
    expect((await e.rechazar(422, CORRIGE, { ...pedido, kmHasta: 598.2 })).errores).toMatchObject([
      { campo: "kmHasta" },
    ]);
    await e.rechazar(409, CORRIGE, { ...pedido, kmDesde: 349.999 });
    await e.rechazar(422, CORRIGE, { ...pedido, kmDesde: 500 });
    await e.rechazar(422, CORRIGE, { ...pedido, valor: { balasto: "" } });
    await e.rechazar(422, CORRIGE, { ...pedido, valor: { fijaciones: "Clavo" } });
    await e.escribir(CORRIGE, { ...pedido, kmHasta: 598.199 });
    expect((await vigente("superestructura", 350, DESDE)).kmHasta).toBe(598.199);
    // La fila importada se reconoce aunque se le hayan corregido los km (REQ-RED-004).
    expect((await e.escribir(`${CARGA}/activos-lineales`, ACTIVOS)).nuevos).toBe(0);
  });

  it("REQ-RED-033: sin motivo responde 422; una fecha futura, un caso sin su fecha o nada que corregir, también", async () => {
    const antes = await e.asentados();
    const { versionId } = await vigente("velocidad", 231);
    const bien = { versionId, caso: "mal-cargado", valor: { kmPorHora: 10 }, motivo };
    for (const sin of [undefined, "", "  "]) {
      expect((await e.rechazar(422, CORRIGE, { ...bien, motivo: sin })).codigo).toBe("motivo-obligatorio");
    }
    await e.rechazar(422, CORRIGE, { ...bien, vigenteDesde: "2026-05-02" });
    await e.rechazar(422, CORRIGE, { ...bien, caso: "cambio" });
    await e.rechazar(422, CORRIGE, { ...bien, caso: "cambio", vigenteDesde: "2026-06-16" });
    await e.rechazar(422, CORRIGE, { versionId, caso: "mal-cargado", motivo });
    await e.rechazar(409, CORRIGE, { ...bien, valor: { kmPorHora: 20 } });
    await e.rechazar(404, CORRIGE, { ...bien, versionId: "999999" });
    // La intervención no va en el inventario congelado: no se corrige por acá.
    await e.rechazar(404, CORRIGE, { ...bien, versionId: (await vigente("intervencion", 231)).versionId });
    for (const mal of [
      { versionId: "007" },
      { caso: "otro" },
      { valor: {} },
      { kmDesde: null },
      { motivo: "a\u0000" },
    ]) {
      await e.rechazar(400, CORRIGE, { ...bien, ...mal });
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-033: si falla la auditoría, la carga y la corrección no se guardan", async () => {
    const clase = await vigente("clase", 350);
    const velocidad = await vigente("velocidad", 231);
    const antes = await e.asentados();
    const tabla = async () =>
      (
        await e.base.pool.query(
          "select id, vigente_hasta, reemplazada_por from red_ferroviaria.segmentos_de_capa order by id",
        )
      ).rows;
    const filas = await tabla();
    await e.base.pool.query("revoke insert on auditoria.registro from crm_app");
    try {
      for (const [ruta, cuerpo] of [
        [SEGMENTOS, alta("velocidad", 12, 15, { kmPorHora: 30 })],
        [RECIBIDA, { versionId: clase.versionId, recibida: "I", fundamento }],
        [CORRIGE, { versionId: velocidad.versionId, caso: "mal-cargado", valor: { kmPorHora: 10 }, motivo }],
        [
          CORRIGE,
          {
            versionId: velocidad.versionId,
            caso: "cambio",
            vigenteDesde: "2026-06-01",
            valor: { kmPorHora: 10 },
            motivo,
          },
        ],
      ] as [string, object][]) {
        await e.rechazar(500, ruta, cuerpo);
      }
    } finally {
      await e.base.pool.query("grant insert on auditoria.registro to crm_app");
    }
    expect(await tabla()).toEqual(filas);
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-033: de dos correcciones a la vez sobre la misma versión, una entra y la otra responde 409", async () => {
    const { versionId } = await vigente("carga-por-eje", 231);
    const pedir = (toneladas: number) =>
      e.pedir("POST", USUARIOS.concesionario, CORRIGE, {
        versionId,
        caso: "mal-cargado",
        valor: { toneladas },
        motivo,
      });
    const respuestas = await Promise.all([pedir(15), pedir(16)]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
  });
});

describe("quién puede", () => {
  it("REQ-RED-008: solo el concesionario con alcance escribe (403); sin token, 401; y no hay ruta que borre", async () => {
    const { cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2 } = USUARIOS;
    const { versionId } = await vigente("clase", 350);
    const antes = await e.asentados();
    for (const [ruta, cuerpo] of [
      [`${CARGA}/anexo-iii`, ANEXO_III],
      [`${CARGA}/activos-lineales`, ACTIVOS],
      [SEGMENTOS, alta("velocidad", 510, 520, { kmPorHora: 30 }, { ramal: "uc" })],
      [RECIBIDA, { versionId, recibida: "I", fundamento }],
      [CORRIGE, { versionId, caso: "mal-cargado", valor: { actual: "II" }, motivo }],
    ] as [string, object][]) {
      await e.rechazar(401, ruta, cuerpo, null);
      for (const quien of [cnrt, operador, subcontratista, sinRol, otraEmpresa, soloBelgrano, soloU2]) {
        await e.rechazar(403, ruta, cuerpo, quien);
      }
      expect((await e.pedir("DELETE", USUARIOS.concesionario, ruta)).statusCode).toBe(404);
    }
    expect(await e.asentados()).toEqual(antes);
  });

  it("REQ-RED-008: los otros roles leen los segmentos del ramal que está en su alcance, sin el autor", async () => {
    const url = `/red/segmentos-de-capa?ramal=uc&fecha=${HOY}`;
    const { segmentos } = await e.leer(url, USUARIOS.cnrt);
    expect(new Set(segmentos.map((s: SegmentoPublico) => s.capa))).toEqual(
      new Set(["clase", "velocidad", "carga-por-eje", "superestructura", "intervencion"]),
    );
    expect(JSON.stringify(segmentos)).not.toContain("usuario:");
    expect((await e.pedir("GET", USUARIOS.soloU2, url)).statusCode).toBe(404);
    expect((await e.pedir("GET", null, url)).statusCode).toBe(401);
    expect((await e.pedir("GET", USUARIOS.cnrt, "/red/segmentos-de-capa?ramal=uc&fecha=2026-02-30")).statusCode).toBe(
      400,
    );
  });
});

it("REQ-RED-022: con el acta confirmada la carga responde 409, y una corrección entra sin tocar lo congelado", async () => {
  await e.base.db
    .transaction()
    .execute((trx) =>
      registrarActaDeTdP(
        trx as never,
        { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP 1" },
        { actor: "usuario:u-otro" },
        relojFijo(`${HOY}T15:00:00Z`),
      ),
    );
  const congelado = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
  const sinRecibida = await vigente("clase", 350);
  for (const [ruta, cuerpo] of [
    [`${CARGA}/anexo-iii`, ANEXO_III],
    [`${CARGA}/activos-lineales`, ACTIVOS],
    [SEGMENTOS, alta("velocidad", 12, 15, { kmPorHora: 30 })],
    [RECIBIDA, { versionId: sinRecibida.versionId, recibida: "I", fundamento }],
  ] as [string, object][]) {
    expect((await e.rechazar(409, ruta, cuerpo)).codigo, ruta).toBe("carga-inicial-cerrada");
  }
  const { versionId } = await vigente("clase", 231);
  await e.escribir(CORRIGE, { versionId, caso: "mal-cargado", valor: { recibida: "II" }, motivo });
  expect((await vigente("clase", 231)).valor).toMatchObject({ recibida: "II" });
  const despues = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
  expect(despues).toEqual(congelado);
  expect(despues).toMatchObject({ verificacion: { coincide: true } });
});
