// Responsables de mantenimiento y de circulación (REQ-RED-006). La asignación, en una sola transacción: toma un
// candado por ramal, valida con el dominio (instrumento, vigencia y, para un subcontratista, la autorización del
// Concedente), rechaza los km fuera de la red concesionada y otro responsable de la misma función en esos km a la
// vez, registra el cambio (REQ-RED-033), guarda, audita y publica `red-ferroviaria.responsable-asignado`. La baja
// pone `vigente_hasta` con su propio cambio, y puede adelantar un fin que ya estaba; anular saca la que se cargó por error,
// que deja de contar a toda fecha (T1-422). Las lecturas reciben el ejecutor del llamador y la fecha explícita; los
// km sin asignación son del concesionario de la línea, por defecto.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { conflicto, ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import type { RawBuilder } from "kysely";
import {
  type Conexion,
  type DatosResponsableAnulado,
  type DatosResponsableDadoDeBaja,
  EVENTOS_DE_RED_FERROVIARIA,
  type RamalAsignado,
  type ResponsableDeLaRed,
  type ResponsableDelKm,
  type ResponsablesDelKm,
  type TramoDeLaUbicacion,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import {
  buscarResponsableSuperpuesto,
  type DatosDeResponsable,
  EMPRESA_CONCESIONARIA,
  type FuncionDeResponsable,
  INSTRUMENTO_POR_DEFECTO,
  primerDiaFueraDeLaConcesion,
  ramalesDeLaEmpresa,
  responsableEn,
  responsableFueraDeLaConcesion,
  responsableSuperpuesto,
  type TipoDeResponsable,
  validarResponsable,
} from "../dominio/responsables.ts";
import { otraViaAlCorrer, responsableEnOtraVia } from "../dominio/responsableTrasCorrer.ts";
import { cambioSinFundamento } from "../dominio/textosEnLaAuditoria.ts";
import {
  type CambioConVigencia,
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  validarCambio,
} from "../dominio/vigencia.ts";
import { insertarCambio, numeracionesDelRamal } from "./capas.ts";
import { type ConNumeracion, exigirNumeracionLeida } from "./numeracionLeida.ts";
import { tramosALaFecha } from "./redALaFecha.ts";
import { type ContextoDeEscritura, tramosDelRamal } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales">;

const RE_ID = /^\d{1,18}$/;
const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;

/** Tipos con que quedan los cambios en `red_ferroviaria.cambios`: recurso `ramal/<ramal>`, y `responsable/<id>` al anular. */
const CAMBIO_ASIGNACION = "responsable";
const CAMBIO_BAJA = "baja-de-responsable";
const CAMBIO_ANULACION = "anulacion-de-responsable";

type FilaDeResponsable = {
  id: string;
  linea: string;
  ramal: string;
  km_desde: string;
  km_hasta: string;
  funcion: FuncionDeResponsable;
  empresa: string;
  tipo: TipoDeResponsable;
  autorizacion_acto: string | null;
  autorizacion_fecha: string | null;
  vigente_desde: string;
  vigente_hasta: string | null;
  cambio_vigente_desde: string;
  cambio_acto: string;
  cambio_acto_fecha: string | null;
  cambio_fundamento: string | null;
  cambio_autor: string;
  cambio_retroactivo: boolean;
};

const aResponsable = (f: FilaDeResponsable): ResponsableDeLaRed => ({
  responsableId: f.id,
  linea: f.linea,
  ramal: f.ramal,
  kmDesde: Number(f.km_desde),
  kmHasta: Number(f.km_hasta),
  funcion: f.funcion,
  empresa: f.empresa,
  tipo: f.tipo,
  instrumento: { acto: f.cambio_acto, fecha: f.cambio_acto_fecha },
  autorizacion:
    f.autorizacion_acto === null ? null : { acto: f.autorizacion_acto, fecha: f.autorizacion_fecha as string },
  vigenteDesde: f.vigente_desde,
  vigenteHasta: f.vigente_hasta,
  cambio: {
    vigenteDesde: f.cambio_vigente_desde,
    acto: f.cambio_acto,
    actoFecha: f.cambio_acto_fecha,
    fundamento: f.cambio_fundamento,
    autor: f.cambio_autor,
    retroactivo: f.cambio_retroactivo,
  },
});

/** Las asignaciones que valen. Una anulada nunca rigió: no sale a ninguna fecha (T1-422; contrato 7.2.10.2). */
async function leer(
  conexion: Conexion,
  donde: RawBuilder<boolean>,
  opciones: { bloquear?: boolean } = {},
): Promise<ResponsableDeLaRed[]> {
  const { rows } = await sql<FilaDeResponsable>`
    select r.id::text as id, r.linea, r.ramal, r.km_desde::text as km_desde, r.km_hasta::text as km_hasta, r.funcion,
           r.empresa, r.tipo, r.autorizacion_acto, r.autorizacion_fecha::text as autorizacion_fecha,
           r.vigente_desde::text as vigente_desde, r.vigente_hasta::text as vigente_hasta,
           c.vigente_desde::text as cambio_vigente_desde, c.acto as cambio_acto,
           c.acto_fecha::text as cambio_acto_fecha, c.fundamento as cambio_fundamento, c.autor as cambio_autor,
           c.retroactivo as cambio_retroactivo
      from red_ferroviaria.responsables r
      join red_ferroviaria.cambios c on c.id = r.cambio_id
     where r.anulada_cambio_id is null and ${donde}
     order by r.ramal, r.funcion, least(r.km_desde, r.km_hasta), r.vigente_desde, r.id
     ${opciones.bloquear ? sql`for update of r` : sql``}`.execute(conexion);
  return rows.map(aResponsable);
}

const describir = (r: ResponsableDeLaRed) =>
  `${r.empresa} (${r.tipo}) en el ramal ${r.ramal}, km ${r.kmDesde} a ${r.kmHasta}, vigente desde el ` +
  `${r.vigenteDesde}${r.vigenteHasta ? ` hasta el ${r.vigenteHasta}` : ""}`;

/**
 * Asigna un responsable de mantenimiento o de circulación a un segmento ramal + km. Rechaza una asignación inválida
 * (`cambio-invalido`, 422: sin instrumento o su fecha, un subcontratista sin la autorización del Concedente previa,
 * retroactiva sin fundamento), un ramal que no está en la red (404), km que algún día en que rige quedan fuera de la red
 * concesionada (`responsable-fuera-de-la-concesion`, 422, con el primero de esos días), una vigencia que cruza un
 * corrimiento con el que esos km pasan a ser otra vía (`responsable-cambia-de-via`, 422; T1-422) y otro responsable de la misma
 * función en esos km a la vez (`responsable-superpuesto`, 409; también si otra alta lo gana en paralelo). `leida` es la
 * numeración con que quien pide leyó los km (T1-560), si los leyó: si no es la del día en que empieza, 409.
 */
export async function asignarResponsable<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeResponsable,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
  leida?: ConNumeracion,
): Promise<ResponsableDeLaRed> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const asignacion = validarResponsable(entrada, { autor: contexto.actor, hoy });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    // Un candado por ramal: dos asignaciones del mismo ramal se ordenan y la segunda ve lo que confirmó la primera.
    await sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.responsables/${asignacion.ramal}`}, 0))`.execute(
      trx,
    );
    const ramal = await trx
      .selectFrom("red.ramales")
      .select("linea")
      .where("id", "=", asignacion.ramal)
      .executeTakeFirst();
    if (!ramal) throw noEncontrado("Ramal", asignacion.ramal);

    // REQ-RED-006 y contrato 7.2.10.2: el responsable es de km de la red concesionada todos los días en que rige, también
    // después de un cambio de progresivas o de una baja.
    const sinTramo = primerDiaFueraDeLaConcesion(asignacion, await tramosDelRamal(trx, asignacion.ramal));
    // Técnico 24.1.3: tampoco cubre otra vía desde que se corrió un tramo. Manda lo que pasa primero.
    const otraVia = otraViaAlCorrer(await numeracionesDelRamal(trx, asignacion.ramal), asignacion);
    if (sinTramo && (!otraVia || sinTramo.desde <= otraVia.desde)) {
      throw responsableFueraDeLaConcesion(
        `Los km ${sinTramo.fuera.map((f) => `${f.kmDesde} a ${f.kmHasta}`).join(", ")} del ramal ${asignacion.ramal} no ` +
          `son de la red concesionada desde el ${sinTramo.desde}`,
      );
    }
    // Antes que lo demás: con km leídos en otra numeración, lo que se diga de la vía sería de otro punto (T1-560).
    if (leida) await exigirNumeracionLeida(trx, asignacion.ramal, leida, asignacion.vigenteDesde);
    if (otraVia) throw responsableEnOtraVia(asignacion, otraVia);
    // REQ-RED-006: exactamente un responsable de cada función por km.
    const superpuesto = buscarResponsableSuperpuesto(
      await leer(trx, sql<boolean>`r.ramal = ${asignacion.ramal}`),
      asignacion,
    );
    if (superpuesto) throw responsableSuperpuesto(`Esos km ya están a cargo de ${describir(superpuesto)}`);

    const { cambio } = asignacion;
    const cambioId = await insertarCambio(trx, `ramal/${asignacion.ramal}`, CAMBIO_ASIGNACION, cambio);
    let id: string;
    try {
      const { rows } = await sql<{ id: string }>`
        insert into red_ferroviaria.responsables (linea, ramal, km_desde, km_hasta, funcion, empresa, tipo,
               autorizacion_acto, autorizacion_fecha, cambio_id, vigente_desde, vigente_hasta)
        values (${ramal.linea}, ${asignacion.ramal}, ${asignacion.kmDesde.toFixed(3)}::numeric,
                ${asignacion.kmHasta.toFixed(3)}::numeric, ${asignacion.funcion}, ${asignacion.empresa},
                ${asignacion.tipo}, ${asignacion.autorizacion?.acto ?? null},
                ${asignacion.autorizacion?.fecha ?? null}::date, ${cambioId}::bigint, ${asignacion.vigenteDesde}::date,
                ${asignacion.vigenteHasta}::date)
        returning id::text as id`.execute(trx);
      id = (rows[0] as { id: string }).id;
    } catch (error) {
      if ((error as { code?: unknown }).code === "23P01") {
        throw responsableSuperpuesto(
          `Se superpone con otro responsable del ramal ${asignacion.ramal} cargado al mismo tiempo`,
        );
      }
      throw error;
    }

    const asignado: ResponsableDeLaRed = {
      responsableId: id,
      linea: ramal.linea,
      ramal: asignacion.ramal,
      kmDesde: asignacion.kmDesde,
      kmHasta: asignacion.kmHasta,
      funcion: asignacion.funcion,
      empresa: asignacion.empresa,
      tipo: asignacion.tipo,
      instrumento: { acto: cambio.acto as string, fecha: cambio.actoFecha },
      autorizacion: asignacion.autorizacion,
      vigenteDesde: asignacion.vigenteDesde,
      vigenteHasta: asignacion.vigenteHasta,
      cambio,
    };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "asignar-responsable",
      recurso: `red-ferroviaria.responsable/${id}`,
      despues: asignado,
    });
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.responsableAsignado,
      datos: { ...asignado, cambio: cambioSinFundamento(cambio) },
    });
    return asignado;
  });
}

/**
 * Le pone la baja a una asignación desde `vigenteDesde` (o la fecha del acto), con el acto que la ordena o su
 * fundamento. Desde ese día esos km vuelven al concesionario, salvo otra asignación. Si ya tenía un fin, lo adelanta con
 * su fundamento, y el que tenía queda guardado (T1-422). Rechaza una asignación que no existe o se anuló (404) y una baja
 * inválida o que no cae dentro de su vigencia (`cambio-invalido`, 422): alargarla es otra asignación.
 */
export async function darDeBajaResponsable<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDelCambio & { responsableId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<DatosResponsableDadoDeBaja> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const responsableId = String(entrada?.responsableId ?? "");
  if (!RE_ID.test(responsableId)) throw noEncontrado("Responsable", responsableId);
  const baja = validarCambio(entrada, { autor: contexto.actor, hoy });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const [asignado] = await leer(trx, sql<boolean>`r.id = ${responsableId}::bigint`, { bloquear: true });
    if (!asignado) throw noEncontrado("Responsable", responsableId);
    const { vigenteHasta: finAnterior } = asignado;
    if (baja.vigenteDesde <= asignado.vigenteDesde) {
      throw cambioInvalido([
        {
          campo: "vigenteDesde",
          mensaje: `La baja tiene que ser posterior al inicio de la asignación (${asignado.vigenteDesde})`,
        },
      ]);
    }
    if (finAnterior !== null) exigirQueAdelante(finAnterior, baja);
    const cambioId = await insertarCambio(trx, `ramal/${asignado.ramal}`, CAMBIO_BAJA, baja);
    if (finAnterior !== null) {
      // Contrato 24.3.3: el fin que tenía no se pierde. La base no deja mover el de la asignación sin esta fila.
      await trx
        .insertInto("red_ferroviaria.fines_adelantados_de_responsables")
        .values({
          ...{ responsable_id: responsableId, fin_anterior: finAnterior },
          ...{ fin: baja.vigenteDesde, cambio_id: cambioId },
        })
        .execute();
    }
    await trx
      .updateTable("red_ferroviaria.responsables")
      .set({ vigente_hasta: baja.vigenteDesde })
      .where("id", "=", responsableId)
      .execute();
    const conBaja = { ...asignado, vigenteHasta: baja.vigenteDesde, finAnterior, baja };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "dar-de-baja-responsable",
      recurso: `red-ferroviaria.responsable/${responsableId}`,
      antes: asignado,
      despues: conBaja,
    });
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.responsableDadoDeBaja,
      datos: { ...conBaja, cambio: cambioSinFundamento(asignado.cambio), baja: cambioSinFundamento(baja) },
    });
    return conBaja;
  });
}

/** Un fin ya puesto solo se adelanta, y con su motivo (REQ-RED-006; contrato 21.1). */
function exigirQueAdelante(fin: FechaCivil, baja: CambioConVigencia): void {
  if (baja.vigenteDesde >= fin) {
    const mensaje = `La asignación ya termina el ${fin}: la baja solo puede adelantarla. Para que siga, asigná otra desde ese día`;
    throw cambioInvalido([{ campo: "vigenteDesde", mensaje }]);
  }
  if (baja.fundamento === null) {
    throw cambioInvalido([{ campo: "fundamento", mensaje: `Adelantar el fin del ${fin} exige su motivo` }]);
  }
}

/** La línea y el ramal de una asignación, valga o no; si no existe, 404. */
export async function ubicarResponsable(
  trx: Conexion,
  responsableId: string,
): Promise<{ linea: string; ramal: string; anulada: boolean }> {
  if (!RE_ID.test(responsableId)) throw noEncontrado("Responsable", responsableId);
  const { rows } = await sql<{ linea: string; ramal: string; anulada: boolean }>`
    select linea, ramal, anulada_cambio_id is not null as anulada from red_ferroviaria.responsables
     where id = ${responsableId}::bigint`.execute(trx);
  if (!rows[0]) throw noEncontrado("Responsable", responsableId);
  return rows[0];
}

/**
 * Anula una asignación cargada por error (T1-422; REQ-RED-006; contrato 5.4.2 y 7.2.10.2): no se borra, y deja de contar a
 * toda fecha, también a las de antes; sus km quedan libres. No es la baja de una que rigió. Se llama con el candado del
 * acta de la línea tomado. Rechaza una asignación que no existe (404) y una ya anulada (409).
 */
export async function anularResponsable<E>(
  db: Kysely<E> | Transaction<E>,
  { responsableId, motivo }: { responsableId: string; motivo: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<ResponsableDeLaRed> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const anulacion = validarCambio({ vigenteDesde: hoy, fundamento: motivo }, { autor: contexto.actor, hoy });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const [asignado] = await leer(trx, sql<boolean>`r.id = ${responsableId}::bigint`, { bloquear: true });
    if (!asignado) {
      await ubicarResponsable(trx, responsableId);
      throw conflicto(`La asignación ${responsableId} ya está anulada`);
    }
    const cambioId = await insertarCambio(trx, `responsable/${responsableId}`, CAMBIO_ANULACION, anulacion);
    await trx
      .updateTable("red_ferroviaria.responsables")
      .set({ anulada_cambio_id: cambioId })
      .where("id", "=", responsableId)
      .execute();
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "anular-responsable",
      recurso: `red-ferroviaria.responsable/${responsableId}`,
      antes: asignado,
      despues: { ...asignado, anulacion },
    });
    // Ley 25.326: sin el motivo, que es texto libre y está en la auditoría.
    const { cambio: _cambio, instrumento: _instrumento, autorizacion: _autorizacion, ...datos } = asignado;
    await publicar(trx, {
      ...EVENTOS_DE_RED_FERROVIARIA.responsableAnulado,
      datos: datos satisfies DatosResponsableAnulado,
    });
    return asignado;
  });
}

const fechaInvalida = () =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: "fecha: la fecha va como AAAA-MM-DD",
    errores: [{ campo: "fecha", mensaje: "La fecha va como AAAA-MM-DD" }],
  });

/** Las asignaciones que rigen en `fecha` (de un ramal o de toda la red), por ramal, función y km (REQ-RED-006). */
export function responsablesALaFecha(
  conexion: Conexion,
  consulta: { fecha: FechaCivil; ramal?: string },
): Promise<ResponsableDeLaRed[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  const delRamal = consulta.ramal === undefined ? sql`true` : sql`r.ramal = ${consulta.ramal}`;
  return leer(
    conexion,
    sql<boolean>`${delRamal} and daterange(r.vigente_desde, r.vigente_hasta) @> ${consulta.fecha}::date`,
  );
}

const delKm = (r: ResponsableDeLaRed): ResponsableDelKm => ({
  porDefecto: false,
  responsableId: r.responsableId,
  empresa: r.empresa,
  tipo: r.tipo,
  instrumento: r.instrumento,
  autorizacion: r.autorizacion,
  kmDesde: r.kmDesde,
  kmHasta: r.kmHasta,
  vigenteDesde: r.vigenteDesde,
  vigenteHasta: r.vigenteHasta,
});

/**
 * El responsable de mantenimiento y el de circulación de un km que cae en `tramo` a la fecha (REQ-RED-006): la
 * asignación que rige o, si no hay, el concesionario de la línea, con el contrato como instrumento y la vigencia del
 * tramo.
 */
export function responsablesDelKm(
  asignaciones: readonly ResponsableDeLaRed[],
  tramo: Pick<TramoDeLaUbicacion, "ramal" | "kmDesde" | "kmHasta" | "vigenteDesde" | "vigenteHasta">,
  ubicacion: { km: number; fecha: FechaCivil },
  empresaConcesionaria: string = EMPRESA_CONCESIONARIA,
): ResponsablesDelKm {
  const porDefecto: ResponsableDelKm = {
    porDefecto: true,
    responsableId: null,
    empresa: empresaConcesionaria,
    tipo: "concesionario",
    instrumento: { acto: INSTRUMENTO_POR_DEFECTO, fecha: null },
    autorizacion: null,
    kmDesde: tramo.kmDesde,
    kmHasta: tramo.kmHasta,
    vigenteDesde: tramo.vigenteDesde,
    vigenteHasta: tramo.vigenteHasta,
  };
  const de = (funcion: FuncionDeResponsable) => {
    const asignado = responsableEn(asignaciones, funcion, { ...ubicacion, ramal: tramo.ramal });
    return asignado ? delKm(asignado) : porDefecto;
  };
  return { mantenimiento: de("mantenimiento"), circulacion: de("circulacion") };
}

/**
 * Los ramales que una empresa mantiene u opera a una fecha (ADR 0009 §4, granularidad ramal), por línea y ramal. Es
 * la consulta inversa que usa la autorización de la plataforma para que un subcontratista vea solo los suyos.
 */
export async function ramalesAsignados(
  conexion: Conexion,
  consulta: { empresa: string; fecha: FechaCivil },
  empresaConcesionaria: string = EMPRESA_CONCESIONARIA,
): Promise<RamalAsignado[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida();
  if (typeof consulta.empresa !== "string" || !RE_CODIGO.test(consulta.empresa)) return [];
  const tramos = await tramosALaFecha(conexion, { fecha: consulta.fecha });
  const asignaciones = await responsablesALaFecha(conexion, { fecha: consulta.fecha });
  return ramalesDeLaEmpresa(tramos, asignaciones, { ...consulta, empresaConcesionaria });
}
