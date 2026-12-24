// La carga de punta a punta (T1-375) contra PostgreSQL y S3 reales (ADR 0006): se corta a mitad de camino, se completa
// y se repite sobre la misma base. Después se mira lo que quedó por las rutas y, en la base, la auditoría y los eventos.
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { ListBucketsCommand, S3Client } from "@aws-sdk/client-s3";
import { configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba, type S3DePrueba } from "@crm/archivos/pruebas";
import { verificarCadena } from "@crm/auditoria";
import { crearPool, sql } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cargar, type Resumen } from "./cargar.ts";
import { generarCasos } from "./casos.ts";
import { levantarDesvio } from "./desvio.test-utils.ts";
import { NegativaDeCarga } from "./entorno.ts";
import { esCuilValido, NOMBRES, PREFIJO } from "./ficticios.ts";
import { type Aplicacion, montarAplicacion, type Pedido, USUARIOS } from "./montaje.ts";
import { claveDe, crearCliente, listarSucesos, type Suceso } from "./sucesos.ts";

let base: BaseDePrueba;
let s3: S3DePrueba;
let aplicacion: Aplicacion;
let primera: Resumen;
let segunda: Resumen;
/** Todo lo que se envió a las rutas para escribir. */
const enviados: Pedido[] = [];
let sucesos: Map<string, Suceso>;

const BUCKET = "crm-pruebas-datos";
const entorno = () => ({
  NODE_ENV: "test",
  DATABASE_URL: base.urlApp,
  DATABASE_URL_MIGRACION: base.urlMigrador,
  ARCHIVOS_S3_ENDPOINT: s3.endpoint,
  ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
  ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
  ARCHIVOS_S3_BUCKET: BUCKET,
});

/** El comando `cargar`, como lo corre pnpm. Devuelve lo que muestra y con qué código termina. */
async function correrComando(argumentos: string[], cambios: Record<string, string | undefined> = {}) {
  const carpeta = path.resolve(import.meta.dirname, "..");
  const tsx = path.resolve(carpeta, "../../node_modules/.bin/tsx");
  const env = { PATH: process.env.PATH, ...entorno(), ...cambios };
  return promisify(execFile)(tsx, ["src/cli.ts", ...argumentos], { cwd: carpeta, env }).then(
    ({ stdout }) => ({ codigo: 0, salida: stdout }),
    (error: { code: number; stderr: string }) => ({ codigo: error.code, salida: error.stderr }),
  );
}

async function existeElBucket() {
  const { endpoint, accessKeyId, secretAccessKey } = s3;
  const cliente = new S3Client({
    endpoint,
    region: "us-east-1",
    forcePathStyle: true,
    credentials: { accessKeyId, secretAccessKey },
  });
  try {
    const { Buckets = [] } = await cliente.send(new ListBucketsCommand({}));
    return Buckets.some((b) => b.Name === BUCKET);
  } finally {
    cliente.destroy();
  }
}

beforeAll(async () => {
  [base, s3] = await Promise.all([crearBaseDePrueba(), levantarS3DePrueba()]);
});

afterAll(async () => {
  await aplicacion?.cerrar();
  await base?.cerrar();
  await s3?.detener();
});

describe("negativa", () => {
  it.each([
    ["un túnel a localhost sin NODE_ENV", { NODE_ENV: undefined }],
    ["producción", { NODE_ENV: "production" }],
    ["un almacén que no es local", { ARCHIVOS_S3_ENDPOINT: "https://s3.example.com" }],
    ["el bucket de las evidencias", { ARCHIVOS_S3_BUCKET: "crm-evidencias" }],
    ["credenciales de otro almacén", { ARCHIVOS_S3_ACCESS_KEY_ID: "otra" }],
    ["una retención larga", { ARCHIVOS_RETENCION_DIAS: "21915" }],
    ["una credencial que no es la de la aplicación", { DATABASE_URL: () => base.url }],
  ])("con %s no escribe nada: ni la marca, ni las migraciones, ni el bucket", async (_caso, cambios) => {
    const valores = Object.entries(cambios).map(([k, v]) => [k, typeof v === "function" ? v() : v]);
    await expect(cargar({ entorno: { ...entorno(), ...Object.fromEntries(valores) } })).rejects.toBeInstanceOf(
      NegativaDeCarga,
    );
    const { rows } = await base.pool.query(
      "select nspname from pg_namespace where nspname in ('datos_de_prueba', 'plataforma', 'sucesos')",
    );
    expect(rows).toEqual([]);
    expect(await existeElBucket()).toBe(false);
  });

  it("con una base migrada y con datos, sin la marca, no escribe nada en ella ni crea el bucket", async () => {
    const otra = await crearBaseDePrueba();
    try {
      await otra.migrar(path.resolve(import.meta.dirname, "../../.."));
      await otra.pool.query("insert into red.lineas (codigo, nombre) values ('belgrano', 'Belgrano')");
      const urls = { DATABASE_URL: otra.urlApp, DATABASE_URL_MIGRACION: otra.urlMigrador };
      await expect(cargar({ entorno: { ...entorno(), ...urls } })).rejects.toBeInstanceOf(NegativaDeCarga);
      const { rows } = await otra.pool.query(
        `select to_regnamespace('datos_de_prueba') as marca, (select count(*)::int from auditoria.registro) as auditoria,
                (select count(*)::int from sucesos.sucesos) as sucesos, (select count(*)::int from red.lineas) as lineas`,
      );
      expect(rows).toEqual([{ marca: null, auditoria: 0, sucesos: 0, lineas: 1 }]);
      expect(await existeElBucket()).toBe(false);
    } finally {
      await otra.cerrar();
    }
  });

  it("con el almacén caído falla antes de escribir en la base: la repetición empieza de cero", async () => {
    await expect(
      cargar({ entorno: { ...entorno(), ARCHIVOS_S3_ENDPOINT: "http://127.0.0.1:1" } }),
    ).rejects.toMatchObject({ code: "ECONNREFUSED" });
    const { rows } = await base.pool.query(
      "select nspname from pg_namespace where nspname in ('datos_de_prueba', 'plataforma', 'sucesos')",
    );
    expect(rows).toEqual([]);
  });

  it.each([
    ["sin NODE_ENV", [], { NODE_ENV: undefined }, "NODE_ENV"],
    ["con una fecha inválida", ["--referencia", "ayer"], {}, "--referencia"],
  ])("el comando %s dice por qué y termina con error", async (_caso, argumentos, cambios, motivo) => {
    const { codigo, salida } = await correrComando(argumentos, cambios);
    expect(codigo).toBe(1);
    expect(salida).toContain("no se escribió nada");
    expect(salida).toContain(motivo);
  });
});

describe("carga", () => {
  beforeAll(async () => {
    // Una carga que se corta a la mitad: la siguiente la completa sin repetir nada.
    await expect(
      cargar({
        entorno: entorno(),
        alPedir: (pedido) => {
          if (enviados.length === 120) throw new Error("corte");
          if (pedido.metodo === "POST") enviados.push(pedido);
        },
      }),
    ).rejects.toThrow("corte");
    const anotar = (pedido: Pedido) => {
      if (pedido.metodo === "POST") enviados.push(pedido);
    };
    primera = await cargar({ entorno: entorno(), alPedir: anotar });
    const hastaAca = enviados.length;
    segunda = await cargar({ entorno: entorno(), alPedir: anotar });
    expect(enviados.slice(hastaAca)).toEqual([]);
    expect(await existeElBucket()).toBe(true);

    const configuracion = configuracionDesdeEntorno(entorno());
    aplicacion = await montarAplicacion({
      pool: base.poolApp,
      almacen: crearAlmacen(configuracion),
      tamanoMaximoDeArchivo: configuracion.tamanoMaximo,
      concesion: {
        empresa: "concesionaria",
        tomaDePosesion: new Date("2027-03-01T00:00:00-03:00"),
        finDeConcesion: "2077-02-28",
      },
    });
    const cliente = crearCliente(aplicacion.pedir);
    sucesos = new Map();
    for (const { id } of await listarSucesos(cliente)) {
      const suceso = await cliente.leer<Suceso>("concesionario", `/sucesos/${id}`);
      sucesos.set(claveDe(suceso) ?? id, suceso);
    }
  });

  const leer = <T>(url: string) => crearCliente(aplicacion.pedir).leer<T>("concesionario", url);
  const deClave = (clave: string) => {
    const suceso = sucesos.get(clave);
    if (!suceso) throw new Error(`No se cargó ${clave}`);
    return suceso;
  };
  const hechoRelevante = (clave: string) => deClave(clave).relojes.find((r) => r.clave === "hecho_relevante");

  it("repetirla no duplica nada, y completa la que se cortó", () => {
    const total = generarCasos({ semilla: "crm", referencia: primera.referencia }).length;
    expect(primera.existentes).toBeGreaterThan(0);
    expect(primera.registrados + primera.existentes).toBe(total);
    expect(segunda).toEqual({ ...primera, registrados: 0, existentes: total });
    expect(sucesos.size).toBe(total);
  });

  it("el comando termina con un resumen de lo que cargó", async () => {
    const { codigo, salida } = await correrComando([]);
    expect(codigo).toBe(0);
    expect(salida).toContain(`Sucesos: 0 registrados ahora, ${sucesos.size} de una carga anterior`);
    for (const [linea, n] of Object.entries(primera.porLinea)) expect(salida).toContain(`${linea} ${n}`);
    for (const grupo of ["Por estado", "Por gravedad", "Hecho relevante (24 h)", "Red ferroviaria"]) {
      expect(salida).toContain(`${grupo}: `);
    }
  });

  it("deja al menos 40 sucesos en las tres líneas, de los últimos 12 meses, en todos los estados que se alcanzan", () => {
    expect(sucesos.size).toBeGreaterThanOrEqual(40);
    for (const linea of ["belgrano", "san-martin", "urquiza"]) {
      expect(primera.porLinea[linea], linea).toBeGreaterThanOrEqual(10);
    }
    expect(Object.keys(primera.porGravedad)).toEqual([
      "accidente_grave",
      "accidente_leve",
      "incidente",
      "incidente_grave",
    ]);
    // `en_investigacion` está en el catálogo, pero ninguna ruta de sucesos lo asigna (README, «Lo que falta»).
    expect(Object.keys(primera.porEstado)).toEqual(["cerrado", "informado", "normalizado", "registrado"]);
    const altas = enviados.filter((p) => p.url === "/sucesos").map((p) => p.cuerpo as Record<string, string>);
    const haceUnAnio = primera.referencia.getTime() - 366 * 86_400_000;
    for (const { horaSuceso } of altas) {
      expect(Date.parse(horaSuceso as string)).toBeGreaterThan(haceUnAnio);
      expect(Date.parse(horaSuceso as string)).toBeLessThan(primera.referencia.getTime());
    }
    expect(new Set(altas.map((a) => a.categoria)).size).toBe(8);
  });

  it("deja hechos relevantes comunicados a tiempo y fuera de plazo, corriendo, por vencer y vencidos (contrato 24.3.1)", () => {
    const aTiempo = hechoRelevante("HR-A-TIEMPO");
    expect(aTiempo?.cumplidoEn && aTiempo.cumplidoEn <= aTiempo.vence).toBe(true);
    const tarde = hechoRelevante("HR-TARDE");
    expect(tarde?.cumplidoEn && tarde.cumplidoEn > tarde.vence).toBe(true);
    const ahora = new Date().toISOString();
    for (const clave of ["HR-CORRIENDO", "HR-POR-VENCER"]) {
      expect(hechoRelevante(clave)?.cumplidoEn).toBe(null);
      expect(hechoRelevante(clave)?.vence.localeCompare(ahora)).toBe(1);
    }
    expect(hechoRelevante("HR-VENCIDO")?.cumplidoEn).toBe(null);
    expect(hechoRelevante("HR-VENCIDO")?.vence.localeCompare(ahora)).toBe(-1);
    expect(hechoRelevante("HR-DESCARTADO")?.descartadoEn).toBeTruthy();
    for (const estado of ["corriendo", "por vencer", "vencido"]) {
      expect(primera.hechoRelevante[estado], estado).toBeGreaterThan(0);
    }
  });

  it("deja un arrollamiento en un paso a nivel, comunicado, y un paso a nivel con recurrencia", async () => {
    const { arrollamientos } = await leer<{ arrollamientos: { sucesoId: string }[] }>("/sucesos/arrollamientos");
    const { id } = deClave("ARROLLAMIENTO-PAN");
    expect(arrollamientos.map((a) => a.sucesoId)).toContain(id);
    expect(await leer(`/sucesos/${id}/paso-a-nivel`)).toMatchObject({
      pasoANivel: "regular",
      ordenes: [{ orden: "relevamiento" }],
    });
    const ultimo = await leer(`/sucesos/${deClave("PAN-RECURRENTE-3").id}/recurrencia`);
    expect(ultimo).toMatchObject({ recurrente: true, antecedentes: [{}, {}] });
    expect(await leer(`/sucesos/${deClave("CRUCE-IRREGULAR").id}/paso-a-nivel`)).toMatchObject({
      pasoANivel: "cruce_irregular",
      cierre: { cruceId: null },
    });
  });

  it("deja expedientes completos y presentados, y firmas de los cargos que tiene el realm", async () => {
    for (const clave of ["CERRADO-1", "CERRADO-2", "CERRADO-3"]) {
      const { id, estado } = deClave(clave);
      expect(estado).toBe("cerrado");
      expect(await leer(`/sucesos/${id}/expediente`)).toMatchObject({
        completo: true,
        presentadoEn: expect.any(String),
      });
      expect(await leer(`/sucesos/${id}/investigacion`)).toMatchObject({ firmado: true });
    }
    // No se simulan cargos: al realm le faltan los del resto de las firmas (README, «Lo que falta»).
    const firmas = async (clave: string) => {
      const { documentos, completo } = await leer<{
        completo: boolean;
        documentos: { firmas: { firmante: string }[] }[];
      }>(`/sucesos/${deClave(clave).id}/expediente`);
      expect(completo).toBe(false);
      return documentos.flatMap((d) => d.firmas.map((f) => f.firmante));
    };
    expect(await firmas("EXPEDIENTE-DESCARRILAMIENTO")).toEqual(["jefe_via_y_obras"]);
    expect(await firmas("EXPEDIENTE-OPERADOR")).toEqual(["operador"]);
  });

  it("deja un suceso con datos reservados, que ninguna ruta general muestra", async () => {
    const { id } = deClave("RESERVADOS");
    expect(await leer(`/sucesos/${id}/personas/cantidad`)).toEqual({
      sucesoId: id,
      testigos: 2,
      victimas: 1,
      lesiones: 1,
    });
    expect(JSON.stringify([...sucesos.values()])).not.toContain("Ficticia");
  });

  it("quien aprueba no es quien registró: la firma, la presentación y el cierre son de otra persona", async () => {
    const { rows } = await base.pool.query<{ registro: string; aprobo: string }>(
      `select s.registrado_por as registro, a.actor as aprobo from sucesos.sucesos s
         join auditoria.registro a on a.recurso = 'sucesos.suceso/' || s.id and a.accion = 'cerrar'
        union all
       select i.registrado_por, i.firmado_por from sucesos.informes_de_investigacion i
        where i.firmado_por is not null
        union all
       select e.registrado_por, e.presentado_por from sucesos.expedientes_del_suceso e
        where e.presentado_por is not null`,
    );
    expect(rows).toHaveLength(9);
    for (const { registro, aprobo } of rows) {
      expect(registro).toBe(`usuario:${USUARIOS.concesionario.id}`);
      expect(aprobo).toBe(`usuario:${USUARIOS["jefe-via-belgrano"].id}`);
    }
  });

  it("la cadena de auditoría queda íntegra, con cada alta a nombre de un usuario del realm y su evento", async () => {
    const cadena = await verificarCadena(base.db);
    expect(cadena).toMatchObject({ integra: true, primerError: null });
    expect(cadena.registros).toBeGreaterThan(sucesos.size);

    const actores = await sql<{ actor: string }>`select distinct actor from auditoria.registro`.execute(base.db);
    const delRealm = Object.values(USUARIOS).map((u) => `usuario:${u.id}`);
    for (const { actor } of actores.rows) expect(delRealm).toContain(actor);
    const altas = await sql<{ n: number }>`
      select count(*)::int as n from auditoria.registro
       where accion = 'crear' and recurso like 'sucesos.suceso/%'`.execute(base.db);
    const eventos = await sql<{ n: number }>`
      select count(*)::int as n from eventos.outbox where tipo = 'sucesos.suceso-registrado'`.execute(base.db);
    expect(altas.rows[0]?.n).toBe(sucesos.size);
    expect(eventos.rows[0]?.n).toBe(sucesos.size);
  });

  it("con la base cargada, otra credencial u otra marca siguen sin entrar", async () => {
    await expect(cargar({ entorno: { ...entorno(), DATABASE_URL: base.urlMigrador } })).rejects.toBeInstanceOf(
      NegativaDeCarga,
    );
    const pool = crearPool({ url: base.urlApp, max: 1 });
    try {
      // La aplicación no puede marcar una base por su cuenta.
      await expect(pool.query("update datos_de_prueba.marca set entorno = 'pruebas'")).rejects.toMatchObject({
        code: "42501",
      });
    } finally {
      await pool.end();
    }
  });

  it("reconoce los sucesos aunque alguien haya editado «Otra información útil» o la hora: no registra ni escribe nada", async () => {
    const editar = async (clave: string, cambios: object) => {
      const { id } = deClave(clave);
      const { version } = await leer<Suceso>(`/sucesos/${id}`);
      const cuerpo = { ...cambios, version };
      const { estado } = await aplicacion.pedir({
        usuario: "concesionario",
        metodo: "PATCH",
        url: `/sucesos/${id}`,
        cuerpo,
      });
      expect(estado, clave).toBe(200);
    };
    await editar("HR-CORRIENDO", { otrosDatos: "lo escribió una persona" });
    await editar("HR-VENCIDO", { otrosDatos: "sin novedad" });
    // Con la clave de otro: ninguno de los dos se confunde.
    await editar("RESERVADOS", { otrosDatos: deClave("HR-TARDE").otrosDatos });
    const conocido = Date.parse(deClave("HR-POR-VENCER").horaConocimiento);
    await editar("HR-POR-VENCER", { horaConocimiento: new Date(conocido + 60_000).toISOString() });

    const escrituras: Pedido[] = [];
    const repetida = await cargar({
      entorno: entorno(),
      alPedir: (pedido) => {
        if (pedido.metodo !== "GET") escrituras.push(pedido);
      },
    });
    expect(repetida).toMatchObject({ registrados: 0, existentes: sucesos.size });
    expect(escrituras).toEqual([]);
    expect(await listarSucesos(crearCliente(aplicacion.pedir))).toHaveLength(sucesos.size);
  });

  describe("nadie es real (Ley 25.326, arts. 2 y 4)", () => {
    type Regla = (valor: string) => boolean;
    const con =
      (patron: RegExp): Regla =>
      (valor) =>
        patron.test(valor);
    const libre = con(/^DATO DE PRUEBA: \S/);
    const codigo = con(/^[a-z][a-z0-9_-]*$/);
    const instante = con(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const fecha = con(/^\d{4}-\d{2}-\d{2}$/);
    const nombre: Regla = (valor) => (NOMBRES as readonly string[]).includes(valor);

    /** Una regla por campo de cada ruta. Un campo sin regla hace fallar el test: hay que decidir qué puede llevar. */
    const REGLAS: Record<string, Regla> = {
      "/sucesos linea": codigo,
      "/sucesos ramal": codigo,
      "/sucesos horaSuceso": instante,
      "/sucesos horaConocimiento": instante,
      "/sucesos clase": codigo,
      "/sucesos categoria": codigo,
      "/sucesos subtipo": codigo,
      "/sucesos gravedad": codigo,
      "/sucesos noConformidad": codigo,
      "/sucesos tren": libre,
      "/sucesos locomotora": libre,
      "/sucesos conductor.nombre": nombre,
      "/sucesos conductor.legajo": con(/^PRUEBA-L\d{4}$/),
      "/sucesos jefeTren.nombre": nombre,
      "/sucesos jefeTren.legajo": con(/^PRUEBA-L\d{4}$/),
      "/sucesos origen": libre,
      "/sucesos destino": libre,
      "/sucesos magnitud.vagones.numero": con(/^PRUEBA-V\d{4}$/),
      "/sucesos magnitud.vagones.estado": libre,
      "/sucesos magnitud.detalle": libre,
      "/sucesos clima": libre,
      // La entidad raíz: cada suceso se reconoce como dato de prueba en el listado.
      "/sucesos otrosDatos": con(/^DATO DE PRUEBA \[[^\]]+\]: \S/),
      "/sucesos/:id/inicio-de-trabajos inicioTrabajos": instante,
      "/sucesos/:id/normalizacion normalizadoEn": instante,
      "/sucesos/:id/normalizacion boletinDePrecaucion": con(/^PRUEBA-BP-\d{3}$/),
      "/sucesos/:id/hecho-relevante/descarte fundamento": libre,
      "/sucesos/:id/comunicaciones tipo": codigo,
      "/sucesos/:id/comunicaciones huella": con(/^[0-9a-f]{64}$/),
      "/sucesos/:id/comunicaciones canal": codigo,
      "/sucesos/:id/comunicaciones enviadaEn": instante,
      "/sucesos/:id/comunicaciones envios.destino": codigo,
      "/sucesos/:id/comunicaciones envios.destinatario": con(/^[a-z-]+@example\.org$/),
      "/sucesos/:id/comunicaciones envios.constancia": libre,
      "/sucesos/:id/personas rol": codigo,
      "/sucesos/:id/personas nombre": nombre,
      "/sucesos/:id/personas documento": (valor) =>
        /^CUIL 20-00000\d{3}-\d \(FICTICIO\)$/.test(valor) && !esCuilValido(valor),
      "/sucesos/:id/personas domicilio": libre,
      "/sucesos/:id/personas contacto": con(/^\(000\) 000-\d{4}$/),
      "/sucesos/:id/personas lesiones": libre,
      "/sucesos/:id/evidencias archivo.tipo": con(/^application\/pdf$/),
      "/sucesos/:id/evidencias archivo.contenido": (valor) => {
        const pdf = Buffer.from(valor, "base64").toString("latin1");
        const textos = [...pdf.matchAll(/^\((.*)\) Tj/gm)].map((m) => m[1]);
        return pdf.startsWith("%PDF-") && textos[0] === PREFIJO;
      },
      "/sucesos/:id/evidencias capturadaEn": instante,
      "/sucesos/:id/evidencias origenDeCaptura": codigo,
      "/sucesos/:id/evidencias nombreDeArchivo": con(/^DATO DE PRUEBA .+\.pdf$/),
      "/sucesos/:id/evidencias descripcion": libre,
      "/sucesos/:id/expediente pasoANivel": codigo,
      "/sucesos/:id/expediente empresaOperadora": con(/^operador-ejemplo$/),
      "/sucesos/:id/expediente/documentos tipo": codigo,
      "/sucesos/:id/expediente/documentos contenido.descripcion": libre,
      "/sucesos/:id/expediente/documentos contenido.recursos": libre,
      "/sucesos/:id/expediente/documentos contenido.hecho": libre,
      "/sucesos/:id/expediente/documentos contenido.mecanica": libre,
      "/sucesos/:id/expediente/documentos contenido.causas": libre,
      "/sucesos/:id/expediente/documentos contenido.escribano": libre,
      "/sucesos/:id/expediente/documentos contenido.comisaria": libre,
      "/sucesos/:id/expediente/documentos contenido.fecha": fecha,
      "/sucesos/:id/expediente/documentos contenido.numero": con(/^PRUEBA-D\d+$/),
      "/sucesos/documentos/:id/firmas firmante": codigo,
      "/sucesos/:id/paso-a-nivel/cierre cerradoEn": instante,
      "/sucesos/:id/investigacion causas": libre,
      "/sucesos/:id/investigacion conclusiones": libre,
      "/sucesos/:id/medidas origen": codigo,
      "/sucesos/:id/medidas descripcion": libre,
      "/sucesos/:id/medidas responsable": libre,
      "/sucesos/:id/medidas vence": fecha,
    };

    /** Cada texto de un cuerpo con la ruta de su campo (sin los índices de las listas). */
    function textosDe(valor: unknown, campo = ""): [campo: string, texto: string][] {
      if (typeof valor === "string") return [[campo, valor]];
      if (Array.isArray(valor)) return valor.flatMap((v) => textosDe(v, campo));
      if (valor === null || typeof valor !== "object") return [];
      return Object.entries(valor).flatMap(([clave, v]) => textosDe(v, campo ? `${campo}.${clave}` : clave));
    }
    const textosPorCampo = () => {
      const textos = new Map<string, Set<string>>();
      for (const { url, cuerpo } of enviados) {
        const ruta = url.replace(/[a-z]{3}_[0-9a-f-]{36}/, ":id");
        for (const [campo, valor] of textosDe(cuerpo)) {
          const clave = `${ruta} ${campo}`;
          textos.set(clave, (textos.get(clave) ?? new Set()).add(valor));
        }
      }
      return textos;
    };

    it("todo campo cargado tiene su regla, y toda regla se ejercita", () => {
      expect([...textosPorCampo().keys()].sort()).toEqual(Object.keys(REGLAS).sort());
    });

    it.each(Object.keys(REGLAS))("%s", (campo) => {
      const valores = [...(textosPorCampo().get(campo) ?? [])];
      expect(valores.length).toBeGreaterThan(0);
      expect(valores.filter((v) => !REGLAS[campo]?.(v))).toEqual([]);
    });

    it("ningún texto lleva un DNI, un CUIT o CUIL que valide, un correo fuera de example.org ni una patente que pueda ser de alguien", () => {
      for (const [campo, valores] of textosPorCampo()) {
        if (campo.endsWith("huella") || campo.endsWith("archivo.contenido")) continue;
        for (const valor of valores) {
          for (const [cuil] of valor.matchAll(/\b\d{2}-?\d{8}-?\d\b/g)) expect(esCuilValido(cuil), campo).toBe(false);
          expect(valor, campo).not.toMatch(/\bDNI\b|\b\d{1,2}\.\d{3}\.\d{3}\b/);
          expect(valor.replaceAll("@example.org", ""), campo).not.toContain("@");
          expect(valor, campo).not.toMatch(/\b([A-Z]{3} ?\d{3}|[A-Z]{2} ?\d{3} ?[A-Z]{2})\b/);
        }
      }
      expect([...(textosPorCampo().get("/sucesos otrosDatos") ?? [])].join()).toMatch(/patente PRUEBA-\d{3}/);
    });
  });
});

describe("túnel", () => {
  it("si después de admitir la base el puerto pasa a llevar a otra, corta la carga y no escribe nada en ella", async () => {
    const [local, ajena] = await Promise.all([crearBaseDePrueba(), crearBaseDePrueba()]);
    const desvio = await levantarDesvio(local, ajena);
    try {
      // Migrada, como la de producción: con las mismas credenciales, la carga podría escribir en ella.
      await ajena.migrar(path.resolve(import.meta.dirname, "../../.."));
      let altas = 0;
      const carga = cargar({
        entorno: {
          ...entorno(),
          DATABASE_URL: desvio.url(local.urlApp),
          DATABASE_URL_MIGRACION: desvio.url(local.urlMigrador),
        },
        alPedir: async ({ metodo, url }) => {
          if (metodo !== "POST" || url !== "/sucesos" || ++altas !== 3) return;
          desvio.desviar();
          await desvio.cortar("crm_app");
        },
      });
      await expect(carga).rejects.toThrow("no llega a la misma base");
      expect(altas).toBe(3);
      expect(desvio.desviadas()).toBeGreaterThan(0);
      const contar = `select (select count(*)::int from sucesos.sucesos) as sucesos,
        (select count(*)::int from auditoria.registro) as auditoria, (select count(*)::int from eventos.outbox) as eventos,
        to_regnamespace('datos_de_prueba') as marca`;
      expect((await ajena.pool.query(contar)).rows).toEqual([{ sucesos: 0, auditoria: 0, eventos: 0, marca: null }]);
      expect((await local.pool.query("select count(*)::int as n from sucesos.sucesos")).rows).toEqual([{ n: 2 }]);
    } finally {
      await desvio.cerrar();
      await Promise.all([local.cerrar(), ajena.cerrar()]);
    }
  });
});

describe("semilla", () => {
  const referencia = new Date("2026-12-22T15:00:00Z");

  it.each(["crm", "otra", "demo", "2027", "a", "ñandú"])(
    "con la semilla %s, quien registra y la hora en que se conoció identifican a cada caso",
    (semilla) => {
      const casos = generarCasos({ semilla, referencia });
      expect(new Set(casos.map((c) => `${c.registra} ${c.alta.horaConocimiento}`)).size).toBe(casos.length);
    },
  );

  it("la misma semilla y la misma referencia dan los mismos datos; otra semilla, otros", () => {
    const casos = generarCasos({ semilla: "crm", referencia });
    expect(generarCasos({ semilla: "crm", referencia })).toEqual(casos);
    expect(generarCasos({ semilla: "otra", referencia })).not.toEqual(casos);
    expect(new Set(casos.map((c) => c.clave)).size).toBe(casos.length);
  });
});
