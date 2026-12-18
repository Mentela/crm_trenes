// Daños de terceros con los costos de la planilla /04 y la reconstrucción, y arrollamientos (T1-31; REQ-SUC-026 y
// REQ-SUC-027) contra PostgreSQL real (ADR 0006), con `fastify.inject`. Cada escenario usa su propia empresa.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { consultaDelHistorial } from "../aplicacion/arrollamientos.ts";
import { primerBienDelSuceso } from "../aplicacion/danos.ts";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  prepararEntorno,
  RED_DEL_ESCENARIO,
  subcontratistaDe,
} from "../entorno.test-utils.ts";
import { crearRedEnMemoria, tramo } from "../redEnMemoria.test-utils.ts";

let entorno: Entorno;

/** La concesionaria del escenario: sus usuarios pueden tener el rol `datos_reservados` (T1-86). */
const CONCESIONARIA = "emp-arr-historial";
/** Con el rol `datos_reservados`: ve el historial del trabajador. */
const RESERVADO: Usuario = {
  ...concesionarioDe(CONCESIONARIA),
  id: "u-arr-reservados",
  roles: ["concesionario", "datos_reservados"],
};
/** Con el rol, pero solo en el ramal C14 de Belgrano. */
const RESERVADO_C14: Usuario = {
  ...RESERVADO,
  id: "u-arr-reservados-c14",
  alcance: { empresas: [CONCESIONARIA], lineas: ["belgrano"], ramales: ["c14"] },
};

// Jueves 8 de julio de 2027, mediodía.
const HOY = "2027-07-08T12:00:00-03:00";
const HORA_DEL_SUCESO = "2027-07-06T10:00:00-03:00";

beforeAll(async () => {
  // Además de Belgrano C3 y C14, un ramal concesionado de San Martín (T1-137: un bien no va en un ramal de otra línea).
  entorno = await prepararEntorno({
    reloj: relojFijo(HOY),
    red: crearRedEnMemoria([...RED_DEL_ESCENARIO, tramo("sm1", 0, 400, { linea: "san-martin" })]),
    empresaConcesionaria: CONCESIONARIA,
  });
});

afterAll(() => entorno?.cerrar());

const pedir = (...args: Parameters<Entorno["pedir"]>) => entorno.pedir(...args);
const iso = (fecha: string) => new Date(fecha).toISOString();
const camposDe = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

/** Un suceso en Belgrano C3 con los once datos del aviso completos; por omisión, vandalismo (con terceros). */
const suceso = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: HORA_DEL_SUCESO,
  horaConocimiento: "2027-07-06T10:10:00-03:00",
  clase: "accidente",
  categoria: "otros",
  subtipo: "vandalismo_hurto",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: true,
  interrumpe: false,
  afectaViaPrincipal: true,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren 2045",
  locomotora: "GT22 9015",
  conductor: { legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Tucumán",
  destino: "Rosario",
  magnitud: { vagones: [], detalle: "Robo de cable de señales" },
  danosViaM: 0,
  clima: "Despejado",
  accesoVehicular: true,
  otrosDatos: "Sin pérdida de carga",
  ...cambios,
});

/** Una colisión con una persona (arrollamiento) con el conductor del legajo pedido. */
const arrollamiento = (legajo: string | null, cambios: Record<string, unknown> = {}) =>
  suceso({
    categoria: "colision",
    subtipo: "arrollamiento",
    gravedad: "accidente_grave",
    victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 0 },
    conductor: legajo ? { nombre: "Juan Pérez", legajo } : { nombre: "Juan Pérez" },
    ...cambios,
  });

/** Completa el legajo del conductor sin pasar por la edición (que registraría el arrollamiento sola). */
const completarLegajo = (sucesoId: string, legajo: string) =>
  sql`update sucesos.personas_del_suceso set legajo = ${legajo} where suceso_id = ${sucesoId} and rol = 'conductor'`.execute(
    entorno.db,
  );

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

const alta = async (usuario: Usuario, datos = suceso()) =>
  (await ok(pedir(usuario, "POST", "/sucesos", datos), 201)) as { id: string; version: number; numero: string };

/** Cuántas sesiones esperan, directa o indirectamente, a la sesión `pid` (como en expedienteConcurrencia.test.ts). */
async function encolados(pid: number): Promise<number> {
  const { rows } = await entorno.base.pool.query<{ n: number }>(
    `with recursive cola(pid) as (
       select a.pid from pg_stat_activity a where $1::int = any(pg_blocking_pids(a.pid))
       union
       select a.pid from pg_stat_activity a join cola c on c.pid = any(pg_blocking_pids(a.pid))
     )
     select count(*)::int as n from cola`,
    [pid],
  );
  return rows[0]?.n ?? 0;
}

/**
 * Bloquea el suceso desde otra conexión y lanza los pedidos de a uno, cada uno cuando el anterior quedó esperando, así
 * que llegan al suceso en ese orden; al soltarlo, devuelve las respuestas en el mismo orden (expedienteConcurrencia).
 */
async function enCola(sucesoId: string, pedidos: (() => Promise<LightMyRequestResponse>)[]) {
  const cliente = await entorno.base.pool.connect();
  try {
    await cliente.query("begin");
    await cliente.query("select id from sucesos.sucesos where id = $1 for update", [sucesoId]);
    const pid = (await cliente.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid as number;
    const enCurso: Promise<LightMyRequestResponse>[] = [];
    for (const [i, pedido] of pedidos.entries()) {
      enCurso.push(pedido());
      const limite = Date.now() + 3000;
      while ((await encolados(pid)) < i + 1 && Date.now() < limite) {
        await new Promise((r) => setTimeout(r, 20));
      }
      expect(await encolados(pid), `el pedido ${i + 1} no espera al suceso bloqueado`).toBe(i + 1);
    }
    await cliente.query("commit");
    return await Promise.all(enCurso);
  } finally {
    cliente.release();
  }
}

const costo = (cambios: Record<string, unknown> = {}) => ({
  area: "infraestructura",
  rubro: "Cable de señales",
  cantidad: 120,
  unidad: "m",
  precioUnitario: "1500.25",
  ...cambios,
});

/**
 * El mismo usuario, ocupando el cargo de Jefe de UP en la línea Belgrano: la planilla /04 la firma quien ocupa ese cargo
 * en la línea y el ramal del suceso (T1-240; SO-PE-001 V.3.7; ADR 0013, opción A).
 */
const jefeDeUp = (usuario: Usuario): Usuario => ({ ...usuario, cargos: [{ cargo: "jefe_up", linea: "belgrano" }] });

const firma = (version: number) => ({
  inicio: "2027-07-06T11:00:00-03:00",
  fin: "2027-07-07T18:00:00-03:00",
  version,
});

describe("daños de terceros", () => {
  it("REQ-SUC-027: un daño por terceros registra los bienes por ramal y km, los costos por área de la /04 y la reconstrucción hasta su cierre; al firmarse la planilla se publica el evento de costos para el ERP", async () => {
    const usuario = concesionarioDe("emp-dan-ciclo");
    const { id } = await alta(usuario);

    const registrado = await ok(
      pedir(usuario, "POST", `/sucesos/${id}/dano`, { descripcion: "Robo de 120 m de cable de la señal 14" }),
      201,
    );
    expect(registrado).toMatchObject({
      sucesoId: id,
      linea: "belgrano",
      ramal: "c3",
      bienes: [],
      costos: [],
      totales: { porArea: [], total: "0.00" },
      planilla: { firmada: false, huella: null },
      reconstruccion: { estado: "pendiente", iniciadaEn: null, cerradaEn: null },
      version: 1,
    });
    const ruta = `/sucesos/danos/${registrado.id}`;

    await ok(
      pedir(usuario, "POST", `${ruta}/bienes`, {
        tipo: "senalamiento",
        descripcion: "Cable de la señal 14",
        km: 210.5,
      }),
      201,
    );
    const conBienes = await ok(
      pedir(usuario, "POST", `${ruta}/bienes`, {
        tipo: "cerco",
        descripcion: "Alambrado de la zona de vía",
        ramal: "c14",
        km: 12.25,
      }),
      201,
    );
    expect(conBienes.bienes).toEqual([
      expect.objectContaining({ tipo: "senalamiento", ramal: "c3", km: 210.5 }),
      expect.objectContaining({ tipo: "cerco", ramal: "c14", km: 12.25 }),
    ]);

    await ok(pedir(usuario, "POST", `${ruta}/costos`, costo()), 201);
    await ok(
      pedir(
        usuario,
        "POST",
        `${ruta}/costos`,
        costo({
          area: "infraestructura",
          rubro: "Cuadrilla, horas extra al 50 %",
          cantidad: 16.5,
          unidad: "HH",
          precioUnitario: "4200",
        }),
      ),
      201,
    );
    const conCostos = await ok(
      pedir(
        usuario,
        "POST",
        `${ruta}/costos`,
        costo({ area: "personal", rubro: "Seguridad privada", cantidad: 0.333, unidad: "HH", precioUnitario: "0.05" }),
      ),
      201,
    );
    expect(conCostos.costos.map((c: { total: string }) => c.total)).toEqual(["180030.00", "69300.00", "0.02"]);
    expect(conCostos.totales).toEqual({
      porArea: [
        { area: "infraestructura", total: "249330.00" },
        { area: "personal", total: "0.02" },
      ],
      total: "249330.02",
    });
    expect(conCostos.version).toBe(6);

    const firmada = await ok(pedir(jefeDeUp(usuario), "POST", `${ruta}/planilla/firma`, firma(6)));
    expect(firmada.planilla).toEqual({
      firmada: true,
      inicio: iso("2027-07-06T11:00:00-03:00"),
      fin: iso("2027-07-07T18:00:00-03:00"),
      firmadoPor: `usuario:${usuario.id}`,
      cargoOcupado: "jefe_up@belgrano",
      firmadoEn: iso(HOY),
      huella: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    const [evento] = await entorno.eventos("sucesos.planilla-de-costos-firmada", "sucesoId", id);
    expect(evento).toEqual({
      sucesoId: id,
      numero: expect.stringMatching(/^BEL-2027-/),
      empresaId: "emp-dan-ciclo",
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      danoId: registrado.id,
      firmadoEn: iso(HOY),
      inicio: iso("2027-07-06T11:00:00-03:00"),
      fin: iso("2027-07-07T18:00:00-03:00"),
      huella: firmada.planilla.huella,
      moneda: "ARS",
      total: "249330.02",
      porArea: conCostos.totales.porArea,
      costos: conCostos.costos.map(({ id: costoId, registradoEn: _, ...c }: { id: string; registradoEn: string }) => ({
        costoId,
        ...c,
      })),
    });

    // Firmada no suma costos ni se vuelve a firmar.
    const tarde = await pedir(usuario, "POST", `${ruta}/costos`, costo());
    expect(tarde.statusCode, tarde.body).toBe(409);
    expect((await pedir(jefeDeUp(usuario), "POST", `${ruta}/planilla/firma`, firma(firmada.version))).statusCode).toBe(
      409,
    );
    await expect(
      sql`update sucesos.danos_de_terceros set planilla_fin = now() where id = ${registrado.id}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      sql`update sucesos.costos_del_dano set rubro = 'Otro' where dano_id = ${registrado.id}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "42501" });

    const enCurso = await ok(
      pedir(usuario, "POST", `${ruta}/reconstruccion`, {
        estado: "en_curso",
        en: "2027-07-07T08:00:00-03:00",
        version: firmada.version,
      }),
    );
    expect(enCurso.reconstruccion).toEqual({
      estado: "en_curso",
      iniciadaEn: iso("2027-07-07T08:00:00-03:00"),
      cerradaEn: null,
    });
    const cerrada = await ok(
      pedir(usuario, "POST", `${ruta}/reconstruccion`, {
        estado: "cerrada",
        en: "2027-07-08T09:00:00-03:00",
        version: enCurso.version,
      }),
    );
    expect(cerrada.reconstruccion).toEqual({
      estado: "cerrada",
      iniciadaEn: iso("2027-07-07T08:00:00-03:00"),
      cerradaEn: iso("2027-07-08T09:00:00-03:00"),
    });
    const despues = await pedir(usuario, "POST", `${ruta}/bienes`, { tipo: "via", descripcion: "Riel", km: 210 });
    expect(despues.statusCode, despues.body).toBe(409);
    await expect(
      sql`update sucesos.danos_de_terceros set reconstruccion = 'en_curso', reconstruccion_cerrada_en = null
        where id = ${registrado.id}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "42501" });

    expect((await entorno.auditados(`sucesos.dano-de-terceros/${registrado.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "agregar-bien",
      "agregar-bien",
      "agregar-costo",
      "agregar-costo",
      "agregar-costo",
      "firmar",
      "iniciar-reconstruccion",
      "cerrar-reconstruccion",
    ]);
    expect(await ok(pedir(usuario, "GET", `/sucesos/${id}/dano`))).toEqual(cerrada);
    expect(
      (await ok(pedir(usuario, "GET", "/sucesos/danos?reconstruccion=cerrada"))).danos.map((d: { id: string }) => d.id),
    ).toEqual([registrado.id]);
  });

  it("REQ-SUC-027: solo un suceso con terceros registra un daño, uno por suceso, y la planilla se firma con costos y por el concesionario del suceso", async () => {
    const usuario = concesionarioDe("emp-dan-reglas");
    const sinTerceros = await alta(usuario, suceso({ categoria: "otros", subtipo: "corte_via", conTerceros: false }));
    const r = await pedir(usuario, "POST", `/sucesos/${sinTerceros.id}/dano`, { descripcion: "Corte de vía" });
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().codigo).toBe("dano-sin-terceros");

    const { id } = await alta(usuario);
    const dano = await ok(pedir(usuario, "POST", `/sucesos/${id}/dano`, { descripcion: "Apedreo" }), 201);
    expect((await pedir(usuario, "POST", `/sucesos/${id}/dano`, { descripcion: "Otro" })).statusCode).toBe(409);
    const ruta = `/sucesos/danos/${dano.id}`;

    const vacia = await pedir(jefeDeUp(usuario), "POST", `${ruta}/planilla/firma`, firma(1));
    expect(vacia.statusCode, vacia.body).toBe(422);
    expect(vacia.json().codigo).toBe("planilla-incompleta");
    expect(camposDe(vacia)).toEqual(["costos"]);

    const malo = await pedir(usuario, "POST", `${ruta}/costos`, costo({ precioUnitario: "12,50" }));
    expect(malo.statusCode).toBe(400);
    const enBlanco = await pedir(usuario, "POST", `${ruta}/costos`, costo({ rubro: "  ", cantidad: 1.0001 }));
    expect(enBlanco.statusCode, enBlanco.body).toBe(422);
    expect(camposDe(enBlanco)).toEqual(["rubro", "cantidad"]);

    await ok(pedir(usuario, "POST", `${ruta}/costos`, costo()), 201);
    expect((await pedir(jefeDeUp(usuario), "POST", `${ruta}/planilla/firma`, firma(1))).statusCode).toBe(409);
    const desordenada = await pedir(jefeDeUp(usuario), "POST", `${ruta}/planilla/firma`, {
      inicio: "2027-07-07T18:00:00-03:00",
      fin: "2027-07-06T11:00:00-03:00",
      version: 2,
    });
    expect(camposDe(desordenada)).toEqual(["fin"]);
    const sub = subcontratistaDe("emp-dan-reglas", ["c3"]);
    expect((await pedir(sub, "POST", `${ruta}/planilla/firma`, firma(2))).statusCode).toBe(403);

    // La reconstrucción no se cierra sin bienes ni planilla, y no vuelve atrás.
    const sinNada = await pedir(usuario, "POST", `${ruta}/reconstruccion`, { estado: "cerrada", en: HOY, version: 2 });
    expect(sinNada.statusCode, sinNada.body).toBe(422);
    expect(camposDe(sinNada)).toEqual(["bienes", "planilla"]);
    const antes = await pedir(usuario, "POST", `${ruta}/reconstruccion`, {
      estado: "en_curso",
      en: "2027-07-05T10:00:00-03:00",
      version: 2,
    });
    expect(camposDe(antes)).toEqual(["en"]);
    const enCurso = await ok(
      pedir(usuario, "POST", `${ruta}/reconstruccion`, { estado: "en_curso", en: HOY, version: 2 }),
    );
    const otraVez = await pedir(usuario, "POST", `${ruta}/reconstruccion`, {
      estado: "en_curso",
      en: HOY,
      version: enCurso.version,
    });
    expect(otraVez.statusCode, otraVez.body).toBe(409);
    await expect(
      sql`update sucesos.danos_de_terceros set reconstruccion = 'cerrada', reconstruccion_cerrada_en = now()
        where id = ${dano.id}`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "23514" });
    expect(await entorno.eventos("sucesos.planilla-de-costos-firmada", "sucesoId", id)).toEqual([]);
  });
});

describe("ubicación del bien afectado", () => {
  it("REQ-SUC-027: un bien afectado en un ramal inexistente o en un km fuera de la concesión se registra marcado; en otro ramal de la misma línea, ubicado en su tramo", async () => {
    const usuario = concesionarioDe("emp-dan-ubicacion");
    const { id } = await alta(usuario);
    const dano = await ok(pedir(usuario, "POST", `/sucesos/${id}/dano`, { descripcion: "Robo de cable" }), 201);
    const ruta = `/sucesos/danos/${dano.id}/bienes`;
    const desde = entorno.red.consultas.length;

    const inexistente = await ok(
      pedir(usuario, "POST", ruta, { tipo: "cerco", descripcion: "Alambrado", ramal: "c99", km: 5 }),
      201,
    );
    expect(inexistente.bienes).toEqual([expect.objectContaining({ ramal: "c99", km: 5, fueraDeLaConcesion: true })]);
    const fuera = await ok(pedir(usuario, "POST", ruta, { tipo: "via", descripcion: "Riel", km: 700 }), 201);
    expect(fuera.bienes[1]).toMatchObject({ ramal: "c3", km: 700, fueraDeLaConcesion: true });
    const enC14 = await ok(
      pedir(usuario, "POST", ruta, { tipo: "senalamiento", descripcion: "Señal 3", ramal: "c14", km: 12.25 }),
      201,
    );
    expect(enC14.bienes[2]).toMatchObject({ ramal: "c14", km: 12.25, fueraDeLaConcesion: false });

    // Ubicado a la fecha del suceso, dentro de la transacción (ADR 0009 §2).
    expect(entorno.red.consultas.slice(desde)).toEqual([
      expect.objectContaining({ metodo: "tramo", ramal: "c99", km: 5, fecha: "2027-07-06", enTransaccion: true }),
      expect.objectContaining({ metodo: "tramo", ramal: "c3", km: 700, fecha: "2027-07-06", enTransaccion: true }),
      expect.objectContaining({ metodo: "tramo", ramal: "c14", km: 12.25, fecha: "2027-07-06", enTransaccion: true }),
    ]);
    const { rows } = await sql<{ ramal: string; fuera_de_la_concesion: boolean; tramo_id: string | null }>`
      select ramal, fuera_de_la_concesion, tramo_id from sucesos.bienes_afectados_del_dano
      where dano_id = ${dano.id} order by registrado_en, id
    `.execute(entorno.db);
    expect(rows).toEqual([
      { ramal: "c99", fuera_de_la_concesion: true, tramo_id: null },
      { ramal: "c3", fuera_de_la_concesion: true, tramo_id: null },
      { ramal: "c14", fuera_de_la_concesion: false, tramo_id: "tra-c14-0" },
    ]);
    // La base no acepta un bien marcado fuera de la concesión con tramo.
    await expect(
      sql`insert into sucesos.bienes_afectados_del_dano
        (id, suceso_id, dano_id, tipo, descripcion, ramal, km, conservar_hasta, registrado_por, fuera_de_la_concesion,
         tramo_id)
        values ('bie_00000000-0000-0000-0000-000000000000', ${id}, ${dano.id}, 'via', 'Riel', 'c3', 1, '2100-01-01',
          'prueba', true, 'tra-c3-0')`.execute(entorno.db),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-SUC-027: un bien afectado en un ramal concesionado de otra línea es un error de carga: 422 y no se guarda nada", async () => {
    const usuario = concesionarioDe("emp-dan-otra-linea");
    const { id } = await alta(usuario);
    const dano = await ok(pedir(usuario, "POST", `/sucesos/${id}/dano`, { descripcion: "Robo de cable" }), 201);

    const r = await pedir(usuario, "POST", `/sucesos/danos/${dano.id}/bienes`, {
      tipo: "via",
      descripcion: "Riel",
      ramal: "sm1",
      km: 10,
    });
    expect(r.statusCode, r.body).toBe(422);
    expect(r.json().codigo).toBe("ramal-de-otra-linea");
    expect(camposDe(r)).toEqual(["ramal"]);
    expect(await ok(pedir(usuario, "GET", `/sucesos/danos/${dano.id}`))).toMatchObject({ bienes: [], version: 1 });
    expect((await entorno.auditados(`sucesos.dano-de-terceros/${dano.id}`)).map((a) => a.accion)).toEqual(["crear"]);
  });
});

describe("edición del suceso con bienes afectados", () => {
  /** Un suceso con su daño y un bien cargado en C14, con lo que se lee para ver que la edición no cambia nada. */
  const conBien = async (empresa: string) => {
    const usuario = concesionarioDe(empresa);
    const { id } = await alta(usuario);
    const dano = await ok(pedir(usuario, "POST", `/sucesos/${id}/dano`, { descripcion: "Robo de cable" }), 201);
    await ok(
      pedir(usuario, "POST", `/sucesos/danos/${dano.id}/bienes`, {
        tipo: "senalamiento",
        descripcion: "Señal 3",
        ramal: "c14",
        km: 12.25,
      }),
      201,
    );
    const leer = async () => ({
      suceso: await ok(pedir(usuario, "GET", `/sucesos/${id}`)),
      dano: await ok(pedir(usuario, "GET", `/sucesos/danos/${dano.id}`)),
      bienes: (
        await sql`select * from sucesos.bienes_afectados_del_dano where dano_id = ${dano.id} order by id`.execute(
          entorno.db,
        )
      ).rows,
    });
    return { usuario, id, leer };
  };

  async function rechazada(empresa: string, cambios: Record<string, unknown>) {
    const { usuario, id, leer } = await conBien(empresa);
    const antes = await leer();
    const auditadosAntes = await entorno.auditados(`sucesos.suceso/${id}`);

    const r = await pedir(usuario, "PATCH", `/sucesos/${id}`, { ...cambios, version: antes.suceso.version });
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json().codigo).toBe("suceso-con-bienes-afectados");
    expect(r.json().detail).toContain("antes de cargar los bienes");
    expect(await leer()).toEqual(antes);
    expect(await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", id)).toEqual([]);
    expect(await entorno.auditados(`sucesos.suceso/${id}`)).toEqual(auditadosAntes);
  }

  it("REQ-SUC-027: con un bien afectado cargado, cambiar la línea del suceso es un conflicto (409) y no cambia ni el suceso ni el bien", async () => {
    await rechazada("emp-dan-editar-linea", { linea: "san-martin", ramal: "sm1", km: 10 });
  });

  it("REQ-SUC-027: con un bien afectado cargado, cambiar la fecha civil del suceso es un conflicto (409) y no cambia ni el suceso ni el bien, aunque el día UTC sea el mismo", async () => {
    // 5 de julio a las 22 en la Argentina es el 6 en UTC, como el suceso (6 de julio, 13 UTC): cuenta el día civil.
    await rechazada("emp-dan-editar-fecha", { horaSuceso: "2027-07-05T22:00:00-03:00" });
  });

  it("REQ-SUC-027: con un bien afectado cargado, cambiar la hora dentro del mismo día civil, o el ramal o el km del suceso, sigue editando sin tocar el bien", async () => {
    const { usuario, id, leer } = await conBien("emp-dan-editar-hora");
    const antes = await leer();

    const hora = await ok(
      pedir(usuario, "PATCH", `/sucesos/${id}`, {
        horaSuceso: "2027-07-06T00:30:00-03:00",
        version: antes.suceso.version,
      }),
    );
    expect(hora.horaSuceso).toBe(iso("2027-07-06T00:30:00-03:00"));
    const ubicacion = await ok(
      pedir(usuario, "PATCH", `/sucesos/${id}`, { ramal: "c14", km: 30, version: hora.version }),
    );
    expect(ubicacion).toMatchObject({ ramal: "c14", km: 30, fueraDeLaConcesion: false });

    const despues = await leer();
    expect(despues.bienes).toEqual(antes.bienes);
    expect(despues.dano.bienes).toEqual(antes.dano.bienes);
    expect(await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", id)).toHaveLength(2);
  });

  it("REQ-SUC-027: un bien que se carga mientras se edita la línea o la fecha del suceso espera la edición y se ubica con lo nuevo", async () => {
    const usuario = concesionarioDe("emp-dan-editar-a-la-vez");
    const conDano = async () => {
      const { id } = await alta(usuario);
      const dano = await ok(pedir(usuario, "POST", `/sucesos/${id}/dano`, { descripcion: "Robo de cable" }), 201);
      return { id, bienes: `/sucesos/danos/${dano.id}/bienes` };
    };

    // Primero la edición de la línea y detrás el bien en un ramal de la línea anterior: ya es de otra línea (422).
    const linea = await conDano();
    const [cambioDeLinea, enLaAnterior] = await enCola(linea.id, [
      () => pedir(usuario, "PATCH", `/sucesos/${linea.id}`, { linea: "san-martin", ramal: "sm1", km: 10, version: 1 }),
      () => pedir(usuario, "POST", linea.bienes, { tipo: "via", descripcion: "Riel", ramal: "c14", km: 12 }),
    ]);
    expect(cambioDeLinea?.statusCode, cambioDeLinea?.body).toBe(200);
    expect(enLaAnterior?.statusCode, enLaAnterior?.body).toBe(422);
    expect(enLaAnterior?.json().codigo).toBe("ramal-de-otra-linea");

    // Primero la edición de la fecha y detrás el bien: se ubica a la fecha nueva.
    const fecha = await conDano();
    const desde = entorno.red.consultas.length;
    const [cambioDeFecha, bien] = await enCola(fecha.id, [
      () => pedir(usuario, "PATCH", `/sucesos/${fecha.id}`, { horaSuceso: "2027-07-05T22:00:00-03:00", version: 1 }),
      () => pedir(usuario, "POST", fecha.bienes, { tipo: "via", descripcion: "Riel", km: 12 }),
    ]);
    expect(cambioDeFecha?.statusCode, cambioDeFecha?.body).toBe(200);
    expect(bien?.statusCode, bien?.body).toBe(201);
    expect(entorno.red.consultas.slice(desde).filter((c) => c.metodo === "tramo" && c.km === 12)).toEqual([
      expect.objectContaining({ ramal: "c3", fecha: "2027-07-05" }),
    ]);
  });

  it("REQ-SUC-027: una edición de la línea o la fecha que llega mientras se carga un bien espera la carga y ve el bien: 409 y el bien queda con la ubicación del suceso", async () => {
    const usuario = concesionarioDe("emp-dan-bien-y-despues-edicion");
    const conDano = async () => {
      const { id } = await alta(usuario);
      const dano = await ok(pedir(usuario, "POST", `/sucesos/${id}/dano`, { descripcion: "Robo de cable" }), 201);
      return { id, bienes: `/sucesos/danos/${dano.id}/bienes` };
    };

    // Primero el bien y detrás la edición de la línea: la edición lo ve recién confirmado y no cambia la línea.
    const linea = await conDano();
    const [bienEnLinea, cambioDeLinea] = await enCola(linea.id, [
      () => pedir(usuario, "POST", linea.bienes, { tipo: "via", descripcion: "Riel", km: 12 }),
      () => pedir(usuario, "PATCH", `/sucesos/${linea.id}`, { linea: "san-martin", ramal: "sm1", km: 10, version: 1 }),
    ]);
    expect(bienEnLinea?.statusCode, bienEnLinea?.body).toBe(201);
    expect(cambioDeLinea?.statusCode, cambioDeLinea?.body).toBe(409);
    expect(cambioDeLinea?.json().codigo).toBe("suceso-con-bienes-afectados");
    expect(await ok(pedir(usuario, "GET", `/sucesos/${linea.id}`))).toMatchObject({ linea: "belgrano", version: 1 });

    // Primero el bien y detrás la edición de la fecha: tampoco la cambia.
    const fecha = await conDano();
    const [bienEnFecha, cambioDeFecha] = await enCola(fecha.id, [
      () => pedir(usuario, "POST", fecha.bienes, { tipo: "via", descripcion: "Riel", km: 12 }),
      () => pedir(usuario, "PATCH", `/sucesos/${fecha.id}`, { horaSuceso: "2027-07-05T22:00:00-03:00", version: 1 }),
    ]);
    expect(bienEnFecha?.statusCode, bienEnFecha?.body).toBe(201);
    expect(cambioDeFecha?.statusCode, cambioDeFecha?.body).toBe(409);
    expect(cambioDeFecha?.json().codigo).toBe("suceso-con-bienes-afectados");
    expect(await ok(pedir(usuario, "GET", `/sucesos/${fecha.id}`))).toMatchObject({ version: 1 });
  });

  it("REQ-SUC-027: el OpenAPI documenta en la respuesta 409 de la edición del suceso los conflictos por bienes afectados y por arrollamiento registrado", async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { responses: Record<string, { description: string }> }>>;
    };
    const conflicto = documento.paths["/sucesos/{id}"]?.patch?.responses["409"]?.description;
    expect(conflicto).toContain("versión vieja");
    expect(conflicto).toContain("`suceso-con-bienes-afectados`");
    expect(conflicto).toContain("`arrollamiento-registrado`");
  });

  it("REQ-SUC-027: buscar si el suceso tiene bienes afectados usa índices (el del daño por suceso y el de bienes por daño), sin recorrer todos los bienes con el suceso bloqueado", async () => {
    const usuario = concesionarioDe("emp-dan-bienes-por-indice");
    const { id } = await alta(usuario);
    const plan = await entorno.db.transaction().execute(async (trx) => {
      // Con la tabla de prueba chica el planificador elegiría recorrerla igual: se le prohíbe para ver qué índices hay.
      await sql`set local enable_seqscan = off`.execute(trx);
      const filas = await primerBienDelSuceso(trx, id).explain();
      return filas.map((f) => String(f["QUERY PLAN"])).join("\n");
    });
    expect(plan).toContain("un_dano_por_suceso");
    expect(plan).toContain("bienes_afectados_por_dano");
    expect(plan).not.toMatch(/Seq Scan/);
  });
});

describe("arrollamientos", () => {
  it("REQ-SUC-026: una colisión con persona con conductor identificado publica el evento que abre el seguimiento del conductor, con el legajo como dato reservado", async () => {
    const usuario = concesionarioDe("emp-arr-evento");
    const { id } = await alta(usuario, arrollamiento("L-9001"));

    const eventos = await entorno.eventos("sucesos.arrollamiento-registrado", "sucesoId", id);
    expect(eventos).toEqual([
      {
        sucesoId: id,
        numero: expect.stringMatching(/^BEL-2027-/),
        empresaId: "emp-arr-evento",
        linea: "belgrano",
        ramal: "c3",
        km: 210.5,
        horaSuceso: iso(HORA_DEL_SUCESO),
        conductor: { legajo: "L-9001" },
      },
    ]);
    const { rows } = await sql<{ reservados: string[] }>`
      select reservados from eventos.outbox where tipo = 'sucesos.arrollamiento-registrado' and datos->>'sucesoId' = ${id}
    `.execute(entorno.db);
    expect(rows).toEqual([{ reservados: ["conductor"] }]);

    const leido = await pedir(usuario, "GET", `/sucesos/${id}/arrollamiento`);
    expect(leido.statusCode, leido.body).toBe(200);
    expect(leido.json()).toMatchObject({ sucesoId: id, horaSuceso: iso(HORA_DEL_SUCESO) });
    // Sin el rol `datos_reservados`, el historial del trabajador no sale (Ley 25.326; T1-137).
    expect(leido.json()).not.toHaveProperty("historial");
    // El legajo y el nombre nunca salen, ni en la auditoría.
    expect(leido.body).not.toContain("L-9001");
    expect(leido.body).not.toContain("Juan Pérez");
    const { rows: auditoria } = await sql<{ texto: string }>`
      select r::text as texto from auditoria.registro r where recurso = ${`sucesos.arrollamiento/${leido.json().id}`}
    `.execute(entorno.db);
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]?.texto).not.toContain("L-9001");

    // Una edición del suceso no lo vuelve a publicar.
    await ok(pedir(usuario, "PATCH", `/sucesos/${id}`, { otrosDatos: "Con fotos", version: 1 }));
    expect(await entorno.eventos("sucesos.arrollamiento-registrado", "sucesoId", id)).toHaveLength(1);
    expect((await pedir(usuario, "POST", `/sucesos/${id}/arrollamiento`)).statusCode).toBe(409);
    // El seguimiento ya se abrió con ese legajo: no cambia.
    const otroLegajo = await pedir(usuario, "PATCH", `/sucesos/${id}`, {
      conductor: { nombre: "Juan Pérez", legajo: "L-9002" },
      version: 2,
    });
    expect(otroLegajo.statusCode, otroLegajo.body).toBe(409);
  });

  it("REQ-SUC-026: sin el legajo del conductor no abre el seguimiento; al completarlo en la edición, sí, y no lo abre un suceso que no es un arrollamiento", async () => {
    const usuario = concesionarioDe("emp-arr-legajo");
    const { id } = await alta(usuario, arrollamiento(null));
    expect(await entorno.eventos("sucesos.arrollamiento-registrado", "sucesoId", id)).toEqual([]);
    expect((await pedir(usuario, "GET", `/sucesos/${id}/arrollamiento`)).statusCode).toBe(404);
    const sinLegajo = await pedir(usuario, "POST", `/sucesos/${id}/arrollamiento`);
    expect(sinLegajo.statusCode, sinLegajo.body).toBe(422);
    expect(sinLegajo.json().codigo).toBe("no-es-arrollamiento");

    await ok(pedir(usuario, "PATCH", `/sucesos/${id}`, { conductor: { legajo: "L-7001" }, version: 1 }));
    expect(await entorno.eventos("sucesos.arrollamiento-registrado", "sucesoId", id)).toEqual([
      expect.objectContaining({ conductor: { legajo: "L-7001" } }),
    ]);

    const vandalismo = await alta(usuario);
    expect(await entorno.eventos("sucesos.arrollamiento-registrado", "sucesoId", vandalismo.id)).toEqual([]);
    expect((await pedir(usuario, "POST", `/sucesos/${vandalismo.id}/arrollamiento`)).statusCode).toBe(422);
  });

  it("REQ-SUC-026: el historial de arrollamientos del trabajador se consulta desde sus sucesos, solo de su empresa", async () => {
    const usuario = concesionarioDe(CONCESIONARIA);
    const primero = await alta(usuario, arrollamiento("L-3003", { horaSuceso: "2027-05-02T08:00:00-03:00" }));
    const otroConductor = await alta(usuario, arrollamiento("L-4004"));
    // Mismo legajo en otra empresa: es otro trabajador.
    await alta(concesionarioDe("emp-arr-otra"), arrollamiento("L-3003"));
    const segundo = await alta(usuario, arrollamiento("L-3003"));

    const delSegundo = await ok(pedir(RESERVADO, "GET", `/sucesos/${segundo.id}/arrollamiento`));
    expect(delSegundo.historial).toEqual([
      {
        id: expect.stringMatching(/^arr_/),
        sucesoId: primero.id,
        numero: primero.numero,
        linea: "belgrano",
        ramal: "c3",
        km: 210.5,
        horaSuceso: iso("2027-05-02T08:00:00-03:00"),
      },
    ]);
    const delPrimero = await ok(pedir(RESERVADO, "GET", `/sucesos/arrollamientos/${delSegundo.historial[0].id}`));
    expect(delPrimero.historial.map((a: { sucesoId: string }) => a.sucesoId)).toEqual([segundo.id]);
    expect((await ok(pedir(RESERVADO, "GET", `/sucesos/${otroConductor.id}/arrollamiento`))).historial).toEqual([]);

    // Con el rol pero solo en el ramal C14, no ve los sucesos de C3 en el historial.
    const enC14 = await alta(usuario, arrollamiento("L-3003", { ramal: "c14", km: 20 }));
    expect((await ok(pedir(RESERVADO_C14, "GET", `/sucesos/${enC14.id}/arrollamiento`))).historial).toEqual([]);
    expect(
      (await ok(pedir(RESERVADO, "GET", `/sucesos/${enC14.id}/arrollamiento`))).historial.map(
        (a: { sucesoId: string }) => a.sucesoId,
      ),
    ).toEqual([primero.id, segundo.id]);
  });

  it("REQ-SUC-026: el historial del trabajador sale solo con el rol `datos_reservados`; el concesionario y la CNRT sin el rol no lo ven al leer ni al registrar", async () => {
    const usuario = concesionarioDe(CONCESIONARIA);
    const anterior = await alta(usuario, arrollamiento("L-6006", { horaSuceso: "2027-05-03T08:00:00-03:00" }));
    // Cargado sin el legajo; el arrollamiento se registra después, con el legajo completo.
    const nuevo = await alta(usuario, arrollamiento(null));
    await completarLegajo(nuevo.id, "L-6006");

    const registrado = await ok(pedir(RESERVADO, "POST", `/sucesos/${nuevo.id}/arrollamiento`), 201);
    expect(registrado.historial.map((a: { sucesoId: string }) => a.sucesoId)).toEqual([anterior.id]);

    for (const sinRol of [usuario, CNRT]) {
      const delSuceso = await pedir(sinRol, "GET", `/sucesos/${nuevo.id}/arrollamiento`);
      expect(delSuceso.statusCode, delSuceso.body).toBe(200);
      expect(delSuceso.json()).not.toHaveProperty("historial");
      expect(delSuceso.body).not.toContain(anterior.id);
      const porId = await pedir(sinRol, "GET", `/sucesos/arrollamientos/${registrado.id}`);
      expect(porId.statusCode, porId.body).toBe(200);
      expect(porId.json()).not.toHaveProperty("historial");
      expect(porId.body).not.toContain(anterior.id);
    }
    expect((await ok(pedir(RESERVADO, "GET", `/sucesos/arrollamientos/${registrado.id}`))).historial).toHaveLength(1);

    // Registrarlo sin el rol tampoco lo muestra.
    const otro = await alta(usuario, arrollamiento(null));
    await completarLegajo(otro.id, "L-6006");
    const sinRol = await pedir(usuario, "POST", `/sucesos/${otro.id}/arrollamiento`);
    expect(sinRol.statusCode, sinRol.body).toBe(201);
    expect(sinRol.json()).not.toHaveProperty("historial");
    expect(sinRol.body).not.toContain(anterior.id);
  });

  it("REQ-SUC-026: cada lectura del historial del trabajador con el rol `datos_reservados` queda auditada, sin el legajo; sin el rol no se audita lectura", async () => {
    const usuario = concesionarioDe(CONCESIONARIA);
    const anterior = await alta(usuario, arrollamiento("L-9119", { horaSuceso: "2027-05-04T08:00:00-03:00" }));
    const nuevo = await alta(usuario, arrollamiento(null));
    await completarLegajo(nuevo.id, "L-9119");
    const registrado = await ok(pedir(RESERVADO, "POST", `/sucesos/${nuevo.id}/arrollamiento`), 201);
    const previo = await ok(pedir(RESERVADO, "GET", `/sucesos/${anterior.id}/arrollamiento`));
    const lecturas = async (arrollamientoId: string) => {
      const { rows } = await sql<{ accion: string; actor: string; despues: unknown; texto: string }>`
        select accion, actor, despues, despues::text as texto from auditoria.registro
        where recurso = ${`sucesos.historial-del-conductor/${arrollamientoId}`} order by secuencia`.execute(entorno.db);
      return rows;
    };
    // Registrarlo con el rol ya devolvió el historial: esa lectura quedó auditada.
    expect(await lecturas(registrado.id)).toHaveLength(1);

    await ok(pedir(RESERVADO, "GET", `/sucesos/${nuevo.id}/arrollamiento`));
    await ok(pedir(RESERVADO, "GET", `/sucesos/arrollamientos/${registrado.id}`));
    // Sin el rol no hay historial ni lectura que auditar.
    await ok(pedir(usuario, "GET", `/sucesos/${nuevo.id}/arrollamiento`));
    await ok(pedir(CNRT, "GET", `/sucesos/arrollamientos/${registrado.id}`));

    const filas = await lecturas(registrado.id);
    expect(filas).toHaveLength(3);
    for (const fila of filas) {
      expect(fila.accion).toBe("leer");
      expect(fila.actor).toBe(`usuario:${RESERVADO.id}`);
      expect(fila.despues).toEqual({
        arrollamientoId: registrado.id,
        sucesoId: nuevo.id,
        campos: ["historial"],
        arrollamientos: [previo.id],
      });
      // Ley 25.326: la auditoría no guarda el legajo.
      expect(fila.texto).not.toContain("L-9119");
    }
  });

  it("REQ-SUC-026: las rutas del arrollamiento responden con `cache-control: no-store`, con el rol reservado o sin él (Ley 25.326)", async () => {
    const usuario = concesionarioDe(CONCESIONARIA);
    await alta(usuario, arrollamiento("L-9229", { horaSuceso: "2027-05-05T08:00:00-03:00" }));
    const nuevo = await alta(usuario, arrollamiento(null));
    await completarLegajo(nuevo.id, "L-9229");

    const registrado = await pedir(RESERVADO, "POST", `/sucesos/${nuevo.id}/arrollamiento`);
    expect(registrado.statusCode, registrado.body).toBe(201);
    expect(registrado.headers["cache-control"]).toBe("no-store");
    const id = registrado.json().id;

    for (const lector of [RESERVADO, usuario]) {
      for (const ruta of [`/sucesos/${nuevo.id}/arrollamiento`, `/sucesos/arrollamientos/${id}`]) {
        const leido = await pedir(lector, "GET", ruta);
        expect(leido.statusCode, leido.body).toBe(200);
        expect(leido.headers["cache-control"], ruta).toBe("no-store");
      }
    }
  });

  it("REQ-SUC-026: el historial usa el índice parcial de los conductores (solo cuenta el legajo del conductor)", async () => {
    const usuario = concesionarioDe(CONCESIONARIA);
    // El mismo legajo como jefe de tren de un arrollamiento ajeno no es el mismo conductor.
    const conJefe = await alta(usuario, arrollamiento("L-8008", { jefeTren: { legajo: "L-7007" } }));
    const propio = await alta(usuario, arrollamiento("L-7007"));
    const delPropio = await ok(pedir(RESERVADO, "GET", `/sucesos/${propio.id}/arrollamiento`));
    expect(delPropio.historial).toEqual([]);
    expect(
      (await ok(pedir(RESERVADO, "GET", `/sucesos/${conJefe.id}/arrollamiento`))).historial.map(
        (a: { sucesoId: string }) => a.sucesoId,
      ),
    ).not.toContain(propio.id);

    const fila = await entorno.db
      .selectFrom("sucesos.arrollamientos_del_suceso")
      .select(["id", "persona_id"])
      .where("suceso_id", "=", propio.id)
      .executeTakeFirstOrThrow();
    const consulta = consultaDelHistorial(entorno.db, RESERVADO, {
      id: fila.id,
      persona_id: fila.persona_id,
      empresa_id: CONCESIONARIA,
    }).compile();
    // Con pocas filas el planificador prefiere recorrer la tabla: sin eso, el plan muestra qué índices puede usar.
    const cliente = await entorno.base.pool.connect();
    let plan: string;
    try {
      await cliente.query("begin");
      await cliente.query("set local enable_seqscan = off");
      const { rows } = await cliente.query<{ "QUERY PLAN": string }>(`explain ${consulta.sql}`, [
        ...consulta.parameters,
      ]);
      plan = rows.map((r) => r["QUERY PLAN"]).join("\n");
    } finally {
      await cliente.query("rollback");
      cliente.release();
    }
    expect(plan).toContain("personas_del_suceso_conductor_por_legajo");
  });

  it("REQ-SUC-026: un suceso con el arrollamiento registrado no se reclasifica a algo que deja de serlo (409); sin arrollamiento registrado, sí", async () => {
    const usuario = concesionarioDe("emp-arr-reclasificar");
    const { id } = await alta(usuario, arrollamiento("L-1101"));
    const antes = await ok(pedir(usuario, "GET", `/sucesos/${id}`));

    const r = await pedir(usuario, "PATCH", `/sucesos/${id}`, { subtipo: "zona_via", version: antes.version });
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json().codigo).toBe("arrollamiento-registrado");
    expect(await ok(pedir(usuario, "GET", `/sucesos/${id}`))).toEqual(antes);
    expect(await entorno.eventos("sucesos.suceso-actualizado", "sucesoId", id)).toEqual([]);
    // Otra colisión con persona lo sigue siendo: se reclasifica.
    const peatonal = await ok(
      pedir(usuario, "PATCH", `/sucesos/${id}`, { subtipo: "paso_peatonal", version: antes.version }),
    );
    expect(peatonal.subtipo).toBe("paso_peatonal");

    // Sin el arrollamiento registrado (sin legajo), la reclasificación sigue igual.
    const sinLegajo = await alta(usuario, arrollamiento(null));
    expect(
      (await ok(pedir(usuario, "PATCH", `/sucesos/${sinLegajo.id}`, { subtipo: "zona_via", version: 1 }))).subtipo,
    ).toBe("zona_via");
    const vandalismo = await alta(usuario);
    expect(
      (await ok(pedir(usuario, "PATCH", `/sucesos/${vandalismo.id}`, { subtipo: "apedreo", version: 1 }))).subtipo,
    ).toBe("apedreo");
  });
});

describe("autorización por recurso", () => {
  it("REQ-SUC-027: otra empresa y otro ramal reciben 404 al leer o registrar un daño o un arrollamiento del suceso, y no ven nada en los listados", async () => {
    const duenio = concesionarioDe("emp-dan-alcance");
    const { id } = await alta(duenio, arrollamiento("L-5005", { subtipo: "arrollamiento" }));
    const dano = await ok(pedir(duenio, "POST", `/sucesos/${id}/dano`, { descripcion: "Robo de cable" }), 201);
    const delSuceso = await ok(pedir(duenio, "GET", `/sucesos/${id}/arrollamiento`));
    const sinArrollamiento = await alta(duenio, arrollamiento(null));

    const ajenos = [concesionarioDe("emp-dan-ajena"), subcontratistaDe("emp-dan-alcance", ["c14"])];
    for (const ajeno of ajenos) {
      const pedidos: [Parameters<Entorno["pedir"]>[1], string, unknown?][] = [
        ["GET", `/sucesos/${id}/dano`],
        ["POST", `/sucesos/${id}/dano`, { descripcion: "x" }],
        ["GET", `/sucesos/danos/${dano.id}`],
        ["POST", `/sucesos/danos/${dano.id}/bienes`, { tipo: "via", descripcion: "Riel", km: 1 }],
        ["POST", `/sucesos/danos/${dano.id}/costos`, costo()],
        ["POST", `/sucesos/danos/${dano.id}/planilla/firma`, firma(1)],
        ["POST", `/sucesos/danos/${dano.id}/reconstruccion`, { estado: "en_curso", en: HOY, version: 1 }],
        ["GET", `/sucesos/${id}/arrollamiento`],
        ["GET", `/sucesos/arrollamientos/${delSuceso.id}`],
        ["POST", `/sucesos/${id}/arrollamiento`],
        ["POST", `/sucesos/${sinArrollamiento.id}/arrollamiento`],
      ];
      for (const [metodo, url, cuerpo] of pedidos) {
        const r = await pedir(ajeno, metodo, url, cuerpo);
        expect(r.statusCode, `${ajeno.id} ${metodo} ${url}: ${r.body}`).toBe(404);
        expect(r.body).not.toContain("Robo de cable");
      }
      // Un 404 del daño o del arrollamiento no nombra el suceso.
      expect((await pedir(ajeno, "GET", `/sucesos/danos/${dano.id}`)).body).not.toContain(id);
      expect((await pedir(ajeno, "GET", `/sucesos/arrollamientos/${delSuceso.id}`)).body).not.toContain(id);
      expect((await ok(pedir(ajeno, "GET", "/sucesos/danos"))).danos).toEqual([]);
      expect((await ok(pedir(ajeno, "GET", "/sucesos/arrollamientos"))).arrollamientos).toEqual([]);
    }

    // Un bien en un ramal fuera del alcance de quien lo carga, tampoco.
    const sub = subcontratistaDe("emp-dan-alcance", ["c3"]);
    const otroRamal = await pedir(sub, "POST", `/sucesos/danos/${dano.id}/bienes`, {
      tipo: "via",
      descripcion: "Riel",
      ramal: "c14",
      km: 1,
    });
    expect(otroRamal.statusCode, otroRamal.body).toBe(404);

    // Nada cambió.
    expect(await ok(pedir(duenio, "GET", `/sucesos/danos/${dano.id}`))).toMatchObject({
      bienes: [],
      costos: [],
      version: 1,
      reconstruccion: { estado: "pendiente" },
    });
    expect(await entorno.eventos("sucesos.arrollamiento-registrado", "sucesoId", sinArrollamiento.id)).toEqual([]);
    expect((await ok(pedir(duenio, "GET", "/sucesos/danos"))).danos.map((d: { id: string }) => d.id)).toEqual([
      dano.id,
    ]);
    expect(
      (await ok(pedir(duenio, "GET", "/sucesos/arrollamientos"))).arrollamientos.map((a: { id: string }) => a.id),
    ).toEqual([delSuceso.id]);
    // La CNRT lee todo.
    await ok(pedir(CNRT, "GET", `/sucesos/danos/${dano.id}`));
    await ok(pedir(CNRT, "GET", `/sucesos/arrollamientos/${delSuceso.id}`));
  });
});

describe("alcance antes que el bloqueo del daño", () => {
  /**
   * Toma el daño con FOR UPDATE desde otra conexión (sin confirmar), lanza el pedido y mira, con `pg_blocking_pids`,
   * cuántas sesiones quedaron esperando a ese bloqueo (hasta `esperados` o 3 s) y si el pedido respondió antes de 2 s.
   * Después suelta el bloqueo (antes corre `mientras`, si viene) y devuelve todo con la respuesta final.
   */
  async function conElDanoBloqueado(
    danoId: string,
    pedido: () => Promise<LightMyRequestResponse>,
    esperados = 0,
    mientras?: () => Promise<void>,
  ) {
    const cliente = await entorno.base.pool.connect();
    try {
      await cliente.query("begin");
      await cliente.query("select id from sucesos.danos_de_terceros where id = $1 for update", [danoId]);
      const pid = (await cliente.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid as number;
      const enCurso = pedido();
      let enEspera = 0;
      let antes: LightMyRequestResponse | "esperando";
      try {
        if (esperados > 0) {
          const limite = Date.now() + 3000;
          while ((await encolados(pid)) < esperados && Date.now() < limite) {
            await new Promise((r) => setTimeout(r, 20));
          }
          enEspera = await encolados(pid);
          antes = "esperando";
        } else {
          antes = await Promise.race([
            enCurso,
            new Promise<"esperando">((r) => setTimeout(() => r("esperando"), 2000)),
          ]);
          enEspera = await encolados(pid);
        }
        await mientras?.();
      } finally {
        await cliente.query("commit");
      }
      return { antes, enEspera, respuesta: await enCurso };
    } finally {
      cliente.release();
    }
  }

  it("REQ-SUC-010: quien no tiene el daño en su alcance recibe 404 sin esperar el bloqueo de otra transacción ni tomar uno; con alcance, espera y escribe", async () => {
    const usuario = concesionarioDe("emp-dan-alcance-bloqueo");
    const { id } = await alta(usuario);
    const dano = await ok(pedir(usuario, "POST", `/sucesos/${id}/dano`, { descripcion: "Robo de cable" }), 201);
    const ruta = `/sucesos/danos/${dano.id}`;
    await ok(pedir(usuario, "POST", `${ruta}/costos`, costo()), 201);

    // Otra empresa, y un subcontratista de la misma en un ramal que no es el del suceso (contrato 7.2.10.2): ni la
    // demora antes del 404 les dice que el daño existe y que alguien lo está editando (ley 25.326 art. 9).
    const ajenos = [
      concesionarioDe("emp-dan-alcance-bloqueo-otra"),
      subcontratistaDe("emp-dan-alcance-bloqueo", ["c14"]),
    ];
    const pedidos: [string, (u: Usuario) => Promise<LightMyRequestResponse>][] = [
      [
        "cargar un bien",
        (u) => pedir(u, "POST", `${ruta}/bienes`, { tipo: "cerco", descripcion: "Alambrado", km: 210 }),
      ],
      ["cargar un costo", (u) => pedir(u, "POST", `${ruta}/costos`, costo())],
      ["firmar la planilla", (u) => pedir(u, "POST", `${ruta}/planilla/firma`, firma(2))],
      [
        "avanzar la reconstrucción",
        (u) => pedir(u, "POST", `${ruta}/reconstruccion`, { estado: "en_curso", en: HOY, version: 2 }),
      ],
    ];
    for (const ajeno of ajenos) {
      for (const [operacion, pedido] of pedidos) {
        const caso = `${ajeno.id}: ${operacion}`;
        const { antes, enEspera, respuesta } = await conElDanoBloqueado(dano.id, () => pedido(ajeno));
        expect(antes === "esperando" ? "esperando" : antes.statusCode, caso).toBe(404);
        // No quedó en la cola del daño ni tomó su bloqueo.
        expect(enEspera, caso).toBe(0);
        expect(respuesta.body, caso).toContain(dano.id);
      }
    }

    // Quien lo tiene en su alcance sí queda en la cola del daño y, cuando se suelta, escribe.
    const { enEspera, respuesta } = await conElDanoBloqueado(
      dano.id,
      () => pedir(usuario, "POST", `${ruta}/costos`, costo({ rubro: "Cuadrilla" })),
      1,
    );
    expect(enEspera, "el pedido con alcance no espera al daño bloqueado").toBe(1);
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    expect(respuesta.json().costos).toHaveLength(2);
    expect(respuesta.json().version).toBe(3);
  });

  /** Las cuatro escrituras de un daño, para quien la pide sobre `ruta` (el daño ya tiene un costo: versión 2). */
  const escrituras: [string, (u: Usuario, ruta: string) => Promise<LightMyRequestResponse>][] = [
    [
      "cargar un bien",
      (u, ruta) => pedir(u, "POST", `${ruta}/bienes`, { tipo: "cerco", descripcion: "Alambrado", km: 210 }),
    ],
    ["cargar un costo", (u, ruta) => pedir(u, "POST", `${ruta}/costos`, costo({ rubro: "Cuadrilla" }))],
    ["firmar la planilla", (u, ruta) => pedir(u, "POST", `${ruta}/planilla/firma`, firma(2))],
    [
      "avanzar la reconstrucción",
      (u, ruta) => pedir(u, "POST", `${ruta}/reconstruccion`, { estado: "en_curso", en: HOY, version: 2 }),
    ],
  ];

  /** Un suceso en C3 con un daño y un costo cargado, del concesionario de la empresa. */
  async function danoConCosto(empresa: string) {
    const editor = concesionarioDe(empresa);
    const { id } = await alta(editor);
    const dano = await ok(pedir(editor, "POST", `/sucesos/${id}/dano`, { descripcion: "Robo de cable" }), 201);
    const ruta = `/sucesos/danos/${dano.id}`;
    await ok(pedir(editor, "POST", `${ruta}/costos`, costo()), 201);
    return { editor, id, dano, ruta };
  }

  /** El daño no cambió: un costo, sin bienes, sin firmar, la reconstrucción pendiente y la versión 2. */
  async function sinCambios(editor: Usuario, ruta: string, caso: string) {
    const dano = await ok(pedir(editor, "GET", ruta));
    expect(dano, caso).toMatchObject({
      bienes: [],
      costos: [expect.objectContaining({ rubro: "Cable de señales" })],
      version: 2,
      planilla: { firmada: false },
      reconstruccion: { estado: "pendiente" },
    });
    expect(dano.costos, caso).toHaveLength(1);
  }

  it("REQ-SUC-010: si mientras un pedido espera el daño bloqueado le cambian el ramal del suceso fuera de su alcance, se vuelve a autorizar con el bloqueo y responde 404 sin escribir", async () => {
    for (const [operacion, escribir] of escrituras) {
      const { editor, id, dano, ruta } = await danoConCosto(
        `emp-dan-ramal-espera-${escrituras.findIndex(([o]) => o === operacion)}`,
      );
      // Un subcontratista con alcance solo en C3 (contrato 7.2.10.2) pasa la primera autorización y queda en la cola del daño.
      const sub = subcontratistaDe(editor.empresa, ["c3"]);
      const { enEspera, respuesta } = await conElDanoBloqueado(
        dano.id,
        () => escribir(sub, ruta),
        1,
        async () => {
          // Mientras espera, el concesionario pasa el suceso a C14 y confirma.
          const { version } = await ok(pedir(editor, "GET", `/sucesos/${id}`));
          await ok(pedir(editor, "PATCH", `/sucesos/${id}`, { ramal: "c14", km: 30, version }));
        },
      );
      expect(enEspera, `${operacion}: el pedido no espera al daño bloqueado`).toBe(1);
      expect(respuesta.statusCode, `${operacion}: ${respuesta.body}`).toBe(404);
      expect(respuesta.body, operacion).toContain(dano.id);
      await sinCambios(editor, ruta, operacion);
    }
  });

  it("REQ-SUC-010: una escritura del daño que llega mientras se edita el ramal del suceso espera la edición y se autoriza con el ramal nuevo (404 si quedó fuera de su alcance, sin escribir)", async () => {
    for (const [operacion, escribir] of escrituras) {
      const { editor, id, ruta } = await danoConCosto(
        `emp-dan-ramal-edicion-${escrituras.findIndex(([o]) => o === operacion)}`,
      );
      const sub = subcontratistaDe(editor.empresa, ["c3"]);
      // Otra conexión edita el suceso como `editarSuceso` (FOR UPDATE) y lo pasa a C14, sin confirmar todavía.
      const cliente = await entorno.base.pool.connect();
      let respuesta: LightMyRequestResponse;
      try {
        await cliente.query("begin");
        await cliente.query("select id from sucesos.sucesos where id = $1 for update", [id]);
        await cliente.query("update sucesos.sucesos set ramal = 'c14', km = 30 where id = $1", [id]);
        const pid = (await cliente.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]?.pid as number;
        const enCurso = escribir(sub, ruta);
        const antes = await Promise.race([
          enCurso.then(() => "respondió" as const),
          (async () => {
            const limite = Date.now() + 3000;
            while ((await encolados(pid)) < 1 && Date.now() < limite) await new Promise((r) => setTimeout(r, 20));
            return (await encolados(pid)) >= 1 ? ("esperando" as const) : ("respondió" as const);
          })(),
        ]);
        // El pedido espera a la edición: no autoriza con el ramal que estaba antes de confirmarse.
        expect(antes, operacion).toBe("esperando");
        await cliente.query("commit");
        respuesta = await enCurso;
      } catch (error) {
        await cliente.query("rollback");
        throw error;
      } finally {
        cliente.release();
      }
      expect(respuesta.statusCode, `${operacion}: ${respuesta.body}`).toBe(404);
      await sinCambios(editor, ruta, operacion);
    }
  });
});
