// Sin poder leer el acta de la red no se congela el inventario inicial (T1-458; REQ-BIE-006; contrato 5.4.1 y 5.4.2; PBCG
// 2.1.1.1), por HTTP, contra PostgreSQL real y con `crm_app`, la credencial de la API (ADR 0011). Tres casos con las mismas
// pruebas: el módulo armado sin la lectura, y la lectura conectada que falla, en la base o por su cuenta.
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { darDeAltaLinea } from "@crm/red";
import type { LeerActaConfirmadaDeLaRed } from "@crm/red-ferroviaria/contratos";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cerrarInformeConjunto, registrarBien, registrarRelevamiento } from "../aplicacion/index.ts";
import { confirmarCongelamiento, pedirCongelamiento } from "../aplicacion/pedidosDeCongelamiento.ts";
import { type Entorno, prepararEntorno, USUARIOS } from "../entorno.test-utils.ts";

const PEDIDOS = "/bienes/pedidos-de-congelamiento";
const INVENTARIOS = "/bienes/inventarios-iniciales";
const ACTA = { fechaDelActa: "2027-03-10", referenciaDelActa: "Acta de TdP N.º 1" };
const QUIEN_PIDE = USUARIOS.concesionario;
const OTRA_PERSONA: Usuario = { ...USUARIOS.concesionario, id: "u-colega" };

/** El error que sale, el mismo para cualquier falla de la lectura: sin la tabla, la consulta ni el mensaje original. */
const ERROR_INTERNO = {
  type: "https://crm-ferroviario.ar/problemas/error-interno",
  title: "Error interno",
  status: 500,
  detail: "Ocurrió un error inesperado. Ya quedó registrado.",
  codigo: "error-interno",
};

/** Falla la base: la transacción queda cortada y no se puede escribir nada más. */
const fallaLaBase: LeerActaConfirmadaDeLaRed = async (trx) => {
  const { rows } = await sql<typeof ACTA>`select * from prueba.tabla_que_no_esta`.execute(trx);
  return rows[0] ?? null;
};

/** Falla la lectura con la transacción sana: si alguien se tragara el error, el inventario se congelaría. */
const fallaSinCortarLaTransaccion: LeerActaConfirmadaDeLaRed = async (trx) => {
  await sql`select 1`.execute(trx);
  throw new Error("la lectura de prueba.actas_de_la_red necesita READ COMMITTED");
};

describe.each([
  {
    caso: "sin la lectura conectada",
    actaDeLaRed: null,
    problema: {
      type: "https://crm-ferroviario.ar/problemas/acta-de-la-red-sin-conexion",
      title: "No se puede comparar con el acta de la red",
      status: 503,
      detail:
        "No se guardó nada: el sistema no tiene conectada la lectura del acta de la red, y sin compararla no se " +
        "congela el inventario inicial",
      codigo: "acta-de-la-red-sin-conexion",
    },
  },
  {
    caso: "si la lectura falla en la base",
    actaDeLaRed: fallaLaBase,
    problema: ERROR_INTERNO,
  },
  {
    caso: "si la lectura falla con la transacción sana",
    actaDeLaRed: fallaSinCortarLaTransaccion,
    problema: ERROR_INTERNO,
  },
])("el inventario inicial $caso", ({ actaDeLaRed, problema }) => {
  let entorno: Entorno;
  beforeAll(async () => {
    entorno = await prepararEntorno("2027-03-10T12:00:00-03:00", { actaDeLaRed });
  });
  afterAll(() => entorno?.cerrar());

  /** Una línea nueva con un bien relevado y su informe conjunto cerrado: lo que hace falta para congelar. */
  async function prepararLinea(linea: string) {
    await entorno.dbAdmin.transaction().execute((trx) => darDeAltaLinea(trx, { codigo: linea, nombre: linea }));
    const deps = entorno.dependencias;
    const bien = await registrarBien(deps, USUARIOS.reservado, {
      clase: "transferido",
      linea,
      tipo: "vehiculo",
      descripcion: `Camioneta de ${linea}`,
    });
    await registrarRelevamiento(deps, USUARIOS.reservado, {
      bienId: bien.id,
      existencia: "verificada",
      estadoFisico: "Regular",
      estadoJuridico: "Dominio del Estado nacional",
      fecha: "2027-03-05",
      responsable: "Ana Pérez (CNRT)",
    });
    await cerrarInformeConjunto(deps, USUARIOS.reservado, { linea, motivo: "Cierre del informe (contrato 6.1)" });
  }

  const post = async (usuario: Usuario, url: string, payload?: object) =>
    entorno.app.inject({
      method: "POST",
      url,
      headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
      ...(payload ? { payload } : {}),
    });

  /** Las dependencias con la lectura andando, sobre una red que todavía no confirmó su acta. */
  const conLaLectura = () => ({ ...entorno.dependencias, actaDeLaRed: async () => null });
  const pedidoAbierto = (linea: string) => pedirCongelamiento(conLaLectura(), QUIEN_PIDE, { linea, ...ACTA });

  /** Todo lo que podría quedar guardado: cada inventario y cada pedido enteros, y cuánto hay auditado y publicado. */
  async function loGuardado() {
    const { rows } = await sql`
      select (select coalesce(jsonb_agg(to_jsonb(i) order by i.id), '[]') from bienes.inventarios_iniciales i) as inventarios,
             (select coalesce(jsonb_agg(to_jsonb(p) order by p.id), '[]') from bienes.pedidos_de_congelamiento p) as pedidos,
             (select count(*)::int from auditoria.registro) as auditoria,
             (select count(*)::int from eventos.outbox) as eventos`.execute(entorno.dbAdmin);
    return rows[0];
  }

  /** La ruta responde el problema, tal cual y sin nada más, y la base queda como estaba. */
  async function noGuardaNada(url: string, usuario: Usuario, payload?: object) {
    const antes = await loGuardado();
    const r = await post(usuario, url, payload);
    expect(r.statusCode, r.body).toBe(problema.status);
    expect(r.headers["content-type"]).toContain("application/problem+json");
    expect(r.json()).toEqual({ ...problema, instance: url });
    expect(await loGuardado()).toEqual(antes);
  }

  it(`REQ-BIE-006: la ruta de un solo paso no existe; con dos personas, pedir y confirmar responden ${problema.status} y no guardan nada, tampoco si había un pedido abierto (T1-478)`, async () => {
    const { rows } = await sql<{ rol: string }>`select current_user as rol`.execute(entorno.dependencias.db);
    expect(rows).toEqual([{ rol: "crm_app" }]);
    await prepararLinea("un-paso");
    const cuerpo = { linea: "un-paso", ...ACTA };
    const enUnPaso = async () => {
      const antes = await loGuardado();
      for (const usuario of [QUIEN_PIDE, OTRA_PERSONA]) {
        const r = await post(usuario, INVENTARIOS, cuerpo);
        expect(r.statusCode, r.body).toBe(404);
      }
      expect(await loGuardado()).toEqual(antes);
    };
    await enUnPaso();
    await noGuardaNada(PEDIDOS, QUIEN_PIDE, cuerpo);
    const { id } = await pedidoAbierto("un-paso");
    await enUnPaso();
    await noGuardaNada(PEDIDOS, OTRA_PERSONA, cuerpo);
    await noGuardaNada(`${PEDIDOS}/${id}/confirmacion`, OTRA_PERSONA);
  });

  it(`REQ-BIE-006: pedir congelarlo responde ${problema.status} y no guarda el pedido`, async () => {
    await prepararLinea("pedir");
    await noGuardaNada(PEDIDOS, QUIEN_PIDE, { linea: "pedir", ...ACTA });
  });

  it(`REQ-BIE-006: confirmar el pedido responde ${problema.status}, no congela y lo deja abierto; cuando la lectura anda, se confirma`, async () => {
    await prepararLinea("confirmar");
    const { id } = await pedidoAbierto("confirmar");
    await noGuardaNada(`${PEDIDOS}/${id}/confirmacion`, OTRA_PERSONA);
    expect(await confirmarCongelamiento(conLaLectura(), OTRA_PERSONA, id)).toMatchObject({ estado: "confirmado" });
  });

  it("REQ-BIE-006: rechazar y retirar un pedido no congelan nada y siguen andando", async () => {
    for (const { como, usuario, estado } of [
      { como: "rechazo", usuario: OTRA_PERSONA, estado: "rechazado" },
      { como: "retiro", usuario: QUIEN_PIDE, estado: "retirado" },
    ]) {
      await prepararLinea(como);
      const { id } = await pedidoAbierto(como);
      const r = await post(usuario, `${PEDIDOS}/${id}/${como}`, { motivo: "La fecha no es la del acta" });
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json()).toMatchObject({ estado, inventarioId: null });
    }
  });

  it("REQ-BIE-006: quien no puede congelar esa línea recibe su 404 o su 403 de siempre", async () => {
    await prepararLinea("ajena");
    const { id } = await pedidoAbierto("ajena");
    const cuerpo = { linea: "ajena", ...ACTA };
    for (const [usuario, url, payload, estado] of [
      [USUARIOS.soloUrquiza, PEDIDOS, cuerpo, 404],
      [USUARIOS.soloUrquiza, `${PEDIDOS}/${id}/confirmacion`, undefined, 404],
      [USUARIOS.otraEmpresa, `${PEDIDOS}/${id}/confirmacion`, undefined, 404],
      [QUIEN_PIDE, `${PEDIDOS}/${id}/confirmacion`, undefined, 403],
    ] as const) {
      expect((await post(usuario, url, payload)).statusCode, `${usuario.id} ${url}`).toBe(estado);
    }
  });
});

describe("la documentación de las rutas", () => {
  let entorno: Entorno;
  beforeAll(async () => {
    entorno = await prepararEntorno();
  });
  afterAll(() => entorno?.cerrar());

  it("REQ-BIE-006: el OpenAPI documenta el 503 en las dos rutas que comparan con la red, y no en el rechazo ni el retiro; la de un solo paso no figura (T1-478)", () => {
    const { paths } = entorno.app.swagger() as unknown as {
      paths: Record<string, { post?: { responses: Record<string, { description?: string }> } }>;
    };
    const el503 = (ruta: string) => paths[ruta]?.post?.responses["503"]?.description;
    expect(paths[INVENTARIOS]).toBeDefined();
    expect(paths[INVENTARIOS]?.post).toBeUndefined();
    for (const ruta of [PEDIDOS, `${PEDIDOS}/{id}/confirmacion`]) {
      expect(el503(ruta), ruta).toContain("acta-de-la-red-sin-conexion");
    }
    for (const ruta of [`${PEDIDOS}/{id}/rechazo`, `${PEDIDOS}/{id}/retiro`]) {
      expect(paths[ruta]?.post, ruta).toBeDefined();
      expect(el503(ruta), ruta).toBeUndefined();
    }
  });
});
