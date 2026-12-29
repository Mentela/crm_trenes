// Lo congelado en un solo paso antes de T1-478 (REQ-BIE-006; contrato 5.4.2 y 9.6.7), por HTTP, contra PostgreSQL real y
// con `crm_app`, la credencial de la API (ADR 0011). La base se migra hasta la 0019 de bienes, se congelan dos líneas sin
// pedido como lo hacía la ruta que se sacó, y después se aplica la 0020, que exige el pedido. Lo viejo se sigue leyendo,
// verificando y exportando, y se le puede cargar el acta y sus comunicaciones; uno nuevo sin pedido lo rechaza la base.
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { auditar } from "@crm/auditoria";
import { exportarEsquemaCompleto, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cerrarInformeConjunto, contenidoDelInventario, registrarBien } from "../aplicacion/index.ts";
import { leerActaDelInventarioInicial } from "../consultas.ts";
import { type DatosPedidoDeCongelamiento, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { finDeLaLineaDeBase } from "../dominio/lineaDeBase.ts";
import {
  type Entorno,
  fuentesDelEntorno,
  levantarAlmacenDePrueba,
  pedirComoAntes,
  prepararEntorno,
  relevarComoAntes,
  USUARIOS,
} from "../entorno.test-utils.ts";

const PEDIDOS = "/bienes/pedidos-de-congelamiento";
const INVENTARIOS = "/bienes/inventarios-iniciales";
const ACTA = { fechaDelActa: "2027-03-10", referenciaDelActa: "Acta de TdP N.º 1" };
const EMPRESA = USUARIOS.concesionario.empresa;
const QUIEN_PIDE = USUARIOS.concesionario;
/** La única persona que congelaba, sin nadie más. */
const QUIEN_CONGELO = USUARIOS.colega;
const ACTOR = `usuario:${QUIEN_CONGELO.id}`;

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;

const http = async (usuario: Usuario, method: "GET" | "POST", url: string, payload?: object) =>
  entorno.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(payload ? { payload } : {}),
  });
async function leer(url: string, usuario: Usuario = USUARIOS.cnrt) {
  const r = await http(usuario, "GET", url);
  expect(r.statusCode, r.body).toBe(200);
  return r.json();
}

const RAMALES = { belgrano: "c3", urquiza: "u1" } as const;
type Linea = keyof typeof RAMALES;

/** Un bien relevado y el informe conjunto de la línea cerrado; devuelve el id del bien. */
async function prepararLinea(linea: Linea) {
  const deps = entorno.dependencias;
  const bien = await registrarBien(deps, USUARIOS.reservado, {
    clase: "transferido",
    linea,
    tipo: "estacion",
    descripcion: `Estación de ${linea}`,
    ramal: RAMALES[linea],
    km: 20,
    estado: "bueno",
  });
  // Por la base: el caso de uso de hoy guarda los textos aparte, en una tabla que la 0019 todavía no tiene (T1-499).
  await relevarComoAntes(entorno.db, USUARIOS.reservado, bien.id, {
    estadoJuridico: "Dominio del Estado nacional",
    responsable: "Ana Pérez (CNRT)",
  });
  await cerrarInformeConjunto(deps, USUARIOS.reservado, { linea, motivo: "Cierre del informe (contrato 6.1)" });
  return bien.id;
}

/**
 * Lo que guardaba la ruta de un solo paso, en una transacción y como crm_app: la auditoría, el inventario sin pedido, su
 * evento y, si había un pedido abierto, el pedido sin efecto con su auditoría y su evento.
 */
const congelarComoAntes = (linea: Linea, pedidoId: string | null) =>
  entorno.db.transaction().execute(async (trx) => {
    const { contenido, huella } = await contenidoDelInventario(trx, EMPRESA, linea, ACTA, null);
    const { bienes, ...delActa } = contenido;
    const id = nuevoId("bii");
    const en = entorno.reloj.ahora().toISOString();
    const registro = await auditar<TablasDeBienes>(trx, {
      actor: ACTOR,
      accion: "congelar",
      recurso: `bienes.inventario-inicial/${id}`,
      despues: {
        id,
        ...delActa,
        finDeLaLineaDeBase: finDeLaLineaDeBase(delActa.fechaDelActa),
        huella,
        bienes: bienes.length,
        enDiscrepancia: 0,
        bienesEnDiscrepancia: [],
        congeladoPor: ACTOR,
        congeladoEn: en,
      },
    });
    await sql`
      insert into bienes.inventarios_iniciales (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta,
        referencia_del_acta, contenido, huella, bienes, en_discrepancia, congelado_por, congelado_en, auditoria_secuencia,
        auditoria_huella)
      values (${id}, ${EMPRESA}, ${linea}, ${delActa.informeConjuntoId}, ${ACTA.fechaDelActa}, ${ACTA.referenciaDelActa},
        ${JSON.stringify(contenido)}, ${huella}, ${bienes.length}, 0, ${ACTOR}, ${en}, ${registro.secuencia},
        ${registro.huella})`.execute(trx);
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.inventarioInicialCongelado,
      datos: {
        inventarioId: id,
        ...delActa,
        huella,
        bienes: bienes.length,
        bienesEnDiscrepancia: [],
        congeladoEn: en,
        autor: ACTOR,
      },
    });
    if (pedidoId) {
      await sql`update bienes.pedidos_de_congelamiento set estado = 'sin_efecto', inventario_id = ${id}
                 where id = ${pedidoId}`.execute(trx);
      const datos: DatosPedidoDeCongelamiento = {
        pedidoId,
        empresaId: EMPRESA,
        linea,
        estado: "sin_efecto",
        ...ACTA,
        huella,
        pedidoPor: `usuario:${QUIEN_PIDE.id}`,
        inventarioId: id,
        en,
        autor: ACTOR,
      };
      await auditar<TablasDeBienes>(trx, {
        actor: ACTOR,
        accion: "dejar-sin-efecto-pedido-de-congelamiento",
        recurso: `bienes.pedido-de-congelamiento/${pedidoId}`,
        antes: { estado: "abierto" },
        despues: datos,
      });
      await publicar(trx, { ...EVENTOS_DE_BIENES.congelamientoSinEfecto, datos });
    }
    return id;
  });

const comoPdf = (texto: string) => ({
  tipo: "application/pdf",
  contenido: Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`).toString("base64"),
});

/**
 * Las filas de las dos tablas, leídas como crm_app. Sin `sal`, la columna que suma la 0025 (T1-564): el test de abajo exige
 * que en lo viejo quede nula.
 */
async function guardado() {
  const { rows } = await sql`
    select (select jsonb_agg(to_jsonb(i) order by i.id) from bienes.inventarios_iniciales i) as inventarios,
           (select jsonb_agg(to_jsonb(p) - 'sal' order by p.id) from bienes.pedidos_de_congelamiento p) as pedidos`.execute(
    entorno.db,
  );
  return rows[0];
}

describe("lo congelado en un solo paso, con la base que ya exige el pedido", () => {
  let bien: string;
  /** Congelado sin que hubiera ningún pedido. */
  let sinPedido: string;
  /** Congelado con un pedido abierto, que quedó sin efecto. */
  let conPedidoSinEfecto: string;
  let pedidoSinEfecto: string;
  let antes: unknown;

  beforeAll(async () => {
    real = await levantarAlmacenDePrueba();
    entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", { almacen: real.almacen, bienesHasta: "0019" });
    bien = await prepararLinea("belgrano");
    await prepararLinea("urquiza");
    sinPedido = await congelarComoAntes("belgrano", null);
    pedidoSinEfecto = await pedirComoAntes(entorno, { linea: "urquiza", ...ACTA });
    conPedidoSinEfecto = await congelarComoAntes("urquiza", pedidoSinEfecto);
    antes = await guardado();
    await entorno.base.migrar(await fuentesDelEntorno());
    const { rows } =
      await sql`select conname, convalidated from pg_constraint where conname = 'congela_con_pedido'`.execute(
        entorno.dbAdmin,
      );
    expect(rows).toEqual([{ conname: "congela_con_pedido", convalidated: false }]);
  });

  afterAll(async () => {
    await entorno?.cerrar();
    await real?.detener();
  });

  it("REQ-BIE-006: migrar no lo toca, y se lee por las rutas, por la línea de base y por la consulta que usa la red", async () => {
    expect(await guardado()).toEqual(antes);
    const { rows: sales } = await sql`select sal from bienes.pedidos_de_congelamiento`.execute(entorno.db);
    expect(sales).toEqual([{ sal: null }]);
    const viejo = { ...ACTA, congeladoPor: ACTOR, pedidoId: null, pedidoPor: null };
    expect(await leer(`${INVENTARIOS}/${sinPedido}`)).toMatchObject({
      ...viejo,
      id: sinPedido,
      contenido: { ...ACTA, bienes: [{ bienId: bien, estado: "bueno" }] },
      acta: null,
    });
    const { inventarios } = await leer(INVENTARIOS);
    expect(inventarios).toHaveLength(2);
    for (const id of [sinPedido, conPedidoSinEfecto]) {
      expect(inventarios).toContainEqual(expect.objectContaining({ ...viejo, id }));
      const r = await http(USUARIOS.cnrt, "POST", `${INVENTARIOS}/${id}/verificacion`);
      expect(r.json(), r.body).toMatchObject({ integro: true, actaCargada: false });
    }
    expect(await leer(`/bienes/inventario/${bien}/linea-de-base?fecha=2027-03-12`)).toMatchObject({
      inventarioInicial: { id: sinPedido, fechaDelActa: ACTA.fechaDelActa, finDeLaLineaDeBase: "2029-03-10" },
      dentroDeLaLineaDeBase: true,
      inicial: { estado: "bueno" },
    });
    for (const linea of ["belgrano", "urquiza"]) {
      expect(await leerActaDelInventarioInicial(entorno.db, { empresa: EMPRESA, linea })).toEqual(ACTA);
    }
  });

  it("REQ-BIE-006: el pedido que quedó sin efecto y su evento se siguen leyendo, y el pedido no se responde", async () => {
    const guardadoAsi = {
      id: pedidoSinEfecto,
      estado: "sin_efecto",
      inventarioId: conPedidoSinEfecto,
      respondidoPor: null,
      respondidoEn: null,
      motivo: null,
    };
    expect(await leer(`${PEDIDOS}/${pedidoSinEfecto}`, QUIEN_PIDE)).toMatchObject({ ...guardadoAsi, seCongela: null });
    expect((await leer(`${PEDIDOS}?estado=sin_efecto`, QUIEN_PIDE)).pedidos).toMatchObject([guardadoAsi]);
    for (const [como, usuario] of [
      ["confirmacion", QUIEN_CONGELO],
      ["rechazo", QUIEN_CONGELO],
      ["retiro", QUIEN_PIDE],
    ] as const) {
      const r = await http(usuario, "POST", `${PEDIDOS}/${pedidoSinEfecto}/${como}`, {
        ...(como === "confirmacion" ? {} : { motivo: "Tarde" }),
      });
      expect(r.statusCode, r.body).toBe(409);
      expect(r.json()).toMatchObject({
        codigo: "pedido-ya-respondido",
        detail: "El pedido quedó sin efecto: la línea se congeló sin él",
      });
    }
    // El contrato sigue nombrando el tipo y la versión con que está guardado.
    const { rows } = await sql<{ tipo: string; version: number; datos: DatosPedidoDeCongelamiento }>`
      select tipo, version, datos from eventos.outbox where tipo like 'bienes.congelamiento-%' order by seq`.execute(
      entorno.dbAdmin,
    );
    expect(rows).toMatchObject([
      EVENTOS_DE_BIENES.congelamientoPedido,
      {
        ...EVENTOS_DE_BIENES.congelamientoSinEfecto,
        datos: { pedidoId: pedidoSinEfecto, estado: "sin_efecto", inventarioId: conPedidoSinEfecto, autor: ACTOR },
      },
    ]);
  });

  it("REQ-BIE-006: se le carga el acta firmada y las comunicaciones de la huella, y la verificación da íntegro", async () => {
    const huella = (await leer(`${INVENTARIOS}/${sinPedido}`)).huella;
    const acta = await http(QUIEN_PIDE, "POST", `${INVENTARIOS}/${sinPedido}/acta`, {
      archivo: comoPdf("Acta de TdP N.º 1, firmada"),
      constancias: [
        { parte: "concesionario", representante: "Juan Gómez", cargo: "Apoderado", fecha: "2027-03-10" },
        { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-11" },
        { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-11" },
      ],
    });
    expect(acta.statusCode, acta.body).toBe(201);
    for (const destinatario of ["cnrt", "concedente", "bcyl"]) {
      const comunicada = await http(QUIEN_PIDE, "POST", `${INVENTARIOS}/${sinPedido}/comunicaciones`, {
        medio: "carta_documento",
        destinatarios: [destinatario],
        fechaDeEnvio: "2027-03-12",
        constanciaDeEnvio: comoPdf(`Carta documento a ${destinatario}`),
      });
      expect(comunicada.statusCode, comunicada.body).toBe(201);
    }
    const verificado = await http(USUARIOS.cnrt, "POST", `${INVENTARIOS}/${sinPedido}/verificacion`);
    expect(verificado.json(), verificado.body).toMatchObject({
      huella,
      integro: true,
      actaCargada: true,
      faltaComunicarA: [],
    });
    const leido = await leer(`${INVENTARIOS}/${sinPedido}`);
    expect(leido).toMatchObject({ huella, pedidoId: null, acta: { constancias: { length: 3 } } });
    expect(leido.comunicaciones).toHaveLength(3);
  });

  it("REQ-BIE-006, REQ-PLA-011: la exportación completa lo lleva, con el pedido que quedó sin efecto", async () => {
    const destino = await mkdtemp(path.join(tmpdir(), "crm-bienes-expo-"));
    try {
      const carpeta = path.join(destino, "bienes");
      await exportarEsquemaCompleto(entorno.base.db as never, { esquema: "bienes", destino: carpeta, formato: "json" });
      const tabla = async (nombre: string) => JSON.parse(await readFile(path.join(carpeta, `${nombre}.json`), "utf8"));
      const inventarios = await tabla("inventarios_iniciales");
      expect(inventarios).toHaveLength(2);
      for (const id of [sinPedido, conPedidoSinEfecto]) {
        expect(inventarios).toContainEqual(
          expect.objectContaining({ id, congelado_por: ACTOR, pedido_id: null, pedido_por: null }),
        );
      }
      expect(await tabla("pedidos_de_congelamiento")).toMatchObject([
        { id: pedidoSinEfecto, estado: "sin_efecto", inventario_id: conPedidoSinEfecto },
      ]);
    } finally {
      await rm(destino, { recursive: true, force: true });
    }
  });

  it("REQ-BIE-006: uno nuevo sin pedido lo rechaza la base, como crm_app y como la dueña; lo viejo no se vuelve a congelar ni a cambiar", async () => {
    // El mismo inventario viejo, con otro id y en otra empresa: lo único que le falta es el pedido.
    for (const db of [entorno.db, entorno.dbAdmin]) {
      await expect(
        sql`
          insert into bienes.inventarios_iniciales (id, empresa_id, linea, informe_conjunto_id, fecha_del_acta,
            referencia_del_acta, contenido, huella, bienes, en_discrepancia, congelado_por, congelado_en)
          select ${nuevoId("bii")}, 'otra-concesionaria', linea, informe_conjunto_id, fecha_del_acta, referencia_del_acta,
                 contenido, huella, bienes, en_discrepancia, congelado_por, congelado_en
            from bienes.inventarios_iniciales where id = ${sinPedido}`.execute(db),
      ).rejects.toMatchObject({ code: "23514", constraint: "congela_con_pedido" });
      // El `check` también miraría un UPDATE de la fila vieja, pero la base no deja hacer ninguno.
      await expect(
        sql`update bienes.inventarios_iniciales set linea = linea where id = ${sinPedido}`.execute(db),
      ).rejects.toMatchObject({ code: "42501" });
    }
    const otraVez = await http(QUIEN_PIDE, "POST", PEDIDOS, { linea: "belgrano", ...ACTA });
    expect([otraVez.statusCode, otraVez.json().codigo]).toEqual([409, "conflicto"]);
    expect((await http(QUIEN_PIDE, "POST", INVENTARIOS, { linea: "belgrano", ...ACTA })).statusCode).toBe(404);
    expect(await guardado()).toEqual(antes);
  });
});
