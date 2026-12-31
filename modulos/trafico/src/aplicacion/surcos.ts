// Los surcos y el diagrama que rige cada día (REQ-TRA-005; T2-09; técnico 3.1 inc. 1; reglamento operativo de San Martín y
// Urquiza, introducción inc. k). Nada se edita: cada cambio es una versión nueva, que se registra antes de que empiece su
// vigencia, y un horario de pasajeros no rige hasta que está registrado el acto que lo aprueba.
//
// La velocidad de la vía se lee de la red por su puerto, en una sola foto de la base y antes de escribir. Al guardar se toma el
// candado del surco y se vuelve a mirar su última versión: de dos cambios a la vez entra uno, y el otro recibe 409.
//
// Autorización por recurso (contrato 7.2.10.2): primero el surco (404 si es ajeno) y después la separación de funciones (403).
import { auditar } from "@crm/auditoria";
import { condicionDeAlcance, enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, SIN_RESTRICCION, tieneRol, type Usuario } from "@crm/identidad";
import { esIdDe, noEncontrado, nuevoId } from "@crm/nucleo";
import { type FechaCivil, fechaCivilAR, sumarDias } from "@crm/plazos";
import type { ConsultasDeRed, UbicacionEnLaRed } from "@crm/red-ferroviaria/contratos";
import type { RawBuilder } from "kysely";
import {
  type DatosSurcoAprobado,
  type DatosSurcoVersionado,
  EVENTOS_DE_TRAFICO,
  type PuntoDelRecorrido,
} from "../contratos.ts";
import type { TablasDeTrafico } from "../db/esquema.ts";
import type { LineaDeLaConcesion } from "../dominio/catalogos.ts";
import { numeroDelTren } from "../dominio/circulaciones.ts";
import {
  cambiaLaVia,
  cambiosDeLaRed,
  DIAS_SEGUIDOS,
  juntarSinVelocidad,
  type KmSinVelocidad,
  type LecturaDeVia,
  lecturasDe,
  medirRecorrido,
  type Punto,
  primerosSinTramo,
  salidasDespuesDe,
  sinAceptar,
  ULTIMO_DIA,
} from "../dominio/recorrido.ts";
import {
  exigirQueCircule,
  exigirQueRespeteLaVia,
  exigirQueSeApruebe,
  exigirRamalesDeLaLinea,
  exigirVelocidadEnTodo,
  exigirVigenciaPorEmpezar,
  fechaDelDiagrama,
  type Horario,
  type HorarioEscrito,
  horaDe,
  type NuevaAprobacion,
  primerDiaQueCircula,
  ramalesDe,
  sinLecturaDeLaRed,
  type TipoDeTren,
  validarAprobacion,
  validarHorario,
} from "../dominio/surcos.ts";
import { enHoraOficial } from "../dominio/tomaDePosesion.ts";
import {
  actorDe,
  ahoraDe,
  alcanceDeLectura,
  conflictoSiDuplicado,
  type Db,
  type DependenciasDeTrafico,
  exigirConcesionario,
  limiteDeListado,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import { puertoDe } from "./tomaDePosesion.ts";

export type { NuevaAprobacion } from "../dominio/surcos.ts";

export type NuevoSurco = HorarioEscrito & {
  linea: LineaDeLaConcesion;
  tren: string;
  tipo: TipoDeTren;
  operadorEmpresaId: string;
};
/** `version` es la última que se vio: si ya hay otra, 409. */
export type NuevaVersionDeSurco = HorarioEscrito & { version: number };

type Aprobacion = {
  /** `null` si no se le muestra a quien pregunta. */
  acto: string | null;
  fechaDelActo: string;
  acuerdoConElPrestador: string | null;
  registradaPor: string;
  registradaEn: string;
};
type Lugar = { ramal: string; km: number };
export type VersionDeSurco = {
  id: string;
  version: number;
  vigenteDesde: string;
  circula: boolean;
  dias: number[];
  origen: Lugar | null;
  destino: Lugar | null;
  recorrido: PuntoDelRecorrido[];
  /** Los km que se aceptaron sin poder controlar la velocidad. */
  kmSinVelocidad: KmSinVelocidad[];
  faltaAprobacion: boolean;
  aprobacion: Aprobacion | null;
  /** Los días en que rige, los dos incluidos; `null` si no rige ninguno. */
  rige: { desde: string; hasta: string | null } | null;
  registradaPor: string;
  registradaEn: string;
};
type DatosDelSurco = {
  id: string;
  empresaId: string;
  operadorEmpresaId: string;
  linea: string;
  tren: string;
  tipo: TipoDeTren;
  creadoPor: string;
  creadoEn: string;
};
export type SurcoConVersion = DatosDelSurco & { version: VersionDeSurco };
export type Surco = DatosDelSurco & { versiones: VersionDeSurco[] };

type Paginado = { linea?: LineaDeLaConcesion; despuesDe?: string; limite?: number };
export type FiltroDeSurcos = Paginado & { sinAprobar?: boolean };
export type FiltroDelDiagrama = Paginado & { fecha?: string };

const TIPO = "Surco";
/** Uno mal escrito no llega a la base, que falla con un carácter nulo: contesta lo mismo que uno que no existe. */
const esIdDeSurco = (id: string) => esIdDe("sur", id);
const DETALLE = "Los surcos los planifica solo la concesionaria de la línea";

/**
 * Contrato 7.2.10.2: un operador ve solo los surcos de los trenes que corre su empresa. Un subcontratista también: el diagrama
 * de los demás no le hace falta para su trabajo.
 */
const soloVeLosSuyos = (usuario: Usuario) => tieneRol(usuario, "operador") || tieneRol(usuario, "subcontratista");
/** Contra qué empresa se mira su alcance. */
const empresaDelAlcance = (usuario: Usuario) => (soloVeLosSuyos(usuario) ? "operador_empresa_id" : "empresa_id");

/** De cada surco (`s`), la última versión que cumple la condición sobre `w`. Se busca surco por surco, por su índice. */
const ultimaQue = (db: Db | Trx, condicion?: RawBuilder<boolean>) => {
  const suyas = db
    .selectFrom("trafico.versiones_de_surco as w")
    .selectAll("w")
    .where(sql<boolean>`w.surco_id = s.id`)
    .orderBy("w.version", "desc")
    .limit(1);
  return (condicion ? suyas.where(condicion) : suyas).as("v");
};
const todas = (db: Db | Trx) =>
  db.selectFrom("trafico.versiones_de_surco as w").selectAll("w").where(sql<boolean>`w.surco_id = s.id`).as("v");

/**
 * Todo sale de una sola consulta: los puntos, el acto y la vigencia son de la misma foto de la base. Los puntos y la vigencia
 * van en la lista del `select`, no en un `join`: así la base los calcula solo para las filas que devuelve, y no para toda la
 * tabla. `versiones` son las de cada surco que entran.
 */
const consultaDeVersiones = (db: Db | Trx, versiones = todas(db)) =>
  db
    .selectFrom("trafico.surcos as s")
    .innerJoinLateral(versiones, (j) => j.onTrue())
    .leftJoin("trafico.aprobaciones_de_surco as a", "a.version_id", "v.id")
    .select([
      "s.id",
      "s.empresa_id",
      "s.operador_empresa_id",
      "s.linea",
      "s.tren",
      "s.tipo",
      "s.creado_por",
      "s.creado_en",
      "v.id as version_id",
      "v.version",
      "v.ramales",
      "v.dias",
      "v.km_sin_velocidad",
      "v.registrada_por",
      "v.registrada_en",
      "a.acto",
      "a.acuerdo_con_el_prestador",
      "a.registrada_por as aprobacion_registrada_por",
      "a.registrada_en as aprobacion_registrada_en",
    ])
    .select([
      sql<string>`v.vigente_desde::text`.as("vigente_desde"),
      sql<string | null>`a.fecha_del_acto::text`.as("fecha_del_acto"),
      sql<{ desde: string; hasta: string | null } | null>`(
        select json_build_object('desde', g.desde::text, 'hasta', g.hasta::text)
          from trafico.vigencias_de_surco g where g.version_id = v.id)`.as("rige"),
      sql<Punto[]>`(select coalesce(json_agg(json_build_object('ramal', p.ramal, 'km', p.km, 'llega', p.llega_minuto,
                                                               'sale', p.sale_minuto) order by p.orden), '[]')
                      from trafico.puntos_de_surco p where p.version_id = v.id)`.as("puntos"),
    ]);
type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeVersiones>["executeTakeFirstOrThrow"]>>;

const lugarDe = (punto: Punto | undefined): Lugar | null => (punto ? { ramal: punto.ramal, km: punto.km } : null);

const versionDe = (f: Fila): VersionDeSurco => ({
  id: f.version_id,
  version: f.version,
  vigenteDesde: f.vigente_desde,
  circula: f.dias !== null,
  dias: f.dias ?? [],
  origen: lugarDe(f.puntos[0]),
  destino: lugarDe(f.puntos.at(-1)),
  recorrido: f.puntos.map(({ ramal, km, llega, sale }) => ({ ramal, km, hora: horaDe(llega), salida: horaDe(sale) })),
  kmSinVelocidad: f.km_sin_velocidad,
  faltaAprobacion: f.tipo === "pasajeros" && f.acto === null,
  aprobacion:
    f.fecha_del_acto && f.aprobacion_registrada_por && f.aprobacion_registrada_en
      ? {
          acto: f.acto,
          fechaDelActo: f.fecha_del_acto,
          acuerdoConElPrestador: f.acuerdo_con_el_prestador,
          registradaPor: f.aprobacion_registrada_por,
          registradaEn: enHoraOficial(f.aprobacion_registrada_en),
        }
      : null,
  rige: f.rige,
  registradaPor: f.registrada_por,
  registradaEn: enHoraOficial(f.registrada_en),
});

const surcoDe = (f: Fila): DatosDelSurco => ({
  id: f.id,
  empresaId: f.empresa_id,
  operadorEmpresaId: f.operador_empresa_id,
  linea: f.linea,
  tren: f.tren,
  tipo: f.tipo,
  creadoPor: f.creado_por,
  creadoEn: enHoraOficial(f.creado_en),
});

/**
 * Contrato 7.2.10.2: quien corre el tren ve su horario entero, pero no los textos escritos, que pueden hablar de otros. Van nulos,
 * que ahí es «no se muestra»; `faltaAprobacion` le dice si el acto está.
 */
function versionPara(usuario: Usuario, fila: Fila): VersionDeSurco {
  const version = versionDe(fila);
  if (!soloVeLosSuyos(usuario) || !version.aprobacion) return version;
  return { ...version, aprobacion: { ...version.aprobacion, acto: null, acuerdoConElPrestador: null } };
}
const conVersion = (usuario: Usuario, fila: Fila): SurcoConVersion => ({
  ...surcoDe(fila),
  version: versionPara(usuario, fila),
});

/**
 * Las versiones que el usuario puede leer. Un operador o un subcontratista, solo las de los trenes que corre; quien está limitado a unos ramales,
 * las que no salen de ellos: el recorrido y las horas de afuera no son suyos.
 */
function versionesVisibles(usuario: Usuario) {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const deLaLinea = condicionDeAlcance(
    { ...alcance, ramales: SIN_RESTRICCION },
    { empresa: empresaDelAlcance(usuario), linea: "linea" },
  );
  return (alias: string) => {
    const condiciones = [deLaLinea.enAlias(alias)];
    if (alcance.ramales !== SIN_RESTRICCION) {
      condiciones.push(sql<boolean>`${sql.ref(`${alias}.ramales`)} <@ ${[...alcance.ramales]}::text[]`);
    }
    if (soloVeLosSuyos(usuario)) {
      condiciones.push(sql<boolean>`${sql.ref(`${alias}.operador_empresa_id`)} = ${usuario.empresa}`);
    }
    return sql<boolean>`(${sql.join(condiciones, sql` and `)})`;
  };
}

/** Los surcos con una versión cada uno, los últimos cargados primero. */
async function paginaDe(
  usuario: Usuario,
  filtro: Paginado,
  consultaBase: ReturnType<typeof consultaDeVersiones>,
): Promise<{ surcos: SurcoConVersion[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  const visibles = versionesVisibles(usuario);
  let consulta = consultaBase
    .where(visibles("v"))
    .orderBy("s.orden", "desc")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.despuesDe) {
    const { despuesDe } = filtro;
    if (!esIdDeSurco(despuesDe)) return { surcos: [], siguiente: null };
    // Con el mismo alcance: el id de un surco ajeno contesta igual que uno que no existe.
    consulta = consulta.where("s.orden", "<", (eb) =>
      eb
        .selectFrom("trafico.surcos as d")
        .select("d.orden")
        .where("d.id", "=", despuesDe)
        .where((e) =>
          e.exists(
            e
              .selectFrom("trafico.versiones_de_surco as w")
              .select("w.id")
              .whereRef("w.surco_id", "=", "d.id")
              .where(visibles("w")),
          ),
        ),
    );
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    surcos: pagina.map((f) => conVersion(usuario, f)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** Los surcos que el usuario puede ver, cada uno con la última versión que puede ver, rija o no todavía. */
export function listarSurcos(deps: DependenciasDeTrafico, usuario: Usuario, filtro: FiltroDeSurcos = {}) {
  const { db } = deps;
  if (!filtro.sinAprobar) {
    return paginaDe(usuario, filtro, consultaDeVersiones(db, ultimaQue(db, versionesVisibles(usuario)("w"))));
  }
  // Lo pendiente es la última versión real, aunque quien pregunta no la vea: ahí el surco no sale, porque la que sí ve ya está
  // reemplazada y nadie la va a aprobar (contrato 7.2.10.2: tampoco se dice que hay otra).
  const pendientes = consultaDeVersiones(db, ultimaQue(db))
    .where("s.tipo", "=", "pasajeros")
    // Surco por surco: un `join` leería todos los actos de la historia.
    .where(sql<boolean>`(select b.version_id from trafico.aprobaciones_de_surco b where b.version_id = v.id) is null`);
  return paginaDe(usuario, filtro, pendientes);
}

/** El diagrama de un día: la versión que rige ese día de cada tren que circula ese día de la semana. */
export async function leerDiagrama(deps: DependenciasDeTrafico, usuario: Usuario, filtro: FiltroDelDiagrama = {}) {
  const fecha = fechaDelDiagrama(filtro.fecha, fechaCivilAR(ahoraDe(deps)));
  // La misma regla que la vista `vigencias_de_surco`: la de número más alto entre las que valen y ya empezaron.
  const queRige = ultimaQue(
    deps.db,
    sql<boolean>`w.vigente_desde <= ${fecha}::date and (w.tipo <> 'pasajeros'
      or exists (select 1 from trafico.aprobaciones_de_surco b where b.version_id = w.id))`,
  );
  const circulan = consultaDeVersiones(deps.db, queRige).where(
    sql<boolean>`extract(isodow from ${fecha}::date)::smallint = any(v.dias)`,
  );
  return { fecha, ...(await paginaDe(usuario, filtro, circulan)) };
}

/** Un surco con las versiones que el usuario puede ver, la última primero. */
export async function leerSurco(deps: DependenciasDeTrafico, usuario: Usuario, id: string): Promise<Surco> {
  if (!esIdDeSurco(id)) throw noEncontrado(TIPO, id);
  const filas = await consultaDeVersiones(deps.db)
    .where("s.id", "=", id)
    .where(versionesVisibles(usuario)("v"))
    .orderBy("v.version", "desc")
    .execute();
  const [ultima] = filas;
  if (!ultima) throw noEncontrado(TIPO, id);
  return { ...surcoDe(ultima), versiones: filas.map((f) => versionPara(usuario, f)) };
}

/** Cada ramal del recorrido tiene que estar en el alcance: un surco no se planifica fuera de él (404). */
function exigirRamales(
  usuario: Usuario,
  { id, empresa, linea }: { id?: string; empresa: string; linea?: string },
  ramales: readonly string[],
): void {
  const recurso = {
    tipo: TIPO,
    empresa,
    ...(id === undefined ? {} : { id }),
    ...(linea === undefined ? {} : { linea }),
  };
  if (ramales.length === 0) exigir(usuario, "escribir", recurso);
  for (const ramal of ramales) exigir(usuario, "escribir", { ...recurso, ramal });
}

/** Quién da de alta un surco, antes de mirar el resto del cuerpo: la línea y los ramales pueden ser cualquier cosa. */
export function exigirPermisoDePlanificar(deps: DependenciasDeTrafico, usuario: Usuario, cuerpo: unknown): void {
  const { empresa } = puertoDe(deps).concesion;
  exigirConcesionario(usuario, empresa, DETALLE);
  const { linea, recorrido } = (cuerpo ?? {}) as { linea?: unknown; recorrido?: unknown };
  const ramales = (Array.isArray(recorrido) ? recorrido : [])
    .map((p: { ramal?: unknown } | null) => p?.ramal)
    .filter((r) => typeof r === "string");
  exigirRamales(usuario, { empresa, ...(typeof linea === "string" ? { linea } : {}) }, [...new Set(ramales)]);
}

/** La última versión del surco, si es del alcance del usuario (404) y es de la concesionaria (403, también al que corre el tren). */
async function ultimaVersion(db: Db | Trx, usuario: Usuario, id: string): Promise<Fila> {
  if (!esIdDeSurco(id)) throw noEncontrado(TIPO, id);
  const fila = await consultaDeVersiones(db)
    .where("s.id", "=", id)
    .orderBy("v.version", "desc")
    .limit(1)
    .executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  if (soloVeLosSuyos(usuario) && fila.operador_empresa_id !== usuario.empresa) throw noEncontrado(TIPO, id);
  exigirRamales(usuario, { id, empresa: fila[empresaDelAlcance(usuario)], linea: fila.linea }, fila.ramales);
  exigirConcesionario(usuario, fila.empresa_id, DETALLE);
  return fila;
}

/** Quién cambia o aprueba un surco. La ruta lo llama antes de validar el cuerpo. */
export async function exigirPermisoSobreElSurco(deps: DependenciasDeTrafico, usuario: Usuario, id: string) {
  await ultimaVersion(deps.db, usuario, id);
}

/** Uno por vez sobre cada surco, hasta el fin de la transacción. Se toma antes de auditar. */
const candadoDelSurco = (trx: Trx, id: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`trafico.surco/${id}`}, 0))`.execute(trx);

/**
 * Los días, después de `desde`, en los que la red ya tiene cargado que algo cambia en los km del recorrido. El puerto no los
 * lista: contesta cómo está un día, con el principio y el fin de lo que rige. Se miran el primer día, los que le siguen, el
 * último posible y, por cada cambio que aparece, el día anterior y el mismo, hasta que no aparece ninguno nuevo. En los días
 * seguidos se compara además cada uno con el anterior: así se ve lo que cambia aunque nada diga su fecha.
 *
 * Se escapa lo que no rige ninguno de esos días: un tramo, una velocidad o una precaución que empieza y termina más allá de
 * `DIAS_SEGUIDOS`, entre dos tiempos sin nada cargado en esos km.
 */
async function cambiosYaCargados(red: LectorDeLaRed, puntos: readonly Punto[], desde: FechaCivil) {
  const cambios = new Set<FechaCivil>();
  for (const ramal of ramalesDe(puntos)) {
    const vistos = new Set<FechaCivil>();
    const porVer = [desde, ULTIMO_DIA];
    const anotar = (dias: FechaCivil[]) => {
      for (const dia of dias) {
        cambios.add(dia);
        porVer.push(sumarDias(dia, -1), dia);
      }
    };
    let ayer = await red.velocidades(ramal, desde);
    for (let i = 1; i < DIAS_SEGUIDOS; i++) {
      const dia = sumarDias(desde, i);
      const hoy = await red.velocidades(ramal, dia);
      anotar(cambiosDeLaRed(hoy, [], desde));
      if (dia <= ULTIMO_DIA && cambiaLaVia(ayer, hoy)) anotar([dia]);
      ayer = hoy;
    }
    for (let dia = porVer.pop(); dia !== undefined; dia = porVer.pop()) {
      if (vistos.has(dia)) continue;
      vistos.add(dia);
      anotar(cambiosDeLaRed(await red.velocidades(ramal, dia), await red.tramos(ramal, dia), desde));
    }
  }
  return cambios;
}

/** Lo que se le pregunta a la red sobre los km del recorrido, cada cosa una sola vez. */
type LectorDeLaRed = ReturnType<typeof lectorDeLaRed>;
type TramoDeLaRed = Extract<UbicacionEnLaRed, { dentro: true }>["tramo"];
function lectorDeLaRed(red: ConsultasDeRed, trx: Trx, puntos: readonly Punto[]) {
  const leidas = new Map<string, LecturaDeVia>();
  const conocidos: TramoDeLaRed[] = [];
  async function velocidades(ramal: string, fecha: FechaCivil): Promise<LecturaDeVia> {
    const clave = `${ramal}/${fecha}`;
    const ya = leidas.get(clave);
    if (ya) return ya;
    const km = puntos.filter((p) => p.ramal === ramal).map((p) => p.km);
    const pedido = { ramal, fecha, kmDesde: Math.min(...km), kmHasta: Math.max(...km) };
    const lectura = await red.velocidadesDeTramo?.(trx, pedido);
    if (!lectura) throw sinLecturaDeLaRed();
    leidas.set(clave, lectura);
    return lectura;
  }
  /**
   * Todos los tramos de la concesión que el recorrido atraviesa ese día, con su vigencia, tenga o no un punto en cada uno;
   * ninguno si el ramal no tiene. Los km salen de las velocidades. Un tramo que ya se leyó no se vuelve a preguntar.
   */
  async function tramos(ramal: string, fecha: FechaCivil): Promise<TramoDeLaRed[]> {
    const { segmentos } = await velocidades(ramal, fecha);
    const rigen = conocidos.filter(
      (t) => t.ramal === ramal && t.vigenteDesde <= fecha && (t.vigenteHasta === null || fecha < t.vigenteHasta),
    );
    const vistos: { kmDesde: number; kmHasta: number }[] = [...rigen];
    for (let km = primerosSinTramo(segmentos, vistos); km; km = primerosSinTramo(segmentos, vistos)) {
      // En el medio, que es de un solo tramo: un extremo puede ser de dos.
      const donde = await red.tramo(trx, { ramal, km: (km.kmDesde + km.kmHasta) / 2, fecha });
      if (donde.dentro) {
        rigen.push(donde.tramo);
        conocidos.push(donde.tramo);
        vistos.push(donde.tramo);
      }
      // Si lo que contestó no toca esos km, no se vuelve a preguntar por ellos.
      const quedan = primerosSinTramo([km], vistos);
      if (quedan?.kmDesde === km.kmDesde && quedan.kmHasta === km.kmHasta) vistos.push(km);
    }
    return rigen;
  }
  return { velocidades, tramos };
}

/**
 * Compara el recorrido con la velocidad de cada tramo (REQ-RED-010) y devuelve los km sin velocidad, que tienen que estar
 * aceptados. Una versión rige sin fin, así que se mide el primer día que circula el tren y también el primero después de cada
 * cambio que la red ya tiene cargado. Lee todo en una sola foto.
 */
async function medir(
  deps: DependenciasDeTrafico,
  linea: string,
  horario: Pick<Horario, "vigenteDesde" | "dias" | "puntos">,
  aceptados: "todos" | readonly KmSinVelocidad[],
): Promise<KmSinVelocidad[]> {
  const { puntos, dias } = horario;
  if (puntos.length === 0) return [];
  const { consultasDeRed } = deps;
  if (!consultasDeRed?.velocidadesDeTramo) throw sinLecturaDeLaRed();
  const primerDia = primerDiaQueCircula(horario);
  const desdeUnDia = (vigenteDesde: FechaCivil) => primerDiaQueCircula({ vigenteDesde, dias });
  /** El día en que deja de cumplir, si no es el primero de su vigencia. */
  const desdeCuando = (dia: FechaCivil) => (dia === horario.vigenteDesde ? null : dia);
  const mediciones = await deps.db
    .transaction()
    .setIsolationLevel("repeatable read")
    .setAccessMode("read only")
    .execute(async (trx) => {
      const red = lectorDeLaRed(consultasDeRed, trx, puntos);
      const medirElDia = async (dia: FechaCivil) => {
        const lecturas: LecturaDeVia[] = [];
        for (const { ramal, fecha } of lecturasDe(puntos, dia)) lecturas.push(await red.velocidades(ramal, fecha));
        const medicion = medirRecorrido(puntos, dia, lecturas, desdeUnDia(sumarDias(dia, 1)));
        exigirQueRespeteLaVia(medicion, desdeCuando(dia));
        return { dia, ...medicion };
      };
      const lineaDelRamal = new Map<string, string | null>();
      for (const { ramal, fecha } of lecturasDe(puntos, primerDia)) {
        if (!lineaDelRamal.has(ramal)) lineaDelRamal.set(ramal, (await red.tramos(ramal, fecha))[0]?.linea ?? null);
      }
      exigirRamalesDeLaLinea(linea, puntos, lineaDelRamal);
      // Si el primer día ya no cumple, no hace falta mirar los que siguen.
      const medidas = [await medirElDia(primerDia)];
      const cambios = await cambiosYaCargados(red, puntos, primerDia);
      for (const dia of salidasDespuesDe(cambios, puntos, primerDia, desdeUnDia)) medidas.push(await medirElDia(dia));
      return medidas;
    });
  if (aceptados !== "todos") {
    const vistos = [...aceptados];
    const faltan = mediciones.flatMap(({ dia, kmSinVelocidad }) => {
      const nuevos = sinAceptar(kmSinVelocidad, vistos);
      vistos.push(...nuevos);
      return nuevos.map((k) => ({ ...k, desde: desdeCuando(dia) }));
    });
    exigirVelocidadEnTodo(faltan);
  }
  return juntarSinVelocidad(mediciones);
}

type Alcance = Pick<Fila, "empresa_id" | "operador_empresa_id" | "linea" | "tipo">;

/** Guarda la versión con sus puntos y la lee como quedó. */
async function guardarVersion(
  trx: Trx,
  usuario: Usuario,
  ahora: Date,
  surcoId: string,
  { empresa_id, operador_empresa_id, linea, tipo }: Alcance,
  datos: { version: number; ramales: string[]; horario: Horario; kmSinVelocidad: KmSinVelocidad[] },
): Promise<Fila> {
  const { version, ramales, horario, kmSinVelocidad } = datos;
  const alcance = { empresa_id, operador_empresa_id, linea };
  const id = nuevoId("vsu");
  await trx
    .insertInto("trafico.versiones_de_surco")
    .values({
      id,
      surco_id: surcoId,
      ...alcance,
      tipo,
      version,
      ramales,
      vigente_desde: horario.vigenteDesde,
      dias: horario.dias.length === 0 ? null : horario.dias,
      cantidad_de_puntos: horario.puntos.length,
      km_sin_velocidad: JSON.stringify(kmSinVelocidad),
      registrada_por: actorDe(usuario),
      registrada_en: ahora,
    })
    .execute();
  if (horario.puntos.length > 0) {
    await trx
      .insertInto("trafico.puntos_de_surco")
      .values(
        horario.puntos.map(({ ramal, km, llega, sale }, i) => ({
          version_id: id,
          ...alcance,
          orden: i + 1,
          ramal,
          km,
          llega_minuto: llega,
          sale_minuto: sale,
        })),
      )
      .execute();
  }
  return consultaDeVersiones(trx).where("v.id", "=", id).executeTakeFirstOrThrow();
}

/** Sin los textos escritos ni las personas: se leen por la ruta. Lo demás habla de un solo tren. */
const publicado = (f: Fila): DatosSurcoAprobado => ({
  surcoId: f.id,
  versionId: f.version_id,
  empresaId: f.empresa_id,
  operadorEmpresaId: f.operador_empresa_id,
  linea: f.linea,
  ramales: f.ramales,
  tren: f.tren,
  tipo: f.tipo,
  version: f.version,
  vigenteDesde: f.vigente_desde,
  circula: f.dias !== null,
});

async function registrar(
  trx: Trx,
  usuario: Usuario,
  fila: Fila,
  cambio: { accion: "crear" | "versionar" | "aprobar"; antes: unknown; despues: unknown },
): Promise<void> {
  await auditar<TablasDeTrafico>(trx, { actor: actorDe(usuario), recurso: `trafico.surco/${fila.id}`, ...cambio });
  if (cambio.accion === "aprobar") {
    await publicar(trx, { ...EVENTOS_DE_TRAFICO.surcoAprobado, datos: publicado(fila) });
    return;
  }
  const { dias, recorrido, faltaAprobacion } = versionDe(fila);
  const datos: DatosSurcoVersionado = { ...publicado(fila), dias, recorrido, faltaAprobacion };
  await publicar(trx, { ...EVENTOS_DE_TRAFICO.surcoVersionado, datos });
}

const hoyDe = (deps: DependenciasDeTrafico): FechaCivil => fechaCivilAR(ahoraDe(deps));

/** Da de alta el surco de un tren con su primera versión. La empresa es la del usuario autenticado. */
export async function crearSurco(deps: DependenciasDeTrafico, usuario: Usuario, entrada: NuevoSurco): Promise<Surco> {
  exigirPermisoDePlanificar(deps, usuario, entrada);
  exigirQueCircule(entrada);
  const horario = validarHorario(entrada, hoyDe(deps));
  const kmSinVelocidad = await medir(deps, entrada.linea, horario, entrada.aceptaKmSinVelocidad ? "todos" : []);
  const id = nuevoId("sur");
  const alcance: Alcance = {
    empresa_id: usuario.empresa,
    operador_empresa_id: entrada.operadorEmpresaId,
    linea: entrada.linea,
    tipo: entrada.tipo,
  };
  const guardar = enTransaccion(deps.db, async (trx) => {
    const ahora = ahoraDe(deps);
    exigirVigenciaPorEmpezar(horario.vigenteDesde, fechaCivilAR(ahora));
    await trx
      .insertInto("trafico.surcos")
      .values({ id, ...alcance, tren: numeroDelTren(entrada.tren), creado_por: actorDe(usuario), creado_en: ahora })
      .execute();
    const fila = await guardarVersion(trx, usuario, ahora, id, alcance, {
      version: 1,
      ramales: ramalesDe(horario.puntos),
      horario,
      kmSinVelocidad,
    });
    const version = versionDe(fila);
    await registrar(trx, usuario, fila, { accion: "crear", antes: null, despues: { ...surcoDe(fila), version } });
    return { ...surcoDe(fila), versiones: [version] };
  });
  return conflictoSiDuplicado(
    guardar,
    "Ese operador ya tiene el surco de ese tren en la línea: un horario nuevo se carga como otra versión",
  );
}

/** Cambia el horario, el recorrido o los días de un surco, o lo saca de circulación, desde un día que todavía no empezó. */
export async function versionarSurco(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
  entrada: NuevaVersionDeSurco,
): Promise<Surco> {
  const vista = await ultimaVersion(deps.db, usuario, id);
  const horario = validarHorario(entrada, hoyDe(deps));
  // El lugar nuevo también tiene que estar en el alcance.
  const ramales = ramalesDe(horario.puntos);
  exigirRamales(usuario, { id, empresa: vista.empresa_id, linea: vista.linea }, ramales);
  if (vista.version !== entrada.version) throw versionCambiada();
  const kmSinVelocidad = await medir(deps, vista.linea, horario, entrada.aceptaKmSinVelocidad ? "todos" : []);
  await enTransaccion(deps.db, async (trx) => {
    await candadoDelSurco(trx, id);
    const anterior = await ultimaVersion(trx, usuario, id);
    if (anterior.version !== entrada.version) throw versionCambiada();
    const ahora = ahoraDe(deps);
    exigirVigenciaPorEmpezar(horario.vigenteDesde, fechaCivilAR(ahora));
    const fila = await guardarVersion(trx, usuario, ahora, id, anterior, {
      version: anterior.version + 1,
      ramales: ramales.length === 0 ? anterior.ramales : ramales,
      horario,
      kmSinVelocidad,
    });
    await registrar(trx, usuario, fila, {
      accion: "versionar",
      antes: versionDe(anterior),
      despues: versionDe(fila),
    });
  });
  return leerSurco(deps, usuario, id);
}

/**
 * Registra el acto de la autoridad concedente que aprueba la última versión de un horario de pasajeros: recién ahí rige. Se
 * vuelve a medir contra la red, que pudo cambiar mientras se tramitaba.
 */
export async function aprobarSurco(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
  entrada: NuevaAprobacion,
): Promise<Surco> {
  const revisar = (fila: Fila, hoy: FechaCivil) => {
    exigirQueSeApruebe(
      {
        numero: fila.version,
        tipo: fila.tipo,
        aprobada: fila.fecha_del_acto !== null,
        vigenteDesde: fila.vigente_desde,
      },
      entrada.version,
      hoy,
    );
    // Un número que todavía no existe.
    if (fila.version !== entrada.version) throw versionCambiada();
  };
  const vista = await ultimaVersion(deps.db, usuario, id);
  revisar(vista, hoyDe(deps));
  const { acto, fechaDelActo, acuerdoConElPrestador } = validarAprobacion(entrada, hoyDe(deps));
  await medir(
    deps,
    vista.linea,
    { vigenteDesde: vista.vigente_desde, dias: vista.dias ?? [], puntos: vista.puntos },
    vista.km_sin_velocidad,
  );
  await enTransaccion(deps.db, async (trx) => {
    await candadoDelSurco(trx, id);
    const ahora = ahoraDe(deps);
    const antes = await ultimaVersion(trx, usuario, id);
    revisar(antes, fechaCivilAR(ahora));
    await trx
      .insertInto("trafico.aprobaciones_de_surco")
      .values({
        version_id: antes.version_id,
        empresa_id: antes.empresa_id,
        operador_empresa_id: antes.operador_empresa_id,
        linea: antes.linea,
        tipo: antes.tipo,
        acto,
        fecha_del_acto: fechaDelActo,
        acuerdo_con_el_prestador: acuerdoConElPrestador,
        registrada_por: actorDe(usuario),
        registrada_en: ahora,
      })
      .execute();
    const fila = await consultaDeVersiones(trx).where("v.id", "=", antes.version_id).executeTakeFirstOrThrow();
    await registrar(trx, usuario, fila, { accion: "aprobar", antes: versionDe(antes), despues: versionDe(fila) });
  });
  return leerSurco(deps, usuario, id);
}
