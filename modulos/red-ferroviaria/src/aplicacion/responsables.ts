// Responsables de mantenimiento y de circulación (REQ-RED-006). La asignación, en una sola transacción: toma un
// candado por ramal, valida con el dominio (instrumento, vigencia y, para un subcontratista, la autorización del
// Concedente), rechaza los km fuera de la red concesionada y otro responsable de la misma función en esos km a la
// vez, registra el cambio (REQ-RED-033), guarda, audita y publica `red-ferroviaria.responsable-asignado`. La baja
// pone `vigente_hasta` con su propio cambio. Las lecturas reciben el ejecutor del llamador y la fecha explícita; los
// km sin asignación son del concesionario de la línea, por defecto.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import type { RawBuilder } from "kysely";
import {
  type Conexion,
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
import {
  cambioInvalido,
  type DatosDelCambio,
  esFechaCivil,
  type FechaCivil,
  fechaCivilEnArgentina,
  validarCambio,
} from "../dominio/vigencia.ts";
import { tramosALaFecha } from "./redALaFecha.ts";
import { type ContextoDeEscritura, tramosDelRamal } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.ramales">;

const RE_ID = /^\d{1,18}$/;
const RE_CODIGO = /^[a-z0-9][a-z0-9-]*$/;

/** Tipos con que quedan los cambios en `red_ferroviaria.cambios` (recurso `ramal/<ramal>`). */
const CAMBIO_ASIGNACION = "responsable";
const CAMBIO_BAJA = "baja-de-responsable";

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
     where ${donde}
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
 * concesionada (`responsable-fuera-de-la-concesion`, 422, con el primero de esos días) y otro responsable de la misma
 * función en esos km a la vez (`responsable-superpuesto`, 409; también si otra alta lo gana en paralelo).
 */
export async function asignarResponsable<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDeResponsable,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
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
    if (sinTramo) {
      throw responsableFueraDeLaConcesion(
        `Los km ${sinTramo.fuera.map((f) => `${f.kmDesde} a ${f.kmHasta}`).join(", ")} del ramal ${asignacion.ramal} no ` +
          `son de la red concesionada desde el ${sinTramo.desde}`,
      );
    }
    // REQ-RED-006: exactamente un responsable de cada función por km.
    const superpuesto = buscarResponsableSuperpuesto(
      await leer(trx, sql<boolean>`r.ramal = ${asignacion.ramal}`),
      asignacion,
    );
    if (superpuesto) throw responsableSuperpuesto(`Esos km ya están a cargo de ${describir(superpuesto)}`);

    const { cambio } = asignacion;
    const cambioId = await insertarCambio(trx, asignacion.ramal, CAMBIO_ASIGNACION, cambio);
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
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.responsableAsignado, datos: asignado });
    return asignado;
  });
}

/**
 * Le pone la baja a una asignación desde `vigenteDesde` (o la fecha del acto), con el acto que la ordena o su
 * fundamento. Desde ese día esos km vuelven al concesionario, salvo otra asignación. Rechaza una asignación que no
 * existe (404), una baja inválida, que no cae dentro de su vigencia o sobre una asignación que ya la tiene
 * (`cambio-invalido`, 422).
 */
export async function darDeBajaResponsable<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: DatosDelCambio & { responsableId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<ResponsableDeLaRed & { baja: ReturnType<typeof validarCambio> }> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const responsableId = String(entrada?.responsableId ?? "");
  if (!RE_ID.test(responsableId)) throw noEncontrado("Responsable", responsableId);
  const baja = validarCambio(entrada, { autor: contexto.actor, hoy });
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    const [asignado] = await leer(trx, sql<boolean>`r.id = ${responsableId}::bigint`, { bloquear: true });
    if (!asignado) throw noEncontrado("Responsable", responsableId);
    if (asignado.vigenteHasta !== null) {
      throw cambioInvalido([
        { campo: "responsableId", mensaje: `La asignación ya tiene su baja (${asignado.vigenteHasta})` },
      ]);
    }
    if (baja.vigenteDesde <= asignado.vigenteDesde) {
      throw cambioInvalido([
        {
          campo: "vigenteDesde",
          mensaje: `La baja tiene que ser posterior al inicio de la asignación (${asignado.vigenteDesde})`,
        },
      ]);
    }
    await insertarCambio(trx, asignado.ramal, CAMBIO_BAJA, baja);
    await trx
      .updateTable("red_ferroviaria.responsables")
      .set({ vigente_hasta: baja.vigenteDesde })
      .where("id", "=", responsableId)
      .execute();
    const conBaja = { ...asignado, vigenteHasta: baja.vigenteDesde, baja };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "dar-de-baja-responsable",
      recurso: `red-ferroviaria.responsable/${responsableId}`,
      antes: asignado,
      despues: conBaja,
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.responsableDadoDeBaja, datos: conBaja });
    return conBaja;
  });
}

async function insertarCambio(
  trx: Transaction<Tablas>,
  ramal: string,
  tipo: string,
  cambio: ReturnType<typeof validarCambio>,
): Promise<string> {
  const { id } = await trx
    .insertInto("red_ferroviaria.cambios")
    .values({
      recurso: `ramal/${ramal}`,
      tipo,
      vigente_desde: cambio.vigenteDesde,
      acto: cambio.acto,
      acto_fecha: cambio.actoFecha,
      fundamento: cambio.fundamento,
      autor: cambio.autor,
      retroactivo: cambio.retroactivo,
    })
    .returning(sql<string>`id::text`.as("id"))
    .executeTakeFirstOrThrow();
  return id;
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
