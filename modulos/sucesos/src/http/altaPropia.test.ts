// Verificación del alta propia (T1-327): cuando el alta del aviso falla sin respuesta (5xx o sin red), la pantalla busca
// si quedó registrada antes de reenviarla. Contra PostgreSQL real (ADR 0006) con `fastify.inject`; cada escenario usa
// su propia empresa. Autoriza como el resto del módulo: permiso de alta, la empresa y el alcance de quien lo cargó. La
// coincidencia es estricta: todo el contenido guardado del alta, normalizado como al
// guardarla, y registrada después del primer envío según el reloj de la base.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno, subcontratistaDe } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo("2027-06-15T12:00:00-03:00") });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);

const RUTA = "/sucesos/altas-propias/verificacion";

/** Lo mínimo para el alta en Belgrano C3. */
const aviso = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-05-02T14:00:00-03:00",
  horaConocimiento: "2027-05-02T14:10:00-03:00",
  clase: "incidente",
  gravedad: "incidente",
  interrumpe: false,
  ...cambios,
});

/** Un aviso con todos los datos que se guardan (los once, la clasificación y el conductor y el jefe de tren). */
const avisoCompleto = (cambios: Record<string, unknown> = {}) =>
  aviso({
    clase: "accidente",
    categoria: "descarrilamiento",
    gravedad: "accidente_leve",
    victimas: { fatales: 0, heridosGraves: 1, heridosLeves: 2 },
    interrumpe: true,
    marcas: { incendio: false, derrame: true, danoAmbiental: false },
    afectaViaPrincipal: true,
    tren: "2410",
    locomotora: "A-912",
    conductor: { nombre: "Legajo 1234" },
    jefeTren: { nombre: "Legajo 5678" },
    origen: "Rosario",
    destino: "Tucumán",
    magnitud: { vagones: [], detalle: "Vagones 4 y 5" },
    danosViaM: 12.5,
    clima: "Despejado",
    accesoVehicular: false,
    noAplica: [{ dato: "otros_datos", fundamento: "No hay más datos en el aviso" }],
    ...cambios,
  });

/** Un minuto desde el primer envío: lo habitual al tocar «Verificar y reenviar». */
const UN_MINUTO = 60_000;

const verificar = (usuario: Usuario, alta: Record<string, unknown>, transcurridoMs: number = UN_MINUTO) =>
  pedir(usuario, "POST", RUTA, { alta, transcurridoMs });

async function alta(usuario: Usuario, cuerpo: Record<string, unknown>) {
  const respuesta = await pedir(usuario, "POST", "/sucesos", cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const idsDe = async (usuario: Usuario, cuerpo: Record<string, unknown>, transcurridoMs = UN_MINUTO) => {
  const respuesta = await verificar(usuario, cuerpo, transcurridoMs);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json().sucesos.map((s: { id: string }) => s.id);
};

describe("verificación del alta propia (T1-327)", () => {
  it("REQ-SUC-001: encuentra el alta de quien la cargó por ramal, km y las dos horas, con su número y versión", async () => {
    const usuario = concesionarioDe("emp-verif-1");
    const creado = await alta(usuario, aviso());
    const respuesta = await verificar(usuario, aviso());
    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json().sucesos).toEqual([
      expect.objectContaining({ id: creado.id, numero: creado.numero, version: 1, estado: "registrado" }),
    ]);
    expect(await idsDe(usuario, aviso({ km: 210.6 }))).toEqual([]);
    expect(await idsDe(usuario, aviso({ horaSuceso: "2027-05-02T14:01:00-03:00" }))).toEqual([]);
    expect(await idsDe(usuario, aviso({ horaConocimiento: "2027-05-02T14:11:00-03:00" }))).toEqual([]);
    expect(await idsDe(usuario, aviso({ ramal: "c14" }))).toEqual([]);
  });

  it("REQ-SUC-001: la misma hora escrita con otra zona es el mismo instante y encuentra el alta", async () => {
    const usuario = concesionarioDe("emp-verif-zona");
    const creado = await alta(usuario, aviso({ km: 12 }));
    const ids = await idsDe(
      usuario,
      aviso({ km: 12, horaSuceso: "2027-05-02T17:00:00Z", horaConocimiento: "2027-05-02T17:10:00Z" }),
    );
    expect(ids).toEqual([creado.id]);
  });

  it("REQ-SUC-001: otro usuario de la misma empresa no encuentra el alta ajena", async () => {
    const duenio = concesionarioDe("emp-verif-2");
    await alta(duenio, aviso());
    const otro: Usuario = { ...concesionarioDe("emp-verif-2"), id: "u-otro-emp-verif-2" };
    expect(await idsDe(otro, aviso())).toEqual([]);
  });

  it("REQ-SUC-001: el mismo usuario desde otra empresa no encuentra el alta de la primera", async () => {
    const duenio = concesionarioDe("emp-verif-3");
    await alta(duenio, aviso());
    const desdeOtraEmpresa: Usuario = {
      ...concesionarioDe("emp-verif-3-bis"),
      id: duenio.id,
      alcance: { ...duenio.alcance, empresas: ["emp-verif-3-bis"] },
    };
    expect(await idsDe(desdeOtraEmpresa, aviso())).toEqual([]);
  });

  it("REQ-SUC-001: fuera del `filtroDeAlcance` (el ramal ya no es suyo) no encuentra el alta", async () => {
    const enC14 = subcontratistaDe("emp-verif-4", ["c14"]);
    const creado = await alta(enC14, aviso({ ramal: "c14", km: 20 }));
    expect(await idsDe(enC14, aviso({ ramal: "c14", km: 20 }))).toEqual([creado.id]);
    const sinC14: Usuario = { ...enC14, alcance: { ...enC14.alcance, ramales: ["c3"] } };
    expect(await idsDe(sinC14, aviso({ ramal: "c14", km: 20 }))).toEqual([]);
  });

  it("REQ-SUC-001: exige el permiso de alta de sucesos y la consulta completa", async () => {
    expect((await verificar(CNRT, aviso())).statusCode).toBe(403);
    const usuario = concesionarioDe("emp-verif-5");
    expect((await pedir(usuario, "POST", RUTA, { alta: { ramal: "c3", km: 1 }, transcurridoMs: 0 })).statusCode).toBe(
      400,
    );
    expect((await verificar(usuario, aviso({ horaSuceso: "ayer a la tarde" }))).statusCode).toBe(400);
  });

  it("REQ-SUC-001: un alta con km de más de tres decimales se encuentra, con el km llevado a la milésima como al guardarla", async () => {
    const usuario = concesionarioDe("emp-verif-km");
    const creado = await alta(usuario, aviso({ km: 210.12345 }));
    expect(creado.km).toBe(210.123);
    expect(await idsDe(usuario, aviso({ km: 210.12345 }))).toEqual([creado.id]);
    expect(await idsDe(usuario, aviso({ km: 210.1234 }))).toEqual([creado.id]);
    expect(await idsDe(usuario, aviso({ km: 210.124 }))).toEqual([]);
  });

  it("REQ-SUC-001: compara todo el contenido guardado del alta, normalizado como al guardarla", async () => {
    const usuario = concesionarioDe("emp-verif-contenido");
    const creado = await alta(usuario, avisoCompleto());
    expect(await idsDe(usuario, avisoCompleto())).toEqual([creado.id]);
    // Normalizado como el alta: los espacios de los textos no cuentan y lo que no se manda es lo mismo que su omisión.
    expect(await idsDe(usuario, avisoCompleto({ tren: "  2410 ", conTerceros: false }))).toEqual([creado.id]);
  });

  for (const [campo, cambio] of [
    ["el tren", { tren: "2411" }],
    ["la locomotora", { locomotora: null }],
    ["la clasificación", { categoria: "colision", subtipo: null }],
    ["la gravedad", { gravedad: "accidente_grave" }],
    ["las víctimas", { victimas: { fatales: 0, heridosGraves: 1, heridosLeves: 3 } }],
    ["si interrumpe", { interrumpe: false }],
    ["las marcas", { marcas: { incendio: true, derrame: true, danoAmbiental: false } }],
    ["la vía principal", { afectaViaPrincipal: false }],
    ["el conductor", { conductor: { nombre: "Legajo 9999" } }],
    ["el jefe de tren", { jefeTren: null }],
    ["el origen", { origen: "Córdoba" }],
    ["el destino", { destino: null }],
    ["la magnitud", { magnitud: { vagones: [], detalle: "Vagón 4" } }],
    ["los metros de vía", { danosViaM: 13 }],
    ["el clima", { clima: "Lluvia" }],
    ["el acceso vehicular", { accesoVehicular: true }],
    ["otros datos", { otrosDatos: "Hay más", noAplica: [] }],
    ["el «no aplica»", { noAplica: [{ dato: "otros_datos", fundamento: "Otro fundamento" }] }],
  ] as const) {
    it(`REQ-SUC-001: si cambia ${campo}, el alta guardada no coincide`, async () => {
      const usuario = concesionarioDe(`emp-verif-campo-${campo.replace(/[^a-z]/g, "")}`);
      await alta(usuario, avisoCompleto());
      expect(await idsDe(usuario, avisoCompleto(cambio))).toEqual([]);
    });
  }

  it("REQ-SUC-001: si otro usuario corrige el conductor después del alta, su nombre nuevo no confirma nada que no confirme el del alta (Ley 25.326)", async () => {
    const usuario = concesionarioDe("emp-verif-personas");
    const otro: Usuario = { ...concesionarioDe("emp-verif-personas"), id: "u-otro-emp-verif-personas" };
    const conductorDelAlta = { nombre: "Juan Pérez", legajo: "L-1234" };
    const creado = await alta(usuario, avisoCompleto({ conductor: conductorDelAlta }));
    const correccion = await pedir(otro, "PATCH", `/sucesos/${creado.id}`, {
      conductor: { nombre: "Ana Gómez", legajo: "L-7777" },
      version: 1,
    });
    expect(correccion.statusCode, correccion.body).toBe(200);
    // Con lo que mandó el alta, quien la registró la sigue encontrando: no se reenvía ni se duplica.
    const conElDelAlta = await idsDe(usuario, avisoCompleto({ conductor: conductorDelAlta }));
    expect(conElDelAlta).toEqual([creado.id]);
    // Con el nombre y el legajo que cargó otro usuario después, o con uno cualquiera, la respuesta es la misma: no es un
    // oráculo para confirmar los datos reservados actuales sin pasar por `datos_reservados`.
    expect(await idsDe(usuario, avisoCompleto({ conductor: { nombre: "Ana Gómez", legajo: "L-7777" } }))).toEqual(
      conElDelAlta,
    );
    expect(await idsDe(usuario, avisoCompleto({ conductor: { nombre: "Ana Gómez" } }))).toEqual(conElDelAlta);
    expect(await idsDe(usuario, avisoCompleto({ conductor: { nombre: "Otro Nombre", legajo: "L-0001" } }))).toEqual(
      conElDelAlta,
    );
  });

  it("REQ-SUC-001: un jefe de tren que otro usuario suma después de un alta sin él no se compara ni se confirma (Ley 25.326)", async () => {
    const usuario = concesionarioDe("emp-verif-personas-2");
    const otro: Usuario = { ...concesionarioDe("emp-verif-personas-2"), id: "u-otro-emp-verif-personas-2" };
    const creado = await alta(usuario, avisoCompleto({ jefeTren: null }));
    const suma = await pedir(otro, "PATCH", `/sucesos/${creado.id}`, {
      jefeTren: { nombre: "Ana Gómez", legajo: "L-7777" },
      version: 1,
    });
    expect(suma.statusCode, suma.body).toBe(200);
    // El alta no tenía jefe de tren: coincide sin él, y el que se sumó después no confirma nada.
    expect(await idsDe(usuario, avisoCompleto({ jefeTren: null }))).toEqual([creado.id]);
    expect(await idsDe(usuario, avisoCompleto({ jefeTren: { nombre: "Ana Gómez", legajo: "L-7777" } }))).toEqual([]);
    expect(await idsDe(usuario, avisoCompleto({ jefeTren: { nombre: "Otro Nombre" } }))).toEqual([]);
  });

  it("REQ-SUC-001: un alta previa del mismo usuario, en el mismo lugar y a las mismas horas, registrada antes del primer envío, no coincide", async () => {
    const usuario = concesionarioDe("emp-verif-previa");
    const previa = await alta(usuario, aviso());
    // Contrato 24.3.1: el mismo suceso puede cargarse dos veces; la previa quedó registrada hace 10 minutos.
    await sql`update sucesos.sucesos set registrado_en = now() - interval '10 minutes' where id = ${previa.id}`.execute(
      entorno.db,
    );
    // El primer envío fue hace un minuto: con el margen, la ventana es de tres minutos y la previa queda afuera.
    expect(await idsDe(usuario, aviso(), UN_MINUTO)).toEqual([]);
    // Si el primer envío hubiera sido hace 15 minutos, sí sería esa alta.
    expect(await idsDe(usuario, aviso(), 15 * UN_MINUTO)).toEqual([previa.id]);
  });

  it("REQ-SUC-001: el transcurrido desde el primer envío es un entero no negativo de hasta 24 h", async () => {
    const usuario = concesionarioDe("emp-verif-transcurrido");
    for (const transcurridoMs of [-1, 1.5, 24 * 60 * UN_MINUTO + 1]) {
      const respuesta = await pedir(usuario, "POST", RUTA, { alta: aviso(), transcurridoMs });
      expect(respuesta.statusCode, String(transcurridoMs)).toBe(400);
    }
    expect((await pedir(usuario, "POST", RUTA, { alta: aviso() })).statusCode).toBe(400);
    expect((await verificar(usuario, aviso(), 0)).statusCode).toBe(200);
    expect((await verificar(usuario, aviso(), 24 * 60 * UN_MINUTO)).statusCode).toBe(200);
  });

  it("REQ-SUC-001: un km, una cantidad de víctimas o unos metros de vía que no entran en su columna son un 400 y no un 500, en el alta y en la verificación", async () => {
    const usuario = concesionarioDe("emp-verif-topes");
    const victimas = { fatales: 0, heridosGraves: 0, heridosLeves: 0 };
    const fueraDeRango: [string, Record<string, unknown>][] = [
      ["km", { km: 1e7 }],
      ["km apenas por encima de numeric(9, 3)", { km: 999_999.9995 }],
      ["fatales", { victimas: { ...victimas, fatales: 3e9 } }],
      ["heridosGraves", { victimas: { ...victimas, heridosGraves: 3e9 } }],
      ["heridosLeves", { victimas: { ...victimas, heridosLeves: 3e9 } }],
      ["danosViaM", { danosViaM: 1e9 }],
      ["danosViaM negativo", { danosViaM: -1 }],
    ];
    for (const [caso, cambios] of fueraDeRango) {
      const verificacion = await verificar(usuario, aviso(cambios));
      expect(verificacion.statusCode, `verificación con ${caso}: ${verificacion.body}`).toBe(400);
      const nueva = await pedir(usuario, "POST", "/sucesos", aviso(cambios));
      expect(nueva.statusCode, `alta con ${caso}: ${nueva.body}`).toBe(400);
    }
    // En el borde, entra: se registra y la verificación lo encuentra.
    const enElBorde = avisoCompleto({
      km: 999_999.999,
      gravedad: "accidente_grave",
      victimas: { fatales: 2_147_483_647, heridosGraves: 0, heridosLeves: 0 },
      danosViaM: 99_999_999.9,
    });
    const creado = await alta(usuario, enElBorde);
    expect(await idsDe(usuario, enElBorde)).toEqual([creado.id]);
  });

  it("REQ-SUC-001: un alta que el alta rechazaría (sin clasificación válida) no se encuentra: nunca pudo registrarse", async () => {
    const usuario = concesionarioDe("emp-verif-invalida");
    const respuesta = await verificar(usuario, aviso({ clase: "accidente", gravedad: "incidente" }));
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json().sucesos).toEqual([]);
  });

  it("publica la ruta con su esquema, sus errores RFC 9457 y su resumen en el OpenAPI", () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { responses: Record<string, unknown>; summary: string }>>;
    };
    const operacion = documento.paths[RUTA]?.post;
    expect(operacion?.summary).toBeTruthy();
    expect(Object.keys(operacion?.responses ?? {})).toEqual(expect.arrayContaining(["200", "400", "401", "403"]));
  });
});
