// Boletines de novedades, alertas e incidentes (REQ-BOL-001; técnico 9.3.1 inc. 2; SO-001 IV.3.2.1).
//
// Este módulo registra y distribuye novedades. No da vía libre ni autoriza trenes: eso es de la AUV y del STC (técnico
// 9.2.1; RO art. 14).
//
// El número lo pone la base con la línea tomada. Orden de los candados, para que nadie espere a quien lo espera: el del
// suceso, el de la numeración de la línea y, al final, la cabeza de la auditoría.
import { auditar } from "@crm/auditoria";
import { condicionDeAlcance, enTransaccion, sql } from "@crm/db";
import { type Evento, publicar } from "@crm/eventos";
import { type Accion, exigir, puede, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, type Reloj } from "@crm/nucleo";
import { type DatosNovedadEmitida, EVENTOS_DE_BOLETINES } from "../contratos.ts";
import type { TablasDeBoletines } from "../db/esquema.ts";
import type { TipoDeBoletin } from "../dominio/catalogos.ts";
import { type NuevaNovedad, textoDelIncidente, validarNovedad } from "../dominio/novedades.ts";
import { leerSuceso } from "../dominio/sucesos.ts";
import {
  actorDe,
  ahoraDe,
  alcanceDeLectura,
  type Db,
  type DependenciasDeBoletines,
  exigirConcesionaria,
  lectoresDeBoletines,
  limiteDeListado,
  paginar,
  type Trx,
} from "./comun.ts";
import { exigirDesignacionVigente } from "./designaciones.ts";

const TIPO = "Boletín";
export const INCIDENTES_DESDE_SUCESOS = "boletines.incidentes-desde-sucesos";

export type Boletin = {
  id: string;
  numero: number;
  tipo: TipoDeBoletin;
  empresaId: string;
  linea: string;
  ramal: string;
  km: number;
  texto: string;
  autor: string;
  emitidoEn: string;
  sucesoId: string | null;
  sucesoNumero: string | null;
};

const consulta = (db: Db | Trx) => db.selectFrom("boletines.boletines_de_novedades as b").selectAll("b");
type Fila = Awaited<ReturnType<ReturnType<typeof consulta>["executeTakeFirstOrThrow"]>>;

const boletinDe = (f: Fila): Boletin => ({
  id: f.id,
  numero: f.numero,
  tipo: f.tipo,
  empresaId: f.empresa_id,
  linea: f.linea,
  ramal: f.ramal,
  km: Number(f.km),
  texto: f.texto,
  autor: f.autor,
  emitidoEn: f.emitido_en.toISOString(),
  sucesoId: f.suceso_id,
  sucesoNumero: f.suceso_numero,
});

/** Lo mismo que la espera de la auditoría (T1-640): quien espera retiene una conexión de la API. */
const ESPERA_DE_LA_NUMERACION_MS = 2_000;

/**
 * Toma la numeración de la línea hasta el fin de la transacción. La base la toma igual al insertar; acá se adelanta para
 * leer la hora con el turno tomado, así las horas siguen el orden de los números, y para no esperar sin tope (503).
 */
async function tomarNumeracion(trx: Trx, linea: string): Promise<void> {
  const { rows } = await sql<{ previo: string }>`
    select current_setting('lock_timeout') as previo,
           set_config('lock_timeout', ${`${ESPERA_DE_LA_NUMERACION_MS}ms`}, true)`.execute(trx);
  try {
    await sql`select pg_advisory_xact_lock(hashtextextended(${`boletines.numeracion/${linea}`}, 0))`.execute(trx);
  } catch (error) {
    if ((error as { code?: unknown }).code !== "55P03") throw error;
    const ocupada = new ErrorDeDominio({
      codigo: "numeracion-ocupada",
      titulo: "La numeración de la línea está ocupada",
      estado: 503,
      detalle: "Hay otros boletines de la línea emitiéndose y este no se guardó. Volvé a intentarlo.",
    });
    // La API lo pone en `Retry-After` (T1-642).
    throw Object.assign(ocupada, { reintentarEnSegundos: ESPERA_DE_LA_NUMERACION_MS / 1000 });
  }
  await sql`select set_config('lock_timeout', ${rows[0]?.previo ?? "0"}, true)`.execute(trx);
}

type PorEmitir = Pick<Boletin, "tipo" | "empresaId" | "linea" | "ramal" | "km" | "texto" | "autor"> & {
  suceso?: { id: string; numero: string; eventoId: string };
};

/** Guarda, audita y publica un boletín. La numeración de su línea ya está tomada. */
async function emitir(trx: Trx, datos: PorEmitir, emitidoEn: Date): Promise<Boletin> {
  const { suceso } = datos;
  const fila = await trx
    .insertInto("boletines.boletines_de_novedades")
    .values({
      id: nuevoId("bno"),
      empresa_id: datos.empresaId,
      linea: datos.linea,
      ramal: datos.ramal,
      km: datos.km,
      tipo: datos.tipo,
      texto: datos.texto,
      autor: datos.autor,
      emitido_en: emitidoEn,
      suceso_id: suceso?.id ?? null,
      suceso_numero: suceso?.numero ?? null,
      evento_id: suceso?.eventoId ?? null,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  const boletin = boletinDe(fila);
  await auditar<TablasDeBoletines>(trx, {
    actor: datos.autor,
    accion: "emitir",
    recurso: `boletines.novedad/${boletin.id}`,
    // Ley 25.326, art. 4: la cadena no se corrige y sale entera en la entrega final (técnico 9.2.6), así que el texto no se
    // copia. Está en la fila, que no cambia.
    despues: { ...boletin, texto: "[reservado]", ...(suceso ? { eventoId: suceso.eventoId } : {}) },
  });
  const publicado: DatosNovedadEmitida = {
    boletinId: boletin.id,
    numero: boletin.numero,
    tipo: boletin.tipo,
    empresaId: boletin.empresaId,
    linea: boletin.linea,
    ramal: boletin.ramal,
    km: boletin.km,
    emitidoEn: boletin.emitidoEn,
    sucesoId: boletin.sucesoId,
  };
  await publicar(trx, { ...EVENTOS_DE_BOLETINES.novedadEmitida, ocurrido: emitidoEn, datos: publicado });
  return boletin;
}

type Ubicado = Pick<Boletin, "empresaId" | "linea" | "ramal"> & { id?: string };
const recursoDe = ({ id, empresaId: empresa, linea, ramal }: Ubicado) => ({
  tipo: TIPO,
  ...(id ? { id } : {}),
  empresa,
  linea,
  ramal,
});
const exigirSobre = (usuario: Usuario, accion: Accion, boletin: Ubicado) => exigir(usuario, accion, recursoDe(boletin));

/** Quién puede emitir, antes de mirar el resto del cuerpo: la concesionaria (403) en una línea y un ramal suyos (404). */
export function exigirPermisoDeEmision(deps: DependenciasDeBoletines, usuario: Usuario, cuerpo: unknown): void {
  exigirConcesionaria(deps, usuario, "Los boletines los emite el centro de control de la concesionaria");
  const { linea, ramal } = (cuerpo ?? {}) as { linea?: unknown; ramal?: unknown };
  if (typeof linea !== "string" || typeof ramal !== "string") return;
  exigirSobre(usuario, "escribir", { empresaId: usuario.empresa, linea, ramal });
}

/**
 * Emite una novedad o una alerta. SO-001 IV.3.2.1: la información primaria la da el centro de control; RO art. 14: ahí quien
 * coordina la circulación y emite boletines es el Operador de Control, así que se exige su designación vigente en la línea
 * («Interpretación: validar con el asesor»: el RO lo dice de los boletines de vía).
 */
export async function emitirNovedad(
  deps: DependenciasDeBoletines,
  usuario: Usuario,
  entrada: NuevaNovedad,
): Promise<Boletin> {
  exigirPermisoDeEmision(deps, usuario, entrada);
  const { tipo, linea, ramal, km, texto } = validarNovedad(entrada);
  return enTransaccion(deps.db, async (trx) => {
    await tomarNumeracion(trx, linea);
    const emitidoEn = ahoraDe(deps);
    await exigirDesignacionVigente(trx, usuario, { funcion: "operador_de_control", linea, instante: emitidoEn });
    return emitir(
      trx,
      { tipo, empresaId: usuario.empresa, linea, ramal, km, texto, autor: actorDe(usuario) },
      emitidoEn,
    );
  });
}

/**
 * REQ-BOL-001: el alta de un suceso emite su boletín de incidente, en la transacción que recibe. Un suceso tiene uno solo: el
 * mismo evento otra vez, también a la vez, no emite nada ni consume un número. Si el evento no se puede leer, lanza.
 */
export async function incidenteDesdeSuceso(
  trx: Trx,
  evento: Evento,
  deps: { reloj?: Reloj | undefined },
): Promise<void> {
  const suceso = leerSuceso(evento);
  await sql`select pg_advisory_xact_lock(hashtextextended(${`boletines.suceso/${suceso.sucesoId}`}, 0))`.execute(trx);
  const existente = await trx
    .selectFrom("boletines.boletines_de_novedades")
    .select("id")
    .where((eb) => eb.or([eb("suceso_id", "=", suceso.sucesoId), eb("evento_id", "=", evento.id)]))
    .executeTakeFirst();
  if (existente) return;
  await tomarNumeracion(trx, suceso.linea);
  await emitir(
    trx,
    {
      tipo: "incidente",
      empresaId: suceso.empresaId,
      linea: suceso.linea,
      ramal: suceso.ramal,
      km: suceso.km,
      texto: textoDelIncidente(suceso.sucesoNumero),
      autor: `sistema:${INCIDENTES_DESDE_SUCESOS}`,
      suceso: { id: suceso.sucesoId, numero: suceso.sucesoNumero, eventoId: evento.id },
    },
    ahoraDe(deps),
  );
}

/** Un boletín por id; si no existe o es ajeno, el mismo 404 (contrato 7.2.10.2). */
export async function leerBoletin(deps: DependenciasDeBoletines, usuario: Usuario, id: string): Promise<Boletin> {
  const fila = await consulta(deps.db).where("b.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  const boletin = boletinDe(fila);
  const lector = lectoresDeBoletines(deps, usuario).find((l) => puede(l, "leer", recursoDe(boletin)));
  exigirSobre(lector ?? usuario, "leer", boletin);
  return boletin;
}

export type FiltroDeBoletines = {
  linea?: string;
  ramal?: string;
  tipo?: TipoDeBoletin;
  numero?: number;
  despuesDe?: string;
  limite?: number;
};

/** Los boletines que el usuario puede ver, el último emitido primero. */
export async function listarBoletines(
  deps: DependenciasDeBoletines,
  usuario: Usuario,
  filtro: FiltroDeBoletines = {},
): Promise<{ boletines: Boletin[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  const columnas = { empresa: "empresa_id", linea: "linea", ramal: "ramal" };
  const alcances = lectoresDeBoletines(deps, usuario).map((l) => condicionDeAlcance(alcanceDeLectura(l), columnas));
  const visible = (alias: string) =>
    sql<boolean>`(${sql.join(
      alcances.map((a) => a.enAlias(alias)),
      sql` or `,
    )})`;
  let filas = consulta(deps.db)
    .where(visible("b"))
    .orderBy("b.orden", "desc")
    .limit(limite + 1);
  for (const campo of ["linea", "ramal", "tipo", "numero"] as const) {
    const valor = filtro[campo];
    if (valor !== undefined) filas = filas.where(`b.${campo}`, "=", valor);
  }
  if (filtro.despuesDe) {
    const { despuesDe } = filtro;
    // Con el mismo alcance: el id de uno ajeno contesta igual que uno que no existe.
    filas = filas.where("b.orden", "<", (eb) =>
      eb
        .selectFrom("boletines.boletines_de_novedades as d")
        .select("d.orden")
        .where("d.id", "=", despuesDe)
        .where(visible("d")),
    );
  }
  const { pagina, siguiente } = paginar(await filas.execute(), limite);
  return { boletines: pagina.map(boletinDe), siguiente };
}
