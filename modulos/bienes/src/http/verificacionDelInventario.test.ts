// La verificación del inventario inicial cruza los registros encadenados de la auditoría con las filas del módulo y
// compara las columnas de la fila con el registro del congelamiento (REQ-BIE-006 y REQ-BIE-007; contrato 5.4.2, 9.6.7
// y 34.3; ADR 0017, D; T1-216), contra PostgreSQL real y el MinIO de `@crm/archivos/pruebas` (ADR 0006: sin mocks).
// Cada alteración se hace como dueño de la base con los triggers apagados: lo que haría quien quiera tapar algo.
import type { Almacen } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TOPE_DE_COMUNICACIONES } from "../aplicacion/actaDelInventario.ts";
import { type Entorno, levantarAlmacenDePrueba, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;

/** Las claves que recibió `subir`. */
const subidas: string[] = [];

const almacenReal = () => (real as NonNullable<typeof real>).almacen;
const almacen: Almacen = {
  prepararBucket: () => almacenReal().prepararBucket(),
  async subir(entrada) {
    subidas.push(entrada.clave);
    return almacenReal().subir(entrada);
  },
  leer: (referencia) => almacenReal().leer(referencia),
  urlFirmada: (referencia) => almacenReal().urlFirmada(referencia),
};

beforeAll(async () => {
  real = await levantarAlmacenDePrueba();
  entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", { almacen });
});

afterAll(async () => {
  await entorno?.cerrar();
  await real?.detener();
});

const INVENTARIOS_INICIALES = "/bienes/inventarios-iniciales";

async function pedir(usuario: Usuario, metodo: "GET" | "POST", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crear(url: string, cuerpo: Record<string, unknown>, usuario: Usuario = USUARIOS.concesionario) {
  const respuesta = await pedir(usuario, "POST", url, cuerpo);
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const comoPdf = (texto: string) => ({
  tipo: "application/pdf",
  contenido: Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`).toString("base64"),
});

const CONSTANCIAS = [
  { parte: "concesionario", representante: "Juan Gómez, DNI 20111222", cargo: "Apoderado", fecha: "2027-03-10" },
  { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-11" },
  { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-11" },
];

type Registro = { secuencia: number; huella: string };
type Comprobacion = { comprobado: string; contra: string; coincide: boolean; detalle: string };
type Verificacion = { integro: boolean; actaCargada: boolean; comprobaciones: Comprobacion[] };

/** Congela el inventario inicial de la línea con un bien relevado y el informe conjunto cerrado. */
async function congelar(linea: string, ramal: string): Promise<{ id: string; huella: string; registro: Registro }> {
  const bien = await crear("/bienes/inventario", {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: `Estación del km 20 de ${linea}`,
    ramal,
    km: 20,
    estado: "bueno",
  });
  await crear("/bienes/relevamientos", {
    bienId: bien.id,
    existencia: "verificada",
    estadoFisico: "Bueno",
    estadoJuridico: "Dominio del Estado nacional",
    fecha: "2027-03-05",
    responsable: "Ana Pérez (CNRT)",
  });
  await crear(
    "/bienes/informes-conjuntos",
    { linea, motivo: `Cierre del informe inicial de ${linea} (contrato 6.1)` },
    USUARIOS.reservado,
  );
  return crear(INVENTARIOS_INICIALES, {
    linea,
    fechaDelActa: "2027-03-10",
    referenciaDelActa: `Acta de TdP ${linea} N.º 1`,
  });
}

const cargarActa = (id: string) =>
  crear(`${INVENTARIOS_INICIALES}/${id}/acta`, {
    archivo: comoPdf(`Acta de TdP ${id}, firmada`),
    constancias: CONSTANCIAS,
  });

let numeroDeComunicacion = 0;
const pedidoDeComunicacion = (destinatarios: string[]) => {
  numeroDeComunicacion += 1;
  return {
    medio: "carta_documento",
    destinatarios,
    fechaDeEnvio: "2027-03-12",
    constanciaDeEnvio: comoPdf(`Carta documento CD ${numeroDeComunicacion} AR, con aviso de recepción`),
  };
};

const comunicar = (id: string, destinatarios: string[]) =>
  pedir(
    USUARIOS.concesionario,
    "POST",
    `${INVENTARIOS_INICIALES}/${id}/comunicaciones`,
    pedidoDeComunicacion(destinatarios),
  );

async function verificar(id: string): Promise<Verificacion> {
  const respuesta = await pedir(USUARIOS.cnrt, "POST", `${INVENTARIOS_INICIALES}/${id}/verificacion`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

const noCoinciden = (verificacion: Verificacion) => verificacion.comprobaciones.filter((c) => !c.coincide);

async function saltandoTriggers(sentencia: string, parametros: unknown[]) {
  const cliente = await entorno.base.pool.connect();
  try {
    await cliente.query("set session_replication_role = replica");
    await cliente.query(sentencia, parametros);
  } finally {
    await cliente.query("reset session_replication_role");
    cliente.release();
  }
}

async function cabezaDeLaCadena(): Promise<number> {
  const { rows } = await sql<{ cabeza: string }>`select max(secuencia) as cabeza from auditoria.registro`.execute(
    entorno.dbAdmin,
  );
  return Number(rows[0]?.cabeza);
}

describe("la verificación cruza los registros de la auditoría con las filas del acta y de las comunicaciones", () => {
  let inventario: { id: string };
  let acta: { id: string; registro: Registro };
  let comunicaciones: { id: string; registro: Registro }[];

  /** Apunta la fila de la comunicación a otro registro, verifica y la deja como estaba. */
  async function apuntando(comunicacion: { id: string; registro: Registro }, a: Registro): Promise<Verificacion> {
    await saltandoTriggers(
      "update bienes.comunicaciones_de_la_huella set auditoria_secuencia = $1, auditoria_huella = $2 where id = $3",
      [a.secuencia, a.huella, comunicacion.id],
    );
    try {
      return await verificar(inventario.id);
    } finally {
      await saltandoTriggers(
        "update bienes.comunicaciones_de_la_huella set auditoria_secuencia = $1, auditoria_huella = $2 where id = $3",
        [comunicacion.registro.secuencia, comunicacion.registro.huella, comunicacion.id],
      );
    }
  }

  beforeAll(async () => {
    inventario = await congelar("belgrano", "c3");
    acta = await cargarActa(inventario.id);
    comunicaciones = [];
    for (const destinatarios of [["cnrt"], ["concedente"], ["bcyl"]]) {
      const respuesta = await comunicar(inventario.id, destinatarios);
      expect(respuesta.statusCode, respuesta.body).toBe(201);
      comunicaciones.push(respuesta.json());
    }
    expect((await verificar(inventario.id)).integro).toBe(true);
  });

  it("REQ-BIE-006: una comunicación cuya fila apunta a un registro que no existe en la auditoría da no íntegro, con las secuencias en el detalle", async () => {
    const [primera] = comunicaciones as [{ id: string; registro: Registro }];
    const inexistente = (await cabezaDeLaCadena()) + 1000;
    const verificacion = await apuntando(primera, { secuencia: inexistente, huella: primera.registro.huella });
    expect(verificacion.integro).toBe(false);
    const detalles = noCoinciden(verificacion).map((c) => c.detalle);
    // La fila apunta a un registro que no está, y su registro quedó sin fila.
    expect(detalles.some((d) => d.includes(String(inexistente)))).toBe(true);
    expect(detalles.some((d) => d.includes(String(primera.registro.secuencia)))).toBe(true);
    expect(noCoinciden(verificacion).every((c) => c.comprobado === "constancia-de-envio")).toBe(true);
    // Vuelta a su registro, coincide otra vez.
    expect((await verificar(inventario.id)).integro).toBe(true);
  });

  it("REQ-BIE-006: una comunicación cuya fila apunta a otro registro de la cadena, con la huella de ese registro o con la que tenía, da no íntegro con su secuencia en el detalle", async () => {
    const [primera, segunda] = comunicaciones as [
      { id: string; registro: Registro },
      { id: string; registro: Registro },
    ];
    for (const huella of [segunda.registro.huella, primera.registro.huella]) {
      const verificacion = await apuntando(primera, { secuencia: segunda.registro.secuencia, huella });
      expect(verificacion.integro, huella).toBe(false);
      const sinFila = noCoinciden(verificacion).filter((c) => c.detalle.includes(String(primera.registro.secuencia)));
      expect(sinFila.length, JSON.stringify(verificacion.comprobaciones)).toBeGreaterThan(0);
      expect(sinFila[0]).toMatchObject({ comprobado: "constancia-de-envio", contra: "registro-de-la-comunicacion" });
    }
    // También al registro del acta, que es de otra acción: no es un registro «comunicar-huella» de este inventario.
    const alActa = await apuntando(primera, acta.registro);
    expect(alActa.integro).toBe(false);
    expect(noCoinciden(alActa).some((c) => c.detalle.includes(String(acta.registro.secuencia)))).toBe(true);
    expect((await verificar(inventario.id)).integro).toBe(true);
  });

  it("REQ-BIE-006: borrar una comunicación saltando los triggers da no íntegro: su registro en la auditoría quedó sin fila", async () => {
    const tercera = comunicaciones[2] as { id: string; registro: Registro };
    await saltandoTriggers("delete from bienes.comunicaciones_de_la_huella where id = $1", [tercera.id]);
    const verificacion = await verificar(inventario.id);
    expect(verificacion.integro).toBe(false);
    expect(noCoinciden(verificacion)).toEqual([
      expect.objectContaining({
        comprobado: "constancia-de-envio",
        contra: "registro-de-la-comunicacion",
        coincide: false,
        detalle: expect.stringContaining(`registro ${tercera.registro.secuencia}`),
      }),
    ]);
  });

  it("REQ-BIE-006: borrar el acta saltando los triggers da no íntegro aunque diga que no hay acta cargada", async () => {
    await saltandoTriggers("delete from bienes.actas_de_inventario_inicial where id = $1", [acta.id]);
    const verificacion = await verificar(inventario.id);
    expect(verificacion).toMatchObject({ integro: false, actaCargada: false });
    expect(noCoinciden(verificacion)).toContainEqual(
      expect.objectContaining({
        comprobado: "pdf-del-acta",
        contra: "registro-de-la-carga-del-acta",
        coincide: false,
        detalle: expect.stringContaining(`registro ${acta.registro.secuencia}`),
      }),
    );
  });
});

describe("la verificación compara las columnas de la fila con el registro del congelamiento, lee claves inválidas sin 500 y topea las comunicaciones", () => {
  let inventario: { id: string };

  /** Reescribe una columna de la fila (sin tocar el contenido ni su huella), verifica y la deja como estaba. */
  async function reescribiendo(columna: string, valor: unknown): Promise<Verificacion> {
    const { rows } = await sql<{ original: string }>`
      select ${sql.ref(columna)}::text as original from bienes.inventarios_iniciales where id = ${inventario.id}`.execute(
      entorno.dbAdmin,
    );
    const original = rows[0]?.original;
    await saltandoTriggers(`update bienes.inventarios_iniciales set ${columna} = $1 where id = $2`, [
      valor,
      inventario.id,
    ]);
    try {
      return await verificar(inventario.id);
    } finally {
      await saltandoTriggers(`update bienes.inventarios_iniciales set ${columna} = $1 where id = $2`, [
        original,
        inventario.id,
      ]);
    }
  }

  beforeAll(async () => {
    inventario = await congelar("urquiza", "u1");
    expect((await verificar(inventario.id)).integro).toBe(true);
  });

  it("REQ-BIE-006 y REQ-BIE-007: reescribir la fecha del acta sin tocar el contenido corre la línea de base de dos años y da no íntegro, nombrando la columna", async () => {
    const verificacion = await reescribiendo("fecha_del_acta", "2026-03-10");
    expect(verificacion.integro).toBe(false);
    expect(noCoinciden(verificacion)).toEqual([
      expect.objectContaining({
        comprobado: "contenido",
        contra: "registro-del-congelamiento",
        detalle: expect.stringMatching(/fecha_del_acta.*finDeLaLineaDeBase/),
      }),
    ]);
    // La huella del contenido sigue coincidiendo: el contenido no se tocó.
    expect(verificacion.comprobaciones).toContainEqual(
      expect.objectContaining({ contra: "huella-guardada", coincide: true }),
    );
    expect((await verificar(inventario.id)).integro).toBe(true);
  });

  it("REQ-BIE-006: reescribir la referencia del acta o la cantidad de bienes en discrepancia sin tocar el contenido da no íntegro, nombrando la columna", async () => {
    for (const [columna, valor] of [
      ["referencia_del_acta", "Acta de TdP urquiza N.º 2"],
      ["en_discrepancia", 1],
    ] as const) {
      const verificacion = await reescribiendo(columna, valor);
      expect(verificacion.integro, columna).toBe(false);
      expect(noCoinciden(verificacion), columna).toEqual([
        expect.objectContaining({ contra: "registro-del-congelamiento", detalle: expect.stringContaining(columna) }),
      ]);
    }
    expect((await verificar(inventario.id)).integro).toBe(true);
  });

  it("REQ-BIE-006: una clave inválida o de otro almacén en la fila del acta da no íntegro, no 500", async () => {
    const acta = await cargarActa(inventario.id);
    for (const clave of ["Bienes/../Acta Firmada.pdf", "exportaciones/bienes/acta.pdf"]) {
      await saltandoTriggers("update bienes.actas_de_inventario_inicial set archivo_clave = $1 where id = $2", [
        clave,
        acta.id,
      ]);
      const verificacion = await verificar(inventario.id);
      expect(verificacion.integro, clave).toBe(false);
      expect(noCoinciden(verificacion), clave).toContainEqual(
        expect.objectContaining({
          comprobado: "pdf-del-acta",
          contra: "almacen",
          detalle: expect.stringContaining(clave),
        }),
      );
    }
    await saltandoTriggers("update bienes.actas_de_inventario_inicial set archivo_clave = $1 where id = $2", [
      acta.archivo.clave,
      acta.id,
    ]);
    expect((await verificar(inventario.id)).integro).toBe(true);
  });

  it(`REQ-BIE-006: pasadas ${TOPE_DE_COMUNICACIONES} comunicaciones de la huella, la siguiente da 422 y no sube nada al almacén`, async () => {
    for (let i = 0; i < TOPE_DE_COMUNICACIONES; i++) {
      const respuesta = await comunicar(inventario.id, ["cnrt"]);
      expect(respuesta.statusCode, respuesta.body).toBe(201);
    }
    const antes = subidas.length;
    const pasada = await comunicar(inventario.id, ["concedente"]);
    expect(pasada.statusCode, pasada.body).toBe(422);
    expect(pasada.json()).toMatchObject({ codigo: "tope-de-comunicaciones" });
    expect(subidas).toHaveLength(antes);
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from bienes.comunicaciones_de_la_huella where inventario_id = ${inventario.id}`.execute(
      entorno.dbAdmin,
    );
    expect(rows[0]?.n).toBe(TOPE_DE_COMUNICACIONES);
  });
});
