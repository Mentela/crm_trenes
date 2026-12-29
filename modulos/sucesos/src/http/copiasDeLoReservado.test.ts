// El mismo texto que una persona reservó a mano, en otra causa, otra medida, otro suceso u otra línea (T1-559; REQ-SUC-014;
// Ley 25.326, arts. 4, 9 y 10), por la API, atendida con `crm_app` (ADR 0011) y contra PostgreSQL y un almacén reales (ADR
// 0006). Lo demás de reservar a mano, en `reservasAMano.test.ts`.
import { createHash, randomUUID } from "node:crypto";
import { sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { type Reloj, relojFijo } from "@crm/nucleo";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { DatosDelRegistroEmitido } from "../dominio/plantillasALaCnrt.ts";
import { CNRT, concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";

const CARGA = "2027-09-01T12:00:00-03:00";
const HOY = "2027-09-10T12:00:00-03:00";
const DOCUMENTOS = "/sucesos/documentos-a-la-cnrt";
const TODO = { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;
const A: Usuario = { ...concesionarioDe("emp-cop"), alcance: TODO };
/** Otra empresa que también emite: lo que reservó la primera le vale igual que a quien lo lee. */
const P: Usuario = { ...concesionarioDe("emp-cop-otra"), alcance: TODO };
/** No está cargado como persona en ningún suceso: el filtro no lo reconoce. */
const TEXTO = "Avisar a Teodoro Quirós, el dueño del campo";
const DEL_ENVIO = "Citar a Eusebio Tránsito, que pasaba";
const COMUN = "Reponer la señal";
const MOTIVO = "Nombra al dueño del campo, Quirós, que es ajeno al hecho";
const EN_CLARO = "Quirós pidió por escrito figurar en este suceso";
const A_MANO = "[reservado] a mano";
const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");
const OCULTOS = ["Quirós", "Tránsito", ...[TEXTO, DEL_ENVIO, MOTIVO, EN_CLARO].map(sha256)];

type Marca = { campo: string; id: string; version: number; texto: string; motivo?: string; enClaro?: boolean };
type Documento = { id: string; huella: string; nuevo: boolean };
type Texto = { id: string; version: number };
type Suceso = { id: string; numero: string };
type Problema = { codigo: string; detail: string; errores: { campo: string; mensaje: string }[] };
type Respuesta = Awaited<ReturnType<Entorno["pedir"]>>;

let entorno: Entorno;

async function ok(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown, estado = 200) {
  const r = await entorno.pedir(usuario, metodo, url, cuerpo);
  expect(r.statusCode, r.body.slice(0, 500)).toBe(estado);
  return r.json();
}
/** El error dice el código esperado y nunca lleva un texto, un motivo ni sus huellas. */
function esElProblema(r: Respuesta | undefined, estado: number, codigo: string): Problema {
  expect(r?.statusCode, r?.body).toBe(estado);
  expect(r?.json().codigo).toBe(codigo);
  for (const oculto of OCULTOS) expect(r?.body).not.toContain(oculto);
  return r?.json() as Problema;
}

const alta = (usuario: Usuario, linea: string, ramal: string): Promise<Suceso> =>
  ok(
    usuario,
    "POST",
    "/sucesos",
    {
      ...{ linea, ramal, km: 210.5, clase: "accidente", categoria: "descarrilamiento", subtipo: "falla_tecnica" },
      horaSuceso: "2027-05-10T10:00:00-03:00",
      horaConocimiento: "2027-05-10T10:10:00-03:00",
      gravedad: "accidente_leve",
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
      conTerceros: false,
      interrumpe: false,
    },
    201,
  );
async function medidaDe(sucesoId: string, descripcion: string): Promise<Texto> {
  const cuerpo = { origen: "cnrt", descripcion, responsable: "Vía y Obras", vence: "2027-09-30" };
  const creada = await ok(A, "POST", `/sucesos/${sucesoId}/medidas`, cuerpo, 201);
  const contenido = Buffer.from(`%PDF-1.7\n${randomUUID()}`).toString("base64");
  const archivo = { archivo: { tipo: "application/pdf", contenido }, capturadaEn: "2027-07-02T09:00:00-03:00" };
  await ok(A, "POST", `/sucesos/medidas/${creada.id}/evidencias`, archivo, 201);
  return ok(A, "POST", `/sucesos/medidas/${creada.id}/cumplimiento`, {
    cumplidaEn: "2027-07-02T10:00:00-03:00",
    version: creada.version,
  });
}
async function informeDe(sucesoId: string, causas: string[]): Promise<Texto> {
  const datos = { causas, fundamentoSinMedidas: "No hacen falta: ya se cerró la tranquera" };
  const creado = await ok(A, "POST", `/sucesos/${sucesoId}/investigacion`, datos, 201);
  return ok(A, "POST", `/sucesos/investigaciones/${creado.id}/firma`, { version: creado.version });
}
/** La base pone la hora de carga con su reloj, que puede ser posterior al corte. */
const cargadosAntes = () => sql`update sucesos.sucesos set registrado_en = ${CARGA}`.execute(entorno.db);

const marca = (t: Texto, cambios: Partial<Marca> = {}): Marca => ({
  ...{ campo: t.id.startsWith("inv_") ? "causas" : "medidas", id: t.id, version: t.version, texto: TEXTO },
  motivo: MOTIVO,
  ...cambios,
});
const enClaro = (t: Texto, cambios: Partial<Marca> = {}) => marca(t, { enClaro: true, motivo: EN_CLARO, ...cambios });

let minuto = 0;
const pedido = (reservas: Marca[], linea = "belgrano") => ({
  ...{ tipo: "registro_semestral", linea, periodo: "1", reservas },
  corte: new Date(Date.parse("2027-09-05T10:00:00-03:00") + minuto++ * 60_000).toISOString(),
});
const pedirEmision = (usuario: Usuario, reservas: Marca[], linea?: string) =>
  entorno.pedir(usuario, "POST", DOCUMENTOS, pedido(reservas, linea));
async function emitir(usuario: Usuario, reservas: Marca[], linea?: string): Promise<Documento> {
  const r = await pedirEmision(usuario, reservas, linea);
  expect(r.statusCode, r.body).toBe(201);
  return r.json();
}
let envios = 0;
const elEnvio = (d: Documento, mas: Record<string, unknown> = {}) => ({
  ...{ huella: d.huella, enviadoEn: HOY, canal: "correo_electronico", destinatario: "registros@cnrt.example" },
  constancia: `Message-ID ${++envios}@concesionaria.example`,
  ...mas,
});
const registrar = (usuario: Usuario, d: Documento, mas?: Record<string, unknown>) =>
  entorno.pedir(usuario, "POST", `${DOCUMENTOS}/${d.id}/envios`, elEnvio(d, mas));

/** Todas las causas y las medidas que lleva el documento. */
const textosDe = async (d: Documento) => {
  const { rows } = await sql<{ datos: string }>`select datos from informes.emitidos where id = ${d.id}`.execute(
    entorno.db,
  );
  const { filas } = JSON.parse(rows[0]?.datos ?? "null") as DatosDelRegistroEmitido;
  return filas.flatMap((f) => [...(f.causas ?? []), ...f.medidas.map((m) => m.descripcion)]);
};
const veces = (textos: string[], texto: string) => textos.filter((t) => t === texto).length;
const guardado = async () =>
  (
    await sql`select (select count(*)::int from sucesos.documentos_a_la_cnrt) as documentos,
      (select count(*)::int from informes.emitidos) as informes,
      (select count(*)::int from sucesos.envios_a_la_cnrt) as envios,
      (select count(*)::int from sucesos.reservas_a_mano) as reservas,
      (select count(*)::int from sucesos.textos_de_la_auditoria) as textos,
      (select count(*)::int from auditoria.registro) as auditados,
      (select count(*)::int from eventos.outbox) as eventos`.execute(entorno.db)
  ).rows[0];
/** Espera a que haya esa cantidad de conexiones de esta base frenadas por un bloqueo. */
const esperando = (cuantas: number) =>
  expect
    .poll(
      async () =>
        (
          await sql`select distinct pid from pg_locks l join pg_stat_activity a using (pid)
            where not l.granted and a.datname = current_database()`.execute(entorno.db)
        ).rows.length,
      { timeout: 20_000 },
    )
    .toBe(cuantas);
const periodoDe = (usuario: Usuario, linea: string) =>
  `sucesos.a-la-cnrt:${JSON.stringify([usuario.empresa, linea, "registro_semestral", "1"])}`;
/** Con esos turnos tomados, larga los pedidos de a uno, cada uno cuando el anterior ya espera; después los suelta. */
async function enFila(turnos: string[], pedidos: (() => Promise<Respuesta>)[], mientras = async () => {}) {
  const enCurso: Promise<Respuesta>[] = [];
  await entorno.db.transaction().execute(async (trx) => {
    for (const t of turnos) await sql`select pg_advisory_xact_lock(hashtextextended(${t}, 0))`.execute(trx);
    for (const pedir of pedidos) {
      enCurso.push(pedir());
      await esperando(enCurso.length);
    }
    await mientras();
  });
  return Promise.all(enCurso);
}

// Belgrano: `uno` es de A y `otro` de P, con el mismo texto en dos medidas y una causa del primero y en una medida del segundo.
let uno: Suceso;
let otro: Suceso;
let medida: Texto;
let gemela: Texto;
let informe: Texto;
let ajena: Texto;
let comun: Texto;
let delEnvio: Texto;
// San Martín.
let lejano: Suceso;
let deOtraLinea: Texto;
let envioDeOtraLinea: Texto;
/** Emitidos antes de que nadie reservara nada, sin enviar. */
let viejo: Documento;
let viejoDeOtraLinea: Documento;
let viejoDeLaOtra: Documento;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(CARGA), conAlmacen: true, empresaConcesionaria: A.empresa });
  entorno.dependencias.db = entorno.base.dbApp;
  uno = await alta(A, "belgrano", "c3");
  otro = await alta(P, "belgrano", "c3");
  lejano = await alta(A, "san-martin", "sm1");
  informe = await informeDe(uno.id, ["Riel fisurado", TEXTO]);
  medida = await medidaDe(uno.id, TEXTO);
  gemela = await medidaDe(uno.id, TEXTO);
  ajena = await medidaDe(otro.id, TEXTO);
  comun = await medidaDe(uno.id, COMUN);
  delEnvio = await medidaDe(uno.id, DEL_ENVIO);
  deOtraLinea = await medidaDe(lejano.id, TEXTO);
  envioDeOtraLinea = await medidaDe(lejano.id, DEL_ENVIO);
  await cargadosAntes();
  entorno.dependencias.reloj = relojFijo(HOY);
  viejo = await emitir(A, []);
  viejoDeOtraLinea = await emitir(A, [], "san-martin");
  viejoDeLaOtra = await emitir(P, []);
}, 120_000);
afterAll(() => entorno?.cerrar());

/** Las tres que quedan reservadas en Belgrano a partir del primer describe. */
const reservadas = () => [marca(medida), marca(gemela), marca(informe)];
const ids = ({ errores }: Problema) => errores.map((e) => /(med|inv)_[0-9a-f-]{36}/.exec(e.mensaje)?.[0]);
const REPETIDO = "texto-repetido-sin-decidir";

it("REQ-SUC-014: la API de estos tests atiende como crm_app", async () => {
  const { rows } = await sql`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

describe("emitir con un texto reservado que se repite", () => {
  it("REQ-SUC-014: si se reserva una medida y otra medida, una causa u otro suceso dicen lo mismo, 409 que nombra cada copia por su suceso y su id, sin el texto, y no se guarda nada", async () => {
    const antes = await guardado();
    const problema = esElProblema(await pedirEmision(A, [marca(medida)]), 409, REPETIDO);
    // El número de un suceso que cargó otra empresa sale con ella: dos pueden tener el mismo.
    const porId = (a: { mensaje: string }, b: { mensaje: string }) => (a.mensaje < b.mensaje ? -1 : 1);
    expect(problema.errores.sort(porId)).toEqual(
      [
        { campo: "reservas", mensaje: `${uno.numero}: una causa del informe ${informe.id}` },
        { campo: "reservas", mensaje: `${uno.numero}: la medida ${gemela.id}` },
        { campo: "reservas", mensaje: `${otro.numero} (${P.empresa}): la medida ${ajena.id}` },
      ].sort(porId),
    );
    expect(await guardado()).toEqual(antes);
  });

  it("REQ-SUC-014: vale igual si lo que se reserva es la causa y las que lo repiten son medidas", async () => {
    const problema = esElProblema(await pedirEmision(A, [marca(informe)]), 409, REPETIDO);
    expect(ids(problema).sort()).toEqual([medida.id, gemela.id, ajena.id].sort());
  });

  it("REQ-SUC-014: `enClaro` sobre una copia pide su motivo, y sobre un texto que no repite nada reservado sigue siendo 422", async () => {
    const antes = await guardado();
    const { motivo: _, ...sinMotivo } = enClaro(ajena);
    const delMotivo = esElProblema(await pedirEmision(A, [...reservadas(), sinMotivo]), 422, "reserva-invalida");
    expect(delMotivo.errores.map((e) => e.campo)).toEqual(["reservas.3.motivo"]);
    const noRepite = [...reservadas(), enClaro(ajena), enClaro(comun, { texto: COMUN })];
    const otra = esElProblema(await pedirEmision(A, noRepite), 422, "reserva-invalida");
    expect(otra.errores).toEqual([
      { campo: "reservas.4", mensaje: expect.stringContaining("no está reservado a mano") },
    ]);
    // Sin ninguna reservada, tampoco.
    esElProblema(await pedirEmision(A, [enClaro(ajena)]), 422, "reserva-invalida");
    expect(await guardado()).toEqual(antes);
  });

  it("REQ-SUC-014: marcadas todas menos una, que se deja con `enClaro` y su motivo, se emite; el sistema no tapa esa por su cuenta y queda auditado quién la dejó", async () => {
    const emitido = await emitir(A, [...reservadas(), enClaro(ajena)]);
    const textos = await textosDe(emitido);
    expect([veces(textos, A_MANO), veces(textos, TEXTO)]).toEqual([3, 1]);

    const { rows } = await sql<{ despues: Record<string, unknown> }>`select despues from auditoria.registro
      where recurso = ${`sucesos.documento-a-la-cnrt/${emitido.id}`} and accion = 'emitir'`.execute(entorno.db);
    const auditado = rows[0]?.despues as { reservasAMano: { id: string; enClaro: boolean; motivo: string }[] };
    const i = auditado.reservasAMano.findIndex((r) => r.id === ajena.id);
    expect(auditado.reservasAMano[i]).toMatchObject({ campo: "medidas", enClaro: true, motivo: "[reservado]" });
    expect(await entorno.textosGuardados(auditado)).toHaveProperty([`reservasAMano.${i}.motivo`], EN_CLARO);
    const { rows: rastros } = await sql<{ fila: string }>`
      select row_to_json(r)::text as fila from auditoria.registro r
      union all select row_to_json(o)::text from eventos.outbox o`.execute(entorno.db);
    const todo = rastros.map((r) => r.fila).join("\n");
    for (const oculto of OCULTOS) expect(todo).not.toContain(oculto);
  });
});

describe("un corte posterior", () => {
  it("REQ-SUC-014: la copia que se dejó con `enClaro` no se vuelve a preguntar; una medida nueva que repite el texto, sí", async () => {
    await emitir(A, reservadas());
    const nueva = await medidaDe(otro.id, TEXTO);
    const problema = esElProblema(await pedirEmision(A, reservadas()), 409, REPETIDO);
    expect(ids(problema)).toEqual([nueva.id]);
    const textos = await textosDe(await emitir(A, [...reservadas(), enClaro(nueva)]));
    expect([veces(textos, A_MANO), veces(textos, TEXTO)]).toEqual([3, 2]);
  });

  it("REQ-SUC-014: una causa nueva que repite una medida reservada, también", async () => {
    const nuevo = await alta(A, "belgrano", "c3");
    // Firmado antes de los cortes.
    entorno.dependencias.reloj = relojFijo(CARGA);
    const delNuevo = await informeDe(nuevo.id, [TEXTO]);
    entorno.dependencias.reloj = relojFijo(HOY);
    await cargadosAntes();
    const problema = esElProblema(await pedirEmision(A, reservadas()), 409, REPETIDO);
    expect(problema.errores).toEqual([
      { campo: "reservas", mensaje: `${nuevo.numero}: una causa del informe ${delNuevo.id}` },
    ]);
    await emitir(A, [...reservadas(), enClaro(delNuevo)]);
  });

  it("REQ-SUC-014: lo que se reservó en otra línea también frena, y el error nombra solo la copia de este documento", async () => {
    const r = await pedirEmision(A, [], "san-martin");
    const problema = esElProblema(r, 409, REPETIDO);
    expect(ids(problema)).toEqual([deOtraLinea.id]);
    for (const deBelgrano of [uno, otro]) {
      expect(r.body).not.toContain(deBelgrano.id);
      expect(r.body).not.toContain(deBelgrano.numero);
    }
  });

  it("REQ-SUC-014: quien no ve todos los sucesos no se entera de que hay copias: el mismo 403 que sin ellas", async () => {
    for (const usuario of [{ ...A, alcance: { ...TODO, empresas: [A.empresa] } }, CNRT]) {
      const r = await pedirEmision(usuario, [marca(medida)]);
      esElProblema(r, 403, "prohibido");
      for (const t of [medida, gemela, informe, ajena]) expect(r.body).not.toContain(t.id);
    }
  });
});

describe("otra empresa", () => {
  it("REQ-SUC-014: lo que reservó una empresa tampoco sale en claro en lo que emite otra sin que lo decida, igual que al leerlo", async () => {
    expect((await ok(CNRT, "GET", `/sucesos/medidas/${medida.id}`)).descripcion).toBe("[reservado]");
    const problema = esElProblema(await pedirEmision(P, []), 409, "reserva-anterior-sin-decidir");
    expect(ids(problema).sort()).toEqual([medida.id, gemela.id, informe.id].sort());
    const textos = await textosDe(await emitir(P, reservadas()));
    expect(veces(textos, A_MANO)).toBe(3);
  });

  it("REQ-SUC-014: el envío de un documento suyo que lo lleva se frena igual, y se asienta solo si confirma que ya se mandó", async () => {
    const problema = esElProblema(await registrar(P, viejoDeLaOtra), 409, "envio-con-textos-reservados");
    expect(ids(problema).sort()).toEqual([medida.id, gemela.id, informe.id].sort());
    expect((await entorno.pedir(CNRT, "GET", `${DOCUMENTOS}/${viejoDeLaOtra.id}`)).statusCode).toBe(404);
    const motivo = "El correo salió antes de advertir que nombra a Quirós";
    expect((await registrar(P, viejoDeLaOtra, { confirmaEnClaro: { motivo } })).statusCode).toBe(201);
  });

  it("REQ-SUC-014: si una lo deja en claro y la otra lo mantiene reservado, sigue reservado: la CNRT no lo lee y el envío se frena", async () => {
    const [, segunda, causa] = reservadas() as [Marca, Marca, Marca];
    const emitido = await emitir(P, [enClaro(medida), segunda, causa]);
    expect((await ok(CNRT, "GET", `/sucesos/medidas/${medida.id}`)).descripcion).toBe("[reservado]");
    const problema = esElProblema(await registrar(P, emitido), 409, "envio-con-textos-reservados");
    expect(ids(problema)).toEqual([medida.id]);
  });
});

describe("registrar el envío de un documento que lleva una copia", () => {
  it("REQ-SUC-014: uno emitido antes, con la copia en claro y nada reservado en su línea: 409 que la nombra, y con la confirmación queda auditada", async () => {
    const antes = await guardado();
    const problema = esElProblema(await registrar(A, viejoDeOtraLinea), 409, "envio-con-textos-reservados");
    expect(problema.errores).toEqual([
      { campo: "medidas", mensaje: expect.stringContaining(`${lejano.numero}: la medida ${deOtraLinea.id}`) },
    ]);
    expect(await guardado()).toEqual(antes);

    const motivo = "El correo salió antes de advertir que nombra a Quirós";
    const r = await registrar(A, viejoDeOtraLinea, { confirmaEnClaro: { motivo } });
    expect(r.statusCode, r.body).toBe(201);
    const { rows } = await sql<{ despues: { enClaro: { textos: unknown } } }>`select despues from auditoria.registro
      where recurso = ${`sucesos.envio-a-la-cnrt/${r.json().id}`}`.execute(entorno.db);
    expect(rows[0]?.despues.enClaro.textos).toEqual([{ sucesoId: lejano.id, campo: "medidas", id: deOtraLinea.id }]);
  });

  it("REQ-SUC-014: el de antes en la misma línea nombra lo reservado, y no la copia que después se dejó en claro", async () => {
    const problema = esElProblema(await registrar(A, viejo), 409, "envio-con-textos-reservados");
    expect(ids(problema).sort()).toEqual([medida.id, gemela.id, informe.id].sort());
  });

  it("REQ-SUC-014: el que tapa lo reservado y lleva las copias decididas con `enClaro` se registra sin confirmar nada", async () => {
    const r = await registrar(A, await emitir(A, reservadas()));
    expect(r.statusCode, r.body).toBe(201);
  });
});

describe("a la vez", () => {
  const RESERVAS = "sucesos.reservas-a-mano";

  it("REQ-SUC-014: una medida que se agrega mientras se emite no entra en ese documento, y en el siguiente frena", async () => {
    let nueva: Texto | undefined;
    const [emision] = await enFila([periodoDe(A, "belgrano")], [() => pedirEmision(A, reservadas())], async () => {
      nueva = await medidaDe(uno.id, TEXTO);
    });
    expect(emision?.statusCode, emision?.body).toBe(201);
    expect(veces(await textosDe(emision?.json() as Documento), A_MANO)).toBe(3);
    const problema = esElProblema(await pedirEmision(A, reservadas()), 409, REPETIDO);
    expect(ids(problema)).toEqual([nueva?.id]);
    await emitir(A, [...reservadas(), enClaro(nueva as Texto)]);
  });

  it("REQ-SUC-014: con el turno de las reservas en orden, la emisión y el envío de otra línea ven la reserva que entró antes", async () => {
    const sinReservar = await emitir(A, [enClaro(deOtraLinea)], "san-martin");
    const conElEnvio = () => [...reservadas(), marca(delEnvio, { texto: DEL_ENVIO })];
    const [reserva, emision, envio] = await enFila(
      [RESERVAS],
      [() => pedirEmision(A, conElEnvio()), () => pedirEmision(A, [], "san-martin"), () => registrar(A, sinReservar)],
    );
    expect(reserva?.statusCode, reserva?.body).toBe(201);
    expect(ids(esElProblema(emision, 409, REPETIDO))).toEqual([envioDeOtraLinea.id]);
    expect(ids(esElProblema(envio, 409, "envio-con-textos-reservados"))).toEqual([envioDeOtraLinea.id]);
  });
});

describe("medidas gemelas: el mismo texto y la misma hora de cumplimiento", () => {
  const MOTIVO_DEL_ENVIO = "El correo salió antes de advertir que nombra a Quirós";
  /** Lo último que se decidió de cada texto en Urquiza: cada emisión lo repite. */
  const decididas = new Map<string, Marca>();
  let suceso: Suceso;
  let vez = 0;
  /** Uno por test, y ninguno del resto del archivo. */
  const otroTexto = () => `${TEXTO}, en el paso ${++vez}`;
  const emitirEnUrquiza = (...marcas: Marca[]) => {
    for (const m of marcas) decididas.set(m.id, m);
    return emitir(A, [...decididas.values()], "urquiza");
  };
  const reservar = (texto: string, ...cuales: Texto[]) => emitirEnUrquiza(...cuales.map((t) => marca(t, { texto })));
  /** La base pone la hora de carga con su reloj, y los cortes de acá son de 2027: se le da a mano la que tendría. */
  const cargadaEn = (t: Texto, en: string) =>
    entorno.db.transaction().execute(async (trx) => {
      await sql`set local session_replication_role = replica`.execute(trx);
      await sql`update sucesos.medidas_del_suceso set registrado_en = ${en}, actualizado_en = ${en}
        where id = ${t.id}`.execute(trx);
    });
  const nombradas = ({ errores }: Problema) => errores.map((e) => e.mensaje.match(/med_[0-9a-f-]{36}/g)?.sort());
  const frenado = async (d: Documento) => {
    const problema = esElProblema(await registrar(A, d), 409, "envio-con-textos-reservados");
    for (const e of problema.errores) expect(e.campo).toBe("medidas");
    return problema;
  };
  /** Lo asienta con la confirmación y devuelve lo que la auditoría dice que llevaba en claro. */
  async function auditadoAlConfirmar(d: Documento) {
    const r = await registrar(A, d, { confirmaEnClaro: { motivo: MOTIVO_DEL_ENVIO } });
    expect(r.statusCode, r.body).toBe(201);
    const { rows } = await sql<{ despues: { enClaro: { textos: unknown[] } } }>`select despues from auditoria.registro
      where recurso = ${`sucesos.envio-a-la-cnrt/${r.json().id}`}`.execute(entorno.db);
    return rows[0]?.despues.enClaro.textos;
  }
  afterEach(() => {
    entorno.dependencias.reloj = relojFijo(HOY);
  });
  const deLaAuditoria = (t: Texto) => ({ sucesoId: suceso.id, campo: "medidas", id: t.id });

  beforeAll(async () => {
    suceso = await alta(A, "urquiza", "u1");
    await cargadosAntes();
  });

  it("REQ-SUC-014: con otra igual cargada después de emitir, el 409 y la auditoría dicen que el documento lleva una de las dos, sin afirmar cuál", async () => {
    const texto = otroTexto();
    const llevada = await medidaDe(suceso.id, texto);
    const documento = await emitirEnUrquiza();
    const posterior = await medidaDe(suceso.id, texto);
    await cargadaEn(posterior, "2027-09-11T09:00:00-03:00");
    await reservar(texto, llevada, posterior);
    const entre = [llevada.id, posterior.id].sort();
    const problema = await frenado(documento);
    expect(nombradas(problema)).toEqual([entre]);
    expect(problema.errores[0]?.mensaje).toContain("lleva 1 de estas 2 medidas iguales");
    expect(await auditadoAlConfirmar(documento)).toEqual([{ sucesoId: suceso.id, campo: "medidas", lleva: 1, entre }]);
  });

  it("REQ-SUC-014: lo mismo si la otra ya estaba cargada y se cumplió después de emitir, con la misma hora declarada", async () => {
    const texto = otroTexto();
    const llevada = await medidaDe(suceso.id, texto);
    const documento = await emitirEnUrquiza();
    const despues = await medidaDe(suceso.id, texto);
    await entorno.db.transaction().execute(async (trx) => {
      await sql`set local session_replication_role = replica`.execute(trx);
      await sql`update sucesos.medidas_del_suceso set actualizado_en = '2027-09-11T09:00:00-03:00'
        where id = ${despues.id}`.execute(trx);
    });
    await reservar(texto, llevada, despues);
    expect(nombradas(await frenado(documento))).toEqual([[llevada.id, despues.id].sort()]);
  });

  it("REQ-SUC-014: lo mismo si la otra se cargó mientras se emitía, antes de la hora de emisión", async () => {
    const texto = otroTexto();
    const llevada = await medidaDe(suceso.id, texto);
    // Cada vez que se mira la hora pasa un minuto: entre la lectura y la emisión hay lugar para una carga.
    let ahora = Date.parse(HOY);
    const reloj: Reloj = {
      ahora: () => {
        ahora += 60_000;
        return new Date(ahora);
      },
    };
    entorno.dependencias.reloj = reloj;
    let mientras: Texto | undefined;
    const [emision] = await enFila(
      [periodoDe(A, "urquiza")],
      [() => pedirEmision(A, [...decididas.values()], "urquiza")],
      async () => {
        mientras = await medidaDe(suceso.id, texto);
      },
    );
    entorno.dependencias.reloj = relojFijo(new Date(ahora).toISOString());
    expect(emision?.statusCode, emision?.body).toBe(201);
    const documento = emision?.json() as Documento;
    expect(veces(await textosDe(documento), texto)).toBe(1);
    const { rows } = await sql<{ leido: string; emitido: Date }>`select i.datos::json->>'leidoEn' as leido,
      d.emitido_en as emitido from informes.emitidos i join sucesos.documentos_a_la_cnrt d using (id)
      where id = ${documento.id}`.execute(entorno.db);
    const cargada = Date.parse(rows[0]?.leido as string) + 1000;
    expect(cargada).toBeLessThan(Number(rows[0]?.emitido));
    await cargadaEn(mientras as Texto, new Date(cargada).toISOString());

    await reservar(texto, llevada, mientras as Texto);
    const enviadoEn = new Date(ahora).toISOString();
    const r = await registrar(A, documento, { enviadoEn });
    expect(nombradas(esElProblema(r, 409, "envio-con-textos-reservados"))).toEqual([
      [llevada.id, (mientras as Texto).id].sort(),
    ]);
  });

  it("REQ-SUC-014: si no se sabe cuál de las dos llevaba, el envío se frena igual y ni el 409 ni la auditoría afirman que fueran las dos", async () => {
    const texto = otroTexto();
    const una = await medidaDe(suceso.id, texto);
    const documento = await emitirEnUrquiza();
    const otraIgual = await medidaDe(suceso.id, texto);
    await reservar(texto, una, otraIgual);
    const dudosas = [una.id, otraIgual.id].sort();
    const problema = await frenado(documento);
    expect(nombradas(problema)).toEqual([dudosas]);
    expect(problema.errores[0]?.mensaje).toContain("lleva 1 de estas 2 medidas iguales");
    expect(await auditadoAlConfirmar(documento)).toEqual([
      { sucesoId: suceso.id, campo: "medidas", lleva: 1, entre: dudosas },
    ]);
  });

  // El reloj de la base puede ir adelantado o atrasado respecto del de la aplicación: con las dos horas, el mismo resultado.
  it.each([
    ["antes", "2027-09-10T11:59:55-03:00"],
    ["después", "2027-09-10T12:00:05-03:00"],
  ])(
    "REQ-SUC-014: si la que lleva sigue reservada y su gemela posterior se dejó en claro, se frena, aunque su hora de carga diga %s de emitir",
    async (_, hora) => {
      const texto = otroTexto();
      const llevada = await medidaDe(suceso.id, texto);
      await cargadaEn(llevada, hora);
      const documento = await emitirEnUrquiza();
      const gemela = await medidaDe(suceso.id, texto);
      await emitirEnUrquiza(marca(llevada, { texto }), enClaro(gemela, { texto }));
      expect(nombradas(await frenado(documento))).toEqual([[llevada.id, gemela.id].sort()]);
    },
  );

  it("REQ-SUC-014: si el documento lleva las dos, se nombran las dos, aunque el reloj de la base esté adelantado", async () => {
    const texto = otroTexto();
    const [una, otraIgual] = [await medidaDe(suceso.id, texto), await medidaDe(suceso.id, texto)];
    const documento = await emitirEnUrquiza();
    await reservar(texto, una, otraIgual);
    const lasDos = [[una.id], [otraIgual.id]].sort();
    expect(nombradas(await frenado(documento)).sort()).toEqual(lasDos);
    await cargadaEn(otraIgual, "2027-09-10T12:00:05-03:00");
    expect(nombradas(await frenado(documento)).sort()).toEqual(lasDos);
    const auditadas = (await auditadoAlConfirmar(documento)) as { id: string }[];
    expect(auditadas.map((t) => [t.id]).sort()).toEqual(lasDos);
  });

  it("REQ-SUC-014: si el documento tapó una y lleva su gemela, se nombra la gemela y no la tapada, tampoco otra cargada después", async () => {
    const texto = otroTexto();
    const [tapada, suGemela] = [await medidaDe(suceso.id, texto), await medidaDe(suceso.id, texto)];
    const documento = await emitirEnUrquiza(marca(tapada, { texto }), enClaro(suGemela, { texto }));
    expect(veces(await textosDe(documento), texto)).toBe(1);
    const posterior = await medidaDe(suceso.id, texto);
    await reservar(texto, suGemela, posterior);
    // Ese documento decidió por su id que la gemela saliera.
    expect(nombradas(await frenado(documento))).toEqual([[suGemela.id]]);
    expect(await auditadoAlConfirmar(documento)).toEqual([deLaAuditoria(suGemela)]);
  });
});

describe("el fundamento de la validación de un envío", () => {
  const ACUSE = { tipo: "application/pdf", contenido: Buffer.from("%PDF-1.7\nacuse").toString("base64") };
  const jefe: Usuario = { ...P, id: "u-cop-jefe", cargos: [{ cargo: "jefe_up", linea: "belgrano" }] };
  /** El envío de un parte, mandado a la mañana siguiente (`dia`) y cargado tarde: queda a validar. */
  async function tardio(periodo = "2027-09-08", dia = "2027-09-09"): Promise<{ id: string }> {
    entorno.dependencias.reloj = relojFijo(`${dia}T09:00:00-03:00`);
    const parte = { tipo: "parte_diario", linea: "belgrano", periodo, corte: `${dia}T08:00:00-03:00` };
    const emitido: Documento = await ok(P, "POST", DOCUMENTOS, parte, 201);
    entorno.dependencias.reloj = relojFijo(HOY);
    const tarde = await registrar(P, emitido, { enviadoEn: `${dia}T09:30:00-03:00`, archivo: ACUSE });
    expect(tarde.json(), tarde.body).toMatchObject({ aValidar: true });
    return tarde.json();
  }
  const validarEl = (envioId: string, cuerpo: { fundamento: string; rechazoAnteriorId?: string }) =>
    entorno.pedir(jefe, "POST", `/sucesos/envios-a-la-cnrt/${envioId}/validacion`, { decision: "aprobada", ...cuerpo });

  it("REQ-SUC-014: sobre un envío que ya no se puede decidir, el fundamento con un texto reservado da el mismo error que cualquier otro: no sirve para probar textos", async () => {
    const { id } = await tardio("2027-09-07", "2027-09-08");
    const neutro = "El acuse es del mismo día y coincide con la hora declarada";
    const conElTexto = `El acuse es del mismo día. Quedó pendiente: ${TEXTO}.`;
    const elMismoError = async (codigo: string, mas: { rechazoAnteriorId?: string } = {}) => {
      const antes = await guardado();
      const [deReservado, deNeutro] = [
        esElProblema(await validarEl(id, { fundamento: conElTexto, ...mas }), 409, codigo),
        esElProblema(await validarEl(id, { fundamento: neutro, ...mas }), 409, codigo),
      ];
      expect([deReservado.detail, deReservado.errores]).toEqual([deNeutro.detail, deNeutro.errores]);
      expect(await guardado()).toEqual(antes);
    };
    // Se puede validar, pero con un rechazo anterior que no es: tampoco se decide nada.
    await elMismoError("rechazo-anterior-distinto", { rechazoAnteriorId: `vec_${randomUUID()}` });
    const valida = await validarEl(id, { fundamento: neutro });
    expect(valida.statusCode, valida.body).toBe(201);
    await elMismoError("envio-ya-validado");
    const anulacion = {
      causa: "rebotado",
      motivo: "El correo rebotó y se volvió a mandar",
      validacionId: valida.json().validacion.id,
    };
    await ok(P, "POST", `/sucesos/envios-a-la-cnrt/${id}/anulacion`, anulacion, 201);
    await elMismoError("envio-anulado");
  });

  it("REQ-SUC-014: lo lee la CNRT: con un texto reservado a mano entero, aunque lo haya reservado otra empresa, 422 sin repetirlo", async () => {
    const tarde = await tardio();
    const validar = (fundamento: string) => validarEl(tarde.id, { fundamento });

    const antes = await guardado();
    for (const dicho of [TEXTO, "AVISAR  A TEODORO QUIROS, EL DUEÑO DEL CAMPO"]) {
      const r = await validar(`El acuse es del mismo día. Quedó pendiente: ${dicho}.`);
      const { errores } = esElProblema(r, 422, "datos-reservados");
      expect(errores).toEqual([{ campo: "fundamento", mensaje: expect.stringContaining("reservó a mano") }]);
      expect(r.body).not.toMatch(/quir[oó]s/i);
    }
    expect(await guardado()).toEqual(antes);

    // Una reserva que se confirma mientras tanto también cuenta.
    const marcas = [...reservadas(), marca(delEnvio, { texto: DEL_ENVIO }), marca(comun, { texto: COMUN })];
    const [reserva, aLaVez] = await enFila(
      ["sucesos.reservas-a-mano"],
      [() => pedirEmision(A, marcas), () => validar(`El acuse es del mismo día. ${COMUN}.`)],
    );
    expect(reserva?.statusCode, reserva?.body).toBe(201);
    esElProblema(aLaVez, 422, "datos-reservados");
    const valida = await validar("El acuse es del mismo día y coincide con la hora declarada");
    expect(valida.statusCode, valida.body).toBe(201);
  });
});
