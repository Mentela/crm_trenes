// Qué trenes y qué hechos cambian de lado al fijar o cambiar la hora de la toma de posesión, y cómo se vuelve atrás una
// hora mal confirmada (T2-102; REQ-TRA-001; contrato 5.4.1, 5.4.2 y 5.5.2). Por ruta, contra PostgreSQL real y con
// `crm_app`, la credencial de la API (ADR 0011).
import { enTransaccion, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { transicionarCirculacion } from "../aplicacion/index.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const CIRCULACIONES = "/trafico/circulaciones";
const PEDIDOS = "/trafico/pedidos-de-toma-de-posesion";
const TOMAS = "/trafico/tomas-de-posesion";
const EMPRESA = "concesionaria";
const ANA = USUARIOS.concesionario;
const EVA: Usuario = { ...ANA, id: "u-eva", nombre: "u-eva" };
const MOTIVO = "La hora confirmada era un error de tipeo";

const AHORA = new Date("2027-03-02T15:00:00-03:00");
let ahora = AHORA;
let entorno: Entorno;
let soltar = () => {};
let numero = 0;

const pedir = async (usuario: Usuario, method: "GET" | "POST", url: string, payload?: object) =>
  entorno.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(payload ? { payload } : {}),
  });
const alas = (hora: string) => `2027-03-01T${hora}:00-03:00`;

const programar = (linea = "belgrano") =>
  pedir(ANA, "POST", CIRCULACIONES, {
    linea,
    ramal: "c3",
    tren: String(5000 + numero++),
    operadorEmpresaId: "operador-ejemplo",
    salidaProgramada: alas("12:00"),
  });
const informar = (id: string, estado: string, hora: string) =>
  pedir(ANA, "POST", `${CIRCULACIONES}/${id}/transiciones`, { estado, horaDelHecho: alas(hora) });
const PASOS = ["alistada", "lista_para_partir", "con_auv", "en_marcha", "arribada"] as const;
/** Un tren con un paso a cada una de esas horas; sin horas, solo programado. */
async function tren(horas: readonly string[], linea = "belgrano"): Promise<string> {
  const r = await programar(linea);
  expect(r.statusCode, r.body).toBe(201);
  const { id } = r.json();
  for (const [i, hora] of horas.entries()) {
    const paso = await informar(id, PASOS[i] as string, hora);
    expect(paso.statusCode, paso.body).toBe(201);
  }
  return id;
}

const cargar = (hora: string, mas: object = {}, usuario = ANA) =>
  pedir(usuario, "POST", PEDIDOS, {
    linea: "belgrano",
    fechaDelActa: "2027-03-01",
    hora,
    respaldo: "Acta de TdP N.º 1",
    ...mas,
  });
const confirmar = (id: string, usuario = EVA) => pedir(usuario, "POST", `${PEDIDOS}/${id}/confirmacion`);
const descartar = (id: string, motivo = "Cambió lo informado") =>
  pedir(EVA, "POST", `${PEDIDOS}/${id}/descarte`, { motivo });
async function cargada(hora: string, mas: object = {}) {
  const r = await cargar(hora, mas);
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}
async function fijada(hora: string, mas: object = {}): Promise<{ id: string; cambianDeLado: object[] }> {
  const r = await confirmar((await cargada(hora, mas)).id);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}
const ACEPTA = { motivo: MOTIVO, aceptaPropiasAntes: true };

/** Lo que tiene que decir la respuesta: `[trenes, hechos]` que pasan a propios y a BCyL. */
const cambian = (de: "pendiente" | "cambio", aPropia: [number, number], aBcyl: [number, number]) => [
  { de: de === "cambio" ? "bcyl" : de, a: "propia", trenes: aPropia[0], hechos: aPropia[1] },
  { de: de === "cambio" ? "propia" : de, a: "bcyl", trenes: aBcyl[0], hechos: aBcyl[1] },
];
const pertenencias = async (id: string) => {
  const { pertenencia, transiciones } = (await pedir(ANA, "GET", `${CIRCULACIONES}/${id}`)).json();
  return [pertenencia, ...transiciones.slice(1).map((t: { pertenencia: string }) => t.pertenencia)];
};

async function loGuardado() {
  const { rows } = await sql`
    select (select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]') from trafico.pedidos_de_toma_de_posesion p) as pedidos,
           (select coalesce(jsonb_agg(to_jsonb(t) order by t.id), '[]') from trafico.tomas_de_posesion t) as tomas,
           (select count(*)::int from auditoria.registro) as auditoria,
           (select count(*)::int from eventos.outbox) as eventos`.execute(entorno.dbDuena);
  return rows[0];
}
async function noGuardaNada(hacer: () => ReturnType<typeof pedir>, estado: number, codigo?: string) {
  const antes = await loGuardado();
  const r = await hacer();
  expect(r.statusCode, r.body).toBe(estado);
  if (codigo) expect(r.json().codigo).toBe(codigo);
  expect(await loGuardado()).toEqual(antes);
  return r;
}

function senal() {
  let dar = () => {};
  const dada = new Promise<void>((resolver) => {
    dar = resolver;
  });
  return { dar, dada };
}
/** Espera a que una sola conexión de esta base espere un candado de ese tipo: el orden no depende de cuánto tarde. */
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

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: { ahora: () => ahora },
    tomaDePosesion: {
      actaDeLaRed: async () => ({ fechaDelActa: "2027-03-01", referenciaDelActa: "Acta de TdP N.º 1" }),
      concesion: { empresa: EMPRESA, tomaDePosesion: new Date("2027-03-01T00:00:00-03:00") },
    },
  });
});
beforeEach(async () => {
  ahora = AHORA;
  numero = 0;
  soltar = () => {};
  // Nada se borra: cada test arranca de cero con la dueña y los triggers apagados.
  await sql`
    set session_replication_role = replica;
    delete from trafico.transiciones_de_circulacion;
    delete from trafico.circulaciones;
    delete from trafico.tomas_de_posesion;
    delete from trafico.pedidos_de_toma_de_posesion;
    set session_replication_role = default`.execute(entorno.dbDuena);
});
afterEach(() => soltar());
afterAll(() => entorno?.cerrar());

describe("la respuesta dice cuántos cambian de lado", () => {
  it("REQ-TRA-001: en la primera carga, al pedir y al confirmar, de pendientes a propios y a BCyL", async () => {
    await tren(["09:00", "09:30", "10:30", "10:31"]);
    await tren(["08:00"]);
    await tren(["11:00", "11:10"]);
    // No cuentan: el que está solo programado y el de otra línea.
    await tren([]);
    await tren(["09:00", "11:00"], "urquiza");

    const esperado = cambian("pendiente", [1, 4], [2, 3]);
    const pedido = await cargada("10:30");
    expect(pedido).toMatchObject({ cambianDeLado: esperado, aceptaPropiasAntes: false });
    // Quien confirma los ve antes de confirmar, por id y en el listado.
    expect((await pedir(EVA, "GET", `${PEDIDOS}/${pedido.id}`)).json()).toEqual(pedido);
    expect((await pedir(EVA, "GET", PEDIDOS)).json().pedidos).toEqual([pedido]);
    const toma = (await confirmar(pedido.id)).json();
    expect(toma).toMatchObject({ cambianDeLado: esperado, aceptaPropiasAntes: false });
    expect((await pedir(ANA, "GET", `${TOMAS}/${toma.id}`)).json()).toEqual(toma);
  });

  it("REQ-TRA-001: en un cambio, de BCyL a propios si es más temprano y de propios a BCyL si es más tarde; sin nada en el medio, cero", async () => {
    await fijada("10:30");
    await tren(["10:00", "10:20", "10:40"]);
    await tren(["09:00", "10:29"]);
    expect(await fijada("10:00", { motivo: MOTIVO })).toMatchObject({
      cambianDeLado: cambian("cambio", [1, 3], [0, 0]),
    });
    // El hecho del mismo instante que la hora nueva sigue siendo propio.
    expect((await cargada("10:20", ACEPTA)).cambianDeLado).toEqual(cambian("cambio", [0, 0], [1, 1]));
    await descartar((await pedir(ANA, "GET", `${PEDIDOS}?estado=pendiente`)).json().pedidos[0].id);
    expect((await cargada("09:30", { motivo: MOTIVO })).cambianDeLado).toEqual(cambian("cambio", [0, 0], [0, 0]));
  });

  it("REQ-TRA-001: cuenta también el hecho que no frena el cambio: con el primer paso a las 14:05, el de las 10:10 tenía la hora bien y pasa a BCyL", async () => {
    await fijada("10:00");
    const id = await tren(["14:05", "10:10", "10:20", "10:30"]);
    const pedido = await cargada("10:20", { motivo: MOTIVO });
    expect(pedido.cambianDeLado).toEqual(cambian("cambio", [0, 0], [0, 1]));
    expect((await confirmar(pedido.id)).json().cambianDeLado).toEqual(pedido.cambianDeLado);
    expect(await pertenencias(id)).toEqual(["propia", "propia", "bcyl", "propia", "propia"]);
  });
});

describe("volver atrás una hora mal confirmada", () => {
  it.each([
    ["en un cambio", () => fijada("12:00"), "09:00", { motivo: MOTIVO }, "12:00"],
    ["en la primera carga", () => Promise.resolve(), "01:30", {}, "13:30"],
  ] as const)(
    "REQ-TRA-001: %s, una hora demasiado temprana se deshace si se acepta expresamente y lo confirma otra persona",
    async (_, preparar, mala, mas, buena) => {
      await preparar();
      const deBcyl = await tren(["09:10", "09:20", "09:30", "09:40"]);
      expect((await fijada(mala, mas)).cambianDeLado[0]).toMatchObject({ a: "propia", trenes: 1, hechos: 4 });
      expect(await pertenencias(deBcyl)).toEqual(Array(5).fill("propia"));

      // Sin decir nada, o diciendo que no, el 409 es el de siempre.
      for (const nada of [{}, { aceptaPropiasAntes: false }]) {
        const r = await noGuardaNada(
          () => cargar(buena, { motivo: MOTIVO, ...nada }),
          409,
          "circulaciones-propias-antes",
        );
        expect(r.json().detail).toBe(`4 hechos propios de la línea quedarían antes de ${alas(buena)}`);
      }
      const pedido = await cargada(buena, ACEPTA);
      expect(pedido).toMatchObject({
        aceptaPropiasAntes: true,
        motivo: MOTIVO,
        cambianDeLado: cambian("cambio", [0, 0], [1, 4]),
      });
      // Pedida, todavía no cambia nada.
      expect(await pertenencias(deBcyl)).toEqual(Array(5).fill("propia"));
      await noGuardaNada(() => confirmar(pedido.id, ANA), 403, "separacion-de-funciones");
      const r = await confirmar(pedido.id);
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toMatchObject({
        tomaDePosesion: alas(buena),
        aceptaPropiasAntes: true,
        cambianDeLado: pedido.cambianDeLado,
      });
      expect(await pertenencias(deBcyl)).toEqual(Array(5).fill("bcyl"));
    },
  );

  it("REQ-TRA-001: la aceptación va con motivo y respaldo, también en la primera carga", async () => {
    const sinMotivo = await noGuardaNada(
      () => cargar("10:30", { aceptaPropiasAntes: true }),
      422,
      "toma-de-posesion-invalida",
    );
    expect(sinMotivo.json().errores).toMatchObject([{ campo: "motivo" }]);
    await fijada("10:30");
    await tren(["11:00"]);
    for (const motivo of [undefined, null, "  "]) {
      await noGuardaNada(() => cargar("12:00", { ...ACEPTA, motivo }), 422, "toma-de-posesion-invalida");
    }
    await noGuardaNada(() => cargar("12:00", { ...ACEPTA, respaldo: "  " }), 422, "toma-de-posesion-invalida");
    await noGuardaNada(() => cargar("12:00", { ...ACEPTA, respaldo: undefined }), 400);
  });

  it("REQ-TRA-001: la auditoría y el evento llevan los números y la aceptación, al pedir, al confirmar y al descartar", async () => {
    await fijada("10:30");
    await tren(["11:00", "11:10"]);
    const lleva = { aceptaPropiasAntes: true, cambianDeLado: cambian("cambio", [0, 0], [1, 2]) };
    const ultimos = async (n: number) => {
      const { rows: auditoria } = await sql<{ accion: string; despues: unknown }>`
        select accion, despues from auditoria.registro order by secuencia desc limit ${n}`.execute(entorno.dbDuena);
      const { rows: eventos } = await sql<{ tipo: string; datos: unknown }>`
        select tipo, datos from eventos.outbox order by seq desc limit 1`.execute(entorno.dbDuena);
      return [...auditoria.reverse(), ...eventos];
    };
    const descartada = await cargada("12:00", ACEPTA);
    expect(await ultimos(1)).toMatchObject([
      { accion: "crear", despues: lleva },
      { tipo: "trafico.toma-de-posesion-cargada", datos: lleva },
    ]);
    await descartar(descartada.id);
    expect(await ultimos(1)).toMatchObject([
      { accion: "descartar", despues: lleva },
      { tipo: "trafico.toma-de-posesion-descartada", datos: lleva },
    ]);
    await fijada("12:00", ACEPTA);
    expect(await ultimos(2)).toMatchObject([
      { accion: "confirmar", despues: lleva },
      { accion: "modificar", despues: lleva },
      { tipo: "trafico.toma-de-posesion-fijada", datos: lleva },
    ]);
  });
});

describe("si los números cambiaron entre el pedido y la confirmación", () => {
  it.each([
    ["en la primera carga", () => Promise.resolve(), "12:00", {}, "11:00"],
    ["en un cambio más temprano", () => fijada("12:00"), "10:00", { motivo: MOTIVO }, "11:00"],
    ["en un cambio más tarde, aceptado", () => fijada("10:00"), "12:00", ACEPTA, "11:00"],
  ] as const)(
    "REQ-TRA-001: %s, la confirmación da 409, no guarda nada, y se pide de nuevo",
    async (_, preparar, hora, mas, delHecho) => {
      await preparar();
      await tren(["10:30"]);
      const viejo = await cargada(hora, mas);
      await tren([delHecho]);
      const r = await noGuardaNada(() => confirmar(viejo.id), 409, "cambiaron-los-numeros");
      expect(r.json().detail).toContain("1 tren y 1 hecho");
      expect(r.json().detail).toContain("2 trenes y 2 hechos");
      expect((await descartar(viejo.id)).statusCode).toBe(200);
      const nuevo = await cargada(hora, mas);
      expect(nuevo.cambianDeLado).not.toEqual(viejo.cambianDeLado);
      expect((await confirmar(nuevo.id)).statusCode).toBe(200);
    },
  );

  it("REQ-TRA-001: el tren que sigue circulando después del pedido no traba la primera hora; un hecho anterior que llega tarde, sí", async () => {
    ahora = new Date(alas("12:00"));
    const id = await tren(["10:00", "11:00"]);
    const pedido = await cargada("10:30");
    ahora = new Date(alas("12:05"));
    // Pasó y llegó después del pedido: con cualquier hora que se pudiera cargar es del concesionario.
    expect((await informar(id, "con_auv", "12:05")).statusCode).toBe(201);
    const r = await confirmar(pedido.id);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().cambianDeLado).toEqual(cambian("pendiente", [0, 1], [1, 1]));

    ahora = new Date(alas("12:10"));
    const otro = await cargada("10:30", { linea: "urquiza" });
    ahora = new Date(alas("12:15"));
    await tren(["12:09"], "urquiza");
    await noGuardaNada(() => confirmar(otro.id), 409, "cambiaron-los-numeros");
  });

  it.each([
    ["a propios, en un cambio más temprano", "12:00", "10:00", { motivo: MOTIVO }, cambian("cambio", [1, 1], [0, 0])],
    ["a BCyL, en un cambio más tarde aceptado", "10:00", "12:00", ACEPTA, cambian("cambio", [0, 0], [1, 1])],
  ] as const)(
    "REQ-TRA-001: %s, un tren ya contado que informa tarde otro paso cambia los hechos y no los trenes: 409",
    async (_, rige, hora, mas, esperado) => {
      await fijada(rige);
      const id = await tren(["10:30"]);
      const pedido = await cargada(hora, mas);
      expect(pedido.cambianDeLado).toEqual(esperado);
      expect((await informar(id, "lista_para_partir", "11:00")).statusCode).toBe(201);
      const r = await noGuardaNada(() => confirmar(pedido.id), 409, "cambiaron-los-numeros");
      expect(r.json().detail).toContain("1 tren y 1 hecho");
      expect(r.json().detail).toContain("1 tren y 2 hechos");
    },
  );

  it("REQ-TRA-001: un hecho con la hora adelantada, recibido antes del pedido, sí cuenta, al pedir y al confirmar", async () => {
    ahora = new Date(alas("12:00"));
    // El segundo paso llega a las 12:00 y dice 12:20: su hora es posterior al pedido, pero ya estaba.
    await tren(["11:00", "12:20"]);
    ahora = new Date(alas("12:05"));
    const pedido = await cargada("10:30");
    expect(pedido.cambianDeLado).toEqual(cambian("pendiente", [1, 2], [0, 0]));
    ahora = new Date(alas("12:30"));
    const r = await confirmar(pedido.id);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().cambianDeLado).toEqual(pedido.cambianDeLado);
  });

  it("REQ-TRA-001: un pedido anterior a esta regla no tiene números que ver: se descarta y se pide de nuevo", async () => {
    const { id } = await cargada("10:30");
    await sql`
      set session_replication_role = replica;
      update trafico.pedidos_de_toma_de_posesion
         set trenes_a_propia = null, hechos_a_propia = null, trenes_a_bcyl = null, hechos_a_bcyl = null;
      set session_replication_role = default`.execute(entorno.dbDuena);
    expect((await pedir(ANA, "GET", `${PEDIDOS}/${id}`)).json().cambianDeLado).toBeNull();
    await noGuardaNada(() => confirmar(id), 409, "cambiaron-los-numeros");
    expect((await descartar(id)).statusCode).toBe(200);
    await fijada("10:30");
  });

  it("REQ-TRA-001: un pedido con números, pero sin guardar cuáles eran, tampoco se confirma y no dice que cambiaron", async () => {
    await tren(["09:00"]);
    const { id } = await cargada("10:30");
    await sql`
      set session_replication_role = replica;
      update trafico.pedidos_de_toma_de_posesion set huella_de_los_cambios = null;
      set session_replication_role = default`.execute(entorno.dbDuena);
    const r = await noGuardaNada(() => confirmar(id), 409, "cambiaron-los-numeros");
    expect(r.json().detail).toContain("el pedido no tiene guardado cuáles eran");
    expect(r.json().detail).not.toContain("no son los mismos");
  });
});

describe("quién ve los números, la aceptación y los motivos", () => {
  const de = (id: string, empresa: string, roles: Usuario["roles"]): Usuario => ({
    id,
    nombre: id,
    empresa,
    roles,
    alcance: { empresas: [empresa, EMPRESA], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
  });
  const OPERADOR_DOS = de("u-operador-dos", "operador-dos", ["operador"]);
  /** Con cuántas circulaciones ve cada uno: hay un solo tren, y lo corre operador-ejemplo. */
  const RECORTADOS = [
    [OPERADOR_DOS, 0],
    // Ve su tren, pero los números son de toda la línea.
    [de("u-operador-del-tren", "operador-ejemplo", ["operador"]), 1],
    [de("u-operador-propio", EMPRESA, ["operador"]), 0],
    [de("u-subcontratista-y-operador", "via-norte", ["subcontratista", "operador"]), 0],
  ] as const;
  const SIN_RECORTE = [ANA, EVA, USUARIOS.cnrt, de("u-subcontratista-de-linea", "via-norte", ["subcontratista"])];

  /** Textos libres que repiten los números, como los puede escribir quien leyó el 409. */
  const CON_NUMEROS = { motivo: "Se aceptan 2 hechos propios de un tren", aceptaPropiasAntes: true };
  const DESCARTE = "Eran 1 tren y 2 hechos: se carga otra vez";

  /** Un tren de operador-ejemplo, la hora fijada, una descartada y otra pendiente, que lo pasa a BCyL. */
  async function preparada() {
    await tren(["11:00", "11:10"]);
    const toma = await fijada("10:30");
    const descartada = await cargada("12:00", CON_NUMEROS);
    expect((await descartar(descartada.id, DESCARTE)).statusCode).toBe(200);
    const pedido = await cargada("12:00", CON_NUMEROS);
    return { toma, descartada, pedido };
  }
  /** Lo que ese usuario recibe por las cuatro lecturas; el detalle de un pedido, del pendiente y del descartado. */
  async function lecturas(usuario: Usuario, { toma, descartada, pedido }: Awaited<ReturnType<typeof preparada>>) {
    const [tomas, unaToma, pedidos, unPedido, unDescartado] = await Promise.all(
      [TOMAS, `${TOMAS}/${toma.id}`, PEDIDOS, `${PEDIDOS}/${pedido.id}`, `${PEDIDOS}/${descartada.id}`].map((url) =>
        pedir(usuario, "GET", url),
      ),
    ).then((rs) =>
      rs.map((r) => {
        expect(r.statusCode, r.body).toBe(200);
        return r.json();
      }),
    );
    return { tomas: tomas.tomas, unaToma, pedidos: pedidos.pedidos, unPedido, unDescartado };
  }
  const circulacionesQueVe = async (usuario: Usuario) =>
    (await pedir(usuario, "GET", CIRCULACIONES)).json().circulaciones.length;

  it.each(RECORTADOS.map(([usuario, ve]) => ({ id: usuario.id, usuario, ve })))(
    "REQ-TRA-001: $id solo ve sus trenes, así que lee la hora sin los números, la aceptación ni los motivos, en las cuatro lecturas (contrato 7.2.10.2)",
    async ({ usuario, ve }) => {
      const datos = await preparada();
      expect(await circulacionesQueVe(usuario)).toBe(ve);
      const completas = await lecturas(ANA, datos);
      const tomaSin = (r: object) => ({ ...r, cambianDeLado: null, aceptaPropiasAntes: null });
      const pedidoSin = (r: object) => ({ ...tomaSin(r), motivo: null, motivoDelDescarte: null });
      const suyas = await lecturas(usuario, datos);
      // Todo lo demás le llega igual, también la hora, la versión y el respaldo; nulo no es cero ni «no».
      expect(suyas).toEqual({
        tomas: completas.tomas.map(tomaSin),
        unaToma: tomaSin(completas.unaToma),
        pedidos: completas.pedidos.map(pedidoSin),
        unPedido: pedidoSin(completas.unPedido),
        unDescartado: pedidoSin(completas.unDescartado),
      });
      expect(JSON.stringify(suyas)).not.toMatch(/\d+ (tren|hecho)/);
    },
  );

  it.each(SIN_RECORTE)(
    "REQ-TRA-001: $id ($roles) ve los trenes de todos, y también los números, la aceptación y los motivos",
    async (usuario) => {
      const datos = await preparada();
      expect(await circulacionesQueVe(usuario)).toBe(1);
      const primera = cambian("pendiente", [1, 2], [0, 0]);
      const cambio = cambian("cambio", [0, 0], [1, 2]);
      expect(await lecturas(usuario, datos)).toMatchObject({
        tomas: [{ cambianDeLado: primera, aceptaPropiasAntes: false }],
        unaToma: { cambianDeLado: primera, aceptaPropiasAntes: false },
        pedidos: [
          { cambianDeLado: cambio, ...CON_NUMEROS, motivoDelDescarte: null },
          { cambianDeLado: cambio, ...CON_NUMEROS, motivoDelDescarte: DESCARTE },
          // Para quien ve todo, un motivo nulo es que no hay.
          { cambianDeLado: primera, aceptaPropiasAntes: false, motivo: null, motivoDelDescarte: null },
        ],
        unPedido: { cambianDeLado: cambio, ...CON_NUMEROS, motivoDelDescarte: null },
        unDescartado: { cambianDeLado: cambio, ...CON_NUMEROS, motivoDelDescarte: DESCARTE },
      });
    },
  );

  it("REQ-TRA-001: OpenAPI dice, al escribir un motivo, quién lo lee, y en la respuesta, que nulo puede ser «no se muestra»", () => {
    type Esquema = { description?: string; properties?: Record<string, Esquema> };
    type Cuerpo = { content: Record<string, { schema: Esquema }> };
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { requestBody?: Cuerpo; responses: Record<string, Cuerpo> }>>;
    };
    const campos = (cuerpo?: Cuerpo) => cuerpo?.content["application/json"]?.schema.properties ?? {};
    for (const ruta of [PEDIDOS, `${PEDIDOS}/{id}/descarte`]) {
      const ayuda = campos(paths[ruta]?.post?.requestBody).motivo?.description;
      expect(ayuda, ruta).toMatch(/lo leen todos los que ven los trenes de la línea.*subcontratista.*CNRT/i);
    }
    const pedido = campos(paths[`${PEDIDOS}/{id}`]?.get?.responses["200"]);
    const toma = campos(paths[`${TOMAS}/{id}`]?.get?.responses["200"]);
    for (const campo of ["cambianDeLado", "aceptaPropiasAntes", "motivo", "motivoDelDescarte"]) {
      expect(pedido[campo]?.description, campo).toContain("no se muestra");
    }
    for (const campo of ["cambianDeLado", "aceptaPropiasAntes"]) {
      expect(toma[campo]?.description, campo).toContain("no se muestra");
    }
  });

  it("REQ-TRA-001: los números de los 409 son para la concesionaria: a un operador el rechazo no se los dice", async () => {
    const { pedido } = await preparada();
    await tren(["11:30"]);
    // La concesionaria recibe los de antes y los de ahora.
    const suyo = await noGuardaNada(() => confirmar(pedido.id), 409, "cambiaron-los-numeros");
    expect(suyo.json().detail).toContain("2 trenes y 3 hechos");
    for (const hacer of [
      () => confirmar(pedido.id, OPERADOR_DOS),
      () => pedir(OPERADOR_DOS, "POST", `${PEDIDOS}/${pedido.id}/descarte`, { motivo: "Otro motivo" }),
      () => cargar("12:00", { motivo: MOTIVO }, OPERADOR_DOS),
    ]) {
      const r = await noGuardaNada(hacer, 403);
      expect(r.body).not.toMatch(/\d+ (tren|hecho)/);
    }
  });

  it("REQ-TRA-001: los tres eventos de la toma llevan los números y no salen a ningún sistema externo", async () => {
    const { pedido } = await preparada();
    await descartar(pedido.id);
    const { rows } = await sql`
      select distinct tipo, externo from eventos.outbox
       where tipo like 'trafico.toma-de-posesion-%' order by tipo`.execute(entorno.dbDuena);
    expect(rows).toEqual(
      ["cargada", "descartada", "fijada"].map((e) => ({ tipo: `trafico.toma-de-posesion-${e}`, externo: false })),
    );
  });
});

describe("a la vez que circulan trenes", () => {
  it("REQ-TRA-001: un paso informado antes que la confirmación aceptada: la confirmación espera, lo cuenta y da 409", async () => {
    await fijada("10:30");
    await tren(["11:00"]);
    const pedido = await cargada("12:00", ACEPTA);
    const id = await tren([]);
    const adentro = senal();
    const sigue = senal();
    soltar = sigue.dar;
    const transicion = enTransaccion(entorno.db, async (trx) => {
      await transicionarCirculacion(trx, entorno.dependencias, { tipo: "stc" }, id, {
        estado: "alistada",
        horaDelHecho: alas("11:30"),
      });
      adentro.dar();
      await sigue.dada;
    });
    await adentro.dada;
    const confirmacion = confirmar(pedido.id);
    await hayUnaEsperando(true);
    sigue.dar();
    await transicion;
    const r = await confirmacion;
    expect(r.statusCode, r.body).toBe(409);
    expect(r.json().codigo).toBe("cambiaron-los-numeros");
    expect(await pertenencias(id)).toEqual(["propia", "propia"]);
  });

  it("REQ-TRA-001: una confirmación aceptada antes que un paso: el paso espera y sale con la hora nueva", async () => {
    await fijada("10:30");
    await tren(["11:00"]);
    const pedido = await cargada("12:00", ACEPTA);
    const id = await tren([]);
    const adentro = senal();
    const sigue = senal();
    soltar = sigue.dar;
    // La confirmación queda parada al auditar, ya con el candado de la línea.
    const tapon = entorno.dbDuena.transaction().execute(async (trx) => {
      await sql`select 1 from auditoria.cabeza for update`.execute(trx);
      adentro.dar();
      await sigue.dada;
    });
    await adentro.dada;
    const confirmacion = confirmar(pedido.id);
    await hayUnaEsperando(false);
    const paso = informar(id, "alistada", "11:30");
    await hayUnaEsperando(true);
    sigue.dar();
    await tapon;
    const r = await confirmacion;
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json().cambianDeLado).toEqual(cambian("cambio", [0, 0], [1, 1]));
    expect((await paso).json().pertenencia).toBe("bcyl");
  });

  it("REQ-TRA-001: fijar y corregir la hora mientras se informan pasos y se programan trenes, en dos líneas: ninguno se traba con otro", async () => {
    const LINEAS = ["belgrano", "urquiza"];
    for (const [ronda, hora] of ["10:30", "12:00", "10:00", "12:30"].entries()) {
      const mas = ronda === 0 ? {} : ACEPTA;
      const trenes = (await Promise.all(LINEAS.flatMap((l) => [1, 2, 3].map(() => tren(["11:00"], l))))) as string[];
      const pedidos: string[] = [];
      for (const linea of LINEAS) pedidos.push((await cargada(hora, { ...mas, linea })).id);
      const [pasos, programaciones, confirmaciones] = await Promise.all([
        Promise.all(trenes.map((id) => informar(id, "lista_para_partir", "11:10"))),
        Promise.all(LINEAS.flatMap((l) => [1, 2, 3].map(() => programar(l)))),
        Promise.all(pedidos.map((id) => confirmar(id))),
      ]);
      expect([...pasos, ...programaciones].map((r) => r.statusCode)).toEqual(Array(12).fill(201));
      for (const [i, r] of confirmaciones.entries()) {
        const id = pedidos[i] as string;
        if (r.statusCode !== 200) {
          expect(r.json(), r.body).toMatchObject({ status: 409, codigo: "cambiaron-los-numeros" });
          // Quieta la línea, se pide de nuevo y se confirma.
          expect((await descartar(id)).statusCode).toBe(200);
          await fijada(hora, { ...mas, linea: LINEAS[i] });
        }
      }
      const { tomas } = (await pedir(ANA, "GET", TOMAS)).json();
      expect(tomas.map((t: { tomaDePosesion: string }) => t.tomaDePosesion)).toEqual([alas(hora), alas(hora)]);
      const lado = hora < "11:00" ? "propia" : "bcyl";
      for (const id of trenes) expect(await pertenencias(id)).toEqual([lado, lado, lado]);
    }
  });
});
