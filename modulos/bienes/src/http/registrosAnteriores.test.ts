// Lo que ya estaba cargado y auditado antes de T1-499 (REQ-PLA-003, REQ-BIE-006 y REQ-BIE-007; Ley 25.326), por HTTP, contra
// PostgreSQL y el almacén reales y con `crm_app`. La base se migra hasta la 0020 de bienes, se guardan un relevamiento, un
// reclamo, el acta del inventario y una constatación como los guardaba el código de antes, con los datos en claro en la
// auditoría, y después se aplica la 0021. Migrar no toca nada, la verificación del acta y de la constatación da lo mismo, y
// al editar no se pierde el valor anterior.
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { nuevoId } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cerrarInformeConjunto, registrarBien } from "../aplicacion/index.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  congelarComoAntes,
  type Entorno,
  fuentesDelEntorno,
  levantarAlmacenDePrueba,
  prepararEntorno,
  relevarComoAntes,
  USUARIOS,
} from "../entorno.test-utils.ts";

const QUIEN = USUARIOS.concesionario;
const ACTOR = `usuario:${QUIEN.id}`;
const EMPRESA = QUIEN.empresa;
const pdf = (texto: string) => new Uint8Array(Buffer.from(`%PDF-1.7\n${texto}\n%%EOF\n`));

/** Como las guardaba el código de antes: el documento, dentro del nombre. */
const CONSTANCIAS = [
  { parte: "concesionario", representante: "Juan Gómez, DNI 20111222", cargo: "Apoderado", fecha: "2027-03-10" },
  { parte: "concedente", representante: "Laura Díaz", cargo: "Ministerio de Transporte", fecha: "2027-03-10" },
  { parte: "bcyl", representante: "Pedro Ruiz", cargo: "Gerente de BCyL", fecha: "2027-03-10" },
];
const CONSTATADA_POR = { nombre: "Ana Pérez, DNI 25333444", cargo: "Inspectora de la CNRT" };

let entorno: Entorno;
let real: Awaited<ReturnType<typeof levantarAlmacenDePrueba>> | undefined;
let relevamientoId: string;
let inventarioId: string;
let reclamoId: string;

async function http(usuario: Usuario, method: "GET" | "POST" | "PATCH", url: string, estado: number, payload?: object) {
  const r = await entorno.app.inject({
    method,
    url,
    headers: { authorization: `Bearer ${await entorno.token(usuario)}` },
    ...(payload ? { payload } : {}),
  });
  expect(r.statusCode, `${method} ${url}: ${r.body}`).toBe(estado);
  return r.json();
}

const subir = async (clave: string, contenido: Uint8Array) => {
  const almacen = (real as NonNullable<typeof real>).almacen;
  const { version, huella } = await almacen.subir({ clave, contenido, tipo: "application/pdf" });
  return { clave, version, huella, tamano: contenido.length };
};

/** El acta firmada, su fila y su registro encadenado, como los dejaba `cargarActaDelInventarioInicial`. */
async function cargarActaComoAntes(huellaDelContenido: string) {
  const id = nuevoId("aii");
  const archivo = await subir(`bienes/${EMPRESA}/inventarios-iniciales/${inventarioId}/actas/${id}.pdf`, pdf("Acta"));
  const cargadaEn = entorno.reloj.ahora().toISOString();
  await entorno.db.transaction().execute(async (trx) => {
    const datos = { huellaDelContenido, archivo, constancias: CONSTANCIAS, cargadaPor: ACTOR, cargadaEn };
    const registro = await auditar<TablasDeBienes>(trx, {
      actor: ACTOR,
      accion: "cargar-acta",
      recurso: `bienes.inventario-inicial/${inventarioId}`,
      despues: { actaId: id, inventarioId, ...datos },
    });
    await sql`
      insert into bienes.actas_de_inventario_inicial (id, inventario_id, empresa_id, linea, huella_del_contenido,
        archivo_clave, archivo_version, archivo_huella, archivo_tamano, constancias, cargada_por, cargada_en,
        auditoria_secuencia, auditoria_huella)
      values (${id}, ${inventarioId}, ${EMPRESA}, 'belgrano', ${huellaDelContenido}, ${archivo.clave},
        ${archivo.version}, ${archivo.huella}, ${archivo.tamano}, ${JSON.stringify(CONSTANCIAS)}, ${ACTOR},
        ${cargadaEn}, ${registro.secuencia}, ${registro.huella})`.execute(trx);
  });
}

/** Un reclamo con su acta de constatación, con sus registros encadenados, como los dejaba el código de antes. */
async function reclamarComoAntes(bienId: string) {
  const id = nuevoId("rac");
  const constatacionId = nuevoId("cra");
  const clave = `bienes/${EMPRESA}/reclamos/${id}/constataciones/${constatacionId}.pdf`;
  const archivo = await subir(clave, pdf("Constatación"));
  const cargadaEn = entorno.reloj.ahora().toISOString();
  const recurso = `bienes.reclamo/${id}`;
  const reclamo = { fecha: "2027-03-11", referencia: "Nota CNRT 1/2027", descripcion: "Reclama Ulises Vecino" };
  await entorno.db.transaction().execute(async (trx) => {
    await sql`
      insert into bienes.reclamos_de_la_ac (id, bien_id, empresa_id, linea, ramal, fecha, referencia, descripcion,
        registrado_por, registrado_en, actualizado_por, actualizado_en)
      values (${id}, ${bienId}, ${EMPRESA}, 'belgrano', 'c3', ${reclamo.fecha}, ${reclamo.referencia},
        ${reclamo.descripcion}, ${ACTOR}, ${cargadaEn}, ${ACTOR}, ${cargadaEn})`.execute(trx);
    await auditar<TablasDeBienes>(trx, {
      actor: ACTOR,
      accion: "crear",
      recurso,
      despues: { id, bienId, empresaId: EMPRESA, linea: "belgrano", ramal: "c3", version: 1, ...reclamo },
    });
    const registro = await auditar<TablasDeBienes>(trx, {
      actor: ACTOR,
      accion: "adjuntar-constatacion",
      recurso,
      despues: {
        constatacionId,
        reclamoId: id,
        bienId,
        estadoConstatado: "bueno",
        constatadaPor: CONSTATADA_POR,
        fechaDeConstatacion: "2027-03-12",
        archivo,
        cargadaPor: ACTOR,
        cargadaEn,
      },
    });
    await sql`
      insert into bienes.constataciones_de_reclamo (id, reclamo_id, estado_constatado, constato_nombre, constato_cargo,
        fecha_de_constatacion, archivo_clave, archivo_version, archivo_huella, archivo_tamano, cargada_por, cargada_en,
        auditoria_secuencia, auditoria_huella)
      values (${constatacionId}, ${id}, 'bueno', ${CONSTATADA_POR.nombre}, ${CONSTATADA_POR.cargo}, '2027-03-12',
        ${archivo.clave}, ${archivo.version}, ${archivo.huella}, ${archivo.tamano}, ${ACTOR}, ${cargadaEn},
        ${registro.secuencia}, ${registro.huella})`.execute(trx);
  });
  return id;
}

/** Todo lo guardado y auditado, para comparar antes y después de migrar. */
async function guardado() {
  const { rows } = await sql`
    select (select jsonb_agg(to_jsonb(r) order by r.id) from bienes.relevamientos r) as relevamientos,
           (select jsonb_agg(to_jsonb(r) order by r.id) from bienes.reclamos_de_la_ac r) as reclamos,
           (select jsonb_agg(to_jsonb(a) order by a.id) from bienes.actas_de_inventario_inicial a) as actas,
           (select jsonb_agg(to_jsonb(c) order by c.id) from bienes.constataciones_de_reclamo c) as constataciones,
           (select jsonb_agg(to_jsonb(r) order by r.secuencia) from auditoria.registro r) as auditoria`.execute(
    entorno.dbAdmin,
  );
  return rows[0];
}

/** Lo que dice una verificación, sin la hora ni quién la pidió. */
const loQueDice = ({ integro, comprobaciones }: { integro: boolean; comprobaciones: unknown[] }) => ({
  integro,
  comprobaciones,
});
const verificaciones = async () => ({
  acta: loQueDice(await http(USUARIOS.cnrt, "POST", `/bienes/inventarios-iniciales/${inventarioId}/verificacion`, 200)),
  constatacion: loQueDice(await http(USUARIOS.cnrt, "POST", `/bienes/reclamos/${reclamoId}/verificacion`, 200)),
});

describe("una base con registros cargados antes de la 0021", () => {
  let verificadoAntes: Awaited<ReturnType<typeof verificaciones>>;

  beforeAll(async () => {
    real = await levantarAlmacenDePrueba();
    entorno = await prepararEntorno("2027-03-12T12:00:00-03:00", { almacen: real.almacen, bienesHasta: "0020" });
    const deps = entorno.dependencias;
    const bien = await registrarBien(deps, USUARIOS.reservado, {
      clase: "transferido",
      linea: "belgrano",
      tipo: "estacion",
      descripcion: "Estación de Belgrano",
      ramal: "c3",
      km: 20,
      estado: "bueno",
    });
    relevamientoId = await relevarComoAntes(entorno.db, QUIEN, bien.id, {
      estadoJuridico: "En litigio con Raúl Litigante",
      responsable: "Ana Relevadora",
    });
    await cerrarInformeConjunto(deps, USUARIOS.reservado, { linea: "belgrano", motivo: "Cierre del informe" });
    const inventario = await congelarComoAntes(entorno, {
      linea: "belgrano",
      fechaDelActa: "2027-03-10",
      referenciaDelActa: "Acta de TdP N.º 1",
    });
    inventarioId = inventario.id;
    await cargarActaComoAntes(inventario.huella);
    reclamoId = await reclamarComoAntes(bien.id);
    // T1-369: el código de hoy lee la tabla de las marcas, que en la 0020 no existe. Está vacía solo mientras se verifica;
    // después la crea la 0027.
    await sql`create table bienes.constataciones_anteriores_a_la_tdp (constatacion_id text, fecha_de_la_tdp date)`.execute(
      entorno.dbAdmin,
    );
    await sql`grant select on bienes.constataciones_anteriores_a_la_tdp to crm_app`.execute(entorno.dbAdmin);
    verificadoAntes = await verificaciones();
    await sql`drop table bienes.constataciones_anteriores_a_la_tdp`.execute(entorno.dbAdmin);
  });

  afterAll(async () => {
    await entorno?.cerrar();
    await real?.detener();
  });

  it("REQ-BIE-006 y REQ-BIE-007: migrar no toca ningún registro, y la verificación del acta y de la constatación da lo mismo", async () => {
    expect(verificadoAntes).toMatchObject({ acta: { integro: true }, constatacion: { integro: true } });
    const antes = await guardado();
    expect(await entorno.base.migrar(await fuentesDelEntorno())).toBeDefined();
    expect(await guardado()).toEqual(antes);
    expect(await verificaciones()).toEqual(verificadoAntes);
    // Lo cargado antes se sigue leyendo tal cual.
    const inventario = await http(USUARIOS.cnrt, "GET", `/bienes/inventarios-iniciales/${inventarioId}`, 200);
    expect(inventario.acta.constancias).toEqual(CONSTANCIAS);
  });

  it("REQ-PLA-003: al editar uno de antes, el valor que se pisa queda guardado y el registro nuevo lleva su id", async () => {
    const casos = [
      {
        url: `/bienes/relevamientos/${relevamientoId}`,
        recurso: `bienes.relevamiento/${relevamientoId}`,
        cambio: { responsable: "Pedro Reemplazo" },
        antes: { responsable: "Ana Relevadora", estadoJuridico: "En litigio con Raúl Litigante" },
        despues: { responsable: "Pedro Reemplazo", estadoJuridico: "En litigio con Raúl Litigante" },
      },
      {
        url: `/bienes/reclamos/${reclamoId}`,
        recurso: `bienes.reclamo/${reclamoId}`,
        cambio: { descripcion: "Reclama Vera Vecina" },
        antes: { descripcion: "Reclama Ulises Vecino" },
        despues: { descripcion: "Reclama Vera Vecina" },
      },
    ];
    for (const { url, recurso, cambio, antes, despues } of casos) {
      await http(USUARIOS.colega, "PATCH", url, 200, { version: 1, ...cambio });
      type Lado = { textosGuardados: { campo: string; id: string }[] };
      const { rows } = await sql<{ antes: Lado; despues: Lado }>`
        select antes, despues from auditoria.registro where recurso = ${recurso} and accion = 'modificar'`.execute(
        entorno.dbAdmin,
      );
      expect(rows).toHaveLength(1);
      const { rows: filas } = await sql<{ id: string; texto: string }>`
        select id, texto from bienes.textos_de_la_auditoria where recurso = ${recurso}`.execute(entorno.db);
      const dice = (lado: Lado | undefined) =>
        Object.fromEntries(
          (lado?.textosGuardados ?? []).map(({ campo, id }) => [campo, filas.find((f) => f.id === id)?.texto]),
        );
      expect([dice(rows[0]?.antes), dice(rows[0]?.despues)]).toEqual([antes, despues]);
      for (const valor of [...Object.values(antes), ...Object.values(despues)]) {
        expect(JSON.stringify(rows)).not.toContain(valor);
      }
    }
  });
});
