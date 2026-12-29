// El cursor del tablero lleva el próximo vencimiento con los microsegundos que guarda la base (T1-429; REQ-SUC-034;
// SO-PE-001 V.7): por la API y como `crm_app` (ADR 0011), contra PostgreSQL real (ADR 0006). Las rutas calculan los
// vencimientos al milisegundo; los de estos tests se ponen en la base, que admite microsegundos.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, expect, it } from "vitest";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo("2027-08-10T12:00:00-03:00") });
  entorno.dependencias.db = entorno.base.dbApp;
}, 120_000);

afterAll(() => entorno?.cerrar());

type Pagina = { sucesos: { id: string; proximoVencimiento: string | null }[]; siguiente: string | null };

const pedirTablero = (usuario: Usuario, despuesDe?: string | null) =>
  entorno.pedir(
    usuario,
    "GET",
    `/sucesos/tablero?limite=1${despuesDe ? `&despuesDe=${encodeURIComponent(despuesDe)}` : ""}`,
  );

async function pagina(usuario: Usuario, despuesDe?: string | null): Promise<Pagina> {
  const r = await pedirTablero(usuario, despuesDe);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}

/** Un incidente que no interrumpe: su único reloj es el del expediente. Con `vence`, vence en ese instante. */
async function conVencimiento(usuario: Usuario, vence: string | null): Promise<string> {
  const r = await entorno.pedir(usuario, "POST", "/sucesos", {
    linea: "belgrano",
    ramal: "c3",
    km: 120,
    horaSuceso: "2027-08-03T10:00:00-03:00",
    horaConocimiento: "2027-08-03T10:05:00-03:00",
    clase: "incidente",
    gravedad: "incidente",
    interrumpe: false,
  });
  expect(r.statusCode, r.body).toBe(201);
  const { id } = r.json() as { id: string };
  const cambio = vence ? sql`vence = ${vence}::timestamptz` : sql`cumplido_en = inicio`;
  const { rows } = await sql`update sucesos.relojes_del_suceso set ${cambio} where suceso_id = ${id}
    returning id`.execute(entorno.dependencias.db);
  expect(rows).toHaveLength(1);
  return id;
}

/** Los sucesos de tantas páginas de uno como se pidan, y el cursor de la última. */
async function recorrer(usuario: Usuario, paginas: number) {
  const vistos: Pagina["sucesos"] = [];
  let siguiente: string | null = null;
  for (let i = 0; i < paginas; i++) {
    const p: Pagina = await pagina(usuario, siguiente);
    vistos.push(...p.sucesos);
    siguiente = p.siguiente;
  }
  return { vistos, siguiente };
}

const token = (campos: string[]) => Buffer.from(campos.join("|")).toString("base64url");
const camposDe = (cursor: string | null) =>
  Buffer.from(cursor ?? "", "base64url")
    .toString("utf8")
    .split("|");

it("REQ-SUC-034: la API de estos tests atiende como crm_app", async () => {
  const { rows } = await sql`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

it("REQ-SUC-034: dos vencimientos del mismo milisegundo y distinto microsegundo no repiten ni omiten un suceso", async () => {
  const usuario = concesionarioDe("emp-cursor-tablero");
  const ids: string[] = [];
  // Una cota cortada al milisegundo repite el primero; redondeada hacia arriba omitiría el segundo.
  for (const us of ["123400", "123900", "124000"]) {
    ids.push(await conVencimiento(usuario, `2027-08-11T15:00:00.${us}Z`));
  }
  const { vistos, siguiente } = await recorrer(usuario, ids.length);
  expect(vistos.map((s) => s.id)).toEqual(ids);
  expect(siguiente).toBeNull();
  // Lo que se muestra sigue al milisegundo: los microsegundos van solo en el cursor.
  expect(vistos[0]?.proximoVencimiento).toBe("2027-08-11T15:00:00.123Z");
});

it("REQ-SUC-034: los sucesos sin relojes pendientes van al final y también se recorren de a uno", async () => {
  const usuario = concesionarioDe("emp-cursor-sin-pendientes");
  const sinPendientes = [await conVencimiento(usuario, null), await conVencimiento(usuario, null)].sort();
  const primero = await conVencimiento(usuario, "2027-08-11T15:00:00.123400Z");
  const { vistos, siguiente } = await recorrer(usuario, 3);
  expect(vistos.map((s) => s.id)).toEqual([primero, ...sinPendientes]);
  expect(vistos.map((s) => s.proximoVencimiento)).toEqual(["2027-08-11T15:00:00.123Z", null, null]);
  expect(siguiente).toBeNull();
});

it("REQ-SUC-034: un cursor del formato anterior, que no se decodifica o con un campo inválido responde 400", async () => {
  const usuario = concesionarioDe("emp-cursor-tablero-formato");
  for (const us of ["123400", "123900"]) await conVencimiento(usuario, `2027-08-11T15:00:00.${us}Z`);
  const bueno = (await pagina(usuario)).siguiente ?? "";
  const [vence = "", id = ""] = camposDe(bueno);
  expect(vence).toBe("2027-08-11T15:00:00.123400Z");

  const malos = {
    "formato anterior (con milisegundos)": token(["2027-08-11T15:00:00.123Z", id]),
    "no se decodifica": "%%%",
    "con un signo de más": `${bueno}!`,
    "sin id": token([vence]),
    "con un campo de más": token([vence, id, "x"]),
    "vencimiento que no es hora": token(["mañana", id]),
    "día inexistente": token(["2027-02-31T11:00:00.000000Z", id]),
    "mes inexistente": token(["2027-13-01T11:00:00.000000Z", id]),
    "hora 24": token(["2027-08-11T24:00:00.000000Z", id]),
    "año cero": token(["0000-01-01T11:00:00.000000Z", id]),
    "id de otro tipo": token([vence, nuevoId("evi")]),
    "id sin forma de id": token([vence, "suc_1"]),
    "id con un salto de línea": token([vence, `${id}\n`]),
  };
  for (const [caso, malo] of Object.entries(malos)) {
    const r = await pedirTablero(usuario, malo);
    expect(r.statusCode, `${caso}: ${r.body}`).toBe(400);
    expect(r.json().codigo, caso).toBe("cursor-invalido");
  }
});
