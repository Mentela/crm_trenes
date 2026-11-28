// Pedidos de informe al personal y descargos (T1-25; REQ-SUC-007) contra PostgreSQL real (ADR 0006) con
// `fastify.inject`: cada pedido notificado abre un reloj de 48 h por agente que cumple el descargo firmado. El agente,
// lo que se le pregunta, lo que responde y sus huellas son reservados (Ley 25.326): ninguna ruta los devuelve, a ningún
// rol, y la auditoría y los eventos guardan solo ids. Cada escenario usa su propia empresa.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";

let entorno: Entorno;

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const HORA_DEL_SUCESO = "2027-07-06T10:00:00-03:00";
const NOTIFICADO = "2027-07-07T09:00:00-03:00";

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(HOY) });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");
const iso = (fecha: string) => new Date(fecha).toISOString();

const AGENTE = "Ramón Esteban Quiroga";
const LEGAJO = "LEG-77123";
const PREGUNTA = "Describa la maniobra previa al descarrilamiento";
const RESPUESTA = "Frené al ver la señal en peligro a la altura del km 210";

const descarrilamiento = {
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: HORA_DEL_SUCESO,
  horaConocimiento: "2027-07-06T10:10:00-03:00",
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  gravedad: "accidente_leve",
  interrumpe: true,
};

async function suceso(usuario: Usuario) {
  const alta = await pedir(usuario, "POST", "/sucesos", descarrilamiento);
  expect(alta.statusCode, alta.body).toBe(201);
  return alta.json().id as string;
}

const cuerpoDelPedido = (cambios: Record<string, unknown> = {}) => ({
  agente: { nombre: AGENTE, legajo: LEGAJO },
  contenido: { preguntas: PREGUNTA },
  notificadoEn: NOTIFICADO,
  ...cambios,
});

async function pedido(usuario: Usuario, sucesoId: string, cambios: Record<string, unknown> = {}) {
  const r = await pedir(usuario, "POST", `/sucesos/${sucesoId}/pedidos-de-informe`, cuerpoDelPedido(cambios));
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

const cuerpoDelDescargo = (cambios: Record<string, unknown> = {}) => ({
  contenido: { respuesta: RESPUESTA },
  firmadoEn: "2027-07-08T08:00:00-03:00",
  recibidoEn: "2027-07-08T09:00:00-03:00",
  ...cambios,
});

async function descargo(usuario: Usuario, pedidoId: string, cambios: Record<string, unknown> = {}) {
  const r = await pedir(
    usuario,
    "POST",
    `/sucesos/pedidos-de-informe/${pedidoId}/descargo`,
    cuerpoDelDescargo(cambios),
  );
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}

const relojesDelSuceso = async (usuario: Usuario, id: string) =>
  (await pedir(usuario, "GET", `/sucesos/${id}`)).json().relojes as {
    clave: string;
    vence: string;
    cumplidoEn: string | null;
    descartadoEn: string | null;
  }[];

describe("reloj de 48 h por agente", () => {
  it("REQ-SUC-007: cada pedido notificado abre su reloj de 48 h, que se cumple al recibir el descargo firmado", async () => {
    const usuario = concesionarioDe("emp-pin-reloj");
    const id = await suceso(usuario);

    const primero = await pedido(usuario, id);
    const segundo = await pedido(usuario, id, {
      agente: { legajo: "LEG-2" },
      notificadoEn: "2027-07-06T14:00:00-03:00",
    });
    expect(primero).toEqual({
      id: expect.stringMatching(/^pin_/),
      sucesoId: id,
      notificadoEn: iso(NOTIFICADO),
      vence: iso("2027-07-09T09:00:00-03:00"),
      descargo: null,
      estado: "en_curso",
    });
    // Notificado el martes a las 14 h: vence el jueves a las 14 h; a las 12 h ya consumió más de 3/4 y está por vencer.
    expect(segundo).toMatchObject({ vence: iso("2027-07-08T14:00:00-03:00"), descargo: null, estado: "por_vencer" });

    const recibido = await descargo(usuario, primero.id);
    expect(recibido).toEqual({
      id: expect.stringMatching(/^des_/),
      pedidoId: primero.id,
      sucesoId: id,
      firmadoEn: iso("2027-07-08T08:00:00-03:00"),
      recibidoEn: iso("2027-07-08T09:00:00-03:00"),
      enPlazo: true,
    });

    const leido = await pedir(usuario, "GET", `/sucesos/pedidos-de-informe/${primero.id}`);
    expect(leido.statusCode, leido.body).toBe(200);
    expect(leido.json()).toEqual({
      ...primero,
      descargo: { id: recibido.id, recibidoEn: recibido.recibidoEn },
      estado: "cumplido",
    });

    const relojes = await relojesDelSuceso(usuario, id);
    expect(relojes.find((r) => r.clave === `pedido_de_informe:${primero.id}`)).toMatchObject({
      vence: primero.vence,
      cumplidoEn: recibido.recibidoEn,
      descartadoEn: null,
    });
    expect(relojes.find((r) => r.clave === `pedido_de_informe:${segundo.id}`)).toMatchObject({ cumplidoEn: null });

    const lista = await pedir(usuario, "GET", `/sucesos/${id}/pedidos-de-informe`);
    expect(lista.json().pedidos.map((p: { id: string; estado: string }) => [p.id, p.estado])).toEqual([
      [segundo.id, "por_vencer"],
      [primero.id, "cumplido"],
    ]);

    expect(await entorno.eventos("sucesos.pedido-de-informe-notificado", "pedidoId", primero.id)).toEqual([
      expect.objectContaining({ sucesoId: id, empresaId: "emp-pin-reloj", ramal: "c3", vence: primero.vence }),
    ]);
    expect(await entorno.eventos("sucesos.descargo-recibido", "pedidoId", primero.id)).toEqual([
      expect.objectContaining({ descargoId: recibido.id, recibidoEn: recibido.recibidoEn, enPlazo: true }),
    ]);
    expect((await entorno.auditados(`sucesos.pedido-de-informe/${primero.id}`)).map((a) => a.accion)).toEqual([
      "crear",
    ]);
    expect((await entorno.auditados(`sucesos.descargo/${recibido.id}`)).map((a) => a.accion)).toEqual(["crear"]);
  });

  it("REQ-SUC-007: el descargo recibido después de las 48 h cumple tarde, y vencido sin descargo queda vencido", async () => {
    const usuario = concesionarioDe("emp-pin-tarde");
    const id = await suceso(usuario);
    const tarde = await pedido(usuario, id, { notificadoEn: "2027-07-06T11:00:00-03:00" });
    const vencido = await pedido(usuario, id, { notificadoEn: "2027-07-06T11:30:00-03:00" });
    const recibido = await descargo(usuario, tarde.id, {
      firmadoEn: "2027-07-08T11:00:00-03:00",
      recibidoEn: "2027-07-08T11:30:00-03:00",
    });
    expect(recibido.enPlazo).toBe(false);
    const estados = (await pedir(usuario, "GET", `/sucesos/${id}/pedidos-de-informe`)).json().pedidos;
    expect(estados.map((p: { id: string; estado: string }) => [p.id, p.estado])).toEqual([
      [tarde.id, "cumplido_tarde"],
      [vencido.id, "vencido"],
    ]);
  });

  it("REQ-SUC-007: una edición del suceso no descarta ni corre los relojes de los pedidos", async () => {
    const usuario = concesionarioDe("emp-pin-edicion");
    const id = await suceso(usuario);
    const abierto = await pedido(usuario, id);
    const editado = await pedir(usuario, "PATCH", `/sucesos/${id}`, { version: 1, clima: "Niebla" });
    expect(editado.statusCode, editado.body).toBe(200);
    expect((await relojesDelSuceso(usuario, id)).find((r) => r.clave === `pedido_de_informe:${abierto.id}`)).toEqual(
      expect.objectContaining({ vence: abierto.vence, cumplidoEn: null, descartadoEn: null }),
    );
  });

  it("REQ-SUC-007: un pedido sin agente, notificado antes del suceso o a futuro, o un descargo repetido o sin firmar a tiempo, se rechazan", async () => {
    const usuario = concesionarioDe("emp-pin-validacion");
    const id = await suceso(usuario);
    const sinAgente = await pedir(usuario, "POST", `/sucesos/${id}/pedidos-de-informe`, {
      ...cuerpoDelPedido(),
      agente: { nombre: " " },
      notificadoEn: "2027-07-06T09:00:00-03:00",
    });
    expect(sinAgente.statusCode).toBe(422);
    expect(sinAgente.json().errores.map((e: { campo: string }) => e.campo)).toEqual(["agente", "notificadoEn"]);
    const aFuturo = await pedir(usuario, "POST", `/sucesos/${id}/pedidos-de-informe`, {
      ...cuerpoDelPedido(),
      notificadoEn: "2027-07-09T09:00:00-03:00",
    });
    expect(aFuturo.statusCode).toBe(422);

    const abierto = await pedido(usuario, id);
    const antesDeNotificar = await pedir(
      usuario,
      "POST",
      `/sucesos/pedidos-de-informe/${abierto.id}/descargo`,
      cuerpoDelDescargo({ firmadoEn: "2027-07-07T08:00:00-03:00" }),
    );
    expect(antesDeNotificar.statusCode).toBe(422);
    await descargo(usuario, abierto.id);
    const repetido = await pedir(
      usuario,
      "POST",
      `/sucesos/pedidos-de-informe/${abierto.id}/descargo`,
      cuerpoDelDescargo(),
    );
    expect(repetido.statusCode).toBe(409);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from sucesos.pedidos_de_informe where suceso_id = ${id}`.execute(entorno.db);
    expect(rows).toEqual([{ n: 1 }]);
  });

  it("REQ-SUC-007: por suceso, una ruta devuelve solo cuántos pedidos y descargos hay", async () => {
    const usuario = concesionarioDe("emp-pin-cantidad");
    const id = await suceso(usuario);
    expect((await pedir(usuario, "GET", `/sucesos/${id}/pedidos-de-informe/cantidad`)).json()).toEqual({
      sucesoId: id,
      pedidos: 0,
      descargos: 0,
    });
    const uno = await pedido(usuario, id);
    await pedido(usuario, id, { agente: { legajo: "LEG-3" } });
    await descargo(usuario, uno.id);
    expect((await pedir(CNRT, "GET", `/sucesos/${id}/pedidos-de-informe/cantidad`)).json()).toEqual({
      sucesoId: id,
      pedidos: 2,
      descargos: 1,
    });
  });
});

describe("pedidos y descargos reservados", () => {
  async function conReservados(empresa: string) {
    const usuario = concesionarioDe(empresa);
    const id = await suceso(usuario);
    const abierto = await pedido(usuario, id);
    const recibido = await descargo(usuario, abierto.id);
    const { rows: huellas } = await sql<{ huella: string }>`
      select huella from sucesos.pedidos_de_informe_reservados where suceso_id = ${id}
      union all select huella from sucesos.descargos_reservados where suceso_id = ${id}`.execute(entorno.db);
    expect(huellas).toHaveLength(2);
    const prohibidos = [
      AGENTE,
      LEGAJO,
      PREGUNTA,
      RESPUESTA,
      sha256(AGENTE),
      sha256(LEGAJO),
      sha256(PREGUNTA),
      sha256(RESPUESTA),
      ...huellas.map((h) => h.huella),
    ];
    return { usuario, id, abierto, recibido, prohibidos };
  }

  it("REQ-SUC-007: pedido y descargo quedan con su huella en tablas marcadas reservado en la migración", async () => {
    const { id, abierto, recibido } = await conReservados("emp-pin-tablas");
    const { rows: comentarios } = await sql<{ tabla: string; comentario: string }>`
      select c.relname as tabla, obj_description(c.oid, 'pg_class') as comentario
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'sucesos' and c.relname in ('pedidos_de_informe_reservados', 'descargos_reservados')
      order by c.relname`.execute(entorno.db);
    expect(comentarios.map((c) => c.tabla)).toEqual(["descargos_reservados", "pedidos_de_informe_reservados"]);
    for (const c of comentarios) expect(c.comentario).toMatch(/^reservado: /);

    const { rows } = await sql<{ huella: string; agente_nombre: string; contenido: unknown }>`
      select huella, agente_nombre, contenido from sucesos.pedidos_de_informe_reservados where pedido_id = ${abierto.id}`.execute(
      entorno.db,
    );
    expect(rows).toEqual([
      { huella: expect.stringMatching(/^[0-9a-f]{64}$/), agente_nombre: AGENTE, contenido: { preguntas: PREGUNTA } },
    ]);
    const { rows: delDescargo } = await sql<{ huella: string; contenido: unknown }>`
      select huella, contenido from sucesos.descargos_reservados where descargo_id = ${recibido.id}`.execute(
      entorno.db,
    );
    expect(delDescargo).toEqual([
      { huella: expect.stringMatching(/^[0-9a-f]{64}$/), contenido: { respuesta: RESPUESTA } },
    ]);
    expect(id).toBeTruthy();
  });

  it("REQ-SUC-007: un concesionario, un subcontratista, un operador y la CNRT dentro del alcance no reciben esos campos por ninguna ruta", async () => {
    const empresa = "emp-pin-rutas";
    const { usuario, id, abierto, recibido, prohibidos } = await conReservados(empresa);
    const lectores = [usuario, subcontratistaDe(empresa, ["c3"]), operadorDe(empresa), CNRT];
    const rutas = [
      `/sucesos/${id}`,
      "/sucesos",
      `/sucesos/${id}/pedidos-de-informe`,
      `/sucesos/${id}/pedidos-de-informe/cantidad`,
      `/sucesos/pedidos-de-informe/${abierto.id}`,
      `/sucesos/descargos/${recibido.id}`,
      "/sucesos/pedidos-de-informe",
    ];
    for (const lector of lectores) {
      for (const ruta of rutas) {
        const r = await pedir(lector, "GET", ruta);
        expect(r.statusCode, `${lector.id} ${ruta} ${r.body}`).toBe(200);
        for (const dato of prohibidos) expect(r.body, `${lector.id} ${ruta}`).not.toContain(dato);
        expect(r.body).not.toMatch(/"(agente|contenido|huella)"/);
      }
    }
    // Las respuestas de las escrituras tampoco los devuelven.
    const otro = await pedir(usuario, "POST", `/sucesos/${id}/pedidos-de-informe`, cuerpoDelPedido());
    const otroDescargo = await pedir(
      usuario,
      "POST",
      `/sucesos/pedidos-de-informe/${otro.json().id}/descargo`,
      cuerpoDelDescargo(),
    );
    for (const r of [otro, otroDescargo]) {
      expect(r.statusCode, r.body).toBe(201);
      for (const dato of prohibidos.slice(0, 4)) expect(r.body).not.toContain(dato);
    }
  });

  it("REQ-SUC-007: la auditoría y los eventos de lo reservado guardan solo ids: ni el dato ni su SHA-256", async () => {
    const { id, abierto, recibido, prohibidos } = await conReservados("emp-pin-auditoria");
    const { rows } = await sql<{ fila: string }>`
      select row_to_json(r)::text as fila from auditoria.registro r
      where recurso in (${`sucesos.pedido-de-informe/${abierto.id}`}, ${`sucesos.descargo/${recibido.id}`})`.execute(
      entorno.db,
    );
    expect(rows).toHaveLength(2);
    for (const { fila } of rows) {
      expect(fila).toContain('"reservado": true');
      for (const dato of prohibidos) expect(fila).not.toContain(dato);
    }
    const { rows: eventos } = await sql<{ datos: string }>`
      select datos::text from eventos.outbox where datos->>'sucesoId' = ${id}`.execute(entorno.db);
    expect(eventos.length).toBeGreaterThan(1);
    for (const { datos } of eventos) for (const dato of prohibidos) expect(datos).not.toContain(dato);
  });
});

describe("autorización por recurso", () => {
  it("REQ-SUC-007: otra empresa y otro ramal reciben 404 al leer o registrar un pedido o un descargo, y no ven nada del suceso en los listados", async () => {
    const duenio = concesionarioDe("emp-pin-alcance");
    const id = await suceso(duenio);
    const abierto = await pedido(duenio, id);
    const recibido = await descargo(duenio, abierto.id);
    const pendiente = await pedido(duenio, id, { agente: { legajo: "LEG-9" } });
    const ajena = concesionarioDe("emp-pin-ajena");
    const deOtroRamal = subcontratistaDe("emp-pin-alcance", ["c14"]);

    for (const usuario of [ajena, deOtroRamal]) {
      const respuestas = await Promise.all([
        pedir(usuario, "POST", `/sucesos/${id}/pedidos-de-informe`, cuerpoDelPedido()),
        pedir(usuario, "GET", `/sucesos/${id}/pedidos-de-informe`),
        pedir(usuario, "GET", `/sucesos/${id}/pedidos-de-informe/cantidad`),
        pedir(usuario, "GET", `/sucesos/pedidos-de-informe/${abierto.id}`),
        pedir(usuario, "POST", `/sucesos/pedidos-de-informe/${pendiente.id}/descargo`, cuerpoDelDescargo()),
        pedir(usuario, "GET", `/sucesos/descargos/${recibido.id}`),
      ]);
      for (const r of respuestas) expect(r.statusCode, `${usuario.id} ${r.body}`).toBe(404);
      // El 404 de un pedido o un descargo no nombra el suceso del que cuelga.
      for (const r of respuestas.slice(3)) expect(r.body).not.toContain(id);
      for (const listado of ["/sucesos/pedidos-de-informe", "/sucesos", "/sucesos/expedientes"]) {
        const r = await pedir(usuario, "GET", listado);
        expect(r.statusCode).toBe(200);
        expect(r.body).not.toContain(id);
        expect(r.body).not.toContain(abierto.id);
      }
    }
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from sucesos.descargos_de_pedido where suceso_id = ${id}`.execute(entorno.db);
    expect(rows).toEqual([{ n: 1 }]);

    const propio = await pedir(duenio, "GET", "/sucesos/pedidos-de-informe?pendientes=true");
    expect(propio.json().pedidos).toEqual([
      expect.objectContaining({ id: pendiente.id, sucesoId: id, linea: "belgrano", ramal: "c3", estado: "en_curso" }),
    ]);
  });

  it("REQ-SUC-007: la CNRT lee el estado de los relojes pero no registra pedidos ni descargos", async () => {
    const duenio = concesionarioDe("emp-pin-cnrt");
    const id = await suceso(duenio);
    const abierto = await pedido(duenio, id);
    expect((await pedir(CNRT, "GET", `/sucesos/pedidos-de-informe/${abierto.id}`)).json().estado).toBe("en_curso");
    const escrituras = await Promise.all([
      pedir(CNRT, "POST", `/sucesos/${id}/pedidos-de-informe`, cuerpoDelPedido()),
      pedir(CNRT, "POST", `/sucesos/pedidos-de-informe/${abierto.id}/descargo`, cuerpoDelDescargo()),
    ]);
    for (const r of escrituras) expect(r.statusCode).toBe(403);
  });

  it("el listado pagina por id", async () => {
    const usuario = concesionarioDe("emp-pin-listado");
    const id = await suceso(usuario);
    const ids = [(await pedido(usuario, id)).id, (await pedido(usuario, id, { agente: { legajo: "L2" } })).id];
    const primera = await pedir(usuario, "GET", "/sucesos/pedidos-de-informe?limite=1");
    expect(primera.json().pedidos).toHaveLength(1);
    const segunda = await pedir(
      usuario,
      "GET",
      `/sucesos/pedidos-de-informe?limite=1&despuesDe=${primera.json().siguiente}`,
    );
    expect(segunda.json().siguiente).toBeNull();
    const vistos = [...primera.json().pedidos, ...segunda.json().pedidos].map((p: { id: string }) => p.id);
    expect(vistos.sort()).toEqual([...ids].sort());
  });
});

describe("contrato publicado", () => {
  it("cada ruta de los pedidos de informe tiene su esquema, sus errores RFC 9457 y su permiso en el OpenAPI", async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, Record<string, unknown>>>;
    };
    const rutas = [
      ["/sucesos/pedidos-de-informe", "get"],
      ["/sucesos/{id}/pedidos-de-informe", "get"],
      ["/sucesos/{id}/pedidos-de-informe", "post"],
      ["/sucesos/{id}/pedidos-de-informe/cantidad", "get"],
      ["/sucesos/pedidos-de-informe/{id}", "get"],
      ["/sucesos/pedidos-de-informe/{id}/descargo", "post"],
      ["/sucesos/descargos/{id}", "get"],
    ] as const;
    for (const [ruta, metodo] of rutas) {
      const operacion = documento.paths[ruta]?.[metodo] as { responses: Record<string, unknown>; summary: string };
      expect(operacion, `${metodo} ${ruta}`).toBeDefined();
      expect(operacion.summary).toBeTruthy();
      expect(Object.keys(operacion.responses)).toEqual(expect.arrayContaining(["400", "401", "403", "404"]));
    }
  });
});
