// Contenido del parte diario de novedades y del registro semestral de accidentes e incidencias (T1-36; REQ-SUC-018 y
// REQ-SUC-014; SO-PE-001 V.1.5, V.1.12 y formulario /01; técnico 8.4.1; contrato 7.6.5.1). Son lecturas: no auditan ni
// publican. La emisión con plantilla y el envío con constancia (T1-72) están en `documentosALaCnrt.ts`, que lee con esto.
//
// Solo entran los sucesos que el usuario puede ver: el alcance (empresa, línea y ramal; contrato 7.2.10.2) va en la
// consulta con `filtroDeAlcance`, así un usuario de otra empresa o un subcontratista de otro ramal no ve sucesos ajenos
// en el contenido. La fila de un suceso se pide por su id y pasa por `exigir` sobre el suceso (404 si no lo ve). Solo
// cuenta lo que pasó hasta el corte (`dominio/parteYRegistro.ts`): el mismo día o el mismo corte dan el mismo contenido.
import { createHash } from "node:crypto";
import { sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, esIdDe } from "@crm/nucleo";
import { type FechaCivil, fechaCivilAR, finDelDiaAR, inicioDelDiaAR, validarFecha } from "@crm/plazos";
import type { Marcas } from "../dominio/catalogos.ts";
import { MARCA_DE_RESERVADO } from "../dominio/exportacion.ts";
import {
  AVISO_DE_REMISION_POR_DEFECTO_DIAS,
  type DatosDelRegistro,
  DIAS_PARA_REMITIR_POR_DEFECTO,
  type FilaDelRegistro,
  type FirmaDelInformeConjunto,
  filaDelRegistro,
  type HitoDelSuceso,
  type MedidaDelRegistro,
  type OpcionesDeRemision,
  type ParteDiario,
  parteDiario,
  relojDeRemision,
  type Semestre,
  type SemestreElegible,
  type SucesoDelParte,
  semestreDe,
  semestreDeLaConcesion,
  semestresHasta,
  seRemiteElParte,
} from "../dominio/parteYRegistro.ts";
import type { FilaParaEmitir } from "../dominio/remisionALaCnrt.ts";
import { ahoraDe, type Concesion, condicionDe, type Db, hoyDe, iso } from "./comun.ts";
import { sucesoAutorizado } from "./delSuceso.ts";
import { reservadosPara } from "./reservasAMano.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";

/** Lo que va al parte y al registro: los accidentes y las incidencias, nunca lo del SGSO (REQ-SUC-002). */
const REGISTROS = ["accidentes", "incidencias"] as const;

/**
 * Sucesos de una página del parte diario: con más, el parte se pide por páginas (`siguiente`), nunca se rechaza (un
 * día con muchos sucesos abiertos no puede dejar a la concesión sin parte; SO-PE-001 V.1.12).
 */
export const SUCESOS_POR_PAGINA_DEL_PARTE = 1000;
/** Un registro con más sucesos que esto se pide por línea: la respuesta tiene que caber en una página. */
export const SUCESOS_MAXIMOS_DEL_REGISTRO = 5000;

/** Días para remitir el registro y anticipación del aviso, de la configuración de la concesión. */
export const opcionesDeRemision = (concesion: Concesion): OpcionesDeRemision => ({
  diasParaRemitir: concesion.registroSemestral?.diasParaRemitir ?? DIAS_PARA_REMITIR_POR_DEFECTO,
  avisoDiasAntes: concesion.registroSemestral?.avisoDiasAntes ?? AVISO_DE_REMISION_POR_DEFECTO_DIAS,
});

export const invalido = (codigo: string, titulo: string, campo: string, mensaje: string, estado = 422) =>
  new ErrorDeDominio({ codigo, titulo, estado, errores: [{ campo, mensaje }] });

const demasiados = (maximo: number) =>
  invalido(
    "demasiados-sucesos",
    "El contenido tiene demasiados sucesos",
    "linea",
    `Hay más de ${maximo} sucesos: pedilo por línea`,
  );

// --- Lectura de los sucesos ----------------------------------------------------------------------------------------

type FilaDeSuceso = {
  id: string;
  empresa_id: string;
  numero: string;
  linea: string;
  ramal: string;
  km: string;
  hora_suceso: Date;
  clase: SucesoDelParte["clase"];
  categoria: SucesoDelParte["categoria"];
  subtipo: string | null;
  gravedad: SucesoDelParte["gravedad"];
  registro: DatosDelRegistro["suceso"]["registro"];
  interrumpe: boolean;
  con_terceros: boolean;
  victimas_fatales: number;
  heridos_graves: number;
  heridos_leves: number;
  danos_via_m: string | null;
  incendio: boolean;
  derrame: boolean;
  dano_ambiental: boolean;
  inicio_trabajos: Date | null;
  normalizado_en: Date | null;
  cerrado_en: Date | null;
};

const consultaDeSucesos = (db: Db) =>
  db
    .selectFrom("sucesos.sucesos as s")
    .select([
      "s.id",
      "s.empresa_id",
      "s.numero",
      "s.linea",
      "s.ramal",
      "s.km",
      "s.hora_suceso",
      "s.clase",
      "s.categoria",
      "s.subtipo",
      "s.gravedad",
      "s.registro",
      "s.interrumpe",
      "s.con_terceros",
      "s.victimas_fatales",
      "s.heridos_graves",
      "s.heridos_leves",
      "s.danos_via_m",
      "s.incendio",
      "s.derrame",
      "s.dano_ambiental",
      "s.inicio_trabajos",
      "s.normalizado_en",
      "s.cerrado_en",
    ])
    .where("s.registro", "in", REGISTROS);

const fecha = (valor: Date | string) => new Date(valor);
const fechaOpcional = (valor: Date | string | null) => (valor === null ? null : new Date(valor));

const delParte = (f: FilaDeSuceso): SucesoDelParte => ({
  id: f.id,
  numero: f.numero,
  linea: f.linea,
  ramal: f.ramal,
  km: Number(f.km),
  horaSuceso: fecha(f.hora_suceso),
  clase: f.clase,
  categoria: f.categoria,
  subtipo: f.subtipo,
  gravedad: f.gravedad,
  interrumpe: f.interrumpe,
  victimas: { fatales: f.victimas_fatales, heridosGraves: f.heridos_graves, heridosLeves: f.heridos_leves },
  inicioTrabajos: fechaOpcional(f.inicio_trabajos),
  normalizadoEn: fechaOpcional(f.normalizado_en),
  cerradoEn: fechaOpcional(f.cerrado_en),
});

// --- Parte diario (REQ-SUC-018) ------------------------------------------------------------------------------------

export type PedidoDeParte = { dia: string; linea?: string; despuesDe?: string };
export type ContenidoDelParte = ParteDiario & {
  /** Falso antes de la toma de posesión: ese día no tiene parte que remitir y la emisión lo rechaza. */
  seRemite: boolean;
  filtro: { linea: string | null };
  /** Cursor de la página siguiente del mismo parte (el mismo día y el mismo corte), o null si es la última. */
  siguiente: string | null;
};

/**
 * El último suceso de una página, en el orden del parte: su hora, su número y su id. La hora va como texto UTC con
 * microsegundos, que es lo que guarda la base: un `Date` la corta al milisegundo y la página siguiente repetiría sucesos.
 */
type CotaDelParte = { hora: string; numero: string; id: string };

/** La hora del suceso con la precisión de la base, sin depender de la zona horaria de la conexión. */
const HORA_DE_LA_COTA = sql<string>`to_char(s.hora_suceso at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** Un instante UTC que existe, con esa cantidad de decimales: otra cadena podría no ser un `timestamptz` para la base. */
function esInstante(texto: string, decimales: 3 | 6): boolean {
  const partes = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3})(\d*)Z$/.exec(texto);
  // La base no tiene año 0. Rearmarlo descarta los que `Date` corre (31 de febrero, hora 24).
  if (!partes || partes[2]?.length !== decimales - 3 || texto.startsWith("0000")) return false;
  const instante = new Date(`${partes[1]}Z`);
  return !Number.isNaN(instante.getTime()) && instante.toISOString() === `${partes[1]}Z`;
}

/** El número del suceso admite hasta 40 caracteres (`0002-suceso.sql`) y la base no guarda el carácter nulo. */
const esNumeroDeSuceso = (texto: string) => texto !== "" && [...texto].length <= 40 && !texto.includes("\0");

/**
 * El cursor del parte lleva el corte de la primera página y la cota de la anterior. Con el corte, las páginas siguientes
 * del parte de hoy miran hasta el mismo instante, así unidas son un solo parte aunque después se cargue otro suceso.
 * Con la cota, el servidor no lee la fila del último suceso: que exista, que el usuario la vea o que le cambien la hora
 * no mueve la página (T1-349). Por eso no se firma: uno armado a mano solo elige desde dónde sigue lo que el usuario
 * ya puede ver (contrato 7.2.10.2). El número va último porque es el único campo de texto libre.
 */
const cursorDelParte = (corte: Date, cota: CotaDelParte) =>
  Buffer.from([corte.toISOString(), cota.hora, cota.id, cota.numero].join("|")).toString("base64url");

/** El corte y la cota de un cursor; 400 si no tiene la forma de los que da el parte de ese día. */
function leerCursorDelParte(cursor: string, dia: string, ahora: Date): { corte: Date; cota: CotaDelParte } {
  const [instante = "", hora = "", id = "", ...resto] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  const corte = new Date(instante);
  const cota = { hora, id, numero: resto.join("|") };
  const valido =
    esInstante(instante, 3) &&
    esInstante(hora, 6) &&
    esIdDe("suc", id) &&
    esNumeroDeSuceso(cota.numero) &&
    // Rearmarlo descarta lo que `Buffer` ignora al decodificar (un signo de más).
    cursorDelParte(corte, cota) === cursor &&
    // De este día y ya pasado: un cursor de otro día no es de este parte.
    corte.getTime() >= inicioDelDiaAR(dia).getTime() &&
    corte.getTime() <= finDelDiaAR(dia).getTime() &&
    corte.getTime() <= ahora.getTime();
  if (!valido) {
    throw new ErrorDeDominio({
      codigo: "cursor-invalido",
      titulo: "Cursor inválido",
      estado: 400,
      errores: [{ campo: "despuesDe", mensaje: "Usá el `siguiente` de la página anterior del parte del mismo día" }],
    });
  }
  return { corte, cota };
}

export function diaDelParte(deps: DependenciasDeSucesos, dia: string) {
  try {
    validarFecha(dia, "dia");
  } catch {
    throw invalido("dia-invalido", "Día inválido", "dia", "No es una fecha AAAA-MM-DD válida");
  }
  if (dia > hoyDe(deps)) {
    throw invalido("dia-futuro", "El día es posterior a hoy", "dia", "El parte se arma de un día que ya empezó");
  }
  return dia;
}

/** Los hitos del expediente, la investigación y las medidas que caen en el día, de los sucesos del parte. */
async function hitosDelDia(db: Db, ids: string[], desde: Date, hasta: Date): Promise<HitoDelSuceso[]> {
  if (ids.length === 0) return [];
  const { rows } = await sql<{ suceso_id: string; tipo: HitoDelSuceso["tipo"]; en: Date }>`
    select suceso_id, 'expediente_presentado' as tipo, presentado_en as en from sucesos.expedientes_del_suceso
      where suceso_id = any(${ids}) and presentado_en between ${desde} and ${hasta}
    union all
    select suceso_id, 'informe_firmado', firmado_en from sucesos.informes_de_investigacion
      where suceso_id = any(${ids}) and firmado_en between ${desde} and ${hasta}
    union all
    select suceso_id, 'medida_cumplida', cumplida_en from sucesos.medidas_del_suceso
      where suceso_id = any(${ids}) and cumplida_en between ${desde} and ${hasta}
    union all
    select suceso_id, 'medida_verificada', verificada_en from sucesos.medidas_del_suceso
      where suceso_id = any(${ids}) and verificada_en between ${desde} and ${hasta}`.execute(db);
  return rows.map((r) => ({ sucesoId: r.suceso_id, tipo: r.tipo, en: fecha(r.en) }));
}

/** El número en orden binario, como lo compara el dominio (`porHora`): así el orden de la consulta es el del parte. */
const NUMERO_EN_ORDEN = sql`s.numero collate "C"`;

/** Los sucesos del parte que el usuario puede ver, en su orden: hasta el corte y sin cerrar al empezar el día. */
function sucesosDelParte(db: Db, usuario: Usuario, pedido: { inicio: Date; corte: Date; linea?: string | undefined }) {
  const consulta = consultaDeSucesos(db)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .where("s.hora_suceso", "<=", pedido.corte)
    .where((eb) => eb.or([eb("s.cerrado_en", "is", null), eb("s.cerrado_en", ">=", pedido.inicio)]))
    .orderBy("s.hora_suceso")
    .orderBy(NUMERO_EN_ORDEN)
    .orderBy("s.id");
  return pedido.linea ? consulta.where("s.linea", "=", pedido.linea) : consulta;
}

/**
 * El parte entero de la línea para emitirlo (T1-72; REQ-SUC-018): sin páginas ni tope, con lo que estaba cargado hasta
 * `cargadoHasta`, sea cual sea la empresa que lo cargó (contrato 24: incompleto cuenta como no presentado). `db` es la foto
 * de la que se lee todo el documento y `empresaDe`, la que cargó cada suceso. El día tiene que haber terminado.
 */
export async function parteParaEmitir(
  db: Db,
  usuario: Usuario,
  pedido: { dia: FechaCivil; linea: string; cargadoHasta: Date },
): Promise<{ parte: ParteDiario; empresaDe: Map<string, string> }> {
  const { dia } = pedido;
  const [inicio, corte] = [inicioDelDiaAR(dia), finDelDiaAR(dia)];
  const filas: FilaDeSuceso[] = await sucesosDelParte(db, usuario, { inicio, corte, linea: pedido.linea })
    .where("s.registrado_en", "<=", pedido.cargadoHasta)
    .execute();
  const hitos = await hitosDelDia(
    db,
    filas.map((f) => f.id),
    inicio,
    corte,
  );
  return {
    parte: parteDiario({ dia, ahora: corte, sucesos: filas.map(delParte), hitos }),
    empresaDe: new Map(filas.map((f) => [f.id, f.empresa_id])),
  };
}

/**
 * El contenido del parte del día (REQ-SUC-018): los sucesos del día, los anteriores todavía abiertos, sus
 * ampliaciones y los cortes de vía vigentes, entre los que el usuario puede ver. Un día futuro responde 422. Va por
 * páginas de `SUCESOS_POR_PAGINA_DEL_PARTE` sucesos, en el orden del parte (hora y número): cada página trae las
 * novedades, ampliaciones y cortes de sus sucesos, y unidas son el parte entero.
 */
export async function contenidoDelParte(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  pedido: PedidoDeParte,
): Promise<ContenidoDelParte> {
  const dia = diaDelParte(deps, pedido.dia);
  const ahora = ahoraDe(deps);
  const cursor = pedido.despuesDe ? leerCursorDelParte(pedido.despuesDe, dia, ahora) : null;
  const inicio = inicioDelDiaAR(dia);
  const finDelDia = finDelDiaAR(dia);
  const corte = cursor ? cursor.corte : ahora.getTime() < finDelDia.getTime() ? ahora : finDelDia;
  const porPagina = deps.limitesDeLectura?.sucesosPorPaginaDelParte ?? SUCESOS_POR_PAGINA_DEL_PARTE;
  let consulta = sucesosDelParte(deps.db, usuario, { inicio, corte, linea: pedido.linea })
    .select(HORA_DE_LA_COTA.as("hora_de_la_cota"))
    .limit(porPagina + 1);
  if (cursor) {
    const { cota } = cursor;
    consulta = consulta
      .where(
        sql<boolean>`(s.hora_suceso, ${NUMERO_EN_ORDEN}, s.id) > (${cota.hora}::timestamptz, ${cota.numero}::text, ${cota.id}::text)`,
      )
      // El último de la página anterior ya salió: si entre medio le corrigen la hora a una posterior, no vuelve a salir.
      .where("s.id", "<>", cota.id);
  }
  const filas: (FilaDeSuceso & { hora_de_la_cota: string })[] = await consulta.execute();
  const pagina = filas.slice(0, porPagina);
  const sucesos = pagina.map(delParte);
  const hitos = await hitosDelDia(
    deps.db,
    sucesos.map((s) => s.id),
    inicio,
    corte,
  );
  const ultimo = pagina.at(-1);
  return {
    ...parteDiario({ dia, ahora: corte, sucesos, hitos }),
    seRemite: seRemiteElParte(deps.concesion.tomaDePosesion, dia),
    filtro: { linea: pedido.linea ?? null },
    siguiente:
      filas.length > porPagina && ultimo
        ? cursorDelParte(corte, { hora: ultimo.hora_de_la_cota, numero: ultimo.numero, id: ultimo.id })
        : null,
  };
}

// --- Registro semestral (REQ-SUC-014) ------------------------------------------------------------------------------

export type PedidoDeRegistro = { semestre: number; corte: string; linea?: string };

export type ContenidoDelRegistro = {
  semestre: { numero: number; desde: string; hasta: string };
  corte: string;
  filtro: { linea: string | null };
  filas: FilaDelRegistro[];
  /** SHA-256 del semestre, el corte, el filtro y las filas: el mismo corte da la misma huella. */
  huella: string;
  /** Fecha de remisión del semestre (configurable) y desde cuándo avisa; el envío con constancia es de T1-72. */
  remision: { vence: string; avisoDesde: string };
};

export function corteDelRegistro(deps: DependenciasDeSucesos, corte: string): Date {
  const instante = new Date(corte);
  if (Number.isNaN(instante.getTime()) || !/[zZ]|[+-]\d{2}:?\d{2}$/.test(corte)) {
    throw invalido(
      "corte-invalido",
      "Fecha de corte inválida",
      "corte",
      "Tiene que ser una fecha y hora ISO 8601 con zona horaria",
      400,
    );
  }
  // Un corte futuro no se puede fijar: lo que todavía no pasó cambiaría el contenido.
  if (instante.getTime() > ahoraDe(deps).getTime()) {
    throw invalido(
      "corte-futuro",
      "La fecha de corte es posterior a ahora",
      "corte",
      "El corte tiene que haber pasado",
    );
  }
  return instante;
}

/** Normalización, informe, medidas y firmas del informe conjunto de los sucesos, para sus filas. */
async function datosDeLasFilas(
  db: Db,
  filas: FilaDeSuceso[],
): Promise<(DatosDelRegistro & { informeId: string | null })[]> {
  const ids = filas.map((f) => f.id);
  if (ids.length === 0) return [];
  const [normalizaciones, informes, medidas, firmas] = await Promise.all([
    db
      .selectFrom("sucesos.normalizaciones_del_suceso")
      .select(["suceso_id", "normalizado_en", "duracion_minutos"])
      .where("suceso_id", "in", ids)
      .execute(),
    db
      .selectFrom("sucesos.informes_de_investigacion")
      .select(["id", "suceso_id", "causas", "firmado_en"])
      .where("suceso_id", "in", ids)
      .execute(),
    db
      .selectFrom("sucesos.medidas_del_suceso")
      .select(["id", "suceso_id", "origen", "descripcion", "cumplida_en", "verificada_en"])
      .where("suceso_id", "in", ids)
      .where("cumplida_en", "is not", null)
      .execute(),
    db
      .selectFrom("sucesos.documentos_del_suceso as d")
      .innerJoin("sucesos.versiones_de_documento as v", "v.documento_id", "d.id")
      .innerJoin("sucesos.firmas_de_documento as f", "f.version_id", "v.id")
      .select(["d.suceso_id", "d.id as documento_id", "v.numero", "f.firmante", "f.firmado_en"])
      .where("d.suceso_id", "in", ids)
      .where("d.tipo", "=", "informe_conjunto_final")
      .execute(),
  ]);
  const agrupar = <T extends { suceso_id: string }>(lista: T[]) => {
    const mapa = new Map<string, T[]>();
    for (const x of lista) mapa.set(x.suceso_id, [...(mapa.get(x.suceso_id) ?? []), x]);
    return mapa;
  };
  const normalizacionDe = new Map(normalizaciones.map((n) => [n.suceso_id, n]));
  const informeDe = new Map(informes.map((i) => [i.suceso_id, i]));
  const medidasDe = agrupar(medidas);
  const firmasDe = agrupar(firmas);
  return filas.map((f) => {
    const n = normalizacionDe.get(f.id);
    const i = informeDe.get(f.id);
    const marcas: Marcas = { incendio: f.incendio, derrame: f.derrame, danoAmbiental: f.dano_ambiental };
    return {
      suceso: {
        ...delParte(f),
        registro: f.registro,
        conTerceros: f.con_terceros,
        danosViaM: f.danos_via_m === null ? null : Number(f.danos_via_m),
        marcas,
      },
      normalizacion: n ? { normalizadoEn: fecha(n.normalizado_en), duracionMinutos: n.duracion_minutos } : null,
      informeId: i?.id ?? null,
      informe: i ? { causas: i.causas, firmadoEn: fechaOpcional(i.firmado_en) } : null,
      medidas: (medidasDe.get(f.id) ?? []).map(
        (m): MedidaDelRegistro => ({
          id: m.id,
          origen: m.origen,
          descripcion: m.descripcion,
          cumplidaEn: fechaOpcional(m.cumplida_en),
          verificadaEn: fechaOpcional(m.verificada_en),
        }),
      ),
      firmasConjuntas: (firmasDe.get(f.id) ?? []).map(
        (x): FirmaDelInformeConjunto => ({
          documentoId: x.documento_id,
          version: x.numero,
          firmante: x.firmante,
          firmadoEn: fecha(x.firmado_en),
        }),
      ),
    };
  });
}

/**
 * Las filas del registro para leerlo: lo reservado a mano sale «[reservado]» a quien no ve el original (T1-494; Ley 25.326,
 * art. 10). `filasParaEmitir` no pasa por acá: el documento lleva sus propias marcas.
 */
async function filasParaLeer(db: Db, usuario: Usuario, datos: DatosDelRegistro[], corte: Date) {
  const filas = datos.map((d) => filaDelRegistro(d, corte));
  const reservados = await reservadosPara(
    db,
    usuario,
    filas.map((f) => f.sucesoId),
  );
  if (!reservados) return filas;
  return filas.map((f) => ({
    ...f,
    causasPresuntas: f.causasPresuntas?.map((c) => (reservados.causa(f.sucesoId, c) ? MARCA_DE_RESERVADO : c)) ?? null,
    medidasAdoptadas: f.medidasAdoptadas.map((m) =>
      reservados.medida(m.medidaId) ? { ...m, descripcion: MARCA_DE_RESERVADO } : m,
    ),
  }));
}

export function semestrePedido(concesion: Concesion, numero: number): Semestre {
  if (!Number.isInteger(numero) || numero < 1 || numero > 999) {
    throw invalido("semestre-invalido", "Semestre inválido", "semestre", "Es un número de 1 en adelante");
  }
  return semestreDeLaConcesion(concesion.tomaDePosesion, numero);
}

export type SemestresDelRegistro = { hoy: string; semestres: SemestreElegible[] };

/**
 * Los semestres que se pueden consultar en el registro: de la TdP a hoy, el más reciente primero (REQ-SUC-014). No
 * depende del alcance: son fechas de la concesión, no sucesos. La pantalla elige con esto, porque la TdP es de la
 * configuración del servidor.
 */
export function semestresDelRegistro(deps: DependenciasDeSucesos): SemestresDelRegistro {
  const hoy = hoyDe(deps);
  return { hoy, semestres: semestresHasta(deps.concesion.tomaDePosesion, hoy) };
}

/** Los sucesos del semestre que el usuario puede ver, ocurridos y cargados hasta el corte, en el orden del registro. */
function sucesosDelRegistro(
  db: Db,
  usuario: Usuario,
  { semestre, corte, linea }: { semestre: Semestre; corte: Date; linea?: string | undefined },
) {
  const hasta = corte.getTime() < semestre.fin.getTime() ? corte : semestre.fin;
  const consulta = consultaDeSucesos(db)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .where("s.hora_suceso", ">=", semestre.inicio)
    .where("s.hora_suceso", "<=", hasta)
    // Lo registrado después del corte no estaba en el registro a esa fecha: así el mismo corte da el mismo contenido.
    .where("s.registrado_en", "<=", corte)
    .orderBy("s.hora_suceso")
    .orderBy("s.numero")
    .orderBy("s.id");
  return linea ? consulta.where("s.linea", "=", linea) : consulta;
}

/** De a cuántos sucesos se leen los detalles de las filas: la base admite 65.535 parámetros por consulta. */
const SUCESOS_POR_LOTE = 1000;

/**
 * Las filas del registro de la línea para emitirlo (T1-72; REQ-SUC-014): sin tope, leídas de la foto `db`. Técnico 8.4.1:
 * todos los accidentes e incidencias del semestre, sea cual sea la empresa que los cargó.
 */
export async function filasParaEmitir(
  db: Db,
  usuario: Usuario,
  pedido: { semestre: Semestre; linea: string; corte: Date },
): Promise<FilaParaEmitir[]> {
  const sucesos: FilaDeSuceso[] = await sucesosDelRegistro(db, usuario, pedido).execute();
  const filas: FilaParaEmitir[] = [];
  for (let i = 0; i < sucesos.length; i += SUCESOS_POR_LOTE) {
    const lote = sucesos.slice(i, i + SUCESOS_POR_LOTE);
    const datos = await datosDeLasFilas(db, lote);
    filas.push(
      ...datos.map((d, j) => {
        const normalizadoEn = d.normalizacion?.normalizadoEn;
        return {
          ...filaDelRegistro(d, pedido.corte),
          empresa: (lote[j] as FilaDeSuceso).empresa_id,
          informeId: d.informeId,
          normalizadoEn: normalizadoEn && normalizadoEn.getTime() <= pedido.corte.getTime() ? iso(normalizadoEn) : null,
        };
      }),
    );
  }
  return filas;
}

/**
 * El contenido del registro de un semestre de la concesión a una fecha de corte (REQ-SUC-014): todos los accidentes
 * e incidencias ocurridos en el semestre hasta el corte que el usuario puede ver, cada uno con sus siete campos. El
 * mismo corte da el mismo contenido y la misma huella, salvo que después se reserve a mano un texto (T1-494). Un corte futuro o anterior al semestre responde 422.
 */
export async function contenidoDelRegistro(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  pedido: PedidoDeRegistro,
): Promise<ContenidoDelRegistro> {
  const semestre = semestrePedido(deps.concesion, pedido.semestre);
  const corte = corteDelRegistro(deps, pedido.corte);
  if (corte.getTime() < semestre.inicio.getTime()) {
    throw invalido(
      "corte-anterior-al-semestre",
      "La fecha de corte es anterior al semestre",
      "corte",
      `El semestre ${semestre.numero} empieza el ${semestre.desde}`,
    );
  }
  const filas: FilaDeSuceso[] = await sucesosDelRegistro(deps.db, usuario, { semestre, corte, linea: pedido.linea })
    .limit(SUCESOS_MAXIMOS_DEL_REGISTRO + 1)
    .execute();
  if (filas.length > SUCESOS_MAXIMOS_DEL_REGISTRO) throw demasiados(SUCESOS_MAXIMOS_DEL_REGISTRO);
  const datos = await datosDeLasFilas(deps.db, filas);
  const contenido = {
    semestre: { numero: semestre.numero, desde: semestre.desde, hasta: semestre.hasta },
    corte: iso(corte),
    filtro: { linea: pedido.linea ?? null },
    filas: await filasParaLeer(deps.db, usuario, datos, corte),
  };
  // La huella es de lo que ve el usuario: con la del original se podría probar un texto reservado.
  const huella = createHash("sha256").update(JSON.stringify(contenido)).digest("hex");
  const { vence, avisoDesde } = relojDelSemestre(deps.concesion, semestre);
  return { ...contenido, huella, remision: { vence: iso(vence), avisoDesde: iso(avisoDesde) } };
}

/** Vencimiento y aviso de la remisión del semestre: no dependen de ahora ni del envío (el estado lo miran las alertas). */
export const relojDelSemestre = (concesion: Concesion, semestre: Semestre) =>
  relojDeRemision(semestre, opcionesDeRemision(concesion), null, semestre.fin);

export type FilaDelSucesoEnElRegistro = {
  /** El semestre de la concesión al que pertenece el suceso, o null si es anterior a la TdP. */
  semestre: number | null;
  corte: string;
  fila: FilaDelRegistro;
};

/**
 * La fila de un suceso en el registro a una fecha de corte (REQ-SUC-014). Pasa por `exigir` sobre el suceso: uno que
 * el usuario no ve responde 404. Uno del SGSO, que no va al registro, posterior al corte o cargado después del corte
 * (no estaba en el registro a esa fecha, como en `contenidoDelRegistro`), responde 422.
 */
export async function filaDelSucesoEnElRegistro(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
  pedido: { corte: string },
): Promise<FilaDelSucesoEnElRegistro> {
  const corte = corteDelRegistro(deps, pedido.corte);
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const fila = (await consultaDeSucesos(deps.db).select("s.registrado_en").where("s.id", "=", sucesoId).execute())[0];
  if (!fila) {
    throw invalido("fuera-del-registro", "El suceso no va al registro", "id", "Una no conformidad va al SGSO");
  }
  if (fecha(fila.hora_suceso).getTime() > corte.getTime()) {
    throw invalido(
      "corte-anterior-al-suceso",
      "La fecha de corte es anterior al suceso",
      "corte",
      "Usá un corte posterior",
    );
  }
  // Técnico 8.4.1: el registro a una fecha de corte es lo que estaba cargado a esa fecha; así el mismo corte da la misma fila.
  if (fecha(fila.registrado_en).getTime() > corte.getTime()) {
    throw invalido(
      "fuera-del-registro-al-corte",
      "El suceso se cargó después de la fecha de corte",
      "corte",
      `Se cargó el ${iso(fecha(fila.registrado_en))}: usá un corte posterior`,
    );
  }
  const datos = await datosDeLasFilas(deps.db, [fila]);
  const [leida] = await filasParaLeer(deps.db, usuario, datos, corte);
  return {
    semestre: semestreDe(deps.concesion.tomaDePosesion, fechaCivilAR(fecha(fila.hora_suceso))),
    corte: iso(corte),
    fila: leida as FilaDelRegistro,
  };
}
