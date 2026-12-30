// Reservar a mano una causa o una medida al emitir el registro semestral (T1-494; REQ-SUC-014; técnico 8.4.1; Ley 25.326,
// arts. 4 y 10), por la API, atendida con `crm_app` (ADR 0011) y contra PostgreSQL y un almacén reales (ADR 0006).
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearDb, crearPool, exportarEsquemaCompleto, sql } from "@crm/db";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compruebaElCompromiso } from "../dominio/compromisoDeHuellas.ts";
import { type DatosDelRegistroEmitido, registroSemestralDeSucesosV1 } from "../dominio/plantillasALaCnrt.ts";
import {
  CNRT,
  concesionarioDe,
  type Entorno,
  operadorDe,
  prepararEntorno,
  subcontratistaDe,
} from "../entorno.test-utils.ts";

const CARGA = "2027-09-01T12:00:00-03:00";
const HOY = "2027-09-10T12:00:00-03:00";
const DOCUMENTOS = "/sucesos/documentos-a-la-cnrt";
const TODO = { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;
const A: Usuario = { ...concesionarioDe("emp-rma"), alcance: TODO };
const A_RESERVADOS: Usuario = { ...A, id: "u-rma-res", roles: ["concesionario", "datos_reservados"] };
const EXTERNOS: [string, Usuario][] = [
  ["la CNRT", CNRT],
  ["un subcontratista", { ...subcontratistaDe(A.empresa, []), alcance: TODO }],
  ["un operador", { ...operadorDe(A.empresa), alcance: TODO }],
];
/** Personas que no están cargadas en el suceso: el filtro no las reconoce. */
const CAUSA = "La vecina Ramona Nómbrez dejó abierta la tranquera";
const OTRA_CAUSA = "Riel fisurado";
const MEDIDA = "Avisar a Teodoro Quirós, el dueño del campo";
const OTRA_MEDIDA = "Reponer la señal";
const MOTIVO = "Nombra a la vecina Nómbrez, que no participó del hecho";
const MOTIVO_DE_LA_MEDIDA = "El dueño del campo, Quirós, es ajeno al suceso";
const A_MANO = "[reservado] a mano";
const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");
const OCULTOS = [
  MOTIVO,
  MOTIVO_DE_LA_MEDIDA,
  "Nómbrez",
  "Quirós",
  ...[MOTIVO, MOTIVO_DE_LA_MEDIDA, CAUSA, MEDIDA].map(sha256),
];

type Marca = { campo: string; id: string; version: number; texto: string; motivo?: string; enClaro?: boolean };
type Documento = { id: string; huella: string; nuevo: boolean; textosReservados: unknown };
type Texto = { id: string; version: number };
type Exportacion = {
  manifiesto: { excluidos: { tablas: string[] } };
  archivos: { archivo: string; contenido: string }[];
};

let entorno: Entorno;
let suceso: { id: string; numero: string };
let informe: Texto;
let medida: Texto;
let otraMedida: Texto;
let sinCumplir: Texto;
let sinFirmar: Texto;
let sucesoSinFirmar: { id: string; numero: string };
let deOtraLinea: Texto;

async function ok(usuario: Usuario, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown, estado = 200) {
  const r = await entorno.pedir(usuario, metodo, url, cuerpo);
  expect(r.statusCode, r.body.slice(0, 500)).toBe(estado);
  return r.json();
}

const alta = (linea: string, ramal: string) =>
  ok(
    A,
    "POST",
    "/sucesos",
    {
      linea,
      ramal,
      km: 210.5,
      horaSuceso: "2027-05-10T10:00:00-03:00",
      horaConocimiento: "2027-05-10T10:10:00-03:00",
      clase: "accidente",
      categoria: "descarrilamiento",
      subtipo: "falla_tecnica",
      gravedad: "accidente_leve",
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
      conTerceros: false,
      interrumpe: false,
    },
    201,
  );

async function medidaDe(sucesoId: string, descripcion: string, cumplida = true, origen = "cnrt"): Promise<Texto> {
  const cuerpo = { origen, descripcion, responsable: "Vía y Obras", vence: "2027-09-30" };
  const creada = await ok(A, "POST", `/sucesos/${sucesoId}/medidas`, cuerpo, 201);
  if (!cumplida) return creada;
  const contenido = Buffer.from(`%PDF-1.7\n${randomUUID()}`).toString("base64");
  const archivo = { archivo: { tipo: "application/pdf", contenido }, capturadaEn: "2027-07-02T09:00:00-03:00" };
  await ok(A, "POST", `/sucesos/medidas/${creada.id}/evidencias`, archivo, 201);
  return ok(A, "POST", `/sucesos/medidas/${creada.id}/cumplimiento`, {
    cumplidaEn: "2027-07-02T10:00:00-03:00",
    version: creada.version,
  });
}

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo(CARGA), conAlmacen: true, empresaConcesionaria: A.empresa });
  entorno.dependencias.db = entorno.base.dbApp;
  suceso = await alta("belgrano", "c3");
  const datos = { causas: [OTRA_CAUSA, CAUSA], fundamentoSinMedidas: "No hacen falta: ya se cerró la tranquera" };
  const creado = await ok(A, "POST", `/sucesos/${suceso.id}/investigacion`, datos, 201);
  informe = await ok(A, "POST", `/sucesos/investigaciones/${creado.id}/firma`, { version: creado.version });
  medida = await medidaDe(suceso.id, MEDIDA);
  otraMedida = await medidaDe(suceso.id, OTRA_MEDIDA);
  sinCumplir = await medidaDe(suceso.id, "Podar el cerco", false);
  sucesoSinFirmar = await alta("belgrano", "c3");
  sinFirmar = await ok(A, "POST", `/sucesos/${sucesoSinFirmar.id}/investigacion`, { causas: [CAUSA] }, 201);
  deOtraLinea = await medidaDe((await alta("san-martin", "sm1")).id, MEDIDA);
  // La base pone la hora de carga con su reloj, que puede ser posterior al corte.
  await sql`update sucesos.sucesos set registrado_en = ${CARGA}`.execute(entorno.db);
  entorno.dependencias.reloj = relojFijo(HOY);
}, 120_000);
afterAll(() => entorno?.cerrar());

const laCausa = (cambios: Partial<Marca> = {}): Marca => ({
  campo: "causas",
  id: informe.id,
  version: informe.version,
  texto: CAUSA,
  motivo: MOTIVO,
  ...cambios,
});
const laMedida = (cambios: Partial<Marca> = {}): Marca => ({
  campo: "medidas",
  id: medida.id,
  version: medida.version,
  texto: MEDIDA,
  motivo: MOTIVO_DE_LA_MEDIDA,
  ...cambios,
});

// Con su empresa, la que registra envíos. Lo que reserva una vale para todas (T1-559): su primer documento se emite antes.
const E: Usuario = { ...A, id: "u-rma-e", empresa: "emp-rma-e" };
let viejo: Documento;

let minuto = 0;
/** Un corte distinto por documento. */
const proximoCorte = () => new Date(Date.parse("2027-09-05T10:00:00-03:00") + minuto++ * 60_000).toISOString();
const pedido = (corte: string, reservas?: Marca[], cambios: Record<string, string> = {}) => ({
  tipo: "registro_semestral",
  linea: "belgrano",
  periodo: "1",
  corte,
  ...cambios,
  ...(reservas ? { reservas } : {}),
});
const emitir = (corte: string, reservas?: Marca[], estado = 201): Promise<Documento> =>
  ok(A, "POST", DOCUMENTOS, pedido(corte, reservas), estado);
async function rechaza(cuerpo: unknown, estado: number, codigo: string) {
  const r = await entorno.pedir(A, "POST", DOCUMENTOS, cuerpo);
  expect(r.statusCode, r.body).toBe(estado);
  expect(r.json().codigo).toBe(codigo);
  // Ni el texto ni el motivo vuelven en el error.
  for (const oculto of OCULTOS) expect(r.body).not.toContain(oculto);
  return r.json() as { detail: string; errores?: { campo: string; mensaje: string }[] };
}
const datosDe = async (id: string): Promise<DatosDelRegistroEmitido> => {
  const { rows } = await sql<{ datos: string }>`select datos from informes.emitidos where id = ${id}`.execute(
    entorno.db,
  );
  return JSON.parse(rows[0]?.datos ?? "null");
};
/** Las causas y las medidas del suceso como salen en el documento. */
const textosDe = async (id: string) => {
  const fila = (await datosDe(id)).filas.find((f) => f.numero === suceso.numero);
  return { causas: fila?.causas, medidas: fila?.medidas.map((m) => m.descripcion).sort() };
};
const enviar = (d: Documento) =>
  ok(
    A,
    "POST",
    `${DOCUMENTOS}/${d.id}/envios`,
    {
      huella: d.huella,
      enviadoEn: HOY,
      canal: "correo_electronico",
      destinatario: "registros@cnrt.example",
      constancia: "Message-ID 1@concesionaria.example",
    },
    201,
  );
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
const reservasDe = async (documentoId: string) =>
  (
    await sql<Record<string, unknown>>`
      select r.campo, r.suceso_id, r.medida_id, r.informe_id, r.version_del_texto, r.huella_del_texto, r.en_claro,
        r.reservado_por, r.reservado_en, t.tipo, t.recurso, t.texto as motivo, t.registrado_por,
        t.conservar_hasta = r.conservar_hasta as misma_conservacion
      from sucesos.reservas_a_mano r join sucesos.textos_de_la_auditoria t on t.id = r.motivo_id
      where r.documento_id = ${documentoId} order by r.orden`.execute(entorno.db)
  ).rows;
const cuantos = async () =>
  (
    await sql`select (select count(*)::int from sucesos.documentos_a_la_cnrt) as documentos,
      (select count(*)::int from sucesos.reservas_a_mano) as reservas,
      (select count(*)::int from sucesos.textos_de_la_auditoria) as textos,
      (select count(*)::int from sucesos.huellas_de_la_auditoria) as huellas`.execute(entorno.db)
  ).rows[0];
type Auditado = Record<string, unknown> & { huellasGuardadas: { id: string; compromiso: string } };
const auditoriaDe = async (id: string) => {
  const { rows } = await sql<{ despues: Auditado }>`select despues from auditoria.registro
    where recurso = ${`sucesos.documento-a-la-cnrt/${id}`} and accion = 'emitir'`.execute(entorno.db);
  expect(rows).toHaveLength(1);
  return (rows[0] as { despues: Auditado }).despues;
};

let documento: Documento;
let corteDelDocumento: string;
beforeAll(async () => {
  viejo = await ok(E, "POST", DOCUMENTOS, pedido(proximoCorte()), 201);
  corteDelDocumento = proximoCorte();
  documento = await emitir(corteDelDocumento, [laCausa(), laMedida()]);
});

it("REQ-SUC-014: la API de estos tests atiende como crm_app", async () => {
  const { rows } = await sql`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

describe("el documento con textos reservados a mano", () => {
  it("REQ-SUC-014: la causa y la medida marcadas salen enteras «[reservado] a mano», las demás en claro, y la respuesta dice cuáles", async () => {
    expect(await textosDe(documento.id)).toEqual({
      causas: [OTRA_CAUSA, A_MANO],
      medidas: [OTRA_MEDIDA, A_MANO].sort(),
    });
    expect(documento.textosReservados).toEqual([
      { numero: suceso.numero, campo: "causas", aMano: true },
      { numero: suceso.numero, campo: "medidas", aMano: true },
    ]);
    // Es lo que lleva el PDF: la plantilla presenta esos datos.
    const contexto = { corte: new Date(corteDelDocumento) } as Parameters<
      typeof registroSemestralDeSucesosV1.componer
    >[1];
    const presentado = JSON.stringify(registroSemestralDeSucesosV1.componer(await datosDe(documento.id), contexto));
    expect(presentado).toContain(`${OTRA_CAUSA}\\n${A_MANO}`);
    expect(presentado).toContain(`${A_MANO} (cumplida`);
    for (const oculto of OCULTOS) expect(presentado).not.toContain(oculto);
  });

  it("REQ-SUC-014: el PDF se vuelve a generar igual, y el texto original no cambia", async () => {
    expect(await ok(A, "GET", `${DOCUMENTOS}/${documento.id}/verificacion`)).toMatchObject({
      coincide: true,
      huellaRegenerada: documento.huella,
    });
    const leido = await ok(A, "GET", `/sucesos/${suceso.id}/investigacion`);
    expect(leido).toMatchObject({ causas: [OTRA_CAUSA, CAUSA], version: informe.version });
    expect(await ok(A, "GET", `/sucesos/medidas/${medida.id}`)).toMatchObject({
      descripcion: MEDIDA,
      version: medida.version,
    });
  });

  it("REQ-SUC-014: queda guardado qué texto se reservó, quién, cuándo y por qué, con la conservación del documento", async () => {
    const comun = {
      suceso_id: suceso.id,
      en_claro: false,
      reservado_por: `usuario:${A.id}`,
      reservado_en: new Date(HOY),
      tipo: "motivo_de_reserva",
      recurso: `sucesos.documento-a-la-cnrt/${documento.id}`,
      registrado_por: `usuario:${A.id}`,
      misma_conservacion: true,
    };
    expect(await reservasDe(documento.id)).toEqual([
      {
        ...comun,
        campo: "causas",
        medida_id: null,
        informe_id: informe.id,
        version_del_texto: informe.version,
        huella_del_texto: sha256(CAUSA),
        motivo: MOTIVO,
      },
      {
        ...comun,
        campo: "medidas",
        medida_id: medida.id,
        informe_id: null,
        version_del_texto: medida.version,
        huella_del_texto: sha256(MEDIDA),
        motivo: MOTIVO_DE_LA_MEDIDA,
      },
    ]);
  });

  it("REQ-SUC-014: la auditoría dice qué se reservó y lleva la referencia y el compromiso del motivo, nunca el motivo, el texto ni su huella; el evento, nada", async () => {
    const auditado = await auditoriaDe(documento.id);
    expect(auditado).toMatchObject({
      textosReservados: 2,
      reservasAMano: [
        { campo: "causas", id: informe.id, version: informe.version, enClaro: false, motivo: "[reservado]" },
        { campo: "medidas", id: medida.id, version: medida.version, enClaro: false, motivo: "[reservado]" },
      ],
    });
    expect(await entorno.textosGuardados(auditado)).toEqual({
      "reservasAMano.0.motivo": MOTIVO,
      "reservasAMano.1.motivo": MOTIVO_DE_LA_MEDIDA,
    });
    const { id, compromiso } = auditado.huellasGuardadas;
    const { rows } = await sql<{ sal: string; huellas: Record<string, string> }>`
      select sal, huellas from sucesos.huellas_de_la_auditoria where id = ${id}`.execute(entorno.db);
    const [guardada] = rows;
    if (!guardada) throw new Error("La auditoría nombra una fila de huellas que no existe");
    expect(guardada.huellas).toEqual({
      datos: expect.stringMatching(/^[0-9a-f]{64}$/),
      "reservasAMano.0.motivo": sha256(MOTIVO),
      "reservasAMano.1.motivo": sha256(MOTIVO_DE_LA_MEDIDA),
    });
    expect(compruebaElCompromiso(guardada, compromiso)).toBe(true);

    const eventos = await entorno.eventos("sucesos.documento-para-la-cnrt-emitido", "documentoId", documento.id);
    expect(eventos).toHaveLength(1);
    expect(Object.keys(eventos[0] ?? {}).sort()).toEqual(
      [
        ...["corte", "documento", "documentoId", "emitidoEn", "empresaId", "huella", "linea", "periodo"],
        ...["plantilla", "sucesos", "version"],
      ].sort(),
    );
    const { rows: rastros } = await sql<{ fila: string }>`
      select row_to_json(r)::text as fila from auditoria.registro r
      union all select row_to_json(o)::text from eventos.outbox o`.execute(entorno.db);
    const todo = rastros.map((r) => r.fila).join("\n");
    for (const oculto of [...OCULTOS, guardada.sal]) expect(todo).not.toContain(oculto);
  });

  it("REQ-SUC-014: con la credencial de la aplicación, la reserva y su motivo no se cambian, no se borran ni se vacían", async () => {
    const reservas = sql.table("sucesos.reservas_a_mano");
    const textos = sql.table("sucesos.textos_de_la_auditoria");
    for (const cambio of [
      sql`update ${reservas} set en_claro = true`,
      sql`update ${reservas} set conservar_hasta = '2099-12-31'`,
      sql`delete from ${reservas}`,
      sql`truncate ${reservas}`,
      sql`update ${textos} set texto = 'otro' where tipo = 'motivo_de_reserva'`,
      sql`delete from ${textos} where tipo = 'motivo_de_reserva'`,
    ]) {
      await expect(cambio.execute(entorno.base.dbApp)).rejects.toMatchObject({ code: "42501" });
    }
  });
});

describe("las rutas que leen el texto original", () => {
  type Leida = { id: string; descripcion: string };
  type Informe = { id: string; causas: string[]; huella: string | null; cronograma: Leida[] };
  type Fila = { sucesoId: string; causasPresuntas: string[] | null; medidasAdoptadas: Leida[] };
  const RESERVADO = "[reservado]";
  const corte = encodeURIComponent(HOY);

  const deLaFila = (f: Fila | undefined) => ({
    causas: f?.causasPresuntas,
    medidas: f?.medidasAdoptadas.map((m) => m.descripcion).sort(),
  });
  const delInforme = (i: Informe | undefined) => ({ causas: i?.causas, conHuella: i?.huella !== null });
  /** Lo que muestra cada ruta de las causas y las medidas del suceso. */
  const RUTAS: [string, () => string, (cuerpo: never) => unknown][] = [
    [
      "GET /sucesos/registro-semestral",
      () => `/sucesos/registro-semestral?semestre=1&linea=belgrano&corte=${corte}`,
      ({ filas }: { filas: Fila[] }) => deLaFila(filas.find((f) => f.sucesoId === suceso.id)),
    ],
    [
      "GET /sucesos/:id/registro-semestral",
      () => `/sucesos/${suceso.id}/registro-semestral?corte=${corte}`,
      ({ fila }: { fila: Fila }) => deLaFila(fila),
    ],
    ["GET /sucesos/:id/investigacion", () => `/sucesos/${suceso.id}/investigacion`, delInforme],
    ["GET /sucesos/investigaciones/:id", () => `/sucesos/investigaciones/${informe.id}`, delInforme],
    [
      "GET /sucesos/investigaciones",
      () => "/sucesos/investigaciones",
      ({ informes }: { informes: Informe[] }) => delInforme(informes.find((i) => i.id === informe.id)),
    ],
    [
      "GET /sucesos/:id/medidas",
      () => `/sucesos/${suceso.id}/medidas`,
      ({ medidas }: { medidas: Leida[] }) => ({ medida: medidas.find((m) => m.id === medida.id)?.descripcion }),
    ],
    [
      "GET /sucesos/medidas/:id",
      () => `/sucesos/medidas/${medida.id}`,
      ({ descripcion }: Leida) => ({ medida: descripcion }),
    ],
    [
      "GET /sucesos/medidas",
      () => "/sucesos/medidas?linea=belgrano",
      ({ medidas }: { medidas: Leida[] }) => ({ medida: medidas.find((m) => m.id === medida.id)?.descripcion }),
    ],
  ];
  const visto = async (quien: Usuario, [, url, leer]: (typeof RUTAS)[number]) => {
    const cuerpo = await ok(quien, "GET", url());
    return { leido: leer(cuerpo as never), cuerpo: JSON.stringify(cuerpo) };
  };
  const loQueEspera = (nombre: string, causa: string, descripcion: string) => {
    const causas = [OTRA_CAUSA, causa];
    if (nombre.includes("registro-semestral")) return { causas, medidas: [OTRA_MEDIDA, descripcion].sort() };
    // La huella del informe firmado se arma con sus textos: con uno reservado, tampoco sale.
    return nombre.includes("investigacion") ? { causas, conHuella: causa === CAUSA } : { medida: descripcion };
  };

  it.each(RUTAS)(
    "REQ-SUC-014: %s da «[reservado]» en lo reservado a mano a quien no es del concesionario, y lo demás en claro",
    async (...ruta) => {
      const [nombre] = ruta;
      for (const [quien, usuario] of EXTERNOS) {
        const { leido, cuerpo } = await visto(usuario, ruta);
        expect(leido, quien).toEqual(loQueEspera(nombre, RESERVADO, RESERVADO));
        expect(cuerpo, quien).not.toContain("Quirós");
        // La misma causa en el informe de otro suceso no se reservó: la marca es de un texto, no de lo que dice.
        const otros = nombre === "GET /sucesos/investigaciones" ? cuerpo.split(CAUSA).length - 1 : 0;
        expect(cuerpo.split("Nómbrez").length - 1, quien).toBe(otros);
      }
    },
  );

  it.each(RUTAS)(
    "REQ-SUC-014: %s sigue dando el texto original al concesionario, con el rol de datos reservados o sin él",
    async (...ruta) => {
      for (const usuario of [A, A_RESERVADOS]) {
        expect((await visto(usuario, ruta)).leido, usuario.id).toEqual(loQueEspera(ruta[0], CAUSA, MEDIDA));
      }
    },
  );

  it("REQ-SUC-014: la huella del registro que ve la CNRT es la de lo que ve: no sirve para probar el texto reservado", async () => {
    const url = `/sucesos/registro-semestral?semestre=1&corte=${corte}`;
    const { remision: _, huella, ...contenido } = await ok(CNRT, "GET", url);
    expect(huella).toBe(sha256(JSON.stringify(contenido)));
    expect(huella).not.toBe((await ok(A, "GET", url)).huella);
  });

  it("REQ-SUC-014: si después vuelve a salir en claro, las rutas también lo muestran, y si se reserva otra vez lo tapan", async () => {
    const deLaMedida = RUTAS.find(([nombre]) => nombre === "GET /sucesos/medidas/:id") as (typeof RUTAS)[number];
    await emitir(proximoCorte(), [laCausa(), laMedida({ enClaro: true })]);
    expect((await visto(CNRT, deLaMedida)).leido).toEqual({ medida: MEDIDA });
    await emitir(proximoCorte(), [laCausa(), laMedida()]);
    expect((await visto(CNRT, deLaMedida)).leido).toEqual({ medida: RESERVADO });
  });

  it("REQ-SUC-014: lo que devuelve una escritura tampoco lo muestra, y guarda el original", async () => {
    const DEL_CRONOGRAMA = "Pedirle la llave a Teodoro Quirós";
    const operador = (EXTERNOS[2] as [string, Usuario])[1];
    const nueva = await medidaDe(sucesoSinFirmar.id, DEL_CRONOGRAMA, true, "investigacion");
    const marca = { id: nueva.id, version: nueva.version, texto: DEL_CRONOGRAMA };
    await emitir(proximoCorte(), [laCausa(), laMedida(), laMedida(marca)]);

    const editado: Informe & Texto = await ok(operador, "PATCH", `/sucesos/investigaciones/${sinFirmar.id}`, {
      conclusiones: "Falta el informe de Vía y Obras",
      version: sinFirmar.version,
    });
    expect(editado.cronograma.map((m) => m.descripcion)).toEqual([RESERVADO]);
    const verificada: Leida & Texto = await ok(operador, "POST", `/sucesos/medidas/${nueva.id}/verificacion`, {
      verificadaEn: "2027-07-20T10:00:00-03:00",
      evaluacionDeEficacia: "No volvió a pasar",
      version: nueva.version,
    });
    expect(verificada.descripcion).toBe(RESERVADO);
    expect((await ok(A, "GET", `/sucesos/medidas/${nueva.id}`)).descripcion).toBe(DEL_CRONOGRAMA);

    // Queda como estaba para los tests que siguen.
    const enClaro = laMedida({ ...marca, version: verificada.version, enClaro: true });
    await emitir(proximoCorte(), [laCausa(), laMedida(), enClaro]);
  });
});

describe("una marca que no vale", () => {
  it("REQ-SUC-014: sin motivo, corto, con un carácter que la base no admite, o repetida: 422 y no se guarda nada", async () => {
    const antes = await cuantos();
    for (const [reservas, campo, mensaje] of [
      [[laCausa(), { ...laMedida(), motivo: undefined }], "reservas.1.motivo", /al menos 20 caracteres/],
      [[laCausa({ motivo: `  corto${" ".repeat(30)}` })], "reservas.0.motivo", /al menos 20 caracteres/],
      [[laCausa({ motivo: "Nombra a una vecina\u0000 ajena al hecho" })], "reservas.0.motivo", /no se puede guardar/],
      [[laCausa({ motivo: "Nombra a una vecina\ud800 ajena al hecho" })], "reservas.0.motivo", /no se puede guardar/],
      [[laCausa(), laCausa({ motivo: "Otro motivo, igual de largo" })], "reservas.1", /repetido/],
    ] as [Marca[], string, RegExp][]) {
      const { errores } = await rechaza(pedido(proximoCorte(), reservas), 422, "reserva-invalida");
      expect(errores).toEqual([{ campo, mensaje: expect.stringMatching(mensaje) }]);
    }
    expect(await cuantos()).toEqual(antes);
  });

  it("REQ-SUC-014: sobre un texto que no entra en ese documento: 422 que lo explica", async () => {
    const antes = await cuantos();
    for (const mala of [
      // Todavía no salen: la medida sin cumplir y la causa de un informe sin firmar.
      laMedida({ id: sinCumplir.id, version: sinCumplir.version, texto: "Podar el cerco" }),
      laCausa({ id: sinFirmar.id, version: sinFirmar.version }),
      laMedida({ id: deOtraLinea.id, version: deOtraLinea.version }),
      laMedida({ id: `med_${randomUUID()}` }),
      // El campo no es el del id.
      laMedida({ campo: "causas" }),
      // Con la versión vigente, un texto que no es de ese informe o de esa medida.
      laCausa({ texto: "Otra cosa" }),
      laMedida({ texto: OTRA_MEDIDA }),
    ]) {
      const { errores } = await rechaza(pedido(proximoCorte(), [mala]), 422, "reserva-invalida");
      expect(errores).toEqual([{ campo: "reservas.0", mensaje: expect.stringMatching(/no (sale|está) en/) }]);
    }
    expect(await cuantos()).toEqual(antes);
  });

  it("REQ-SUC-014: el parte diario no lleva causas ni medidas: una marca se rechaza con 422", async () => {
    const parte = pedido(HOY, [laCausa()], { tipo: "parte_diario", periodo: "2027-09-09" });
    const { errores } = await rechaza(parte, 422, "reserva-invalida");
    expect(errores).toEqual([{ campo: "reservas", mensaje: expect.stringContaining("parte diario") }]);
    await ok(A, "POST", DOCUMENTOS, { ...parte, reservas: [] }, 201);
  });

  it("REQ-SUC-014: si la causa o la medida cambió después de leerla, 409 y no se emite", async () => {
    const antes = await cuantos();
    for (const vieja of [laCausa({ version: informe.version - 1 }), laMedida({ version: medida.version - 1 })]) {
      const { detail } = await rechaza(pedido(proximoCorte(), [vieja]), 409, "texto-cambiado");
      expect(detail).toContain(suceso.numero);
    }
    expect(await cuantos()).toEqual(antes);
  });

  it("REQ-SUC-014: quien no puede emitir recibe lo mismo con marcas o sin ellas", async () => {
    for (const [, externo] of EXTERNOS) {
      const r = await entorno.pedir(externo, "POST", DOCUMENTOS, pedido(proximoCorte(), [laCausa({ version: 1 })]));
      expect(r.statusCode).toBe(403);
    }
  });
});

describe("emitir de nuevo", () => {
  it("REQ-SUC-014: el mismo corte con las mismas marcas, en cualquier orden, o sin ninguna devuelve el ya emitido", async () => {
    const antes = await cuantos();
    for (const reservas of [[laMedida(), laCausa()], undefined, []]) {
      expect(await emitir(corteDelDocumento, reservas, 200)).toMatchObject({
        id: documento.id,
        nuevo: false,
        textosReservados: documento.textosReservados,
      });
    }
    expect(await cuantos()).toEqual(antes);
  });

  it("REQ-SUC-014: el mismo corte con otras marcas no pasa por el ya emitido: 409 que pide otro corte", async () => {
    const deMas = { id: otraMedida.id, version: otraMedida.version, texto: OTRA_MEDIDA };
    for (const reservas of [
      [laCausa()],
      [laCausa(), laMedida(), laMedida(deMas)],
      [laCausa(), laMedida({ enClaro: true })],
    ]) {
      const { detail } = await rechaza(pedido(corteDelDocumento, reservas), 409, "ya-emitido-con-otras-reservas");
      expect(detail).toContain("otro corte");
    }
  });

  it("REQ-SUC-014: con otro corte, lo reservado antes no sale en claro sin que alguien lo decida: 409 que dice qué falta", async () => {
    const antes = await cuantos();
    for (const [reservas, faltan] of [
      [undefined, [informe.id, medida.id]],
      [[laCausa()], [medida.id]],
    ] as const) {
      const corte = proximoCorte();
      const { errores } = await rechaza(pedido(corte, reservas && [...reservas]), 409, "reserva-anterior-sin-decidir");
      expect(errores?.map((e) => e.mensaje)).toEqual(faltan.map((id) => expect.stringContaining(id)));
      for (const { mensaje } of errores ?? []) expect(mensaje).toContain(suceso.numero);
    }
    expect(await cuantos()).toEqual(antes);
  });

  it("REQ-SUC-014: marcado otra vez sale reservado; con `enClaro` y su motivo vuelve a salir, y vale para los que siguen", async () => {
    const otraVez = await emitir(proximoCorte(), [laCausa(), laMedida()]);
    expect((await textosDe(otraVez.id)).causas).toEqual([OTRA_CAUSA, A_MANO]);

    const porQue = "Quirós pidió por escrito que figure su nombre";
    const corte = proximoCorte();
    const corregido = await emitir(corte, [laCausa(), laMedida({ enClaro: true, motivo: porQue })]);
    expect(await textosDe(corregido.id)).toEqual({
      causas: [OTRA_CAUSA, A_MANO],
      medidas: [MEDIDA, OTRA_MEDIDA].sort(),
    });
    expect(corregido.textosReservados).toEqual([{ numero: suceso.numero, campo: "causas", aMano: true }]);
    expect((await reservasDe(corregido.id)).map((r) => [r.campo, r.en_claro, r.motivo])).toEqual([
      ["causas", false, MOTIVO],
      ["medidas", true, porQue],
    ]);
    expect(await emitir(corte, [laCausa(), laMedida({ enClaro: true, motivo: porQue })], 200)).toMatchObject({
      id: corregido.id,
    });

    // La causa sigue reservada; de la medida ya se decidió.
    const { errores } = await rechaza(pedido(proximoCorte()), 409, "reserva-anterior-sin-decidir");
    expect(errores?.map((e) => e.mensaje)).toEqual([expect.stringContaining(informe.id)]);
    const siguiente = await emitir(proximoCorte(), [laCausa()]);
    expect((await textosDe(siguiente.id)).medidas).toEqual([MEDIDA, OTRA_MEDIDA].sort());
    // El primero no cambió.
    expect((await textosDe(documento.id)).medidas).toEqual([OTRA_MEDIDA, A_MANO].sort());
  });

  it("REQ-SUC-014: `enClaro` sobre un texto que no está reservado a mano se rechaza con 422", async () => {
    const otra = laMedida({ id: otraMedida.id, version: otraMedida.version, texto: OTRA_MEDIDA, enClaro: true });
    const { errores } = await rechaza(pedido(proximoCorte(), [laCausa(), otra]), 422, "reserva-invalida");
    expect(errores).toEqual([{ campo: "reservas.1", mensaje: expect.stringContaining("no está reservado a mano") }]);
  });

  it("REQ-SUC-014: dos emisiones a la vez del mismo corte, con marcas distintas: una sola vale y la otra recibe 409", async () => {
    const corte = proximoCorte();
    const conMarca = laMedida({ id: otraMedida.id, version: otraMedida.version, texto: OTRA_MEDIDA });
    const respuestas = await Promise.all(
      [[laCausa()], [laCausa(), conMarca]].map((reservas) =>
        entorno.pedir(A, "POST", DOCUMENTOS, pedido(corte, reservas)),
      ),
    );
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409]);
    const { rows } = await sql`select id from sucesos.documentos_a_la_cnrt where corte = ${corte}`.execute(entorno.db);
    expect(rows).toHaveLength(1);
    // Si ganó la que marcaba la otra medida, vuelve a salir: los tests que siguen no dependen de cuál ganó.
    if (respuestas[1]?.statusCode === 201) await emitir(proximoCorte(), [laCausa(), { ...conMarca, enClaro: true }]);
  });

  it("REQ-SUC-014: una reserva que se confirma mientras se arma otro corte también lo frena", async () => {
    // Otra empresa, con lo único que sigue reservado: lee los textos, genera el PDF y espera el turno del período.
    const B: Usuario = { ...A, id: "u-rma-b", empresa: "emp-rma-b" };
    const clave = `sucesos.a-la-cnrt:${JSON.stringify([B.empresa, "belgrano", "registro_semestral", "1"])}`;
    const ids = { documento: `inf_${randomUUID()}`, motivo: `tau_${randomUUID()}`, reserva: `rma_${randomUUID()}` };
    let emision: ReturnType<Entorno["pedir"]> | undefined;
    await entorno.db.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${clave}, 0))`.execute(trx);
      emision = entorno.pedir(B, "POST", DOCUMENTOS, pedido(proximoCorte(), [laCausa()]));
      await expect
        .poll(
          async () =>
            (
              await sql`select 1 from pg_locks where locktype = 'advisory' and not granted
                and database = (select oid from pg_database where datname = current_database())`.execute(entorno.db)
            ).rows.length,
          { timeout: 20_000 },
        )
        .toBe(1);
      const copiar = (tabla: string, id: string, cambios: Record<string, unknown>) =>
        sql`insert into ${sql.table(`sucesos.${tabla}`)} overriding system value
          select (jsonb_populate_record(f, ${JSON.stringify(cambios)}::jsonb)).* from ${sql.table(`sucesos.${tabla}`)} f
          where f.id = ${id}`.execute(trx);
      const { rows } = await sql<{ id: string; motivo_id: string }>`select id, motivo_id from sucesos.reservas_a_mano
        where documento_id = ${documento.id} and campo = 'medidas'`.execute(trx);
      const [reserva] = rows;
      if (!reserva) throw new Error("Falta la reserva que se copia");
      await copiar("documentos_a_la_cnrt", documento.id, { id: ids.documento, empresa_id: B.empresa });
      await copiar("textos_de_la_auditoria", reserva.motivo_id, { id: ids.motivo });
      const { rows: ordenes } = await sql<{ orden: string }>`
        select nextval(pg_get_serial_sequence('sucesos.reservas_a_mano', 'orden')) as orden`.execute(trx);
      const orden = ordenes[0]?.orden;
      await copiar("reservas_a_mano", reserva.id, {
        ...{ id: ids.reserva, orden, documento_id: ids.documento, motivo_id: ids.motivo },
      });
    });
    const r = await emision;
    expect(r?.statusCode, r?.body).toBe(409);
    expect(r?.json().codigo).toBe("reserva-anterior-sin-decidir");
    const { rows } = await sql`select id from sucesos.documentos_a_la_cnrt where empresa_id = ${B.empresa}
      union all select id from informes.emitidos where empresa = ${B.empresa}`.execute(entorno.db);
    expect(rows).toEqual([{ id: ids.documento }]);
  });
});

describe("por dónde sale", () => {
  const TABLA = "reservas_a_mano";
  const general = (quien: Usuario): Promise<Exportacion> => ok(quien, "GET", "/sucesos/exportacion?formato=json");
  const expediente = (quien: Usuario, incluirReservados: boolean): Promise<Exportacion> =>
    ok(quien, "POST", `/sucesos/${suceso.id}/exportacion`, {
      autoridad: "JST",
      motivo: "Nota JST 2027-494",
      formato: "json",
      incluirReservados,
    });
  const filas = (e: Exportacion, tabla: string): Record<string, string>[] =>
    JSON.parse(e.archivos.find((a) => a.archivo === `${tabla}.json`)?.contenido ?? "[]");
  let conEnvio: Documento;
  let sinEnvio: Documento;

  beforeAll(async () => {
    conEnvio = await emitir(proximoCorte(), [laCausa(), laMedida()]);
    await enviar(conEnvio);
    sinEnvio = await emitir(proximoCorte(), [laCausa(), laMedida()]);
  });

  it.each(EXTERNOS)(
    "REQ-SUC-014: %s ve en el detalle, en el listado y en la verificación que se reservó a mano, sin el motivo ni quién",
    async (_quien, externo) => {
      const aMano = [
        { numero: suceso.numero, campo: "causas", aMano: true },
        { numero: suceso.numero, campo: "medidas", aMano: true },
      ];
      const detalle = await ok(externo, "GET", `${DOCUMENTOS}/${conEnvio.id}`);
      expect(detalle).toMatchObject({ textosReservados: aMano, emitidoPor: null });
      const listado = await ok(externo, "GET", `${DOCUMENTOS}?tipo=registro_semestral&linea=belgrano`);
      expect(listado.documentos).toEqual([expect.objectContaining({ id: conEnvio.id, textosReservados: aMano })]);
      const verificacion = await ok(externo, "GET", `${DOCUMENTOS}/${conEnvio.id}/verificacion`);
      expect(verificacion.coincide).toBe(true);
      for (const oculto of [...OCULTOS, `usuario:${A.id}`]) {
        expect(JSON.stringify([detalle, listado, verificacion])).not.toContain(oculto);
      }
      // Contrato 7.6.5.1 (T1-495): el que no se envió no existe para quien no es del concesionario.
      for (const ruta of ["", "/pdf", "/verificacion"]) {
        const r = await entorno.pedir(externo, "GET", `${DOCUMENTOS}/${sinEnvio.id}${ruta}`);
        expect(r.statusCode, ruta).toBe(404);
      }
    },
  );

  it.each(EXTERNOS)(
    "REQ-SUC-014: la exportación del módulo de %s lleva la marca y no la tabla de las reservas, el motivo, quién ni el documento sin envío",
    async (_quien, externo) => {
      const exportacion = await general(externo);
      const [fila, ...otras] = filas(exportacion, "documentos_a_la_cnrt");
      expect(otras).toEqual([]);
      expect(fila?.id).toBe(conEnvio.id);
      expect(JSON.parse(fila?.textos_reservados ?? "")).toEqual([
        { numero: suceso.numero, campo: "causas", aMano: true },
        { numero: suceso.numero, campo: "medidas", aMano: true },
      ]);
      expect(filas(exportacion, "textos_de_la_auditoria")).toEqual([]);
      expect(exportacion.manifiesto.excluidos.tablas).toContain(TABLA);
      const todo = JSON.stringify(exportacion);
      for (const oculto of [...OCULTOS, sinEnvio.id, "motivo_de_reserva"]) expect(todo).not.toContain(oculto);
    },
  );

  it("REQ-SUC-014: la del concesionario, con el rol de datos reservados o sin él, y el expediente, con los reservados o sin ellos, tampoco llevan el motivo", async () => {
    for (const [nombre, exportacion, conTextos] of [
      ["general sin el rol", await general(A), false],
      ["general con el rol", await general(A_RESERVADOS), true],
      ["expediente sin los reservados", await expediente(A_RESERVADOS, false), false],
      ["expediente con los reservados", await expediente(A_RESERVADOS, true), true],
    ] as const) {
      const todo = JSON.stringify(exportacion);
      for (const oculto of [
        MOTIVO,
        MOTIVO_DE_LA_MEDIDA,
        "motivo_de_reserva",
        ...OCULTOS.filter((o) => /^[0-9a-f]{64}$/.test(o)),
      ]) {
        expect(todo, nombre).not.toContain(oculto);
      }
      expect(filas(exportacion, TABLA), nombre).toEqual([]);
      // Los textos originales se siguen leyendo donde ya se leían, con los datos reservados.
      expect(todo.includes(CAUSA), nombre).toBe(conTextos);
      expect(todo.includes(MEDIDA), nombre).toBe(conTextos);
    }
  });

  it("REQ-SUC-014: la exportación final lleva las reservas y su motivo solo con los reservados; sin ellos, la auditoría tampoco los lleva", async () => {
    const lectura = crearPool({ url: entorno.base.urlExportacion });
    const carpeta = await mkdtemp(path.join(tmpdir(), "crm-rma-"));
    try {
      for (const incluirReservados of [false, true]) {
        let todo = "";
        for (const esquema of ["sucesos", "auditoria", "eventos"]) {
          const destino = path.join(carpeta, `${esquema}-${incluirReservados}`);
          const manifiesto = await exportarEsquemaCompleto(crearDb(lectura), { esquema, destino, incluirReservados });
          for (const { archivo } of manifiesto.tablas) todo += await readFile(path.join(destino, archivo), "utf8");
          if (esquema === "sucesos") expect(manifiesto.excluidos.tablas.includes(TABLA)).toBe(!incluirReservados);
        }
        for (const valor of [MOTIVO, MOTIVO_DE_LA_MEDIDA, sha256(MOTIVO), sha256(CAUSA)]) {
          expect(todo.includes(valor)).toBe(incluirReservados);
        }
        expect(todo).toContain("aMano");
      }
    } finally {
      await lectura.end();
      await rm(carpeta, { recursive: true, force: true });
    }
  });
});

describe("registrar el envío de un corte que lleva en claro lo que después se reservó", () => {
  const YA_ENVIADO = "El corte salió por correo antes de advertir que nombra a Nómbrez";
  const emitirE = (reservas?: Marca[]): Promise<Documento> =>
    ok(E, "POST", DOCUMENTOS, pedido(proximoCorte(), reservas), 201);
  let envios = 0;
  const elEnvio = (d: Documento, mas: Record<string, unknown> = {}) => ({
    huella: d.huella,
    enviadoEn: HOY,
    canal: "correo_electronico",
    destinatario: "registros@cnrt.example",
    constancia: `Message-ID e${++envios}@concesionaria.example`,
    ...mas,
  });
  const registrar = (d: Documento, mas?: Record<string, unknown>) =>
    entorno.pedir(E, "POST", `${DOCUMENTOS}/${d.id}/envios`, elEnvio(d, mas));
  async function rechazaElEnvio(d: Documento, mas: Record<string, unknown>, estado: number, codigo: string) {
    const r = await registrar(d, mas);
    expect(r.statusCode, r.body).toBe(estado);
    expect(r.json().codigo).toBe(codigo);
    for (const oculto of [...OCULTOS, YA_ENVIADO]) expect(r.body).not.toContain(oculto);
    return r.json() as { detail: string; errores: { campo: string; mensaje: string }[] };
  }
  const guardado = async () => {
    const { rows } = await sql`select (select count(*)::int from sucesos.envios_a_la_cnrt) as envios,
      (select count(*)::int from sucesos.textos_de_la_auditoria) as textos,
      (select count(*)::int from sucesos.huellas_de_la_auditoria) as huellas,
      (select count(*)::int from auditoria.registro) as auditados,
      (select count(*)::int from eventos.outbox) as eventos`.execute(entorno.db);
    return rows[0];
  };
  const estadoPara = async (quien: Usuario, d: Documento, ruta = "") =>
    (await entorno.pedir(quien, "GET", `${DOCUMENTOS}/${d.id}${ruta}`)).statusCode;

  let nuevo: Documento;
  beforeAll(async () => {
    nuevo = await emitirE([laCausa(), laMedida()]);
  });

  it("REQ-SUC-014: sin confirmarlo, 409 que dice qué documento y qué textos, sin el texto; no se guarda nada y la CNRT no lo ve", async () => {
    const antes = await guardado();
    const { detail, errores } = await rechazaElEnvio(viejo, {}, 409, "envio-con-textos-reservados");
    expect(detail).toContain(viejo.id);
    expect(errores).toEqual([
      { campo: "causas", mensaje: expect.stringContaining(suceso.numero) },
      { campo: "medidas", mensaje: expect.stringContaining(suceso.numero) },
    ]);
    expect(errores.map((e) => e.mensaje)).toEqual([
      expect.stringContaining(informe.id),
      expect.stringContaining(medida.id),
    ]);
    expect(await guardado()).toEqual(antes);
    for (const ruta of ["", "/pdf"]) expect(await estadoPara(CNRT, viejo, ruta)).toBe(404);
  });

  it("REQ-SUC-014: el corte que los reserva se registra sin confirmar nada; y confirmar lo que no hace falta se rechaza con 422", async () => {
    const antes = await guardado();
    const { errores } = await rechazaElEnvio(
      nuevo,
      { confirmaEnClaro: { motivo: YA_ENVIADO } },
      422,
      "confirmacion-invalida",
    );
    expect(errores).toEqual([{ campo: "confirmaEnClaro", mensaje: expect.stringContaining("no lleva en claro") }]);
    expect(await guardado()).toEqual(antes);
    expect((await registrar(nuevo)).statusCode).toBe(201);
  });

  it("REQ-SUC-014: la confirmación sin motivo, con uno corto o con un carácter que la base no admite: 422", async () => {
    const antes = await guardado();
    for (const [confirmaEnClaro, mensaje] of [
      [{}, /al menos 20 caracteres/],
      [{ motivo: `  corto${" ".repeat(30)}` }, /al menos 20 caracteres/],
      [{ motivo: "Ya salió por correo\u0000 el lunes" }, /no se puede guardar/],
      [{ motivo: "Ya salió por correo\ud800 el lunes" }, /no se puede guardar/],
    ] as const) {
      const { errores } = await rechazaElEnvio(viejo, { confirmaEnClaro }, 422, "confirmacion-invalida");
      expect(errores).toEqual([{ campo: "confirmaEnClaro.motivo", mensaje: expect.stringMatching(mensaje) }]);
    }
    expect(await guardado()).toEqual(antes);
  });

  it("REQ-SUC-014: si ya se envió de verdad se asienta con la confirmación y su motivo, que va a la tabla reservada: la auditoría lleva la referencia y el compromiso; el evento, nada", async () => {
    const r = await registrar(viejo, { confirmaEnClaro: { motivo: YA_ENVIADO } });
    expect(r.statusCode, r.body).toBe(201);
    const envio: { id: string } = r.json();
    expect(r.body).not.toContain(YA_ENVIADO);

    const { rows } = await sql<{ despues: Auditado }>`select despues from auditoria.registro
      where recurso = ${`sucesos.envio-a-la-cnrt/${envio.id}`} and accion = 'registrar-envio'`.execute(entorno.db);
    expect(rows).toHaveLength(1);
    const auditado = (rows[0] as { despues: Auditado }).despues;
    expect(auditado.enClaro).toEqual({
      textos: [
        { sucesoId: suceso.id, campo: "causas", id: informe.id },
        { sucesoId: suceso.id, campo: "medidas", id: medida.id },
      ],
      motivo: "[reservado]",
    });
    expect(await entorno.textosGuardados(auditado)).toEqual({ "enClaro.motivo": YA_ENVIADO });
    const { rows: guardadas } = await sql<{ sal: string; huellas: Record<string, string> }>`
      select sal, huellas from sucesos.huellas_de_la_auditoria
      where id = ${auditado.huellasGuardadas.id}`.execute(entorno.db);
    const [huellas] = guardadas;
    if (!huellas) throw new Error("La auditoría nombra una fila de huellas que no existe");
    expect(huellas.huellas).toEqual({ "enClaro.motivo": sha256(YA_ENVIADO) });
    expect(compruebaElCompromiso(huellas, auditado.huellasGuardadas.compromiso)).toBe(true);

    const { rows: textos } = await sql`select t.tipo, t.recurso, t.empresa_id, t.linea, t.suceso_id, t.registrado_por,
        t.conservar_hasta = e.conservar_hasta as misma_conservacion
      from sucesos.textos_de_la_auditoria t, sucesos.envios_a_la_cnrt e
      where t.texto = ${YA_ENVIADO} and e.id = ${envio.id}`.execute(entorno.db);
    expect(textos).toEqual([
      {
        tipo: "motivo_de_envio_en_claro",
        recurso: `sucesos.envio-a-la-cnrt/${envio.id}`,
        empresa_id: E.empresa,
        linea: "belgrano",
        suceso_id: null,
        registrado_por: `usuario:${E.id}`,
        misma_conservacion: true,
      },
    ]);

    const eventos = await entorno.eventos("sucesos.documento-enviado-a-la-cnrt", "envioId", envio.id);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).not.toHaveProperty("enClaro");
    const { rows: rastros } = await sql<{ fila: string }>`
      select row_to_json(r)::text as fila from auditoria.registro r
      union all select row_to_json(o)::text from eventos.outbox o`.execute(entorno.db);
    const todo = rastros.map((f) => f.fila).join("\n");
    for (const oculto of [...OCULTOS, YA_ENVIADO, sha256(YA_ENVIADO), huellas.sal]) expect(todo).not.toContain(oculto);
  });

  it("REQ-SUC-014: asentado, la CNRT ve ese corte como lo recibió, sin el motivo; las rutas del sistema siguen tapando el texto", async () => {
    expect(await estadoPara(CNRT, viejo, "/pdf")).toBe(200);
    const detalle = await ok(CNRT, "GET", `${DOCUMENTOS}/${viejo.id}`);
    expect(detalle).toMatchObject({ huella: viejo.huella, textosReservados: [] });
    // Los datos del PDF: el sistema muestra el número con la empresa que cargó el suceso si no es la del documento.
    const fila = (await datosDe(viejo.id)).filas.find((f) => f.numero.startsWith(suceso.numero));
    expect({ causas: fila?.causas, medidas: fila?.medidas.map((m) => m.descripcion).sort() }).toEqual({
      causas: [OTRA_CAUSA, CAUSA],
      medidas: [MEDIDA, OTRA_MEDIDA].sort(),
    });
    const exportado = await ok(CNRT, "GET", "/sucesos/exportacion?formato=json");
    for (const oculto of [...OCULTOS, YA_ENVIADO, "motivo_de_envio_en_claro"]) {
      expect(JSON.stringify([detalle, exportado])).not.toContain(oculto);
    }
    const propia = JSON.stringify(await ok(A_RESERVADOS, "GET", "/sucesos/exportacion?formato=json"));
    for (const oculto of [YA_ENVIADO, "motivo_de_envio_en_claro"]) expect(propia).not.toContain(oculto);
    expect((await ok(CNRT, "GET", `/sucesos/medidas/${medida.id}`)).descripcion).toBe("[reservado]");
  });

  it("REQ-SUC-014: vale la última decisión: si el texto volvió a salir en claro no hay nada que confirmar, y solo se pide por lo que sigue reservado", async () => {
    // Hoy la causa y la medida están reservadas: en este corte las dos vuelven a salir. También las dejan salir las otras
    // empresas que las reservaron: si no, seguirían reservadas (T1-559).
    const B: Usuario = { ...A, id: "u-rma-b", empresa: "emp-rma-b" };
    for (const quien of [A, B]) {
      const salen = [laCausa({ enClaro: true }), laMedida({ enClaro: true })];
      await ok(quien, "POST", DOCUMENTOS, pedido(proximoCorte(), salen), 201);
    }
    const enClaro = await emitirE([laCausa({ enClaro: true }), laMedida({ enClaro: true })]);
    expect((await registrar(enClaro)).statusCode).toBe(201);
    await emitirE([laMedida()]);
    const { errores: vigentes } = await rechazaElEnvio(
      enClaro,
      { destinatario: "mesa@cnrt.example" },
      409,
      "envio-con-textos-reservados",
    );
    expect(vigentes.map((e) => e.campo)).toEqual(["medidas"]);
  });

  it("REQ-SUC-014: si el corte viejo ya tenía un envío cuando se reservó, la CNRT lo sigue viendo como lo recibió", async () => {
    const F: Usuario = { ...A, id: "u-rma-f", empresa: "emp-rma-f" };
    // La causa no la reserva nadie; la medida, sí.
    const enviado: Documento = await ok(F, "POST", DOCUMENTOS, pedido(proximoCorte(), [laMedida()]), 201);
    await ok(F, "POST", `${DOCUMENTOS}/${enviado.id}/envios`, elEnvio(enviado), 201);
    const antes = await ok(CNRT, "GET", `${DOCUMENTOS}/${enviado.id}`);
    await ok(F, "POST", DOCUMENTOS, pedido(proximoCorte(), [laCausa(), laMedida()]), 201);
    expect(await ok(CNRT, "GET", `${DOCUMENTOS}/${enviado.id}`)).toEqual(antes);
    expect(await estadoPara(CNRT, enviado, "/pdf")).toBe(200);
  });

  it("REQ-SUC-014: una reserva que se confirma mientras se registra el envío también lo frena", async () => {
    const G: Usuario = { ...A, id: "u-rma-g", empresa: "emp-rma-g" };
    // Lleva tapado lo que ya está reservado: lo que lo frena es la reserva que entra mientras tanto.
    const yaReservados = [laCausa(), laMedida()];
    const nueva = laMedida({ id: otraMedida.id, version: otraMedida.version, texto: OTRA_MEDIDA });
    const primero: Documento = await ok(G, "POST", DOCUMENTOS, pedido(proximoCorte(), yaReservados), 201);
    const clave = `sucesos.a-la-cnrt:${JSON.stringify([G.empresa, "belgrano", "registro_semestral", "1"])}`;
    let ambos: Promise<Awaited<ReturnType<Entorno["pedir"]>>>[] = [];
    await entorno.db.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${clave}, 0))`.execute(trx);
      // Esperan el turno del período en este orden: primero la emisión que reserva, después el envío.
      ambos = [entorno.pedir(G, "POST", DOCUMENTOS, pedido(proximoCorte(), [...yaReservados, nueva]))];
      await esperando(1);
      ambos.push(entorno.pedir(G, "POST", `${DOCUMENTOS}/${primero.id}/envios`, elEnvio(primero)));
      await esperando(2);
    });
    const [emision, envio] = await Promise.all(ambos);
    expect(emision?.statusCode, emision?.body).toBe(201);
    expect(envio?.statusCode, envio?.body).toBe(409);
    expect(envio?.json().codigo).toBe("envio-con-textos-reservados");
    expect(await estadoPara(CNRT, primero)).toBe(404);
  });
});

describe("reservar mientras se corrigen las ubicaciones", () => {
  it("REQ-SUC-014: con marcas de dos sucesos en orden inverso no se traba con la corrección: entran las dos", async () => {
    const H: Usuario = { ...A, id: "u-rma-h", empresa: "emp-rma-h" };
    const nuevos: { id: string; medida: Texto }[] = [];
    for (const descripcion of ["Cortar el pasto", "Pintar la señal"]) {
      const { id } = await alta("belgrano", "c3");
      nuevos.push({ id, medida: await medidaDe(id, descripcion) });
    }
    const [primero, segundo] = nuevos.sort((a, b) => (a.id < b.id ? -1 : 1)) as [
      (typeof nuevos)[number],
      (typeof nuevos)[number],
    ];
    const ids = nuevos.map((n) => n.id);
    await sql`update sucesos.sucesos set registrado_en = ${CARGA}, fuera_de_la_concesion = true, tramo_id = null
      where id in (${sql.join(ids)})`.execute(entorno.db);
    const revision = await ok(A, "GET", "/sucesos/revision-de-ubicaciones?linea=belgrano");
    const vistos = (revision.sucesos as { id: string; version: number; propuesto: { tramoId: string } }[])
      .filter((s) => ids.includes(s.id))
      .map(({ id, version, propuesto }) => ({ id, version, tramoId: propuesto.tramoId }));
    expect(vistos).toHaveLength(2);
    const marcas = [segundo, primero].map(({ medida: m }) =>
      laMedida({ id: m.id, version: m.version, texto: (m as Texto & { descripcion: string }).descripcion }),
    );
    let ambas: Promise<Awaited<ReturnType<Entorno["pedir"]>>>[] = [];
    // El primer suceso lo tiene otra conexión: la corrección lo espera, y después la emisión, que ya tomó lo que pudo.
    await entorno.db.transaction().execute(async (trx) => {
      await sql`select 1 from sucesos.sucesos where id = ${primero.id} for update`.execute(trx);
      const motivo = "La red de Belgrano se cargó después";
      ambas = [entorno.pedir(A, "POST", "/sucesos/revision-de-ubicaciones", { motivo, sucesos: vistos })];
      await esperando(1);
      const otra = laMedida({ id: otraMedida.id, version: otraMedida.version, texto: OTRA_MEDIDA });
      const yaReservados = [laCausa(), laMedida(), otra];
      ambas.push(entorno.pedir(H, "POST", DOCUMENTOS, pedido(proximoCorte(), [...marcas, ...yaReservados])));
      await esperando(2);
    });
    const [correccion, emision] = await Promise.all(ambas);
    expect([correccion?.statusCode, emision?.statusCode], `${correccion?.body} ${emision?.body}`).toEqual([200, 201]);
  });
});
