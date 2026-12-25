// Importación de los anexos 1 a 3 del PBCP contra PostgreSQL real (ADR 0006), con `fastify.inject` y los fixtures de
// `fixtures/anexos/`: cada fila como bien transferido con su origen, duplicados y filas sin ubicar marcados sin
// descartarlos, coordenadas en grados, minutos y segundos convertidas, consulta 111, idempotencia, autorización por la
// línea, auditoría, outbox y lo que sostiene la base.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

let entorno: Entorno;

beforeAll(async () => {
  entorno = await prepararEntorno("2027-03-01T12:00:00-03:00");
});

afterAll(() => entorno?.cerrar());

const IMPORTACIONES = "/bienes/importaciones";
const INVENTARIO = "/bienes/inventario";

const fixture = (nombre: string) =>
  readFile(path.resolve(import.meta.dirname, "../../fixtures/anexos", nombre), "utf8");

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

type Informe = {
  importacionId: string;
  empresaId: string;
  linea: string;
  anexo: number;
  archivo: string;
  huella: string;
  filas: Record<string, number>;
  bienes: { pagina: number; fila: number; bienId: string; nuevo: boolean }[];
  entradas: {
    lineaDelArchivo: number;
    pagina: number | null;
    fila: number | null;
    texto: string;
    estado: string;
    motivo: string;
    detalle: string;
    bienId?: string;
  }[];
};

async function importar(
  anexo: number,
  archivo: string,
  contenido: string,
  usuario: Usuario = USUARIOS.concesionario,
  linea = "belgrano",
): Promise<Informe> {
  const respuesta = await pedir(usuario, "POST", IMPORTACIONES, { linea, anexo, archivo, contenido });
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const bienDe = (informe: Informe, pagina: number, fila: number) => {
  const encontrado = informe.bienes.find((b) => b.pagina === pagina && b.fila === fila);
  if (!encontrado) throw new Error(`sin bien en ${pagina}/${fila}`);
  return encontrado.bienId;
};

async function leer(id: string) {
  const respuesta = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}/${id}`);
  expect(respuesta.statusCode, respuesta.body).toBe(200);
  return respuesta.json();
}

async function raiz(id: string) {
  const { rows } = await sql<Record<string, unknown>>`
    select empresa_id, linea, origen_linea, origen_anexo, origen_pagina, origen_fila, origen_archivo, origen_texto,
           latitud_impresa, longitud_impresa, clave_de_duplicado, duplicado_de, sin_ubicar_motivo
      from bienes.bienes where id = ${id}`.execute(entorno.dbAdmin);
  return rows[0];
}

async function bienesDelAnexo(empresa: string, anexo: number) {
  const { rows } = await sql<{ n: string }>`
    select count(*)::text as n from bienes.bienes where empresa_id = ${empresa} and origen_anexo = ${anexo}`.execute(
    entorno.dbAdmin,
  );
  return Number(rows[0]?.n);
}

const motivos = (informe: Informe) => informe.entradas.map((e) => [e.pagina, e.fila, e.estado, e.motivo]);

describe("anexo 2: inmuebles aledaños", () => {
  let informe: Informe;

  beforeAll(async () => {
    informe = await importar(2, "PBCP Belgrano anexo 2.pdf", await fixture("belgrano-anexo2-p97.csv"));
  });

  it("REQ-BIE-002: cada fila queda como bien transferido de la empresa de quien importa, con su origen", async () => {
    expect(informe).toMatchObject({
      empresaId: "concesionaria",
      linea: "belgrano",
      anexo: 2,
      archivo: "PBCP Belgrano anexo 2.pdf",
      huella: expect.stringMatching(/^[0-9a-f]{64}$/),
      filas: { leidas: 6, cargadas: 6, yaCargadas: 0, sinUbicar: 2, duplicadas: 1, excluidas: 0, rechazadas: 0 },
    });
    expect(informe.bienes.map((b) => [b.pagina, b.fila, b.nuevo])).toEqual(
      [1, 2, 3, 4, 5, 6].map((fila) => [97, fila, true]),
    );
    const guemes = bienDe(informe, 97, 1);
    expect(await leer(guemes)).toMatchObject({
      id: guemes,
      empresaId: "concesionaria",
      version: 1,
      clase: "transferido",
      linea: "belgrano",
      tipo: "inmueble",
      descripcion: "GÜEMES (ramal C, SALTA, OPERATIVO): TALLERES SUPERFICIE TOTAL 386.000 M2 (cotejar)",
      ramal: null,
      km: null,
      autor: "usuario:u-concesionario",
    });
    expect(await raiz(guemes)).toMatchObject({
      empresa_id: "concesionaria",
      origen_linea: "belgrano",
      origen_anexo: 2,
      origen_pagina: 97,
      origen_fila: 1,
      origen_archivo: "PBCP Belgrano anexo 2.pdf",
      origen_texto: `97;1;GÜEMES;C;SALTA;OPERATIVO;24°40'12" S;65°02'54" W;TALLERES SUPERFICIE TOTAL 386.000 M2 (cotejar)`,
      duplicado_de: null,
      sin_ubicar_motivo: null,
    });
  });

  it("REQ-BIE-002: las coordenadas en grados, minutos y segundos quedan en decimales junto a las impresas", async () => {
    const metan = bienDe(informe, 97, 2);
    const { coordenadas } = await leer(metan);
    expect(coordenadas.lat).toBeCloseTo(-(25 + 29 / 60 + 36.5 / 3600), 9);
    expect(coordenadas.lon).toBeCloseTo(-(64 + 58 / 60 + 12 / 3600), 9);
    expect(await raiz(metan)).toMatchObject({
      latitud_impresa: "25° 29' 36,5'' S",
      longitud_impresa: "64° 58' 12'' W",
    });
  });

  it("REQ-BIE-002: la fila con el mismo nombre y coordenadas entra igual, marcada como duplicado de la primera", async () => {
    const guemes = bienDe(informe, 97, 1);
    const repetido = bienDe(informe, 97, 5);
    expect(repetido).not.toBe(guemes);
    expect(await raiz(repetido)).toMatchObject({ duplicado_de: guemes });
    expect(await leer(repetido)).toMatchObject({ tipo: "inmueble", descripcion: expect.stringContaining("GALPON") });
    expect(informe.entradas).toContainEqual(
      expect.objectContaining({
        pagina: 97,
        fila: 5,
        estado: "observada",
        motivo: "duplicado",
        bienId: repetido,
        detalle: expect.stringContaining(guemes),
      }),
    );
  });

  it("REQ-BIE-002: la fila sin coordenadas o con una ilegible entra sin ubicar, por línea, con el motivo", async () => {
    const sanCarlos = bienDe(informe, 97, 4);
    const pichanal = bienDe(informe, 97, 6);
    expect(await leer(sanCarlos)).toMatchObject({ ramal: null, km: null, coordenadas: null, sinUbicar: true });
    expect(await leer(pichanal)).toMatchObject({ coordenadas: null, sinUbicar: true });
    expect(await raiz(pichanal)).toMatchObject({
      latitud_impresa: "23 grados sur",
      sin_ubicar_motivo: expect.stringContaining("23 grados sur"),
    });
    expect(motivos(informe)).toEqual([
      [97, 4, "observada", "sin-ubicar"],
      [97, 5, "observada", "duplicado"],
      [97, 6, "observada", "sin-ubicar"],
    ]);
    // Un bien ubicado no lleva la marca.
    expect(await leer(bienDe(informe, 97, 1))).not.toHaveProperty("sinUbicar");
  });

  it("REQ-BIE-002: importar dos veces el mismo archivo no duplica bienes y da las mismas observaciones", async () => {
    const otra = await importar(2, "PBCP Belgrano anexo 2.pdf", await fixture("belgrano-anexo2-p97.csv"));
    expect(otra.importacionId).not.toBe(informe.importacionId);
    expect(otra.huella).toBe(informe.huella);
    expect(otra.filas).toEqual({ ...informe.filas, cargadas: 0, yaCargadas: 6 });
    expect(otra.bienes).toEqual(informe.bienes.map((b) => ({ ...b, nuevo: false })));
    expect(otra.entradas).toEqual(informe.entradas);
    expect(await bienesDelAnexo("concesionaria", 2)).toBe(6);
  });

  it("REQ-BIE-002: una fila ya cargada que llega con otros datos no pisa el bien: queda rechazada en el informe", async () => {
    const contenido = [
      "pagina;fila;nombre;ramal;provincia;estado;latitud;longitud;descripcion",
      `97;1;GÜEMES;C;SALTA;OPERATIVO;24°40'12" S;65°02'54" W;OTRA DESCRIPCION`,
      `98;1;TALAVERA;C15;SALTA;NO OPERATIVO;25°28' S;63°47' W;ZONA DE VIA (cotejar)`,
    ].join("\n");
    const otra = await importar(2, "anexo 2 corregido", contenido);
    expect(otra.filas).toMatchObject({ leidas: 2, cargadas: 1, yaCargadas: 0, rechazadas: 1 });
    expect(otra.entradas).toEqual([
      expect.objectContaining({
        pagina: 97,
        fila: 1,
        estado: "rechazada",
        motivo: "fila-ya-cargada-con-otros-datos",
        bienId: bienDe(informe, 97, 1),
      }),
    ]);
    expect((await leer(bienDe(informe, 97, 1))).descripcion).toContain("TALLERES");
    expect(await bienesDelAnexo("concesionaria", 2)).toBe(7);
  });

  it("REQ-BIE-002: un bien sin ubicar deja de estarlo cuando se le da una ubicación", async () => {
    const sanCarlos = bienDe(informe, 97, 4);
    const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${INVENTARIO}/${sanCarlos}`, {
      version: 1,
      coordenadas: { lat: -25.1, lon: -64.9 },
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).not.toHaveProperty("sinUbicar");
    expect(respuesta.json()).toMatchObject({ version: 2, coordenadas: { lat: -25.1, lon: -64.9 } });
    // El origen y el motivo de la importación quedan como estaban: son historia.
    expect(await raiz(sanCarlos)).toMatchObject({ origen_fila: 4, sin_ubicar_motivo: expect.any(String) });
    const { rows } = await sql<{ datos: { cambios: string[]; sinUbicar?: boolean } }>`
      select datos from eventos.outbox
       where tipo = 'bienes.bien-modificado' and datos->>'bienId' = ${sanCarlos}`.execute(entorno.dbAdmin);
    expect(rows[0]?.datos.cambios).toEqual(expect.arrayContaining(["coordenadas", "sinUbicar"]));
    expect(rows[0]?.datos).not.toHaveProperty("sinUbicar");
    // Editar otro campo de un bien sin ubicar lo deja sin ubicar.
    const pichanal = bienDe(informe, 97, 6);
    const editado = await pedir(USUARIOS.concesionario, "PATCH", `${INVENTARIO}/${pichanal}`, {
      version: 1,
      descripcion: "PICHANAL: zona de vía",
    });
    expect(editado.statusCode, editado.body).toBe(200);
    expect(editado.json()).toMatchObject({ version: 2, sinUbicar: true, coordenadas: null });
  });
});

describe("anexo 3: vehículos y máquinas viales", () => {
  let informe: Informe;

  beforeAll(async () => {
    informe = await importar(3, "PBCP Belgrano anexo 3.pdf", await fixture("belgrano-anexo3-p103-105.csv"));
  });

  it("REQ-BIE-002: los vehículos y las máquinas viales quedan por línea, con la misma patente marcada como duplicado", async () => {
    expect(informe.filas).toEqual({
      leidas: 6,
      cargadas: 6,
      yaCargadas: 0,
      sinUbicar: 0,
      duplicadas: 1,
      excluidas: 0,
      rechazadas: 0,
    });
    expect(await leer(bienDe(informe, 103, 1))).toMatchObject({
      clase: "transferido",
      tipo: "vehiculo",
      linea: "belgrano",
      ramal: null,
      descripcion: "CAMION BIVIAL IVECO TECTOR 170E28 2017, patente AA000AA",
    });
    expect(await leer(bienDe(informe, 105, 1))).toMatchObject({ tipo: "maquina_vial" });
    expect(await raiz(bienDe(informe, 103, 4))).toMatchObject({
      clave_de_duplicado: "patente:AA000AA",
      duplicado_de: bienDe(informe, 103, 1),
    });
  });

  it("REQ-BIE-002: lo que lista el anexo 3 se da de alta como transferido aunque nombre un equipo de la consulta 111", async () => {
    expect(motivos(informe)).toEqual([[103, 4, "observada", "duplicado"]]);
    const contenido = [
      "pagina;fila;rubro;patente;marca;modelo;anio;tipo;cantidad",
      "200;1;MAQUINAS VIALES;;;ZORRA MOTORIZADA;;ZORRA;1",
      "200;2;MAQUINAS VIALES;;;GUINCHE;;GUINCHE PARA DESCARRILAMIENTOS;1",
    ].join("\n");
    // Belgrano: rige el anexo III, así que se cargan; la consulta 111 no los confirma y quedan observados.
    const belgrano = await importar(3, "PBCP Belgrano anexo 3 (equipos)", contenido);
    expect(belgrano.filas).toMatchObject({ leidas: 2, cargadas: 2, excluidas: 0, rechazadas: 0 });
    expect(motivos(belgrano)).toEqual([
      [200, 1, "observada", "consulta-111"],
      [200, 2, "observada", "consulta-111"],
    ]);
    expect(await leer(bienDe(belgrano, 200, 1))).toMatchObject({
      clase: "transferido",
      tipo: "maquina_vial",
      linea: "belgrano",
      descripcion: "ZORRA ZORRA MOTORIZADA, 1 unidad sin número de serie",
    });
    // Urquiza: la consulta 111 es solo de Belgrano; la fila del anexo se carga sin observación.
    const urquiza = await importar(3, "PBCP Urquiza anexo 3", contenido, USUARIOS.concesionario, "urquiza");
    expect(urquiza.filas).toMatchObject({ leidas: 2, cargadas: 2, excluidas: 0 });
    expect(urquiza.entradas).toEqual([]);
    expect(await leer(bienDe(urquiza, 200, 1))).toMatchObject({ clase: "transferido", linea: "urquiza" });
  });

  it("REQ-BIE-002: la misma patente en otro archivo de la empresa también es un duplicado", async () => {
    const contenido = [
      "pagina;fila;rubro;patente;marca;modelo;anio;tipo;cantidad",
      "104;1;VEHICULOS DE CALLE;AA 000 AA;IVECO;TECTOR;2017;CAMION BIVIAL;",
    ].join("\n");
    const otra = await importar(3, "anexo 3 p. 104", contenido);
    expect(await raiz(bienDe(otra, 104, 1))).toMatchObject({ duplicado_de: bienDe(informe, 103, 1) });
    expect(otra.filas).toMatchObject({ cargadas: 1, duplicadas: 1 });
  });

  it("REQ-BIE-002: publica cada bien y la importación en el outbox, y audita la importación", async () => {
    const { rows } = await sql<{ datos: Record<string, unknown>; version: number }>`
      select datos, version from eventos.outbox
       where tipo = 'bienes.anexo-importado' and datos->>'importacionId' = ${informe.importacionId}`.execute(
      entorno.dbAdmin,
    );
    expect(rows).toEqual([
      {
        version: 1,
        datos: {
          importacionId: informe.importacionId,
          empresaId: "concesionaria",
          linea: "belgrano",
          anexo: 3,
          // T1-499: el nombre lo escribe quien importa y puede nombrar a una persona.
          archivo: "[reservado]",
          huella: informe.huella,
          filas: informe.filas,
          bienesNuevos: informe.bienes.map((b) => b.bienId),
          autor: "usuario:u-concesionario",
        },
      },
    ]);
    const { rows: registrados } = await sql<{ n: string }>`
      select count(*)::text as n from eventos.outbox
       where tipo = 'bienes.bien-registrado' and datos->>'bienId' = any(${informe.bienes.map((b) => b.bienId)}::text[])`.execute(
      entorno.dbAdmin,
    );
    expect(registrados[0]?.n).toBe("6");
    const { rows: auditados } = await sql<{ accion: string; actor: string }>`
      select accion, actor from auditoria.registro
       where recurso = ${`bienes.importacion/${informe.importacionId}`}`.execute(entorno.dbAdmin);
    expect(auditados).toEqual([{ accion: "crear", actor: "usuario:u-concesionario" }]);
  });
});

describe("anexo 1: red y estado de las vías", () => {
  it("REQ-BIE-002: la vía del anexo I queda en su ramal y km; la que la red no ubica, sin ubicar; el total no es un bien", async () => {
    const informe = await importar(1, "PBCP Belgrano anexo 1.pdf", await fixture("belgrano-anexo1-p22.csv"));
    expect(informe.filas).toMatchObject({ leidas: 4, cargadas: 3, sinUbicar: 2, excluidas: 1 });
    const c14 = await leer(bienDe(informe, 22, 1));
    expect(c14).toMatchObject({ tipo: "via", ramal: "c14", km: 10, tramoId: "trm_c14" });
    expect(c14).not.toHaveProperty("sinUbicar");
    expect(await leer(bienDe(informe, 22, 2))).toMatchObject({ ramal: null, km: null, sinUbicar: true });
    expect(informe.entradas).toEqual([
      expect.objectContaining({ fila: 2, motivo: "sin-ubicar", detalle: expect.stringContaining("anexo I") }),
      expect.objectContaining({ fila: 3, motivo: "sin-ubicar", detalle: "El ramal cc no está en la red" }),
      expect.objectContaining({ fila: 60, estado: "excluida", motivo: "fila-de-total" }),
    ]);
    // La red se consulta a la fecha argentina de hoy y dentro de la transacción.
    expect(entorno.consultas).toContainEqual({ ramal: "c14", km: 10, fecha: "2027-03-01", enTransaccion: true });
  });

  it("REQ-BIE-002: un ramal de otra línea no ubica la vía", async () => {
    const contenido = ["pagina;fila;ramal;entre;km_desde;km_hasta;situacion", "30;1;U1;Prueba;1,000;2,000;"].join("\n");
    const informe = await importar(1, "anexo 1 con un ramal de Urquiza", contenido);
    expect(informe.entradas).toEqual([
      expect.objectContaining({ motivo: "sin-ubicar", detalle: "El ramal u1 es de la línea urquiza, no de belgrano" }),
    ]);
  });
});

describe("autorización y entrada", () => {
  const anexo3 =
    "pagina;fila;rubro;patente;marca;modelo;anio;tipo;cantidad\n1;1;VEHICULOS DE CALLE;ZZ999ZZ;FORD;F100;1990;CAMIONETA;";
  const cuerpo = { linea: "belgrano", anexo: 3, archivo: "a.csv", contenido: anexo3 };

  it("REQ-BIE-002: importar a una línea fuera del alcance de quien importa se rechaza con 404", async () => {
    for (const usuario of [USUARIOS.soloUrquiza, USUARIOS.subcontratistaC3]) {
      const respuesta = await pedir(usuario, "POST", IMPORTACIONES, cuerpo);
      expect(respuesta.statusCode, usuario.id).toBe(404);
    }
    const { rows } = await sql<{ n: string }>`
      select count(*)::text as n from bienes.bienes where clave_de_duplicado = 'patente:ZZ999ZZ'`.execute(
      entorno.dbAdmin,
    );
    expect(rows[0]?.n).toBe("0");
  });

  it("REQ-BIE-002: otra empresa importa el mismo anexo como bienes propios, sin duplicar los de la primera", async () => {
    const informe = await importar(
      3,
      "PBCP Belgrano anexo 3.pdf",
      await fixture("belgrano-anexo3-p103-105.csv"),
      USUARIOS.otraEmpresa,
    );
    expect(informe).toMatchObject({ empresaId: "otra-concesionaria", filas: { cargadas: 6, duplicadas: 1 } });
    const { rows } = await sql<{ empresa_id: string; duplicado_de: string | null }>`
      select empresa_id, duplicado_de from bienes.bienes where id = ${bienDe(informe, 103, 4)}`.execute(
      entorno.dbAdmin,
    );
    expect(rows[0]).toEqual({ empresa_id: "otra-concesionaria", duplicado_de: bienDe(informe, 103, 1) });
    // La concesionaria no ve los bienes de la otra empresa.
    const ajeno = await pedir(USUARIOS.concesionario, "GET", `${INVENTARIO}/${bienDe(informe, 103, 1)}`);
    expect(ajeno.statusCode).toBe(404);
  });

  it("sin token, 401; con un rol que no escribe, 403", async () => {
    expect((await pedir(null, "POST", IMPORTACIONES, cuerpo)).statusCode).toBe(401);
    expect((await pedir(USUARIOS.cnrt, "POST", IMPORTACIONES, cuerpo)).statusCode).toBe(403);
  });

  it("una entrada mal formada da 400; una línea que no está en la red o un archivo sin encabezado, 422", async () => {
    expect((await pedir(USUARIOS.concesionario, "POST", IMPORTACIONES, { ...cuerpo, anexo: 4 })).statusCode).toBe(400);
    const { contenido: _, ...sinContenido } = cuerpo;
    expect((await pedir(USUARIOS.concesionario, "POST", IMPORTACIONES, sinContenido)).statusCode).toBe(400);
    const sinLinea = await pedir(USUARIOS.concesionario, "POST", IMPORTACIONES, { ...cuerpo, linea: "mitre" });
    expect(sinLinea.statusCode).toBe(422);
    expect(sinLinea.json().codigo).toBe("linea-inexistente");
    const sinEncabezado = await pedir(USUARIOS.concesionario, "POST", IMPORTACIONES, {
      ...cuerpo,
      contenido: "1;1;VEHICULOS DE CALLE;ZZ999ZZ",
    });
    expect(sinEncabezado.statusCode).toBe(422);
    expect(sinEncabezado.json().codigo).toBe("planilla-invalida");
    const sinArchivo = await pedir(USUARIOS.concesionario, "POST", IMPORTACIONES, { ...cuerpo, archivo: "  " });
    expect(sinArchivo.statusCode).toBe(422);
    expect(sinArchivo.json().codigo).toBe("importacion-invalida");
    const conNulo = await pedir(USUARIOS.concesionario, "POST", IMPORTACIONES, { ...cuerpo, archivo: "a\u0000.csv" });
    expect(conNulo.statusCode).toBe(422);
    expect(conNulo.json().codigo).toBe("importacion-invalida");
  });

  it("la ruta está en el OpenAPI con sus errores", async () => {
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { summary: string; responses: Record<string, unknown> }>>;
    };
    expect(Object.keys(documento.paths[IMPORTACIONES] ?? {})).toEqual(["post"]);
    expect(documento.paths[IMPORTACIONES]?.post?.summary).toContain("REQ-BIE-002");
    expect(Object.keys(documento.paths[IMPORTACIONES]?.post?.responses ?? {})).toEqual([
      "201",
      "400",
      "401",
      "403",
      "404",
      "422",
    ]);
  });
});

describe("lo que sostiene la base", () => {
  it("REQ-BIE-002: el origen de un bien en los anexos no cambia y una fila es un solo bien por empresa", async () => {
    const { rows } = await sql<{ id: string }>`
      select id from bienes.bienes where origen_anexo = 2 and origen_pagina = 97 and origen_fila = 1`.execute(
      entorno.dbAdmin,
    );
    const id = rows[0]?.id as string;
    await expect(
      sql`update bienes.bienes set origen_fila = 9 where id = ${id}`.execute(entorno.dbAdmin),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      sql`update bienes.bienes set duplicado_de = null, sin_ubicar_motivo = 'x' where id = ${id}`.execute(
        entorno.dbAdmin,
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      sql`insert into bienes.bienes (id, empresa_id, linea, registrado_por, registrado_en, actualizado_en,
            origen_linea, origen_anexo, origen_pagina, origen_fila, origen_archivo, origen_texto)
          values ('bie_00000000-0000-4000-8000-000000000001', 'concesionaria', 'belgrano', 'usuario:u', now(), now(),
            'belgrano', 2, 97, 1, 'x', 'x')`.execute(entorno.dbAdmin),
    ).rejects.toMatchObject({ code: "23505" });
    // Un origen a medias, o marcas sin origen, tampoco.
    await expect(
      sql`insert into bienes.bienes (id, empresa_id, linea, registrado_por, registrado_en, actualizado_en,
            origen_linea, origen_anexo)
          values ('bie_00000000-0000-4000-8000-000000000002', 'concesionaria', 'belgrano', 'usuario:u', now(), now(),
            'belgrano', 2)`.execute(entorno.dbAdmin),
    ).rejects.toMatchObject({ code: "23514" });
    await expect(
      sql`insert into bienes.bienes (id, empresa_id, linea, registrado_por, registrado_en, actualizado_en,
            sin_ubicar_motivo)
          values ('bie_00000000-0000-4000-8000-000000000003', 'concesionaria', 'belgrano', 'usuario:u', now(), now(),
            'x')`.execute(entorno.dbAdmin),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("REQ-BIE-002: una versión sin ubicar va por línea, y un vehículo nunca queda sin ubicar", async () => {
    const id = "bie_00000000-0000-4000-8000-000000000004";
    await sql`insert into bienes.bienes (id, empresa_id, linea, registrado_por, registrado_en, actualizado_en)
              values (${id}, 'concesionaria', 'belgrano', 'usuario:u', now(), now())`.execute(entorno.dbAdmin);
    const version = (tipo: string, ramal: string | null, km: number | null) =>
      sql`insert into bienes.versiones_bien (bien_id, numero, empresa_id, clase, linea, tipo, descripcion, ramal, km,
            sin_ubicar, autor, vigente_desde)
          values (${id}, 1, 'concesionaria', 'transferido', 'belgrano', ${tipo}, 'x', ${ramal}, ${km}, true,
            'usuario:u', now())`.execute(entorno.dbAdmin);
    await expect(version("vehiculo", null, null)).rejects.toMatchObject({ code: "23514" });
    await expect(version("via", "c3", 10)).rejects.toMatchObject({ code: "23514" });
    await version("via", null, null);
  });
});
