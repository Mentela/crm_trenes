// Lo que se cargó con vigencia desde el mismo día del acta, y lo que cambió justo antes o justo después (T1-611; REQ-RED-022,
// REQ-RED-018 y REQ-RED-012; contrato 6.1.4 a 6.1.6 y 9.6.7). Todo por las rutas y con `crm_app`.
import { type Almacen, huellaSha256 } from "@crm/archivos";
import { crearDb } from "@crm/db";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { huellaDeLasCorrecciones, registrarConformidadDeCorrecciones } from "../aplicacion/conformidades.ts";
import {
  compararConElInventarioDeInicio,
  elementosDeLaRedALaFecha,
  inventarioDeInicio,
  registrarDiscrepancia,
} from "../aplicacion/inventarioDeInicio.ts";
import { obrasDeArteALaFecha } from "../aplicacion/obrasDeArte.ts";
import type { ContenidoRecibido } from "../contratos.ts";
import { huellaDeContenido, jsonCanonico } from "../dominio/huella.ts";
import type { ObraRecibida } from "../dominio/redRecibida.ts";
import {
  crearEntorno,
  type Entorno,
  estacion,
  HOY,
  importacion,
  OBRAS_DE_URQUIZA,
  USUARIOS,
} from "./entorno.test-utils.ts";

const ACTAS = "/red/actas-de-tdp";
const CARGA = "/red/carga-inicial";
const CORRIGE = "/red/correcciones";
const PDF = Buffer.from("%PDF-1.7\nActa\n%%EOF\n");
const ACTOR = { actor: "usuario:u-1" };
const reloj = { ahora: () => new Date(`${HOY}T18:00:00Z`) };

const guardados = new Map<string, { version: string; huella: string; tamano: number }>();
const almacen = {
  prepararBucket: async () => {},
  subir: async ({ clave, contenido }: { clave: string; contenido: Uint8Array }) => {
    const archivo = { clave, version: "1", huella: huellaSha256(contenido), tamano: contenido.length };
    guardados.set(clave, archivo);
    return archivo;
  },
  leer: async ({ clave }: { clave: string }) => guardados.get(clave),
} as unknown as Almacen;

let e: Entorno;
beforeEach(async () => {
  e = await crearEntorno({ almacen, actaDeBienes: async () => null });
  await e.escribir(`${CARGA}/lineas`, { codigo: "urquiza", nombre: "Urquiza" });
  await e.escribir(
    `${CARGA}/listados-de-ramales`,
    importacion(
      "urquiza",
      "ramales.csv",
      "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion\n21;1;UC;;231,000;582,400;351,400;;;en operación\n",
    ),
  );
});
afterEach(() => e?.cerrar());

const registrar = (fechaDelActa = HOY): Promise<{ actaId: string }> =>
  e.escribir(ACTAS, {
    ...{ linea: "urquiza", fechaDelActa, referenciaDelActa: "Acta urquiza" },
    archivo: { tipo: "application/pdf", contenido: PDF.toString("base64") },
  });
async function confirmar(actaId: string) {
  expect((await e.leer(`${ACTAS}/${actaId}`)).seCongela.cambioLaRed).toBe(false);
  const r = await e.pedir("POST", USUARIOS.otroConcesionario, `${ACTAS}/${actaId}/confirmacion`);
  expect(r.statusCode, r.body).toBe(201);
  const inventario = await inventarioDeInicio(crearDb(e.base.poolApp), { linea: "urquiza" });
  expect(inventario?.verificacion.coincide).toBe(true);
  return inventario?.contenido as ContenidoRecibido;
}
const congelar = async (fecha = HOY) => confirmar((await registrar(fecha)).actaId);

/** La obra con ese estado general, cargada con vigencia desde `vigenteDesde`. */
async function cargarObra(estadoGeneral: string, vigenteDesde: string): Promise<string> {
  const contenido = OBRAS_DE_URQUIZA.contenido.replace("B;B;B;B;", `B;B;B;${estadoGeneral};`);
  await e.escribir(`${CARGA}/obras-de-arte`, { ...OBRAS_DE_URQUIZA, contenido, vigenteDesde });
  return (await e.base.pool.query("select id::text as id from red_ferroviaria.obras_de_arte")).rows[0].id;
}
const inspeccionar = (calificacion: string, fecha: string) =>
  e.base.pool.query(
    `insert into red_ferroviaria.calificaciones_de_obras_de_arte
            (obra_de_arte_id, calificacion, valor_original, fecha, origen, inspector, actor)
     select id, $1, $1, $2, 'inspeccion', 'Ing. Paz', 'usuario:u-1' from red_ferroviaria.obras_de_arte`,
    [calificacion, fecha],
  );
const obraDe = (c: ContenidoRecibido) => {
  const obra = c.elementos.find((x) => x.tipo === "obra-de-arte");
  return { calificacion: obra?.atributos.calificacion, recibido: obra?.recibido as ObraRecibida };
};
const corregir = (obraDeArteId: string, valorNuevo: string) =>
  registrarDiscrepancia(
    e.base.db,
    {
      ...{ linea: "urquiza", elemento: { tipo: "obra-de-arte", id: obraDeArteId }, tipo: "correccion" },
      ...{ atributo: "calificacion", valorNuevo, relevadoEl: HOY },
      fuente: {
        acta: "Acta de relevamiento 1",
        fotos: [{ huella: "d".repeat(64), nombre: "a.jpg", tomadaEn: `${HOY}T10:00:00-03:00`, ramal: "uc", km: 250.3 }],
      },
    },
    ACTOR,
    reloj,
  );
const comparar = (fecha = HOY) => compararConElInventarioDeInicio(e.base.db, { linea: "urquiza", fecha });

describe("la calificación de una obra cargada con vigencia del mismo día del acta", () => {
  it("REQ-RED-022, REQ-RED-018: «malo» ese día se congela malo, y para lo demás sigue rigiendo desde el día siguiente", async () => {
    await cargarObra("M", HOY);
    const { calificacion, recibido } = obraDe(await congelar());
    expect(calificacion).toBe("malo");
    expect(recibido.calificacion).toMatchObject({
      ...{ calificacion: "malo", valorOriginal: "M", fecha: HOY, origen: "inventario-inicial" },
    });
    const deEseDia = async (fecha: string) =>
      (await obrasDeArteALaFecha(e.base.db, { fecha, linea: "urquiza" }))[0]?.calificacion?.calificacion ?? null;
    expect(await deEseDia(HOY)).toBeNull();
    expect(await deEseDia("2026-06-16")).toBe("malo");
  });

  it("REQ-RED-022, REQ-RED-018: una inspección de ese mismo día no entra: rige desde el día siguiente", async () => {
    await cargarObra("B", HOY);
    await inspeccionar("malo", HOY);
    const mismoDia = obraDe(await congelar());
    expect(mismoDia.calificacion).toBe("bueno");
    expect(mismoDia.recibido.calificacion).toMatchObject({ calificacion: "bueno", origen: "inventario-inicial" });
  });

  it("REQ-RED-022, REQ-RED-018: tampoco entra si la obra ya estaba, y una de antes sí", async () => {
    await cargarObra("B", "2026-01-01");
    await inspeccionar("regular", "2026-05-01");
    await inspeccionar("malo", HOY);
    const { calificacion, recibido } = obraDe(await congelar());
    expect(calificacion).toBe("regular");
    expect(recibido.calificacion).toMatchObject({ calificacion: "regular", origen: "inspeccion", fecha: "2026-05-01" });
  });

  it("REQ-RED-022, REQ-RED-023: la comparación y las correcciones parten de ese valor, también con la fecha del acta", async () => {
    const obra = await cargarObra("R", HOY);
    await congelar();
    expect((await comparar()).empeorados).toEqual([]);
    const { discrepanciaId, valorOriginal } = await corregir(obra, "bueno");
    expect(valorOriginal).toBe("regular");
    // Sale por no tener conformidad, y no porque el acta diga otro valor.
    expect((await comparar()).correccionesNoAplicadas).toMatchObject([
      { discrepanciaId, valorDelActa: "regular", valorRelevado: "bueno", motivo: "sin-conformidad" },
    ]);
    // El mismo valor no es una discrepancia.
    await expect(corregir(obra, "regular")).rejects.toMatchObject({ codigo: "discrepancia-invalida" });

    const { huella } = await huellaDeLasCorrecciones(e.base.db, { linea: "urquiza", discrepancias: [discrepanciaId] });
    const pdf = { tipo: "application/pdf", contenido: new Uint8Array(PDF) };
    await registrarConformidadDeCorrecciones(
      { db: crearDb(e.base.poolApp), almacen, reloj } as never,
      USUARIOS.otroConcesionario,
      {
        ...{ linea: "urquiza", discrepancias: [discrepanciaId], huellaDelContenido: huella },
        constancia: { parte: "bcyl", representante: "Pedro Ruiz", documento: "DNI 1", cargo: "Gerente", fecha: HOY },
        comunicacion: { medio: "carta-documento", destinatarios: ["cnrt", "bcyl"], fechaDeEnvio: HOY },
        ...{ acta: pdf, constanciaDeEnvio: pdf },
      } as never,
    );
    // La línea de base pasa a «bueno»: la obra rige peor desde el día en que se recibió, no «desde nunca».
    for (const fecha of [HOY, "2026-06-20"]) {
      expect((await comparar(fecha)).empeorados, fecha).toMatchObject([
        { id: obra, atributo: "calificacion", inicial: "bueno", actual: "regular", desde: HOY },
      ]);
    }
  });

  it("REQ-RED-022: un inventario del formato 1 se compara como hasta ahora: congeló esa calificación sin dato", async () => {
    const obra = await cargarObra("M", HOY);
    const elementos = await elementosDeLaRedALaFecha(e.base.db, { linea: "urquiza", fecha: HOY });
    const contenido = { linea: "urquiza", fechaDeTdP: HOY, acta: "Acta urquiza", elementos };
    expect(elementos.find((x) => x.tipo === "obra-de-arte")?.atributos.calificacion).toBeNull();
    await e.base.pool.query(
      `insert into red_ferroviaria.inventarios_de_inicio (linea, fecha_de_tdp, acta, contenido, huella, autor)
       values ('urquiza', $1, 'Acta urquiza', $2::jsonb, $3, 'usuario:u-1')`,
      [HOY, jsonCanonico(contenido), huellaDeContenido(contenido)],
    );
    expect((await corregir(obra, "bueno")).valorOriginal).toBeNull();
    expect((await comparar()).correccionesNoAplicadas).toMatchObject([
      { valorDelActa: null, motivo: "sin-conformidad" },
    ]);
  });
});

describe("el estado general de una obra que cambió antes del acta", () => {
  it("REQ-RED-022: el cambio va en las correcciones con lo anterior y el id; uno que rige desde después, no", async () => {
    const obraDeArteId = await cargarObra("B", "2026-01-01");
    const cambiar = (general: string, vigenteDesde: string) =>
      e.escribir(`${CORRIGE}/datos-de-obras-de-arte`, {
        ...{ obraDeArteId, caso: "cambio", estados: { general }, vigenteDesde, motivo: "Se deterioró" },
      });
    await cambiar("M", "2026-03-01");
    const { rows } = await e.base.pool.query(
      "select id::text as id from red_ferroviaria.correcciones_de_obras_de_arte",
    );
    const { actaId } = await registrar("2026-06-10");
    await cambiar("R", "2026-06-12");
    const contenido = await confirmar(actaId);
    const { calificacion, recibido } = obraDe(contenido);
    expect(calificacion).toBe("bueno");
    expect(contenido.elementos.find((x) => x.tipo === "obra-de-arte")?.atributos.estados).toMatchObject({
      general: { texto: "M" },
    });
    expect(recibido.correcciones).toEqual([
      {
        ...{ correccionId: `estado-de-obra/${rows[0].id}`, campo: "estado-general", caso: "cambio" },
        desde: "2026-03-01",
        anterior: { calificacion: "bueno", valorOriginal: "B" },
        corregido: { calificacion: "malo", valorOriginal: "M" },
      },
    ]);
  });
});

describe("una estación que cambia después de la fecha del acta", () => {
  const FECHA = "2026-06-10";
  let estacionId: string;
  let actaId: string;
  const cambiar = (que: object, vigenteDesde: string) =>
    e.escribir(`${CORRIGE}/datos-de-estaciones`, {
      ...{ estacionId, caso: "cambio", vigenteDesde, motivo: "Cambió", ...que },
    });
  beforeEach(async () => {
    const { estaciones } = await e.escribir(`${CARGA}/estaciones`, {
      ...{ linea: "urquiza", estaciones: [estacion("Yuquerí", 235)] },
    });
    estacionId = estaciones[0].estacionId;
  });
  const lugar = (grados: number) => ({ posicion: { latitud: `${grados}°23'30" S`, longitud: `58°01'12" O` } });

  it("REQ-RED-022, REQ-RED-012: su km nuevo, si rige desde ese mismo día, sí entra, con lo anterior", async () => {
    await e.escribir(`${CORRIGE}/km-de-estaciones`, { estacionId, km: 236, vigenteDesde: FECHA, motivo: "Se mudó" });
    ({ actaId } = await registrar(FECHA));
    const [congelada] = (await confirmar(actaId)).estaciones;
    expect(congelada).toMatchObject({ km: 236, desde: FECHA });
    expect(congelada?.correcciones).toMatchObject([
      { campo: "km", caso: "cambio", desde: FECHA, anterior: 235, corregido: 236 },
    ]);
  });

  it.each([
    { cargado: "antes de cargar el cambio", primero: "correccion" },
    { cargado: "con el cambio ya cargado", primero: "cambio" },
  ])(
    "REQ-RED-022, REQ-RED-012: un km mal cargado, corregido $cargado que rige después: lo anterior al cambio es el corregido, y sale una sola vez",
    async ({ primero }) => {
      const motivo = "Mal leído";
      const corregirElKm = () =>
        e.escribir(`${CARGA}/correcciones-de-km-de-estaciones`, { estacionId, km: 236, enFecha: "2026-02-01", motivo });
      const cambiarElKm = () =>
        e.escribir(`${CORRIGE}/km-de-estaciones`, { estacionId, km: 237, vigenteDesde: "2026-03-01", motivo });
      for (const cargar of primero === "cambio" ? [cambiarElKm, corregirElKm] : [corregirElKm, cambiarElKm])
        await cargar();
      ({ actaId } = await registrar(FECHA));
      const [congelada] = (await confirmar(actaId)).estaciones;
      expect(congelada?.km).toBe(237);
      const km = congelada?.correcciones.map(({ caso, anterior, corregido }) => ({ caso, anterior, corregido }));
      expect(km).toHaveLength(2);
      expect(km).toEqual(
        expect.arrayContaining([
          { caso: "mal-cargado", anterior: 235, corregido: 236 },
          { caso: "cambio", anterior: 236, corregido: 237 },
        ]),
      );
    },
  );

  it("REQ-RED-022, REQ-RED-012: su tipo nuevo no entra ni frena la confirmación; el que rige ese mismo día, sí entra", async () => {
    await cambiar({ tipo: "apeadero" }, FECHA);
    ({ actaId } = await registrar(FECHA));
    await cambiar({ tipo: "puerto" }, "2026-06-11");
    const [congelada] = (await confirmar(actaId)).estaciones;
    expect(congelada?.tipo).toBe("apeadero");
    expect(congelada?.correcciones).toMatchObject([
      { campo: "tipo", caso: "cambio", desde: FECHA, anterior: { tipo: "estacion" }, corregido: { tipo: "apeadero" } },
    ]);
  });

  it("REQ-RED-022, REQ-RED-012: su posición nueva no entra ni frena la confirmación; la que rige ese mismo día, sí entra", async () => {
    await cambiar(lugar(31), FECHA);
    ({ actaId } = await registrar(FECHA));
    await cambiar(lugar(32), "2026-06-11");
    const [congelada] = (await confirmar(actaId)).estaciones;
    expect(congelada?.posicion).toMatchObject({ latitud: -31.391667 });
    expect(congelada?.correcciones).toMatchObject([
      { campo: "posicion", caso: "cambio", desde: FECHA, corregido: { latitud: -31.391667 } },
    ]);
  });
});
