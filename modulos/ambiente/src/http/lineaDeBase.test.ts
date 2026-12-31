// Rutas de la línea de base contra PostgreSQL + PostGIS y S3 reales (ADR 0006), con `fastify.inject`: alta con fotos,
// reglas de captura y de la TdP, ubicación en la red, autorización por recurso, edición, auditoría y outbox.
import { huellaSha256 } from "@crm/archivos";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONCESION, type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif, jpegSinExif, pngMinimo } from "../pruebas.test-utils.ts";

let entorno: Entorno;
let semilla = 0;

beforeAll(async () => {
  entorno = await prepararEntorno();
});

afterAll(() => entorno?.cerrar());

const PUNTOS = "/ambiente/linea-de-base/puntos";
const PASIVOS = "/ambiente/linea-de-base/pasivos";

/** Una foto JPEG con EXIF de antes de la TdP y huella única. */
const fotoConExif = (fechaHora = "2027:01:10 10:30:00") => {
  const bytes = jpegConExif({
    fechaHora,
    desfase: "-03:00",
    posicion: { lat: -26.75, lon: -65.2 },
    relleno: ++semilla,
  });
  return { bytes, cuerpo: { tipo: "image/jpeg", contenido: enBase64(bytes) } };
};

const nuevoPunto = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  km: 5.25,
  descripcion: "Alcantarilla con residuos acumulados",
  relevadoEl: "2027-01-10",
  fotos: [fotoConExif().cuerpo],
  ...cambios,
});

const nuevoPasivo = (cambios: Record<string, unknown> = {}) => ({
  linea: "belgrano",
  ramal: "c3",
  kmInicio: 2,
  kmFin: 2.4,
  tipo: "basural",
  extensionEstimadaM: 400,
  relevadoEl: "2027-01-12",
  fotos: [fotoConExif().cuerpo],
  ...cambios,
});

async function pedir(usuario: Usuario | null, metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: unknown) {
  return entorno.app.inject({
    method: metodo,
    url,
    headers: usuario ? { authorization: `Bearer ${await entorno.token(usuario)}` } : {},
    ...(cuerpo === undefined ? {} : { payload: cuerpo as object }),
  });
}

async function crearPunto(usuario: Usuario = USUARIOS.concesionario, cambios: Record<string, unknown> = {}) {
  const respuesta = await pedir(usuario, "POST", PUNTOS, nuevoPunto(cambios));
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

async function crearPasivo(usuario: Usuario = USUARIOS.concesionario, cambios: Record<string, unknown> = {}) {
  const respuesta = await pedir(usuario, "POST", PASIVOS, nuevoPasivo(cambios));
  expect(respuesta.statusCode, respuesta.body).toBe(201);
  return respuesta.json();
}

const campos = (respuesta: { json(): { errores?: { campo: string }[] } }) =>
  (respuesta.json().errores ?? []).map((e) => e.campo);

async function eventos(tipo: string, clave: string, id: string) {
  const { rows } = await sql<{ datos: Record<string, unknown> }>`
    select datos from eventos.outbox where tipo = ${tipo} and datos->>${clave} = ${id} order by seq`.execute(
    entorno.dbDuena,
  );
  return rows.map((r) => r.datos);
}

async function auditados(recurso: string) {
  const { rows } = await sql<{ accion: string; actor: string }>`
    select accion, actor from auditoria.registro where recurso = ${recurso} order by secuencia`.execute(
    entorno.dbDuena,
  );
  return rows;
}

describe("alta de un punto de la línea de base", () => {
  it("REQ-AMB-001: guarda línea, ramal, km, coordenadas POSGAR 07, descripción y la foto con su huella SHA-256", async () => {
    const foto = fotoConExif("2027:01:10 10:30:00");
    const respuesta = await pedir(USUARIOS.concesionario, "POST", PUNTOS, nuevoPunto({ fotos: [foto.cuerpo] }));
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    const punto = respuesta.json();
    expect(respuesta.headers.location).toBe(`${PUNTOS}/${punto.id}`);
    expect(punto).toMatchObject({
      id: expect.stringMatching(/^pto_/),
      empresaId: "concesionaria",
      linea: "belgrano",
      ramal: "c3",
      km: 5.25,
      descripcion: "Alcantarilla con residuos acumulados",
      relevadoEl: "2027-01-10",
      version: 1,
      registradoPor: "usuario:u-concesionario",
    });
    // Coordenadas derivadas de plataforma/red en la faja de POSGAR 07 que corresponde (lon −65,2 → faja 3, EPSG 5345).
    expect(punto.coordenadas.posgar07).toMatchObject({ faja: 3, epsg: 5345 });
    expect(punto.coordenadas.wgs84.lon).toBeCloseTo(-65.2, 4);
    expect(punto.coordenadas.wgs84.lat).toBeGreaterThan(-26.8);
    expect(punto.fotos).toHaveLength(1);
    expect(punto.fotos[0]).toMatchObject({
      huella: huellaSha256(foto.bytes),
      tipo: "image/jpeg",
      tamano: foto.bytes.length,
      tomadaEn: "2027-01-10T13:30:00.000Z",
      origenFecha: "archivo",
      origenPosicion: "archivo",
    });

    // La foto quedó en el almacén con bloqueo de objetos y su contenido coincide con la huella registrada.
    const guardada = await entorno.dependencias.almacen.leer({
      clave: punto.fotos[0].clave,
      version: punto.fotos[0].version,
    });
    expect(guardada.huella).toBe(huellaSha256(foto.bytes));
  });

  it("REQ-AMB-001: la fecha y la posición de captura salen del dispositivo si el archivo no las trae, no de la carga", async () => {
    const png = pngMinimo(++semilla);
    const punto = await crearPunto(USUARIOS.concesionario, {
      fotos: [
        {
          tipo: "image/png",
          contenido: enBase64(png),
          dispositivo: { tomadaEn: "2026-12-20T08:15:00-03:00", posicion: { lat: -26.76, lon: -65.21 } },
        },
      ],
    });
    expect(punto.fotos[0]).toMatchObject({
      huella: huellaSha256(png),
      tomadaEn: "2026-12-20T11:15:00.000Z",
      posicion: { lat: -26.76, lon: -65.21 },
      origenFecha: "dispositivo",
      origenPosicion: "dispositivo",
    });
  });

  it("REQ-AMB-001: una foto sin fecha ni posición del archivo o del dispositivo se rechaza (la hora de carga no vale)", async () => {
    const respuesta = await pedir(
      USUARIOS.concesionario,
      "POST",
      PUNTOS,
      nuevoPunto({ fotos: [{ tipo: "image/jpeg", contenido: enBase64(jpegSinExif(++semilla)) }] }),
    );
    expect(respuesta.statusCode).toBe(422);
    expect(campos(respuesta)).toEqual(["fotos[0].tomadaEn", "fotos[0].posicion"]);
  });

  it("REQ-AMB-001: un punto sin foto no entra a la línea de base", async () => {
    const descripcion = `Sin foto ${++semilla}`;
    const respuesta = await pedir(USUARIOS.concesionario, "POST", PUNTOS, nuevoPunto({ fotos: [], descripcion }));
    expect(respuesta.statusCode).toBe(422);
    expect(respuesta.json()).toMatchObject({ codigo: "linea-de-base-invalida" });
    expect(campos(respuesta)).toEqual(["fotos"]);
    const { rows } = await sql`select 1 from ambiente.puntos_linea_base where descripcion = ${descripcion}`.execute(
      entorno.db,
    );
    expect(rows).toEqual([]);
  });

  it("REQ-AMB-001: una foto tomada después de la TdP no respalda el estado previo", async () => {
    const respuesta = await pedir(
      USUARIOS.concesionario,
      "POST",
      PUNTOS,
      nuevoPunto({ fotos: [fotoConExif("2027:01:10 10:00:00").cuerpo, fotoConExif("2027:03:02 09:00:00").cuerpo] }),
    );
    expect(respuesta.statusCode).toBe(422);
    expect(campos(respuesta)).toEqual(["fotos[1].tomadaEn"]);
  });

  it("REQ-AMB-001: sin coordenadas POSGAR 07 no entra: ramal sin eje, ramal de otra línea o km fuera del eje", async () => {
    const sinEje = await pedir(USUARIOS.concesionario, "POST", PUNTOS, nuevoPunto({ ramal: "c99" }));
    expect(sinEje.statusCode).toBe(422);
    expect(sinEje.json().codigo).toBe("ramal-sin-eje");

    const otraLinea = await pedir(USUARIOS.concesionario, "POST", PUNTOS, nuevoPunto({ linea: "urquiza" }));
    expect(otraLinea.statusCode).toBe(422);
    expect(otraLinea.json().codigo).toBe("ramal-fuera-de-la-linea");

    const fuera = await pedir(USUARIOS.concesionario, "POST", PUNTOS, nuevoPunto({ km: 40 }));
    expect(fuera.statusCode).toBe(422);
    expect(fuera.json().codigo).toBe("km-fuera-del-ramal");
    expect(campos(fuera)).toEqual(["km"]);
  });

  it("REQ-AMB-001: todas las faltas de los datos salen juntas en el 422", async () => {
    const respuesta = await pedir(
      USUARIOS.concesionario,
      "POST",
      PUNTOS,
      nuevoPunto({ km: 1.2345, descripcion: "  ", relevadoEl: "2027-03-05" }),
    );
    expect(respuesta.statusCode).toBe(422);
    expect(campos(respuesta)).toEqual(["relevadoEl", "km", "descripcion"]);
  });

  it("una entrada mal formada responde 400", async () => {
    const respuesta = await pedir(USUARIOS.concesionario, "POST", PUNTOS, nuevoPunto({ km: "cinco" }));
    expect(respuesta.statusCode).toBe(400);
    expect(respuesta.headers["content-type"]).toContain("application/problem+json");
  });

  it("REQ-AMB-001: el alta audita y publica el evento en la misma transacción", async () => {
    const punto = await crearPunto();
    expect(await auditados(`ambiente.punto-linea-base/${punto.id}`)).toEqual([
      { accion: "crear", actor: "usuario:u-concesionario" },
    ]);
    const [evento] = await eventos("ambiente.punto-de-linea-de-base-registrado", "puntoId", punto.id);
    expect(evento).toMatchObject({
      puntoId: punto.id,
      empresaId: "concesionaria",
      linea: "belgrano",
      ramal: "c3",
      km: 5.25,
      conservarHasta: "2087-02-28",
      fotos: [{ fotoId: punto.fotos[0].id, huella: punto.fotos[0].huella, tomadaEn: punto.fotos[0].tomadaEn }],
    });
  });
});

describe("alta de un pasivo de la línea de base", () => {
  it("REQ-AMB-002: guarda tipo del catálogo, ramal, km de inicio y fin, extensión estimada y fotos con huella", async () => {
    const foto = fotoConExif();
    const pasivo = await crearPasivo(USUARIOS.concesionario, {
      tipo: "derrame",
      descripcion: "Mancha de hidrocarburo junto al desvío",
      fotos: [foto.cuerpo],
    });
    expect(pasivo).toMatchObject({
      id: expect.stringMatching(/^pas_/),
      empresaId: "concesionaria",
      ramal: "c3",
      kmInicio: 2,
      kmFin: 2.4,
      tipo: "derrame",
      descripcion: "Mancha de hidrocarburo junto al desvío",
      extensionEstimadaM: 400,
      fotos: [{ huella: huellaSha256(foto.bytes), origenFecha: "archivo" }],
    });
    expect(pasivo.coordenadasInicio.posgar07).toMatchObject({ faja: 3, epsg: 5345 });
    expect(pasivo.coordenadasFin.wgs84.lat).toBeGreaterThan(pasivo.coordenadasInicio.wgs84.lat);
    const [evento] = await eventos("ambiente.pasivo-de-linea-de-base-registrado", "pasivoId", pasivo.id);
    expect(evento).toMatchObject({ pasivoId: pasivo.id, tipo: "derrame", kmInicio: 2, kmFin: 2.4 });
  });

  it("REQ-AMB-002: «otro» exige descripción y un tipo fuera del catálogo se rechaza", async () => {
    const sinDescripcion = await pedir(USUARIOS.concesionario, "POST", PASIVOS, nuevoPasivo({ tipo: "otro" }));
    expect(sinDescripcion.statusCode).toBe(422);
    expect(campos(sinDescripcion)).toEqual(["descripcion"]);

    const conDescripcion = await crearPasivo(USUARIOS.concesionario, {
      tipo: "otro",
      descripcion: "Vagón abandonado",
    });
    expect(conDescripcion.tipo).toBe("otro");

    const fueraDelCatalogo = await pedir(USUARIOS.concesionario, "POST", PASIVOS, nuevoPasivo({ tipo: "chatarra" }));
    expect(fueraDelCatalogo.statusCode).toBe(400);
  });

  it("REQ-AMB-002: un pasivo sin fotos o con km fuera del eje no entra", async () => {
    const sinFotos = await pedir(USUARIOS.concesionario, "POST", PASIVOS, nuevoPasivo({ fotos: [] }));
    expect(sinFotos.statusCode).toBe(422);
    expect(campos(sinFotos)).toEqual(["fotos"]);
    const fuera = await pedir(USUARIOS.concesionario, "POST", PASIVOS, nuevoPasivo({ kmFin: 30 }));
    expect(fuera.statusCode).toBe(422);
    expect(campos(fuera)).toEqual(["kmFin"]);
  });

  it("REQ-AMB-002: el listado filtra por línea, ramal y tipo", async () => {
    const pasivo = await crearPasivo(USUARIOS.concesionario, { ramal: "c14", tipo: "rezago_de_infraestructura" });
    const respuesta = await pedir(
      USUARIOS.concesionario,
      "GET",
      `${PASIVOS}?linea=belgrano&ramal=c14&tipo=rezago_de_infraestructura`,
    );
    expect(respuesta.statusCode).toBe(200);
    const { pasivos } = respuesta.json();
    expect(pasivos.map((p: { id: string }) => p.id)).toContain(pasivo.id);
    expect(pasivos.every((p: { ramal: string; tipo: string }) => p.ramal === "c14")).toBe(true);
    expect(pasivos.find((p: { id: string }) => p.id === pasivo.id)).toMatchObject({ cantidadDeFotos: 1 });
  });
});

describe("números que entran en su columna (T1-683)", () => {
  const DE_MAS = [0.004, 12345678901, 12.345, 0.1 + 0.2, 10_000_000_000, 1e-7, 1e300];

  it.each(DE_MAS)("REQ-AMB-002: una extensión de %s responde 422 en el alta y en la corrección", async (extension) => {
    const alta = await pedir(USUARIOS.concesionario, "POST", PASIVOS, nuevoPasivo({ extensionEstimadaM: extension }));
    expect(alta.statusCode, alta.body).toBe(422);
    expect(alta.json().codigo).toBe("linea-de-base-invalida");
    const falta = "Con dos decimales como máximo, como 12,35, y hasta 9.999.999.999,99 metros";
    expect(alta.json().errores).toEqual([{ campo: "extensionEstimadaM", mensaje: falta }]);

    const pasivo = await crearPasivo();
    const cambio = { version: 1, extensionEstimadaM: extension };
    const correccion = await pedir(USUARIOS.concesionario, "PATCH", `${PASIVOS}/${pasivo.id}`, cambio);
    expect(correccion.statusCode, correccion.body).toBe(422);
    expect(correccion.json().errores).toEqual([{ campo: "extensionEstimadaM", mensaje: falta }]);
    expect((await pedir(USUARIOS.concesionario, "GET", `${PASIVOS}/${pasivo.id}`)).json()).toEqual(pasivo);
  });

  it.each([0.01, 1.01, 9999999999.99])("REQ-AMB-002: una extensión de %s se guarda igual", async (extension) => {
    const pasivo = await crearPasivo(USUARIOS.concesionario, { extensionEstimadaM: extension });
    expect(pasivo.extensionEstimadaM).toBe(extension);
    const otro = await crearPasivo();
    const cambio = { version: 1, extensionEstimadaM: extension };
    const corregido = await pedir(USUARIOS.concesionario, "PATCH", `${PASIVOS}/${otro.id}`, cambio);
    expect(corregido.json()).toMatchObject({ version: 2, extensionEstimadaM: extension });
  });

  it.each([0.0004, 5.2504, 5.2500000001, 999999.9999999999, 1_000_000, 1e300])(
    "REQ-AMB-001: el km %s responde 422 y dice en qué campo está, en el alta y en la corrección",
    async (km) => {
      const punto = await crearPunto();
      const pasivo = await crearPasivo();
      const respuestas = [
        await pedir(USUARIOS.concesionario, "POST", PUNTOS, nuevoPunto({ km })),
        await pedir(USUARIOS.concesionario, "PATCH", `${PUNTOS}/${punto.id}`, { version: 1, km }),
        await pedir(USUARIOS.concesionario, "POST", PASIVOS, nuevoPasivo({ kmInicio: km, kmFin: km })),
        await pedir(USUARIOS.concesionario, "PATCH", `${PASIVOS}/${pasivo.id}`, {
          version: 1,
          kmInicio: km,
          kmFin: km,
        }),
      ];
      expect(respuestas.map((r) => [r.statusCode, r.json().codigo, campos(r)])).toEqual([
        [422, "linea-de-base-invalida", ["km"]],
        [422, "linea-de-base-invalida", ["km"]],
        [422, "linea-de-base-invalida", ["kmInicio", "kmFin"]],
        [422, "linea-de-base-invalida", ["kmInicio", "kmFin"]],
      ]);
    },
  );

  it.each([0, 0.001, 10.999])("REQ-AMB-001: el km %s se guarda igual", async (km) => {
    expect((await crearPunto(USUARIOS.concesionario, { km })).km).toBe(km);
    const pasivo = await crearPasivo(USUARIOS.concesionario, { kmInicio: km, kmFin: km });
    expect(pasivo).toMatchObject({ kmInicio: km, kmFin: km });
  });

  it("REQ-AMB-002: lo que se guardó redondeado antes se sigue leyendo y corrigiendo", async () => {
    const pasivo = await crearPasivo();
    await sql`update ambiente.pasivos_linea_base set extension_estimada_m = 12.345 where id = ${pasivo.id}`.execute(
      entorno.dbDuena,
    );
    const url = `${PASIVOS}/${pasivo.id}`;
    expect((await pedir(USUARIOS.concesionario, "GET", url)).json().extensionEstimadaM).toBe(12.35);
    const corregido = await pedir(USUARIOS.concesionario, "PATCH", url, { version: 1, descripcion: "Con escombros" });
    expect(corregido.statusCode, corregido.body).toBe(200);
    expect(corregido.json()).toMatchObject({ version: 2, extensionEstimadaM: 12.35, descripcion: "Con escombros" });
  });
});

describe("conservación", () => {
  it("REQ-AMB-021: cada registro y cada foto llevan su fecha de conservación (fin de la concesión más 10 años)", async () => {
    const punto = await crearPunto();
    const pasivo = await crearPasivo();
    expect(punto.conservarHasta).toBe("2087-02-28");
    expect(pasivo.conservarHasta).toBe("2087-02-28");
    const { rows } = await sql<{ conservar_hasta: string }>`
      select conservar_hasta::text from ambiente.fotos_linea_base
       where punto_id = ${punto.id} or pasivo_id = ${pasivo.id}`.execute(entorno.db);
    expect(rows).toEqual([{ conservar_hasta: "2087-02-28" }, { conservar_hasta: "2087-02-28" }]);
    expect(CONCESION.finDeConcesion).toBe("2077-02-28");
  });
});

describe("autorización por recurso (contrato 7.2.10.2)", () => {
  it("REQ-AMB-001: el alta toma la empresa del usuario autenticado, nunca la del cuerpo", async () => {
    const punto = await crearPunto(USUARIOS.subcontratista, { empresaId: "concesionaria" });
    expect(punto.empresaId).toBe("via-norte");
  });

  it("REQ-AMB-001: el alta rechaza una línea o un ramal fuera del alcance del usuario", async () => {
    const otroRamal = await pedir(USUARIOS.subcontratista, "POST", PUNTOS, nuevoPunto({ ramal: "c14" }));
    expect(otroRamal.statusCode).toBe(404);
    const otraLinea = await pedir(
      USUARIOS.subcontratista,
      "POST",
      PASIVOS,
      nuevoPasivo({ linea: "urquiza", ramal: "u1" }),
    );
    expect(otraLinea.statusCode).toBe(404);
  });

  it("REQ-AMB-001: un usuario de otra empresa no ve nada ajeno en los listados y recibe 404 al leer o modificar", async () => {
    const punto = await crearPunto(USUARIOS.concesionario);
    const pasivo = await crearPasivo(USUARIOS.concesionario);
    const propio = await crearPunto(USUARIOS.otraEmpresa, { linea: "urquiza", ramal: "u1" });

    const listado = await pedir(USUARIOS.otraEmpresa, "GET", `${PUNTOS}?limite=200`);
    expect(listado.statusCode).toBe(200);
    const vistos = listado.json().puntos as { id: string; empresaId: string }[];
    expect(vistos.map((p) => p.id)).toContain(propio.id);
    expect(vistos.every((p) => p.empresaId === "operador-ejemplo")).toBe(true);
    const pasivos = (await pedir(USUARIOS.otraEmpresa, "GET", `${PASIVOS}?limite=200`)).json().pasivos;
    expect(pasivos).toEqual([]);

    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${PUNTOS}/${punto.id}`)).statusCode).toBe(404);
    expect((await pedir(USUARIOS.otraEmpresa, "GET", `${PASIVOS}/${pasivo.id}`)).statusCode).toBe(404);
    const editarPunto = await pedir(USUARIOS.otraEmpresa, "PATCH", `${PUNTOS}/${punto.id}`, {
      version: 1,
      descripcion: "x",
    });
    expect(editarPunto.statusCode).toBe(404);
    const editarPasivo = await pedir(USUARIOS.otraEmpresa, "PATCH", `${PASIVOS}/${pasivo.id}`, {
      version: 1,
      extensionEstimadaM: 1,
    });
    expect(editarPasivo.statusCode).toBe(404);
    // Un 404 igual al de un id que no existe: no confirma que el registro está en otra empresa.
    const inexistente = await pedir(USUARIOS.otraEmpresa, "GET", `${PUNTOS}/pto_00000000-0000-0000-0000-000000000000`);
    expect(inexistente.statusCode).toBe(404);
  });

  it("REQ-AMB-001: el subcontratista solo ve lo de su empresa en su ramal", async () => {
    const suyo = await crearPunto(USUARIOS.subcontratista);
    const ajeno = await crearPunto(USUARIOS.concesionario);
    const vistos = (await pedir(USUARIOS.subcontratista, "GET", `${PUNTOS}?limite=200`)).json().puntos as {
      id: string;
    }[];
    expect(vistos.map((p) => p.id)).toContain(suyo.id);
    expect(vistos.map((p) => p.id)).not.toContain(ajeno.id);
    expect((await pedir(USUARIOS.subcontratista, "GET", `${PUNTOS}/${suyo.id}`)).statusCode).toBe(200);
  });

  it("la CNRT lee pero no escribe; sin token, 401", async () => {
    const punto = await crearPunto();
    expect((await pedir(USUARIOS.cnrt, "GET", `${PUNTOS}/${punto.id}`)).statusCode).toBe(200);
    expect((await pedir(USUARIOS.cnrt, "POST", PUNTOS, nuevoPunto())).statusCode).toBe(403);
    expect((await pedir(null, "GET", PUNTOS)).statusCode).toBe(401);
  });
});

describe("edición", () => {
  it("REQ-AMB-001: editar la descripción sube la versión, audita y publica el cambio", async () => {
    const punto = await crearPunto();
    const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${PUNTOS}/${punto.id}`, {
      version: 1,
      descripcion: "Alcantarilla obstruida por residuos",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json()).toMatchObject({ version: 2, descripcion: "Alcantarilla obstruida por residuos" });
    expect(respuesta.json().fotos).toEqual(punto.fotos);
    expect((await auditados(`ambiente.punto-linea-base/${punto.id}`)).map((a) => a.accion)).toEqual([
      "crear",
      "modificar",
    ]);
    const [evento] = await eventos("ambiente.punto-de-linea-de-base-actualizado", "puntoId", punto.id);
    expect(evento).toMatchObject({ cambios: ["descripcion"], version: 2 });
  });

  it("REQ-AMB-001: con una versión vieja responde 409 y no pisa el cambio de otro", async () => {
    const punto = await crearPunto();
    await pedir(USUARIOS.concesionario, "PATCH", `${PUNTOS}/${punto.id}`, { version: 1, km: 6 });
    const viejo = await pedir(USUARIOS.concesionario, "PATCH", `${PUNTOS}/${punto.id}`, { version: 1, km: 7 });
    expect(viejo.statusCode).toBe(409);
    expect((await pedir(USUARIOS.concesionario, "GET", `${PUNTOS}/${punto.id}`)).json().km).toBe(6);
  });

  it("REQ-AMB-001: mover un registro a un ramal fuera del alcance se rechaza y el registro no cambia", async () => {
    const punto = await crearPunto(USUARIOS.subcontratista);
    const moverPunto = await pedir(USUARIOS.subcontratista, "PATCH", `${PUNTOS}/${punto.id}`, {
      version: 1,
      ramal: "c14",
    });
    expect(moverPunto.statusCode).toBe(404);
    const releido = (await pedir(USUARIOS.subcontratista, "GET", `${PUNTOS}/${punto.id}`)).json();
    expect(releido).toMatchObject({ ramal: "c3", version: 1 });

    const pasivo = await crearPasivo(USUARIOS.subcontratista);
    const moverPasivo = await pedir(USUARIOS.subcontratista, "PATCH", `${PASIVOS}/${pasivo.id}`, {
      version: 1,
      linea: "urquiza",
      ramal: "u1",
    });
    expect(moverPasivo.statusCode).toBe(404);
  });

  it("REQ-AMB-002: mover un pasivo a otro ramal del alcance recalcula sus coordenadas; la empresa no cambia", async () => {
    const pasivo = await crearPasivo(USUARIOS.concesionario);
    const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${PASIVOS}/${pasivo.id}`, {
      version: 1,
      ramal: "c14",
      tipo: "otro",
      descripcion: "Restos de durmientes",
    });
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    const movido = respuesta.json();
    expect(movido).toMatchObject({ ramal: "c14", tipo: "otro", empresaId: "concesionaria", version: 2 });
    expect(movido.coordenadasInicio.wgs84.lon).toBeCloseTo(-64.9, 4);
    const [evento] = await eventos("ambiente.pasivo-de-linea-de-base-actualizado", "pasivoId", pasivo.id);
    expect(evento).toMatchObject({ cambios: ["ramal", "tipo", "descripcion"], version: 2 });
  });

  it("REQ-AMB-002: una edición que deja un pasivo «otro» sin descripción se rechaza", async () => {
    const pasivo = await crearPasivo();
    const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${PASIVOS}/${pasivo.id}`, {
      version: 1,
      tipo: "otro",
    });
    expect(respuesta.statusCode).toBe(422);
    expect(campos(respuesta)).toEqual(["descripcion"]);
  });

  it("una edición sin cambios no sube la versión", async () => {
    const punto = await crearPunto();
    const respuesta = await pedir(USUARIOS.concesionario, "PATCH", `${PUNTOS}/${punto.id}`, {
      version: 1,
      km: punto.km,
    });
    expect(respuesta.json().version).toBe(1);
  });
});

describe("listados", () => {
  it("REQ-AMB-001: se paginan por id con un tope por página", async () => {
    await crearPunto(USUARIOS.concesionario, { ramal: "c14" });
    await crearPunto(USUARIOS.concesionario, { ramal: "c14" });
    const primera = (await pedir(USUARIOS.concesionario, "GET", `${PUNTOS}?ramal=c14&limite=1`)).json();
    expect(primera.puntos).toHaveLength(1);
    expect(primera.siguiente).toBe(primera.puntos[0].id);
    const segunda = (
      await pedir(USUARIOS.concesionario, "GET", `${PUNTOS}?ramal=c14&limite=1&despuesDe=${primera.siguiente}`)
    ).json();
    expect(segunda.puntos[0].id > primera.puntos[0].id).toBe(true);
    expect(segunda.puntos[0]).toMatchObject({ ramal: "c14", cantidadDeFotos: 1 });
  });
});

describe("contrato", () => {
  it("las rutas del módulo entran al OpenAPI con sus esquemas", () => {
    const openapi = entorno.app.swagger() as { paths: Record<string, Record<string, unknown>> };
    expect(Object.keys(openapi.paths[PUNTOS] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(openapi.paths[`${PUNTOS}/{id}`] ?? {})).toEqual(["get", "patch"]);
    expect(Object.keys(openapi.paths[PASIVOS] ?? {})).toEqual(["get", "post"]);
    expect(Object.keys(openapi.paths[`${PASIVOS}/{id}`] ?? {})).toEqual(["get", "patch"]);
  });
});
