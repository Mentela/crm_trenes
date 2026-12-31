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
import { noEncontrado, nuevoId } from "@crm/nucleo";
import { type FechaCivil, fechaCivilAR } from "@crm/plazos";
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
  type KmSinVelocidad,
  type LecturaDeVia,
  lecturasDe,
  medirRecorrido,
  type Punto,
  sinAceptar,
} from "../dominio/recorrido.ts";
import {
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
const DETALLE = "Los surcos los planifica solo la concesionaria de la línea";

/**
 * Contrato 7.2.10.2: un operador ve solo los surcos de los trenes que corre su empresa. Un subcontratista también: el diagrama
 * de los demás no le hace falta para su trabajo.
 */
const soloVeLosSuyos = (usuario: Usuario) => tieneRol(usuario, "operador") || tieneRol(usuario, "subcontratista");
/** Contra qué empresa se mira su alcance. */
const empresaDelAlcance = (usuario: Usuario) => (soloVeLosSuyos(usuario) ? "operador_empresa_id" : "empresa_id");

/** Todo sale de una sola consulta: los puntos, el acto y la vigencia son de la misma foto de la base. */
const consultaDeVersiones = (db: Db | Trx) =>
  db
    .selectFrom("trafico.versiones_de_surco as v")
    .innerJoin("trafico.surcos as s", "s.id", "v.surco_id")
    .leftJoin("trafico.aprobaciones_de_surco as a", "a.version_id", "v.id")
    .leftJoin("trafico.vigencias_de_surco as g", "g.version_id", "v.id")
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
      sql<string | null>`g.desde::text`.as("rige_desde"),
      sql<string | null>`g.hasta::text`.as("rige_hasta"),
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
  rige: f.rige_desde === null ? null : { desde: f.rige_desde, hasta: f.rige_hasta },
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
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  filtro: Paginado,
  elegir: (consulta: ReturnType<typeof consultaDeVersiones>) => ReturnType<typeof consultaDeVersiones>,
): Promise<{ surcos: SurcoConVersion[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  const visibles = versionesVisibles(usuario);
  let consulta = elegir(consultaDeVersiones(deps.db).where(visibles("v")))
    .orderBy("s.orden", "desc")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("v.linea", "=", filtro.linea);
  if (filtro.despuesDe) {
    const { despuesDe } = filtro;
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

/** Los surcos que el usuario puede ver, cada uno con su última versión, rija o no todavía. */
export function listarSurcos(deps: DependenciasDeTrafico, usuario: Usuario, filtro: FiltroDeSurcos = {}) {
  const visibles = versionesVisibles(usuario);
  return paginaDe(deps, usuario, filtro, (consulta) => {
    const ultimas = consulta.where("v.version", "=", (eb) =>
      eb
        .selectFrom("trafico.versiones_de_surco as w")
        .select((e) => e.fn.max("w.version").as("ultima"))
        .whereRef("w.surco_id", "=", "v.surco_id")
        .where(visibles("w")),
    );
    return filtro.sinAprobar ? ultimas.where("v.tipo", "=", "pasajeros").where("a.version_id", "is", null) : ultimas;
  });
}

/** El diagrama de un día: la versión que rige ese día de cada tren que circula ese día de la semana. */
export async function leerDiagrama(deps: DependenciasDeTrafico, usuario: Usuario, filtro: FiltroDelDiagrama = {}) {
  const fecha = fechaDelDiagrama(filtro.fecha, fechaCivilAR(ahoraDe(deps)));
  const pagina = await paginaDe(deps, usuario, filtro, (consulta) =>
    consulta
      .where(sql<boolean>`g.desde <= ${fecha}::date and (g.hasta is null or g.hasta >= ${fecha}::date)`)
      .where(sql<boolean>`extract(isodow from ${fecha}::date)::smallint = any(v.dias)`),
  );
  return { fecha, ...pagina };
}

/** Un surco con las versiones que el usuario puede ver, la última primero. */
export async function leerSurco(deps: DependenciasDeTrafico, usuario: Usuario, id: string): Promise<Surco> {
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
 * Compara el recorrido con la velocidad vigente de cada tramo (REQ-RED-010) y devuelve los km sin velocidad, que tienen que
 * estar aceptados. Lee la red en una sola foto, con lo que rige el primer día que circula el tren.
 */
async function medir(
  deps: DependenciasDeTrafico,
  linea: string,
  horario: Pick<Horario, "vigenteDesde" | "dias" | "puntos">,
  aceptados: "todos" | readonly KmSinVelocidad[],
): Promise<KmSinVelocidad[]> {
  const { puntos } = horario;
  if (puntos.length === 0) return [];
  const { consultasDeRed: red } = deps;
  if (!red?.velocidadesDeTramo) throw sinLecturaDeLaRed();
  const primerDia = primerDiaQueCircula(horario);
  const lineaDelRamal = new Map<string, string | null>();
  const lecturas: LecturaDeVia[] = [];
  await deps.db
    .transaction()
    .setIsolationLevel("repeatable read")
    .setAccessMode("read only")
    .execute(async (trx) => {
      for (const pedido of lecturasDe(puntos, primerDia)) {
        const { ramal, fecha } = pedido;
        if (!lineaDelRamal.has(ramal)) {
          const km = (puntos.find((p) => p.ramal === ramal) as Punto).km;
          const donde = await red.tramo(trx, { ramal, km, fecha });
          lineaDelRamal.set(ramal, donde.dentro ? donde.tramo.linea : null);
        }
        const lectura = await red.velocidadesDeTramo?.(trx, pedido);
        if (lectura) lecturas.push(lectura);
      }
    });
  exigirRamalesDeLaLinea(linea, puntos, lineaDelRamal);
  const medicion = medirRecorrido(puntos, primerDia, lecturas);
  exigirQueRespeteLaVia(medicion);
  if (aceptados !== "todos") exigirVelocidadEnTodo(sinAceptar(medicion.kmSinVelocidad, aceptados));
  return medicion.kmSinVelocidad;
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
  // Una primera versión que no circula no planifica nada.
  const horario = validarHorario({ ...entrada, circula: true }, hoyDe(deps));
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
      { tipo: fila.tipo, aprobada: fila.fecha_del_acto !== null, vigenteDesde: fila.vigente_desde },
      hoy,
    );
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
