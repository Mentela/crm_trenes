// El expediente dice qué cambió de un suceso desde el alta (T1-496; REQ-SUC-008 y REQ-SUC-017; contrato 7.6.4.2 y 24.3.3;
// Ley 25.326): por la API y como `crm_app` (ADR 0011), contra PostgreSQL real (ADR 0006). Los nombres son inventados.
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { enTransaccion, exportarEsquemaCompleto, sql } from "@crm/db";
import { type Cargo, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { conCargos } from "@crm/identidad/pruebas";
import { relojFijo } from "@crm/nucleo";
import type { TramoDeLaUbicacion } from "@crm/red-ferroviaria/contratos";
import type { LightMyRequestResponse } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { auditarCambio } from "../aplicacion/textosDeLaAuditoria.ts";
import { NOTA_DE_LOS_CAMBIOS_DEL_SUCESO } from "../contratos.ts";
import { CON_VALORES, CON_VALORES_RESERVADOS, NO_SE_LISTAN, SIN_VALORES } from "../dominio/cambiosDelSuceso.ts";
import { concesionarioDe, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { crearRedEnMemoria, tramo } from "../redEnMemoria.test-utils.ts";

const TABLA = "cambios_del_suceso";
/** La única empresa cuyos usuarios pueden tener el rol de datos reservados. */
const CONCESIONARIA = "emp-cambios-concesionaria";
const C3 = tramo("c3", 0, 600);
const C14 = tramo("c14", 0, 300);

const tramos: TramoDeLaUbicacion[] = [];
let entorno: Entorno;
let numero = 0;
let A: Usuario;

beforeAll(async () => {
  entorno = await prepararEntorno({
    reloj: relojFijo("2027-07-08T12:00:00-03:00"),
    red: crearRedEnMemoria(tramos),
    empresaConcesionaria: CONCESIONARIA,
    // El parte diario se guarda en el almacén al emitirlo.
    conAlmacen: true,
  });
  // La API atiende con la credencial de la aplicación; las inspecciones van con la dueña (`entorno.db`).
  entorno.dependencias.db = entorno.base.dbApp;
}, 120_000);

afterAll(() => entorno?.cerrar());

beforeEach(() => {
  A = concesionarioDe(`emp-cambios-${++numero}`);
  tramos.splice(0, tramos.length, C3, C14);
});

async function ok(respuesta: Promise<LightMyRequestResponse>, estado = 200) {
  const r = await respuesta;
  expect(r.statusCode, r.body).toBe(estado);
  return r.json();
}

type Suceso = { id: string; version: number; conservarHasta: string };

const aviso = {
  linea: "belgrano",
  ramal: "c3",
  km: 210.5,
  horaSuceso: "2027-07-08T06:00:00-03:00",
  horaConocimiento: "2027-07-08T06:10:00-03:00",
  clase: "accidente",
  categoria: "descarrilamiento",
  gravedad: "accidente_leve",
  victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
  conTerceros: false,
  interrumpe: false,
  afectaViaPrincipal: false,
  marcas: { incendio: false, derrame: false, danoAmbiental: false },
  tren: "Tren de Anselmo Viejotren",
  locomotora: "GT22 de Bruna Viejaloco",
  conductor: { nombre: "Casimiro Viejoconductor", legajo: "L-1234" },
  jefeTren: { legajo: "L-5678" },
  origen: "Desvío de Delfina Viejorigen",
  destino: "Campo de Eusebio Viejodestino",
  magnitud: {
    vagones: [{ numero: "V-101", posicion: 3, estado: "Lo vio Fidela Viejovagon" }],
    detalle: "Viejodetalle",
  },
  danosViaM: 0,
  clima: "Niebla, dijo Gervasio Viejoclima",
  accesoVehicular: true,
  otrosDatos: "Avisó Higinia Viejosdatos",
};

const alta = (cambios: object = {}, usuario = A): Promise<Suceso> =>
  ok(entorno.pedir(usuario, "POST", "/sucesos", { ...aviso, ...cambios }), 201);
const informar = ({ id, version }: Suceso, usuario = A): Promise<Suceso> =>
  ok(entorno.pedir(usuario, "POST", `/sucesos/${id}/informar`, { version }));
const editar = ({ id, version }: Suceso, cambios: object, usuario = A): Promise<Suceso> =>
  ok(entorno.pedir(usuario, "PATCH", `/sucesos/${id}`, { version, ...cambios }));
const informado = async (cambios: object = {}, usuario = A) => informar(await alta(cambios, usuario), usuario);

type Paquete = {
  archivos: { archivo: string; contenido: string }[];
  manifiesto: { notas?: string[]; excluidos: { columnas: string[] } };
};
type Fila = Record<string, string | null>;
const expediente = (id: string, usuario = A, incluirReservados = false): Promise<Paquete> =>
  ok(
    entorno.pedir(usuario, "POST", `/sucesos/${id}/exportacion`, {
      autoridad: "Junta de Seguridad en el Transporte",
      motivo: "Nota 496",
      formato: "json",
      incluirReservados,
    }),
  );
const contenidoDe = (paquete: Paquete, tabla = TABLA) =>
  paquete.archivos.find((a) => a.archivo === `${tabla}.json`)?.contenido ?? "null";
const filasDe = (paquete: Paquete, tabla = TABLA): Fila[] => JSON.parse(contenidoDe(paquete, tabla));

/** La fila que deja `POST /sucesos/:id/informar`: marca desde cuándo está informado. */
const AL_INFORMAR = { estado: ["registrado", "informado"] };

/** Lo que el expediente sin reservados dice de los cambios, por versión y campo: `[anterior, nuevo]`, o «sin valores». */
async function cambiosDe(id: string) {
  const porVersion: Record<string, Record<string, unknown>> = {};
  for (const f of filasDe(await expediente(id))) {
    // Ni la columna: si el dato es reservado, la fila dice solo que cambió.
    expect(Object.keys(f).filter((c) => c.includes("reservado"))).toEqual([]);
    if (f.con_valores !== "true") expect([f.valor_anterior, f.valor_nuevo], `${f.campo}`).toEqual([null, null]);
    porVersion[`${f.version}`] = {
      ...porVersion[`${f.version}`],
      [`${f.campo}`]: f.con_valores === "true" ? [f.valor_anterior, f.valor_nuevo] : "sin valores",
    };
  }
  return porVersion;
}

it("REQ-SUC-017: la API de estos tests atiende como crm_app", async () => {
  const { rows } = await sql`select current_user as usuario`.execute(entorno.dependencias.db);
  expect(rows).toEqual([{ usuario: "crm_app" }]);
});

describe("la edición de un suceso", () => {
  it("REQ-SUC-017: el expediente sin reservados lista cada dato que cambió, con el valor anterior, el nuevo y la fecha, y sin quién ni por qué", async () => {
    const suceso = await informado();
    expect(await cambiosDe(suceso.id)).toEqual({ 2: AL_INFORMAR });
    await editar(suceso, { ramal: "c14", km: 12.25, horaSuceso: "2027-07-08T05:30:00-03:00" });
    const paquete = await expediente(suceso.id);
    const filas = filasDe(paquete).filter((f) => f.version !== "2");
    const { rows } = await sql<{ en: Date }>`
      select actualizado_en as en from sucesos.sucesos where id = ${suceso.id}`.execute(entorno.db);
    for (const fila of filas) {
      // Todas las columnas: ni quién ni el motivo.
      expect(Object.keys(fila)).toEqual([
        "id",
        "suceso_id",
        "version",
        "campo",
        "con_valores",
        "valor_anterior",
        "valor_nuevo",
        "cambiado_en",
        "conservar_hasta",
      ]);
      expect(fila).toMatchObject({ suceso_id: suceso.id, version: "3", conservar_hasta: suceso.conservarHasta });
      expect(new Date(fila.cambiado_en ?? "")).toEqual(rows[0]?.en);
    }
    expect(contenidoDe(paquete)).not.toContain(A.id);
    const cambios = Object.fromEntries(filas.map((f) => [f.campo, [f.valor_anterior, f.valor_nuevo]]));
    const { hora_suceso: hora, ...resto } = cambios;
    expect(resto).toEqual({
      ramal: ["c3", "c14"],
      km: ["210.5", "12.25"],
      tramo_id: [C3.tramoId, C14.tramoId],
    });
    expect(hora?.map((h: string | null) => new Date(h ?? "").toISOString())).toEqual([
      "2027-07-08T09:00:00.000Z",
      "2027-07-08T08:30:00.000Z",
    ]);
  });

  it("REQ-SUC-017: los demás datos públicos también salen con sus valores: la línea, la clasificación, los heridos, las marcas y lo que se deduce de ellos", async () => {
    const suceso = await informado();
    await editar(suceso, {
      linea: "urquiza",
      ramal: "u1",
      horaConocimiento: "2027-07-08T06:20:00-03:00",
      categoria: "otros",
      subtipo: "vandalismo_hurto",
      gravedad: "accidente_grave",
      victimas: { fatales: 1, heridosGraves: 2, heridosLeves: 3 },
      conTerceros: true,
      interrumpe: true,
      afectaViaPrincipal: true,
      marcas: { incendio: true, derrame: true, danoAmbiental: true },
      danosViaM: 15.5,
      accesoVehicular: false,
    });
    const { 3: cambios } = await cambiosDe(suceso.id);
    expect(cambios).toEqual({
      linea: ["belgrano", "urquiza"],
      ramal: ["c3", "u1"],
      fuera_de_la_concesion: ["false", "true"],
      tramo_id: [C3.tramoId, null],
      hora_conocimiento: [expect.any(String), expect.any(String)],
      categoria: ["descarrilamiento", "otros"],
      subtipo: [null, "vandalismo_hurto"],
      gravedad: ["accidente_leve", "accidente_grave"],
      victimas_fatales: ["0", "1"],
      heridos_graves: ["0", "2"],
      heridos_leves: ["0", "3"],
      con_terceros: ["false", "true"],
      interrumpe: ["false", "true"],
      afecta_via_principal: ["false", "true"],
      incendio: ["false", "true"],
      derrame: ["false", "true"],
      dano_ambiental: ["false", "true"],
      danos_via_m: ["0", "15.5"],
      acceso_vehicular: ["true", "false"],
      motivos_de_hecho_relevante: [expect.stringMatching(/^\[/), expect.stringMatching(/^\[".+"\]$/)],
    });
    const { version } = await ok(entorno.pedir(A, "GET", `/sucesos/${suceso.id}`));
    // Un accidente que pasa a ser una no conformidad: cambia también a qué registro va.
    await editar(
      { ...suceso, version },
      {
        clase: "incidente",
        categoria: null,
        subtipo: null,
        gravedad: "incidente",
        victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 0 },
        noConformidad: "no_conformidad",
      },
    );
    expect((await cambiosDe(suceso.id))["4"]).toMatchObject({
      clase: ["accidente", "incidente"],
      registro: ["accidentes", "sgso"],
      no_conformidad: [null, "no_conformidad"],
    });
  });

  /** Lo que se cambia en los tests de los reservados: ninguna palabra de antes queda después. */
  const reescrito = {
    tren: "Tren de Nuevotren",
    locomotora: "Nuevaloco",
    conductor: { nombre: "Nuevoconductor" },
    jefeTren: { nombre: "Nuevojefe" },
    origen: "Nuevorigen",
    destino: "Nuevodestino",
    magnitud: { vagones: [{ numero: "V-202", posicion: 4, estado: "Nuevovagon" }], detalle: "Nuevodetalle" },
    clima: null,
    otrosDatos: "Nuevosdatos",
    noAplica: [{ dato: "clima", fundamento: "Nuevofundamento" }],
  };
  /** Los seis campos con valores reservados: lo que decían y lo que dicen. */
  const RESERVADOS: Record<string, [unknown, unknown]> = {
    tren: [aviso.tren, reescrito.tren],
    locomotora: [aviso.locomotora, reescrito.locomotora],
    origen: [aviso.origen, reescrito.origen],
    destino: [aviso.destino, reescrito.destino],
    clima: [aviso.clima, null],
    "magnitud.vagones": [aviso.magnitud.vagones, reescrito.magnitud.vagones],
  };
  const NUNCA = ["conductor", "jefe_tren", "magnitud.detalle", "otros_datos", "no_aplica[].fundamento"];
  const leido = (campo: string | null | undefined, valor: string | null | undefined) =>
    campo === "magnitud.vagones" ? JSON.parse(valor ?? "null") : valor;
  const deLaConcesionaria = () => {
    A = concesionarioDe(CONCESIONARIA);
    return { ...A, id: `${A.id}-res`, roles: ["concesionario", "datos_reservados"] } satisfies Usuario;
  };
  const general = (usuario: Usuario): Promise<Paquete> =>
    ok(entorno.pedir(usuario, "GET", "/sucesos/exportacion?formato=json"));

  it("REQ-SUC-017: sin los datos reservados, un texto reservado o escrito a mano figura como cambiado, y lo que decía antes no está en ningún archivo del expediente ni de la exportación general", async () => {
    const reservados = deLaConcesionaria();
    const suceso = await informado();
    await editar(suceso, reescrito);
    expect(await cambiosDe(suceso.id)).toEqual({
      2: AL_INFORMAR,
      3: {
        ...Object.fromEntries([...Object.keys(RESERVADOS), ...NUNCA].map((campo) => [campo, "sin valores"])),
        "no_aplica[].dato": ["[]", '["clima"]'],
      },
    });
    for (const paquete of [await expediente(suceso.id), await expediente(suceso.id, reservados), await general(A)]) {
      expect(filasDe(paquete).filter((f) => f.suceso_id === suceso.id)).toHaveLength(13);
      expect(JSON.stringify(paquete)).not.toMatch(/viej|V-101|L-1234|L-5678/i);
      expect(contenidoDe(paquete)).not.toMatch(/nuev[oa][a-z]|V-202/i);
      expect(paquete.manifiesto.excluidos.columnas).toEqual(
        expect.arrayContaining([`${TABLA}.valor_anterior_reservado`, `${TABLA}.valor_nuevo_reservado`]),
      );
    }
    // La general nunca lleva lo que marca una migración, tampoco con el rol: esos valores salen en el expediente.
    expect(contenidoDe(await general(reservados))).not.toMatch(/reservado|viej|nuev[oa][a-z]|V-\d/i);
  });

  it("REQ-SUC-017: con los datos reservados, el expediente lleva lo que decían y lo que dicen esos seis campos, y de los demás reservados solo que cambiaron", async () => {
    const reservados = deLaConcesionaria();
    const suceso = await informado();
    await editar(suceso, reescrito);
    const filas = filasDe(await expediente(suceso.id, reservados, true)).filter((f) => f.version === "3");
    const conReservados = filas.filter((f) => f.campo && f.campo in RESERVADOS);
    expect(
      Object.fromEntries(
        conReservados.map((f) => [
          f.campo,
          [leido(f.campo, f.valor_anterior_reservado), leido(f.campo, f.valor_nuevo_reservado)],
        ]),
      ),
    ).toEqual(RESERVADOS);
    for (const f of filas) {
      const publico = f.campo === "no_aplica[].dato";
      expect(f.con_valores, `${f.campo}`).toBe(`${publico}`);
      if (!publico) expect([f.valor_anterior, f.valor_nuevo], `${f.campo}`).toEqual([null, null]);
      if (!conReservados.includes(f)) {
        expect([f.valor_anterior_reservado, f.valor_nuevo_reservado], `${f.campo}`).toEqual([null, null]);
      }
    }
    expect(filas.map((f) => f.campo).sort()).toEqual([...Object.keys(RESERVADOS), ...NUNCA, "no_aplica[].dato"].sort());
    // Ni con los reservados entra acá lo que ya tiene su tabla reservada.
    expect(JSON.stringify(filas)).not.toMatch(
      /Viejoconductor|Viejodetalle|Viejosdatos|Nuevoconductor|Nuevojefe|Nuevodetalle|Nuevosdatos|Nuevofundamento|L-\d/,
    );
  });

  it("REQ-SUC-016: la exportación del esquema entero, como la hace la completa del final de la concesión, lleva esos valores solo con los reservados", async () => {
    const suceso = await informado();
    await editar(suceso, reescrito);
    const carpetas: string[] = [];
    try {
      for (const incluirReservados of [false, true]) {
        const destino = await mkdtemp(path.join(tmpdir(), "crm-t496-"));
        carpetas.push(destino);
        await exportarEsquemaCompleto(entorno.db, { esquema: "sucesos", destino, formato: "json", incluirReservados });
        const filas: Fila[] = JSON.parse(await readFile(path.join(destino, `${TABLA}.json`), "utf8"));
        const deTren = filas.find((f) => f.suceso_id === suceso.id && f.campo === "tren");
        expect(deTren).toMatchObject({ con_valores: "false", valor_anterior: null, valor_nuevo: null });
        expect(deTren?.valor_anterior_reservado).toBe(incluirReservados ? aviso.tren : undefined);
        expect(JSON.stringify(filas).includes("Viej")).toBe(incluirReservados);
      }
    } finally {
      for (const carpeta of carpetas) await rm(carpeta, { recursive: true, force: true });
    }
  });

  it("REQ-SUC-017: el alta no deja filas; lo editado antes de informar y el paso a informado, sí; un PATCH que no cambia nada no deja fila; cambiar y volver atrás deja las dos", async () => {
    const registrado = await alta();
    expect(await cambiosDe(registrado.id)).toEqual({});
    const editado = await editar(registrado, { km: 100, clima: "Sol" });
    const antesDeInformar = { 2: { km: ["210.5", "100"], clima: "sin valores" } };
    expect(await cambiosDe(registrado.id)).toEqual(antesDeInformar);
    const suceso = await informar(editado);
    const alInformar = { ...antesDeInformar, 3: AL_INFORMAR };
    expect(await cambiosDe(suceso.id)).toEqual(alInformar);
    const igual = await editar(suceso, { km: 100, clima: " Sol ", horaSuceso: aviso.horaSuceso });
    expect(igual.version).toBe(suceso.version);
    expect(await cambiosDe(suceso.id)).toEqual(alInformar);
    const otro = await editar(suceso, { km: 101 });
    await editar(otro, { km: 100 });
    expect(await cambiosDe(suceso.id)).toEqual({
      ...alInformar,
      4: { km: ["100", "101"] },
      5: { km: ["101", "100"] },
    });
  });

  it("REQ-SUC-017: completar un dato que faltaba, el conductor o la magnitud, también es un cambio desde el alta", async () => {
    const { conductor, magnitud, clima } = aviso;
    const suceso = await alta({ conductor: undefined, magnitud: null, clima: null });
    await editar(suceso, { conductor, magnitud: { ...magnitud, detalle: "" }, clima });
    expect(await cambiosDe(suceso.id)).toEqual({
      2: {
        conductor: "sin valores",
        "magnitud.vagones": "sin valores",
        clima: "sin valores",
        datos_faltantes: [expect.stringContaining("magnitud"), "[]"],
      },
    });
  });

  // Ley 25.326, arts. 9 y 10 (T1-485): si un legajo igual al guardado no dejara fila, el expediente sin reservados lo confirmaría.
  it("REQ-SUC-017: volver a cargar el conductor deja la misma fila sea o no el dato guardado: el expediente no lo confirma", async () => {
    const cambios = [];
    for (const legajo of ["L-1234", "L-9999"]) {
      const suceso = await informado();
      await editar(suceso, { conductor: { legajo } });
      cambios.push(await cambiosDe(suceso.id));
    }
    const esperado = { 2: AL_INFORMAR, 3: { conductor: "sin valores" } };
    expect(cambios).toEqual([esperado, esperado]);
  });

  it("REQ-SUC-017: el cambio y su fila van en una sola transacción: si falla la fila, la auditoría o el evento, no queda ninguno", async () => {
    const suceso = await alta();
    const foto = async () =>
      (
        await sql`select to_jsonb(s) as suceso,
          (select count(*)::int from sucesos.cambios_del_suceso) as cambios,
          (select count(*)::int from auditoria.registro) as auditados,
          (select count(*)::int from eventos.outbox) as eventos
        from sucesos.sucesos s where id = ${suceso.id}`.execute(entorno.db)
      ).rows;
    const antes = await foto();
    await sql`create function sucesos.falla_t496() returns trigger language plpgsql as
      $$ begin raise exception 'falla a propósito'; end $$`.execute(entorno.db);
    try {
      for (const tabla of [`sucesos.${TABLA}`, "auditoria.registro", "eventos.outbox"]) {
        await sql`create trigger falla_t496 before insert on ${sql.table(tabla)}
          for each row execute function sucesos.falla_t496()`.execute(entorno.db);
        const { id, version } = suceso;
        const respuestas = [
          await entorno.pedir(A, "PATCH", `/sucesos/${id}`, { version, km: 5 }),
          await entorno.pedir(A, "POST", `/sucesos/${id}/informar`, { version }),
        ];
        await sql`drop trigger falla_t496 on ${sql.table(tabla)}`.execute(entorno.db);
        for (const r of respuestas) expect(r.statusCode, tabla).toBe(500);
        expect(await foto(), tabla).toEqual(antes);
      }
    } finally {
      await sql`drop function sucesos.falla_t496() cascade`.execute(entorno.db);
    }
  });
});

describe("lo que se corrige alrededor de una comunicación", () => {
  /** Un accidente grave: lleva la comunicación del hecho relevante (contrato 24.3.1). */
  const relevante = (cambios: object = {}) =>
    alta({ gravedad: "accidente_grave", victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 0 }, ...cambios });
  /** Registra ahora un envío hecho a las 10:00, con la hora que declara quien lo registra. */
  async function registrarEnvioDeLas10({ id }: Suceso) {
    const { comunicaciones } = await ok(entorno.pedir(A, "GET", `/sucesos/${id}/comunicaciones`));
    const { huella } = comunicaciones.find((c: { tipo: string }) => c.tipo === "hecho_relevante");
    await ok(
      entorno.pedir(A, "POST", `/sucesos/${id}/comunicaciones`, {
        tipo: "hecho_relevante",
        huella,
        canal: "correo_electronico",
        enviadaEn: "2027-07-08T10:00:00-03:00",
        envios: [
          { destino: "concedente", destinatario: "mesa-de-entradas@concedente.gob.ar" },
          { destino: "cnrt", destinatario: "seguridad@cnrt.gob.ar", constancia: "EX-2027-00012345-APN-CNRT" },
        ],
      }),
      201,
    );
  }
  const horasDeEnvio = async (id: string) =>
    filasDe(await expediente(id), "comunicaciones_del_suceso").map((c) => new Date(c.enviada_en ?? "").toISOString());
  const LAS_10 = "2027-07-08T13:00:00.000Z";

  // Contrato 24.3.1: el envío se registra después de hecho. Si el cambio dependiera de que ya estuviera registrado, se perdería.
  it("REQ-SUC-017: se envía a las 10:00, se corrige el km y recién después se registra el envío: el cambio figura", async () => {
    const suceso = await relevante();
    await editar(suceso, { km: 99.5 });
    await registrarEnvioDeLas10(suceso);
    expect(await cambiosDe(suceso.id)).toEqual({ 2: { km: ["210.5", "99.5"] } });
    expect(await horasDeEnvio(suceso.id)).toEqual([LAS_10, LAS_10]);
  });

  it("REQ-SUC-017: comunicado cuando todavía estaba «registrado», corregido y después informado: el cambio figura, y la fila del estado dice cuándo se informó", async () => {
    const suceso = await relevante();
    await registrarEnvioDeLas10(suceso);
    await informar(await editar(suceso, { km: 99.5 }));
    expect(await cambiosDe(suceso.id)).toEqual({ 2: { km: ["210.5", "99.5"] }, 3: AL_INFORMAR });
    expect(await horasDeEnvio(suceso.id)).toEqual([LAS_10, LAS_10]);
  });

  // Contrato 24.3.3: el parte diario lleva el km del suceso y su envío no cuelga de él. El primer envío que se ve en el
  // expediente no es siempre el primero que hubo.
  it("REQ-SUC-017: el parte ya enviado a la CNRT con el km anterior no está en el expediente, y la nota lo avisa en vez de tomar el cambio por una corrección de la carga", async () => {
    const ayer = { horaSuceso: "2027-07-07T06:00:00-03:00", horaConocimiento: "2027-07-07T06:10:00-03:00" };
    const suceso = await relevante(ayer);
    const emisor: Usuario = { ...A, alcance: { ...A.alcance, empresas: SIN_RESTRICCION } };
    const parte = await ok(
      entorno.pedir(emisor, "POST", "/sucesos/documentos-a-la-cnrt", {
        tipo: "parte_diario",
        linea: "belgrano",
        periodo: "2027-07-07",
        corte: "2027-07-08T07:00:00-03:00",
      }),
      201,
    );
    const envio = await ok(
      entorno.pedir(emisor, "POST", `/sucesos/documentos-a-la-cnrt/${parte.id}/envios`, {
        huella: parte.huella,
        // La hora de la emisión: un envío no puede ser anterior al documento.
        enviadoEn: "2027-07-08T12:00:00-03:00",
        canal: "correo_electronico",
        destinatario: "partes@cnrt.example",
        constancia: "Message-ID 20270708.1@concesionaria.example",
      }),
      201,
    );
    const { rows } = await sql<{ datos: string }>`
      select datos from informes.emitidos where id = ${parte.id}`.execute(entorno.db);
    expect(JSON.parse(rows[0]?.datos ?? "null").novedadesDelDia).toMatchObject([{ km: 210.5 }]);

    await editar(suceso, { km: 99.5 });
    const paquete = await expediente(suceso.id);
    expect(await cambiosDe(suceso.id)).toEqual({ 2: { km: ["210.5", "99.5"] } });
    for (const id of [parte.id, envio.id]) {
      expect(id).toEqual(expect.any(String));
      expect(JSON.stringify(paquete)).not.toContain(id);
    }
    const nota = paquete.manifiesto.notas?.[0];
    expect(nota).toContain("no dice si lo que decía antes ya se había informado");
    expect(nota).toMatch(
      /el parte diario y el registro semestral a la CNRT[^.]*no figuran en el expediente de un suceso/,
    );
    expect(nota).not.toMatch(/corrección de la carga|primer envío/);
  });
});

// T1-567 (REQ-PLA-003 y REQ-PLA-011; Ley 25.326, arts. 4 y 10; técnico 9.2.6): la cadena no se puede corregir y sale entera en
// la exportación final. Un valor de los seis campos está en el suceso o en su fila de `cambios_del_suceso`, nunca ahí.
const RESERVADO = "[reservado]";
/** Los seis campos con otros valores, sin ninguna palabra de los de `aviso`. */
const OTROS = {
  tren: "Tren de Nuevotren",
  locomotora: "Nuevaloco",
  origen: "Nuevorigen",
  destino: "Nuevodestino",
  clima: "Nuevoclima",
  magnitud: { vagones: [{ numero: "V-202", posicion: 4, estado: "Nuevovagon" }], detalle: "Nuevodetalle" },
};
const VALORES = [aviso, OTROS].flatMap(({ tren, locomotora, origen, destino, clima, magnitud }) => [
  ...[tren, locomotora, origen, destino, clima],
  ...magnitud.vagones.flatMap(({ numero: vagon, estado }) => [vagon, estado]),
]);

/** Ninguno de esos valores, ni su huella, está en la auditoría entera ni en el outbox entero, de ningún suceso. */
async function sinRastroDeLosSeis() {
  const { rows } = await sql<{ fila: string }>`
    select row_to_json(r)::text as fila from auditoria.registro r
    union all select row_to_json(o)::text from eventos.outbox o`.execute(entorno.db);
  expect(rows.length).toBeGreaterThan(1);
  const buscados = VALORES.flatMap((valor) => [valor, createHash("sha256").update(valor).digest("hex")]);
  expect(rows.filter(({ fila }) => buscados.some((buscado) => fila.includes(buscado)))).toEqual([]);
}

type Auditado = {
  accion: string;
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> & { cambiosGuardados?: { campo: string; id: string }[] };
};
const auditadosDe = async (recurso: string) =>
  (
    await sql<Auditado>`select accion, antes, despues from auditoria.registro
      where recurso = ${recurso} order by secuencia`.execute(entorno.db)
  ).rows;
/** Lo auditado de los seis campos en un `antes` o un `despues`. */
const losSeis = (registro: Record<string, unknown> | null): Record<string, unknown> => ({
  ...Object.fromEntries(
    ["tren", "locomotora", "origen", "destino", "clima"].map((campo) => [campo, registro?.[campo]]),
  ),
  vagones: (registro?.magnitud as { vagones: unknown } | null)?.vagones ?? null,
});
const TODOS_RESERVADOS = losSeis({
  ...Object.fromEntries(Object.keys(OTROS).map((campo) => [campo, RESERVADO])),
  magnitud: { vagones: RESERVADO },
});

/** Los dos valores de cada campo que nombra un registro, leídos por el id que lleva: tiene que ser de ese campo y ese suceso. */
async function cambiosGuardados(sucesoId: string, { despues }: Auditado) {
  const valores: Record<string, unknown[]> = {};
  for (const { campo, id, ...resto } of despues.cambiosGuardados ?? []) {
    expect(resto).toEqual({});
    const { rows } = await sql<{ version: number; anterior: string | null; nuevo: string | null }>`
      select version, valor_anterior_reservado as anterior, valor_nuevo_reservado as nuevo from sucesos.cambios_del_suceso
      where id = ${id} and suceso_id = ${sucesoId} and campo = ${campo}`.execute(entorno.db);
    expect(rows, campo).toHaveLength(1);
    expect(rows[0]?.version).toBe(despues.version);
    valores[campo] = [rows[0]?.anterior ?? null, rows[0]?.nuevo ?? null];
    if (campo === "magnitud.vagones") valores[campo] = valores[campo].map((v) => JSON.parse(v as string));
  }
  return valores;
}

describe("la auditoría no lleva los seis campos que se escriben a mano", () => {
  it("REQ-PLA-003 y REQ-PLA-011: en el alta quedan como «[reservado]», el valor vigente está en el suceso y, con la primera corrección, la auditoría lleva qué cambió y el id de la fila con los dos valores", async () => {
    const suceso = await alta();
    const recurso = `sucesos.suceso/${suceso.id}`;
    expect((await auditadosDe(recurso)).map(({ despues }) => losSeis(despues))).toEqual([TODOS_RESERVADOS]);
    expect(await ok(entorno.pedir(A, "GET", `/sucesos/${suceso.id}`))).toMatchObject({
      tren: aviso.tren,
      clima: aviso.clima,
      magnitud: aviso.magnitud,
    });
    await sinRastroDeLosSeis();

    // Varios campos a la vez, y uno público con ellos: ese sigue en claro y no pide fila.
    await editar(suceso, { ...OTROS, km: 99.5 });
    const [, edicion] = (await auditadosDe(recurso)) as [Auditado, Auditado];
    expect(losSeis(edicion.antes)).toEqual(TODOS_RESERVADOS);
    expect(losSeis(edicion.despues)).toEqual(TODOS_RESERVADOS);
    expect([edicion.antes?.km, edicion.despues.km]).toEqual([210.5, 99.5]);
    expect(await cambiosGuardados(suceso.id, edicion)).toEqual({
      tren: [aviso.tren, OTROS.tren],
      locomotora: [aviso.locomotora, OTROS.locomotora],
      origen: [aviso.origen, OTROS.origen],
      destino: [aviso.destino, OTROS.destino],
      clima: [aviso.clima, OTROS.clima],
      "magnitud.vagones": [aviso.magnitud.vagones, OTROS.magnitud.vagones],
    });
    // Un solo lugar: a la otra tabla va el detalle de la magnitud, como antes, y ninguno de los seis.
    expect(await entorno.textosGuardados(edicion.antes)).toEqual({ "magnitud.detalle": aviso.magnitud.detalle });
    await sinRastroDeLosSeis();
  });

  it("REQ-PLA-003: completar, vaciar y borrar uno también deja su id; lo que no cambia ninguno de los seis no nombra ninguna fila", async () => {
    let suceso = await alta({ tren: null, clima: null, magnitud: null });
    const { tren, clima, magnitud } = aviso;
    const vacia = { vagones: [], detalle: "Vagones sin daño" };
    for (const cambios of [
      { tren, clima, magnitud },
      { tren: null, magnitud: vacia },
      { magnitud: null },
      { km: 99.5 },
      { magnitud: { ...magnitud, detalle: "Otro detalle" }, clima: ` ${clima} ` },
      { magnitud: vacia, tren: OTROS.tren },
      // El mismo valor con otros espacios no cambia nada: no se audita.
      { tren: ` ${OTROS.tren} ` },
    ]) {
      suceso = await editar(suceso, cambios);
    }
    await informar(await editar(suceso, { magnitud }));
    const registros = await auditadosDe(`sucesos.suceso/${suceso.id}`);
    const { vagones } = magnitud;
    expect(await Promise.all(registros.map((r) => cambiosGuardados(suceso.id, r)))).toEqual([
      {},
      { tren: [null, tren], clima: [null, clima], "magnitud.vagones": [[], vagones] },
      { tren: [tren, null], "magnitud.vagones": [vagones, []] },
      {},
      {},
      { "magnitud.vagones": [[], vagones] },
      { tren: [null, OTROS.tren], "magnitud.vagones": [vagones, []] },
      { "magnitud.vagones": [[], vagones] },
      {},
    ]);
    for (const { despues } of registros) expect(despues.cambiosGuardados).not.toEqual([]);
    // El nulo queda nulo y una lista sin vagones, vacía: no se reserva lo que no hay.
    expect(registros.map(({ despues }) => losSeis(despues)).map((r) => [r.tren, r.vagones])).toEqual([
      [null, null],
      [RESERVADO, RESERVADO],
      [null, []],
      [null, null],
      [null, null],
      [null, RESERVADO],
      [RESERVADO, []],
      [RESERVADO, RESERVADO],
      [RESERVADO, RESERVADO],
    ]);
    await sinRastroDeLosSeis();
  });

  it("REQ-PLA-003: cada fila con valores reservados está nombrada una vez en la auditoría, y ninguna otra", async () => {
    const suceso = await informar(await editar(await alta(), OTROS));
    await editar(suceso, { ...aviso, km: 1 });
    const { rows } = await sql<{ id: string }>`
      select id from sucesos.cambios_del_suceso where suceso_id = ${suceso.id}
      and campo = any(${[...CON_VALORES_RESERVADOS]}) order by id`.execute(entorno.db);
    const nombradas = (await auditadosDe(`sucesos.suceso/${suceso.id}`)).flatMap(
      (r) => r.despues.cambiosGuardados ?? [],
    );
    expect(nombradas.map(({ id }) => id).sort()).toEqual(rows.map(({ id }) => id).sort());
    expect(rows).toHaveLength(12);
  });

  it("REQ-PLA-003: si un valor pisado no tiene su fila, la auditoría no se escribe: no se pierde sin aviso", async () => {
    const { id } = await alta();
    const recurso = `sucesos.suceso/${id}`;
    const auditarSinFila = enTransaccion(entorno.dependencias.db, (trx) =>
      auditarCambio(trx, {
        actor: "usuario:prueba",
        accion: "modificar",
        recurso,
        de: "suceso",
        cambios: [],
        origen: { tabla: "sucesos", id },
        dueno: { sucesoId: id },
        antes: { tren: aviso.tren },
        despues: { tren: null },
      }),
    );
    // El mensaje nombra el campo y no el valor: puede terminar en el log.
    await expect(auditarSinFila).rejects.toThrow(/^El valor anterior de tren no tiene su fila en cambios_del_suceso$/);
    expect(await auditadosDe(recurso)).toHaveLength(1);
  });

  it("REQ-PLA-003 y REQ-SUC-028: el tren del vínculo con el convenio de pasajeros también queda como «[reservado]», y el valor está en el vínculo", async () => {
    const { id } = await alta({ linea: "belgrano" });
    const vinculo = await ok(
      entorno.pedir(A, "POST", `/sucesos/${id}/convenio-de-pasajeros`, {
        convenio: "salta-2025",
        tren: "Coche de Leandro Vinculado",
      }),
      201,
    );
    expect(vinculo.tren).toBe("Coche de Leandro Vinculado");
    expect((await auditadosDe(`sucesos.vinculo-con-convenio/${vinculo.id}`)).map((r) => r.despues)).toEqual([
      { id: vinculo.id, sucesoId: id, convenio: "salta-2025", tren: RESERVADO },
    ]);
    // En el evento va marcado: sale tapado de la exportación completa sin los reservados, como el conductor.
    const { rows } = await sql<{ reservados: string[] }>`
      select reservados from eventos.outbox
      where tipo = 'sucesos.convenio-de-pasajeros-vinculado' and datos->>'sucesoId' = ${id}`.execute(entorno.db);
    expect(rows).toEqual([{ reservados: ["tren"] }]);
  });
});

describe("las demás escrituras del suceso", () => {
  it("REQ-SUC-017: la corrección de ubicaciones de T1-442 deja su fila también en esta lista, esté informado o no", async () => {
    tramos.length = 0;
    const sucesos = [await informado(), await alta()];
    tramos.push(C3);
    const visto = ({ id, version }: Suceso) => ({ id, version, tramoId: C3.tramoId });
    await ok(
      entorno.pedir(A, "POST", "/sucesos/revision-de-ubicaciones", {
        motivo: "La red se cargó después; lo avisó Hermenegilda Motivos",
        sucesos: sucesos.map(visto),
      }),
    );
    const [deInformado, deRegistrado] = sucesos as [Suceso, Suceso];
    const corregido = { fuera_de_la_concesion: ["true", "false"], tramo_id: [null, C3.tramoId] };
    expect(await cambiosDe(deInformado.id)).toEqual({ 2: AL_INFORMAR, 3: corregido });
    expect(await cambiosDe(deRegistrado.id)).toEqual({ 2: corregido });
    for (const { id } of sucesos) {
      expect(filasDe(await expediente(id), "correcciones_de_ubicacion")).toHaveLength(1);
    }
    // T1-567: la corrección audita el suceso entero y no cambia ninguno de los seis.
    for (const { id } of sucesos) {
      const corregidos = (await auditadosDe(`sucesos.suceso/${id}`)).filter(
        ({ accion, despues }) => accion === "modificar" && despues.motivo === RESERVADO,
      );
      expect(corregidos.map((r) => [losSeis(r.antes), losSeis(r.despues)])).toEqual([
        [TODOS_RESERVADOS, TODOS_RESERVADOS],
      ]);
      expect(corregidos[0]?.despues).not.toHaveProperty("cambiosGuardados");
    }
    await sinRastroDeLosSeis();
  });

  it("REQ-SUC-017: el descarte del hecho relevante, el inicio de los trabajos, la normalización y el cierre también figuran; el fundamento, sin valores", async () => {
    const suceso = await informado({
      clase: "accidente",
      gravedad: "accidente_grave",
      victimas: { fatales: 1, heridosGraves: 0, heridosLeves: 0 },
      interrumpe: true,
      categoria: "otros",
    });
    const url = `/sucesos/${suceso.id}`;
    const crear = (ruta: string, cuerpo: object, quien = A) => ok(entorno.pedir(quien, "POST", ruta, cuerpo), 201);
    await ok(
      entorno.pedir(A, "POST", `${url}/hecho-relevante/descarte`, {
        fundamento: "Lo pidió Ildefonso Fundamentos",
        version: 2,
      }),
    );
    await ok(
      entorno.pedir(A, "POST", `${url}/inicio-de-trabajos`, {
        inicioTrabajos: "2027-07-08T07:00:00-03:00",
        version: 3,
      }),
    );
    await crear(`${url}/normalizacion`, { normalizadoEn: "2027-07-08T08:00:00-03:00", version: 4 });
    const abierto = await crear(`${url}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null });
    for (const { tipo, firmas } of abierto.requisitos as { tipo: string; firmas: Cargo[] }[]) {
      const documento = await crear(`${url}/expediente/documentos`, { tipo, contenido: { hecho: "Hecho" } });
      for (const cargo of firmas) {
        const quien = { ...conCargos(A, { cargo }), id: `${A.id}-${cargo}` };
        await crear(`/sucesos/documentos/${documento.id}/firmas`, { firmante: cargo, version: 1 }, quien);
      }
    }
    const { version } = await ok(entorno.pedir(A, "GET", `${url}/expediente`));
    await ok(entorno.pedir(A, "POST", `${url}/expediente/presentar`, { version }));
    const informe = await crear(`${url}/investigacion`, {
      causas: ["Descuido de Jacinta Causas"],
      fundamentoSinMedidas: "Hecho de un tercero",
    });
    await ok(entorno.pedir(A, "POST", `/sucesos/investigaciones/${informe.id}/firma`, { version: 1 }));
    await ok(entorno.pedir(A, "POST", `${url}/cierre`, { version: 5 }));
    const cambios = await cambiosDe(suceso.id);
    expect(cambios).toEqual({
      2: AL_INFORMAR,
      3: { descarte_de_hecho_relevante: "sin valores" },
      4: { inicio_trabajos: [null, expect.any(String)] },
      5: { estado: ["informado", "normalizado"], normalizado_en: [null, expect.any(String)] },
      6: { estado: ["normalizado", "cerrado"], cerrado_en: [null, expect.any(String)] },
    });
    // Ni el fundamento, ni una causa de la investigación (que se puede reservar a mano, T1-494), ni quién cerró.
    expect(contenidoDe(await expediente(suceso.id))).not.toMatch(/Ildefonso|Jacinta|usuario:/);
    // T1-567: ni el alta, ni el paso a informado, ni ninguno de estos dejó el tren, el origen o el clima en la auditoría.
    await sinRastroDeLosSeis();
  });

  it("REQ-SUC-017: todo caso de uso que escribe la fila del suceso registra sus cambios", async () => {
    const carpeta = path.resolve(import.meta.dirname, "../aplicacion");
    const escriben: string[] = [];
    for (const archivo of (await readdir(carpeta)).filter((a) => !a.endsWith(".test.ts"))) {
      const codigo = await readFile(path.join(carpeta, archivo), "utf8");
      if (!/updateTable\("sucesos\.sucesos"\)|update sucesos\.sucesos\b/.test(codigo)) continue;
      escriben.push(archivo);
      // Función por función: en un archivo con dos, una no tapa a la otra.
      for (const funcion of codigo.split(/\n(?=(?:export )?(?:async )?function )/)) {
        if (!/updateTable\("sucesos\.sucesos"\)|update sucesos\.sucesos\b/.test(funcion)) continue;
        expect(funcion, archivo).toContain("await registrarCambiosDelSuceso(");
      }
    }
    expect(escriben.sort()).toEqual([
      "hechoRelevante.ts",
      "investigacion.ts",
      "normalizacion.ts",
      "revisionDeUbicaciones.ts",
      "sucesos.ts",
    ]);
  });
});

describe("lo que el expediente no afirma y quién lo ve", () => {
  it("REQ-SUC-017: el manifiesto dice desde cuándo se guardan los cambios, que una lista vacía no prueba que no los hubo y qué quiere decir una fila sin valores", async () => {
    const { id } = await alta();
    const paquete = await expediente(id);
    expect(filasDe(paquete)).toEqual([]);
    const { notas } = JSON.parse(paquete.archivos.find((a) => a.archivo === "manifiesto.json")?.contenido ?? "{}");
    // La misma que `@crm/sucesos/contratos` ofrece a la exportación completa.
    expect(notas).toEqual([NOTA_DE_LOS_CAMBIOS_DEL_SUCESO]);
    for (const parte of [
      TABLA,
      "desde el alta",
      "no dice si lo que decía antes ya se había informado",
      "no figuran en el expediente de un suceso",
      "no prueba que no haya habido cambios",
      "con_valores en false",
      // Solo de esta tabla: el valor vigente sale siempre en la del suceso, y la auditoría no los lleva (T1-567).
      "En esta tabla, los valores de tren",
      "solo con los datos reservados",
      ...CON_VALORES_RESERVADOS,
    ]) {
      expect(notas[0]).toContain(parte);
    }
    // También en la respuesta, y el contrato la declara.
    expect(paquete.manifiesto.notas).toEqual(notas);
  });

  it("REQ-SUC-017: cada parte de la magnitud y de un «no aplica» que admite la API está clasificada: una nueva sin clasificar falla acá", () => {
    type Esquema = { properties: Record<string, Esquema>; items: Esquema };
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, { patch: { requestBody: { content: Record<string, { schema: Esquema }> } } }>;
    };
    const { magnitud, noAplica } =
      paths["/sucesos/{id}"]?.patch.requestBody.content["application/json"]?.schema.properties ?? {};
    const partes = [
      ...Object.keys(magnitud?.properties ?? {}).map((parte) => `magnitud.${parte}`),
      ...Object.keys(noAplica?.items.properties ?? {}).map((parte) => `no_aplica[].${parte}`),
    ];
    const clasificadas = [CON_VALORES, CON_VALORES_RESERVADOS, SIN_VALORES, NO_SE_LISTAN].flat();
    expect(partes.sort()).toEqual(clasificadas.filter((c) => /[.[]/.test(c)).sort());
  });

  it("REQ-SUC-016: la exportación general los lleva con el alcance del suceso: otra empresa no los recibe", async () => {
    const suceso = await informado();
    await editar(suceso, { km: 5 });
    const ajeno = concesionarioDe(`${A.empresa}-ajena`);
    const delAjeno = await informado({}, ajeno);
    await editar(delAjeno, { km: 6 }, ajeno);
    const general = async (usuario: Usuario) =>
      filasDe(await ok(entorno.pedir(usuario, "GET", "/sucesos/exportacion?formato=json"))).map((f) => f.suceso_id);
    // De cada uno, el paso a informado y el km.
    expect(await general(A)).toEqual([suceso.id, suceso.id]);
    expect(await general(ajeno)).toEqual([delAjeno.id, delAjeno.id]);
  });
});

it("REQ-SUC-009: el rechazo de un suceso cerrado no cita el técnico 8.3: que no cambie más es una decisión nuestra", async () => {
  const { id } = await alta();
  await sql`update sucesos.sucesos set estado = 'cerrado', cerrado_en = now(), cerrado_por = 'usuario:so' where id = ${id}`.execute(
    entorno.db,
  );
  const r = await entorno.pedir(A, "POST", `/sucesos/${id}/investigacion`, {});
  expect(r.statusCode, r.body).toBe(409);
  expect(r.json().detail).toBe("Un suceso cerrado no cambia más");
});
