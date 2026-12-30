// Las circulaciones y sus transiciones (REQ-TRA-004, REQ-TRA-036 y REQ-TRA-001; T2-05; técnico 9.1.1 a 9.1.3 y 9.2.1).
// La concesionaria programa el tren; cada paso siguiente llega por un canal autenticado, que es su fuente.
//
// Si un hecho es de BCyL o propio (contrato 5.5.2) no se guarda: sale de comparar su hora con la fila de la línea en
// `tomas_de_posesion`, nunca con el acta. Por eso lo que llegó antes de fijar la hora se resuelve solo al fijarla. Cada
// transición toma el candado de la línea, el mismo que fijar o cambiar la toma de posesión. Si la hora se corrigió entre
// dos personas (`correcciones.ts`; T2-101), vale la corregida: los pasos se leen por la vista `pasos_de_circulacion`.
//
// Autorización por recurso (contrato 7.2.10.2): primero `exigir` (404 fuera del alcance) y después la separación de
// funciones (403). Un operador se autoriza por la empresa que corre el tren, y solo si es la suya.
import { auditar } from "@crm/auditoria";
import { condicionDeAlcance, enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { type Accion, exigir, filtroDeAlcance, tieneRol, type Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId, prohibido, type Reloj } from "@crm/nucleo";
import { type DatosTransicionDeCirculacion, EVENTOS_DE_TRAFICO } from "../contratos.ts";
import type { TablasDeTrafico } from "../db/esquema.ts";
import {
  type CanalDeTransicion,
  type EstadoDeCirculacion,
  type EstadoInformado,
  esDelControlDeTrafico,
  exigirQueNoEsteProgramada,
  exigirTransicion,
  type FuenteDeTransicion,
  type InformeDeTransicion,
  type NuevaCirculacion,
  numeroDelTren,
  ORDEN_DEL_PRIMER_HECHO,
  type Pertenencia,
  pertenenciaDe,
  salidaProgramadaDe,
  validarTransicion,
} from "../dominio/circulaciones.ts";
import { enHoraOficial } from "../dominio/tomaDePosesion.ts";
import {
  actorDe,
  ahoraDe,
  alcanceDeLectura,
  candadoDeLaLinea,
  type Db,
  type DependenciasDeTrafico,
  exigirConcesionario,
  limiteDeListado,
  soloVeLasSuyas,
  type Trx,
} from "./comun.ts";
import { puertoDe } from "./tomaDePosesion.ts";

/** Por dónde llega una transición. La fuente es el canal; el cuerpo no la cambia. */
export type Canal =
  /** El suscriptor de los eventos del STC, sin usuario: su contrato lo fijan T2-12 y T2-13. */
  | { tipo: "stc" }
  /** La ruta del operador que corre el tren, o la carga manual del CCT. */
  | { tipo: Exclude<CanalDeTransicion, "stc">; usuario: Usuario };

/** Lo guardado de una transición. Los instantes van en la hora oficial argentina. */
type TransicionGuardada = {
  id: string;
  /** 1 la programación. */
  orden: number;
  desde: EstadoDeCirculacion | null;
  hacia: EstadoDeCirculacion;
  fuente: FuenteDeTransicion;
  informadaPor: string;
  /** REQ-TRA-036: la hora de origen y la de recepción. */
  horaDelHecho: string;
  horaDeRecepcion: string;
  /** La marca: la diferencia entre las dos si pasa de 30 segundos, positiva si la de origen está adelantada. */
  desfaseSegundos: number | null;
  motivo: string | null;
};
/** `pertenencia` es `null` en la programación, que no es un hecho de la operación. Se calcula al leer: no se audita. */
export type Transicion = TransicionGuardada & {
  /** La corregida entre dos personas, que es la que vale; `null` si no se corrigió. `horaDelHecho` sigue siendo la original. */
  horaCorregida: string | null;
  pertenencia: Pertenencia | null;
};

type CirculacionGuardada = {
  id: string;
  empresaId: string;
  operadorEmpresaId: string;
  linea: string;
  ramal: string;
  tren: string;
  salidaProgramada: string;
  programadaPor: string;
  programadaEn: string;
};
export type Circulacion = CirculacionGuardada & {
  estado: EstadoDeCirculacion;
  /**
   * La de su primer hecho, por orden; `null` si solo está programada. Un tren que ya operaba antes de la toma de posesión
   * no cuenta como propio, aunque cada hecho posterior sí lo sea. «Interpretación: validar con el asesor».
   */
  pertenencia: Pertenencia | null;
  /**
   * El hecho del que sale la pertenencia, con sus dos horas y su marca: si vino con la hora corrida, acá se ve que el
   * tren puede estar del lado equivocado. Si se corrigió, la pertenencia sale de `horaCorregida`.
   */
  primerHecho: Pick<
    Transicion,
    "hacia" | "fuente" | "horaDelHecho" | "horaDeRecepcion" | "desfaseSegundos" | "horaCorregida"
  > | null;
};
export type CirculacionConTransiciones = Circulacion & { transiciones: Transicion[] };

const TIPO = "Circulación";
const DETALLE_DE_PROGRAMAR = "Las circulaciones las programa solo la concesionaria";
const DETALLE_DE_CARGA = "La carga manual es del centro de control de tráfico de la concesionaria";
const DETALLE_DE_OPERADOR = "Por esta ruta informa solo el operador que corre el tren";
const DETALLE_DE_CONTROL =
  "«Con AUV», «en marcha», «cerrada» y «cancelada» las informa el STC o el control de tráfico de la concesionaria";

const recursoDe = (id: string) => `trafico.circulacion/${id}`;

const consultaDeCirculaciones = (db: Db | Trx) =>
  db
    .selectFrom("trafico.circulaciones as c")
    .innerJoinLateral(
      (eb) =>
        eb
          .selectFrom("trafico.transiciones_de_circulacion as t")
          .select(["t.orden as ultimo_orden", "t.hacia as estado"])
          .whereRef("t.circulacion_id", "=", "c.id")
          .orderBy("t.orden", "desc")
          .limit(1)
          .as("u"),
      (union) => union.onTrue(),
    )
    .leftJoin("trafico.tomas_de_posesion as p", "p.linea", "c.linea")
    .leftJoin("trafico.pasos_de_circulacion as h", (union) =>
      union.onRef("h.circulacion_id", "=", "c.id").on("h.orden", "=", ORDEN_DEL_PRIMER_HECHO),
    )
    .selectAll("c")
    .select(["u.ultimo_orden", "u.estado", "p.toma_de_posesion"])
    .select([
      "h.hacia as primer_hacia",
      "h.fuente as primera_fuente",
      "h.hora_del_hecho as primera_hora_del_hecho",
      "h.hora_de_recepcion as primera_hora_de_recepcion",
      "h.desfase_segundos as primer_desfase",
      "h.hora_corregida as primera_hora_corregida",
      "h.hora_vigente as primera_hora_vigente",
    ]);
type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeCirculaciones>["executeTakeFirstOrThrow"]>>;

const guardadaDe = (f: Omit<TablasDeTrafico["trafico.circulaciones"], "orden">) => ({
  id: f.id,
  empresaId: f.empresa_id,
  operadorEmpresaId: f.operador_empresa_id,
  linea: f.linea,
  ramal: f.ramal,
  tren: f.tren,
  salidaProgramada: enHoraOficial(f.salida_programada),
  programadaPor: f.programada_por,
  programadaEn: enHoraOficial(f.programada_en),
});
/** El primer hecho de una circulación, o `null` si solo está programada: sin la unión, sus columnas vienen todas nulas. */
function primerHechoDe(f: Fila) {
  const { primer_hacia: hacia, primera_fuente: fuente } = f;
  const { primera_hora_del_hecho: hora, primera_hora_de_recepcion: recepcion, primera_hora_vigente: vigente } = f;
  return hacia && fuente && hora && recepcion && vigente ? { hacia, fuente, hora, recepcion, vigente } : null;
}
function circulacionDe(f: Fila): Circulacion {
  const primero = primerHechoDe(f);
  return {
    ...guardadaDe(f),
    estado: f.estado,
    pertenencia: primero && pertenenciaDe(primero.vigente, f.toma_de_posesion),
    primerHecho: primero && {
      hacia: primero.hacia,
      fuente: primero.fuente,
      horaDelHecho: enHoraOficial(primero.hora),
      horaDeRecepcion: enHoraOficial(primero.recepcion),
      desfaseSegundos: f.primer_desfase,
      horaCorregida: f.primera_hora_corregida && enHoraOficial(f.primera_hora_corregida),
    },
  };
}

const transicionesDe = (db: Db | Trx, id: string) =>
  db
    .selectFrom("trafico.pasos_de_circulacion as t")
    .selectAll("t")
    .where("t.circulacion_id", "=", id)
    .orderBy("t.orden");
type FilaDeTransicion = Awaited<ReturnType<ReturnType<typeof transicionesDe>["executeTakeFirstOrThrow"]>>;

const transicionDe = (
  f: Omit<FilaDeTransicion, "circulacion_id" | "hora_corregida" | "hora_vigente">,
): TransicionGuardada => ({
  id: f.id,
  orden: f.orden,
  desde: f.desde,
  hacia: f.hacia,
  fuente: f.fuente,
  informadaPor: f.informada_por,
  horaDelHecho: enHoraOficial(f.hora_del_hecho),
  horaDeRecepcion: enHoraOficial(f.hora_de_recepcion),
  desfaseSegundos: f.desfase_segundos,
  motivo: f.motivo,
});
const pertenenciaDeLaTransicion = (hacia: EstadoDeCirculacion, hora: Date, toma: Date | null) =>
  hacia === "programada" ? null : pertenenciaDe(hora, toma);

async function conTransiciones(db: Db | Trx, fila: Fila): Promise<CirculacionConTransiciones> {
  const transiciones = await transicionesDe(db, fila.id).execute();
  return {
    ...circulacionDe(fila),
    transiciones: transiciones.map((t) => ({
      ...transicionDe(t),
      horaCorregida: t.hora_corregida && enHoraOficial(t.hora_corregida),
      pertenencia: pertenenciaDeLaTransicion(t.hacia, t.hora_vigente, fila.toma_de_posesion),
    })),
  };
}

/** La empresa que decide el alcance: para un operador, la que corre el tren; para los demás, la concesionaria. */
const empresaDelAlcance = (usuario: Usuario) => (soloVeLasSuyas(usuario) ? "operador_empresa_id" : "empresa_id");

/** Autoriza sobre un tren o sobre algo suyo, como la corrección de la hora de un paso. */
export function exigirSobreElTren(
  usuario: Usuario,
  accion: Accion,
  tipo: string,
  fila: { id: string; empresa_id: string; operador_empresa_id: string; linea: string; ramal: string },
): void {
  const { id, linea, ramal } = fila;
  // Contrato 7.2.10.2: un operador no ve ni informa las de otro, aunque tenga esa empresa en su alcance.
  if (soloVeLasSuyas(usuario) && fila.operador_empresa_id !== usuario.empresa) throw noEncontrado(tipo, id);
  exigir(usuario, accion, { tipo, id, empresa: fila[empresaDelAlcance(usuario)], linea, ramal });
}

async function circulacionAutorizada(db: Db | Trx, usuario: Usuario, accion: Accion, id: string): Promise<Fila> {
  const fila = await consultaDeCirculaciones(db).where("c.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigirSobreElTren(usuario, accion, TIPO, fila);
  return fila;
}

type ParaGuardar = Omit<
  TablasDeTrafico["trafico.transiciones_de_circulacion"],
  "id" | "circulacion_id" | "desfase_segundos"
>;

/** Guarda la transición y publica su evento. Todo lo que publica una circulación sale de acá. */
async function guardarTransicion(
  trx: Trx,
  circulacion: Pick<Fila, "id" | "tren" | "salida_programada">,
  datos: ParaGuardar,
  tomaDePosesion: Date | null,
): Promise<TransicionGuardada> {
  const fila = { ...datos, id: nuevoId("trc") };
  const marca = await trx
    .insertInto("trafico.transiciones_de_circulacion")
    .values({ ...fila, circulacion_id: circulacion.id })
    .returning("desfase_segundos")
    .executeTakeFirstOrThrow();
  const guardada = transicionDe({ ...fila, ...marca });
  const publicado: DatosTransicionDeCirculacion = {
    circulacionId: circulacion.id,
    transicionId: guardada.id,
    empresaId: fila.empresa_id,
    operadorEmpresaId: fila.operador_empresa_id,
    linea: fila.linea,
    ramal: fila.ramal,
    tren: circulacion.tren,
    salidaProgramada: enHoraOficial(circulacion.salida_programada),
    orden: guardada.orden,
    desde: guardada.desde,
    hacia: guardada.hacia,
    fuente: guardada.fuente,
    horaDelHecho: guardada.horaDelHecho,
    horaDeRecepcion: guardada.horaDeRecepcion,
    pertenencia: pertenenciaDeLaTransicion(fila.hacia, fila.hora_del_hecho, tomaDePosesion),
  };
  await publicar(trx, { ...EVENTOS_DE_TRAFICO.transicionDeCirculacion, datos: publicado });
  return guardada;
}

/**
 * Quién puede programar en una línea y un ramal, antes de mirar el resto del cuerpo: la concesionaria (403 a los demás) y
 * con el lugar en su alcance (404). La ruta lo llama antes de validar el esquema.
 */
export function exigirPermisoDeProgramar(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  { linea, ramal }: { linea?: unknown; ramal?: unknown },
): void {
  const { empresa } = puertoDe(deps).concesion;
  exigirConcesionario(usuario, empresa, DETALLE_DE_PROGRAMAR);
  exigir(usuario, "escribir", {
    tipo: TIPO,
    empresa,
    ...(typeof linea === "string" ? { linea } : {}),
    ...(typeof ramal === "string" ? { ramal } : {}),
  });
}

/**
 * Programa una circulación, también antes del acta de toma de posesión (técnico 9.1.3): programar no es operar. 409 si el
 * mismo tren ya está y no se canceló. Se mira con el candado de la línea tomado, así dos pedidos a la vez no pasan los dos.
 */
export async function programarCirculacion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  entrada: NuevaCirculacion,
): Promise<CirculacionConTransiciones> {
  exigirPermisoDeProgramar(deps, usuario, entrada);
  const salida = salidaProgramadaDe(entrada);
  const tren = numeroDelTren(entrada.tren);
  const ahora = ahoraDe(deps);
  const alcance = {
    empresa_id: usuario.empresa,
    operador_empresa_id: entrada.operadorEmpresaId,
    linea: entrada.linea,
    ramal: entrada.ramal,
  };
  return enTransaccion(deps.db, async (trx) => {
    await candadoDeLaLinea(trx, entrada.linea);
    exigirQueNoEsteProgramada(
      await consultaDeCirculaciones(trx)
        .where("c.linea", "=", entrada.linea)
        .where("c.ramal", "=", entrada.ramal)
        .where("c.operador_empresa_id", "=", entrada.operadorEmpresaId)
        // Una guardada antes de la migración 0007 puede tener fracción de segundo, y se ve igual que esta.
        .where("c.salida_programada", ">=", salida)
        .where("c.salida_programada", "<", new Date(salida.getTime() + 1000))
        // Uno guardado antes de la migración 0006 puede tener un espacio al final.
        .where(sql<string>`btrim(c.tren)`, "=", tren)
        .where("u.estado", "<>", "cancelada")
        .limit(1)
        .executeTakeFirst(),
    );
    const circulacion = {
      ...alcance,
      id: nuevoId("cir"),
      tren,
      salida_programada: salida,
      programada_por: actorDe(usuario),
      programada_en: ahora,
    };
    await trx.insertInto("trafico.circulaciones").values(circulacion).execute();
    await auditar<TablasDeTrafico>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDe(circulacion.id),
      despues: { ...guardadaDe(circulacion), estado: "programada" },
    });
    await guardarTransicion(
      trx,
      circulacion,
      {
        ...alcance,
        orden: 1,
        desde: null,
        hacia: "programada",
        fuente: "cct",
        informada_por: actorDe(usuario),
        hora_del_hecho: ahora,
        hora_de_recepcion: ahora,
        motivo: null,
      },
      null,
    );
    return releer(trx, circulacion.id);
  });
}

const releer = async (trx: Trx, id: string) =>
  conTransiciones(trx, await consultaDeCirculaciones(trx).where("c.id", "=", id).executeTakeFirstOrThrow());

/** Quién informa por cada canal, sobre qué circulación y a qué estado (REQ-TRA-004). */
async function autorizarElCanal(trx: Trx, canal: Canal, id: string, hacia: EstadoInformado): Promise<Fila> {
  if (canal.tipo === "stc") {
    const fila = await consultaDeCirculaciones(trx).where("c.id", "=", id).executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    return fila;
  }
  const { usuario } = canal;
  const fila = await circulacionAutorizada(trx, usuario, "escribir", id);
  if (canal.tipo === "carga_manual") {
    exigirConcesionario(usuario, fila.empresa_id, DETALLE_DE_CARGA);
    return fila;
  }
  if (!tieneRol(usuario, "operador")) throw prohibido(DETALLE_DE_OPERADOR);
  if (esDelControlDeTrafico(hacia)) throw prohibido(DETALLE_DE_CONTROL);
  return fila;
}

/**
 * Pasa una circulación a otro estado, en la transacción que recibe: la de la ruta o la del suscriptor del STC, en READ
 * COMMITTED. 409 si la máquina de estados no lo permite. Las dos horas quedan guardadas aunque no coincidan, y también si
 * la línea todavía no tiene fijada su toma de posesión: no se rechaza nada por eso.
 */
export async function transicionarCirculacion(
  trx: Trx,
  { reloj }: { reloj?: Reloj },
  canal: Canal,
  id: string,
  entrada: InformeDeTransicion,
): Promise<CirculacionConTransiciones> {
  const vista = await autorizarElCanal(trx, canal, id, entrada.estado);
  const { hacia, horaDelHecho, motivo } = validarTransicion(canal.tipo, entrada);
  await candadoDeLaLinea(trx, vista.linea);
  // Con el candado tomado: el estado y la toma de posesión de ahora, no los de antes de esperar.
  const actual = await consultaDeCirculaciones(trx).where("c.id", "=", id).executeTakeFirstOrThrow();
  exigirTransicion(actual.estado, hacia);
  const actor = canal.tipo === "stc" ? "sistema:stc" : actorDe(canal.usuario);
  const transicion = await guardarTransicion(
    trx,
    actual,
    {
      empresa_id: actual.empresa_id,
      operador_empresa_id: actual.operador_empresa_id,
      linea: actual.linea,
      ramal: actual.ramal,
      orden: actual.ultimo_orden + 1,
      desde: actual.estado,
      hacia,
      fuente: canal.tipo,
      informada_por: actor,
      hora_del_hecho: horaDelHecho,
      hora_de_recepcion: ahoraDe(reloj ? { reloj } : {}),
      motivo,
    },
    actual.toma_de_posesion,
  );
  await auditar<TablasDeTrafico>(trx, {
    actor,
    accion: "transicionar",
    recurso: recursoDe(id),
    antes: { estado: actual.estado },
    despues: { estado: hacia, transicion },
  });
  return releer(trx, id);
}

/** Lo que informa el operador que corre el tren, por su ruta. */
export const informarComoOperador = (
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
  entrada: InformeDeTransicion,
) => enTransaccion(deps.db, (trx) => transicionarCirculacion(trx, deps, { tipo: "operador", usuario }, id, entrada));

/** Lo que carga a mano el centro de control de tráfico de la concesionaria. */
export const cargarTransicion = (
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
  entrada: InformeDeTransicion,
) =>
  enTransaccion(deps.db, (trx) => transicionarCirculacion(trx, deps, { tipo: "carga_manual", usuario }, id, entrada));

/** Una circulación con todos sus pasos; si no existe o es de otro alcance, 404. */
export async function leerCirculacion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
): Promise<CirculacionConTransiciones> {
  return conTransiciones(deps.db, await circulacionAutorizada(deps.db, usuario, "leer", id));
}

export type FiltroDeCirculaciones = {
  linea?: string;
  estado?: EstadoDeCirculacion;
  /** Solo las que tienen la marca de desfase en el paso que decide de quién son. */
  primerHechoConDesfase?: true;
  despuesDe?: string;
  limite?: number;
};

/**
 * Lo que un usuario puede ver de las circulaciones, para la tabla con ese alias. Un operador, solo lo de su empresa,
 * aunque tenga otras en su alcance (contrato 7.2.10.2).
 */
export function visiblesPara(usuario: Usuario) {
  const alcance = condicionDeAlcance(alcanceDeLectura(filtroDeAlcance(usuario, "leer")), {
    empresa: empresaDelAlcance(usuario),
    linea: "linea",
    ramal: "ramal",
  });
  if (!soloVeLasSuyas(usuario)) return (alias: string) => alcance.enAlias(alias);
  return (alias: string) =>
    sql<boolean>`(${alcance.enAlias(alias)} and ${sql.ref(`${alias}.operador_empresa_id`)} = ${usuario.empresa})`;
}

/** Las circulaciones que el usuario puede ver, las últimas programadas primero. Un operador, solo las suyas. */
export async function listarCirculaciones(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  filtro: FiltroDeCirculaciones = {},
): Promise<{ circulaciones: Circulacion[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  const visibles = visiblesPara(usuario);
  let consulta = consultaDeCirculaciones(deps.db)
    .where(visibles("c"))
    .orderBy("c.orden", "desc")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("c.linea", "=", filtro.linea);
  if (filtro.estado) consulta = consulta.where("u.estado", "=", filtro.estado);
  if (filtro.primerHechoConDesfase) consulta = consulta.where("h.desfase_segundos", "is not", null);
  if (filtro.despuesDe) {
    const { despuesDe } = filtro;
    // Con el mismo alcance: el id de un tren ajeno contesta igual que uno que no existe.
    consulta = consulta.where("c.orden", "<", (eb) =>
      eb.selectFrom("trafico.circulaciones as d").select("d.orden").where("d.id", "=", despuesDe).where(visibles("d")),
    );
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    circulaciones: pagina.map(circulacionDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
