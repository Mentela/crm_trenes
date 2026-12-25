// El inventario inicial de bienes contra el Acta de Toma de Posesión de la red, con la aplicación armada (T1-454;
// REQ-BIE-006; contrato 5.4.1, 5.4.2 y 6.1.4 a 6.1.6; PBCG 2.1.1.1): composicion.ts le da a bienes la lectura del acta
// confirmada de la red, con su candado (ADR 0009 §2). Es el sentido inverso de actaDeTdPDeLaRed.test.ts (T1-440). La app
// se arma como en el arranque (`crearApp` + `componerModulos`) y atiende como `crm_app`, contra una base efímera y un S3
// reales; todo se carga y se congela por las rutas. Hay tres líneas y cada una se congela una vez: cada grupo tiene su base.
// Bienes se congela entre dos personas, una que pide y otra que confirma (T1-476 y T1-481): el acta de la red se compara en
// los dos pasos.
import { randomUUID } from "node:crypto";
import { crearAlmacen } from "@crm/archivos";
import { levantarS3DePrueba, type S3DePrueba } from "@crm/archivos/pruebas";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { crearApp } from "./app.ts";
import { componerModulos } from "./composicion.ts";
import { leerConfiguracionDeLosModulos } from "./configuracionDeLosModulos.ts";
import {
  baseMigrada,
  congelarBienesEntreDos,
  identidadDePrueba,
  PEDIDOS_DE_CONGELAMIENTO,
} from "./pruebas.test-utils.ts";

const EMPRESA = "concesionaria";
const OTRA_EMPRESA = "otra-concesionaria";
const ACTAS = "/red/actas-de-tdp";
const RAMALES = { belgrano: "C3", "san-martin": "SM1", urquiza: "U1" } as const;
type Linea = keyof typeof RAMALES;
const LINEAS = Object.keys(RAMALES) as Linea[];

type Acta = { fechaDelActa: string; referenciaDelActa: string };
/** La app usa el reloj del sistema: el día del acta tiene que ser pasado. */
const ACTA: Acta = { fechaDelActa: "2026-06-15", referenciaDelActa: "Acta de TdP N.º 1" };
const OTRA_FECHA: Acta = { ...ACTA, fechaDelActa: "2026-06-14" };
const OTRA_REFERENCIA: Acta = { ...ACTA, referenciaDelActa: "Acta de TdP N.º 2" };

const usuario = (id: string, empresa = EMPRESA): Usuario => ({
  id,
  nombre: id,
  empresa,
  // Cerrar el informe conjunto de bienes lee la identidad de los ocupantes: pide el rol reservado (Ley 25.326).
  roles: ["concesionario", "datos_reservados"],
  alcance: { empresas: [empresa], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
});
const ANA = usuario("u-ana");
const BETO = usuario("u-beto");
const DE_LA_OTRA = usuario("u-otra", OTRA_EMPRESA);
const SEGUNDA_DE_LA_OTRA = usuario("u-otra-2", OTRA_EMPRESA);
/** Quién pide congelar bienes y quién lo confirma. */
type Personas = readonly [Usuario, Usuario];
const LAS_DOS: Personas = [ANA, BETO];
const LAS_DOS_DE_LA_OTRA: Personas = [DE_LA_OTRA, SEGUNDA_DE_LA_OTRA];

let s3: S3DePrueba;
let bucket: string;

beforeAll(async () => {
  s3 = await levantarS3DePrueba();
  bucket = `crm-t1-454-${randomUUID().slice(0, 8)}`;
}, 60_000);
afterAll(() => s3?.detener());

/**
 * Una base con las tres líneas de la red cargadas y la app de cada empresa concesionaria sobre ella. Si algo falla a mitad
 * de camino, quien llama no recibe con qué cerrar: acá se cierran las aplicaciones y se borra la base.
 */
async function montar(empresas: readonly string[]) {
  const base = await baseMigrada();
  const apps = new Map<string, { app: FastifyInstance; tokenDe: (quien: Usuario) => Promise<string> }>();
  /** Borra la base aunque una aplicación no cierre bien: el error sale igual, después. */
  async function cerrar() {
    try {
      for (const cierre of await Promise.allSettled([...apps.values()].map(({ app }) => app.close()))) {
        if (cierre.status === "rejected") throw cierre.reason;
      }
    } finally {
      await base.cerrar();
    }
  }

  async function armarLaApp(empresa: string) {
    const configuracion = leerConfiguracionDeLosModulos({
      CONCESION_EMPRESA: empresa,
      CONCESION_TOMA_DE_POSESION: `${ACTA.fechaDelActa}T00:00:00-03:00`,
      ARCHIVOS_S3_ENDPOINT: s3.endpoint,
      ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
      ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
      ARCHIVOS_S3_BUCKET: bucket,
      ARCHIVOS_RETENCION_DIAS: "1",
    });
    // Paso del despliegue, no del arranque.
    await crearAlmacen(configuracion.archivos).prepararBucket();
    const { verificar, emisor } = await identidadDePrueba({ empresaConcesionaria: empresa });
    const modulos = componerModulos({ pool: base.poolApp, configuracion });
    const app = crearApp({ db: base.dbApp, verificar, modulos });
    apps.set(empresa, { app, tokenDe: (quien) => emisor.tokenDe(quien) });
    await app.ready();
  }

  /** Cada usuario pide a la app de su empresa. */
  async function pedir(quien: Usuario, method: "GET" | "POST", url: string, payload?: object) {
    const suya = apps.get(quien.empresa);
    if (!suya) throw new Error(`no se armó la app de ${quien.empresa}`);
    const headers = { authorization: `Bearer ${await suya.tokenDe(quien)}` };
    return suya.app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
  }
  async function crear(quien: Usuario, url: string, cuerpo: object) {
    const respuesta = await pedir(quien, "POST", url, cuerpo);
    expect(respuesta.statusCode, `${url}: ${respuesta.body}`).toBe(201);
    return respuesta.json();
  }

  async function cargarLaRed(linea: Linea) {
    await crear(ANA, "/red/carga-inicial/lineas", { codigo: linea, nombre: linea });
    await crear(ANA, "/red/carga-inicial/listados-de-ramales", {
      linea,
      archivo: `${linea}.csv`,
      contenido: [
        "pagina;fila;ramal;entre;km_desde;km_hasta;longitud;vias;km_via;situacion",
        `21;1;${RAMALES[linea]};Cabecera – Punta;0,000;100,000;100,000;;;en operación`,
        "",
      ].join("\n"),
      vigenteDesde: "2026-01-01",
    });
  }

  try {
    for (const empresa of empresas) await armarLaApp(empresa);
    for (const linea of LINEAS) await cargarLaRed(linea);
  } catch (error) {
    // El error que importa es el del montaje: si además falla el cierre, se avisa y no lo tapa.
    await cerrar().catch((alCerrar: unknown) => console.warn("No se pudo cerrar el montaje:", alCerrar));
    throw error;
  }

  return {
    base,
    pedir,
    /** Un bien relevado y el informe conjunto de la línea cerrado: lo que hace falta para congelar bienes. */
    async cerrarInforme(linea: Linea, quien = ANA) {
      const ubicacion = { ramal: RAMALES[linea].toLowerCase(), km: 20 };
      const estacion = { clase: "transferido", tipo: "estacion", descripcion: `Estación de ${linea}` };
      const bien = await crear(quien, "/bienes/inventario", { ...estacion, linea, ...ubicacion });
      await crear(quien, "/bienes/relevamientos", {
        bienId: bien.id,
        existencia: "verificada",
        estadoFisico: "Regular",
        estadoJuridico: "Dominio del Estado nacional",
        fecha: "2026-05-20",
        responsable: "Inspección de la CNRT",
      });
      await crear(quien, "/bienes/informes-conjuntos", { linea, motivo: "Cierre del informe inicial" });
    },
    /** Registra un acta pendiente en la red y devuelve cómo la confirma otra persona. */
    async registrarEnLaRed(linea: Linea, acta: Acta) {
      const contenido = Buffer.from("%PDF-1.7\nActa de Toma de Posesión\n%%EOF\n").toString("base64");
      const archivo = { tipo: "application/pdf", contenido };
      const { actaId } = await crear(ANA, ACTAS, { linea, ...acta, archivo });
      return {
        confirmar: () => pedir(BETO, "POST", `${ACTAS}/${actaId}/confirmacion`),
        descartar: () => crear(BETO, `${ACTAS}/${actaId}/descarte`, { motivo: "Se registra de nuevo" }),
      };
    },
    /** El primer paso: pide congelar bienes, sin congelar nada. */
    pedirCongelar: (linea: Linea, acta: Acta, quien = ANA) =>
      pedir(quien, "POST", PEDIDOS_DE_CONGELAMIENTO, { linea, ...acta }),
    /** Deja un pedido abierto y devuelve cómo lo confirma una persona y cómo lo retira quien lo pidió. */
    async dejarPedido(linea: Linea, acta: Acta, quien = ANA) {
      const { id } = await crear(quien, PEDIDOS_DE_CONGELAMIENTO, { linea, ...acta });
      return {
        confirmar: (confirma: Usuario) => pedir(confirma, "POST", `${PEDIDOS_DE_CONGELAMIENTO}/${id}/confirmacion`),
        async retirar() {
          const motivo = "Se pide de nuevo con el acta de la red";
          const respuesta = await pedir(quien, "POST", `${PEDIDOS_DE_CONGELAMIENTO}/${id}/retiro`, { motivo });
          expect(respuesta.statusCode, respuesta.body).toBe(200);
        },
      };
    },
    /** Los dos pasos: una persona pide y otra confirma. */
    congelarBienes: (linea: Linea, acta: Acta, quienes = LAS_DOS) =>
      congelarBienesEntreDos((quien, url, cuerpo) => pedir(quien, "POST", url, cuerpo), { linea, ...acta }, quienes),
    /** Con qué acta y por quiénes quedó congelada la línea, y cuántas veces se auditó y se publicó. */
    async congelado(linea: Linea, empresa = EMPRESA) {
      const { rows } = await base.pool.query(
        `select
           (select jsonb_agg(jsonb_build_object('fechaDelActa', fecha_del_acta, 'referenciaDelActa', referencia_del_acta,
                    'pidio', pedido_por, 'confirmo', congelado_por))
              from bienes.inventarios_iniciales where linea = $1 and empresa_id = $2) as bienes,
           (select count(*)::int from auditoria.registro where accion = 'congelar'
               and despues->>'linea' = $1 and despues->>'empresaId' = $2) as "auditoriasDeBienes",
           (select count(*)::int from eventos.outbox where tipo = 'bienes.inventario-inicial-congelado'
               and datos->>'linea' = $1 and datos->>'empresaId' = $2) as "eventosDeBienes",
           (select jsonb_agg(jsonb_build_object('fechaDelActa', fecha_de_tdp, 'referenciaDelActa', acta))
              from red_ferroviaria.inventarios_de_inicio where linea = $1) as red,
           (select count(*)::int from auditoria.registro where accion = 'congelar-inventario-de-inicio'
               and despues->>'linea' = $1) as "auditoriasDeLaRed",
           (select count(*)::int from eventos.outbox where tipo = 'red-ferroviaria.inventario-de-inicio-congelado'
               and datos->>'linea' = $1) as "eventosDeLaRed"`,
        [linea, empresa],
      );
      return rows[0];
    },
    /** Todo lo auditado y lo publicado en la base: un rechazo no suma nada, tampoco con otro nombre. */
    async rastros() {
      const { rows } = await base.pool.query(
        `select (select count(*)::int from auditoria.registro) as auditoria,
                (select count(*)::int from eventos.outbox) as outbox,
                (select count(*)::int from bienes.inventarios_iniciales) as bienes,
                (select count(*)::int from bienes.pedidos_de_congelamiento) as pedidos,
                (select count(*)::int from bienes.pedidos_de_congelamiento where estado = 'abierto') as abiertos`,
      );
      return rows[0];
    },
    cerrar,
  };
}
type Montaje = Awaited<ReturnType<typeof montar>>;

const BIENES_SIN_CONGELAR = { bienes: null, auditoriasDeBienes: 0, eventosDeBienes: 0 };
const bienesCon = (acta: Acta, [pide, confirma]: Personas = LAS_DOS) => ({
  bienes: [{ ...acta, pidio: `usuario:${pide.id}`, confirmo: `usuario:${confirma.id}` }],
  auditoriasDeBienes: 1,
  eventosDeBienes: 1,
});
const RED_SIN_CONGELAR = { red: null, auditoriasDeLaRed: 0, eventosDeLaRed: 0 };
const redCon = (acta: Acta) => ({ red: [acta], auditoriasDeLaRed: 1, eventosDeLaRed: 1 });

type Respuesta = Awaited<ReturnType<Montaje["pedir"]>>;
/** El 409 de bienes, que dice cuál es el acta de la red. */
function esperarQueNoSeaLaDeLaRed(respuesta: Respuesta) {
  expect(respuesta.statusCode, respuesta.body).toBe(409);
  const { codigo, detail } = respuesta.json();
  expect(codigo).toBe("acta-distinta-de-la-de-la-red");
  expect(detail).toContain(`«${ACTA.referenciaDelActa}» del ${ACTA.fechaDelActa}`);
}

describe("el inventario inicial de bienes contra el acta de la red, con la aplicación armada (T1-454)", () => {
  let m: Montaje;
  beforeAll(async () => {
    m = await montar([EMPRESA, OTRA_EMPRESA]);
  }, 120_000);
  afterAll(() => m?.cerrar());

  it("REQ-BIE-006: primero la red: con otra fecha u otra referencia bienes responde 409 al pedir y al confirmar, dice cuál es la de la red y no congela nada; con la misma se congelan los dos", async () => {
    await m.cerrarInforme("belgrano");
    // Lo piden cuando la red todavía no confirmó la suya: en ese momento no hay con qué comparar.
    const anterior = await m.dejarPedido("belgrano", OTRA_FECHA);
    const { confirmar } = await m.registrarEnLaRed("belgrano", ACTA);
    const confirmada = await confirmar();
    expect(confirmada.statusCode, confirmada.body).toBe(201);

    const conElPedido = await m.rastros();
    esperarQueNoSeaLaDeLaRed(await anterior.confirmar(BETO));
    expect(await m.congelado("belgrano")).toEqual({ ...BIENES_SIN_CONGELAR, ...redCon(ACTA) });
    expect(await m.rastros()).toEqual(conElPedido);
    await anterior.retirar();

    const antes = await m.rastros();
    for (const otra of [OTRA_FECHA, OTRA_REFERENCIA]) {
      esperarQueNoSeaLaDeLaRed(await m.pedirCongelar("belgrano", otra));
      expect(await m.congelado("belgrano")).toEqual({ ...BIENES_SIN_CONGELAR, ...redCon(ACTA) });
      expect(await m.rastros()).toEqual(antes);
    }

    await m.congelarBienes("belgrano", ACTA);
    expect(await m.congelado("belgrano")).toEqual({ ...bienesCon(ACTA), ...redCon(ACTA) });
  });

  it("REQ-BIE-006: otra empresa que pide congelar en la línea con un acta distinta de la confirmada por la red también recibe el 409", async () => {
    // La red guarda una sola acta por línea, sin empresa: Belgrano ya la confirmó en el test anterior.
    expect(await m.congelado("belgrano")).toMatchObject(redCon(ACTA));
    await m.cerrarInforme("belgrano", DE_LA_OTRA);
    const antes = await m.rastros();
    for (const otra of [OTRA_FECHA, OTRA_REFERENCIA]) {
      esperarQueNoSeaLaDeLaRed(await m.pedirCongelar("belgrano", otra, DE_LA_OTRA));
      expect(await m.congelado("belgrano", OTRA_EMPRESA)).toMatchObject(BIENES_SIN_CONGELAR);
      expect(await m.rastros()).toEqual(antes);
    }
    await m.congelarBienes("belgrano", ACTA, LAS_DOS_DE_LA_OTRA);
    expect(await m.congelado("belgrano", OTRA_EMPRESA)).toMatchObject(bienesCon(ACTA, LAS_DOS_DE_LA_OTRA));
  });

  it("REQ-BIE-006: primero bienes: un acta pendiente de la red no lo frena y la de otra línea no cuenta; la red responde 409 con otra y con la misma se congelan los dos", async () => {
    await m.cerrarInforme("san-martin");
    // Belgrano ya confirmó ACTA. En San Martín está registrada, sin confirmar.
    const pendiente = await m.registrarEnLaRed("san-martin", ACTA);
    await m.congelarBienes("san-martin", OTRA_REFERENCIA);

    const antes = await m.rastros();
    const rechazada = await pendiente.confirmar();
    expect(rechazada.statusCode, rechazada.body).toBe(409);
    expect(rechazada.json().codigo).toBe("acta-distinta-de-la-de-bienes");
    expect(await m.congelado("san-martin")).toEqual({ ...bienesCon(OTRA_REFERENCIA), ...RED_SIN_CONGELAR });
    expect(await m.rastros()).toEqual(antes);

    await pendiente.descartar();
    const respuesta = await (await m.registrarEnLaRed("san-martin", OTRA_REFERENCIA)).confirmar();
    expect(respuesta.statusCode, respuesta.body).toBe(201);
    expect(await m.congelado("san-martin")).toEqual({ ...bienesCon(OTRA_REFERENCIA), ...redCon(OTRA_REFERENCIA) });
  });

  it("REQ-BIE-006: si no se puede leer el acta de la red, bienes responde 500 al pedir y al confirmar, y no congela nada", async () => {
    await m.cerrarInforme("urquiza");
    async function exigirQueFalleSinLeerla(paso: () => Promise<Respuesta>) {
      const antes = await m.rastros();
      await m.base.pool.query("revoke select on red_ferroviaria.actas_de_tdp from crm_app");
      try {
        const respuesta = await paso();
        expect(respuesta.statusCode, respuesta.body).toBe(500);
      } finally {
        await m.base.pool.query("grant select on red_ferroviaria.actas_de_tdp to crm_app");
      }
      expect(await m.congelado("urquiza")).toEqual({ ...BIENES_SIN_CONGELAR, ...RED_SIN_CONGELAR });
      expect(await m.rastros()).toEqual(antes);
    }
    await exigirQueFalleSinLeerla(() => m.pedirCongelar("urquiza", ACTA));
    const pedido = await m.dejarPedido("urquiza", ACTA);
    await exigirQueFalleSinLeerla(() => pedido.confirmar(BETO));
  });

  it("REQ-BIE-006: quien pidió congelar no puede confirmar (403) y no congela nada; otra persona sí, pero si la red confirmó otra acta después del pedido recibe el 409", async () => {
    // La concesionaria no congeló Urquiza en el test anterior: acá la congela la otra empresa.
    await m.cerrarInforme("urquiza", DE_LA_OTRA);
    /** Quien pidió intenta confirmar: 403, y no queda ni un registro. */
    async function exigirQueNoConfirmeQuienPidio({ confirmar }: Awaited<ReturnType<Montaje["dejarPedido"]>>) {
      const antes = await m.rastros();
      const respuesta = await confirmar(DE_LA_OTRA);
      expect(respuesta.statusCode, respuesta.body).toBe(403);
      expect(respuesta.json().codigo).toBe("separacion-de-funciones");
      expect(await m.congelado("urquiza", OTRA_EMPRESA)).toMatchObject(BIENES_SIN_CONGELAR);
      expect(await m.rastros()).toEqual(antes);
    }
    const conOtra = await m.dejarPedido("urquiza", OTRA_REFERENCIA, DE_LA_OTRA);
    await exigirQueNoConfirmeQuienPidio(conOtra);

    const confirmada = await (await m.registrarEnLaRed("urquiza", ACTA)).confirmar();
    expect(confirmada.statusCode, confirmada.body).toBe(201);
    const antes = await m.rastros();
    esperarQueNoSeaLaDeLaRed(await conOtra.confirmar(SEGUNDA_DE_LA_OTRA));
    expect(await m.congelado("urquiza", OTRA_EMPRESA)).toEqual({ ...BIENES_SIN_CONGELAR, ...redCon(ACTA) });
    expect(await m.rastros()).toEqual(antes);
    await conOtra.retirar();

    // Con la misma acta que la red, lo único que falta es la otra persona.
    const conLaMisma = await m.dejarPedido("urquiza", ACTA, DE_LA_OTRA);
    await exigirQueNoConfirmeQuienPidio(conLaMisma);
    const respuesta = await conLaMisma.confirmar(SEGUNDA_DE_LA_OTRA);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(await m.congelado("urquiza", OTRA_EMPRESA)).toEqual({
      ...bienesCon(ACTA, LAS_DOS_DE_LA_OTRA),
      ...redCon(ACTA),
    });
  });
});

describe("las dos congelaciones a la vez, con la aplicación armada (T1-454)", () => {
  let m: Montaje;
  beforeAll(async () => {
    m = await montar([EMPRESA]);
  }, 120_000);
  afterAll(() => m?.cerrar());

  /** Suelta la que quedó parada aunque el test falle antes: si no, retiene su conexión y `cerrar` no termina. */
  let soltar = async () => {};
  afterEach(() => soltar());

  /**
   * Bloquea una tabla que la primera congelación lee cuando ya tiene el candado del acta de la red: queda parada ahí, con
   * el candado tomado, hasta soltarla. El orden no depende de la carga de la máquina.
   */
  async function pararEn(tabla: string) {
    const conexion = await m.base.pool.connect();
    await conexion.query("begin");
    await conexion.query(`lock table ${tabla} in access exclusive mode`);
    let suelta = false;
    soltar = async () => {
      if (suelta) return;
      suelta = true;
      await conexion.query("rollback");
      conexion.release();
    };
  }
  /** Espera a que una sola transacción de esta base esté esperando la tabla (`relation`) o el candado (`advisory`). */
  const hayUnaEsperando = (tipo: "relation" | "advisory") =>
    expect
      .poll(
        async () =>
          (
            await m.base.pool.query(
              `select 1 from pg_locks where locktype = $1 and not granted
                  and database = (select oid from pg_database where datname = current_database())`,
              [tipo],
            )
          ).rowCount,
        { timeout: 20_000 },
      )
      .toBe(1);

  // Si bienes auditara antes de esperar a la red, tendría la cabeza de la auditoría que la confirmación necesita: se
  // trabarían y PostgreSQL cortaría una.
  it.each([
    { caso: "otra acta", linea: "belgrano", acta: OTRA_REFERENCIA },
    { caso: "la misma acta", linea: "urquiza", acta: ACTA },
  ] as const)(
    "REQ-BIE-006: con la red confirmándose, bienes con $caso espera, ve el acta confirmada y ninguna se traba",
    async ({ linea, acta }) => {
      await m.cerrarInforme(linea);
      const pedido = await m.dejarPedido(linea, acta);
      const { confirmar } = await m.registrarEnLaRed(linea, ACTA);
      await pararEn("red_ferroviaria.inventarios_de_inicio");
      const laRed = confirmar();
      await hayUnaEsperando("relation");
      const deBienes = pedido.confirmar(BETO);
      await hayUnaEsperando("advisory");
      await soltar();

      const [confirmada, respuesta] = await Promise.all([laRed, deBienes]);
      expect(confirmada.statusCode, confirmada.body).toBe(201);
      if (acta === ACTA) expect(respuesta.statusCode, respuesta.body).toBe(200);
      else esperarQueNoSeaLaDeLaRed(respuesta);
      const bienes = acta === ACTA ? bienesCon(ACTA) : BIENES_SIN_CONGELAR;
      expect(await m.congelado(linea)).toEqual({ ...bienes, ...redCon(ACTA) });
    },
  );

  it("REQ-BIE-006: con bienes congelándose, la red con otra acta espera, ve la de bienes y responde 409: queda una sola congelada", async () => {
    await m.cerrarInforme("san-martin");
    const pedido = await m.dejarPedido("san-martin", OTRA_FECHA);
    const { confirmar } = await m.registrarEnLaRed("san-martin", ACTA);
    // Bienes la lee después de comparar con el acta de la red.
    await pararEn("bienes.versiones_bien");
    const deBienes = pedido.confirmar(BETO);
    await hayUnaEsperando("relation");
    const laRed = confirmar();
    await hayUnaEsperando("advisory");
    await soltar();

    const [respuesta, rechazada] = await Promise.all([deBienes, laRed]);
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(rechazada.statusCode, rechazada.body).toBe(409);
    expect(rechazada.json().codigo).toBe("acta-distinta-de-la-de-bienes");
    expect(await m.congelado("san-martin")).toEqual({ ...bienesCon(OTRA_FECHA), ...RED_SIN_CONGELAR });
  });
});
