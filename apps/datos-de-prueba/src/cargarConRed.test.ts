// Los módulos de la etapa 1 (T1-376) contra PostgreSQL y S3 reales. Ninguna ruta carga la red ferroviaria (T1-379), así
// que el test la siembra con el dueño de la base, como la va a dejar esa tarea: primero se carga sin ella, después se
// completa la misma base y se repite. La toma de posesión ya pasó, para llegar al pasivo que se detecta después.
import { configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba, type S3DePrueba } from "@crm/archivos/pruebas";
import { verificarCadena } from "@crm/auditoria";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { darDeAltaLinea, darDeAltaRamal, registrarEje, registrarPuntoFijo } from "@crm/red";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BIENES_POR_LINEA } from "./bienes.ts";
import { cargar, type Resumen } from "./cargar.ts";
import { fechaCivil } from "./contexto.ts";
import { type Aplicacion, montarAplicacion, type Pedido, USUARIOS } from "./montaje.ts";
import {
  codigo,
  con,
  conSuClave,
  exigirSinDatosDePersonas,
  fecha,
  foto,
  instante,
  libre,
  nombre,
  pdf,
  type Regla,
  textosPorCampo,
} from "./reglas.test-utils.ts";
import { crearCliente } from "./sucesos.ts";

const DIA = 86_400_000;
const REFERENCIA = new Date();
const TOMA_DE_POSESION = new Date(REFERENCIA.getTime() - 60 * DIA).toISOString();
const VIGENTE_DESDE = new Date(REFERENCIA.getTime() - 700 * DIA).toISOString().slice(0, 10);

let base: BaseDePrueba;
let s3: S3DePrueba;
let aplicacion: Aplicacion;
let sinRed: Resumen;
let conRed: Resumen;
let repetida: Resumen;
/** Lo que se envió antes de que hubiera red, después, y al repetir la carga. */
const antes: Pedido[] = [];
const despues: Pedido[] = [];
const alRepetir: Pedido[] = [];

const entorno = () => ({
  NODE_ENV: "test",
  DATABASE_URL: base.urlApp,
  DATABASE_URL_MIGRACION: base.urlMigrador,
  ARCHIVOS_S3_ENDPOINT: s3.endpoint,
  ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
  ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
  ARCHIVOS_S3_BUCKET: "crm-pruebas-datos",
  CONCESION_TOMA_DE_POSESION: TOMA_DE_POSESION,
});

const cargarAnotando = (pedidos: Pedido[]) =>
  cargar({
    entorno: entorno(),
    referencia: REFERENCIA,
    alPedir: (pedido) => {
      if (pedido.metodo !== "GET") pedidos.push(pedido);
    },
  });

async function sembrarRed(base: BaseDePrueba) {
  await base.db.transaction().execute(async (trx) => {
    for (const [codigo, nombre] of [
      ["belgrano", "Belgrano"],
      ["san-martin", "San Martín"],
      ["urquiza", "Urquiza"],
    ] as const) {
      await darDeAltaLinea(trx, { codigo, nombre });
    }
    for (const [id, linea, lon] of [
      ["prueba-b", "belgrano", -65.2],
      ["c14", "belgrano", -64.9],
      ["prueba-s", "san-martin", -65.5],
      ["prueba-u", "urquiza", -58.5],
    ] as const) {
      await darDeAltaRamal(trx, { id, linea, nombre: `Ramal ${id}` });
      await registrarEje(trx, {
        ramal: id,
        vertices: [
          [lon, -26.8],
          [lon, -26.7],
        ],
        vigenteDesde: VIGENTE_DESDE,
      });
      for (const [km, lat] of [
        [0, -26.8],
        [11, -26.7],
      ] as const) {
        const ubicacion = { wgs84: { lon, lat } };
        await registrarPuntoFijo(trx, { ramal: id, km, ubicacion, vigenteDesde: VIGENTE_DESDE });
      }
    }
  });
  // Un ramal sin eje y con las progresivas al revés, como el F1 (técnico, anexo III): es el primero de Belgrano.
  await base.db
    .transaction()
    .execute((trx) => darDeAltaRamal(trx, { id: "a-prueba", linea: "belgrano", nombre: "Ramal a-prueba" }));
  await base.pool.query(
    `insert into red_ferroviaria.tramos (linea, ramal, km_desde, km_hasta, origen_tipo, origen_linea, origen_pagina,
       origen_fila, vigente_desde)
     select linea, id, case id when 'a-prueba' then 11 else 0 end, case id when 'a-prueba' then 0 else 11 end, 'anexo-i', linea, 1, row_number() over (order by id), $1 from red.ramales`,
    [VIGENTE_DESDE],
  );
}

function montar({ poolApp }: BaseDePrueba) {
  const configuracion = configuracionDesdeEntorno(entorno());
  return montarAplicacion({
    pool: poolApp,
    almacen: crearAlmacen(configuracion),
    tamanoMaximoDeArchivo: configuracion.tamanoMaximo,
    concesion: {
      empresa: "concesionaria",
      tomaDePosesion: new Date(TOMA_DE_POSESION),
      finDeConcesion: "2077-02-28",
    },
  });
}

beforeAll(async () => {
  [base, s3] = await Promise.all([crearBaseDePrueba(), levantarS3DePrueba()]);
  sinRed = await cargarAnotando(antes);
  await sembrarRed(base);
  conRed = await cargarAnotando(despues);
  repetida = await cargarAnotando(alRepetir);
  aplicacion = await montar(base);
});

afterAll(async () => {
  await aplicacion?.cerrar();
  await base?.cerrar();
  await s3?.detener();
});

const leer = <T>(url: string) => crearCliente(aplicacion.pedir).leer<T>("concesionario", url);
const cuenta = (modulo: string) => conRed.modulos[modulo]?.cuenta;

describe("con la red cargada", () => {
  it("completa la base que se había cargado sin ella, sin repetir los sucesos, y repetirla no escribe nada", () => {
    expect(sinRed.modulos.Bienes?.cuenta).toEqual({});
    expect(antes.some((p) => p.url.startsWith("/bienes"))).toBe(false);
    expect(conRed.registrados).toBe(0);
    expect(despues.some((p) => p.url.startsWith("/sucesos"))).toBe(false);
    expect(alRepetir).toEqual([]);
    expect(repetida).toEqual(conRed);
  });

  it("dice lo que sigue sin poder cargarse: lo que cierra un rol que nadie tiene, la adenda y la licencia del simulador", () => {
    const pendientes = Object.values(conRed.modulos).flatMap((m) => m.pendientes);
    expect(pendientes).toEqual([
      expect.stringMatching(/informe conjunto, inventario inicial y su acta.*datos_reservados/),
      expect.stringContaining("adenda"),
      expect.stringContaining("licencia"),
    ]);
  });

  it("deja 60 bienes o más, de todas las clases y en todos los estados, ubicados en las tres líneas", async () => {
    type Bien = { clase: string; tipo: string; estado: string; linea: string };
    const { bienes } = await leer<{ bienes: Bien[] }>("/bienes/inventario?limite=200");
    expect(bienes.length).toBeGreaterThanOrEqual(60);
    expect(bienes).toHaveLength(3 * BIENES_POR_LINEA);
    const distintos = (campo: keyof Bien) => [...new Set(bienes.map((b) => b[campo]))].sort();
    expect(distintos("clase")).toEqual([
      "incorporado",
      "instrumental",
      "material",
      "resultante_de_obra",
      "transferido",
    ]);
    expect(distintos("estado")).toEqual(["bueno", "fuera_de_servicio", "malo", "regular"]);
    expect(distintos("tipo")).toHaveLength(10);
    expect(distintos("linea")).toEqual(["belgrano", "san-martin", "urquiza"]);
  });

  it("deja observaciones con su foto, ocupaciones de cada carácter y Belgrano relevada entera (contrato 6.1)", async () => {
    const { observaciones } = await leer<{ observaciones: { fotos: unknown[] }[] }>("/bienes/observaciones");
    expect(observaciones).toHaveLength(9);
    for (const { fotos } of observaciones) expect(fotos).toHaveLength(1);
    const { ocupaciones } = await leer<{ ocupaciones: { caracter: string }[] }>("/bienes/ocupaciones");
    expect(new Set(ocupaciones.map((o) => o.caracter)).size).toBe(6);
    expect(cuenta("Bienes")).toMatchObject({ "ocupación en curso": 6, "ocupación liberada": 1 });
    const { bienes } = await leer<{ bienes: { existencia: string }[] }>("/bienes/relevamientos?linea=belgrano");
    expect(new Set(bienes.map((b) => b.existencia))).toEqual(new Set(["verificada", "faltante"]));
    expect(cuenta("Bienes")?.["existencia no_relevada"]).toBeGreaterThan(0);
  });

  it("deja reclamos en cada estado que se alcanza, uno con su acta confirmada y comunicada (contrato 9.6.7)", async () => {
    expect(cuenta("Bienes")).toMatchObject({
      "reclamo sin_acta": 2,
      "reclamo acta_sin_confirmar": 1,
      "reclamo acta_confirmada": 1,
    });
    type Reclamo = {
      referencia: string;
      constatacion: { comunicaciones: unknown[] } | null;
      evaluacion: { calificacion: string };
    };
    const { reclamos } = await leer<{ reclamos: Reclamo[] }>("/bienes/reclamos");
    const confirmado = reclamos.find((r) => r.referencia.includes("ACTA-CONFIRMADA"));
    expect(confirmado?.constatacion?.comunicaciones).toHaveLength(1);
    // Sin el inventario inicial congelado, ninguno llega a tener una línea de base.
    expect(new Set(reclamos.map((r) => r.evaluacion.calificacion))).toEqual(new Set(["sin_linea_de_base"]));
  });

  it("deja la línea de base presentada y un pasivo preexistente comunicado a la AC (contrato 19.4 y 19.5.1)", async () => {
    expect(cuenta("Ambiente")).toEqual({
      "SGAS presentado": 1,
      "SGAS sin presentar": 1,
      "pedido cumplido": 1,
      "pedido en_curso": 1,
      "pedido vencido": 1,
      "línea de base presentada": 1,
      "pasivo comunicado": 1,
    });
    const { versiones } = await leer<{ versiones: object[] }>("/ambiente/linea-de-base/versiones");
    expect(versiones).toEqual([expect.objectContaining({ cantidadDePuntos: 1, cantidadDePasivos: 1 })]);
  });

  it("deja operadores, solicitudes en cada estado, un convenio, y los valores del peaje por tramo", () => {
    expect(cuenta("Acceso")).toMatchObject({
      "operador confirmado": 3,
      "operador sin confirmar": 1,
      "solicitud aprobada": 2,
      "solicitud rechazada": 1,
      "solicitud recibida": 1,
      "convenio firmado": 1,
    });
    expect(cuenta("Peaje")).toMatchObject({ incremento_temporal_tramo: 1, ramal_c14: 1 });
    // El ramal con las progresivas al revés: el peaje las pide de menor a mayor.
    expect(despues.map((p) => (p.cuerpo as { tramo?: object }).tramo)).toContainEqual({
      ramal: "a-prueba",
      kmDesde: 0,
      kmHasta: 11,
    });
  });

  it("quien aprueba no es quien registró: solicitudes, alta de la concesionaria y actas de constatación", async () => {
    const { rows } = await base.pool.query<{ que: string; registro: string; aprobo: string }>(
      `select 'solicitud' as que, registrado_por as registro, resuelta_por as aprobo from acceso.solicitudes
        where resuelta_por is not null
        union all
       select 'operador', registrado_por, alta_confirmada_por from acceso.operadores
        where es_la_concesionaria and alta_confirmada_por is not null
        union all
       select 'acta', a.cargada_por, c.confirmada_por from bienes.confirmaciones_de_constatacion c
         join bienes.constataciones_de_reclamo a on a.reclamo_id = c.reclamo_id`,
    );
    expect(rows.map((r) => r.que).sort()).toEqual(["acta", "operador", "solicitud", "solicitud", "solicitud"]);
    for (const { que, registro, aprobo } of rows) expect(aprobo, que).not.toBe(registro);
  });

  it("la cadena de auditoría queda íntegra y a nombre de usuarios del realm", async () => {
    expect(await verificarCadena(base.db)).toMatchObject({ integra: true, primerError: null });
    const { rows } = await base.pool.query<{ actor: string }>("select distinct actor from auditoria.registro");
    const delRealm = Object.values(USUARIOS).map((u) => `usuario:${u.id}`);
    for (const { actor } of rows) expect(delRealm).toContain(actor);
  });

  it("si una persona cambió lo cargado, repetirla no lo duplica ni lo pisa", async () => {
    const hacer = async (metodo: "POST" | "PATCH", url: string, cuerpo: object) => {
      const { estado, cuerpo: error } = await aplicacion.pedir({ usuario: "concesionario", metodo, url, cuerpo });
      expect(estado, `${url}: ${JSON.stringify(error)}`).toBeLessThan(300);
    };
    const { pasivos } = await leer<{ pasivos: { id: string }[] }>("/ambiente/pasivos-detectados");
    const pasivo = await leer<{ version: number }>(`/ambiente/pasivos-detectados/${pasivos[0]?.id}`);
    await hacer("PATCH", `/ambiente/pasivos-detectados/${pasivos[0]?.id}`, {
      version: pasivo.version,
      descripcion: "lo escribió una persona",
    });
    // Corrige la línea de base, que ya se presentó, y congela otra versión: presentarla es cosa de ella.
    const { puntos } = await leer<{ puntos: { id: string; version: number }[] }>("/ambiente/linea-de-base/puntos");
    const punto = `/ambiente/linea-de-base/puntos/${puntos[0]?.id}`;
    await hacer("PATCH", punto, { version: puntos[0]?.version, km: 3 });
    await hacer("POST", "/ambiente/linea-de-base/versiones", { linea: "belgrano" });
    type Bien = { id: string; descripcion: string; version: number };
    const { bienes } = await leer<{ bienes: Bien[] }>("/bienes/inventario?limite=200");
    const inmueble = bienes.find((b) => b.descripcion.includes("BIEN-belgrano-02"));
    await hacer("PATCH", `/bienes/inventario/${inmueble?.id}`, {
      version: inmueble?.version,
      tipo: "otro",
      descripcion: "lo escribió una persona",
    });
    const { operadores } = await leer<{ operadores: { id: string; linea: string }[] }>("/acceso/operadores");
    await hacer("POST", `/acceso/operadores/${operadores.find((o) => o.linea === "urquiza")?.id}/vinculacion`, {
      vinculado: false,
      causa: null,
      vigenteDesde: fechaCivil(new Date()),
      fundamento: "lo escribió una persona",
    });
    const escrituras: Pedido[] = [];
    await cargarAnotando(escrituras);
    expect(escrituras).toEqual([]);
  });

  it("no congela ni presenta una línea de base con registros de una persona", async () => {
    const otra = await crearBaseDePrueba();
    try {
      const urls = { DATABASE_URL: otra.urlApp, DATABASE_URL_MIGRACION: otra.urlMigrador };
      const cargarla = () => cargar({ entorno: { ...entorno(), ...urls }, referencia: REFERENCIA });
      await cargarla();
      await sembrarRed(otra);
      const punto = despues.find((p) => p.url === "/ambiente/linea-de-base/puntos")?.cuerpo as object;
      const suya = await montar(otra);
      const { estado } = await suya
        .pedir({
          usuario: "concesionario",
          metodo: "POST",
          url: "/ambiente/linea-de-base/puntos",
          cuerpo: { ...punto, descripcion: "lo escribió una persona" },
        })
        .finally(() => suya.cerrar());
      expect(estado).toBe(201);
      const { modulos } = await cargarla();
      expect(modulos.Ambiente?.pendientes).toEqual([expect.stringContaining("que cargó una persona")]);
      expect(Object.keys(modulos.Ambiente?.cuenta ?? {}).join()).not.toContain("línea de base");
    } finally {
      await otra.cerrar();
    }
  });

  /** Una base aparte cuya carga se corta donde se pida, para meter en el medio lo que haría una persona. */
  async function conOtraBase(
    probar: (otra: {
      cargarla(pedidos?: Pedido[]): Promise<Resumen>;
      cortarla(donde: RegExp | ((pedido: Pedido) => boolean)): Promise<Pedido>;
      sembrar(): Promise<void>;
      hacer<T = unknown>(
        usuario: Pedido["usuario"],
        metodo: Pedido["metodo"],
        url: string,
        cuerpo?: object,
      ): Promise<T>;
    }) => Promise<void>,
  ) {
    const otra = await crearBaseDePrueba();
    let suya: Aplicacion | undefined;
    const urls = { DATABASE_URL: otra.urlApp, DATABASE_URL_MIGRACION: otra.urlMigrador };
    const correr = (alPedir: (pedido: Pedido) => void) =>
      cargar({ entorno: { ...entorno(), ...urls }, referencia: REFERENCIA, alPedir });
    try {
      await probar({
        cargarla: (pedidos = []) =>
          correr((pedido) => {
            if (pedido.metodo !== "GET") pedidos.push(pedido);
          }),
        async cortarla(donde) {
          let ultimo: Pedido | undefined;
          const carga = correr((pedido) => {
            if (pedido.metodo !== "POST") return;
            if (!(donde instanceof RegExp ? donde.test(pedido.url) : donde(pedido))) return;
            ultimo = pedido;
            throw new Error("se cortó");
          });
          await expect(carga).rejects.toThrow("se cortó");
          return ultimo as unknown as Pedido;
        },
        sembrar: () => sembrarRed(otra),
        async hacer<T>(usuario: Pedido["usuario"], metodo: Pedido["metodo"], url: string, cuerpo?: object) {
          suya ??= await montar(otra);
          const respuesta = await suya.pedir({ usuario, metodo, url, ...(cuerpo ? { cuerpo } : {}) });
          expect(respuesta.estado, `${url}: ${JSON.stringify(respuesta.cuerpo)}`).toBeLessThan(300);
          return respuesta.cuerpo as T;
        },
      });
    } finally {
      await suya?.cerrar();
      await otra.cerrar();
    }
  }

  const BASE = "/ambiente/linea-de-base";
  it.each<{ caso: string; corte: RegExp; congela: Pedido["usuario"]; corrige?: true; aviso: string }>([
    {
      caso: "corrigió un registro",
      corte: /linea-de-base\/versiones$/,
      congela: "concesionario",
      corrige: true,
      aviso: "o que alguien cambió",
    },
    {
      caso: "la congeló con otro usuario, sin cambiar nada",
      corte: /linea-de-base\/versiones$/,
      congela: "jefe-via-belgrano",
      aviso: "la congeló una persona",
    },
    {
      caso: "la congeló cuando todavía faltaba el pasivo",
      corte: /linea-de-base\/pasivos$/,
      congela: "concesionario",
      aviso: "la congeló una persona",
    },
  ])("no presenta la línea de base de una carga cortada si una persona $caso", ({ corte, congela, corrige, aviso }) =>
    conOtraBase(async ({ cargarla, cortarla, sembrar, hacer }) => {
      await cargarla();
      await sembrar();
      await cortarla(corte);
      if (corrige) {
        type Punto = { id: string; version: number };
        const { puntos } = await hacer<{ puntos: Punto[] }>("concesionario", "GET", `${BASE}/puntos`);
        await hacer("concesionario", "PATCH", `${BASE}/puntos/${puntos[0]?.id}`, {
          version: puntos[0]?.version,
          km: 3,
        });
      }
      await hacer(congela, "POST", `${BASE}/versiones`, { linea: "belgrano" });

      const { modulos } = await cargarla();

      expect(modulos.Ambiente?.pendientes).toEqual([expect.stringContaining(aviso)]);
      expect(await hacer("concesionario", "GET", `${BASE}/versiones`)).toMatchObject({
        versiones: [{ presentadaEn: null }],
      });
    }),
  );

  it("lo que una persona cambió o cargó en una carga cortada no se comunica a la AC, a la CNRT ni al concedente", () =>
    conOtraBase(async ({ cargarla, cortarla, sembrar, hacer }) => {
      /** Cambia el registro sobre el que la carga iba a comunicar. */
      const cambiar = async ({ url }: Pedido, cambios: object) => {
        const registro = url.replace(/\/[a-z]+$/, "");
        const { version } = await hacer<{ version: number }>("concesionario", "GET", registro);
        await hacer("concesionario", "PATCH", registro, { version, ...cambios });
      };
      await cambiar(await cortarla(/pedidos-de-informacion\/[^/]+\/respuesta$/), { asunto: "lo cambió una persona" });
      const trafico = await cortarla(/decisiones-de-sistema\/[^/]+\/comunicaciones$/);
      const { decididaEl } = await hacer<{ decididaEl: string }>(
        "concesionario",
        "GET",
        trafico.url.replace(/\/comunicaciones$/, ""),
      );
      const unDiaAntes = new Date(Date.parse(decididaEl) - DIA).toISOString().slice(0, 10);
      await cambiar(trafico, { decididaEl: unDiaAntes });
      await sembrar();
      // La misma acta que iba a cargar, pero de otra persona: la primera es la de RECLAMO-ACTA-SIN-CONFIRMAR.
      const confirmacion = await cortarla(/constatacion\/confirmacion$/);
      const reclamo = confirmacion.url.replace(/\/constatacion\/confirmacion$/, "");
      await cambiar({ ...confirmacion, url: `${reclamo}/constatacion` }, { descripcion: "lo cambió una persona" });
      await cambiar(await cortarla(/pasivos-detectados\/[^/]+\/comunicacion$/), {
        descripcion: "lo cambió una persona",
      });

      const escrituras: Pedido[] = [];
      const { modulos } = await cargarla(escrituras);

      const comunicadas = escrituras.filter((p) =>
        /respuesta$|decisiones-de-sistema.*comunicaciones$|constatacion|pasivos-detectados/.test(p.url),
      );
      expect(comunicadas).toEqual([]);
      expect(modulos.Ambiente?.pendientes).toEqual([
        expect.stringContaining("respuesta de PEDIDO-RESPONDIDO"),
        expect.stringContaining("aviso del pasivo preexistente"),
      ]);
      expect(modulos.Bienes?.pendientes).toContainEqual(expect.stringContaining("acta de RECLAMO-ACTA-CONFIRMADA"));
      expect(modulos.Tráfico?.pendientes).toEqual([expect.stringContaining("comunicación de la decisión de belgrano")]);
    }));

  it("no confirma ni comunica el acta de constatación que cargó otra persona", () =>
    conOtraBase(async ({ cargarla, cortarla, sembrar, hacer }) => {
      await cargarla();
      await sembrar();
      // La primera acta es la de RECLAMO-ACTA-SIN-CONFIRMAR; la segunda, la que la carga confirma y comunica.
      let actas = 0;
      const acta = await cortarla(({ url }) => /\/constatacion$/.test(url) && ++actas === 2);
      await hacer("jefe-via-belgrano", "POST", acta.url, acta.cuerpo);

      const escrituras: Pedido[] = [];
      const { modulos } = await cargarla(escrituras);

      expect(escrituras.filter((p) => p.url.includes("/constatacion"))).toEqual([]);
      expect(modulos.Bienes?.pendientes).toContainEqual(expect.stringContaining("acta de RECLAMO-ACTA-CONFIRMADA"));
    }));

  it("si una persona ya cargó el peaje de Belgrano, el resumen cuenta también lo que agregó en las otras líneas", async () => {
    const otra = await crearBaseDePrueba();
    try {
      const urls = { DATABASE_URL: otra.urlApp, DATABASE_URL_MIGRACION: otra.urlMigrador };
      let valor: object | undefined;
      const cortada = cargar({
        entorno: { ...entorno(), ...urls },
        referencia: REFERENCIA,
        alPedir: ({ metodo, url, cuerpo }) => {
          if (metodo !== "POST" || url !== "/peaje/peaje-maximo") return;
          valor = cuerpo as object;
          throw new Error("se cortó");
        },
      });
      await expect(cortada).rejects.toThrow("se cortó");
      const suya = await montar(otra);
      const { estado } = await suya
        .pedir({
          usuario: "concesionario",
          metodo: "POST",
          url: "/peaje/peaje-maximo",
          cuerpo: {
            ...valor,
            linea: "belgrano",
            acto: { descripcion: "lo escribió una persona", fecha: "2020-01-01" },
          },
        })
        .finally(() => suya.cerrar());
      expect(estado).toBe(201);

      const primera = await cargar({ entorno: { ...entorno(), ...urls }, referencia: REFERENCIA });
      const segunda = await cargar({ entorno: { ...entorno(), ...urls }, referencia: REFERENCIA });

      expect(primera.modulos.Peaje?.cuenta).toMatchObject({ adjudicacion: 3 });
      expect(primera.modulos.Peaje?.cuenta).toEqual(segunda.modulos.Peaje?.cuenta);
    } finally {
      await otra.cerrar();
    }
  });

  describe("nadie es real (Ley 25.326, arts. 2 y 4)", () => {
    const pdfDeclarado = con(/^application\/pdf$/);
    const fotoDeclarada = con(/^image\/png$/);
    const idDe = (prefijo: string) => con(new RegExp(`^${prefijo}_[0-9a-f-]{36}$`));
    const tomada = con(/^\d{4}-\d{2}-\d{2}T12:00:00-03:00$/);
    /** Lo que solo se carga con la red. Como en `cargar.test.ts`, un campo sin regla hace fallar el test. */
    const REGLAS: Record<string, Regla> = {
      "/bienes/inventario clase": codigo,
      "/bienes/inventario linea": codigo,
      "/bienes/inventario tipo": codigo,
      "/bienes/inventario descripcion": conSuClave,
      "/bienes/inventario ramal": codigo,
      "/bienes/inventario estado": codigo,
      "/bienes/inventario actoDeAfectacion.referencia": libre,
      "/bienes/inventario actoDeAfectacion.fecha": fecha,
      "/bienes/relevamientos bienId": idDe("bie"),
      "/bienes/relevamientos fecha": fecha,
      "/bienes/relevamientos responsable": libre,
      "/bienes/relevamientos existencia": codigo,
      "/bienes/relevamientos estadoFisico": libre,
      "/bienes/relevamientos estadoJuridico": libre,
      "/bienes/relevamientos contratosYGravamenes.tipo": codigo,
      "/bienes/relevamientos contratosYGravamenes.descripcion": libre,
      "/bienes/relevamientos contratosYGravamenes.referencia": libre,
      "/bienes/observaciones bienId": idDe("bie"),
      "/bienes/observaciones texto": conSuClave,
      "/bienes/observaciones datoDelAnexo.campo": codigo,
      "/bienes/observaciones datoDelAnexo.valor": libre,
      "/bienes/observaciones/:id/fotos fotos.contenido": foto,
      "/bienes/observaciones/:id/fotos fotos.tipo": fotoDeclarada,
      "/bienes/observaciones/:id/fotos fotos.nombre": con(/^DATO DE PRUEBA OBSERVACION-[a-z-]+-\d\.png$/),
      "/bienes/observaciones/:id/fotos fotos.autor": nombre,
      "/bienes/observaciones/:id/fotos fotos.capturadaEn": instante,
      "/bienes/ocupaciones bienId": idDe("bie"),
      "/bienes/ocupaciones zona.tramo.ramal": codigo,
      "/bienes/ocupaciones caracter": codigo,
      "/bienes/ocupaciones detalle": libre,
      "/bienes/ocupaciones desde": fecha,
      "/bienes/ocupaciones liberadaEl": fecha,
      "/bienes/ocupaciones ocupante": nombre,
      "/bienes/reclamos bienId": idDe("bie"),
      "/bienes/reclamos fecha": fecha,
      "/bienes/reclamos referencia": conSuClave,
      "/bienes/reclamos descripcion": conSuClave,
      "/bienes/reclamos estadoConstatado": codigo,
      "/bienes/reclamos/:id/constatacion estadoConstatado": codigo,
      "/bienes/reclamos/:id/constatacion constatadaPor.nombre": nombre,
      "/bienes/reclamos/:id/constatacion constatadaPor.cargo": libre,
      "/bienes/reclamos/:id/constatacion fechaDeConstatacion": fecha,
      "/bienes/reclamos/:id/constatacion archivo.tipo": pdfDeclarado,
      "/bienes/reclamos/:id/constatacion archivo.contenido": pdf,
      "/bienes/reclamos/:id/constatacion/comunicaciones medio": codigo,
      "/bienes/reclamos/:id/constatacion/comunicaciones destinatarios": codigo,
      "/bienes/reclamos/:id/constatacion/comunicaciones fechaDeEnvio": fecha,
      "/bienes/reclamos/:id/constatacion/comunicaciones constanciaDeEnvio.tipo": pdfDeclarado,
      "/bienes/reclamos/:id/constatacion/comunicaciones constanciaDeEnvio.contenido": pdf,
      "/ambiente/linea-de-base/puntos linea": codigo,
      "/ambiente/linea-de-base/puntos ramal": codigo,
      "/ambiente/linea-de-base/puntos descripcion": conSuClave,
      "/ambiente/linea-de-base/puntos relevadoEl": fecha,
      "/ambiente/linea-de-base/puntos fotos.tipo": fotoDeclarada,
      "/ambiente/linea-de-base/puntos fotos.contenido": foto,
      "/ambiente/linea-de-base/puntos fotos.dispositivo.tomadaEn": tomada,
      "/ambiente/linea-de-base/pasivos linea": codigo,
      "/ambiente/linea-de-base/pasivos ramal": codigo,
      "/ambiente/linea-de-base/pasivos descripcion": conSuClave,
      "/ambiente/linea-de-base/pasivos relevadoEl": fecha,
      "/ambiente/linea-de-base/pasivos fotos.tipo": fotoDeclarada,
      "/ambiente/linea-de-base/pasivos fotos.contenido": foto,
      "/ambiente/linea-de-base/pasivos fotos.dispositivo.tomadaEn": tomada,
      "/ambiente/linea-de-base/pasivos tipo": codigo,
      "/ambiente/linea-de-base/versiones linea": codigo,
      "/ambiente/linea-de-base/versiones/:id/presentacion presentadaEn": instante,
      "/ambiente/linea-de-base/versiones/:id/presentacion medio": codigo,
      "/ambiente/linea-de-base/versiones/:id/presentacion referencia": libre,
      "/ambiente/pasivos-detectados linea": codigo,
      "/ambiente/pasivos-detectados ramal": codigo,
      "/ambiente/pasivos-detectados tipo": codigo,
      "/ambiente/pasivos-detectados descripcion": conSuClave,
      "/ambiente/pasivos-detectados detectadoEn": instante,
      "/ambiente/pasivos-detectados/:id/clasificacion clasificacion": codigo,
      "/ambiente/pasivos-detectados/:id/clasificacion fundamento": libre,
      "/ambiente/pasivos-detectados/:id/comunicacion texto": libre,
      "/ambiente/pasivos-detectados/:id/comunicacion enviadaEn": instante,
      "/ambiente/pasivos-detectados/:id/comunicacion medio": codigo,
      "/ambiente/pasivos-detectados/:id/comunicacion referencia": libre,
      "/acceso/operadores operadorEmpresaId": con(/^(operador-ejemplo|concesionaria)$/),
      "/acceso/operadores razonSocial": libre,
      "/acceso/operadores linea": codigo,
      "/acceso/operadores inscripcion.numero": con(/^PRUEBA-RNOF-\d{3}$/),
      "/acceso/operadores inscripcion.inscriptoEl": fecha,
      "/acceso/operadores inscripcion.constancia": libre,
      "/acceso/operadores vinculacion.causa": codigo,
      "/acceso/operadores vinculacion.vigenteDesde": fecha,
      "/acceso/operadores vinculacion.fundamento": libre,
      "/acceso/operadores/:id/vinculacion causa": codigo,
      "/acceso/operadores/:id/vinculacion vigenteDesde": fecha,
      "/acceso/operadores/:id/vinculacion fundamento": libre,
      "/acceso/solicitudes linea": codigo,
      "/acceso/solicitudes descripcion": conSuClave,
      "/acceso/solicitudes/:id/rechazo fundamento": libre,
      "/acceso/convenios solicitudId": idDe("sol"),
      "/acceso/convenios firmadoPorOperadorEl": fecha,
      "/acceso/convenios firmadoPorConcesionarioEl": fecha,
      "/acceso/convenios clausulas.acceso": libre,
      "/acceso/convenios clausulas.seguridadYMantenimiento": libre,
      "/acceso/convenios clausulas.peaje": libre,
      "/acceso/convenios clausulas.resolucionDeConflictos": libre,
      "/acceso/convenios modeloVersionId": idDe("ver"),
      "/peaje/peaje-maximo linea": codigo,
      "/peaje/peaje-maximo causa": codigo,
      "/peaje/peaje-maximo valor": con(/^0\.\d{5}$/),
      "/peaje/peaje-maximo acto.descripcion": conSuClave,
      "/peaje/peaje-maximo acto.fecha": fecha,
      "/peaje/peaje-maximo vigenteDesde": fecha,
      "/peaje/peaje-maximo vigenteHasta": fecha,
      "/peaje/peaje-maximo tramo.ramal": codigo,
    };
    const textos = () => textosPorCampo(despues);

    it("todo campo cargado tiene su regla, y toda regla se ejercita", () => {
      expect([...textos().keys()].sort()).toEqual(Object.keys(REGLAS).sort());
    });

    it.each(Object.keys(REGLAS))("%s", (campo) => {
      const valores = [...(textos().get(campo) ?? [])];
      expect(valores.length).toBeGreaterThan(0);
      expect(valores.filter((v) => !REGLAS[campo]?.(v))).toEqual([]);
    });

    it("ningún texto lleva un DNI, un CUIT o CUIL que valide, un correo ni una patente que puedan ser de alguien", () => {
      exigirSinDatosDePersonas(textos());
    });
  });
});

describe("con la toma de posesión por delante, como en desarrollo", () => {
  it("una carga que se corta cada pocos pedidos se completa sin repetir nada", async () => {
    const otra = await crearBaseDePrueba();
    try {
      const cargarHasta = (tope: number) => {
        let pedidos = 0;
        return cargar({
          entorno: {
            ...entorno(),
            CONCESION_TOMA_DE_POSESION: "",
            DATABASE_URL: otra.urlApp,
            DATABASE_URL_MIGRACION: otra.urlMigrador,
          },
          referencia: REFERENCIA,
          alPedir: ({ metodo }) => {
            if (metodo !== "GET" && ++pedidos > tope) throw new Error("corte");
          },
        });
      };
      await cargarHasta(Number.POSITIVE_INFINITY);
      await sembrarRed(otra);
      let cortes = 0;
      let resumen: Resumen | null = null;
      while (!resumen) {
        resumen = await cargarHasta(23).catch((error: Error) => {
          expect(error.message).toBe("corte");
          cortes += 1;
          return null;
        });
      }
      expect(cortes).toBeGreaterThan(5);
      const { "pasivo comunicado": _pasivo, ...ambiente } = cuenta("Ambiente") ?? {};
      expect(resumen.modulos.Ambiente).toEqual({
        cuenta: ambiente,
        pendientes: [expect.stringContaining("después de la toma de posesión, que no pasó")],
      });
      for (const modulo of ["Bienes", "Acceso", "Peaje", "Tráfico", "STC"]) {
        expect(resumen.modulos[modulo], modulo).toEqual(conRed.modulos[modulo]);
      }
      const { rows } = await otra.pool.query(
        `select (select count(*)::int from ambiente.puntos_linea_base) as puntos, (select count(*)::int from ambiente.pasivos_linea_base) as pasivos`,
      );
      expect(rows).toEqual([{ puntos: 1, pasivos: 1 }]);
    } finally {
      await otra.cerrar();
    }
  });
});
