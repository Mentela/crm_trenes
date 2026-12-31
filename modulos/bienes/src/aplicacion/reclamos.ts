// Reclamos de la AC sobre un bien, calificados contra la línea de base de los dos primeros años (REQ-BIE-007; contrato
// 9.6.7, técnico 26.2.6, anexo IV 5 regla general; circular 5, consultas 121 a 125): dentro de los 2 años desde la TdP,
// un reclamo sobre un bien sin deterioro respecto del inventario inicial congelado queda señalado como no sancionable,
// con la cita del 9.6.7, si la AC constató el estado del bien (si no, queda pendiente de constatación). La calificación se calcula al leer, con el estado del bien a la fecha del reclamo (la versión
// del maestro que regía al terminar ese día): así toma el inventario inicial aunque se congele después del reclamo.
// Si la AC constató un estado, se compara el peor de los dos: el maestro lo carga el concesionario, que es quien se
// beneficia del escudo. Sin constatación de la AC el escudo no se da: el reclamo queda «pendiente de constatación». La fecha, la referencia y el estado constatado son datos de la AC: no se editan (422
// `reclamo-inmutable`), porque moverlos cambiaría la calificación.
//
// Autorización por recurso (contrato 7.2.10.2): el reclamo lleva la empresa, la línea y el ramal de su bien (al
// cargarlo o al cambiarle el bien). El alta toma la empresa del usuario, que tiene que ser la del bien, y exige escribir
// sobre el bien; leer o editar por id carga el reclamo y llama `exigir` sobre su ubicación (404 si es de otro alcance).
// La edición lo busca con la empresa del usuario y autoriza antes de tomar la fila (T1-307): otra empresa, como un
// contratista, recibe 404 sin esperar el candado; con la fila tomada se vuelve a autorizar;
// en una edición la empresa no cambia nunca y, si cambian la línea o el ramal, se exige escribir también en la nueva.
// El listado filtra el alcance en SQL.
//
// T1-175 (ADR 0017, A + D): el escudo del 9.6.7 pide el acta de constatación de la AC adjunta con su huella, con el
// estado que figura en ella, confirmada por una persona distinta de quien la cargó (`constatacionDelReclamo.ts`). El
// `estadoConstatado` del alta queda como lo que declaró quien cargó el reclamo: sin acta no da el escudo (solo puede
// marcar un deterioro, contra quien lo declara). Cada reclamo se lee con su acta, su confirmación y sus comunicaciones.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Recurso, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosReclamo, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { DestinatarioDeLaHuella, MedioFehaciente } from "../dominio/actaDelInventario.ts";
import { aFechaArgentina, type EstadoDeBien, fechaArgentina } from "../dominio/bienes.ts";
import {
  type ApoyoDeLaConstatacion,
  apoyoDeLaConstatacion,
  type ConstanciaDeQuienConstato,
  tdpDeLaMarcaVigente,
  tdpQueRige,
} from "../dominio/constatacion.ts";
import {
  calificarReclamo,
  type DatosDeReclamo,
  type EntradaDeReclamo,
  type EstadoInicial,
  type EvaluacionDeReclamo,
  validarReclamo,
} from "../dominio/lineaDeBase.ts";
import { MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import { candadoDeLasConstataciones } from "./candadoDeLasConstataciones.ts";
import {
  alcanceDeLectura,
  bienAutorizado,
  type Db,
  exigirEmpresaDelUsuario,
  fechaDe,
  instanteDeLaFila,
  limiteDeListado,
  registroCambiado,
  type Trx,
} from "./comun.ts";
import {
  type EstadoLeido,
  estadoAlEnSql,
  estadoInicialDe,
  fechaDeLaTdpDeLaLineaEnSql,
  type LineaDeBaseLeida,
  lineaDeBaseEnSql,
} from "./inventarioInicial.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

/** La calificación del reclamo en la línea de base, con lo que se comparó. */
export type EvaluacionDelReclamo = EvaluacionDeReclamo & {
  /** El inventario inicial congelado que tiene el bien, si lo hay. */
  inventarioInicialId: string | null;
  fechaDelActa: string | null;
  /** Cómo estaba el bien en el inventario inicial. */
  inicial: EstadoInicial | null;
  /** Su estado al terminar el día del reclamo (hora argentina); `null` sin estado o si todavía no existía. */
  estadoAlReclamo: EstadoDeBien | null;
  /** En qué se apoya la constatación: el acta adjunta con su huella (confirmada o no) o «sin acta de constatación». */
  constatacion: {
    apoyo: ApoyoDeLaConstatacion;
    huellaDelActa: string | null;
    detalle: string;
    /** T1-369: la fecha del Acta de TdP que rige, si el acta está marcada y sigue siendo anterior a ella; si no, no está. */
    anteriorALaTdp?: string;
  };
};

/** Un archivo en el almacén: clave, versión, SHA-256 y tamaño en bytes. */
type ArchivoDelReclamo = { clave: string; version: string; huella: string; tamano: number };

/** El registro de la auditoría que encadena un paso. */
type RegistroDelReclamo = { secuencia: number; huella: string };

/** La confirmación del escudo por una persona distinta de quien cargó el acta (separación de funciones). */
export type ConfirmacionDeLaConstatacion = {
  id: string;
  confirmadaPor: string;
  confirmadaEn: string;
  registro: RegistroDelReclamo;
};

/** Una comunicación fehaciente de la huella del acta de constatación (contrato 34.3), con su constancia de envío. */
export type ComunicacionDeLaConstatacion = {
  id: string;
  medio: MedioFehaciente;
  destinatarios: DestinatarioDeLaHuella[];
  fechaDeEnvio: string;
  huellaDelActa: string;
  constanciaDeEnvio: ArchivoDelReclamo;
  registradaPor: string;
  registradaEn: string;
  registro: RegistroDelReclamo;
};

/**
 * El acta de constatación de la AC adjunta al reclamo (ADR 0017, A): su PDF con su huella, el estado que figura en ella
 * y la constancia de quién constató según el acta, con quién la cargó y cuándo; la confirmación y las comunicaciones.
 */
export type ConstatacionDelReclamo = {
  id: string;
  estadoConstatado: EstadoDeBien;
  /** Constancia de quién constató según el acta: lo que figura en el PDF; lo verifica una persona. */
  constatadaPor: ConstanciaDeQuienConstato;
  fechaDeConstatacion: string;
  archivo: ArchivoDelReclamo;
  cargadaPor: string;
  cargadaEn: string;
  registro: RegistroDelReclamo;
  confirmacion: ConfirmacionDeLaConstatacion | null;
  comunicaciones: ComunicacionDeLaConstatacion[];
};

/** Un reclamo de la AC tal como lo devuelven las rutas. */
export type Reclamo = Omit<DatosDeReclamo, "estadoConstatado"> & {
  /** El estado constatado que declaró quien cargó el reclamo, si lo dijo: sin acta no da el escudo del 9.6.7. */
  estadoConstatado: EstadoDeBien | null;
  /** El acta de constatación de la AC adjunta, si la tiene (T1-175). */
  constatacion: ConstatacionDelReclamo | null;
  id: string;
  bienId: string;
  empresaId: string;
  linea: string;
  ramal: string | null;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoPor: string;
  actualizadoEn: string;
  evaluacion: EvaluacionDelReclamo;
};

export type NuevoReclamo = EntradaDeReclamo & { bienId: string };

/** Lo que se puede cambiar, con la `version` que se editó. La empresa no está: no cambia. */
export type CambiosDeReclamo = EntradaDeReclamo & { bienId?: string; version: number };

export type FiltroDeReclamos = {
  bienId?: string;
  linea?: string;
  ramal?: string;
  despuesDe?: string;
  limite?: number;
};

/** La fecha de un pedido como fecha argentina, para compararla con la guardada; si no es una fecha, tal cual. */
const fechaPedida = (fecha: string | null) => (fecha === null ? null : (aFechaArgentina(fecha.trim()) ?? fecha));

export const TIPO_DEL_RECLAMO = "ReclamoDeLaAc";
const TIPO = TIPO_DEL_RECLAMO;
export const recursoDeReclamo = (id: string) => `bienes.reclamo/${id}`;
const recurso = recursoDeReclamo;
const recursoDelReclamo = (r: { id: string; empresaId: string; linea: string; ramal: string | null }): Recurso => ({
  tipo: TIPO,
  id: r.id,
  empresa: r.empresaId,
  linea: r.linea,
  ...(r.ramal === null ? {} : { ramal: r.ramal }),
});

/** Subconsulta (jsonb) con el acta de constatación del reclamo, su confirmación y sus comunicaciones; `null` sin acta. */
const constatacionEnSql = sql<ConstatacionLeida | null>`(
  select jsonb_build_object(
    'id', c.id,
    'estadoConstatado', c.estado_constatado,
    'constatadaPor', jsonb_build_object('nombre', c.constato_nombre, 'cargo', c.constato_cargo),
    'fechaDeConstatacion', c.fecha_de_constatacion::text,
    'archivo', jsonb_build_object(
      'clave', c.archivo_clave, 'version', c.archivo_version, 'huella', c.archivo_huella, 'tamano', c.archivo_tamano),
    'cargadaPor', c.cargada_por,
    'cargadaEn', c.cargada_en,
    'registro', jsonb_build_object('secuencia', c.auditoria_secuencia, 'huella', c.auditoria_huella),
    'confirmacion', (
      select jsonb_build_object(
        'id', f.id,
        'confirmadaPor', f.confirmada_por,
        'confirmadaEn', f.confirmada_en,
        'registro', jsonb_build_object('secuencia', f.auditoria_secuencia, 'huella', f.auditoria_huella))
      from bienes.confirmaciones_de_constatacion f where f.constatacion_id = c.id),
    'comunicaciones', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'medio', m.medio,
        'destinatarios', to_jsonb(m.destinatarios),
        'fechaDeEnvio', m.fecha_de_envio::text,
        'huellaDelActa', m.huella_del_acta,
        'constanciaDeEnvio', jsonb_build_object(
          'clave', m.constancia_clave, 'version', m.constancia_version, 'huella', m.constancia_huella,
          'tamano', m.constancia_tamano),
        'registradaPor', m.registrada_por,
        'registradaEn', m.registrada_en,
        'registro', jsonb_build_object('secuencia', m.auditoria_secuencia, 'huella', m.auditoria_huella))
        order by m.registrada_en, m.id)
      from bienes.comunicaciones_de_constatacion m where m.constatacion_id = c.id), '[]'::jsonb))
  from bienes.constataciones_de_reclamo c where c.reclamo_id = r.id)`;

/**
 * Subconsulta: si la constatación del reclamo se marcó al congelar un inventario (T1-369). Si la marca vale hoy lo decide
 * `tdpDeLaMarcaVigente`, con la TdP que rige al leer: la fecha guardada en la marca no se usa.
 */
const marcadaEnSql = sql<boolean>`exists (
  select 1
  from bienes.constataciones_anteriores_a_la_tdp m
  join bienes.constataciones_de_reclamo c on c.id = m.constatacion_id
  where c.reclamo_id = r.id)`;

/** Lo que devuelve `constatacionEnSql`: los instantes como los serializa PostgreSQL. */
type ConstatacionLeida = ConstatacionDelReclamo;

/** Normaliza los instantes y los números de la constatación leída, como el resto del reclamo. */
function constatacionDe(leida: ConstatacionLeida | null): ConstatacionDelReclamo | null {
  if (!leida) return null;
  return {
    ...leida,
    archivo: { ...leida.archivo, tamano: Number(leida.archivo.tamano) },
    cargadaEn: instanteDeLaFila(leida.cargadaEn),
    registro: { secuencia: Number(leida.registro.secuencia), huella: leida.registro.huella },
    confirmacion: leida.confirmacion
      ? {
          ...leida.confirmacion,
          confirmadaEn: instanteDeLaFila(leida.confirmacion.confirmadaEn),
          registro: {
            secuencia: Number(leida.confirmacion.registro.secuencia),
            huella: leida.confirmacion.registro.huella,
          },
        }
      : null,
    comunicaciones: leida.comunicaciones.map((c) => ({
      ...c,
      constanciaDeEnvio: { ...c.constanciaDeEnvio, tamano: Number(c.constanciaDeEnvio.tamano) },
      registradaEn: instanteDeLaFila(c.registradaEn),
      registro: { secuencia: Number(c.registro.secuencia), huella: c.registro.huella },
    })),
  };
}

function consultaDeReclamos(db: Db | Trx) {
  return db
    .selectFrom("bienes.reclamos_de_la_ac as r")
    .select([
      "r.id",
      "r.bien_id",
      "r.empresa_id",
      "r.linea",
      "r.ramal",
      sql<string>`r.fecha::text`.as("fecha"),
      "r.referencia",
      "r.descripcion",
      "r.estado_constatado",
      "r.version",
      "r.registrado_por",
      "r.registrado_en",
      "r.actualizado_por",
      "r.actualizado_en",
      sql<LineaDeBaseLeida>`${lineaDeBaseEnSql(sql.ref("r.bien_id"), sql.ref("r.empresa_id"))}`.as("linea_de_base"),
      sql<EstadoLeido>`${estadoAlEnSql(sql.ref("r.bien_id"), sql.ref("r.fecha"))}`.as("al_reclamo"),
      constatacionEnSql.as("constatacion"),
      marcadaEnSql.as("constatacion_marcada"),
      fechaDeLaTdpDeLaLineaEnSql(sql.ref("r.empresa_id"), sql.ref("r.linea")).as("tdp_de_la_linea"),
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeReclamos>["executeTakeFirstOrThrow"]>>;

function reclamoDe(f: Fila): Reclamo {
  const fecha = fechaDe(f.fecha) as string;
  const base = f.linea_de_base;
  const inicial = base?.entrada ? estadoInicialDe(base.entrada) : null;
  const estadoAlReclamo = f.al_reclamo?.estado ?? null;
  const estadoConstatado = (f.estado_constatado as EstadoDeBien | null) ?? null;
  const constatacion = constatacionDe(f.constatacion);
  // Contrato 9.6.7 y 5.4.2 (T1-369): marcada al congelar y todavía anterior a la TdP que rige, no da el escudo.
  const anteriorALaTdp = constatacion
    ? tdpDeLaMarcaVigente({
        marcada: f.constatacion_marcada,
        fechaDeConstatacion: constatacion.fechaDeConstatacion,
        fechaDeLaTdp: tdpQueRige(f.tdp_de_la_linea, base?.fechaDelActa ?? null),
      })
    : null;
  // ADR 0017 (A; T1-175): con el acta adjunta cuenta el estado que figura en ella, salvo que el declarado en el alta sea
  // peor (califica el peor de los dos, revisión de la PR #248); sin acta, el declarado, que no da el escudo del 9.6.7.
  const respaldo = constatacion
    ? {
        huellaDelActa: constatacion.archivo.huella,
        confirmada: constatacion.confirmacion !== null,
        ...(anteriorALaTdp === null ? {} : { anteriorALaTdp }),
      }
    : null;
  const evaluacion = calificarReclamo({
    fecha,
    lineaDeBase: base && inicial ? { fechaDelActa: base.fechaDelActa, inicial } : null,
    actual: estadoAlReclamo,
    constatado: constatacion?.estadoConstatado ?? estadoConstatado,
    respaldo,
    // Contrato 9.6.7 (revisión de la PR #248): el acta no borra un deterioro ya declarado en el alta; califica el peor.
    declarado: estadoConstatado,
  });
  return {
    id: f.id,
    bienId: f.bien_id,
    empresaId: f.empresa_id,
    linea: f.linea,
    ramal: f.ramal,
    fecha,
    referencia: f.referencia,
    descripcion: f.descripcion,
    estadoConstatado,
    constatacion,
    version: f.version,
    registradoPor: f.registrado_por,
    registradoEn: instanteDeLaFila(f.registrado_en),
    actualizadoPor: f.actualizado_por,
    actualizadoEn: instanteDeLaFila(f.actualizado_en),
    evaluacion: {
      ...evaluacion,
      inventarioInicialId: base?.inventarioId ?? null,
      fechaDelActa: base?.fechaDelActa ?? null,
      inicial,
      estadoAlReclamo,
      constatacion: apoyoDeLaConstatacion(respaldo),
    },
  };
}

const leerPorId = async (db: Db | Trx, id: string) =>
  (await consultaDeReclamos(db).where("r.id", "=", id).executeTakeFirst()) ?? null;

/**
 * El reclamo por id con su calificación, o `null`. Con `empresa`, solo si es de esa empresa (la del usuario, nunca la del
 * cuerpo); con `bloquear`, toma la fila `FOR UPDATE` hasta el fin de la transacción.
 */
export async function reclamoPorId(
  db: Db | Trx,
  id: string,
  opciones: { empresa?: string; bloquear?: boolean } = {},
): Promise<Reclamo | null> {
  let consulta = consultaDeReclamos(db).where("r.id", "=", id);
  if (opciones.empresa !== undefined) consulta = consulta.where("r.empresa_id", "=", opciones.empresa);
  if (!opciones.bloquear) {
    const fila = await consulta.executeTakeFirst();
    return fila ? reclamoDe(fila) : null;
  }
  let candado = db.selectFrom("bienes.reclamos_de_la_ac as r").select("r.id").where("r.id", "=", id);
  if (opciones.empresa !== undefined) candado = candado.where("r.empresa_id", "=", opciones.empresa);
  // Con `bloquear`, la fila se toma primero y el reclamo se lee después, en otra sentencia (T1-252): en READ COMMITTED,
  // si `FOR UPDATE` esperó a otra transacción, la misma sentencia vuelve a leer la fila del reclamo pero ve el acta, la
  // confirmación y las comunicaciones (otras tablas) como estaban antes de esa espera, y dejaría pasar una segunda acta.
  if (!(await candado.forUpdate("r").executeTakeFirst())) return null;
  const fila = await consulta.executeTakeFirst();
  return fila ? reclamoDe(fila) : null;
}

/**
 * Los reclamos cuya acta puede quedar anterior a la TdP con el inventario recién congelado (T1-369): los de su línea y los
 * de los bienes de su contenido, con un acta sin marcar y anterior a la última TdP de la empresa.
 */
export async function reclamosPorMarcar(
  trx: Trx,
  { empresaId, linea, bienes }: { empresaId: string; linea: string; bienes: string[] },
): Promise<Reclamo[]> {
  const filas = await consultaDeReclamos(trx)
    .where("r.empresa_id", "=", empresaId)
    .where(sql<boolean>`(r.linea = ${linea} or r.bien_id = any(${bienes}::text[]))`)
    .where(
      sql<boolean>`exists (
        select 1 from bienes.constataciones_de_reclamo c
         where c.reclamo_id = r.id
           and c.fecha_de_constatacion < (
             select max(i.fecha_del_acta) from bienes.inventarios_iniciales i where i.empresa_id = r.empresa_id)
           and not exists (
             select 1 from bienes.constataciones_anteriores_a_la_tdp m where m.constatacion_id = c.id))`,
    )
    .orderBy("r.id")
    .execute();
  return filas.map(reclamoDe);
}

/** Exige la acción sobre la ubicación del reclamo; fuera del alcance, 404 que nombra el reclamo. */
export function exigirSobreElReclamo(usuario: Usuario, accion: "leer" | "escribir", reclamo: Reclamo): void {
  try {
    exigir(usuario, accion, recursoDelReclamo(reclamo));
  } catch (error) {
    if (error instanceof ErrorDeDominio && error.estado === 404) throw noEncontrado(TIPO, reclamo.id);
    throw error;
  }
}

/** T1-252: cuánto espera un pedido la fila del reclamo o el candado de la huella, si la composición no dice otra cosa. */
export const ESPERA_DEL_CANDADO_MS = 5_000;

/** Cuánto espera la fila del reclamo: `plazosDeLasCargas.esperaDelCandadoMs` o, si no viene, `ESPERA_DEL_CANDADO_MS`. */
export const esperaDelCandado = (deps: DependenciasDeBienes): number =>
  Math.max(1, Math.trunc(deps.plazosDeLasCargas?.esperaDelCandadoMs ?? ESPERA_DEL_CANDADO_MS));

/** 55P03 (`lock_not_available`): venció el `lock_timeout` esperando un candado. */
export const esCandadoVencido = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: string }).code === "55P03";

/** T1-252: 409 `reclamo-ocupado`, para quien esperó la fila del reclamo (o el candado de la huella) más que el tope. */
export function reclamoOcupado(esperaMs: number, causa: unknown, que = "el reclamo"): ErrorDeDominio {
  const ocupado = new ErrorDeDominio({
    codigo: "reclamo-ocupado",
    titulo: "Otro pedido está cargando en este reclamo",
    estado: 409,
    detalle: `Otro pedido tiene tomado ${que} desde hace más de ${esperaMs} ms: volvé a intentarlo`,
  });
  ocupado.cause = causa;
  return ocupado;
}

/**
 * Corre `tomar` esperando el candado a lo sumo `esperaDelCandado` (`lock_timeout` local, que después vuelve al valor que
 * tenía la transacción). Si la espera vence, el error que da `ocupado`.
 */
async function conTopeDeEspera<R>(
  trx: Trx,
  deps: DependenciasDeBienes,
  tomar: () => Promise<R>,
  ocupado: (esperaMs: number, causa: unknown) => ErrorDeDominio,
): Promise<R> {
  const espera = esperaDelCandado(deps);
  const { rows } = await sql<{ previo: string }>`select current_setting('lock_timeout') as previo`.execute(trx);
  await sql`select set_config('lock_timeout', ${`${espera}ms`}, true)`.execute(trx);
  let tomado: R;
  try {
    tomado = await tomar();
  } catch (error) {
    if (esCandadoVencido(error)) throw ocupado(espera, error);
    throw error;
  }
  await sql`select set_config('lock_timeout', ${rows[0]?.previo ?? "0"}, true)`.execute(trx);
  return tomado;
}

/**
 * T1-369 (contrato 9.6.7 y 5.4.2): espera a que termine un congelamiento de la empresa en curso y no deja empezar otro
 * hasta el final de la transacción. Congelar cambia la línea de base y marca actas: quien audita o publica la calificación
 * de un reclamo la lee después de esto. Con tope: 409 `reclamo-ocupado`, que dice que se está congelando.
 */
export const esperarAlCongelamiento = (trx: Trx, deps: DependenciasDeBienes, empresaId: string): Promise<void> =>
  conTopeDeEspera(
    trx,
    deps,
    () => candadoDeLasConstataciones(trx, empresaId, "compartido"),
    (esperaMs, causa) => {
      const ocupado = new ErrorDeDominio({
        codigo: "reclamo-ocupado",
        titulo: "Se está congelando un inventario inicial de la empresa",
        estado: 409,
        detalle:
          "Congelarlo puede cambiar la calificación del reclamo (contrato 9.6.7), y no terminó después de esperar " +
          `${esperaMs} ms: no se guardó nada; volvé a intentarlo en unos segundos`,
      });
      ocupado.cause = causa;
      return ocupado;
    },
  );

/**
 * T1-307: toma la fila del reclamo (`FOR UPDATE`, con la empresa del usuario) esperando a lo sumo `esperaDelCandado`
 * (`lock_timeout` local, solo para esta toma: después vuelve al valor que tenía la transacción) y, con la fila tomada,
 * vuelve a exigir escribir sobre su empresa, línea y ramal: el reclamo pudo cambiar de ramal mientras se esperaba. Si la
 * espera vence, 409 `reclamo-ocupado`; si el reclamo ya no está o salió del alcance, 404; sin permiso, 403. Quien llama
 * autoriza antes, sin candado: un pedido sin permiso no espera ni bloquea a nadie.
 */
export async function tomarReclamoParaEscribir(
  trx: Trx,
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
): Promise<Reclamo> {
  const reclamo = await conTopeDeEspera(
    trx,
    deps,
    () => reclamoPorId(trx, id, { empresa: usuario.empresa, bloquear: true }),
    reclamoOcupado,
  );
  if (!reclamo) throw noEncontrado(TIPO, id);
  exigirSobreElReclamo(usuario, "escribir", reclamo);
  return reclamo;
}

/** Los datos de un reclamo como se publican en los eventos. */
export const reclamoPublicado = (reclamo: Reclamo, autor: string): DatosReclamo => publicado(reclamo, autor);

const publicado = (reclamo: Reclamo, autor: string): DatosReclamo => ({
  reclamoId: reclamo.id,
  bienId: reclamo.bienId,
  empresaId: reclamo.empresaId,
  linea: reclamo.linea,
  ramal: reclamo.ramal,
  version: reclamo.version,
  fecha: reclamo.fecha,
  referencia: reclamo.referencia,
  // T1-499 (Ley 25.326): puede nombrar a quien reclama.
  descripcion: MARCA_DE_RESERVADO,
  estadoConstatado: reclamo.estadoConstatado,
  calificacion: reclamo.evaluacion.calificacion,
  autor,
});

/** Lo que se audita y compara de un reclamo: sus datos, sin la calificación (que se calcula al leer). */
const datosAuditados = (r: Reclamo) => ({
  id: r.id,
  bienId: r.bienId,
  empresaId: r.empresaId,
  linea: r.linea,
  ramal: r.ramal,
  version: r.version,
  fecha: r.fecha,
  referencia: r.referencia,
  descripcion: r.descripcion,
  estadoConstatado: r.estadoConstatado,
  calificacion: r.evaluacion.calificacion,
});

/**
 * Alta de un reclamo de la AC sobre un bien (REQ-BIE-007): la fecha (no futura), la referencia de la AC y qué reclama
 * (422 `reclamo-invalido`). La empresa es la del usuario y tiene que ser la del bien; hay que poder escribir sobre el
 * bien (404 si no). El reclamo toma la línea y el ramal del bien y vuelve calificado. Con un congelamiento de la empresa
 * en curso, lo espera (409 `reclamo-ocupado` si pasa del tope; T1-369).
 */
export async function registrarReclamo(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  nuevo: NuevoReclamo,
): Promise<Reclamo> {
  const ahora = ahoraDe(deps);
  const datos = validarReclamo(nuevo, fechaArgentina(ahora));
  return enTransaccion(deps.db, async (trx) => {
    const bien = await bienAutorizado(trx, usuario, "escribir", nuevo.bienId, { bloquear: true });
    const empresa = exigirEmpresaDelUsuario(usuario, bien);
    // Contrato 9.6.7 y 5.4.2 (T1-369): la calificación que se audita y publica es la que deja un congelamiento en curso.
    await esperarAlCongelamiento(trx, deps, empresa);
    const id = nuevoId("rac");
    await trx
      .insertInto("bienes.reclamos_de_la_ac")
      .values({
        id,
        bien_id: bien.id,
        empresa_id: empresa,
        linea: bien.linea,
        ramal: bien.ramal,
        fecha: datos.fecha,
        referencia: datos.referencia,
        descripcion: datos.descripcion,
        estado_constatado: datos.estadoConstatado ?? null,
        registrado_por: actorDe(usuario),
        registrado_en: ahora,
        actualizado_por: actorDe(usuario),
        actualizado_en: ahora,
      })
      .execute();
    const reclamo = reclamoDe((await leerPorId(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "reclamo",
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      empresaId: empresa,
      despues: datosAuditados(reclamo),
    });
    await publicar(trx, { ...EVENTOS_DE_BIENES.reclamoRegistrado, datos: publicado(reclamo, actorDe(usuario)) });
    return reclamo;
  });
}

/**
 * Cambio de un reclamo con su `version` (409 si cambió). La empresa no cambia nunca. La fecha, la referencia y el estado
 * constatado son datos de la AC que deciden la calificación del 9.6.7: cambiarlos es 422 `reclamo-inmutable` (para
 * corregirlos se carga otro reclamo), y si la AC constató el estado, el bien tampoco cambia: la constatación es de ese
 * bien y el bien elige la línea de base. Mandar el mismo valor no es un cambio. Cambiarle el bien a uno sin constatación exige poder
 * escribir sobre el bien nuevo, de la misma empresa (404 si no), y el reclamo pasa a su línea y su ramal: si cambian, se
 * exige escribir también sobre la ubicación nueva. Con un congelamiento de la empresa en curso, lo espera (409
 * `reclamo-ocupado` si pasa del tope; T1-369).
 */
export async function editarReclamo(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeReclamo,
): Promise<Reclamo> {
  const ahora = ahoraDe(deps);
  const hoy = fechaArgentina(ahora);
  // T1-307: se autoriza antes de tomar la fila, con la empresa del usuario y sin candado, como al adjuntar el acta: un
  // pedido de otra empresa, fuera del alcance o sin permiso responde 404 o 403 sin esperar a quien la tiene tomada (la
  // demora diría que el reclamo existe) y sin ocupar una conexión mientras tanto.
  const visto = await reclamoPorId(deps.db, id, { empresa: usuario.empresa });
  if (!visto) throw noEncontrado(TIPO, id);
  exigirSobreElReclamo(usuario, "escribir", visto);
  return enTransaccion(deps.db, async (trx) => {
    // T1-252: la fila se toma y el reclamo se lee en sentencias aparte (`reclamoPorId` con `bloquear`). En una sola, si
    // `FOR UPDATE` esperó a quien adjuntaba el acta, se vería la constatación (otra tabla) como antes de la espera y se
    // dejaría cambiar el bien de un reclamo con el acta ya adjunta (contrato 9.6.7). T1-307: con tope de espera (409
    // `reclamo-ocupado`) y autorizando otra vez sobre la fila tomada; la `version` y lo inmutable se comprueban después.
    const anterior = await tomarReclamoParaEscribir(trx, deps, usuario, id);
    if (cambios.version !== anterior.version) throw registroCambiado("el reclamo");
    const inmutables = [
      // T1-168: la misma fecha argentina escrita con hora no es un cambio.
      ...(cambios.fecha !== undefined && fechaPedida(cambios.fecha) !== anterior.fecha ? ["fecha"] : []),
      ...(cambios.referencia !== undefined && cambios.referencia?.trim() !== anterior.referencia ? ["referencia"] : []),
      ...(cambios.estadoConstatado !== undefined && (cambios.estadoConstatado ?? null) !== anterior.estadoConstatado
        ? ["estadoConstatado"]
        : []),
      // Contrato 9.6.7: el estado constatado es el de ese bien, y el bien decide contra qué inventario inicial se compara.
      // Interpretación conservadora (validar con el asesor): con constatación, el bien tampoco cambia.
      // T1-175: con el acta de constatación adjunta, tampoco.
      ...((anterior.estadoConstatado !== null || anterior.constatacion !== null) &&
      cambios.bienId !== undefined &&
      cambios.bienId !== anterior.bienId
        ? ["bienId"]
        : []),
    ];
    if (inmutables.length > 0) {
      // Contrato 9.6.7: la fecha y el estado que constató la AC deciden si el reclamo cae en el escudo de los 2 años.
      throw new ErrorDeDominio({
        codigo: "reclamo-inmutable",
        titulo: "La fecha, la referencia, el estado constatado y el bien constatado son datos de la AC y no se cambian",
        estado: 422,
        detalle: `Para corregir ${inmutables.join(", ")}, cargá otro reclamo`,
        errores: inmutables.map((campo) => ({ campo, mensaje: "Dato de la AC: no se cambia" })),
      });
    }

    const datos = validarReclamo(
      {
        fecha: anterior.fecha,
        referencia: anterior.referencia,
        descripcion: cambios.descripcion === undefined ? anterior.descripcion : cambios.descripcion,
      },
      hoy,
    );
    let ubicacion = { bienId: anterior.bienId, linea: anterior.linea, ramal: anterior.ramal };
    if (cambios.bienId !== undefined && cambios.bienId !== anterior.bienId) {
      const bien = await bienAutorizado(trx, usuario, "escribir", cambios.bienId, { bloquear: true });
      // La empresa del reclamo no cambia: el bien nuevo tiene que ser de la misma.
      if (bien.empresaId !== anterior.empresaId) throw noEncontrado("Bien", bien.id);
      ubicacion = { bienId: bien.id, linea: bien.linea, ramal: bien.ramal };
    }
    if (ubicacion.linea !== anterior.linea || ubicacion.ramal !== anterior.ramal) {
      exigir(usuario, "escribir", recursoDelReclamo({ id, empresaId: anterior.empresaId, ...ubicacion }));
    }
    const cambiados = [
      ...(ubicacion.bienId !== anterior.bienId ? ["bienId"] : []),
      ...(["fecha", "referencia", "descripcion"] as const).filter((campo) => datos[campo] !== anterior[campo]),
    ];
    if (cambiados.length === 0) return anterior;

    // Contrato 9.6.7 y 5.4.2 (T1-369): un congelamiento en curso puede marcar el acta de este reclamo o darle la línea de
    // base. Se espera, y el reclamo se vuelve a leer: la fila está tomada, así que solo pudo cambiar su calificación.
    await esperarAlCongelamiento(trx, deps, anterior.empresaId);
    const antes = (await reclamoPorId(trx, id)) as Reclamo;

    await trx
      .updateTable("bienes.reclamos_de_la_ac")
      .set({
        bien_id: ubicacion.bienId,
        linea: ubicacion.linea,
        ramal: ubicacion.ramal,
        fecha: datos.fecha,
        referencia: datos.referencia,
        descripcion: datos.descripcion,
        version: anterior.version + 1,
        actualizado_por: actorDe(usuario),
        actualizado_en: ahora,
      })
      .where("id", "=", id)
      .execute();
    const reclamo = reclamoDe((await leerPorId(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "reclamo",
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      empresaId: anterior.empresaId,
      antes: datosAuditados(antes),
      despues: datosAuditados(reclamo),
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.reclamoModificado,
      datos: { ...publicado(reclamo, actorDe(usuario)), cambios: cambiados },
    });
    return reclamo;
  });
}

/** Un reclamo con su calificación; 404 si no existe o es de otra empresa, línea o ramal. */
export async function leerReclamo(deps: DependenciasDeBienes, usuario: Usuario, id: string): Promise<Reclamo> {
  const fila = await leerPorId(deps.db, id);
  if (!fila) throw noEncontrado(TIPO, id);
  const reclamo = reclamoDe(fila);
  exigirSobreElReclamo(usuario, "leer", reclamo);
  return reclamo;
}

/** Los reclamos que el usuario puede ver (alcance filtrado en SQL), con su calificación; paginados por id. */
export async function listarReclamos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeReclamos = {},
): Promise<{ reclamos: Reclamo[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeReclamos(deps.db)
    .where(alcanceDeLectura(usuario).enAlias("r"))
    .orderBy("r.id")
    .limit(limite + 1);
  if (filtro.bienId) consulta = consulta.where("r.bien_id", "=", filtro.bienId);
  if (filtro.linea) consulta = consulta.where("r.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("r.ramal", "=", filtro.ramal);
  if (filtro.despuesDe) consulta = consulta.where("r.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite).map(reclamoDe);
  return { reclamos: pagina, siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null };
}
