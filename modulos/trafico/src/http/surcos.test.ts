// Los surcos, sus versiones y el diagrama que rige cada día (T2-09; REQ-TRA-005; técnico 3.1 inc. 1; contrato 7.2.10.2). Por
// ruta, contra PostgreSQL real y con `crm_app`, la credencial de la API (ADR 0011). La red es una implementación en memoria
// del puerto (ADR 0009 §2).
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { sumarDias } from "@crm/plazos";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  aprobarSurco,
  crearSurco,
  leerDiagrama,
  leerSurco,
  listarSurcos,
  versionarSurco,
} from "../aplicacion/index.ts";
import { concesionarioDe, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { crearRedEnMemoria, precaucion } from "../redEnMemoria.test-utils.ts";

const SURCOS = "/trafico/surcos";
const EMPRESA = "concesionaria";
const ANA = USUARIOS.concesionario;
const de = (
  id: string,
  empresa: string,
  roles: Usuario["roles"],
  empresas = [empresa],
  ramales: Usuario["alcance"]["ramales"] = SIN_RESTRICCION,
): Usuario => ({ id, nombre: id, empresa, roles, alcance: { empresas, lineas: SIN_RESTRICCION, ramales } });
const OPERADOR = de("u-operador", "operador-ejemplo", ["operador"]);
/** Tiene en su alcance a la concesionaria y al otro operador: igual no ve lo ajeno. */
const OTRO_OPERADOR = de("u-operador-dos", "operador-dos", ["operador"], ["operador-dos", "operador-ejemplo", EMPRESA]);
const SUBCONTRATISTA = de("u-sub", "via-norte", ["subcontratista"], ["via-norte", EMPRESA]);
const DEL_C3 = de("u-del-c3", "via-norte", ["subcontratista"], ["via-norte", EMPRESA], ["c3"]);
const OTRA_CONCESIONARIA = concesionarioDe("otra-concesionaria");
/** Concesionario de otra empresa, con esta en su alcance: ve, pero no responde por ella. */
const VECINA = de("u-vecina", "otra-concesionaria", ["concesionario"], ["otra-concesionaria", EMPRESA]);
const COMBINADOS = (["operador", "subcontratista"] as const).map((rol) =>
  de(`u-doble-${rol}`, EMPRESA, ["concesionario", rol]),
);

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

const TODOS_LOS_DIAS = [1, 2, 3, 4, 5, 6, 7];
/** 20 km por el C3 y 10 por el C4, todo a 60 km/h, con una parada. */
const HORARIO = {
  dias: TODOS_LOS_DIAS,
  recorrido: [
    { ramal: "c3", km: 0, hora: "08:00" },
    { ramal: "c3", km: 10, hora: "08:10", salida: "08:15" },
    { ramal: "c3", km: 20, hora: "08:30" },
    { ramal: "c4", km: 50, hora: "08:30" },
    { ramal: "c4", km: 40, hora: "08:50" },
  ],
};
const SURCO = {
  linea: "belgrano",
  tren: "565",
  tipo: "carga",
  operadorEmpresaId: "operador-ejemplo",
  vigenteDesde: MAS(5),
  ...HORARIO,
} as const;
/** Solo por el C3, del km 0 al 20: tantos minutos. */
const enMinutos = (minutos: number) => ({
  recorrido: [
    { ramal: "c3", km: 0, hora: "08:00" },
    { ramal: "c3", km: 20, hora: `08:${String(minutos).padStart(2, "0")}` },
  ],
});

const alta = (cambios: object = {}, usuario = ANA) => pedir(usuario, "POST", SURCOS, { ...SURCO, ...cambios });
async function creado(cambios: object = {}) {
  const r = await alta(cambios);
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}
const versionar = (id: string, version: number, cambios: object = {}, usuario = ANA) =>
  pedir(usuario, "POST", `${SURCOS}/${id}/versiones`, { version, vigenteDesde: MAS(10), ...HORARIO, ...cambios });
async function versionado(id: string, version: number, cambios: object = {}) {
  const r = await versionar(id, version, cambios);
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}
const ACTO = {
  acto: "Resolución 14/2027",
  fechaDelActo: HOY,
  acuerdoConElPrestador: "Nota de acuerdo 7",
};
const aprobar = (id: string, version: number, cambios: object = {}, usuario = ANA) =>
  pedir(usuario, "POST", `${SURCOS}/${id}/aprobacion`, { version, ...ACTO, ...cambios });
async function aprobado(id: string, version: number) {
  const r = await aprobar(id, version);
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}
const leer = async (id: string, usuario = ANA) => (await pedir(usuario, "GET", `${SURCOS}/${id}`)).json();
/** El tren y la versión de cada surco que rige ese día. */
async function diagrama(fecha: string, usuario = ANA) {
  const r = await pedir(usuario, "GET", `${SURCOS}/diagrama?fecha=${fecha}`);
  expect(r.statusCode, r.body).toBe(200);
  expect(r.json().fecha).toBe(fecha);
  return r.json().surcos.map((s: { tren: string; version: { version: number } }) => [s.tren, s.version.version]);
}

async function loGuardado() {
  const { rows } = await sql`
    select (select count(*)::int from trafico.surcos) as surcos,
           (select count(*)::int from trafico.versiones_de_surco) as versiones,
           (select count(*)::int from trafico.puntos_de_surco) as puntos,
           (select count(*)::int from trafico.aprobaciones_de_surco) as aprobaciones,
           (select count(*)::int from auditoria.registro) as auditoria,
           (select count(*)::int from eventos.outbox) as eventos`.execute(entorno.dbDuena);
  return rows[0];
}
async function noGuardaNada(hacer: () => ReturnType<typeof pedir>, estado: number, codigo?: string) {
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
  const { rows: eventos } = await sql<{ tipo: string; version: number; externo: boolean; datos: unknown }>`
    select tipo, version, externo, datos from eventos.outbox order by seq desc limit 1`.execute(entorno.dbDuena);
  return { auditoria: auditoria[0], evento: eventos[0] };
}

const hayUnaEsperando = (advisory: boolean) =>
  expect
    .poll(
      async () =>
        (
          await entorno.base.pool.query(
            `select 1 from pg_locks l join pg_stat_activity a using (pid)
              where not l.granted and (l.locktype = 'advisory') = $1 and a.datname = current_database()`,
            [advisory],
          )
        ).rowCount,
      { timeout: 10_000 },
    )
    .toBe(1);
/** El primero queda parado al auditar, ya con el candado del surco; el segundo tiene que esperar ese candado. */
async function unoAntesQueOtro(primero: () => ReturnType<typeof pedir>, segundo: () => ReturnType<typeof pedir>) {
  let adentro = () => {};
  const yaAdentro = new Promise<void>((resolver) => {
    adentro = resolver;
  });
  const sigue = new Promise<void>((resolver) => {
    soltar = resolver;
  });
  const tapon = entorno.dbDuena.transaction().execute(async (trx) => {
    await sql`select 1 from auditoria.cabeza for update`.execute(trx);
    adentro();
    await sigue;
  });
  await yaAdentro;
  const uno = primero();
  await hayUnaEsperando(false);
  const dos = segundo();
  await hayUnaEsperando(true);
  soltar();
  await tapon;
  return [await uno, await dos] as const;
}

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
  red.tramos = [
    { ramal: "c3", kmDesde: 0, kmHasta: 100 },
    { ramal: "c4", kmDesde: 0, kmHasta: 100 },
    { ramal: "uc", kmDesde: 0, kmHasta: 100, linea: "urquiza" },
  ];
  red.velocidades = red.tramos.map(({ ramal, kmDesde, kmHasta }) => ({ ramal, kmDesde, kmHasta, kmPorHora: 60 }));
  red.precauciones = [];
  red.consultas = [];
  red.consultasDeTramo = 0;
  // Nada se borra: cada test arranca de cero con la dueña y los triggers apagados.
  await sql`
    set session_replication_role = replica;
    delete from trafico.aprobaciones_de_surco;
    delete from trafico.puntos_de_surco;
    delete from trafico.versiones_de_surco;
    delete from trafico.surcos;
    set session_replication_role = default`.execute(entorno.dbDuena);
});
afterEach(() => soltar());
afterAll(() => entorno?.cerrar());

describe("el surco", () => {
  it("REQ-TRA-005: tiene operador, tipo de tren, origen, destino, recorrido por ramal y km, hora en cada punto y vigencia; se audita y se publica", async () => {
    const r = await alta({ tren: " 565 ", dias: [5, 1, 5] });
    expect(r.statusCode, r.body).toBe(201);
    const surco = r.json();
    expect(r.headers.location).toBe(`${SURCOS}/${surco.id}`);
    const recorrido = [
      { ramal: "c3", km: 0, hora: "08:00", salida: "08:00" },
      { ramal: "c3", km: 10, hora: "08:10", salida: "08:15" },
      { ramal: "c3", km: 20, hora: "08:30", salida: "08:30" },
      { ramal: "c4", km: 50, hora: "08:30", salida: "08:30" },
      { ramal: "c4", km: 40, hora: "08:50", salida: "08:50" },
    ];
    const version = {
      id: expect.stringMatching(/^vsu_/),
      version: 1,
      vigenteDesde: MAS(5),
      circula: true,
      dias: [1, 5],
      origen: { ramal: "c3", km: 0 },
      destino: { ramal: "c4", km: 40 },
      recorrido,
      kmSinVelocidad: [],
      faltaAprobacion: false,
      aprobacion: null,
      descarte: null,
      rige: { desde: MAS(5), hasta: null },
      registradaPor: "usuario:u-concesionario",
      registradaEn: "2027-04-05T10:00:00-03:00",
    };
    const datosDelSurco = {
      id: expect.stringMatching(/^sur_/),
      empresaId: EMPRESA,
      operadorEmpresaId: "operador-ejemplo",
      linea: "belgrano",
      tren: "565",
      tipo: "carga",
      creadoPor: "usuario:u-concesionario",
      creadoEn: "2027-04-05T10:00:00-03:00",
    };
    expect(surco).toEqual({ ...datosDelSurco, versiones: [version] });
    expect(await leer(surco.id)).toEqual(surco);
    const lista = (await pedir(ANA, "GET", SURCOS)).json();
    expect(lista).toEqual({ surcos: [{ ...datosDelSurco, version }], siguiente: null });

    const { auditoria, evento } = await ultimos();
    expect(auditoria).toEqual({
      actor: "usuario:u-concesionario",
      accion: "crear",
      recurso: `trafico.surco/${surco.id}`,
      antes: null,
      despues: { ...datosDelSurco, version },
    });
    expect(evento).toEqual({
      tipo: "trafico.surco.versionado",
      version: 1,
      externo: false,
      datos: {
        surcoId: surco.id,
        versionId: surco.versiones[0].id,
        empresaId: EMPRESA,
        operadorEmpresaId: "operador-ejemplo",
        linea: "belgrano",
        ramales: ["c3", "c4"],
        tren: "565",
        tipo: "carga",
        version: 1,
        vigenteDesde: MAS(5),
        circula: true,
        dias: [1, 5],
        recorrido,
        faltaAprobacion: false,
      },
    });
  });

  it("REQ-TRA-005: el tipo es uno de los cinco del requisito", async () => {
    for (const [i, tipo] of ["carga", "pasajeros", "servicio", "zorra", "maquinaria"].entries()) {
      expect((await creado({ tipo, tren: String(i) })).tipo).toBe(tipo);
    }
    await noGuardaNada(() => alta({ tipo: "turistico" }), 400);
  });

  it("REQ-TRA-005: un tren que pasa la medianoche dice qué día llega a cada punto", async () => {
    const recorrido = [
      { ramal: "c3", km: 0, hora: "23:50" },
      { ramal: "c3", km: 5, hora: "23:58", salida: "00:03+1" },
      { ramal: "c3", km: 20, hora: "00:30+1" },
    ];
    const { versiones } = await creado({ recorrido });
    expect(versiones[0].recorrido.map((p: { hora: string; salida: string }) => [p.hora, p.salida])).toEqual([
      ["23:50", "23:50"],
      ["23:58", "00:03+1"],
      ["00:30+1", "00:30+1"],
    ]);
  });

  it("REQ-TRA-005: el recorrido tiene que tener sentido, y se dicen todas las faltas juntas", async () => {
    const p = (ramal: string, km: number, hora: string, salida?: string) => ({ ramal, km, hora, salida });
    const casos: [object[], string[]][] = [
      [[p("c3", 0, "08:00")], ["recorrido"]],
      [[p("c3", 0, "08:00+1"), p("c3", 20, "09:00+1")], ["recorrido/0/hora"]],
      // Sin el «+1», la hora de la madrugada siguiente es anterior.
      [[p("c3", 0, "23:50"), p("c3", 20, "00:30")], ["recorrido/1/hora"]],
      [[p("c3", 0, "08:00"), p("c3", 20, "08:00")], ["recorrido/1/hora"]],
      [[p("c3", 0, "08:00"), p("c3", 0.0004, "09:00")], ["recorrido/1/km"]],
      [
        [p("c3", 0, "08:00", "08:05"), p("c3", 20, "09:00", "09:05")],
        ["recorrido/0/salida", "recorrido/1/salida"],
      ],
      [[p("c3", 0, "08:00"), p("c3", 5, "08:20", "08:10"), p("c3", 20, "09:00")], ["recorrido/1/salida"]],
      // Cambiar de ramal no lleva tiempo hacia atrás, y en cada ramal hay que ir a algún lado.
      [[p("c3", 0, "08:00"), p("c3", 20, "08:30"), p("c4", 50, "08:29"), p("c4", 40, "09:00")], ["recorrido/2/hora"]],
      [[p("c3", 0, "08:00"), p("c3", 20, "08:30"), p("c4", 50, "08:30")], ["recorrido/2/ramal"]],
    ];
    for (const [recorrido, campos] of casos) {
      const r = await noGuardaNada(() => alta({ recorrido }), 422, "surco-invalido");
      expect(r.errores.map((e: { campo: string }) => e.campo)).toEqual(campos);
    }
    expect(red.consultas).toEqual([]);
  });

  it("REQ-TRA-005: un dato que falta no se toma como cero ni como «no circula»", async () => {
    for (const km of [null, false, "10"]) {
      const recorrido = [{ ramal: "c3", km, hora: "08:00" }, HORARIO.recorrido[2]];
      await noGuardaNada(() => alta({ recorrido }), 422, "surco-invalido");
    }
    const { id } = await creado();
    await noGuardaNada(
      () => pedir(ANA, "POST", `${SURCOS}/${id}/versiones`, { version: 1, vigenteDesde: MAS(9), circula: null }),
      422,
      "surco-invalido",
    );
    await noGuardaNada(
      () => pedir(ANA, "POST", `${SURCOS}/${id}/versiones`, { version: 1, vigenteDesde: MAS(9) }),
      422,
      "surco-invalido",
    );
    await noGuardaNada(() => versionar(id, 1, { circula: false }), 422, "surco-invalido");
  });

  it("REQ-TRA-005: una lista más larga que la admitida se rechaza con una respuesta corta, no con una falta por cada punto", async () => {
    const { id } = await creado();
    const punto = { ramal: "c3", km: null, hora: "08:00" };
    const cuerpos: [string, object][] = [
      ["recorrido", { recorrido: Array(201).fill(punto) }],
      ["recorrido", { recorrido: Array(20_000).fill(punto) }],
      ["recorrido", { recorrido: Array(20_000).fill(0) }],
      ["dias", { dias: Array(8).fill(null) }],
      ["dias", { dias: Array(200_000).fill(null) }],
    ];
    for (const [campo, cambios] of cuerpos) {
      for (const hacer of [() => alta({ tren: "9", ...cambios }), () => versionar(id, 1, cambios)]) {
        const antes = await loGuardado();
        const r = await hacer();
        expect(r.statusCode).toBe(400);
        expect(r.body.length).toBeLessThan(1_000);
        expect(r.body).toContain(campo);
        expect(await loGuardado()).toEqual(antes);
      }
    }
    // Hasta el máximo se dice cada punto que está mal.
    const r = await noGuardaNada(() => alta({ tren: "9", recorrido: Array(200).fill(punto) }), 422, "surco-invalido");
    expect(r.errores).toHaveLength(200);
  });

  it("REQ-TRA-005: el alta de un tren que no circula se rechaza en ese campo: no se crea uno que sí circula", async () => {
    const r = await noGuardaNada(() => alta({ circula: false }), 422, "surco-invalido");
    expect(r.errores).toEqual([
      { campo: "circula", mensaje: expect.stringContaining("El alta es de un tren que circula") },
    ]);
    await expect(crearSurco(entorno.dependencias, ANA, { ...SURCO, circula: false })).rejects.toMatchObject({
      estado: 422,
      codigo: "surco-invalido",
    });
    await creado({ circula: true });
  });

  it("REQ-TRA-005: una fecha que la base o el calendario no admiten es un 422, no un error del sistema", async () => {
    const deDiagrama = await pedir(ANA, "GET", `${SURCOS}/diagrama?fecha=0000-05-01`);
    expect([deDiagrama.statusCode, deDiagrama.json().codigo]).toEqual([422, "dia-invalido"]);
    const { id } = await creado({ tipo: "pasajeros" });
    const acto = await noGuardaNada(() => aprobar(id, 1, { fechaDelActo: "0000-05-01" }), 422, "aprobacion-invalida");
    expect(acto.errores.map((e: { campo: string }) => e.campo)).toEqual(["fechaDelActo"]);
    for (const vigenteDesde of ["0000-05-01", "3000-01-01", "9999-12-31"]) {
      const r = await noGuardaNada(() => alta({ tren: "9", vigenteDesde }), 422, "surco-invalido");
      expect(r.errores.map((e: { campo: string }) => e.campo)).toEqual(["vigenteDesde"]);
    }
  });

  it("REQ-TRA-005: el mismo tren del mismo operador es un solo surco, también con dos altas a la vez", async () => {
    const respuestas = await Promise.all([alta(), alta({ tren: "565 " })]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    await noGuardaNada(() => alta(), 409);
    // El mismo número, en otra línea o de otro operador, es otro tren.
    expect((await alta({ operadorEmpresaId: "operador-dos" })).statusCode).toBe(201);
    const recorrido = enMinutos(30).recorrido.map((p) => ({ ...p, ramal: "uc" }));
    expect((await alta({ linea: "urquiza", recorrido })).statusCode).toBe(201);
  });
});

describe("contra la velocidad vigente de la vía", () => {
  it("REQ-TRA-005: el que no respeta la velocidad de un tramo se rechaza con el tramo que lo impide, al darlo de alta y al versionarlo", async () => {
    red.velocidades = [
      { ramal: "c3", kmDesde: 0, kmHasta: 10, kmPorHora: 60 },
      { ramal: "c3", kmDesde: 10, kmHasta: 20, kmPorHora: 30 },
    ];
    const r = await noGuardaNada(() => alta(enMinutos(29)), 422, "surco-mas-rapido-que-la-via");
    expect(r.errores).toEqual([
      {
        campo: "recorrido/1",
        mensaje: "Ramal c3, del km 0 al 20 en 29 min: hacen falta 30 min. Lo impide del km 10 al 20, a 30 km/h",
      },
    ]);
    const { id } = await creado(enMinutos(30));
    await noGuardaNada(() => versionar(id, 1, enMinutos(29)), 422, "surco-mas-rapido-que-la-via");
  });

  it("REQ-TRA-005: las precauciones también cuentan, y no cambian la velocidad permanente", async () => {
    red.precauciones = [{ ramal: "c3", ...precaucion({ kmDesde: 0, kmHasta: 10, velocidad: 20 }) }];
    const r = await noGuardaNada(() => alta(enMinutos(39)), 422, "surco-mas-rapido-que-la-via");
    expect(r.detail).toContain("a 20 km/h por la precaución del boletín BV-12");
    await creado(enMinutos(40));
    red.precauciones = [{ ramal: "c3", ...precaucion({ kmDesde: 3, kmHasta: 4, tipo: "B", velocidad: 0 }) }];
    await noGuardaNada(() => alta({ tren: "9", ...enMinutos(59) }), 422, "surco-mas-rapido-que-la-via");
  });

  it("REQ-TRA-005: se mide desde el primer día que circula, no con la velocidad de hoy ni con la del día en que se carga", async () => {
    // Desde el viernes 16 se baja a 30 km/h; el surco rige desde el sábado 10 y circula solo los viernes.
    red.velocidades = [
      { ramal: "c3", kmDesde: 0, kmHasta: 20, kmPorHora: 60, hasta: "2027-04-16" },
      { ramal: "c3", kmDesde: 0, kmHasta: 20, kmPorHora: 30, desde: "2027-04-16" },
    ];
    await noGuardaNada(() => alta({ dias: [5], ...enMinutos(20) }), 422, "surco-mas-rapido-que-la-via");
    expect(red.consultas).toEqual([{ ramal: "c3", fecha: "2027-04-16", kmDesde: 0, kmHasta: 20 }]);
    // Si ya circula el jueves 15, ese día respeta la vía y el viernes no: tampoco entra.
    const r = await noGuardaNada(() => alta({ dias: [4, 5], ...enMinutos(20) }), 422, "surco-mas-rapido-que-la-via");
    expect(r.errores).toEqual([
      {
        campo: "recorrido/1",
        mensaje:
          "Desde el 2027-04-16: Ramal c3, del km 0 al 20 en 20 min: hacen falta 40 min. Lo impide del km 0 al 20, a 30 km/h",
      },
    ]);
    // Al revés: con la de hoy no entraría, y con la del viernes en que empieza, sí.
    red.velocidades = red.velocidades.map((v) => ({ ...v, kmPorHora: v.kmPorHora === 60 ? 30 : 60 }));
    await noGuardaNada(() => alta({ dias: [4, 5], ...enMinutos(20) }), 422, "surco-mas-rapido-que-la-via");
    await creado({ dias: [5], ...enMinutos(20) });
  });

  it("REQ-TRA-005: una baja de velocidad que la red ya tiene cargada para después lo rechaza y dice desde qué día no cumple, al darlo de alta, al versionarlo y al aprobarlo", async () => {
    const [, ...otras] = red.velocidades;
    const c3 = { ramal: "c3", kmDesde: 0, kmHasta: 100 };
    const parejo = red.velocidades;
    const conBajas = [
      { ...c3, kmPorHora: 60, hasta: "2027-07-01" },
      { ...c3, kmPorHora: 40, desde: "2027-07-01", hasta: "2028-01-04" },
      { ...c3, kmPorHora: 30, desde: "2028-01-04" },
      ...otras,
    ];
    red.velocidades = conBajas;
    const rechazado = async (hacer: () => ReturnType<typeof pedir>, desde: string) => {
      const { errores } = await noGuardaNada(hacer, 422, "surco-mas-rapido-que-la-via");
      expect(errores).toEqual([
        { campo: "recorrido/1", mensaje: expect.stringMatching(new RegExp(`^Desde el ${desde}: Ramal c3, `)) },
      ]);
    };
    await rechazado(() => alta(enMinutos(20)), "2027-07-01");
    // Una baja más lejana también, y desde el primer día que el tren circula después: el lunes 10 de enero.
    await rechazado(() => alta(enMinutos(30)), "2028-01-04");
    await rechazado(() => alta({ dias: [1], ...enMinutos(30) }), "2028-01-10");
    const { id } = await creado(enMinutos(40));
    await rechazado(() => versionar(id, 1, enMinutos(39)), "2028-01-04");
    // Al aprobarlo se mira igual, con lo que se cargó mientras se tramitaba.
    red.velocidades = parejo;
    const deTramite = await creado({ tipo: "pasajeros", tren: "9", ...enMinutos(20) });
    red.velocidades = conBajas;
    await rechazado(() => aprobar(deTramite.id, 1), "2027-07-01");
  });

  describe("un tramo del medio que la red ya tiene dado de baja con fecha posterior, sin ningún punto del recorrido adentro", () => {
    const c3 = (kmDesde: number, kmHasta: number, cambios: object = {}) => ({
      ramal: "c3",
      kmDesde,
      kmHasta,
      ...cambios,
    });
    /** Del km 5 al 25: pasa por el tramo del 10 al 20 sin parar ni tener una hora en él. */
    const DE_PUNTA_A_PUNTA = {
      recorrido: [
        { ramal: "c3", km: 5, hora: "08:00" },
        { ramal: "c3", km: 25, hora: "08:30" },
      ],
    };
    const mediosDesde = (desde: string) => [
      { campo: "aceptaKmSinVelocidad", mensaje: `Desde el ${desde}: ${DEL_MEDIO}` },
    ];
    const DEL_MEDIO = "Ramal c3, del km 10 al 20: no es de ningún tramo de la concesión";
    beforeEach(() => {
      // Su velocidad sigue sin fin: la red cierra solo el tramo.
      red.velocidades = [c3(0, 10), c3(10, 20), c3(20, 30)].map((v) => ({ ...v, kmPorHora: 60 }));
    });

    it.each([
      ["dentro de los primeros 31 días", MAS(15)],
      ["más allá de los primeros 31 días", "2027-09-20"],
    ])("REQ-TRA-005: %s lo rechaza y dice desde qué día y qué km", async (_cuando, baja) => {
      red.tramos = [c3(0, 10), c3(10, 20, { hasta: baja }), c3(20, 30)];
      const r = await noGuardaNada(() => alta(DE_PUNTA_A_PUNTA), 422, "km-sin-velocidad");
      expect(r.errores).toEqual(mediosDesde(baja));
      // Si rige desde ese día, también, y si se acepta queda a la vista.
      const ya = await noGuardaNada(() => alta({ ...DE_PUNTA_A_PUNTA, vigenteDesde: baja }), 422, "km-sin-velocidad");
      expect(ya.errores).toEqual([{ campo: "aceptaKmSinVelocidad", mensaje: DEL_MEDIO }]);
      const { versiones } = await creado({ ...DE_PUNTA_A_PUNTA, aceptaKmSinVelocidad: true });
      expect(versiones[0].kmSinVelocidad).toEqual([{ ramal: "c3", kmDesde: 10, kmHasta: 20, porque: "sin-via" }]);
    });

    it("REQ-TRA-005: también si vuelve a la concesión más adelante, y si el que se da de baja empieza recién dentro del mes", async () => {
      red.tramos = [c3(0, 10), c3(10, 20, { hasta: "2027-09-20" }), c3(10, 20, { desde: "2027-11-01" }), c3(20, 30)];
      const vuelve = await noGuardaNada(() => alta(DE_PUNTA_A_PUNTA), 422, "km-sin-velocidad");
      expect(vuelve.errores).toEqual(mediosDesde("2027-09-20"));
      // El que lo reemplaza rige tres días, y entra y sale sin que cambie nada en los puntos.
      red.tramos = [
        c3(0, 10),
        c3(10, 20, { hasta: MAS(15) }),
        c3(10, 20, { desde: MAS(15), hasta: MAS(18) }),
        c3(10, 20, { desde: MAS(20) }),
        c3(20, 30),
      ];
      const corto = await noGuardaNada(() => alta(DE_PUNTA_A_PUNTA), 422, "km-sin-velocidad");
      expect(corto.errores).toEqual(mediosDesde(MAS(18)));
    });

    it("REQ-TRA-005: por cada tramo se pregunta una vez, y no una por cada día que se mira", async () => {
      red.tramos = [c3(0, 10), c3(10, 20), c3(20, 30)];
      await creado(DE_PUNTA_A_PUNTA);
      // Los primeros 31 días y el último posible.
      expect(red.consultas).toHaveLength(32);
      expect(red.consultasDeTramo).toBe(3);
      [red.consultas, red.consultasDeTramo] = [[], 0];
      red.tramos = [c3(0, 10), c3(10, 20, { hasta: "2027-09-20" }), c3(20, 30)];
      await creado({ ...DE_PUNTA_A_PUNTA, tren: "9", aceptaKmSinVelocidad: true });
      // Se suman el día de la baja y el anterior.
      expect(red.consultas).toHaveLength(34);
      expect(red.consultasDeTramo).toBe(3);
    });
  });

  it("REQ-TRA-005: el tren que pasa la medianoche se mide también si el cambio lo encuentra en camino", async () => {
    // Desde el miércoles 21 el C4 baja a 10 km/h; el tren sale los martes a la noche y entra al C4 el miércoles.
    red.velocidades = [
      { ramal: "c3", kmDesde: 0, kmHasta: 100, kmPorHora: 60 },
      { ramal: "c4", kmDesde: 0, kmHasta: 100, kmPorHora: 60, hasta: "2027-04-21" },
      { ramal: "c4", kmDesde: 0, kmHasta: 100, kmPorHora: 10, desde: "2027-04-21", hasta: "2027-04-22" },
      { ramal: "c4", kmDesde: 0, kmHasta: 100, kmPorHora: 60, desde: "2027-04-22" },
    ];
    const recorrido = [
      { ramal: "c3", km: 0, hora: "23:30" },
      { ramal: "c3", km: 20, hora: "23:55" },
      { ramal: "c4", km: 50, hora: "00:05+1" },
      { ramal: "c4", km: 40, hora: "00:20+1" },
    ];
    const r = await noGuardaNada(() => alta({ dias: [2], recorrido }), 422, "surco-mas-rapido-que-la-via");
    expect(r.errores).toEqual([
      { campo: "recorrido/3", mensaje: expect.stringMatching(/^Desde el 2027-04-20: Ramal c4, del km 50 al 40/) },
    ]);
    await creado({ dias: [3], recorrido });
  });

  it("REQ-TRA-005: también se miden los km que hoy no tienen velocidad y más adelante sí, y los que más adelante la pierden", async () => {
    const c3 = { ramal: "c3", kmDesde: 0, kmHasta: 20 };
    red.velocidades = [{ ...c3, kmPorHora: 30, desde: "2028-02-01" }];
    const lento = await noGuardaNada(
      () => alta({ ...enMinutos(20), aceptaKmSinVelocidad: true }),
      422,
      "surco-mas-rapido-que-la-via",
    );
    expect(lento.detail).toMatch(/^Desde el 2028-02-01: /);

    red.velocidades = [
      { ...c3, kmPorHora: 60, hasta: "2027-08-01" },
      { ...c3, kmHasta: 10, kmPorHora: 60, desde: "2027-08-01" },
    ];
    const sinDato = await noGuardaNada(() => alta(enMinutos(20)), 422, "km-sin-velocidad");
    expect(sinDato.errores).toEqual([
      {
        campo: "aceptaKmSinVelocidad",
        mensaje: "Desde el 2027-08-01: Ramal c3, del km 10 al 20: sin dato de velocidad",
      },
    ]);
    const { versiones } = await creado({ ...enMinutos(20), aceptaKmSinVelocidad: true });
    expect(versiones[0].kmSinVelocidad).toEqual([{ ramal: "c3", kmDesde: 10, kmHasta: 20, porque: "sin-dato" }]);

    // Un tramo que deja de ser de la concesión no se acepta: el punto queda fuera de la red.
    red.velocidades = [];
    red.tramos = [
      { ...c3, hasta: "2027-08-01" },
      { ...c3, kmHasta: 10, desde: "2027-08-01" },
    ];
    const fuera = await noGuardaNada(
      () => alta({ tren: "9", ...enMinutos(20), aceptaKmSinVelocidad: true }),
      422,
      "surco-invalido",
    );
    expect(fuera.errores).toEqual([
      { campo: "recorrido/1/km", mensaje: "Desde el 2027-08-01 no es de ningún tramo de la concesión" },
    ]);
  });

  it("REQ-TRA-005: una precaución que la red ya tiene con fecha posterior también lo rechaza, sin fin o entera en el mes que sigue; una que termina antes de que circule, no", async () => {
    const con = (cambios: Parameters<typeof precaucion>[0]) => {
      red.precauciones = [{ ramal: "c3", ...precaucion({ kmDesde: 0, kmHasta: 10, velocidad: 20, ...cambios }) }];
    };
    const rechazado = async (desde: string, cambios: object = {}) => {
      const r = await noGuardaNada(() => alta({ ...enMinutos(39), ...cambios }), 422, "surco-mas-rapido-que-la-via");
      expect(r.detail).toMatch(new RegExp(`^Desde el ${desde}: .*por la precaución del boletín BV-12$`));
    };
    // Empieza el 1 de septiembre a las 23:00 de la Argentina, que en UTC ya es el 2: el tren de las 08:00 la encuentra el 2.
    con({ rigeDesde: "2027-09-02T02:00:00.000Z" });
    await rechazado("2027-09-02");
    // Los domingos: el 5.
    await rechazado("2027-09-05", { dias: [7] });
    con({ rigeDesde: `${MAS(20)}T12:00:00.000Z`, rigeHasta: `${MAS(22)}T12:00:00.000Z` });
    // Empieza a las 09:00, cuando ya pasó.
    await rechazado(MAS(21));
    // Rige del domingo 25 al martes 27, y el tren corre los sábados.
    await creado({ dias: [6], ...enMinutos(39) });
    con({ rigeDesde: `${MAS(1)}T12:00:00.000Z`, rigeHasta: `${MAS(4)}T12:00:00.000Z` });
    await creado({ tren: "9", ...enMinutos(39) });
  });

  it("REQ-TRA-005: una precaución de la tarde no rechaza al tren de la mañana, tampoco una B, y la que lo encuentra pasando sí", async () => {
    // El sábado 10, el primer día que circula, y el martes 20.
    for (const dia of [MAS(5), MAS(15)]) {
      for (const tipo of [
        { tipo: "A", velocidad: 20 },
        { tipo: "B", velocidad: 0 },
      ] as const) {
        const con = (desde: string, hasta: string) => {
          const cuando = { rigeDesde: `${dia}T${desde}:00-03:00`, rigeHasta: `${dia}T${hasta}:00-03:00` };
          red.precauciones = [{ ramal: "c3", ...precaucion({ kmDesde: 5, kmHasta: 10, ...tipo, ...cuando }) }];
        };
        con("14:00", "16:00");
        await creado({ tren: `${dia}${tipo.tipo}`, ...enMinutos(20) });
        con("08:10", "16:00");
        const r = await noGuardaNada(() => alta(enMinutos(20)), 422, "surco-mas-rapido-que-la-via");
        expect(r.detail).toContain("boletín BV-12");
      }
    }
  });

  it("REQ-TRA-005: donde falta la velocidad es «sin dato»: se rechaza diciendo dónde, salvo que se acepte expresamente, y queda a la vista", async () => {
    // Entre el 15 y el 16 no hay vía: las progresivas saltan.
    red.tramos = [
      { ramal: "c3", kmDesde: 0, kmHasta: 15 },
      { ramal: "c3", kmDesde: 16, kmHasta: 20 },
    ];
    red.velocidades = [
      { ramal: "c3", kmDesde: 0, kmHasta: 5, kmPorHora: 60 },
      { ramal: "c3", kmDesde: 16, kmHasta: 20, kmPorHora: 60 },
    ];
    const r = await noGuardaNada(() => alta(enMinutos(30)), 422, "km-sin-velocidad");
    expect(r.errores).toEqual([
      { campo: "aceptaKmSinVelocidad", mensaje: "Ramal c3, del km 5 al 15: sin dato de velocidad" },
      { campo: "aceptaKmSinVelocidad", mensaje: "Ramal c3, del km 15 al 16: no es de ningún tramo de la concesión" },
    ]);
    const surco = await creado({ ...enMinutos(30), aceptaKmSinVelocidad: true });
    expect(surco.versiones[0].kmSinVelocidad).toEqual([
      { ramal: "c3", kmDesde: 5, kmHasta: 15, porque: "sin-dato" },
      { ramal: "c3", kmDesde: 15, kmHasta: 16, porque: "sin-via" },
    ]);
    // Aceptarlo no tapa lo que sí se sabe: los 9 km a 60 piden 9 min.
    await noGuardaNada(
      () => alta({ tren: "9", ...enMinutos(8), aceptaKmSinVelocidad: true }),
      422,
      "surco-mas-rapido-que-la-via",
    );
  });

  it("REQ-TRA-005: aceptar los km sin velocidad no tapa lo que se sabe de ellos: la de una sola vía o la de una precaución, con su boletín", async () => {
    const rechazado = async () => {
      const lento = () => alta({ ...enMinutos(20), aceptaKmSinVelocidad: true });
      return (await noGuardaNada(lento, 422, "surco-mas-rapido-que-la-via")).errores;
    };
    red.velocidades = [{ ramal: "c3", kmDesde: 0, kmHasta: 100, via: "ascendente", kmPorHora: 30 }];
    const mensaje = "Ramal c3, del km 0 al 20 en 20 min: hacen falta 40 min. Lo impide del km 0 al 20, a 30 km/h";
    expect(await rechazado()).toEqual([{ campo: "recorrido/1", mensaje }]);
    const { versiones } = await creado({ ...enMinutos(40), aceptaKmSinVelocidad: true });
    expect(versiones[0].kmSinVelocidad).toEqual([{ ramal: "c3", kmDesde: 0, kmHasta: 20, porque: "sin-dato" }]);
    // Entre el 5 y el 15 no hay ningún tramo, y ahí hay una precaución a 20 km/h.
    red.velocidades = [{ ramal: "c3", kmDesde: 0, kmHasta: 100, kmPorHora: 60 }];
    red.tramos = [
      { ramal: "c3", kmDesde: 0, kmHasta: 5 },
      { ramal: "c3", kmDesde: 15, kmHasta: 100 },
    ];
    red.precauciones = [{ ramal: "c3", ...precaucion({ kmDesde: 5, kmHasta: 15, velocidad: 20 }) }];
    expect(await rechazado()).toEqual([
      {
        campo: "recorrido/1",
        mensaje:
          "Ramal c3, del km 0 al 20 en 20 min: hacen falta 40 min. Lo impide del km 5 al 15, a 20 km/h por la precaución " +
          "del boletín BV-12",
      },
    ]);
    const conPrecaucion = await creado({ tren: "9", ...enMinutos(40), aceptaKmSinVelocidad: true });
    expect(conPrecaucion.versiones[0].kmSinVelocidad).toEqual([
      { ramal: "c3", kmDesde: 5, kmHasta: 15, porque: "sin-via" },
    ]);
  });

  it("REQ-TRA-005: el que cruza la medianoche en que un tramo mejora y otro empeora se mide con la menor de los dos días en cada km", async () => {
    // El miércoles 21 los primeros 10 km bajan de 60 a 10 km/h y los otros 10 suben de 10 a 60.
    const [antes, desde] = [{ hasta: "2027-04-21" }, { desde: "2027-04-21" }];
    red.velocidades = [
      { ramal: "c3", kmDesde: 0, kmHasta: 10, kmPorHora: 60, ...antes },
      { ramal: "c3", kmDesde: 0, kmHasta: 10, kmPorHora: 10, ...desde },
      { ramal: "c3", kmDesde: 10, kmHasta: 100, kmPorHora: 10, ...antes },
      { ramal: "c3", kmDesde: 10, kmHasta: 100, kmPorHora: 60, ...desde },
    ];
    const hasta = (hora: string) => ({
      recorrido: [
        { ramal: "c3", km: 0, hora: "23:30" },
        { ramal: "c3", km: 20, hora },
      ],
    });
    const r = await noGuardaNada(() => alta(hasta("00:40+1")), 422, "surco-mas-rapido-que-la-via");
    expect(r.errores).toEqual([
      {
        campo: "recorrido/1",
        mensaje:
          "Desde el 2027-04-20: Ramal c3, del km 0 al 20 en 70 min: hacen falta 120 min. Lo impide del km 0 al 20, a 10 km/h",
      },
    ]);
    await creado(hasta("01:30+1"));
    // El que no sale el martes no se cruza con el cambio.
    await creado({ tren: "9", dias: [1, 3], ...hasta("00:40+1") });
  });

  it("REQ-TRA-005: un punto fuera de la red, o en un ramal de otra línea, se rechaza aunque se acepten los km sin velocidad", async () => {
    const lejos = [enMinutos(20).recorrido[0], { ramal: "c3", km: 200, hora: "23:00" }];
    const inexistente = enMinutos(20).recorrido.map((p) => ({ ...p, ramal: "zz" }));
    const deOtraLinea = enMinutos(20).recorrido.map((p) => ({ ...p, ramal: "uc" }));
    for (const [recorrido, campo] of [
      [lejos, "recorrido/1/km"],
      [inexistente, "recorrido/0/km"],
      [deOtraLinea, "recorrido/0/ramal"],
    ] as const) {
      const r = await noGuardaNada(() => alta({ recorrido, aceptaKmSinVelocidad: true }), 422, "surco-invalido");
      expect(r.errores.map((e: { campo: string }) => e.campo)).toContain(campo);
    }
  });

  it("REQ-TRA-005: sin la conexión con la red no se guarda nada: 503, y nunca como si no hubiera límite", async () => {
    const { consultasDeRed: _red, ...sinRed } = entorno.dependencias;
    const { velocidadesDeTramo: _velocidades, ...aMedias } = red;
    const surco = await creado({ tipo: "pasajeros" });
    const antes = await loGuardado();
    const sinConexion = { estado: 503, codigo: "red-sin-conexion" };
    for (const dependencias of [sinRed, { ...sinRed, consultasDeRed: aMedias }]) {
      await expect(crearSurco(dependencias, ANA, { ...SURCO, tren: "77" })).rejects.toMatchObject(sinConexion);
      await expect(
        versionarSurco(dependencias, ANA, surco.id, { version: 1, vigenteDesde: MAS(10), ...HORARIO }),
      ).rejects.toMatchObject(sinConexion);
      await expect(aprobarSurco(dependencias, ANA, surco.id, { version: 1, ...ACTO })).rejects.toMatchObject(
        sinConexion,
      );
      // Leer no la necesita.
      expect((await leerSurco(dependencias, ANA, surco.id)).versiones).toHaveLength(1);
    }
    expect(await loGuardado()).toEqual(antes);
  });
});

describe("las versiones y el diagrama de cada día", () => {
  it("REQ-TRA-005: cada cambio es una versión nueva y la consulta a una fecha devuelve la que regía, sin huecos ni superposiciones", async () => {
    const { id } = await creado({ vigenteDesde: MAS(1) });
    await versionado(id, 1, { vigenteDesde: MAS(10), ...enMinutos(40) });
    // La tercera empieza antes que la segunda: la reemplaza antes de que llegue a regir.
    await versionado(id, 2, { vigenteDesde: MAS(6) });
    const surco = await versionado(id, 3, { vigenteDesde: MAS(8), ...enMinutos(50) });
    expect(surco.versiones.map((v: { version: number; rige: unknown }) => [v.version, v.rige])).toEqual([
      [4, { desde: MAS(8), hasta: null }],
      [3, { desde: MAS(6), hasta: MAS(7) }],
      [2, null],
      [1, { desde: MAS(1), hasta: MAS(5) }],
    ]);
    const porDia = [];
    for (let dia = 0; dia <= 12; dia++) porDia.push(await diagrama(MAS(dia)));
    const regia = (version: number) => [["565", version]];
    expect(porDia).toEqual([[], ...Array(5).fill(regia(1)), ...Array(2).fill(regia(3)), ...Array(5).fill(regia(4))]);
    const { auditoria } = await ultimos();
    expect(auditoria).toMatchObject({ accion: "versionar", antes: { version: 3 }, despues: { version: 4 } });
  });

  it("REQ-TRA-005: lo que regía un día que ya empezó no cambia, y el día es el de la Argentina", async () => {
    // En UTC ya es el 6.
    ahora = new Date("2027-04-05T23:30:00-03:00");
    const r = await noGuardaNada(() => alta({ vigenteDesde: HOY }), 422, "surco-invalido");
    expect(r.errores).toEqual([{ campo: "vigenteDesde", mensaje: `Posterior a hoy, ${HOY}: ese día ya empezó` }]);
    const { id } = await creado({ vigenteDesde: MAS(1) });
    ahora = new Date("2027-04-06T00:00:00-03:00");
    for (const vigenteDesde of [HOY, MAS(1), "2027-02-30"]) {
      await noGuardaNada(() => versionar(id, 1, { vigenteDesde }), 422, "surco-invalido");
    }
    await versionado(id, 1, { vigenteDesde: MAS(2) });
    expect(await diagrama(MAS(1))).toEqual([["565", 1]]);
    // Sin fecha, el de hoy.
    const deHoy = (await pedir(ANA, "GET", `${SURCOS}/diagrama`)).json();
    expect([deHoy.fecha, deHoy.surcos[0].version.version]).toEqual([MAS(1), 1]);
    expect((await pedir(ANA, "GET", `${SURCOS}/diagrama?fecha=2027-02-30`)).statusCode).toBe(422);
  });

  it("REQ-TRA-005: un tren que deja de circular sale del diagrama desde ese día, sigue en la historia y puede volver", async () => {
    const { id } = await creado({ vigenteDesde: MAS(1) });
    const baja = await pedir(ANA, "POST", `${SURCOS}/${id}/versiones`, {
      version: 1,
      vigenteDesde: MAS(3),
      circula: false,
    });
    expect(baja.statusCode, baja.body).toBe(201);
    expect(baja.json().versiones[0]).toMatchObject({
      circula: false,
      dias: [],
      recorrido: [],
      origen: null,
      destino: null,
      rige: { desde: MAS(3), hasta: null },
    });
    expect((await ultimos()).evento?.datos).toMatchObject({ circula: false, ramales: ["c3", "c4"], recorrido: [] });
    await versionado(id, 2, { vigenteDesde: MAS(5) });
    const porDia = [];
    for (let dia = 0; dia <= 6; dia++) porDia.push(await diagrama(MAS(dia)));
    expect(porDia).toEqual([[], [["565", 1]], [["565", 1]], [], [], [["565", 3]], [["565", 3]]]);
  });

  it("REQ-TRA-005: con dos cambios a la vez sobre la misma versión entra uno solo, y el otro es un 409", async () => {
    const { id } = await creado();
    const [uno, dos] = await unoAntesQueOtro(
      () => versionar(id, 1, { vigenteDesde: MAS(6) }),
      () => versionar(id, 1, { vigenteDesde: MAS(7) }),
    );
    expect([uno.statusCode, dos.statusCode]).toEqual([201, 409]);
    expect((await leer(id)).versiones.map((v: { rige: unknown }) => v.rige)).toEqual([
      { desde: MAS(6), hasta: null },
      { desde: MAS(5), hasta: MAS(5) },
    ]);
  });
});

describe("el horario de pasajeros", () => {
  const PASAJEROS = { tipo: "pasajeros", vigenteDesde: MAS(3) };

  it("REQ-TRA-005: no entra en vigencia sin el acto de aprobación registrado", async () => {
    const { id, versiones } = await creado(PASAJEROS);
    expect(versiones[0]).toMatchObject({ faltaAprobacion: true, aprobacion: null, rige: null });
    expect((await ultimos()).evento?.datos).toMatchObject({ faltaAprobacion: true });
    expect(await diagrama(MAS(3))).toEqual([]);
    expect((await pedir(ANA, "GET", `${SURCOS}?sinAprobar=true`)).json().surcos).toHaveLength(1);

    const surco = await aprobado(id, 1);
    const aprobacion = {
      ...ACTO,
      registradaPor: "usuario:u-concesionario",
      registradaEn: "2027-04-05T10:00:00-03:00",
    };
    expect(surco.versiones[0]).toMatchObject({
      faltaAprobacion: false,
      aprobacion,
      rige: { desde: MAS(3), hasta: null },
    });
    expect(await diagrama(MAS(2))).toEqual([]);
    expect(await diagrama(MAS(3))).toEqual([["565", 1]]);
    expect((await pedir(ANA, "GET", `${SURCOS}?sinAprobar=true`)).json().surcos).toEqual([]);
    const { auditoria, evento } = await ultimos();
    expect(auditoria).toMatchObject({
      accion: "aprobar",
      recurso: `trafico.surco/${id}`,
      antes: { version: 1, aprobacion: null },
      despues: { version: 1, aprobacion },
    });
    expect(evento).toEqual({
      tipo: "trafico.surco.aprobado",
      version: 1,
      externo: false,
      datos: {
        surcoId: id,
        versionId: surco.versiones[0].id,
        empresaId: EMPRESA,
        operadorEmpresaId: "operador-ejemplo",
        linea: "belgrano",
        ramales: ["c3", "c4"],
        tren: "565",
        tipo: "pasajeros",
        version: 1,
        vigenteDesde: MAS(3),
        circula: true,
      },
    });
  });

  it("REQ-TRA-005: un cambio sin aprobar no toca el que rige, y dejar de circular también se aprueba", async () => {
    const { id } = await creado(PASAJEROS);
    await aprobado(id, 1);
    await versionado(id, 1, { vigenteDesde: MAS(5) });
    expect(await diagrama(MAS(5))).toEqual([["565", 1]]);
    await aprobado(id, 2);
    expect(await diagrama(MAS(4))).toEqual([["565", 1]]);
    expect(await diagrama(MAS(5))).toEqual([["565", 2]]);
    await pedir(ANA, "POST", `${SURCOS}/${id}/versiones`, { version: 2, vigenteDesde: MAS(8), circula: false });
    expect(await diagrama(MAS(8))).toEqual([["565", 2]]);
    await aprobado(id, 3);
    expect(await diagrama(MAS(7))).toEqual([["565", 2]]);
    expect(await diagrama(MAS(8))).toEqual([]);
  });

  it("REQ-TRA-005: el acto se registra antes de que empiece su vigencia, una vez, sobre la última versión y solo en pasajeros", async () => {
    const { id } = await creado(PASAJEROS);
    ahora = new Date(`${MAS(3)}T00:00:00-03:00`);
    await noGuardaNada(() => aprobar(id, 1), 409, "vigencia-ya-empezada");
    expect(await diagrama(MAS(3))).toEqual([]);
    ahora = new Date(`${MAS(2)}T23:59:59-03:00`);
    for (const [cambios, campo] of [
      [{ acto: "  " }, "acto"],
      [{ acuerdoConElPrestador: " " }, "acuerdoConElPrestador"],
      [{ fechaDelActo: MAS(3) }, "fechaDelActo"],
      [{ fechaDelActo: "2027-02-30" }, "fechaDelActo"],
    ] as const) {
      const r = await noGuardaNada(() => aprobar(id, 1, cambios), 422, "aprobacion-invalida");
      expect(r.errores.map((e: { campo: string }) => e.campo)).toEqual([campo]);
    }
    await aprobado(id, 1);
    await noGuardaNada(() => aprobar(id, 1), 409, "ya-aprobada");
    await versionado(id, 1);
    await noGuardaNada(() => aprobar(id, 1), 409);
    // Lo que falla es la versión, no que alguien lo haya cambiado mientras tanto: dice cuál es la última y qué hacer.
    for (const aprobadaAntes of [false, true]) {
      if (aprobadaAntes) await aprobado(id, 2);
      const r = await noGuardaNada(() => aprobar(id, 1), 409, "version-reemplazada");
      expect(r.detail).toContain("La versión 1 ya tiene una posterior, la 2");
      expect(r.detail).toContain("cargá ese horario como una versión nueva");
      expect(r.detail).not.toContain("Otra persona");
    }
    const carga = await creado({ tren: "9" });
    await noGuardaNada(() => aprobar(carga.id, 1), 409, "no-lleva-aprobacion");
  });

  it("REQ-TRA-005: al aprobarlo se vuelve a medir con la velocidad de la red de ese momento", async () => {
    const { id } = await creado({ ...PASAJEROS, ...enMinutos(20) });
    const [c3, ...otras] = red.velocidades as [(typeof red.velocidades)[number], ...typeof red.velocidades];
    red.velocidades = [{ ...c3, kmPorHora: 40 }, ...otras];
    await noGuardaNada(() => aprobar(id, 1), 422, "surco-mas-rapido-que-la-via");
    red.velocidades = otras;
    await noGuardaNada(() => aprobar(id, 1), 422, "km-sin-velocidad");
    red.velocidades = [c3, ...otras];
    await aprobado(id, 1);
    // Los km sin velocidad que ya se aceptaron al cargarlo no frenan; otros nuevos, sí.
    red.velocidades = [{ ...c3, kmHasta: 10 }, ...otras];
    const otro = await creado({ ...PASAJEROS, tren: "9", ...enMinutos(20), aceptaKmSinVelocidad: true });
    red.velocidades = otras;
    await noGuardaNada(() => aprobar(otro.id, 1), 422, "km-sin-velocidad");
    red.velocidades = [{ ...c3, kmHasta: 12 }, ...otras];
    await aprobado(otro.id, 1);
  });

  describe("los km que se aceptaron sin velocidad valen por el motivo con que se aceptaron", () => {
    /** Tres tramos: el del medio, del km 5 al 15, puede no ser de la concesión o no tener velocidad. */
    const conElDelMedio = (medio: { tramo?: object; velocidad?: object } | null) => {
      const del = (kmDesde: number, kmHasta: number, cambios: object = {}) => ({
        ramal: "c3",
        kmDesde,
        kmHasta,
        ...cambios,
      });
      red.tramos = [del(0, 5), ...(medio ? [del(5, 15, medio.tramo)] : []), del(15, 100)];
      red.velocidades = [
        { ...del(0, 5), kmPorHora: 60 },
        ...(medio?.velocidad ? [{ ...del(5, 15), kmPorHora: 60, ...medio.velocidad }] : []),
        { ...del(15, 100), kmPorHora: 60 },
      ];
    };
    const deTramite = (cambios: object = {}) =>
      creado({ ...PASAJEROS, ...enMinutos(20), aceptaKmSinVelocidad: true, ...cambios });
    const rechazado = async (hacer: () => ReturnType<typeof pedir>, mensajes: string[]) => {
      const { errores } = await noGuardaNada(hacer, 422, "km-sin-velocidad");
      expect(errores).toEqual(mensajes.map((mensaje) => ({ campo: "aceptaKmSinVelocidad", mensaje })));
    };
    const SIN_VIA = "Ramal c3, del km 5 al 15: no es de ningún tramo de la concesión";
    const SIN_DATO = "Ramal c3, del km 5 al 15: sin dato de velocidad";

    it("REQ-TRA-005: si el tramo sin velocidad se da de baja durante el trámite, el horario no se aprueba ni rige, y dice qué km y por qué", async () => {
      conElDelMedio({});
      const { id, versiones } = await deTramite();
      expect(versiones[0].kmSinVelocidad).toEqual([{ ramal: "c3", kmDesde: 5, kmHasta: 15, porque: "sin-dato" }]);
      conElDelMedio(null);
      await rechazado(() => aprobar(id, 1), [SIN_VIA]);
      expect(await diagrama(MAS(3))).toEqual([]);
      // También si la baja quedó cargada para después, o si es de una parte.
      conElDelMedio({ tramo: { hasta: MAS(20) } });
      await rechazado(() => aprobar(id, 1), [`Desde el ${MAS(20)}: ${SIN_VIA}`]);
      conElDelMedio({ tramo: { kmHasta: 12 } });
      await rechazado(() => aprobar(id, 1), ["Ramal c3, del km 12 al 15: no es de ningún tramo de la concesión"]);
      // Aceptarlos por el motivo de ahora pide otra versión, y esa sí se aprueba.
      conElDelMedio(null);
      const otra = { vigenteDesde: MAS(4), ...enMinutos(20) };
      await rechazado(() => versionar(id, 1, otra), [SIN_VIA]);
      await versionado(id, 1, { ...otra, aceptaKmSinVelocidad: true });
      await aprobado(id, 2);
      expect(await diagrama(MAS(4))).toEqual([["565", 2]]);
    });

    it("REQ-TRA-005: al revés tampoco: donde se aceptó que no había vía y ahora hay una sin velocidad, no se aprueba; si no cambió nada, sí", async () => {
      conElDelMedio(null);
      const { id } = await deTramite();
      conElDelMedio({});
      await rechazado(() => aprobar(id, 1), [SIN_DATO]);
      // Con la velocidad cargada ya no falta nada, pero el horario tiene que respetarla.
      conElDelMedio({ velocidad: { kmPorHora: 30 } });
      await noGuardaNada(() => aprobar(id, 1), 422, "surco-mas-rapido-que-la-via");
      conElDelMedio(null);
      await aprobado(id, 1);
      conElDelMedio({ velocidad: { kmPorHora: 60 } });
      const otro = await deTramite({ tren: "9", aceptaKmSinVelocidad: false });
      await aprobado(otro.id, 1);
    });

    it("REQ-TRA-005: el rechazo del alta dice los dos motivos si los mismos km primero no tienen velocidad y después dejan de ser de la concesión", async () => {
      conElDelMedio({ tramo: { hasta: MAS(20) } });
      await rechazado(() => alta({ ...PASAJEROS, ...enMinutos(20) }), [SIN_DATO, `Desde el ${MAS(20)}: ${SIN_VIA}`]);
      // Quien los acepta acepta los dos, y así se aprueba, siga la baja para después o ya hecha.
      const { id, versiones } = await deTramite();
      expect(versiones[0].kmSinVelocidad).toEqual([
        { ramal: "c3", kmDesde: 5, kmHasta: 15, porque: "sin-dato" },
        { ramal: "c3", kmDesde: 5, kmHasta: 15, porque: "sin-via" },
      ]);
      await aprobado(id, 1);
      const otro = await deTramite({ tren: "9" });
      conElDelMedio(null);
      await aprobado(otro.id, 1);
    });
  });

  it("REQ-TRA-005: si alguien lo cambia a la vez que otro lo aprueba, el que llega segundo recibe 409", async () => {
    const { id } = await creado(PASAJEROS);
    const [cambio, acto] = await unoAntesQueOtro(
      () => versionar(id, 1),
      () => aprobar(id, 1),
    );
    expect([cambio.statusCode, acto.statusCode]).toEqual([201, 409]);
    expect((await leer(id)).versiones.map((v: { rige: unknown }) => v.rige)).toEqual([null, null]);
  });
});

describe("quién ve y quién escribe", () => {
  it("REQ-TRA-005: crear, versionar y aprobar es de la concesionaria: 403 al operador, al subcontratista, a los roles combinados y al concesionario de otra empresa que la tiene en su alcance", async () => {
    const deEjemplo = await creado({ tipo: "pasajeros" });
    const deLaVia = await creado({ tipo: "pasajeros", tren: "8", operadorEmpresaId: "via-norte" });
    for (const usuario of [OPERADOR, SUBCONTRATISTA, VECINA, USUARIOS.cnrt, ...COMBINADOS]) {
      const { id } = usuario === SUBCONTRATISTA ? deLaVia : deEjemplo;
      // Primero el rol: quien no puede no se entera de qué datos se aceptan.
      await noGuardaNada(() => alta({ tren: "9" }, usuario), 403);
      await noGuardaNada(() => pedir(usuario, "POST", SURCOS, { linea: 3 }), 403);
      await noGuardaNada(() => versionar(id, 1, {}, usuario), 403);
      await noGuardaNada(() => aprobar(id, 1, {}, usuario), 403);
    }
    // A los roles combinados ya los frena la identidad; el caso de uso los frena igual, venga de donde venga el pedido.
    const antes = await loGuardado();
    for (const usuario of COMBINADOS) {
      const { dependencias } = entorno;
      const { id } = deEjemplo;
      // Con ese rol no ven el surco de otro: 404.
      const ajeno = { estado: 404 };
      await expect(crearSurco(dependencias, usuario, { ...SURCO, tren: "9" })).rejects.toMatchObject({ estado: 403 });
      await expect(
        versionarSurco(dependencias, usuario, id, { version: 1, vigenteDesde: MAS(10), ...HORARIO }),
      ).rejects.toMatchObject(ajeno);
      await expect(aprobarSurco(dependencias, usuario, id, { version: 1, ...ACTO })).rejects.toMatchObject(ajeno);
    }
    expect(await loGuardado()).toEqual(antes);
  });

  it("REQ-TRA-005: un usuario de otra empresa no ve nada ajeno: listados vacíos y 404 por id", async () => {
    const { id } = await creado({ vigenteDesde: MAS(1) });
    for (const usuario of [OTRA_CONCESIONARIA, OTRO_OPERADOR, SUBCONTRATISTA]) {
      expect((await pedir(usuario, "GET", SURCOS)).json()).toEqual({ surcos: [], siguiente: null });
      expect(await diagrama(MAS(1), usuario)).toEqual([]);
      expect((await pedir(usuario, "GET", `${SURCOS}/${id}`)).statusCode).toBe(404);
      await noGuardaNada(() => versionar(id, 1, {}, usuario), 404);
      await noGuardaNada(() => aprobar(id, 1, {}, usuario), 404);
    }
    expect((await pedir(ANA, "GET", `${SURCOS}/sur_no-existe`)).statusCode).toBe(404);
  });

  it("REQ-TRA-005: un id mal escrito contesta igual que uno que no existe, en todas las rutas que reciben uno", async () => {
    await creado({ tipo: "pasajeros" });
    const cuerpo = { version: 1, vigenteDesde: MAS(10), ...HORARIO };
    const inexistente = "sur_00000000-0000-4000-8000-000000000000";
    /** Sin el id, que es lo único distinto. */
    const contesta = async (id: string, usuario: Usuario) => {
      const url = `${SURCOS}/${id}`;
      const respuestas = [
        await pedir(usuario, "GET", url),
        await pedir(usuario, "POST", `${url}/versiones`, cuerpo),
        await pedir(usuario, "POST", `${url}/versiones`, {}),
        await pedir(usuario, "POST", `${url}/aprobacion`, { version: 1, ...ACTO }),
        await pedir(usuario, "GET", `${SURCOS}?despuesDe=${id}`),
        await pedir(usuario, "GET", `${SURCOS}?sinAprobar=true&despuesDe=${id}`),
        await pedir(usuario, "GET", `${SURCOS}/diagrama?fecha=${MAS(5)}&despuesDe=${id}`),
      ];
      return respuestas.map((r) => {
        const { codigo, titulo, title, surcos } = r.json();
        return { estado: r.statusCode, codigo, titulo, title, surcos };
      });
    };
    const antes = await loGuardado();
    for (const usuario of [ANA, OPERADOR]) {
      const debe = await contesta(inexistente, usuario);
      expect(debe.map((r) => r.estado)).toEqual([404, 404, 404, 404, 200, 200, 200]);
      for (const id of ["%00", "sur_%00", `${inexistente}%00`, "sur_no-existe"]) {
        expect(await contesta(id, usuario), id).toEqual(debe);
      }
    }
    expect(await loGuardado()).toEqual(antes);
  });

  it("REQ-TRA-005: un operador o un subcontratista lee solo sus surcos, sin los textos escritos, y quien ve todo sí los lee", async () => {
    const mio = await creado({ tipo: "pasajeros", vigenteDesde: MAS(1) });
    await aprobado(mio.id, 1);
    await creado({ tren: "777", operadorEmpresaId: "operador-dos", vigenteDesde: MAS(1) });
    expect(await diagrama(MAS(1), OPERADOR)).toEqual([["565", 1]]);
    expect(await diagrama(MAS(1), OTRO_OPERADOR)).toEqual([["777", 1]]);
    const suyo = await leer(mio.id, OPERADOR);
    const sinTextos = { fechaDelActo: HOY, acto: null, acuerdoConElPrestador: null };
    expect(suyo.versiones[0].aprobacion).toMatchObject(sinTextos);
    for (const url of [SURCOS, `${SURCOS}/diagrama?fecha=${MAS(1)}`]) {
      const { surcos } = (await pedir(OPERADOR, "GET", url)).json();
      expect(surcos.map((s: { version: { aprobacion: unknown } }) => s.version.aprobacion)).toEqual([
        expect.objectContaining(sinTextos),
      ]);
    }
    const deLaVia = await creado({
      tipo: "maquinaria",
      tren: "8",
      operadorEmpresaId: "via-norte",
      vigenteDesde: MAS(1),
    });
    expect(await diagrama(MAS(1), SUBCONTRATISTA)).toEqual([["8", 1]]);
    expect((await leer(deLaVia.id, SUBCONTRATISTA)).id).toBe(deLaVia.id);
    for (const usuario of [VECINA, USUARIOS.cnrt]) {
      expect((await leer(mio.id, usuario)).versiones[0].aprobacion).toMatchObject(ACTO);
    }
  });

  it("REQ-TRA-005: quien está limitado a unos ramales ve solo las versiones que no salen de ellos, y no planifica fuera", async () => {
    const { id } = await creado({ vigenteDesde: MAS(1), operadorEmpresaId: "via-norte" });
    expect((await pedir(DEL_C3, "GET", `${SURCOS}/${id}`)).statusCode).toBe(404);
    expect(await diagrama(MAS(1), DEL_C3)).toEqual([]);
    await versionado(id, 1, { vigenteDesde: MAS(3), ...enMinutos(30) });
    expect((await leer(id, DEL_C3)).versiones.map((v: { version: number }) => v.version)).toEqual([2]);
    expect(await diagrama(MAS(1), DEL_C3)).toEqual([]);
    expect(await diagrama(MAS(3), DEL_C3)).toEqual([["565", 2]]);

    const anaDelC3: Usuario = { ...ANA, alcance: { ...ANA.alcance, ramales: ["c3"] } };
    await noGuardaNada(() => alta({ tren: "9" }, anaDelC3), 404);
    await noGuardaNada(() => versionar(id, 2, {}, anaDelC3), 404);
    expect((await versionar(id, 2, enMinutos(30), anaDelC3)).statusCode).toBe(201);
    // Una línea fuera de su alcance.
    const recorrido = enMinutos(30).recorrido.map((p) => ({ ...p, ramal: "uc" }));
    await noGuardaNada(() => alta({ linea: "urquiza", recorrido }, USUARIOS.deBelgrano), 404);
  });

  it("REQ-TRA-005: lo pendiente de aprobar es la última versión real: a quien no ve la última no se le muestra una ya reemplazada, ni por dónde va la otra", async () => {
    const pendientes = async (usuario: Usuario) => {
      const { surcos } = (await pedir(usuario, "GET", `${SURCOS}?sinAprobar=true`)).json();
      return surcos.map((s: { version: { version: number } }) => s.version.version);
    };
    const { id } = await creado({ tipo: "pasajeros", operadorEmpresaId: "via-norte", ...enMinutos(30) });
    expect(await pendientes(DEL_C3)).toEqual([1]);
    // La segunda sale del C3.
    await versionado(id, 1);
    expect(await pendientes(DEL_C3)).toEqual([]);
    expect(await pendientes(ANA)).toEqual([2]);
    // En el listado sigue la que puede ver.
    const { surcos } = (await pedir(DEL_C3, "GET", SURCOS)).json();
    expect(surcos.map((s: { version: { version: number } }) => s.version.version)).toEqual([1]);
    await versionado(id, 2, enMinutos(30));
    expect(await pendientes(DEL_C3)).toEqual([3]);
  });

  it("REQ-TRA-005: con muchos surcos y versiones, cada lectura recorre solo las filas de lo que devuelve", async () => {
    const [surcos, versiones] = [600, 20];
    // Los carga la dueña de una vez, con los triggers apagados: solo hace falta el volumen.
    await entorno.dbDuena.transaction().execute(async (trx) => {
      await sql`set local session_replication_role = replica`.execute(trx);
      await sql`
        insert into trafico.surcos (id, empresa_id, operador_empresa_id, linea, tren, tipo, creado_por, creado_en)
        select 'sur_' || lpad(s::text, 36, '0'), ${EMPRESA}, 'operador-ejemplo', 'belgrano', s::text,
               case when s % 2 = 0 then 'carga' else 'pasajeros' end, 'usuario:x', ${AHORA}
          from generate_series(1, ${sql.lit(surcos)}) s order by s`.execute(trx);
      await sql`
        insert into trafico.versiones_de_surco (id, surco_id, empresa_id, operador_empresa_id, linea, tipo, version, ramales,
               vigente_desde, dias, cantidad_de_puntos, km_sin_velocidad, registrada_por, registrada_en)
        select 'vsu_' || lpad((c.orden * 100 + v)::text, 36, '0'), c.id, c.empresa_id, c.operador_empresa_id, c.linea, c.tipo, v,
               '{c3}', ${HOY}::date + v, '{1,2,3,4,5,6,7}', 2, '[]', 'usuario:x', ${AHORA}
          from trafico.surcos c, generate_series(1, ${sql.lit(versiones)}) v`.execute(trx);
      await sql`
        insert into trafico.puntos_de_surco (version_id, empresa_id, operador_empresa_id, linea, orden, ramal, km,
               llega_minuto, sale_minuto)
        select v.id, v.empresa_id, v.operador_empresa_id, v.linea, p, 'c3', p * 10, p * 60, p * 60
          from trafico.versiones_de_surco v, generate_series(1, 2) p`.execute(trx);
      await sql`
        insert into trafico.aprobaciones_de_surco (version_id, empresa_id, operador_empresa_id, linea, tipo, acto,
               fecha_del_acto, acuerdo_con_el_prestador, registrada_por, registrada_en)
        select id, empresa_id, operador_empresa_id, linea, tipo, 'Resolución', ${HOY}, 'Nota', 'usuario:x', ${AHORA}
          from trafico.versiones_de_surco where tipo = 'pasajeros' and version < ${versiones}`.execute(trx);
    });
    await sql`analyze trafico.surcos, trafico.versiones_de_surco, trafico.puntos_de_surco, trafico.aprobaciones_de_surco`.execute(
      entorno.dbDuena,
    );
    /** Cuántas filas leyó la base, con su propia cuenta de la transacción: no depende de cuánto tarda. */
    const filasLeidas = (leerAlgo: (deps: typeof entorno.dependencias) => Promise<unknown>) =>
      entorno.db.transaction().execute(async (trx) => {
        await leerAlgo({ ...entorno.dependencias, db: trx });
        const { rows } = await sql<{ leidas: number }>`
          select sum(seq_tup_read + coalesce(idx_tup_fetch, 0))::int as leidas from pg_stat_xact_user_tables
           where schemaname = 'trafico'`.execute(trx);
        return rows[0]?.leidas;
      });
    const id = `sur_${String(surcos / 2 + 1).padStart(36, "0")}`;
    // Con 12.000 versiones en la tabla: las 20 de ese surco y, para el fin de cada una, las que le siguen con su acto. Recorrer
    // la tabla una sola vez ya son más.
    expect(
      await filasLeidas(async (deps) => expect((await leerSurco(deps, ANA, id)).versiones).toHaveLength(versiones)),
    ).toBeLessThan(3_000);
    const conDiez = async (pagina: Promise<{ surcos: { tren: string }[] }>) =>
      expect((await pagina).surcos).toHaveLength(10);
    expect(await filasLeidas((deps) => conDiez(listarSurcos(deps, ANA, { limite: 10 })))).toBeLessThan(3_000);
    expect(
      await filasLeidas((deps) => conDiez(listarSurcos(deps, ANA, { limite: 10, sinAprobar: true }))),
    ).toBeLessThan(3_000);
    expect(await filasLeidas((deps) => conDiez(leerDiagrama(deps, ANA, { limite: 10, fecha: MAS(12) })))).toBeLessThan(
      3_000,
    );
  });

  it("REQ-TRA-005: los listados van en páginas, por línea, y el id de un surco ajeno contesta como uno que no existe", async () => {
    for (const tren of ["1", "2", "3"]) await creado({ tren, vigenteDesde: MAS(1) });
    const ajeno = await creado({ tren: "4", operadorEmpresaId: "operador-dos", vigenteDesde: MAS(1) });
    for (const ruta of [`${SURCOS}?linea=belgrano`, `${SURCOS}/diagrama?fecha=${MAS(1)}&linea=belgrano`]) {
      const primera = (await pedir(OPERADOR, "GET", `${ruta}&limite=2`)).json();
      const segunda = (await pedir(OPERADOR, "GET", `${ruta}&limite=2&despuesDe=${primera.siguiente}`)).json();
      const trenes = [...primera.surcos, ...segunda.surcos].map((s: { tren: string }) => s.tren);
      expect([trenes, segunda.siguiente]).toEqual([["3", "2", "1"], null]);
      for (const id of [ajeno.id, "sur_no-existe"]) {
        expect((await pedir(OPERADOR, "GET", `${ruta}&despuesDe=${id}`)).json().surcos).toEqual([]);
      }
    }
    expect((await pedir(ANA, "GET", `${SURCOS}?linea=urquiza`)).json().surcos).toEqual([]);
  });

  it("REQ-PLA-003: los dos textos libres piden no escribir datos de personas, quedan en la auditoría y no salen en los eventos", async () => {
    type Esquema = { type?: string; description?: string; enum?: unknown; pattern?: string; items?: Esquema } & {
      properties?: Record<string, Esquema>;
    };
    const libres = (esquema: Esquema, camino: string): [string, string | undefined][] => {
      if (esquema.properties) {
        return Object.entries(esquema.properties).flatMap(([campo, hijo]) => libres(hijo, `${camino} ${campo}`));
      }
      if (esquema.items) return libres(esquema.items, camino);
      return esquema.type === "string" && !esquema.enum && !esquema.pattern ? [[camino, esquema.description]] : [];
    };
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { requestBody?: { content: Record<string, { schema: Esquema }> } }>>;
    };
    const campos = Object.entries(paths)
      .filter(([ruta]) => ruta.startsWith(SURCOS))
      .flatMap(([ruta, { post }]) =>
        Object.values(post?.requestBody?.content ?? {}).flatMap(({ schema }) => libres(schema, ruta)),
      );
    expect(campos).toEqual([
      // Este no queda en la auditoría: va a una tabla reservada (T2-118; `correccionDeSurcos.test.ts`).
      [`${SURCOS} motivoDeLaCorreccion`, expect.stringMatching(/reservado \(Ley 25\.326\)/i)],
      [`${SURCOS}/{id}/aprobacion acto`, expect.stringMatching(/no escribas nombres ni datos de personas/i)],
      [
        `${SURCOS}/{id}/aprobacion acuerdoConElPrestador`,
        expect.stringMatching(/no escribas nombres ni datos de personas/i),
      ],
    ]);
    const { id } = await creado({ tipo: "pasajeros" });
    await aprobado(id, 1);
    await versionado(id, 1);
    const { rows } = await sql<{ auditoria: string; eventos: string }>`
      select (select string_agg(despues::text, '') from auditoria.registro where recurso = ${`trafico.surco/${id}`}) as auditoria,
             (select string_agg(datos::text, '') from eventos.outbox where datos->>'surcoId' = ${id}) as eventos`.execute(
      entorno.dbDuena,
    );
    for (const texto of [ACTO.acto, ACTO.acuerdoConElPrestador]) {
      expect(rows[0]?.auditoria).toContain(texto);
      expect(rows[0]?.eventos).not.toContain(texto);
    }
  });
});
