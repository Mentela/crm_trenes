// Estado de situación al corte por hora de carga (T1-141; REQ-SUC-034) contra PostgreSQL y MinIO reales (ADR 0006),
// con `fastify.inject`. Lo que se carga después del corte no entra en el estado a ese corte aunque la hora del hecho sea
// anterior: ni el suceso ni el cumplimiento de un reloj. La hora de carga la pone la base (`registrado_en` del suceso y
// del reloj, `cumplimiento_registrado_en`), así que este escenario corre con la hora real y no con `relojFijo`: el
// corte cae entre dos cargas de verdad.
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { crearRedEnMemoria, tramo } from "../redEnMemoria.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: { ahora: () => new Date() },
    conAlmacen: true,
    // La concesión y el tramo rigen desde antes del escenario, que corre en la fecha de hoy.
    concesion: { tomaDePosesion: new Date("2020-01-01T00:00:00-03:00"), finDeConcesion: "2070-12-31" },
    red: crearRedEnMemoria([tramo("c3", 0, 600, { vigenteDesde: "2020-01-01" })]),
  });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const SITUACION = "/sucesos/estado-de-situacion";
const HORA_MS = 3_600_000;
const haceHoras = (horas: number) => new Date(Date.now() - horas * HORA_MS).toISOString();
/** Que la hora de carga siguiente sea estrictamente posterior a la anterior (las horas van al milisegundo). */
const pasaUnMomento = () => new Promise((listo) => setTimeout(listo, 20));

/** Un descarrilamiento en Belgrano C3 que interrumpe la circulación, con los once datos del aviso completos. */
const descarrilamiento = (horaSuceso: string, horaConocimiento: string) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso,
  horaConocimiento,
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
});

async function alta(usuario: Usuario, cuerpo: Record<string, unknown>) {
  const r = await pedir(usuario, "POST", "/sucesos", cuerpo);
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as { id: string; numero: string; version: number };
}

type Reloj = { clave: string; estado: string; cumplidoEn: string | null };
type Datos = { resumen: { sucesos: number }; sucesos: { numero: string; relojes: Reloj[] }[] };

async function datosAl(usuario: Usuario, corte: string) {
  const r = await pedir(usuario, "GET", `${SITUACION}?linea=belgrano&corte=${encodeURIComponent(corte)}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json() as Datos;
}

const restitucion = (datos: Datos, numero: string) =>
  datos.sucesos.find((s) => s.numero === numero)?.relojes.find((r) => r.clave === "restitucion");

describe("estado de situación al corte por hora de carga", () => {
  it("REQ-SUC-034: un hito con hora del hecho anterior al corte pero cargado después no aparece en el estado al corte, ni un suceso cargado después, y el contenido y su huella no cambian al cargarlos", async () => {
    const usuario = concesionarioDe("emp-situacion-carga");
    const accidente = await alta(usuario, descarrilamiento(haceHoras(48), haceHoras(47.9)));

    await pasaUnMomento();
    const corte = new Date().toISOString();
    await pasaUnMomento();

    const alCorte = await datosAl(usuario, corte);
    expect(alCorte.resumen.sucesos).toBe(1);
    // La restitución (técnico 8.3.1) venció sin el inicio de los trabajos, que todavía no se cargó.
    expect(restitucion(alCorte, accidente.numero)?.cumplidoEn).toBeNull();
    expect(restitucion(alCorte, accidente.numero)?.estado).toBe("vencido");
    const emitido = await pedir(usuario, "POST", SITUACION, { linea: "belgrano", corte });
    expect(emitido.statusCode, emitido.body).toBe(201);

    // Después del corte se carga el inicio de los trabajos de una hora anterior al corte y otro suceso también
    // anterior al corte.
    const inicioTrabajos = haceHoras(47);
    const inicio = await pedir(usuario, "POST", `/sucesos/${accidente.id}/inicio-de-trabajos`, {
      inicioTrabajos,
      version: accidente.version,
    });
    expect(inicio.statusCode, inicio.body).toBe(200);
    const tardio = await alta(usuario, descarrilamiento(haceHoras(24), haceHoras(23.9)));

    // Al mismo corte, el mismo contenido y el mismo informe (misma huella de los datos).
    expect(await datosAl(usuario, corte)).toEqual(alCorte);
    const otraVez = await pedir(usuario, "POST", SITUACION, { linea: "belgrano", corte });
    expect(otraVez.statusCode, otraVez.body).toBe(200);
    expect(otraVez.json()).toEqual({ ...emitido.json(), nuevo: false });

    // Al día, lo cargado cuenta: la restitución cumplida y los dos sucesos.
    await pasaUnMomento();
    const alDia = await datosAl(usuario, new Date().toISOString());
    expect(alDia.resumen.sucesos).toBe(2);
    expect(alDia.sucesos.map((s) => s.numero)).toContain(tardio.numero);
    expect(restitucion(alDia, accidente.numero)).toMatchObject({ estado: "cumplido", cumplidoEn: inicioTrabajos });
  });
});
