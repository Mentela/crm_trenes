// La verificación del inventario inicial cruza los registros encadenados de la auditoría con las filas del módulo y
// compara las columnas de la fila con el registro del congelamiento (REQ-BIE-006 y REQ-BIE-007; contrato 5.4.2, 9.6.7
// y 34.3; ADR 0017, D; T1-216), contra PostgreSQL real y el MinIO de `@crm/archivos/pruebas` (ADR 0006: sin mocks).
// Cada alteración se hace como dueño de la base con los triggers apagados: lo que haría quien quiera tapar algo.
import { randomUUID } from "node:crypto";
import type { Almacen, AlmacenS3 } from "@crm/archivos";
import { auditar, LIMITES_DEL_HISTORIAL } from "@crm/auditoria";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { Kysely, PostgresDialect } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  candadoDelActa,
  registrarComunicacionDeLaHuella,
  TOPE_DE_COMUNICACIONES,
} from "../aplicacion/actaDelInventario.ts";
import { cerrarInformeConjunto } from "../aplicacion/informesConjuntos.ts";
import { verificarInventarioInicial } from "../aplicacion/inventarioInicial.ts";
import {
  ACCION_DE_VERIFICACION_LIMITADA,
  TOPE_DE_VERIFICACION_DEL_INVENTARIO,
} from "../aplicacion/topeDeVerificacion.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  congelarPorHttp,
  type Entorno,
  levantarAlmacenDePrueba,
  pdfGuardado,
  prepararEntorno,
  USUARIOS,
} from "../entorno.test-utils.ts";

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;

/** Las claves que recibió `subir`. */
const subidas: string[] = [];
/** Las claves que se leyeron del almacén (T1-294: el 429 y el 404 no leen nada). */
const lecturas: string[] = [];

const almacenReal = () => (real as NonNullable<typeof real>).almacen;
const almacen: Almacen & Pick<AlmacenS3, "versionesDe"> = {
  prepararBucket: () => almacenReal().prepararBucket(),
  async subir(entrada) {
    subidas.push(entrada.clave);
    return almacenReal().subir(entrada);
  },
  leer(referencia) {
    lecturas.push(referencia.clave);
    return almacenReal().leer(referencia);
  },
  urlFirmada: (referencia) => almacenReal().urlFirmada(referencia),
  // T1-356: la verificación mira el historial de cada clave.
  versionesDe: (clave, opciones) => almacenReal().versionesDe(clave, opciones),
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
  {
    parte: "concesionario",
    representante: "Juan Gómez",
    documento: "DNI 20111222",
    cargo: "Apoderado",
    fecha: "2027-03-10",
  },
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
  return congelarPorHttp(entorno, {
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
    const guardado = await pdfGuardado(entorno.dbAdmin, acta.id);
    for (const [clave, motivo, enPalabras] of [
      ["Bienes/../Acta Firmada.pdf", "clave-invalida", "la clave que guarda la fila no es válida"],
      ["exportaciones/bienes/acta.pdf", "clave-de-otro-almacen", "la clave que guarda la fila es de otro almacén"],
    ] as const) {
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
          detalle: `PDF del acta ${acta.id}: ${enPalabras}`,
        }),
      );
      // La clave va en la auditoría, no en la respuesta (T1-356).
      expect(JSON.stringify(verificacion), clave).not.toContain(clave);
      const { rows } = await sql<{ archivos: unknown[] }>`
        select despues -> 'archivos' as archivos from auditoria.registro
         where accion = 'verificar' and recurso = ${`bienes.inventario-inicial/${inventario.id}`}
         order by secuencia desc limit 1`.execute(entorno.dbAdmin);
      expect(rows[0]?.archivos, clave).toContainEqual({
        comprobado: "pdf-del-acta",
        documentoId: acta.id,
        clave,
        version: guardado.version,
        motivos: [motivo],
      });
    }
    await saltandoTriggers("update bienes.actas_de_inventario_inicial set archivo_clave = $1 where id = $2", [
      guardado.clave,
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

// ---------------------------------------------------------------------------------------------------------------------
// T1-294: la verificación no crece sin cota ni frena la carga del acta y la comunicación de la huella.
// Corren después de los de la #300 (T1-216) y con otros usuarios o inventarios: los de arriba no cambian. El reloj del
// entorno es el inyectado: avanzarlo corre la ventana del tope.

const { llamadas: TOPE, ventanaSegundos: VENTANA } = TOPE_DE_VERIFICACION_DEL_INVENTARIO;

async function idDelInventario(empresa: string, linea: string): Promise<string> {
  const { rows } = await sql<{ id: string }>`
    select id from bienes.inventarios_iniciales where empresa_id = ${empresa} and linea = ${linea}`.execute(
    entorno.dbAdmin,
  );
  const id = rows[0]?.id;
  if (!id) throw new Error(`no hay inventario de ${empresa} en ${linea}`);
  return id;
}

/** Congela el inventario inicial de otra concesionaria en la línea: su informe lo cierra alguien con el rol reservado. */
async function congelarDeOtraEmpresa(linea: string, ramal: string): Promise<{ id: string }> {
  const otra = USUARIOS.otraEmpresa;
  const bien = await crear(
    "/bienes/inventario",
    {
      clase: "transferido",
      linea,
      tipo: "estacion",
      descripcion: `Estación del km 20 de ${linea} (otra concesionaria)`,
      ramal,
      km: 20,
      estado: "bueno",
    },
    otra,
  );
  await crear(
    "/bienes/relevamientos",
    {
      bienId: bien.id,
      existencia: "verificada",
      estadoFisico: "Bueno",
      estadoJuridico: "Dominio del Estado nacional",
      fecha: "2027-03-05",
      responsable: "Ana Pérez (CNRT)",
    },
    otra,
  );
  // El verificador de prueba no acepta el rol reservado fuera de la concesionaria (T1-86): el cierre va directo.
  await cerrarInformeConjunto(
    entorno.dependencias,
    { ...otra, roles: ["concesionario", "datos_reservados"] },
    { linea, motivo: `Cierre del informe inicial de ${linea} de otra concesionaria (contrato 6.1)` },
  );
  return congelarPorHttp(
    entorno,
    { linea, fechaDelActa: "2027-03-10", referenciaDelActa: `Acta de TdP ${linea} de otra N.º 1` },
    otra,
  );
}

const verificarComo = (usuario: Usuario, id: string) =>
  pedir(usuario, "POST", `${INVENTARIOS_INICIALES}/${id}/verificacion`);

async function filasDelTope(): Promise<{ usuario: string; inventario_id: string; tipo: string; en: Date }[]> {
  const { rows } = await sql<{ usuario: string; inventario_id: string; tipo: string; en: Date }>`
    select usuario, inventario_id, tipo, en from bienes.verificacion_del_inventario_intento order by id`.execute(
    entorno.dbAdmin,
  );
  return rows;
}

const delPar = (filas: Awaited<ReturnType<typeof filasDelTope>>, usuario: Usuario, id: string) =>
  filas.filter((f) => f.usuario === `usuario:${usuario.id}` && f.inventario_id === id);

async function registrosDeLaAuditoria(accion: string, id: string): Promise<number> {
  const { rows } = await sql<{ n: number }>`
    select count(*)::int as n from auditoria.registro
     where accion = ${accion} and recurso = ${`bienes.inventario-inicial/${id}`}`.execute(entorno.dbAdmin);
  return rows[0]?.n ?? 0;
}

/** Corre la ventana del tope entera, con el reloj inyectado. */
const pasarLaVentana = () => entorno.reloj.avanzar(VENTANA * 1000 + 1000);

describe("la verificación lee solo los registros encadenados del historial (T1-294, filtro de T1-293)", () => {
  it(`REQ-BIE-006: con más de ${LIMITES_DEL_HISTORIAL.registros} registros «verificar» previos, la verificación da lo mismo y lee una sola página del historial`, async () => {
    // El inventario de Urquiza de la concesionaria: con su acta y sus comunicaciones (los registros que sí se cruzan).
    const id = await idDelInventario("concesionaria", "urquiza");
    // La lectura del historial (`historialDelModulo`) es la única consulta con `where recurso = any(`: se cuentan las
    // consultas que la aplicación manda por una conexión de crm_app que las anota.
    let paginas = 0;
    const contando = new Kysely<TablasDeBienes>({
      dialect: new PostgresDialect({ pool: entorno.base.poolApp }),
      log: (evento) => {
        if (evento.level === "query" && evento.query.sql.includes("where recurso = any(")) paginas += 1;
      },
    });
    const deps = { ...entorno.dependencias, db: contando };
    const antes = await verificarInventarioInicial(deps, USUARIOS.colega, id);
    expect(paginas).toBe(1);
    await entorno.db.transaction().execute(async (trx) => {
      for (let i = 0; i <= LIMITES_DEL_HISTORIAL.registros; i++) {
        await auditar<TablasDeBienes>(trx, {
          actor: "usuario:u-relleno",
          accion: "verificar",
          recurso: `bienes.inventario-inicial/${id}`,
          despues: { relleno: i },
        });
      }
    });
    expect(await registrosDeLaAuditoria("verificar", id)).toBeGreaterThan(LIMITES_DEL_HISTORIAL.registros);
    paginas = 0;
    const despues = await verificarInventarioInicial(deps, USUARIOS.colega, id);
    expect(paginas).toBe(1);
    expect(despues).toEqual(antes);
    expect(despues.integro).toBe(true);
  });
});

describe("el tope de la verificación por usuario e inventario (T1-294)", () => {
  let belgrano: string;
  let urquiza: string;
  let deOtra: string;
  let deOtraUrquiza: string;

  beforeAll(async () => {
    belgrano = await idDelInventario("concesionaria", "belgrano");
    urquiza = await idDelInventario("concesionaria", "urquiza");
    deOtra = (await congelarDeOtraEmpresa("belgrano", "c3")).id;
    deOtraUrquiza = (await congelarDeOtraEmpresa("urquiza", "u1")).id;
    // Una ventana nueva: lo que verificaron los tests de arriba no cuenta.
    pasarLaVentana();
  });

  it(`REQ-BIE-006: la llamada ${TOPE + 1} del mismo usuario sobre el mismo inventario da 429 sin leer el almacén; la de otro usuario o de otro inventario, no; el rechazo se audita una vez por ventana; pasada la ventana vuelve a pasar`, async () => {
    for (let i = 0; i < TOPE; i++) {
      const respuesta = await verificarComo(USUARIOS.concesionario, belgrano);
      expect(respuesta.statusCode, respuesta.body).toBe(200);
    }
    const leidas = lecturas.length;
    const rechazosAntes = await registrosDeLaAuditoria(ACCION_DE_VERIFICACION_LIMITADA, belgrano);
    const verificacionesAntes = await registrosDeLaAuditoria("verificar", belgrano);
    const pasada = await verificarComo(USUARIOS.concesionario, belgrano);
    expect(pasada.statusCode, pasada.body).toBe(429);
    expect(pasada.json()).toMatchObject({ codigo: "demasiadas-verificaciones" });
    expect(lecturas).toHaveLength(leidas);
    expect(await registrosDeLaAuditoria(ACCION_DE_VERIFICACION_LIMITADA, belgrano)).toBe(rechazosAntes + 1);
    // Otro rechazo en la misma ventana: ni registro ni fila de intento.
    const intentos = delPar(await filasDelTope(), USUARIOS.concesionario, belgrano);
    expect((await verificarComo(USUARIOS.concesionario, belgrano)).statusCode).toBe(429);
    expect(lecturas).toHaveLength(leidas);
    expect(await registrosDeLaAuditoria(ACCION_DE_VERIFICACION_LIMITADA, belgrano)).toBe(rechazosAntes + 1);
    expect(await registrosDeLaAuditoria("verificar", belgrano)).toBe(verificacionesAntes);
    expect(delPar(await filasDelTope(), USUARIOS.concesionario, belgrano)).toEqual(intentos);
    expect(intentos.filter((f) => f.tipo === "intento")).toHaveLength(TOPE);
    // Otro usuario sobre el mismo inventario, y el mismo usuario sobre otro: pasan.
    expect((await verificarComo(USUARIOS.colega, belgrano)).statusCode).toBe(200);
    expect((await verificarComo(USUARIOS.concesionario, urquiza)).statusCode).toBe(200);
    // Pasada la ventana, con el reloj inyectado, vuelve a pasar.
    pasarLaVentana();
    expect((await verificarComo(USUARIOS.concesionario, belgrano)).statusCode).toBe(200);
  });

  it("REQ-BIE-006: pasada la ventana, las filas viejas de ese usuario e inventario se purgan: la tabla del tope no crece sin cota", async () => {
    // El test anterior dejó al concesionario sobre Belgrano con una sola verificación en esta ventana.
    const ahora = entorno.reloj.ahora().getTime();
    const filas = delPar(await filasDelTope(), USUARIOS.concesionario, belgrano);
    expect(filas).toEqual([expect.objectContaining({ tipo: "intento" })]);
    expect(filas.every((f) => f.en.getTime() > ahora - VENTANA * 1000)).toBe(true);
    // Otra ventana entera y otra vez el tope más uno: quedan a lo sumo `TOPE` intentos y una marca de rechazo.
    pasarLaVentana();
    for (let i = 0; i <= TOPE; i++) await verificarComo(USUARIOS.concesionario, belgrano);
    const despues = delPar(await filasDelTope(), USUARIOS.concesionario, belgrano);
    expect(despues.filter((f) => f.tipo === "intento")).toHaveLength(TOPE);
    expect(despues.filter((f) => f.tipo === "rechazo")).toHaveLength(1);
    const desde = entorno.reloj.ahora().getTime() - VENTANA * 1000;
    expect(despues.every((f) => f.en.getTime() > desde)).toBe(true);
  });

  it(`REQ-BIE-006: ${TOPE} + 3 llamadas simultáneas del mismo usuario sobre el mismo inventario dan exactamente ${TOPE} respuestas 200 y 3 429, ${TOPE} filas de intento y un solo registro de rechazo`, async () => {
    pasarLaVentana();
    const rechazosAntes = await registrosDeLaAuditoria(ACCION_DE_VERIFICACION_LIMITADA, deOtra);
    const respuestas = await Promise.all(
      Array.from({ length: TOPE + 3 }, () => verificarComo(USUARIOS.otraEmpresa, deOtra)),
    );
    const estados = respuestas.map((r) => r.statusCode).sort();
    expect(
      estados.filter((e) => e === 200),
      JSON.stringify(estados),
    ).toHaveLength(TOPE);
    expect(
      estados.filter((e) => e === 429),
      JSON.stringify(estados),
    ).toHaveLength(3);
    const filas = delPar(await filasDelTope(), USUARIOS.otraEmpresa, deOtra);
    expect(filas.filter((f) => f.tipo === "intento")).toHaveLength(TOPE);
    expect(filas.filter((f) => f.tipo === "rechazo")).toHaveLength(1);
    expect(await registrosDeLaAuditoria(ACCION_DE_VERIFICACION_LIMITADA, deOtra)).toBe(rechazosAntes + 1);
  });

  it("REQ-BIE-006: un inventario de otra empresa y un id inexistente dan el mismo 404, sin contar, sin auditar y sin leer el almacén; también con el tope agotado", async () => {
    const inexistente = `bii_${randomUUID()}`;
    const ajeno = belgrano; // de la concesionaria: para otra empresa es ajeno.
    const comprobar = async () => {
      const filas = await filasDelTope();
      const cabeza = await cabezaDeLaCadena();
      const leidas = lecturas.length;
      const respuestas = [
        await verificarComo(USUARIOS.otraEmpresa, ajeno),
        await verificarComo(USUARIOS.otraEmpresa, inexistente),
      ];
      for (const r of respuestas) expect(r.statusCode, r.body).toBe(404);
      const [deAjeno, deInexistente] = respuestas.map((r) => {
        const { instance: _instance, detail: _detail, ...resto } = r.json();
        return resto;
      });
      expect(deAjeno).toEqual(deInexistente);
      expect(await filasDelTope()).toEqual(filas);
      expect(await cabezaDeLaCadena()).toBe(cabeza);
      expect(lecturas).toHaveLength(leidas);
    };
    pasarLaVentana();
    await comprobar();
    // Con el tope agotado sobre un inventario propio, sigue dando 404 (no 429) por el ajeno y por el inexistente.
    for (let i = 0; i < TOPE; i++) expect((await verificarComo(USUARIOS.otraEmpresa, deOtra)).statusCode).toBe(200);
    expect((await verificarComo(USUARIOS.otraEmpresa, deOtra)).statusCode).toBe(429);
    await comprobar();
  });

  describe("sin el candado del acta", () => {
    beforeAll(async () => {
      pasarLaVentana();
      const acta = await pedir(USUARIOS.otraEmpresa, "POST", `${INVENTARIOS_INICIALES}/${deOtraUrquiza}/acta`, {
        archivo: comoPdf(`Acta de TdP ${deOtraUrquiza}, firmada`),
        constancias: CONSTANCIAS,
      });
      expect(acta.statusCode, acta.body).toBe(201);
    });

    const enBytes = (pedido: ReturnType<typeof pedidoDeComunicacion>) => ({
      ...pedido,
      constanciaDeEnvio: {
        tipo: pedido.constanciaDeEnvio.tipo,
        contenido: Buffer.from(pedido.constanciaDeEnvio.contenido, "base64"),
      },
    });

    /** Falla si la promesa tarda más que `ms`: la verificación no tiene que esperar el candado del acta. */
    const aTiempo = <T>(promesa: Promise<T>, ms = 10_000) =>
      Promise.race([
        promesa,
        new Promise<never>((_, rechazar) => setTimeout(() => rechazar(new Error(`tardó más de ${ms} ms`)), ms)),
      ]);

    async function esperandoUnCandado(): Promise<void> {
      for (let i = 0; i < 200; i++) {
        const { rows } = await sql<{ n: number }>`
          select count(*)::int as n from pg_stat_activity
           where datname = current_database() and wait_event_type = 'Lock'`.execute(entorno.dbAdmin);
        if ((rows[0]?.n ?? 0) > 0) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error("nadie quedó esperando un candado");
    }

    it("REQ-BIE-006: con el candado del acta tomado por otra transacción abierta, la verificación termina sin esperarla", async () => {
      let soltar: () => void = () => {};
      const suelto = new Promise<void>((r) => {
        soltar = r;
      });
      let tomado: () => void = () => {};
      const tomadoYa = new Promise<void>((r) => {
        tomado = r;
      });
      const otra = entorno.db.transaction().execute(async (trx) => {
        await candadoDelActa(trx, deOtraUrquiza);
        tomado();
        await suelto;
      });
      try {
        await tomadoYa;
        const respuesta = await aTiempo(verificarComo(USUARIOS.otraEmpresa, deOtraUrquiza));
        expect(respuesta.statusCode, respuesta.body).toBe(200);
        expect(respuesta.json()).toMatchObject({ integro: true, actaCargada: true });
      } finally {
        soltar();
        await otra;
      }
    });

    it("REQ-BIE-006: una comunicación a medias (fila y registro sin confirmar, con el candado del acta) no se ve: la verificación lee su foto y da íntegro sin ella; confirmada, la siguiente la ve", async () => {
      let soltar: () => void = () => {};
      const suelto = new Promise<void>((r) => {
        soltar = r;
      });
      let escrita: () => void = () => {};
      const escritaYa = new Promise<void>((r) => {
        escrita = r;
      });
      // La comunicación entera dentro de una transacción que el test deja abierta: toma el candado del acta, inserta
      // la fila y su registro `comunicar-huella`, y con él la cabeza de la cadena.
      const otra = entorno.db.transaction().execute(async (trx) => {
        await registrarComunicacionDeLaHuella(
          { ...entorno.dependencias, db: trx },
          USUARIOS.otraEmpresa,
          deOtraUrquiza,
          // El caso de uso recibe el PDF ya decodificado (la ruta decodifica el base64 del cuerpo).
          enBytes(pedidoDeComunicacion(["cnrt"])),
        );
        escrita();
        await suelto;
      });
      let verificacion: ReturnType<typeof verificarComo> | undefined;
      try {
        await escritaYa;
        verificacion = verificarComo(USUARIOS.otraEmpresa, deOtraUrquiza);
        // Lee sin esperar; lo único que espera es dejar su registro `verificar`, que toma la cabeza de la cadena
        // (`auditar`), en una transacción aparte después de leer: la otra la tiene hasta confirmar.
        await aTiempo(esperandoUnCandado());
      } finally {
        soltar();
        await otra;
      }
      const respuesta = await aTiempo(verificacion as ReturnType<typeof verificarComo>);
      expect(respuesta.statusCode, respuesta.body).toBe(200);
      expect(respuesta.json()).toMatchObject({ integro: true, comunicadaA: [] });
      const siguiente = await verificarComo(USUARIOS.otraEmpresa, deOtraUrquiza);
      expect(siguiente.statusCode, siguiente.body).toBe(200);
      expect(siguiente.json()).toMatchObject({ integro: true, comunicadaA: ["cnrt"] });
    });
  });
});
