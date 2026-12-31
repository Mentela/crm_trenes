// Corregir un surco mal cargado y los límites del alta (T2-118; REQ-TRA-005; técnico 3.1 inc. 1; reglamento operativo de San
// Martín y Urquiza, introducción inc. k). Por ruta, contra PostgreSQL real y con `crm_app` (ADR 0011).
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { sumarDias } from "@crm/plazos";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { leerSurco } from "../aplicacion/index.ts";
import { conLaHoraDeLaBase } from "../db/horaDeLaBase.test-utils.ts";
import { MAXIMO_DE_RAMALES } from "../dominio/surcos.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { crearRedEnMemoria, precaucion } from "../redEnMemoria.test-utils.ts";

const SURCOS = "/trafico/surcos";
const EMPRESA = "concesionaria";
const ANA = USUARIOS.concesionario;
const MOTIVO = "Lo cargó mal Ana Prueba Nombrada: es de carga";
/** Con el motivo escrito que pide sacar a un tren de los de pasajeros. */
const PORQUE = { motivoDeLaCorreccion: MOTIVO };
/** De la concesionaria, limitada a un ramal. */
const DEL_C3: Usuario = { ...ANA, id: "u-ana-c3", alcance: { ...ANA.alcance, ramales: ["c3"] } };
const OPERADOR: Usuario = {
  id: "u-operador",
  nombre: "u-operador",
  empresa: "operador-ejemplo",
  roles: ["operador"],
  alcance: { empresas: ["operador-ejemplo"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};
const OTRO_OPERADOR: Usuario = {
  ...OPERADOR,
  id: "u-operador-dos",
  empresa: "operador-dos",
  alcance: { ...OPERADOR.alcance, empresas: ["operador-dos", "operador-ejemplo", EMPRESA] },
};

/** Lunes. */
const AHORA = new Date("2027-04-05T10:00:00-03:00");
const HOY = "2027-04-05";
const MAS = (dias: number) => sumarDias(HOY, dias);
const red = crearRedEnMemoria();
let ahora = AHORA;
let entorno: Entorno;
let soltar = () => {};

const pedir = async (usuario: Usuario, method: "GET" | "POST", url: string, payload?: object) =>
  entorno.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(payload ? { payload } : {}),
  });
type Pedido = () => ReturnType<typeof pedir>;

/** Por un ramal, del km 0 al 20, a 60 km/h: tantos minutos. */
const por = (ramal: string, minutos = 20, desde = 0, hasta = 20) => ({
  recorrido: [
    { ramal, km: desde, hora: "08:00" },
    { ramal, km: hasta, hora: `08:${String(minutos).padStart(2, "0")}` },
  ],
});
const HORARIO = { dias: [1, 2, 3, 4, 5, 6, 7], ...por("c3") };
const SURCO = {
  linea: "belgrano",
  tren: "565",
  tipo: "carga",
  operadorEmpresaId: "operador-ejemplo",
  vigenteDesde: MAS(5),
  ...HORARIO,
};
const alta = (cambios: object = {}, usuario = ANA) => pedir(usuario, "POST", SURCOS, { ...SURCO, ...cambios });
const versionar = (id: string, version: number, cambios: object = {}, usuario = ANA) =>
  pedir(usuario, "POST", `${SURCOS}/${id}/versiones`, { version, vigenteDesde: MAS(10), ...HORARIO, ...cambios });
const dejaDeCircular = (id: string, version: number, vigenteDesde: string) =>
  pedir(ANA, "POST", `${SURCOS}/${id}/versiones`, { version, vigenteDesde, circula: false });
const ACTO = { acto: "Resolución 14/2027", fechaDelActo: HOY, acuerdoConElPrestador: "Nota de acuerdo 7" };
const aprobar = (id: string, version: number, usuario = ANA) =>
  pedir(usuario, "POST", `${SURCOS}/${id}/aprobacion`, { version, ...ACTO });
const descartar = (id: string, version: number, cambios: object = {}, usuario = ANA) =>
  pedir(usuario, "POST", `${SURCOS}/${id}/descarte`, { version, motivo: "cargada-por-error", ...cambios });
async function hecho(respuesta: ReturnType<typeof pedir>) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}
const leer = async (id: string, usuario = ANA) => (await pedir(usuario, "GET", `${SURCOS}/${id}`)).json();
/** El tipo y la versión con que circula el tren ese día. */
async function diagrama(fecha: string) {
  const r = await pedir(ANA, "GET", `${SURCOS}/diagrama?fecha=${fecha}`);
  expect(r.statusCode, r.body).toBe(200);
  return r.json().surcos.map((s: { tipo: string; version: { version: number } }) => [s.tipo, s.version.version]);
}
const trenes = async (filtro: string) =>
  (await pedir(ANA, "GET", `${SURCOS}?${filtro}`)).json().surcos.map((s: { tren: string }) => s.tren);

const loGuardado = async () =>
  (
    await sql`
      select (select count(*)::int from trafico.surcos) as surcos,
             (select count(*)::int from trafico.versiones_de_surco) as versiones,
             (select count(*)::int from trafico.puntos_de_surco) as puntos,
             (select count(*)::int from trafico.aprobaciones_de_surco) as aprobaciones,
             (select count(*)::int from trafico.descartes_de_surco) as descartes,
             (select count(*)::int from auditoria.registro) as auditoria,
             (select count(*)::int from eventos.outbox) as eventos`.execute(entorno.dbDuena)
  ).rows[0];
async function noGuardaNada(hacer: Pedido, estado: number, codigo?: string) {
  const antes = await loGuardado();
  const r = await hacer();
  expect(r.statusCode, r.body).toBe(estado);
  if (codigo) expect(r.json().codigo, r.body).toBe(codigo);
  expect(await loGuardado()).toEqual(antes);
  return r.json();
}
async function ultimos() {
  const { rows: auditoria } = await sql<Record<string, unknown>>`
    select actor, accion, recurso, antes, despues from auditoria.registro order by secuencia desc limit 1`.execute(
    entorno.dbDuena,
  );
  const { rows: eventos } = await sql<Record<string, unknown>>`
    select tipo, version, externo, datos from eventos.outbox order by seq desc limit 1`.execute(entorno.dbDuena);
  return { auditoria: auditoria[0], evento: eventos[0] };
}

/** Toma lo que diga esa orden, en otra transacción, hasta que se llame a `soltar`. Devuelve cómo esperar a que termine. */
async function tomado(orden: ReturnType<typeof sql>) {
  let adentro = () => {};
  const yaAdentro = new Promise<void>((resolver) => {
    adentro = resolver;
  });
  const sigue = new Promise<void>((resolver) => {
    soltar = resolver;
  });
  const tapon = entorno.dbDuena.transaction().execute(async (trx) => {
    await orden.execute(trx);
    adentro();
    await sigue;
  });
  await yaAdentro;
  return () => tapon;
}
const LA_AUDITORIA = sql`select 1 from auditoria.cabeza for update`;
const hayEsperando = (cuantas: number) =>
  expect
    .poll(
      async () =>
        (
          await entorno.base.pool.query(
            "select 1 from pg_locks l join pg_stat_activity a using (pid) where not l.granted and a.datname = current_database()",
          )
        ).rowCount,
      { timeout: 10_000 },
    )
    .toBe(cuantas);

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: { ahora: () => ahora },
    consultasDeRed: red,
    tomaDePosesion: {
      actaDeLaRed: async () => ({ fechaDelActa: "2027-03-01", referenciaDelActa: "Acta de TdP N.º 1" }),
      concesion: { empresa: EMPRESA, tomaDePosesion: new Date("2027-03-01T00:00:00-03:00") },
    },
  });
});
beforeEach(async () => {
  ahora = AHORA;
  soltar = () => {};
  red.tramos = ["c3", "c4"].map((ramal) => ({ ramal, kmDesde: 0, kmHasta: 100 }));
  red.velocidades = red.tramos.map((t) => ({ ...t, kmPorHora: 60 }));
  red.precauciones = [];
  red.consultas = [];
  // Nada se borra: cada test arranca de cero con la dueña y los triggers apagados.
  await sql`
    set session_replication_role = replica;
    delete from trafico.motivos_de_correccion_de_surco;
    delete from trafico.descartes_de_surco;
    delete from trafico.aprobaciones_de_surco;
    delete from trafico.puntos_de_surco;
    delete from trafico.versiones_de_surco;
    delete from trafico.surcos;
    set session_replication_role = default`.execute(entorno.dbDuena);
});
afterEach(() => soltar());
afterAll(() => entorno?.cerrar());

describe("corregir el tipo de un tren", () => {
  it("REQ-TRA-005: un tren de pasajeros cargado como carga se saca de circulación y se da de alta de nuevo con su tipo; lo que ya circuló se sigue leyendo como circuló", async () => {
    const mal = await hecho(alta({ vigenteDesde: MAS(1) }));
    ahora = new Date(`${MAS(3)}T10:00:00-03:00`);
    const bien = { tipo: "pasajeros", vigenteDesde: MAS(4) };
    // Mientras circula no hay otro con ese número, y se dice cómo corregirlo.
    const { detail } = await noGuardaNada(() => alta(bien), 409, "tren-con-surco");
    expect(detail).toContain("es de tipo carga y el tren circula sin fin");
    expect(detail).toContain("circula: false");
    await hecho(dejaDeCircular(mal.id, 1, MAS(4)));
    const nuevo = await hecho(alta(bien));
    expect(nuevo.id).not.toBe(mal.id);
    expect((await ultimos()).auditoria).toMatchObject({
      accion: "crear",
      recurso: `trafico.surco/${nuevo.id}`,
      antes: null,
      despues: { id: nuevo.id, tipo: "pasajeros", reemplazaA: mal.id },
    });
    // Un tren de pasajeros no rige sin su acto.
    expect(await diagrama(MAS(4))).toEqual([]);
    await hecho(aprobar(nuevo.id, 1));
    const porDia = [];
    for (let dia = 0; dia <= 4; dia++) porDia.push(await diagrama(MAS(dia)));
    expect(porDia).toEqual([[], [["carga", 1]], [["carga", 1]], [["carga", 1]], [["pasajeros", 1]]]);
    // El anterior sigue entero, con su tipo, y ya no se cambia.
    const historia = await leer(mal.id);
    expect(historia).toMatchObject({ tipo: "carga", versiones: [{ version: 2, circula: false }, { version: 1 }] });
    expect(historia.versiones[1].rige).toEqual({ desde: MAS(1), hasta: MAS(3) });
    await noGuardaNada(() => versionar(mal.id, 2), 409, "surco-reemplazado");
  });

  it("REQ-TRA-005: el alta con otro tipo no se pisa con un día en que el anterior todavía circula, tampoco con una versión posterior ni después de otra corrección", async () => {
    const uno = await hecho(alta({ vigenteDesde: MAS(1) }));
    await hecho(dejaDeCircular(uno.id, 1, MAS(8)));
    const pronto = await noGuardaNada(() => alta({ tipo: "servicio", vigenteDesde: MAS(7) }), 409, "tren-con-surco");
    expect(pronto.detail).toContain(`circula hasta el ${MAS(7)}`);
    const dos = await hecho(alta({ tipo: "pasajeros", vigenteDesde: MAS(10) }));
    const antes = await noGuardaNada(() => versionar(dos.id, 1, { vigenteDesde: MAS(7) }), 409, "tren-con-surco");
    expect(antes.detail).toContain(`El ${MAS(7)} ese tren todavía circula con su surco anterior`);
    // El segundo no llegó a regir, pero el primero todavía circula.
    await hecho(descartar(dos.id, 1));
    await noGuardaNada(() => alta({ tipo: "servicio", vigenteDesde: MAS(7) }), 409, "tren-con-surco");
    await hecho(alta({ tipo: "servicio", vigenteDesde: MAS(8), ...PORQUE }));
    expect(await diagrama(MAS(7))).toEqual([["carga", 1]]);
    expect(await diagrama(MAS(8))).toEqual([["servicio", 1]]);
  });

  it("REQ-TRA-005: el que no llegó a regir se corrige sin esperar: el de carga que se saca antes de su primer día y el de pasajeros que se descarta o se venció sin su acto", async () => {
    const carga = await hecho(alta());
    await hecho(dejaDeCircular(carga.id, 1, MAS(5)));
    const pasajeros = await hecho(alta({ tipo: "pasajeros" }));
    // El que todavía se puede aprobar se descarta primero, para que nadie lo pierda sin querer.
    const { detail } = await noGuardaNada(() => alta({ tipo: "zorra" }), 409, "tren-con-surco");
    expect(detail).toContain("descartala");
    await hecho(descartar(pasajeros.id, 1));
    await hecho(alta({ tipo: "zorra", ...PORQUE }));
    expect(await diagrama(MAS(5))).toEqual([["zorra", 1]]);

    const vencido = await hecho(alta({ tren: "9", tipo: "pasajeros", vigenteDesde: MAS(1) }));
    ahora = new Date(`${MAS(1)}T10:00:00-03:00`);
    await hecho(alta({ tren: "9", ...PORQUE }));
    await noGuardaNada(() => aprobar(vencido.id, 1), 409);
    // Y deja de figurar entre los pendientes.
    expect(await trenes("vencidas=true")).toEqual([]);
  });

  it("REQ-TRA-005: con el mismo tipo sigue siendo el mismo surco: se carga otra versión, aunque haya dejado de circular", async () => {
    const { id } = await hecho(alta({ vigenteDesde: MAS(1) }));
    await hecho(dejaDeCircular(id, 1, MAS(2)));
    const r = await noGuardaNada(() => alta(), 409, "tren-con-surco");
    expect(r.detail).toContain("se carga como otra versión");
    await hecho(versionar(id, 2));
  });

  it("REQ-TRA-005: con dos altas a la vez del mismo tren corregido entra una sola, y si a la vez vuelve a circular el anterior, también", async () => {
    const { id } = await hecho(alta());
    await hecho(dejaDeCircular(id, 1, MAS(5)));
    const altas = await Promise.all([alta({ tipo: "pasajeros" }), alta({ tipo: "servicio" }), alta({ tipo: "zorra" })]);
    expect(altas.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);

    const otro = await hecho(alta({ tren: "9" }));
    await hecho(dejaDeCircular(otro.id, 1, MAS(5)));
    const tapon = await tomado(LA_AUDITORIA);
    const vuelve = versionar(otro.id, 2, { vigenteDesde: MAS(6) });
    await hayEsperando(1);
    const corregido = alta({ tren: "9", tipo: "servicio" });
    await hayEsperando(2);
    soltar();
    await tapon();
    expect([(await vuelve).statusCode, (await corregido).statusCode]).toEqual([201, 409]);
  });

  it("REQ-TRA-005: ni al corregir el tipo entra un horario más rápido que la vía", async () => {
    const { id } = await hecho(alta());
    await hecho(dejaDeCircular(id, 1, MAS(5)));
    await noGuardaNada(() => alta({ tipo: "pasajeros", ...por("c3", 19) }), 422, "surco-mas-rapido-que-la-via");
    const nuevo = await hecho(alta({ tipo: "pasajeros" }));
    // La red cambia durante el trámite; al descartar la segunda, la primera se vuelve a medir para aprobarla.
    await hecho(versionar(nuevo.id, 1));
    red.velocidades = red.velocidades.map((v) => ({ ...v, kmPorHora: 40 }));
    await hecho(descartar(nuevo.id, 2));
    await noGuardaNada(() => aprobar(nuevo.id, 1), 422, "surco-mas-rapido-que-la-via");
    expect(await diagrama(MAS(5))).toEqual([]);
  });
});

describe("un tren de pasajeros que pasa a otro tipo", () => {
  /** Circula desde mañana con su acto y, desde el día 4, deja de circular, también con su acto. */
  async function queCirculo() {
    const { id } = await hecho(alta({ tipo: "pasajeros", vigenteDesde: MAS(1) }));
    await hecho(aprobar(id, 1));
    ahora = new Date(`${MAS(2)}T10:00:00-03:00`);
    await hecho(dejaDeCircular(id, 1, MAS(4)));
    await hecho(aprobar(id, 2));
    return id as string;
  }
  const DESDE_EL_4 = { vigenteDesde: MAS(4) };

  it("REQ-TRA-005: pide un motivo escrito, que queda reservado: la auditoría y el evento llevan su id (Ley 25.326)", async () => {
    const id = await queCirculo();
    for (const motivoDeLaCorreccion of [undefined, null, "", "  "]) {
      const r = await noGuardaNada(() => alta({ ...DESDE_EL_4, motivoDeLaCorreccion }), 422, "surco-invalido");
      expect(r.errores).toEqual([{ campo: "motivoDeLaCorreccion", mensaje: expect.stringMatching(/\S/) }]);
    }
    expect((await alta(DESDE_EL_4)).json().detail).toContain("es de pasajeros");
    await noGuardaNada(() => alta({ ...DESDE_EL_4, motivoDeLaCorreccion: "x".repeat(1001) }), 400);
    // Un alta que no corrige nada no lo lleva: se perdería sin avisar.
    await noGuardaNada(() => alta({ ...DESDE_EL_4, tren: "9", ...PORQUE }), 422, "surco-invalido");

    const nuevo = await hecho(alta({ ...DESDE_EL_4, motivoDeLaCorreccion: ` ${MOTIVO} ` }));
    const { rows } = await sql<{ id: string }>`
      select id, surco_id, motivo from trafico.motivos_de_correccion_de_surco`.execute(entorno.dbDuena);
    expect(rows).toEqual([{ id: expect.stringMatching(/^mcs_/), surco_id: nuevo.id, motivo: MOTIVO }]);
    const { auditoria, evento } = await ultimos();
    const motivoDeLaCorreccionId = rows[0]?.id;
    expect(auditoria).toMatchObject({ accion: "crear", despues: { reemplazaA: id, motivoDeLaCorreccionId } });
    expect(evento).toMatchObject({
      tipo: "trafico.surco.versionado",
      datos: { surcoId: nuevo.id, reemplazaA: id, motivoDeLaCorreccionId },
    });
    expect(JSON.stringify([auditoria, evento])).not.toContain("Nombrada");
  });

  it("REQ-TRA-005: el motivo lo lee solo la concesionaria; la CNRT, quien corre el tren y los demás saben que está y que no se les muestra", async () => {
    const id = await queCirculo();
    const nuevo = await hecho(alta({ ...DESDE_EL_4, ...PORQUE }));
    const motivoDe = (surco: { historial: { motivoDeLaCorreccion?: unknown }[] }) =>
      surco.historial.map((s) => s.motivoDeLaCorreccion);
    const visto = { id: expect.stringMatching(/^mcs_/), texto: MOTIVO };
    expect(motivoDe(nuevo)).toEqual([visto, undefined]);
    for (const surco of [id, nuevo.id]) expect(motivoDe(await leer(surco))).toEqual([visto, undefined]);
    const deOtraEmpresa: Usuario = {
      ...ANA,
      id: "u-vecina",
      empresa: "otra",
      alcance: { ...ANA.alcance, empresas: ["otra", EMPRESA] },
    };
    for (const usuario of [OPERADOR, USUARIOS.cnrt, deOtraEmpresa]) {
      const respuestas = [
        ...[id, nuevo.id].map((surco) => `${SURCOS}/${surco}`),
        SURCOS,
        ...[2, 4].map((dia) => `${SURCOS}/diagrama?fecha=${MAS(dia)}`),
      ];
      for (const url of respuestas) {
        const r = await pedir(usuario, "GET", url);
        expect(r.statusCode, `${usuario.id} ${url}`).toBe(200);
        expect(r.body, `${usuario.id} ${url}`).not.toContain("Nombrada");
      }
      expect(motivoDe(await leer(nuevo.id, usuario))).toEqual([{ ...visto, texto: null }, undefined]);
    }
    // El subcontratista, del tren que corre su empresa; y quien suma ese rol al de concesionario, que la identidad ya frena.
    for (const roles of [["subcontratista"], ["concesionario", "subcontratista"]] as Usuario["roles"][]) {
      const operadorEmpresaId = roles.length === 1 ? "via-norte" : EMPRESA;
      const usuario: Usuario = {
        ...ANA,
        id: "u-sub",
        empresa: operadorEmpresaId,
        roles,
        alcance: { ...ANA.alcance, empresas: ["via-norte", EMPRESA] },
      };
      const tren = `sub${roles.length}`;
      const propio = await hecho(alta({ tren, tipo: "pasajeros", operadorEmpresaId }));
      await hecho(descartar(propio.id, 1));
      const suyo = await hecho(alta({ tren, operadorEmpresaId, ...PORQUE }));
      const leido = await leerSurco(entorno.dependencias, usuario, suyo.id);
      expect(motivoDe(leido as never), roles.join()).toEqual([{ ...visto, texto: null }, undefined]);
      if (roles.length === 1) expect(await leer(suyo.id, usuario)).toEqual(leido);
    }
  });

  it("REQ-TRA-005: el anterior no se borra ni cambia de tipo, y los días que circuló siguen siendo de pasajeros, también en el diagrama", async () => {
    const id = await queCirculo();
    const antes = await leer(id);
    const nuevo = await hecho(alta({ ...DESDE_EL_4, ...PORQUE }));
    const { reemplazadoPor, historial, ...sigue } = await leer(id);
    expect(sigue).toEqual(antes);
    expect(sigue).toMatchObject({
      tipo: "pasajeros",
      versiones: [{ version: 2 }, { rige: { desde: MAS(1), hasta: MAS(3) } }],
    });
    expect(reemplazadoPor).toEqual({ id: nuevo.id, tipo: "carga" });
    expect(historial).toHaveLength(2);
    ahora = new Date(`${MAS(6)}T10:00:00-03:00`);
    const porDia = [];
    for (let dia = 0; dia <= 5; dia++) porDia.push(await diagrama(MAS(dia)));
    const [pasajeros, carga] = [[["pasajeros", 1]], [["carga", 1]]];
    expect(porDia).toEqual([[], pasajeros, pasajeros, pasajeros, carga, carga]);
  });

  it("REQ-TRA-005: el nuevo y el anterior se nombran el uno al otro, y el historial dice que fue de pasajeros, desde cuándo y con qué acto", async () => {
    const id = await queCirculo();
    const nuevo = await hecho(alta({ ...DESDE_EL_4, ...PORQUE }));
    const [dePasajeros, deCarga] = [
      { id, tipo: "pasajeros" },
      { id: nuevo.id, tipo: "carga" },
    ];
    expect(nuevo.reemplazaA).toEqual(dePasajeros);
    expect(nuevo.reemplazadoPor).toBeUndefined();
    const esperado = [
      {
        ...deCarga,
        creadoEn: `${MAS(2)}T10:00:00-03:00`,
        versiones: [{ version: 1, rige: { desde: MAS(4), hasta: null } }],
      },
      {
        ...dePasajeros,
        creadoEn: `${HOY}T10:00:00-03:00`,
        versiones: [
          { version: 2, vigenteDesde: MAS(4), circula: false, aprobacion: ACTO },
          { version: 1, vigenteDesde: MAS(1), circula: true, rige: { desde: MAS(1), hasta: MAS(3) }, aprobacion: ACTO },
        ],
      },
    ];
    expect(nuevo.historial).toMatchObject(esperado);
    expect((await leer(id)).historial).toEqual(nuevo.historial);
    // El operador ve el historial de su tren sin los textos del acto.
    const suyo = (await leer(nuevo.id, OPERADOR)).historial[1];
    expect(suyo).toMatchObject({
      ...dePasajeros,
      versiones: [{}, { aprobacion: { acto: null, acuerdoConElPrestador: null, fechaDelActo: HOY } }],
    });
    // En las listas también van los dos sentidos.
    const enlaces = async (url: string) =>
      (await pedir(ANA, "GET", url))
        .json()
        .surcos.map((s: Record<string, unknown>) => [s.reemplazaA, s.reemplazadoPor]);
    expect(await enlaces(SURCOS)).toEqual([
      [dePasajeros, undefined],
      [undefined, deCarga],
    ]);
    expect(await enlaces(`${SURCOS}/diagrama?fecha=${MAS(2)}`)).toEqual([[undefined, deCarga]]);
    expect(await enlaces(`${SURCOS}/diagrama?fecha=${MAS(4)}`)).toEqual([[dePasajeros, undefined]]);
  });

  it("REQ-TRA-005: a quien no puede ver el anterior no se le nombra, ni el historial ni el motivo (contrato 7.2.10.2)", async () => {
    const anterior = await hecho(alta({ tipo: "pasajeros", ...por("c4") }));
    await hecho(descartar(anterior.id, 1));
    const nuevo = await hecho(alta(PORQUE));
    const cnrtDelC3: Usuario = { ...USUARIOS.cnrt, alcance: { ...USUARIOS.cnrt.alcance, ramales: ["c3"] } };
    for (const usuario of [DEL_C3, cnrtDelC3]) {
      for (const url of [`${SURCOS}/${nuevo.id}`, SURCOS, `${SURCOS}/diagrama?fecha=${MAS(5)}`]) {
        const { body } = await pedir(usuario, "GET", url);
        expect(body).toContain(nuevo.id);
        expect(body).not.toMatch(new RegExp(`${anterior.id}|reemplaza|historial|mcs_|Nombrada|pasajeros`));
      }
    }
    // Con otra corrección después, ven esa y siguen sin saber de la primera.
    await hecho(dejaDeCircular(nuevo.id, 1, MAS(5)));
    const tercero = await hecho(alta({ tipo: "servicio" }));
    expect(tercero.historial).toHaveLength(3);
    for (const usuario of [DEL_C3, cnrtDelC3]) {
      const { body } = await pedir(usuario, "GET", `${SURCOS}/${tercero.id}`);
      expect(JSON.parse(body).historial).toHaveLength(2);
      expect(body).not.toMatch(new RegExp(`${anterior.id}|mcs_|Nombrada|pasajeros`));
    }
  });

  it("REQ-TRA-005: en las demás correcciones de tipo el motivo es opcional", async () => {
    const corregido = async (tren: string, cambios: object) => {
      const { id } = await hecho(alta({ tren }));
      await hecho(dejaDeCircular(id, 1, MAS(5)));
      return hecho(alta({ tren, tipo: "pasajeros", ...cambios }));
    };
    const sin = await corregido("1", {});
    expect(sin.historial[0]).not.toHaveProperty("motivoDeLaCorreccion");
    expect((await ultimos()).evento?.datos).toMatchObject({ motivoDeLaCorreccionId: null });
    const con = await corregido("2", { motivoDeLaCorreccion: "Es de pasajeros" });
    expect(con.historial[0].motivoDeLaCorreccion).toMatchObject({ texto: "Es de pasajeros" });
  });

  it("REQ-TRA-005: si lo que espera el acto es la baja de un tren que todavía circula, dice que falta registrarlo, no que se la descarte", async () => {
    const { id } = await hecho(alta({ tipo: "pasajeros", vigenteDesde: MAS(1) }));
    await hecho(aprobar(id, 1));
    ahora = new Date(`${MAS(2)}T10:00:00-03:00`);
    const nueva = { ...DESDE_EL_4, ...PORQUE };
    expect((await noGuardaNada(() => alta(nueva), 409, "tren-con-surco")).detail).toContain("registrá su acto");
    await hecho(dejaDeCircular(id, 1, MAS(4)));
    const { detail } = await noGuardaNada(() => alta(nueva), 409, "tren-con-surco");
    expect(detail).toContain(`la versión 2, que lo saca de circulación desde el ${MAS(4)}, espera su acto`);
    expect(detail).not.toContain("descart");
    await hecho(aprobar(id, 2));
    await hecho(alta(nueva));
  });
});

describe("el 409 del alta", () => {
  it("REQ-TRA-005: a quien no puede ver el surco que ya está le dice que el número no está disponible y a quién consultar, sin nada del otro (contrato 7.2.10.2)", async () => {
    const { id } = await hecho(alta({ ...por("c4") }));
    const neutro = () => noGuardaNada(() => alta({ tipo: "servicio" }, DEL_C3), 409, "tren-no-disponible");
    const r = await neutro();
    expect(r.detail).toBe(
      "El tren 565 no está disponible para operador-ejemplo en la línea belgrano: puede estar en ramales que no ves. " +
        "Consultalo con quien planifica la línea entera en la concesionaria",
    );
    expect(JSON.stringify(r)).not.toMatch(new RegExp(`${id}|c4|carga|versión|${MAS(5)}`));
    // Tampoco cambia si el otro ya dejó de circular: no se corrige lo que no se ve.
    await hecho(dejaDeCircular(id, 1, MAS(5)));
    expect(await neutro()).toEqual(r);
    // A quien lo ve se le dice qué hacer.
    expect((await alta({ ...por("c4") })).json().detail).toContain("se carga como otra versión");
  });

  it("REQ-TRA-005: un surco va por un máximo de ramales: con uno más, 422 antes de leer la red", async () => {
    const recorrido = (cuantos: number) =>
      Array.from({ length: cuantos }, (_, i) => i).flatMap((i) => {
        const hora = (m: number) =>
          `${String(8 + Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
        return [
          { ramal: `r${i}`, km: 0, hora: hora(i * 20) },
          { ramal: `r${i}`, km: 20, hora: hora(i * 20 + 20) },
        ];
      });
    red.tramos = Array.from({ length: MAXIMO_DE_RAMALES + 1 }, (_, i) => ({ ramal: `r${i}`, kmDesde: 0, kmHasta: 20 }));
    red.velocidades = red.tramos.map((t) => ({ ...t, kmPorHora: 60 }));
    const r = await noGuardaNada(() => alta({ recorrido: recorrido(MAXIMO_DE_RAMALES + 1) }), 422, "surco-invalido");
    expect(r.errores).toEqual([{ campo: "recorrido", mensaje: `Hasta ${MAXIMO_DE_RAMALES} ramales distintos` }]);
    expect(red.consultas).toEqual([]);
    const { id } = await hecho(alta({ recorrido: recorrido(MAXIMO_DE_RAMALES) }));
    // Sin cambios cargados, 32 lecturas por ramal: es lo que el tope acota.
    expect(red.consultas).toHaveLength(32 * MAXIMO_DE_RAMALES);
    await noGuardaNada(() => versionar(id, 1, { recorrido: recorrido(MAXIMO_DE_RAMALES + 1) }), 422, "surco-invalido");
  });
});

describe("lo que un 409 no le cuenta a quien está limitado a unos ramales (contrato 7.2.10.2)", () => {
  type Respuesta = Record<string, unknown>;
  /** Todo el cuerpo, con el estado y el código, sin la ruta que se pidió ni el número de tren. */
  const sinLoPedido = ({ instance: _, ...r }: Respuesta, tren = "565") =>
    JSON.parse(JSON.stringify(r).replaceAll(`El tren ${tren} `, "El tren N "));
  const neutro = async (hacer: Pedido, tren?: string) =>
    sinLoPedido(await noGuardaNada(hacer, 409, "tren-no-disponible"), tren);
  const QUE_NO_SE_DICE = /c4|carga|servicio|pasajeros|tipo|anterior|nuevo|reemplaz|circula|sur_|2027/;
  /** Lo que contesta el alta cuando el último surco del tren está entero en otro ramal. */
  async function altaDeUnoAjeno() {
    await hecho(alta({ tren: "ajeno", ...por("c4") }));
    return neutro(() => alta({ tren: "ajeno", tipo: "servicio" }, DEL_C3), "ajeno");
  }

  it("REQ-TRA-005: si no ve el surco que reemplazó al suyo, versionar, aprobar y descartar dicen solo que ya no se puede cambiar", async () => {
    const respuestas: Respuesta[] = [];
    // El que lo reemplazó circula, dejó de circular o es de otro tipo: no se nota cuál de los tres.
    for (const [tren, tipo] of [
      ["565", "carga"],
      ["566", "carga"],
      ["567", "servicio"],
    ] as const) {
      const { id } = await hecho(alta({ tren, tipo: "pasajeros" }));
      await hecho(descartar(id, 1));
      const nuevo = await hecho(alta({ tren, tipo, ...por("c4"), ...PORQUE }));
      if (tren === "566") await hecho(dejaDeCircular(nuevo.id, 1, MAS(5)));
      expect(JSON.stringify(await leer(id, DEL_C3))).not.toMatch(/reemplaz|historial/);
      for (const cambio of [
        () => versionar(id, 1, {}, DEL_C3),
        () => aprobar(id, 1, DEL_C3),
        () => descartar(id, 1, {}, DEL_C3),
      ]) {
        respuestas.push(await neutro(cambio, tren));
      }
      // Quien ve el otro sabe dónde se carga el cambio.
      const visto = await noGuardaNada(() => versionar(id, 1), 409, "surco-reemplazado");
      expect(visto.detail).toContain("se carga en el surco nuevo");
    }
    expect(respuestas).toHaveLength(9);
    for (const r of respuestas) expect(r).toEqual(respuestas[0]);
    expect(respuestas[0]?.title).toBe("Ese surco ya no se puede cambiar");
    expect(respuestas[0]?.detail).toContain("Consultalo con quien planifica la línea entera");
    expect(JSON.stringify(respuestas[0])).not.toMatch(QUE_NO_SE_DICE);
  });

  it("REQ-TRA-005: si el que todavía circula ese día es uno que no ve, dice que el número no está disponible desde ese día, sin nombrarlo ni decir hasta cuándo", async () => {
    const respuestas = [await altaDeUnoAjeno()];
    for (const [tren, tipo, ultimoDia] of [
      ["565", "carga", 7],
      ["566", "maquinaria", 9],
    ] as const) {
      const oculto = await hecho(alta({ tren, tipo, vigenteDesde: MAS(1), ...por("c4") }));
      await hecho(dejaDeCircular(oculto.id, 1, MAS(ultimoDia + 1)));
      const suyo = await hecho(alta({ tren, tipo: "pasajeros", vigenteDesde: MAS(ultimoDia + 1) }));
      const antes = (usuario: Usuario) => versionar(suyo.id, 1, { vigenteDesde: MAS(7) }, usuario);
      respuestas.push(await neutro(() => antes(DEL_C3), tren));
      expect((await noGuardaNada(() => antes(ANA), 409, "tren-con-surco")).detail).toContain("surco anterior");
      await hecho(descartar(suyo.id, 1));
      const deServicio = (usuario: Usuario, vigenteDesde = MAS(6)) =>
        alta({ tren, tipo: "servicio", vigenteDesde, ...PORQUE }, usuario);
      respuestas.push(await neutro(() => deServicio(DEL_C3), tren));
      // A quien lo ve, la fecha se le dice con el tipo del surco que circula, no con el del último.
      const { detail } = await noGuardaNada(() => deServicio(ANA), 409, "tren-con-surco");
      expect(detail).toContain(`circula hasta el ${MAS(ultimoDia)} con un surco anterior, de tipo ${tipo}`);
      expect(detail).not.toContain("pasajeros");
      // El día siguiente al último ya se puede.
      await hecho(deServicio(DEL_C3, MAS(ultimoDia + 1)));
    }
    expect(respuestas).toHaveLength(5);
    for (const r of respuestas) expect(r).toEqual(respuestas[0]);
    expect(respuestas[0]?.errores).toEqual([
      { campo: "vigenteDesde", mensaje: "Ese número de tren no está disponible desde ese día" },
    ]);
    expect(JSON.stringify(respuestas[0])).not.toMatch(QUE_NO_SE_DICE);
  });

  it("REQ-TRA-005: tampoco le dice hasta qué día circula una versión que no ve de un surco que sí ve", async () => {
    const { id } = await hecho(alta({ vigenteDesde: MAS(1), ...por("c4") }));
    await hecho(versionar(id, 1, { vigenteDesde: MAS(5) }));
    await hecho(dejaDeCircular(id, 2, MAS(5)));
    const corregida = (usuario: Usuario) => alta({ tipo: "servicio", vigenteDesde: MAS(4) }, usuario);
    expect(await neutro(() => corregida(DEL_C3))).toEqual(await altaDeUnoAjeno());
    const { detail } = await noGuardaNada(() => corregida(ANA), 409, "tren-con-surco");
    expect(detail).toContain(`es de tipo carga y el tren circula hasta el ${MAS(4)}`);
  });

  it("REQ-TRA-005: lo que le dice de una versión en trámite que ve no cambia si otro surco que no ve todavía circula", async () => {
    const respuestas: Respuesta[] = [];
    for (const [tren, conOculto] of [
      ["565", true],
      ["566", false],
    ] as const) {
      if (conOculto) {
        const oculto = await hecho(alta({ tren, vigenteDesde: MAS(1), ...por("c4") }));
        await hecho(dejaDeCircular(oculto.id, 1, MAS(8)));
      }
      const suyo = await hecho(alta({ tren, tipo: "pasajeros", vigenteDesde: MAS(8) }));
      const deServicio = (usuario = DEL_C3) =>
        alta({ tren, tipo: "servicio", vigenteDesde: MAS(6), ...PORQUE }, usuario);
      respuestas.push(sinLoPedido(await noGuardaNada(() => deServicio(), 409, "tren-con-surco"), tren));
      // Lo mismo si la que está en trámite es la que lo saca de circulación.
      await hecho(descartar(suyo.id, 1));
      await hecho(dejaDeCircular(suyo.id, 1, MAS(9)));
      respuestas.push(sinLoPedido(await noGuardaNada(() => deServicio(), 409, "tren-con-surco"), tren));
      // Y tampoco a quien ve los dos: registrar esa baja no saca de circulación al otro.
      const { detail } = await noGuardaNada(() => deServicio(ANA), 409, "tren-con-surco");
      expect(detail).toContain("descartala");
    }
    for (const r of respuestas) expect(r.detail).toContain("descartala");
    expect(respuestas.slice(2)).toEqual(respuestas.slice(0, 2));
  });

  it("REQ-TRA-005: de un número de versión que no ve, aunque esté entre los que ve, contesta lo mismo que de uno que no existe", async () => {
    const { id } = await hecho(alta({ tipo: "pasajeros" }));
    await hecho(versionar(id, 1, por("c4")));
    await hecho(descartar(id, 2));
    await hecho(versionar(id, 2));
    const comparar = async () => {
      for (const cambio of [
        (version: number) => aprobar(id, version, DEL_C3),
        (version: number) => descartar(id, version, {}, DEL_C3),
      ]) {
        const [oculta, ninguna] = [await noGuardaNada(() => cambio(2), 409), await noGuardaNada(() => cambio(9), 409)];
        expect(oculta).toEqual(ninguna);
      }
    };
    // Con la 3 en trámite, con la 1 y con todas descartadas.
    await comparar();
    await hecho(descartar(id, 3));
    await comparar();
    await noGuardaNada(() => descartar(id, 3, {}, DEL_C3), 409, "version-descartada");
    await hecho(descartar(id, 1));
    await comparar();
  });

  it("REQ-TRA-005: OpenAPI declara el 409 neutro en el alta y en los tres cambios", () => {
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, { post: { responses: Record<string, { description: string }> } }>;
    };
    for (const ruta of ["", "/{id}/versiones", "/{id}/aprobacion", "/{id}/descarte"]) {
      const { description } = paths[`${SURCOS}${ruta}`]?.post.responses["409"] ?? {};
      expect(description, ruta).toContain("tren-no-disponible");
    }
  });
});

describe("una versión de pasajeros anterior que todavía se puede aprobar", () => {
  const MAS_3 = `${MAS(3)}T10:00:00-03:00`;
  const DE_CARGA = { vigenteDesde: MAS(5), ...PORQUE };

  it("REQ-TRA-005: aunque la última se haya vencido, el alta con otro tipo pide descartarla: si no, ese trámite se pierde sin aviso", async () => {
    const { id } = await hecho(alta({ tipo: "pasajeros", vigenteDesde: MAS(30) }));
    await hecho(versionar(id, 1, { vigenteDesde: MAS(2) }));
    ahora = new Date(MAS_3);
    const { detail } = await noGuardaNada(() => alta(DE_CARGA), 409, "tren-con-surco");
    expect(detail).toContain("la versión 1, que todavía se puede aprobar: descartala");
    expect(detail).toContain("primero la 2");
    await hecho(descartar(id, 2));
    expect((await noGuardaNada(() => alta(DE_CARGA), 409, "tren-con-surco")).detail).toContain("la versión 1,");
    await hecho(descartar(id, 1));
    await hecho(alta(DE_CARGA));
  });

  it("REQ-TRA-005: la que ya tiene una posterior aprobada no lo traba, porque no se puede aprobar más", async () => {
    const { id } = await hecho(alta({ tipo: "pasajeros", vigenteDesde: MAS(30) }));
    await hecho(versionar(id, 1, { vigenteDesde: MAS(2) }));
    await hecho(aprobar(id, 2));
    await hecho(dejaDeCircular(id, 2, MAS(5)));
    await hecho(aprobar(id, 3));
    ahora = new Date(MAS_3);
    await hecho(alta(DE_CARGA));
  });

  it("REQ-TRA-005: si la que espera es la que lo saca de circulación, pide registrar su acto y descartar antes la última", async () => {
    const { id } = await hecho(alta({ tipo: "pasajeros", vigenteDesde: MAS(1) }));
    await hecho(aprobar(id, 1));
    await hecho(dejaDeCircular(id, 1, MAS(5)));
    await hecho(versionar(id, 2, { vigenteDesde: MAS(2) }));
    ahora = new Date(MAS_3);
    const { detail } = await noGuardaNada(() => alta(DE_CARGA), 409, "tren-con-surco");
    expect(detail).toContain(`la versión 2, que lo saca de circulación desde el ${MAS(5)}, espera su acto`);
    expect(detail).toContain("descartá antes la 3");
    await hecho(descartar(id, 3));
    await hecho(aprobar(id, 2));
    await hecho(alta(DE_CARGA));
  });

  it("REQ-TRA-005: a quien no ve esa versión le dice solo que el número no está disponible (contrato 7.2.10.2)", async () => {
    const { id } = await hecho(alta({ tipo: "pasajeros", vigenteDesde: MAS(30), ...por("c4") }));
    await hecho(versionar(id, 1, { vigenteDesde: MAS(2) }));
    ahora = new Date(MAS_3);
    const { instance: _, ...r } = await noGuardaNada(() => alta(DE_CARGA, DEL_C3), 409, "tren-no-disponible");
    expect(JSON.stringify(r)).not.toMatch(/versi|pasajeros|aprobar|descart|c4|2027/);
    await hecho(alta({ tren: "ajeno", ...por("c4") }));
    const ajeno = await noGuardaNada(() => alta({ ...DE_CARGA, tren: "ajeno" }, DEL_C3), 409, "tren-no-disponible");
    expect({ ...ajeno, detail: ajeno.detail.replace("ajeno", "565"), instance: undefined }).toEqual({
      ...r,
      instance: undefined,
    });
  });
});

describe("descartar una versión de pasajeros", () => {
  const PASAJEROS = { tipo: "pasajeros", vigenteDesde: MAS(3) };

  it("REQ-TRA-005: la rechazada o cargada por error se descarta con un motivo de la lista; queda en la historia, se audita, se publica y no se puede aprobar", async () => {
    const { id } = await hecho(alta(PASAJEROS));
    await hecho(aprobar(id, 1));
    const { versiones } = await hecho(versionar(id, 1, { vigenteDesde: MAS(6) }));
    const surco = await hecho(descartar(id, 2, { motivo: "rechazada" }));
    const descarte = {
      motivo: "rechazada",
      registradoPor: "usuario:u-concesionario",
      registradoEn: "2027-04-05T10:00:00-03:00",
    };
    expect(surco.versiones[0]).toEqual({ ...versiones[0], faltaAprobacion: false, descarte });
    expect(await leer(id, OPERADOR)).toMatchObject({ versiones: [{ descarte }, { descarte: null }] });
    const { auditoria, evento } = await ultimos();
    expect(auditoria).toMatchObject({
      actor: "usuario:u-concesionario",
      accion: "descartar",
      recurso: `trafico.surco/${id}`,
      antes: { version: 2, descarte: null },
      despues: { version: 2, descarte },
    });
    expect(evento).toEqual({
      tipo: "trafico.surco.descartado",
      version: 1,
      externo: false,
      datos: {
        surcoId: id,
        versionId: versiones[0].id,
        empresaId: EMPRESA,
        operadorEmpresaId: "operador-ejemplo",
        linea: "belgrano",
        ramales: ["c3"],
        tren: "565",
        tipo: "pasajeros",
        version: 2,
        vigenteDesde: MAS(6),
        circula: true,
        motivo: "rechazada",
      },
    });
    for (const otraVez of [() => aprobar(id, 2), () => descartar(id, 2)]) {
      await noGuardaNada(otraVez, 409, "version-descartada");
    }
    expect(await diagrama(MAS(6))).toEqual([["pasajeros", 1]]);
    // La que sigue lleva el número que sigue, y en el listado va la que vale.
    expect((await pedir(ANA, "GET", SURCOS)).json().surcos[0].version.version).toBe(1);
    await noGuardaNada(() => versionar(id, 1), 409);
    expect((await hecho(versionar(id, 2))).versiones[0]).toMatchObject({ version: 3, descarte: null });
  });

  it("REQ-TRA-005: al descartar la última, la anterior que seguía en trámite se puede aprobar; y dejar de circular va con los ramales de esa", async () => {
    const { id } = await hecho(alta(PASAJEROS));
    await hecho(versionar(id, 1, por("c4")));
    await noGuardaNada(() => aprobar(id, 1), 409, "version-reemplazada");
    await noGuardaNada(() => descartar(id, 1), 409, "version-reemplazada");
    await hecho(descartar(id, 2));
    expect(await trenes("sinAprobar=true")).toEqual(["565"]);
    // La descartada, que salía de su ramal, no la deja afuera.
    await hecho(aprobar(id, 1, DEL_C3));
    expect(await diagrama(MAS(3))).toEqual([["pasajeros", 1]]);
    await hecho(dejaDeCircular(id, 2, MAS(9)));
    expect((await ultimos()).evento?.datos).toMatchObject({ circula: false, ramales: ["c3"] });
  });

  it("REQ-TRA-005: quien no ve la versión descartada, que salía de su alcance, versiona con la última que sí ve; quien la ve manda esa", async () => {
    const { id } = await hecho(alta(PASAJEROS));
    await hecho(aprobar(id, 1));
    await hecho(versionar(id, 1, por("c4")));
    // Con la última sin descartar fuera de su alcance, no.
    await noGuardaNada(() => versionar(id, 1, {}, DEL_C3), 404);
    await hecho(descartar(id, 2));
    expect((await leer(id, DEL_C3)).versiones.map((v: { version: number }) => v.version)).toEqual([1]);
    await noGuardaNada(() => versionar(id, 1), 409);
    // Nada le dice que el 2 existe: contesta lo mismo que con un número que no.
    for (const accion of [versionar, descartar, aprobar]) {
      const conNumero = (version: number) =>
        accion === aprobar
          ? noGuardaNada(() => aprobar(id, version, DEL_C3), 409)
          : noGuardaNada(() => (accion as typeof versionar)(id, version, {}, DEL_C3), 409);
      expect(await conNumero(2)).toEqual(await conNumero(9));
    }
    const { versiones } = await hecho(versionar(id, 1, {}, DEL_C3));
    expect(versiones.map((v: { version: number }) => v.version)).toEqual([3, 1]);
    // Y ya no vale la que veía: otra persona la cambió.
    await noGuardaNada(() => versionar(id, 1, {}, DEL_C3), 409);
    await hecho(versionar(id, 3, {}, DEL_C3));
  });

  it("REQ-TRA-005: con todas descartadas, quien ve solo la primera también versiona con esa", async () => {
    const { id } = await hecho(alta(PASAJEROS));
    await hecho(versionar(id, 1, por("c4")));
    for (const version of [2, 1]) await hecho(descartar(id, version));
    await noGuardaNada(() => versionar(id, 1), 409);
    expect((await hecho(versionar(id, 1, {}, DEL_C3))).versiones[0]).toMatchObject({ version: 3 });
  });

  it("REQ-TRA-005: si mientras se mide el horario alguien carga o descarta otra versión que esa persona ve, 409; si no la ve, no lo traba", async () => {
    const { id } = await hecho(alta(PASAJEROS));
    await hecho(aprobar(id, 1));
    /** Hace algo a mitad del cambio, después de mirar la última versión y antes de guardar. */
    const mientrasSeMide = async (algo: () => Promise<unknown>, cambio: Pedido) => {
      const leerLaRed = red.velocidadesDeTramo;
      red.velocidadesDeTramo = async (...pedido) => {
        red.velocidadesDeTramo = leerLaRed;
        await algo();
        return leerLaRed(...pedido);
      };
      return cambio();
    };
    const r = await mientrasSeMide(
      () => hecho(versionar(id, 1)),
      () => versionar(id, 1, {}, DEL_C3),
    );
    expect(r.statusCode, r.body).toBe(409);
    const otro = await mientrasSeMide(
      () => hecho(descartar(id, 2)),
      () => versionar(id, 2, {}, DEL_C3),
    );
    expect(otro.statusCode, otro.body).toBe(409);
    const ajeno = await mientrasSeMide(
      async () => {
        await hecho(versionar(id, 2, por("c4")));
        await hecho(descartar(id, 3));
      },
      () => versionar(id, 2, {}, DEL_C3),
    );
    expect(ajeno.statusCode, ajeno.body).toBe(201);
    expect(ajeno.json().versiones[0].version).toBe(4);
  });

  it("REQ-TRA-005: en un surco ya reemplazado no se aprueba ni se descarta nada: 409 y no un error del sistema", async () => {
    // La 2 se descarta antes, porque todavía se podía aprobar; la 1 se venció sin su acto y es la que se podría descartar.
    const { id } = await hecho(alta({ ...PASAJEROS, vigenteDesde: MAS(2) }));
    await hecho(versionar(id, 1, { vigenteDesde: MAS(30) }));
    await hecho(descartar(id, 2));
    ahora = new Date(`${MAS(3)}T10:00:00-03:00`);
    await hecho(alta({ vigenteDesde: MAS(5), ...PORQUE }));
    for (const version of [1, 2]) await noGuardaNada(() => descartar(id, version), 409, "surco-reemplazado");
    for (const version of [1, 2]) await noGuardaNada(() => aprobar(id, version), 409, "surco-reemplazado");
  });

  it("REQ-TRA-005: tampoco si lo reemplazan mientras se descarta o se aprueba", async () => {
    const { id } = await hecho(alta({ ...PASAJEROS, vigenteDesde: MAS(1) }));
    const otro = await hecho(alta({ ...PASAJEROS, tren: "9", vigenteDesde: MAS(1) }));
    // La aprobación se cruza con la medianoche: ese día el horario se venció y otro lo reemplazó.
    const leerLaRed = red.velocidadesDeTramo;
    red.velocidadesDeTramo = async (...pedido) => {
      red.velocidadesDeTramo = leerLaRed;
      ahora = new Date(`${MAS(1)}T10:00:00-03:00`);
      await hecho(alta({ tren: "9", ...PORQUE }));
      return leerLaRed(...pedido);
    };
    const acto = await aprobar(otro.id, 1);
    expect([acto.statusCode, acto.json().codigo]).toEqual([409, "surco-reemplazado"]);

    const tapon = await tomado(LA_AUDITORIA);
    const nuevo = alta(PORQUE);
    await hayEsperando(1);
    const descarte = descartar(id, 1);
    await hayEsperando(2);
    soltar();
    await tapon();
    expect((await nuevo).statusCode).toBe(201);
    expect([(await descarte).statusCode, (await descarte).json().codigo]).toEqual([409, "surco-reemplazado"]);
  });

  it("REQ-TRA-005: OpenAPI declara el 409 de un surco reemplazado al aprobar y al descartar", () => {
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, { post: { responses: Record<string, { description: string }> } }>;
    };
    for (const ruta of ["versiones", "aprobacion", "descarte"]) {
      expect(paths[`${SURCOS}/{id}/${ruta}`]?.post.responses["409"]?.description, ruta).toContain("surco-reemplazado");
    }
  });

  it("REQ-TRA-005: «sin acto a tiempo» vale recién cuando empezó la vigencia; antes, 422 que lo explica", async () => {
    const { id } = await hecho(alta(PASAJEROS));
    const sinActo = () => descartar(id, 1, { motivo: "sin-acto-a-tiempo" });
    ahora = new Date(`${MAS(2)}T23:59:59-03:00`);
    const r = await noGuardaNada(sinActo, 422, "surco-invalido");
    expect(r.errores).toEqual([{ campo: "motivo", mensaje: expect.stringContaining(`empieza el ${MAS(3)}`) }]);
    ahora = new Date(`${MAS(3)}T00:00:00-03:00`);
    expect((await hecho(sinActo())).versiones[0].descarte.motivo).toBe("sin-acto-a-tiempo");
  });

  it("REQ-TRA-005: la que ya tiene su acto, haya regido o no, y la de un tren que no es de pasajeros no se descartan", async () => {
    const { id } = await hecho(alta(PASAJEROS));
    await hecho(aprobar(id, 1));
    await noGuardaNada(() => descartar(id, 1), 409, "ya-aprobada");
    const carga = await hecho(alta({ tren: "9", vigenteDesde: MAS(1) }));
    ahora = new Date(`${MAS(4)}T10:00:00-03:00`);
    expect(await diagrama(MAS(4))).toEqual([
      ["carga", 1],
      ["pasajeros", 1],
    ]);
    await noGuardaNada(() => descartar(id, 1), 409, "ya-aprobada");
    await noGuardaNada(() => descartar(carga.id, 1), 409, "no-lleva-aprobacion");
    expect(await diagrama(MAS(4))).toHaveLength(2);
  });

  it("REQ-TRA-005: el motivo es de la lista cerrada, y la versión, una que existe", async () => {
    const { id } = await hecho(alta(PASAJEROS));
    await noGuardaNada(() => descartar(id, 1, { motivo: "porque sí" }), 400);
    await noGuardaNada(() => descartar(id, 1, { motivo: undefined }), 400);
    await noGuardaNada(() => descartar(id, 1, { version: "1" }), 422);
    await noGuardaNada(() => descartar(id, 2), 409);
    for (const motivo of ["rechazada", "cargada-por-error"]) {
      const otro = await hecho(alta({ ...PASAJEROS, tren: motivo }));
      expect((await hecho(descartar(otro.id, 1, { motivo }))).versiones[0].descarte.motivo).toBe(motivo);
    }
    // Con la vigencia sin empezar, el tercero no: todavía puede llegar el acto.
    await noGuardaNada(() => descartar(id, 1, { motivo: "sin-acto-a-tiempo" }), 422);
  });

  it("REQ-TRA-005: la lista separa las que esperan su acto de las que ya no se pueden aprobar, y no muestra las descartadas", async () => {
    await hecho(alta({ ...PASAJEROS, tren: "vence", vigenteDesde: MAS(1) }));
    await hecho(alta({ ...PASAJEROS, tren: "espera" }));
    const descartado = await hecho(alta({ ...PASAJEROS, tren: "descartado", vigenteDesde: MAS(1) }));
    await hecho(descartar(descartado.id, 1));
    expect(await trenes("sinAprobar=true")).toEqual(["espera", "vence"]);
    expect(await trenes("vencidas=true")).toEqual([]);
    ahora = new Date(`${MAS(1)}T00:00:00-03:00`);
    expect(await trenes("sinAprobar=true")).toEqual(["espera"]);
    expect(await trenes("vencidas=true")).toEqual(["vence"]);
    // La descartada sola se sigue viendo en el listado entero.
    expect(await trenes("")).toEqual(["descartado", "espera", "vence"]);
  });

  it("REQ-TRA-005: si uno la aprueba a la vez que otro la descarta entra uno solo", async () => {
    const { id } = await hecho(alta(PASAJEROS));
    const tapon = await tomado(LA_AUDITORIA);
    const descarte = descartar(id, 1);
    await hayEsperando(1);
    const acto = aprobar(id, 1);
    await hayEsperando(2);
    soltar();
    await tapon();
    expect([(await descarte).statusCode, (await acto).statusCode]).toEqual([201, 409]);
    expect(await diagrama(MAS(3))).toEqual([]);
  });

  it("REQ-TRA-005: descartar es de la concesionaria: 403 al que ve el surco y no lo planifica, 404 al que no lo ve", async () => {
    const { id } = await hecho(alta({ ...PASAJEROS, ...por("c4") }));
    for (const usuario of [OPERADOR, USUARIOS.cnrt]) {
      await noGuardaNada(() => descartar(id, 1, {}, usuario), 403);
      await noGuardaNada(() => descartar(id, 1, { motivo: 3 }, usuario), 403);
    }
    for (const usuario of [OTRO_OPERADOR, DEL_C3]) await noGuardaNada(() => descartar(id, 1, {}, usuario), 404);
    for (const ajeno of ["%00", "sur_no-existe"]) await noGuardaNada(() => descartar(ajeno, 1), 404);
  });
});

describe("la hora con que se registra", () => {
  it("REQ-TRA-005: con la auditoría ocupada, cada escritura da 503 y no deja nada, ni el alta que corrige el tipo ni el descarte", async () => {
    const viejo = await hecho(alta());
    await hecho(dejaDeCircular(viejo.id, 1, MAS(5)));
    const { id } = await hecho(alta({ tren: "9", tipo: "pasajeros" }));
    const tapon = await tomado(LA_AUDITORIA);
    for (const escribir of [() => alta({ tipo: "servicio" }), () => descartar(id, 1)]) {
      await noGuardaNada(escribir, 503, "auditoria-ocupada");
    }
    soltar();
    await tapon();
    await hecho(alta({ tipo: "servicio" }));
    await hecho(descartar(id, 1));
  });

  it("REQ-TRA-005: el cambio que pasa la medianoche esperando la auditoría no cambia un día que ya empezó", async () => {
    const { id } = await hecho(alta({ vigenteDesde: MAS(1), ...por("c3", 30) }));
    const pasajeros = await hecho(alta({ tren: "9", tipo: "pasajeros", vigenteDesde: MAS(1) }));
    const casos: [Pedido, number, string][] = [
      [() => alta({ tren: "77", vigenteDesde: MAS(1) }), 422, "surco-invalido"],
      [() => versionar(id, 1, { vigenteDesde: MAS(1) }), 422, "surco-invalido"],
      [() => aprobar(pasajeros.id, 1), 409, "vigencia-ya-empezada"],
    ];
    for (const [cambio, estado, codigo] of casos) {
      ahora = new Date(`${HOY}T23:59:59-03:00`);
      const tapon = await tomado(LA_AUDITORIA);
      await noGuardaNada(
        async () => {
          const respuesta = cambio();
          await hayEsperando(1);
          ahora = new Date(`${MAS(1)}T00:00:00-03:00`);
          soltar();
          await tapon();
          return respuesta;
        },
        estado,
        codigo,
      );
    }
    expect(await diagrama(MAS(1))).toEqual([["carga", 1]]);
  });

  it("REQ-TRA-005: la fecha se mira también dentro de la transacción: si la medianoche pasa esperando el candado, es un 422 y no un error del sistema", async () => {
    const { id } = await hecho(alta({ vigenteDesde: MAS(1) }));
    ahora = new Date(`${HOY}T23:59:59-03:00`);
    const tapon = await tomado(sql`select pg_advisory_xact_lock(hashtextextended(${`trafico.surco/${id}`}, 0))`);
    await noGuardaNada(
      async () => {
        const cambio = versionar(id, 1, { vigenteDesde: MAS(1) });
        await hayEsperando(1);
        ahora = new Date(`${MAS(1)}T00:00:00-03:00`);
        soltar();
        await tapon();
        return cambio;
      },
      422,
      "surco-invalido",
    );
  });

  it("REQ-TRA-005: si el reloj de la aplicación no coincide con el de la base no se guarda nada: 503, y con la hora de la base, sí", async () => {
    await conLaHoraDeLaBase(entorno.base.pool, async () => {
      const desfasado = (minutos: number) => {
        ahora = new Date(Date.now() + minutos * 60_000);
      };
      const enCincoDias = () => ({ vigenteDesde: sumarDias(new Date().toISOString().slice(0, 10), 5) });
      desfasado(0);
      const { id } = await hecho(alta({ tipo: "pasajeros", ...enCincoDias() }));
      for (const minutos of [-10, 10]) {
        desfasado(minutos);
        await noGuardaNada(() => alta({ tren: "9", ...enCincoDias() }), 503, "reloj-desfasado");
        await noGuardaNada(() => descartar(id, 1), 503, "reloj-desfasado");
      }
      desfasado(0);
      await hecho(descartar(id, 1));
    });
  });
});

describe("el día y el borde", () => {
  it("REQ-TRA-005: el 422 dice el primer día en que el tren la encuentra, si la precaución empieza cuando ya pasó", async () => {
    const con = (rigeDesde: string, cambios: object = {}) => {
      red.precauciones = [
        { ramal: "c3", ...precaucion({ kmDesde: 0, kmHasta: 10, velocidad: 20, rigeDesde, ...cambios }) },
      ];
    };
    const dia = async (cambios: object = {}) =>
      /^Desde el (\S+):/.exec(
        (await noGuardaNada(() => alta(cambios), 422, "surco-mas-rapido-que-la-via")).errores[0].mensaje,
      )?.[1];
    for (const tipo of [{}, { tipo: "B" as const, velocidad: 0 }]) {
      // Sale a las 08:00 y llega a las 08:20.
      con(`${MAS(15)}T08:10:00-03:00`, tipo);
      expect(await dia()).toBe(MAS(15));
      con(`${MAS(15)}T14:00:00-03:00`, tipo);
      expect(await dia()).toBe(MAS(16));
      // El martes 20 a la tarde, con un tren que corre los martes: el 27.
      expect(await dia({ dias: [2] })).toBe(MAS(22));
      // El primer día que circula todavía cumple.
      con(`${MAS(5)}T14:00:00-03:00`, tipo);
      expect(await dia()).toBe(MAS(6));
      con(`${MAS(5)}T08:10:00-03:00`, tipo);
      expect(await dia()).toBeUndefined();
    }
  });

  it("REQ-TRA-005: un punto en el borde de un tramo es de ese tramo, también si el recorrido no entra en él", async () => {
    red.tramos = [
      { ramal: "c3", kmDesde: 0, kmHasta: 20 },
      { ramal: "c3", kmDesde: 21, kmHasta: 60 },
    ];
    red.velocidades = [{ ramal: "c3", kmDesde: 0, kmHasta: 60, kmPorHora: 60 }];
    const desdeElBorde = { ...por("c3", 20, 20, 40), aceptaKmSinVelocidad: true };
    const { versiones } = await hecho(alta(desdeElBorde));
    expect(versiones[0].kmSinVelocidad).toEqual([{ ramal: "c3", kmDesde: 20, kmHasta: 21, porque: "sin-via" }]);
    await hecho(alta({ tren: "vuelve", ...por("c3", 20, 40, 20), aceptaKmSinVelocidad: true }));
    // Un metro más allá del borde ya no es de ninguno.
    const afuera = { tren: "9", ...por("c3", 20, 20.001, 40), aceptaKmSinVelocidad: true };
    expect((await noGuardaNada(() => alta(afuera), 422, "surco-invalido")).errores).toEqual([
      { campo: "recorrido/0/km", mensaje: "No es de ningún tramo de la concesión ese día" },
    ]);
    // Y si ese tramo ya tiene cargada su baja, desde ese día tampoco, aunque el tren no lo recorra.
    for (const hasta of [MAS(15), "2027-09-20"]) {
      red.tramos = [{ ramal: "c3", kmDesde: 0, kmHasta: 20, hasta }, ...red.tramos.slice(1)];
      const r = await noGuardaNada(() => alta({ tren: "9", ...desdeElBorde }), 422, "surco-invalido");
      expect(r.errores).toEqual([
        { campo: "recorrido/0/km", mensaje: `Desde el ${hasta} no es de ningún tramo de la concesión` },
      ]);
    }
  });
});
