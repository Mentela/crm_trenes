// Cuántas evidencias se pueden cargar y qué pasa con el mismo pedido dos veces (REQ-ACC-020; ADR 0002: el almacén no deja
// borrar), por las rutas, atendidas como `crm_app` y con los archivos en el almacén real.
import { sql } from "@crm/db";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { archivo, ayudas, evidencia, MOTIVO, pdf } from "../fiscalizacion.test-utils.ts";

const { concesionarioA, concesionarioB } = USUARIOS;
const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;
const HOY = "2026-06-10T15:00:00-03:00";

let entorno: Entorno;
const { pedir, hacer, operador, acreditar, acreditarTodo, guardado } = ayudas(() => entorno);

/** Un usuario operador de esa empresa. */
const deLaEmpresa = (empresa: string, id = `u-${empresa}`) => ({
  ...USUARIOS.operadorSur,
  id,
  empresa,
  alcance: { ...USUARIOS.operadorSur.alcance, empresas: [empresa] },
});
const limitar = (porPersona: number, porOperador: number, porRenovacion = 2) => {
  entorno.dependencias.limitesDeCargas = {
    porPersona: { cargas: porPersona, ventanaMs: HORA },
    porOperador: { cargas: porOperador, ventanaMs: 30 * DIA },
    porRenovacion: { cargas: porRenovacion, ventanaMs: DIA },
  };
};

beforeAll(async () => {
  entorno = await prepararEntorno({ bucket: "crm-pruebas-acceso-cargas" });
}, 60_000);
beforeEach(() => {
  entorno.reloj.fijar(HOY);
  delete entorno.dependencias.limitesDeCargas;
});
afterAll(() => entorno?.cerrar());

describe("el tope de cargas", () => {
  it("REQ-ACC-020: pasado el tope por persona responde 429 con su espera, sin anotar ni subir nada, y al pasar la ventana deja", async () => {
    const [uno, otro] = [await operador("tope-uno"), await operador("tope-otro")];
    limitar(2, 100);
    const url = (id: string) => `/acceso/operadores/${id}/evidencias`;
    // Cuentan las de la persona, sean del operador que sean.
    await hacer(concesionarioB, url(uno), evidencia("inscripcion-rnof"));
    entorno.reloj.fijar("2026-06-10T15:20:00-03:00");
    await hacer(concesionarioB, url(otro), evidencia("inscripcion-rnof"));
    const antes = await guardado();
    const subidas = entorno.subidas.length;
    const demas = await pedir(concesionarioB, "POST", url(uno), evidencia("reglamento-operativo"));
    expect(demas.statusCode, demas.body).toBe(429);
    expect(demas.json().codigo).toBe("demasiadas-cargas-de-evidencias");
    expect(demas.headers["retry-after"]).toBe(String(40 * 60));
    expect(await guardado()).toEqual(antes);
    expect(entorno.subidas).toHaveLength(subidas);
    // Es de cada persona.
    await hacer(concesionarioA, url(uno), evidencia("reglamento-operativo"));
    entorno.reloj.fijar("2026-06-10T16:00:00-03:00");
    await hacer(concesionarioB, url(uno), evidencia("reglamento-operativo"));
  });

  it("REQ-ACC-020: el tope del operador junta a todos sus usuarios y sus unidades, y no toca a otro operador", async () => {
    const id = await operador("tope-total");
    const libre = await operador("tope-libre");
    const url = `/acceso/operadores/${id}/evidencias`;
    const unidad = await hacer(concesionarioA, "/acceso/material-rodante", {
      operadorId: id,
      identificacion: "V-1",
      tipo: "vagon",
      taraKg: 20_000,
    });
    limitar(100, 3);
    await hacer(deLaEmpresa("tope-total", "u-t1"), url, evidencia("inscripcion-rnof"));
    await hacer(deLaEmpresa("tope-total", "u-t2"), url, evidencia("inscripcion-rnof"));
    await hacer(concesionarioA, `/acceso/material-rodante/${unidad.id}/evidencias`, evidencia("habilitacion"));
    const demas = await pedir(deLaEmpresa("tope-total", "u-t3"), "POST", url, evidencia("inscripcion-rnof"));
    expect(demas.statusCode, demas.body).toBe(429);
    expect(demas.json().codigo).toBe("tope-de-cargas-del-operador");
    expect(demas.headers["retry-after"]).toBe(String((30 * DIA) / 1000));
    await hacer(concesionarioA, `/acceso/operadores/${libre}/evidencias`, evidencia("inscripcion-rnof"));
  });

  it("REQ-ACC-020: varias a la vez no pasan el tope", async () => {
    const id = await operador("tope-a-la-vez");
    limitar(100, 2);
    // Anotar una carga tarda: sin los candados, las cinco contarían antes de que se confirme ninguna.
    await sql`create function acceso.demorar() returns trigger language plpgsql as $$
      begin perform pg_sleep(0.3); return new; end $$`.execute(entorno.dbDuena);
    await sql`create trigger demorar before insert on acceso.cargas_de_evidencias
      for each row execute function acceso.demorar()`.execute(entorno.dbDuena);
    const cinco = async (personas: string[]) => {
      const respuestas = await Promise.all(
        personas.map((persona) =>
          pedir(
            deLaEmpresa("tope-a-la-vez", persona),
            "POST",
            `/acceso/operadores/${id}/evidencias`,
            evidencia("inscripcion-rnof"),
          ),
        ),
      );
      return respuestas.map((r) => r.statusCode).sort();
    };
    try {
      expect(await cinco(["u-a", "u-b", "u-c", "u-d", "u-e"])).toEqual([201, 201, 429, 429, 429]);
      limitar(2, 100);
      expect(await cinco(["u-z", "u-z", "u-z", "u-z", "u-z"])).toEqual([201, 201, 429, 429, 429]);
    } finally {
      await sql`drop trigger demorar on acceso.cargas_de_evidencias`.execute(entorno.dbDuena);
    }
  });

  it("REQ-ACC-020: en el tope se puede presentar la que reemplaza una vencida, y volver a ser apto, sin abrir una carga sin límite", async () => {
    const id = await operador("tope-renueva");
    const recurso = `/acceso/operadores/${id}`;
    const quien = deLaEmpresa("tope-renueva");
    await acreditar(recurso, "personal-habilitado", { venceEl: "2026-06-11" });
    await acreditar(recurso, "inscripcion-rnof");
    entorno.reloj.fijar("2026-06-12T10:00:00-03:00");
    limitar(3, 3);
    // Llega al tope justo con la condición vencida, y con otra que está vigente.
    await hacer(quien, `${recurso}/evidencias`, evidencia("personal-habilitado"));
    const pedirOtra = (condicion: string) => pedir(quien, "POST", `${recurso}/evidencias`, evidencia(condicion));
    expect((await pedirOtra("inscripcion-rnof")).statusCode).toBe(429);
    // La que nunca se presentó tampoco es una renovación.
    expect((await pedirOtra("reglamento-operativo")).statusCode).toBe(429);

    const primera = await pedirOtra("personal-habilitado");
    expect(primera.statusCode, primera.body).toBe(201);
    entorno.reloj.fijar("2026-06-12T11:00:00-03:00");
    expect((await pedirOtra("personal-habilitado")).statusCode).toBe(201);
    const agotada = await pedirOtra("personal-habilitado");
    expect(agotada.statusCode, agotada.body).toBe(429);
    expect(agotada.headers["retry-after"]).toBe(String((23 * HORA) / 1000));

    await hacer(concesionarioA, `/acceso/evidencias/${primera.json().id}/resolucion`, { resultado: "aceptada" });
    const aptitud = (await pedir(quien, "GET", `${recurso}/aptitud`)).json();
    expect(aptitud.faltas.map((f: { condicion: string }) => f.condicion)).not.toContain("personal-habilitado");
    // Renovada, deja de tener ese cupo.
    entorno.reloj.fijar("2026-06-14T10:00:00-03:00");
    expect((await pedirOtra("personal-habilitado")).statusCode).toBe(429);
  });

  it("REQ-ACC-020: en el tope se puede presentar la primera evidencia de una acreditación nueva, con el mismo cupo y solo del operador", async () => {
    const id = await operador("tope-acreditacion");
    const recurso = `/acceso/operadores/${id}`;
    const quien = deLaEmpresa("tope-acreditacion");
    const unidad = await hacer(concesionarioA, "/acceso/material-rodante", {
      operadorId: id,
      identificacion: "V-1",
      tipo: "vagon",
      taraKg: 20_000,
    });
    await acreditarTodo(id);
    const { id: acreditacion } = await hacer(concesionarioA, "/acceso/acreditaciones", {
      codigo: "tope-iso-39001",
      descripcion: "ISO 39001",
      exigibleDesde: "2026-06-11",
    });
    entorno.reloj.fijar("2026-06-12T10:00:00-03:00");
    limitar(100, 6);
    const aptitud = async () => (await pedir(quien, "GET", `${recurso}/aptitud`)).json();
    expect(await aptitud()).toMatchObject({
      apto: false,
      faltas: [{ condicion: "tope-iso-39001", causa: "sin-evidencia" }],
    });
    const presentar = () => pedir(quien, "POST", `${recurso}/evidencias`, evidencia("tope-iso-39001"));
    const primera = await presentar();
    expect(primera.statusCode, primera.body).toBe(201);
    // Que la rechacen no abre otro cupo: son 2 por día.
    await hacer(concesionarioA, `/acceso/evidencias/${primera.json().id}/resolucion`, {
      resultado: "rechazada",
      motivo: MOTIVO,
    });
    const segunda = await presentar();
    expect(segunda.statusCode, segunda.body).toBe(201);
    const agotada = await presentar();
    expect(agotada.statusCode, agotada.body).toBe(429);
    expect(agotada.headers["retry-after"]).toBe(String((24 * HORA) / 1000));
    // Lo de una unidad y lo que está vigente siguen en el tope.
    const deUnidad = `/acceso/material-rodante/${unidad.id}/evidencias`;
    expect((await pedir(quien, "POST", deUnidad, evidencia("habilitacion"))).statusCode).toBe(429);
    const vigente = await pedir(quien, "POST", `${recurso}/evidencias`, evidencia("inscripcion-rnof"));
    expect(vigente.statusCode).toBe(429);

    await hacer(concesionarioA, `/acceso/evidencias/${segunda.json().id}/resolucion`, { resultado: "aceptada" });
    expect(await aptitud()).toMatchObject({ apto: true, faltas: [] });
    // Aceptada, deja de tener ese cupo.
    entorno.reloj.fijar("2026-06-14T10:00:00-03:00");
    expect((await presentar()).statusCode).toBe(429);
    await hacer(concesionarioA, `/acceso/acreditaciones/${acreditacion}/retiro`, { motivo: "Terminó la prueba" });
  });

  it("REQ-ACC-020: el reintento de una carga que quedó a medias no gasta el tope ni lo frena", async () => {
    const id = await operador("tope-reintento");
    const quien = deLaEmpresa("tope-reintento");
    limitar(1, 1);
    const cuerpo = evidencia("inscripcion-rnof");
    const { almacen } = entorno.dependencias;
    if (!almacen) throw new Error("sin almacén");
    const { subir } = almacen;
    almacen.subir = () => Promise.reject(new Error("almacén caído"));
    try {
      const caida = await pedir(quien, "POST", `/acceso/operadores/${id}/evidencias`, cuerpo);
      expect(caida.statusCode).toBe(500);
    } finally {
      almacen.subir = subir;
    }
    await hacer(quien, `/acceso/operadores/${id}/evidencias`, cuerpo);
  });
});

describe("el mismo pedido dos veces", () => {
  const cuantas = async (operadorId: string) => {
    const { rows } = await sql<{ cargas: number; evidencias: number }>`
      select (select count(*)::int from acceso.cargas_de_evidencias where operador_id = ${operadorId}) as cargas,
             (select count(*)::int from acceso.evidencias where operador_id = ${operadorId}) as evidencias`.execute(
      entorno.dbDuena,
    );
    return rows[0];
  };

  it("REQ-ACC-020: a la vez deja un solo archivo, una sola carga y una sola evidencia", async () => {
    const id = await operador("doble-a-la-vez");
    const quien = deLaEmpresa("doble-a-la-vez");
    for (let vuelta = 1; vuelta <= 5; vuelta++) {
      const subidas = entorno.subidas.length;
      const cuerpo = evidencia("inscripcion-rnof");
      const respuestas = await Promise.all(
        [1, 2, 3].map(() => pedir(quien, "POST", `/acceso/operadores/${id}/evidencias`, cuerpo)),
      );
      expect(respuestas.map((r) => r.statusCode).sort(), respuestas.map((r) => r.body).join()).toEqual([201, 409, 409]);
      expect(entorno.subidas).toHaveLength(subidas + 1);
      expect(await cuantas(id)).toEqual({ cargas: vuelta, evidencias: vuelta });
    }
  }, 30_000);

  it("REQ-ACC-020: uno posterior responde 409 y no deja otra copia; otra condición, otra persona o una ya rechazada sí se presentan", async () => {
    const id = await operador("doble-posterior");
    const url = `/acceso/operadores/${id}/evidencias`;
    const quien = deLaEmpresa("doble-posterior");
    const cuerpo = evidencia("inscripcion-rnof", { archivo: archivo(pdf()) });
    const primera = await hacer(quien, url, cuerpo);
    const antes = await guardado();
    const subidas = entorno.subidas.length;
    entorno.reloj.fijar("2026-06-10T18:00:00-03:00");
    const repetida = await pedir(quien, "POST", url, cuerpo);
    expect(repetida.statusCode, repetida.body).toBe(409);
    expect(repetida.json().detail ?? repetida.json().detalle).toContain(primera.id);
    expect(await guardado()).toEqual(antes);
    expect(entorno.subidas).toHaveLength(subidas);

    await hacer(quien, url, { ...cuerpo, condicion: "reglamento-operativo" });
    await hacer(deLaEmpresa("doble-posterior", "u-otra-persona"), url, cuerpo);
    await hacer(concesionarioA, `/acceso/evidencias/${primera.id}/resolucion`, {
      resultado: "rechazada",
      motivo: MOTIVO,
    });
    expect((await hacer(quien, url, cuerpo)).id).not.toBe(primera.id);
  });
});
