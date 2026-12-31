// REQ-ACC-021 (ADR 0009 §3): qué verificación de STC vale cuando llegan en cualquier orden y con cualquier fecha. La tabla
// entera de `consultaDeUnidades` (`../aplicacion/materialRodante.ts`), por la ruta y atendida como `crm_app`. Lo esperado está
// escrito a mano, con una regla: ante la duda, la formación no es apta.
import { randomUUID } from "node:crypto";
import type { Evento } from "@crm/eventos";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { ayudas } from "../fiscalizacion.test-utils.ts";
import { crearSuscriptoresDeAcceso } from "../worker.ts";

const { concesionarioA } = USUARIOS;
const UNIDADES = "/acceso/material-rodante";
const DIA = "2027-06-01T";
const FUTURA = "2027-06-20T12:00:00-03:00";
/** Las verificaciones de un caso se reciben a estas horas: más cerca entre sí que los 5 minutos que se toleran. */
const RECIBIDAS = ["10:00:00", "10:02:00", "10:04:00"];
const ESE_DIA = `${DIA}10:05:00-03:00`;
const PASADA_LA_FUTURA = ["2027-06-20T12:00:01-03:00", "2027-08-01T12:00:00-03:00"];

/** De cuándo dice ser cada una, según cuándo se recibe. Dos «vieja» o dos «futura» dicen el mismo instante: es un empate. */
const FECHAS = {
  aTiempo: (recibida: Date) => new Date(recibida.getTime() - 10_000),
  adelantada: (recibida: Date) => new Date(recibida.getTime() + 3 * 60_000),
  futura: () => new Date(FUTURA),
  vieja: () => new Date(`${DIA}09:30:00-03:00`),
};
type Cuando = keyof typeof FECHAS;
type Verificacion = `${"si" | "no"} ${Cuando}` | [compatible: "si" | "no", verificadaEn: string];

let entorno: Entorno;
let norte: string;
let creadas = 0;
const { pedir, hacer, operador, acreditar } = ayudas(() => entorno);

beforeAll(async () => {
  entorno = await prepararEntorno({ bucket: "crm-pruebas-acceso-orden-de-stc" });
  // Todas las locomotoras se preparan a la misma hora: acá el tope de cargas no es lo que se prueba.
  const sinTope = { cargas: 10_000, ventanaMs: 60_000 };
  entorno.dependencias.limitesDeCargas = { porPersona: sinTope, porOperador: sinTope, porRenovacion: sinTope };
  entorno.reloj.fijar(`${DIA}09:00:00-03:00`);
  norte = await operador("cargas-norte");
  await hacer(concesionarioA, "/acceso/diametros-minimos", {
    tipo: "locomotora",
    minimoMm: 800,
    fundamento: "Norma de ruedas",
    rigeDesde: "2027-06-01",
  });
}, 60_000);
afterAll(() => entorno?.cerrar());

/** Una locomotora con todo en regla hasta 2028: lo único que puede cambiar es lo que diga STC. */
async function locomotora() {
  entorno.reloj.fijar(`${DIA}09:00:00-03:00`);
  const identificacion = `L-${++creadas}`;
  const unidad = { operadorId: norte, identificacion, tipo: "locomotora", taraKg: 108_000 };
  const { id } = await hacer(concesionarioA, UNIDADES, unidad);
  await acreditar(`${UNIDADES}/${id}`, "habilitacion", { venceEl: "2028-01-01" });
  await acreditar(`${UNIDADES}/${id}`, "certificacion-tecnica", { venceEl: null });
  const equipo = await acreditar(`${UNIDADES}/${id}`, "equipo-compatible", { venceEl: null });
  await hacer(concesionarioA, `${UNIDADES}/${id}/mediciones`, { diametroMm: 850, medidaEl: "2027-06-01" });
  return { id, identificacion, equipo };
}

async function recibir(identificacion: string, verificaciones: readonly Verificacion[]) {
  const [suscriptor] = crearSuscriptoresDeAcceso({
    concesion: entorno.dependencias.concesion,
    reloj: entorno.reloj,
  });
  for (const [i, verificacion] of verificaciones.entries()) {
    const recibida = new Date(`${DIA}${RECIBIDAS[i]}-03:00`);
    const [compatible, cuando] = typeof verificacion === "string" ? verificacion.split(" ") : verificacion;
    const verificadaEn =
      typeof verificacion === "string" ? FECHAS[cuando as Cuando](recibida) : new Date(cuando as string);
    entorno.reloj.fijar(recibida);
    const datos: object = {
      operador: "cargas-norte",
      locomotora: identificacion,
      identificador: "TERM-1",
      version: "3.2",
      compatible: compatible === "si",
      ultimaVerificacion: verificadaEn.toISOString(),
    };
    const evento = { id: randomUUID(), tipo: "stc.terminal.compatibilidad", version: 1, datos } as Evento;
    await entorno.db.transaction().execute(async (trx) => {
      await suscriptor?.manejar(evento, trx as never);
    });
  }
}

/** La causa por la que no es apta a esa hora (`null`, es apta): la misma en la unidad y en la formación. */
async function causaA(instante: string, id: string, identificacion: string): Promise<string | null> {
  entorno.reloj.fijar(instante);
  const unidad = (await pedir(concesionarioA, "GET", `${UNIDADES}/${id}`)).json();
  const url = `/acceso/operadores/${norte}/formacion?unidades=${identificacion}`;
  const evaluada = (await pedir(concesionarioA, "GET", url)).json();
  expect(evaluada).toMatchObject({ apta: unidad.habilitada, unidades: [{ faltas: unidad.faltas }] });
  expect(unidad.faltas.length).toBeLessThanOrEqual(1);
  if (unidad.faltas.length === 0) return null;
  expect(unidad.faltas[0].condicion).toBe("equipo-compatible");
  return unidad.faltas[0].causa;
}

/** Lo que se recibe, en orden de llegada; si es apta ese día, y si lo es pasada la fecha de la futura sin que llegue otra. */
type Caso = [verificaciones: Verificacion[], eseDia: "apta" | "no", despues: "apta" | "no"];

const comprobar = async (verificaciones: readonly Verificacion[], eseDia: string, despues: string) => {
  const { id, identificacion } = await locomotora();
  await recibir(identificacion, verificaciones);
  const esperada = (que: string) => (que === "apta" ? null : "incompatible");
  expect(await causaA(ESE_DIA, id, identificacion), "ese día").toBe(esperada(eseDia));
  for (const instante of PASADA_LA_FUTURA) {
    expect(await causaA(instante, id, identificacion), instante).toBe(esperada(despues));
  }
};

describe("un compatible y un incompatible, en los dos órdenes de llegada", () => {
  const PRIMERO_LA_INCOMPATIBLE: Caso[] = [
    [["no aTiempo", "si aTiempo"], "apta", "apta"],
    [["no aTiempo", "si adelantada"], "apta", "apta"],
    [["no aTiempo", "si futura"], "no", "apta"],
    [["no aTiempo", "si vieja"], "no", "no"],
    // La que reemplazó el recorte a la recepción: decidía la llegada y no la verificación.
    [["no adelantada", "si aTiempo"], "no", "no"],
    [["no adelantada", "si adelantada"], "apta", "apta"],
    [["no adelantada", "si futura"], "no", "no"],
    [["no adelantada", "si vieja"], "no", "no"],
    [["no futura", "si aTiempo"], "apta", "apta"],
    [["no futura", "si adelantada"], "apta", "apta"],
    [["no futura", "si futura"], "no", "no"],
    [["no futura", "si vieja"], "no", "no"],
    [["no vieja", "si aTiempo"], "apta", "apta"],
    [["no vieja", "si adelantada"], "apta", "apta"],
    [["no vieja", "si futura"], "no", "apta"],
    [["no vieja", "si vieja"], "no", "no"],
  ];
  const PRIMERO_LA_COMPATIBLE: Caso[] = [
    [["si aTiempo", "no aTiempo"], "no", "no"],
    [["si aTiempo", "no adelantada"], "no", "no"],
    [["si aTiempo", "no futura"], "no", "no"],
    [["si aTiempo", "no vieja"], "apta", "apta"],
    // Verificada, por nuestro reloj, después de recibir la compatible: que aquella diga una hora posterior no alcanza.
    [["si adelantada", "no aTiempo"], "no", "no"],
    [["si adelantada", "no adelantada"], "no", "no"],
    [["si adelantada", "no futura"], "no", "no"],
    [["si adelantada", "no vieja"], "apta", "apta"],
    [["si futura", "no aTiempo"], "no", "no"],
    [["si futura", "no adelantada"], "no", "no"],
    [["si futura", "no futura"], "no", "no"],
    [["si futura", "no vieja"], "no", "no"],
    [["si vieja", "no aTiempo"], "no", "no"],
    [["si vieja", "no adelantada"], "no", "no"],
    [["si vieja", "no futura"], "no", "no"],
    [["si vieja", "no vieja"], "no", "no"],
  ];
  it.each([...PRIMERO_LA_INCOMPATIBLE, ...PRIMERO_LA_COMPATIBLE])(
    "REQ-ACC-021: STC informa %j: ese día, %s; después, %s",
    comprobar,
  );
});

describe("tres, empates y futuras de distinta fecha", () => {
  const CASOS: Caso[] = [
    [["no adelantada", "si aTiempo", "si adelantada"], "apta", "apta"],
    [["si adelantada", "no aTiempo", "si aTiempo"], "apta", "apta"],
    [["si aTiempo", "no adelantada", "si aTiempo"], "no", "no"],
    [["no futura", "si aTiempo", "no vieja"], "apta", "apta"],
    [["no futura", "si aTiempo", "no aTiempo"], "no", "no"],
    [["no aTiempo", "si futura", "si vieja"], "no", "no"],
    [["no aTiempo", "si futura", "si futura"], "no", "apta"],
    [["si aTiempo", "si futura", "no vieja"], "apta", "apta"],
    [["si adelantada", "si futura", "no aTiempo"], "no", "no"],
    [["no vieja", "no futura", "si futura"], "no", "no"],
    // El mismo instante: gana la incompatible, llegue antes o después.
    [
      [
        ["no", `${DIA}09:59:00-03:00`],
        ["si", `${DIA}09:59:00-03:00`],
      ],
      "no",
      "no",
    ],
    [
      [
        ["si", `${DIA}09:59:00-03:00`],
        ["no", `${DIA}09:59:00-03:00`],
      ],
      "no",
      "no",
    ],
    [
      [
        ["no", `${DIA}10:03:00-03:00`],
        ["si", `${DIA}10:03:00-03:00`],
      ],
      "no",
      "no",
    ],
    // La reproducida en la revisión, con un minuto entre las dos fechas.
    [
      [
        ["no", `${DIA}10:03:00-03:00`],
        ["si", `${DIA}10:02:00-03:00`],
      ],
      "no",
      "no",
    ],
    // Una compatible futura levanta a una incompatible futura solo si además dice ser posterior.
    [["no futura", ["si", "2027-06-10T12:00:00-03:00"]], "no", "no"],
    [[["no", "2027-06-10T12:00:00-03:00"], "si futura"], "no", "apta"],
  ];
  it.each(CASOS)("REQ-ACC-021: STC informa %j: ese día, %s; después, %s", comprobar);
});

it("REQ-ACC-021: revocar el equipo después de recibir una verificación adelantada cuenta en el acto, no cuando pasan esos minutos", async () => {
  const { id, identificacion, equipo } = await locomotora();
  await recibir(identificacion, ["si adelantada"]);
  expect(await causaA(`${DIA}10:00:30-03:00`, id, identificacion)).toBeNull();
  entorno.reloj.fijar(`${DIA}10:01:00-03:00`);
  await hacer(concesionarioA, `/acceso/evidencias/${equipo}/revocacion`, { motivo: "No transmite" });
  for (const instante of [ESE_DIA, ...PASADA_LA_FUTURA]) {
    expect(await causaA(instante, id, identificacion), instante).toBe("revocada");
  }
});
