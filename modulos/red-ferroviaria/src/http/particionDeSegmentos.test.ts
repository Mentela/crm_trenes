// Partir por HTTP un segmento de clase de vía sin otro acto (T1-468), con el rol `crm_app`. HOY es 2026-06-15. Cada caso
// parte de una base recién importada: clase actual II y exigida III del 231 al 350, y I y IV del 350 al 500.
import { relojFijo } from "@crm/nucleo";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SegmentoPublico } from "../aplicacion/capasDelInventario.ts";
import {
  compararConElInventarioDeInicio,
  inventarioDeInicio,
  registrarActaDeTdP,
} from "../aplicacion/inventarioDeInicio.ts";
import { crearEntorno, type Entorno, HOY, importacion, RAMALES_DE_URQUIZA, USUARIOS } from "./entorno.test-utils.ts";

const CARGA = "/red/carga-inicial";
const PARTE = `${CARGA}/particiones-de-segmentos-de-clase`;
const RECIBIDA = `${CARGA}/clase-de-via-recibida`;
const SEGMENTOS = `${CARGA}/segmentos-de-capa`;
const CORRIGE = "/red/correcciones/segmentos-de-capa";
const INICIO = "/red/correcciones/inicio-de-importaciones";
const motivo = "El relevamiento encontró dos clases";
const DESDE = "2026-01-01";
const MARZO = "2026-03-01";
const MAYO = "2026-05-01";
const acto = { acto: "Resolución AC 4/2026", actoFecha: DESDE };
const mal = { caso: "mal-cargado", motivo };

const ANEXO_III = importacion(
  "urquiza",
  "urquiza-anexo3.csv",
  [
    "pagina;fila;ramal;sector;via;km_desde;km_hasta;longitud;toneladas_por_eje;velocidad;clase_actual;intervencion;clase_minima",
    "528;1;UC;Concordia – Federal;;231,000;350,000;119,000;20;30;II;ML;III",
    "528;2;UC;Federal – Garupá;;350,000;500,000;150,000;17;15;I;Renovación;IV",
    "",
  ].join("\n"),
);

let e: Entorno;
let importacionId: string;
beforeEach(async () => {
  e = await crearEntorno();
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  await e.escribir(`${CARGA}/listados-de-ramales`, RAMALES_DE_URQUIZA);
  ({ importacionId } = await e.escribir(`${CARGA}/anexo-iii`, ANEXO_III));
});
afterEach(() => e?.cerrar());

const leer = async (fecha = HOY, capa = "clase"): Promise<SegmentoPublico[]> =>
  (await e.leer(`/red/segmentos-de-capa?ramal=uc&fecha=${fecha}&capa=${capa}`)).segmentos;
const extremos = (s: SegmentoPublico) => [Math.min(s.kmDesde, s.kmHasta), Math.max(s.kmDesde, s.kmHasta)] as const;
const segmentoEn = async (km: number, fecha = HOY, capa = "clase") => {
  const s = (await leer(fecha, capa)).find((x) => extremos(x)[0] <= km && km < extremos(x)[1]);
  if (!s) throw new Error(`no hay segmento de ${capa} en el km ${km} el ${fecha}`);
  return s;
};
const versionEn = async (km: number, fecha = HOY, capa = "clase") => (await segmentoEn(km, fecha, capa)).versionId;
const partir = async (enElKm: number, corte: number) =>
  e.escribir(PARTE, { versionId: await versionEn(enElKm), km: corte, motivo });
const respaldoDe = (s: SegmentoPublico, campo: string) => s.respaldos.find((r) => r.campos.includes(campo));
/** Lo que se lee de cada km, cada día, con lo que respalda cada clase; sin decir de qué segmento es. */
const loQueSeLee = async () => {
  const dias: object[] = [];
  for (const dia of [DESDE, "2026-02-28", MARZO, "2026-04-30", MAYO, HOY]) {
    const segmentos = await leer(dia);
    for (let km = 231; km < 510; km += 1) {
      const rigen = segmentos.filter((s) => extremos(s)[0] <= km && km < extremos(s)[1]);
      const dice = rigen.map((s) => ({
        valor: s.valor,
        via: s.via,
        origen: s.origen,
        respaldos: ["recibida", "actual", "exigida"].map((c) => {
          const { campos: _campos, ...cambio } = respaldoDe(s, `valor/${c}`) ?? { campos: [] };
          return cambio;
        }),
      }));
      dias.push({ dia, km, dice });
    }
  }
  return dias;
};
/** Sin el acto responde 422 por el acto y no cambia nada; con el acto, entra. */
async function pideElActo(ruta: string, cuerpo: object) {
  const antes = await e.asentados();
  const { errores } = await e.rechazar(422, ruta, cuerpo);
  expect(errores).toMatchObject([{ campo: "acto" }]);
  expect(await e.asentados()).toEqual(antes);
  return e.escribir(ruta, { ...cuerpo, ...acto });
}
const congelar = () =>
  e.base.db
    .transaction()
    .execute((trx) =>
      registrarActaDeTdP(
        trx as never,
        { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta de TdP 1" },
        { actor: "usuario:u-otro" },
        relojFijo(`${HOY}T15:00:00Z`),
      ),
    );

describe("partir un segmento de clase", () => {
  it("REQ-RED-009: las dos partes conservan la exigida, su vigencia y su acto, sin pedir otro, y queda auditado", async () => {
    const entero = await segmentoEn(240);
    const leido = await loQueSeLee();
    const antes = await e.asentados();
    const partido = await partir(240, 300.5);
    expect(partido).toMatchObject({
      segmentoId: entero.segmentoId,
      linea: "urquiza",
      ramal: "uc",
      capa: "clase",
      km: 300.5,
      motivo,
      partes: [
        { segmentoId: entero.segmentoId, versiones: [{ kmDesde: 231, kmHasta: 300.5 }] },
        { segmentoId: partido.segmentoNuevoId, versiones: [{ kmDesde: 300.5, kmHasta: 350 }] },
      ],
    });
    expect(partido.segmentoNuevoId).not.toBe(entero.segmentoId);
    for (const [parte, corte] of [
      [partido.partes[0], "kmHasta"],
      [partido.partes[1], "kmDesde"],
    ] as const) {
      const [version] = parte.versiones as [SegmentoPublico];
      expect(version).toMatchObject({ valor: entero.valor, vigenteDesde: DESDE, vigenteHasta: null });
      expect(respaldoDe(version, "valor/exigida")).toMatchObject({
        acto: entero.cambio.acto,
        actoFecha: entero.cambio.actoFecha,
        fundamento: entero.cambio.fundamento,
      });
      expect(respaldoDe(version, corte)).toMatchObject({ acto: null, fundamento: motivo, campos: [corte] });
    }
    expect(entero.cambio.fundamento).toContain("Técnico anexo III");
    expect(await loQueSeLee()).toEqual(leido);

    expect(await e.asentados()).toEqual({ eventos: antes.eventos + 1, auditorias: antes.auditorias + 2 });
    for (const parte of partido.partes) {
      const registro = (await e.auditoriaDe(`red-ferroviaria.segmento-de-capa/${parte.segmentoId}`)).at(-1);
      // T1-500: las mismas versiones, con el nombre del archivo importado reservado (Ley 25.326).
      const sinArchivo = parte.versiones.map((v: { origen: { archivo: string } }) => {
        expect(v.origen.archivo).toBe("urquiza-anexo3.csv");
        return { ...v, origen: { ...v.origen, archivo: "[reservado]" } };
      });
      expect(registro).toMatchObject({
        actor: "usuario:u-concesionario",
        accion: "partir-segmento-de-clase",
        antes: { segmentoId: entero.segmentoId, versiones: [{ versionId: entero.versionId }] },
        despues: { km: 300.5, motivo, segmentoNuevoId: partido.segmentoNuevoId, versiones: sinArchivo },
      });
    }
    expect(await e.ultimoEvento()).toEqual({
      tipo: "red-ferroviaria.segmento-de-capa-partido",
      datos: {
        segmentoId: entero.segmentoId,
        segmentoNuevoId: partido.segmentoNuevoId,
        linea: "urquiza",
        ramal: "uc",
        capa: "clase",
        km: 300.5,
        motivo,
      },
    });
    // La versión entera sigue guardada, y volver a importar el anexo no la repite (REQ-RED-004).
    const { rows } = await e.base.pool.query(
      "select reemplazada_por is not null as reemplazada from red_ferroviaria.segmentos_de_capa where id = $1",
      [entero.versionId],
    );
    expect(rows).toEqual([{ reemplazada: true }]);
    expect((await e.escribir(`${CARGA}/anexo-iii`, ANEXO_III)).nuevos).toBe(0);
  });

  it("REQ-RED-009: cada parte recibe su clase recibida, con su fundamento y sin acto, y no toca la de al lado", async () => {
    await partir(240, 300);
    for (const [km, recibida] of [
      [240, "I"],
      [320, "II"],
    ] as const) {
      const fundamento = `Acta de TdP, anexo de vía, km ${km}`;
      await e.escribir(RECIBIDA, { versionId: await versionEn(km), recibida, fundamento });
    }
    for (const [km, recibida] of [
      [240, "I"],
      [320, "II"],
    ] as const) {
      const s = await segmentoEn(km);
      expect(s.valor).toEqual({ recibida, actual: "II", exigida: "III" });
      expect(respaldoDe(s, "valor/recibida")).toMatchObject({
        acto: null,
        fundamento: `Acta de TdP, anexo de vía, km ${km}`,
      });
      expect(respaldoDe(s, "valor/exigida")?.fundamento).toContain("Técnico anexo III");
    }
  });

  it("REQ-RED-009: se parten todas las versiones, también las que ya no rigen, y ningún km cambia ningún día", async () => {
    // La exigida cambió en marzo con su acto, la actual en mayo, y la recibida se cargó para todo el segmento.
    await e.escribir(CORRIGE, {
      versionId: await versionEn(240),
      caso: "cambio",
      vigenteDesde: MARZO,
      valor: { exigida: "IV" },
      motivo,
      ...acto,
    });
    await e.escribir(CORRIGE, {
      versionId: await versionEn(240),
      caso: "cambio",
      vigenteDesde: MAYO,
      valor: { actual: "I" },
      motivo,
    });
    await e.escribir(RECIBIDA, { versionId: await versionEn(240), recibida: "II", fundamento: "Acta, fila 3" });
    const leido = await loQueSeLee();
    const { partes } = await partir(240, 300);
    for (const { versiones } of partes) {
      expect(versiones.map((v: SegmentoPublico) => [v.valor, v.vigenteDesde, v.vigenteHasta])).toEqual([
        [{ recibida: "II", actual: "II", exigida: "III" }, DESDE, MARZO],
        [{ recibida: "II", actual: "II", exigida: "IV" }, MARZO, MAYO],
        [{ recibida: "II", actual: "I", exigida: "IV" }, MAYO, null],
      ]);
    }
    expect(await loQueSeLee()).toEqual(leido);

    // La recibida ya estaba: la conservan las dos, y la de la parte que es otra se corrige con su motivo y sin acto.
    const segunda = { versionId: await versionEn(320), recibida: "I", fundamento: "Acta, fila 4" };
    await e.rechazar(409, RECIBIDA, segunda);
    await e.escribir(CORRIGE, {
      versionId: segunda.versionId,
      ...mal,
      motivo: "Acta, fila 4",
      valor: { recibida: "I" },
    });
    for (const dia of [DESDE, MARZO, HOY]) {
      expect((await segmentoEn(240, dia)).valor, dia).toMatchObject({ recibida: "II" });
      const s = await segmentoEn(320, dia);
      expect(s.valor, dia).toMatchObject({ recibida: "I" });
      expect(respaldoDe(s, "valor/recibida"), dia).toMatchObject({ fundamento: "Acta, fila 4" });
    }
    expect(respaldoDe(await segmentoEn(320, MARZO), "valor/exigida")).toMatchObject(acto);
  });

  it("REQ-RED-009: un segmento que había tenido otros km también se parte, y una parte se vuelve a partir", async () => {
    // Desde mayo el segmento empieza en el 330: el corte en el 340 parte las dos versiones; en el 310, ninguna que rija.
    await e.escribir(CORRIGE, {
      versionId: await versionEn(240),
      caso: "cambio",
      vigenteDesde: MAYO,
      kmDesde: 330,
      motivo,
      ...acto,
    });
    const leido = await loQueSeLee();
    const vieja = await versionEn(240, DESDE);
    expect((await e.rechazar(422, PARTE, { versionId: vieja, km: 310, motivo })).errores).toMatchObject([
      { campo: "km" },
    ]);
    await e.escribir(PARTE, { versionId: vieja, km: 340, motivo });
    await partir(345, 345);
    expect(await loQueSeLee()).toEqual(leido);
    expect((await leer()).map(extremos)).toEqual([
      [330, 340],
      [340, 345],
      [345, 350],
      [350, 500],
    ]);
  });

  it("REQ-RED-009: una versión que tenía otros km va entera a la segunda parte, con su cambio, y esa parte se vuelve a partir", async () => {
    // Del 231 al 350 hasta marzo, del 330 al 350 hasta mayo, y otra vez del 231 desde mayo.
    for (const [vigenteDesde, kmDesde] of [
      [MARZO, 330],
      [MAYO, 231],
    ]) {
      const cambio = { caso: "cambio", vigenteDesde, kmDesde, motivo, ...acto };
      await e.escribir(CORRIGE, { versionId: await versionEn(340), ...cambio });
    }
    // Con la recibida cargada, el último cambio de cada versión no tiene acto: la que va entera entra por ser la misma.
    await e.escribir(RECIBIDA, { versionId: await versionEn(340), recibida: "II", fundamento: "Acta, fila 3" });
    const leido = await loQueSeLee();
    const enMarzo = await segmentoEn(340, MARZO);
    const kmDe = (versiones: SegmentoPublico[]) => versiones.map((v) => [v.kmDesde, v.kmHasta, v.vigenteDesde]);
    // El segundo corte deja otra vez entera la de marzo, que ya se había copiado una vez.
    for (const corte of [300, 320]) {
      const { segmentoNuevoId, partes } = await partir(340, corte);
      expect(kmDe(partes[1].versiones), `corte ${corte}`).toEqual([
        [corte, 350, DESDE],
        [330, 350, MARZO],
        [corte, 350, MAYO],
      ]);
      const entera = await segmentoEn(340, MARZO);
      expect(entera).toMatchObject({ segmentoId: segmentoNuevoId, cambio: enMarzo.cambio });
      expect(entera.respaldos).toEqual(enMarzo.respaldos);
    }
    expect(await loQueSeLee()).toEqual(leido);
  });

  it("REQ-RED-009: límite conocido: una parte con un hueco de días no deja correr su inicio a uno de esos días ni con el acto, y la recibida no lo cruza", async () => {
    // Del 231 al 350 hasta marzo, del 231 al 250 hasta mayo, y otra vez hasta el 350 desde mayo.
    for (const [vigenteDesde, kmHasta] of [
      [MARZO, 250],
      [MAYO, 350],
    ]) {
      const cambio = { caso: "cambio", vigenteDesde, kmHasta, motivo, ...acto };
      await e.escribir(CORRIGE, { versionId: await versionEn(240), ...cambio });
    }
    const { segmentoNuevoId, partes } = await partir(240, 300);
    expect(partes[1].versiones.map((v: SegmentoPublico) => [v.vigenteDesde, v.vigenteHasta])).toEqual([
      [DESDE, MARZO],
      [MAYO, null],
    ]);
    await e.escribir(RECIBIDA, { versionId: await versionEn(320), recibida: "II", fundamento: "Acta, fila 4" });
    expect((await segmentoEn(320)).valor).toMatchObject({ recibida: "II" });
    expect((await segmentoEn(320, DESDE)).valor).toMatchObject({ recibida: null });

    // Un día de abril: 422 aunque se traiga el acto, también para la importación entera. No se guarda nada.
    const antes = await e.asentados();
    const abril = "2026-04-01";
    await e.rechazar(422, CORRIGE, { versionId: await versionEn(320), ...mal, inicio: abril, ...acto });
    await e.rechazar(422, INICIO, { importacionId, inicioAnterior: DESDE, inicio: abril, motivo, ...acto });
    expect(await e.asentados()).toEqual(antes);
    expect((await segmentoEn(320)).segmentoId).toBe(segmentoNuevoId);
  });

  it("REQ-RED-009: un segmento sin exigida y con los km de mayor a menor se parte igual", async () => {
    const alta = { ramal: "uc", capa: "clase", kmDesde: 520, kmHasta: 510, via: "ascendente", valor: { actual: "II" } };
    await e.escribir(SEGMENTOS, { ...alta, vigenteDesde: DESDE, fundamento: "Relevamiento" });
    const { partes } = await partir(515, 512);
    const km = partes.map(({ versiones }: { versiones: SegmentoPublico[] }) =>
      versiones.map((v) => [v.via, v.kmDesde, v.kmHasta]),
    );
    expect(km).toEqual([[["ascendente", 512, 510]], [["ascendente", 520, 512]]]);
  });

  it("REQ-RED-009: rechaza un km en el borde, afuera, otra capa, sin motivo o sin permiso, y no asienta nada", async () => {
    const versionId = await versionEn(240);
    const antes = await e.asentados();
    for (const km of [231, 350, 230.999, 350.001, 400]) {
      const { errores } = await e.rechazar(422, PARTE, { versionId, km, motivo });
      expect(errores, `km ${km}`).toMatchObject([{ campo: "km" }]);
    }
    const velocidad = await versionEn(240, HOY, "velocidad");
    expect((await e.rechazar(422, PARTE, { versionId: velocidad, km: 300, motivo })).errores).toMatchObject([
      { campo: "versionId" },
    ]);
    for (const sinMotivo of [{}, { motivo: "  " }]) {
      const { codigo } = await e.rechazar(422, PARTE, { versionId, km: 300, ...sinMotivo });
      expect(codigo).toBe("motivo-obligatorio");
    }
    await e.rechazar(404, PARTE, { versionId: "999999", km: 300, motivo });
    await e.rechazar(400, PARTE, { versionId, km: "300", motivo });
    await e.rechazar(400, PARTE, { versionId, motivo });
    for (const quien of [
      USUARIOS.cnrt,
      USUARIOS.operador,
      USUARIOS.subcontratista,
      USUARIOS.otraEmpresa,
      USUARIOS.soloBelgrano,
      USUARIOS.soloU2,
    ]) {
      await e.rechazar(403, PARTE, { versionId, km: 300, motivo }, quien);
    }
    await e.rechazar(401, PARTE, { versionId, km: 300, motivo }, null);
    expect(await e.asentados()).toEqual(antes);
    expect(await versionEn(240)).toBe(versionId);
  });
});

describe("los tramos del ramal", () => {
  it("REQ-RED-003: el corte cae en un tramo que rija: en el hueco entre dos se rechaza (422), y en el borde de uno entra", async () => {
    const columnas = "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion";
    const filas = [
      "23;1;U3;A – B;0,000;10,000;10,000;;;en operación",
      "23;2;U3;C – D;20,000;30,000;10,000;;;en operación",
    ];
    await e.escribir(
      `${CARGA}/listados-de-ramales`,
      importacion("urquiza", "urquiza-mas-ramales.csv", [columnas, ...filas, ""].join("\n")),
    );
    const alta = { ramal: "u3", capa: "clase", kmDesde: 0, kmHasta: 30, valor: { actual: "II" }, vigenteDesde: DESDE };
    const { versionId } = await e.escribir(SEGMENTOS, { ...alta, fundamento: "Relevamiento" });
    const { errores } = await e.rechazar(422, PARTE, { versionId, km: 15, motivo });
    expect(errores).toMatchObject([{ campo: "km", mensaje: expect.stringContaining("ningún tramo") }]);
    await e.escribir(PARTE, { versionId, km: 10, motivo });
  });
});

describe("partir no sirve para esquivar el acto", () => {
  it("REQ-RED-009: después de partir, correr el corte, cambiar la exigida, la vía o el inicio de una parte pide el acto", async () => {
    await partir(240, 300);
    const enElKm = async (km: number) => ({ versionId: await versionEn(km), ...mal });
    // Ninguno de estos entra sin el acto, en ninguna de las dos partes.
    const antes = await e.asentados();
    for (const km of [240, 320]) {
      for (const dato of [
        { valor: { exigida: "I" } },
        { valor: { exigida: null } },
        { kmDesde: km - 5 },
        { kmHasta: km + 5 },
        { via: "ascendente" },
        { inicio: MARZO },
        { caso: "cambio", vigenteDesde: MAYO, valor: { exigida: "I" } },
        { caso: "cambio", vigenteDesde: MAYO, kmHasta: km + 5 },
      ]) {
        const { errores } = await e.rechazar(422, CORRIGE, { ...(await enElKm(km)), ...dato });
        expect(errores, `${km} ${JSON.stringify(dato)}`).toMatchObject([{ campo: "acto" }]);
      }
    }
    expect(await e.asentados()).toEqual(antes);

    // Llevar la exigida III sobre los km de la IV: partir la vecina, achicar su primera parte y extender la propia.
    await partir(400, 360);
    await pideElActo(CORRIGE, { ...(await enElKm(355)), kmDesde: 359 });
    await pideElActo(CORRIGE, { ...(await enElKm(320)), kmHasta: 359 });
    // Y el inicio de la importación entera, que ahora trae las cuatro partes.
    const inicio = { importacionId, inicioAnterior: DESDE, inicio: "2026-02-01", motivo };
    await pideElActo(INICIO, inicio);
    expect(new Set((await leer()).map((s) => s.vigenteDesde))).toEqual(new Set(["2026-02-01"]));
  });

  it("REQ-RED-009: partir uno al que un acto le cambió la exigida no lo pide; extender una parte sobre la otra o a km nuevos, sí", async () => {
    // Se parte el último, que tiene km libres al lado.
    const cambia = { versionId: await versionEn(400), caso: "cambio", vigenteDesde: MARZO, motivo };
    await e.escribir(CORRIGE, { ...cambia, valor: { exigida: "III" }, ...acto });
    const leido = await loQueSeLee();
    await partir(400, 420);
    expect(await loQueSeLee()).toEqual(leido);
    await pideElActo(CORRIGE, { versionId: await versionEn(430), ...mal, kmHasta: 505 });
    await pideElActo(CORRIGE, { versionId: await versionEn(430), ...mal, kmDesde: 430 });
    await pideElActo(CORRIGE, { versionId: await versionEn(400), ...mal, kmHasta: 430 });
  });

  it("REQ-RED-009: en el hueco que deja una parte achicada con su acto, cargar otra exigida pide el suyo", async () => {
    await partir(240, 300);
    await e.escribir(CORRIGE, { versionId: await versionEn(320), ...mal, kmDesde: 310, ...acto });
    const alta = { ramal: "uc", capa: "clase", kmDesde: 300, kmHasta: 310, valor: { exigida: "I" } };
    await pideElActo(SEGMENTOS, { ...alta, vigenteDesde: DESDE, fundamento: "Relevamiento" });
  });
});

describe("a la vez", () => {
  it("REQ-RED-009: una partición y una corrección, o dos particiones, no se cruzan: entra una y la otra responde 409", async () => {
    const cubiertos = async () => {
      let hasta = 231;
      for (const [d, h] of (await leer()).map(extremos)) {
        expect(d).toBe(hasta);
        hasta = h;
      }
      return hasta;
    };
    for (const vuelta of [1, 2, 3]) {
      const { versionId, valor } = await segmentoEn(231);
      const particion = { versionId, km: 340 - vuelta * 10, motivo };
      const actual = (valor as { actual: string }).actual === "I" ? "II" : "I";
      const rivales = [
        [CORRIGE, { versionId, ...mal, valor: { actual } }],
        [PARTE, { versionId, km: 235, motivo }],
      ] as const;
      const [ruta, cuerpo] = rivales[vuelta === 3 ? 1 : 0];
      const pedidos = [
        [PARTE, particion],
        [ruta, cuerpo],
      ] as [string, object][];
      if (vuelta === 2) pedidos.reverse();
      const respuestas = await Promise.all(
        pedidos.map(([url, payload]) => e.pedir("POST", USUARIOS.concesionario, url, payload)),
      );
      expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
      expect(respuestas.find((r) => r.statusCode === 409)?.json().codigo).toBe("segmento-concurrente");
      expect(await cubiertos()).toBe(500);
    }
  });
});

describe("el Acta de TdP", () => {
  it("REQ-RED-022: lo que se congela son las dos partes, cada una con su recibida y el acto de la exigida; después no se parte y lo congelado no cambia", async () => {
    // Con la exigida fijada por un acto, que es lo que tiene que llegar a lo congelado de las dos partes.
    const cambia = { ...mal, valor: { exigida: "IV" }, ...acto };
    await e.escribir(CORRIGE, { versionId: await versionEn(240), ...cambia });
    const { segmentoId, segmentoNuevoId } = await partir(240, 300);
    for (const [km, recibida] of [
      [240, "I"],
      [320, "II"],
    ] as const) {
      await e.escribir(RECIBIDA, { versionId: await versionEn(km), recibida, fundamento: "Acta de TdP, anexo de vía" });
    }
    await congelar();
    const congelado = await inventarioDeInicio(e.base.db, { linea: "urquiza" });
    for (const [id, recibida] of [
      [segmentoId, "I"],
      [segmentoNuevoId, "II"],
    ]) {
      const elemento = congelado?.contenido.elementos.find((x) => x.clave === `segmento-de-capa/${id}`);
      expect(elemento?.atributos).toMatchObject({ clase: { recibida, actual: "II", exigida: "IV" } });
      expect(elemento?.respaldos?.find((r) => r.campos.includes("valor/exigida"))).toMatchObject(acto);
    }

    const antes = await e.asentados();
    const cuerpo = { versionId: await versionEn(400), km: 420, motivo };
    expect((await e.rechazar(409, PARTE, cuerpo)).codigo).toBe("carga-inicial-cerrada");
    expect(await e.asentados()).toEqual(antes);
    expect(await inventarioDeInicio(e.base.db, { linea: "urquiza" })).toEqual(congelado);

    // Cada parte tiene su par en lo congelado: si empeora la segunda, la comparación la ve.
    await e.escribir(CORRIGE, {
      versionId: await versionEn(320),
      caso: "cambio",
      vigenteDesde: HOY,
      valor: { actual: "I" },
      motivo,
    });
    const { empeorados } = await compararConElInventarioDeInicio(e.base.db, { linea: "urquiza", fecha: HOY });
    expect(empeorados.map((x) => x.clave)).toEqual([`segmento-de-capa/${segmentoNuevoId}`]);
  });
});
