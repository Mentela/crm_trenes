// Tablero de seguimiento y estado de situación de una línea (T1-34; REQ-SUC-034) contra PostgreSQL y MinIO reales
// (ADR 0006) con `fastify.inject`. El tablero lista los sucesos abiertos con sus relojes evaluados ahora; el estado de
// situación se emite sobre @crm/informes con una fecha de corte y emitirlo otra vez con el mismo corte da el mismo
// informe aunque después haya pasado algo. El alcance (empresa, línea y ramal) se filtra en la consulta. Cada
// escenario usa su propia empresa.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno, subcontratistaDe } from "../entorno.test-utils.ts";

let entorno: Entorno;

// Martes 10 de agosto de 2027, mediodía.
const HOY = "2027-08-10T12:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY), conAlmacen: true });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();
const TABLERO = "/sucesos/tablero";
const SITUACION = "/sucesos/estado-de-situacion";

/** Un descarrilamiento en Belgrano C3 que interrumpe la circulación, con los once datos del aviso completos. */
const descarrilamiento = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-08-09T08:00:00-03:00",
  horaConocimiento: "2027-08-09T08:10:00-03:00",
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: false,
  interrumpe: true,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [{ numero: "V-1", posicion: 3, estado: "descarrilado" }], detalle: "" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
  ...cambios,
});

/** Un incidente que no interrumpe: solo corre el reloj del expediente (5 días hábiles). */
const incidente = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 120,
  horaSuceso: "2027-08-03T10:00:00-03:00",
  horaConocimiento: "2027-08-03T10:05:00-03:00",
  clase: "incidente",
  gravedad: "incidente",
  interrumpe: false,
  ...cambios,
});

async function alta(usuario: Usuario, cuerpo: Record<string, unknown>) {
  const r = await pedir(usuario, "POST", "/sucesos", cuerpo);
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as { id: string; numero: string; version: number };
}

async function informado(usuario: Usuario, cambios: Record<string, unknown> = {}) {
  const { id, numero } = await alta(usuario, descarrilamiento(cambios));
  const r = await pedir(usuario, "POST", `/sucesos/${id}/informar`, { version: 1 });
  expect(r.statusCode, r.body).toBe(200);
  return { id, numero, version: r.json().version as number };
}

async function iniciarTrabajos(usuario: Usuario, id: string, version: number, inicioTrabajos: string) {
  const r = await pedir(usuario, "POST", `/sucesos/${id}/inicio-de-trabajos`, { inicioTrabajos, version });
  expect(r.statusCode, r.body).toBe(200);
  return r.json().version as number;
}

/** El cierre por la ruta exige el informe de investigación firmado y el expediente completo (T1-30): acá se fija. */
async function cerrar(id: string) {
  await sql`update sucesos.sucesos set estado = 'cerrado', cerrado_en = ${new Date(HOY)}, cerrado_por = 'usuario:prueba'
    where id = ${id}`.execute(entorno.db);
}

type RelojDelTablero = { clave: string; nombre: string; vence: string; cumplidoEn: string | null; estado: string };
type SucesoDelTablero = {
  id: string;
  numero: string;
  ramal: string;
  proximoVencimiento: string | null;
  relojes: RelojDelTablero[];
};

async function tablero(usuario: Usuario, consulta = "") {
  const r = await pedir(usuario, "GET", `${TABLERO}${consulta}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as { calculadoEn: string; sucesos: SucesoDelTablero[]; siguiente: string | null };
}

const relojDe = (s: SucesoDelTablero | undefined, clave: string) => s?.relojes.find((r) => r.clave === clave);

describe("tablero de seguimiento", () => {
  const empresa = "emp-tablero";
  const usuario = concesionarioDe(empresa);
  const ids: Record<"viejo" | "reciente" | "accidente" | "cerrado" | "otra", string> = {
    viejo: "",
    reciente: "",
    accidente: "",
    cerrado: "",
    otra: "",
  };

  beforeAll(async () => {
    ids.viejo = (
      await alta(
        usuario,
        incidente({ horaSuceso: "2027-07-20T10:00:00-03:00", horaConocimiento: "2027-07-20T10:05:00-03:00" }),
      )
    ).id;
    ids.reciente = (await alta(usuario, incidente({ ramal: "c14", km: 40 }))).id;
    const accidente = await informado(usuario);
    ids.accidente = accidente.id;
    const version = await iniciarTrabajos(usuario, accidente.id, accidente.version, "2027-08-09T10:00:00-03:00");
    const normalizado = await pedir(usuario, "POST", `/sucesos/${accidente.id}/normalizacion`, {
      normalizadoEn: "2027-08-10T11:00:00-03:00",
      version,
    });
    expect(normalizado.statusCode, normalizado.body).toBe(201);
    ids.cerrado = (await alta(usuario, incidente({ km: 300 }))).id;
    await cerrar(ids.cerrado);
    ids.otra = (await alta(concesionarioDe("emp-tablero-otra"), incidente())).id;
  });

  it("REQ-SUC-034: el tablero lista los sucesos abiertos con sus relojes en estado, ordenados por el vencimiento más próximo", async () => {
    const { calculadoEn, sucesos, siguiente } = await tablero(usuario);

    expect(calculadoEn).toBe(iso(HOY));
    expect(siguiente).toBeNull();
    // El cerrado no está.
    expect(sucesos.map((s) => s.id).sort()).toEqual([ids.viejo, ids.reciente, ids.accidente].sort());
    // Por el vencimiento más próximo de un reloj pendiente; el vencido hace semanas va primero.
    expect(sucesos[0]?.id).toBe(ids.viejo);
    const proximos = sucesos.map((s) => s.proximoVencimiento as string);
    expect(proximos).toEqual([...proximos].sort());

    const viejo = sucesos.find((s) => s.id === ids.viejo);
    expect(relojDe(viejo, "expediente")).toMatchObject({ nombre: "Presentar el expediente", estado: "vencido" });
    const reciente = sucesos.find((s) => s.id === ids.reciente);
    expect(relojDe(reciente, "expediente")).toMatchObject({
      vence: iso("2027-08-10T23:59:59.999-03:00"),
      estado: "por_vencer",
    });
    const accidente = sucesos.find((s) => s.id === ids.accidente);
    expect(relojDe(accidente, "restitucion")).toMatchObject({
      nombre: "Iniciar la restitución",
      cumplidoEn: iso("2027-08-09T10:00:00-03:00"),
      estado: "cumplido",
    });
    expect(relojDe(accidente, "restablecimiento")).toMatchObject({
      vence: iso("2027-08-10T08:10:00-03:00"),
      cumplidoEn: iso("2027-08-10T11:00:00-03:00"),
      estado: "cumplido_tarde",
    });
    expect(relojDe(accidente, "expediente")?.estado).toBe("en_curso");
    // Dentro de cada suceso, los relojes por vencimiento.
    for (const s of sucesos) {
      const vencen = s.relojes.map((r) => r.vence);
      expect(vencen).toEqual([...vencen].sort());
    }
  });

  it("REQ-SUC-034: el tablero se pagina con el cursor y mantiene el orden", async () => {
    const completo = (await tablero(usuario)).sucesos.map((s) => s.id);
    const vistos: string[] = [];
    let cursor: string | null = null;
    do {
      const pagina = await tablero(usuario, `?limite=1${cursor ? `&despuesDe=${encodeURIComponent(cursor)}` : ""}`);
      expect(pagina.sucesos.length).toBeLessThanOrEqual(1);
      vistos.push(...pagina.sucesos.map((s) => s.id));
      cursor = pagina.siguiente;
    } while (cursor);
    expect(vistos).toEqual(completo);

    const malo = await pedir(usuario, "GET", `${TABLERO}?despuesDe=cualquiera`);
    expect(malo.statusCode).toBe(400);
    // Un cursor armado a mano con una fecha que la base no entiende tampoco llega a la consulta.
    const armado = Buffer.from(`1|${ids.viejo}`).toString("base64url");
    expect((await pedir(usuario, "GET", `${TABLERO}?despuesDe=${armado}`)).statusCode).toBe(400);
  });

  it("REQ-SUC-034: el alcance va en la consulta: otra empresa no ve los sucesos y un subcontratista ve solo su ramal", async () => {
    const otra = await tablero(concesionarioDe("emp-tablero-otra"));
    expect(otra.sucesos.map((s) => s.id)).toEqual([ids.otra]);

    const sub = await tablero(subcontratistaDe(empresa, ["c14"]));
    expect(sub.sucesos.map((s) => s.id)).toEqual([ids.reciente]);

    const filtrado = await tablero(usuario, "?ramal=c14");
    expect(filtrado.sucesos.map((s) => s.id)).toEqual([ids.reciente]);
    expect((await tablero(usuario, "?linea=urquiza")).sucesos).toEqual([]);

    // La CNRT lee todas las empresas, en solo lectura.
    const cnrt = await tablero(CNRT, `?limite=200`);
    expect(cnrt.sucesos.map((s) => s.id)).toEqual(expect.arrayContaining([ids.viejo, ids.reciente]));
  });

  it("REQ-SUC-034: sin token, 401", async () => {
    const r = await entorno.app.inject({ method: "GET", url: TABLERO });
    expect(r.statusCode).toBe(401);
  });
});

describe("estado de situación de una línea", () => {
  const empresa = "emp-situacion";
  const usuario = concesionarioDe(empresa);
  const CORTE = "2027-08-09T20:00:00-03:00";
  let accidente: { id: string; numero: string; version: number };

  beforeAll(async () => {
    accidente = await informado(usuario);
  });

  it("REQ-SUC-034: el estado de situación se emite con fecha de corte y emitirlo otra vez con el mismo corte da el mismo contenido", async () => {
    const emitido = await pedir(usuario, "POST", SITUACION, { linea: "belgrano", corte: CORTE });
    expect(emitido.statusCode, emitido.body).toBe(201);
    const informe = emitido.json();
    expect(informe).toEqual({
      id: expect.stringMatching(/^inf_/),
      linea: "belgrano",
      corte: iso(CORTE),
      plantilla: "estado-de-situacion-de-sucesos",
      version: 1,
      huella: expect.stringMatching(/^[0-9a-f]{64}$/),
      huellaDatos: expect.stringMatching(/^[0-9a-f]{64}$/),
      emitidoEn: iso(HOY),
      nuevo: true,
    });
    expect(emitido.headers.location).toBe(`${SITUACION}/${informe.id}`);

    // Después del corte: empiezan los trabajos y entra otro suceso.
    await iniciarTrabajos(usuario, accidente.id, accidente.version, "2027-08-09T21:00:00-03:00");
    await alta(
      usuario,
      descarrilamiento({ horaSuceso: "2027-08-10T09:00:00-03:00", horaConocimiento: "2027-08-10T09:05:00-03:00" }),
    );

    const otraVez = await pedir(usuario, "POST", SITUACION, { linea: "belgrano", corte: CORTE });
    expect(otraVez.statusCode, otraVez.body).toBe(200);
    expect(otraVez.json()).toEqual({ ...informe, nuevo: false });

    // El contenido a ese corte: solo el accidente, con la restitución todavía corriendo.
    const datos = await pedir(usuario, "GET", `${SITUACION}?linea=belgrano&corte=${encodeURIComponent(CORTE)}`);
    expect(datos.statusCode, datos.body).toBe(200);
    expect(datos.json()).toMatchObject({ empresa, linea: "belgrano", corte: iso(CORTE), resumen: { sucesos: 1 } });
    const [suceso] = datos.json().sucesos;
    expect(suceso).toMatchObject({ numero: accidente.numero, ramal: "c3", km: 210.5 });
    expect(suceso.relojes.find((r: RelojDelTablero) => r.clave === "restitucion")).toMatchObject({
      estado: "en_curso",
      cumplidoEn: null,
    });

    // El PDF guardado es el que se registró.
    expect((await pedir(usuario, "GET", `${SITUACION}/${informe.id}`)).json()).toEqual({
      ...informe,
      nuevo: undefined,
    });
    const pdf = await pedir(usuario, "GET", `${SITUACION}/${informe.id}/pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(createHash("sha256").update(pdf.rawPayload).digest("hex")).toBe(informe.huella);

    // La emisión queda auditada una sola vez.
    expect((await entorno.auditados(`sucesos.estado-de-situacion/${informe.id}`)).map((a) => a.accion)).toEqual([
      "emitir",
    ]);

    // Con un corte posterior, el contenido cambia: otro informe.
    const ahora = await pedir(usuario, "POST", SITUACION, { linea: "belgrano", corte: HOY });
    expect(ahora.statusCode, ahora.body).toBe(201);
    expect(ahora.json().id).not.toBe(informe.id);
    const alDia = (await pedir(usuario, "GET", `${SITUACION}?linea=belgrano&corte=${encodeURIComponent(HOY)}`)).json();
    expect(alDia.resumen.sucesos).toBe(2);
  });

  it("REQ-SUC-034: un usuario de otra empresa no ve los sucesos ni el estado de situación", async () => {
    const emitido = await pedir(usuario, "POST", SITUACION, { linea: "belgrano", corte: "2027-08-09T22:00:00-03:00" });
    expect(emitido.statusCode, emitido.body).toBe(201);
    const { id } = emitido.json();
    const otra = concesionarioDe("emp-situacion-otra");

    expect((await pedir(otra, "GET", `${SITUACION}/${id}`)).statusCode).toBe(404);
    expect((await pedir(otra, "GET", `${SITUACION}/${id}/pdf`)).statusCode).toBe(404);
    const suyo = await pedir(otra, "GET", `${SITUACION}?linea=belgrano&corte=${encodeURIComponent(HOY)}`);
    expect(suyo.statusCode, suyo.body).toBe(200);
    expect(suyo.json()).toMatchObject({ empresa: "emp-situacion-otra", resumen: { sucesos: 0 }, sucesos: [] });
    // Pedir el de otra empresa por nombre tampoco sirve.
    const ajeno = await pedir(
      otra,
      "GET",
      `${SITUACION}?linea=belgrano&corte=${encodeURIComponent(HOY)}&empresa=${empresa}`,
    );
    expect(ajeno.statusCode).toBe(404);
  });

  it("REQ-SUC-034: el estado de situación es de toda la línea: un subcontratista de un ramal no lo emite ni lo lee", async () => {
    const sub = subcontratistaDe(empresa, ["c3"]);
    expect((await pedir(sub, "POST", SITUACION, { linea: "belgrano", corte: CORTE })).statusCode).toBe(404);
    expect((await pedir(sub, "GET", `${SITUACION}?linea=belgrano&corte=${encodeURIComponent(CORTE)}`)).statusCode).toBe(
      404,
    );
  });

  it("REQ-SUC-034: la CNRT lee el estado de situación de una empresa pero no lo emite", async () => {
    expect((await pedir(CNRT, "POST", SITUACION, { linea: "belgrano", corte: CORTE })).statusCode).toBe(403);
    const leido = await pedir(
      CNRT,
      "GET",
      `${SITUACION}?linea=belgrano&corte=${encodeURIComponent(CORTE)}&empresa=${empresa}`,
    );
    expect(leido.statusCode, leido.body).toBe(200);
    expect(leido.json().resumen.sucesos).toBe(1);
  });

  it("REQ-SUC-034: el corte no puede ser posterior a ahora y tiene que ser un instante con zona", async () => {
    const futuro = await pedir(usuario, "POST", SITUACION, { linea: "belgrano", corte: "2027-08-11T00:00:00-03:00" });
    expect(futuro.statusCode).toBe(422);
    const sinZona = await pedir(usuario, "POST", SITUACION, { linea: "belgrano", corte: "2027-08-09T20:00:00" });
    expect(sinZona.statusCode).toBe(400);
  });
});
