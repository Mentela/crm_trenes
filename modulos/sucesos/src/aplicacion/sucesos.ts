// Alta, edición, informe, consulta y listado del suceso (T1-22; REQ-SUC-001 y REQ-SUC-002). Cada escritura, en una
// transacción que valida la ubicación con el puerto `ConsultasDeRed` (ADR 0009 §2) a la fecha del suceso, abre los
// relojes que corresponden, audita y publica el evento (outbox).
//
// Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario y exige la línea y el ramal; la
// consulta, la edición y el informe cargan el suceso y llaman `exigir`; si la edición cambia la línea o el ramal,
// también se exige la ubicación nueva. La empresa no cambia nunca (la base tampoco lo deja).
//
// Datos personales reservados (Ley 25.326): el conductor y el jefe de tren van a `personas_del_suceso`; nunca salen en
// la respuesta, la auditoría ni los eventos. Acá solo se pregunta si están, para el dato 3 del aviso.
import type { Almacen } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { type Calendario, calendarioAdministrativo, fechaCivilAR } from "@crm/plazos";
import type { ConsultasDeRed } from "@crm/red-ferroviaria/contratos";
import {
  type DatosNoConformidadRegistrada,
  type EstadoDelSuceso,
  EVENTOS_DE_SUCESOS,
  type FotoDelSuceso,
} from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import {
  DATOS_MINIMOS,
  type DatoMinimoId,
  type DatosDelAviso,
  datosFaltantes,
  type Magnitud,
  type NoAplica,
  validarAltaDelAviso,
  validarNoAplica,
} from "../dominio/avisoInicial.ts";
import {
  type Categoria,
  type Clase,
  type Gravedad,
  type Marcas,
  type NoConformidad,
  SIN_MARCAS,
  SIN_VICTIMAS,
  type Victimas,
} from "../dominio/catalogos.ts";
import { type Registro, validarClasificacion } from "../dominio/clasificacion.ts";
import { type SucesoParaExpediente, type TipoDeDocumento, validarCambioDelExpediente } from "../dominio/expediente.ts";
import { motivosDeHechoRelevante } from "../dominio/hechoRelevante.ts";
import { numeroDeSuceso, prefijoDeNumero } from "../dominio/numeracion.ts";
import { relojesDelSuceso, type TipoDeReloj } from "../dominio/relojes.ts";
import type { Investigacion } from "../dominio/situacionDeInvestigacion.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import {
  exigirArrollamientoVigente,
  exigirLegajoDelArrollamiento,
  registrarArrollamientoSiCorresponde,
} from "./arrollamientos.ts";
import {
  actorDe,
  ahoraDe,
  camposCambiados,
  comoTexto,
  condicionDe,
  conservarDe,
  type Db,
  type DependenciasDelPlan,
  definidos,
  exigirAlta,
  iso,
  limiteDeListado,
  type Trx,
  versionCambiada,
} from "./comun.ts";
import { actualizarDatosDelVinculo, exigirConvenioEnLaLinea } from "./convenios.ts";
import { exigirSinBienesAfectados } from "./danos.ts";
import { emitirOrdenesDePaso } from "./pasoANivel.ts";
import {
  conInvestigacion,
  conLaInvestigacion,
  hechosDeInvestigacion,
  investigacionDe,
} from "./situacionDeInvestigacion.ts";
import { auditarCambio } from "./textosDeLaAuditoria.ts";

const TIPO = "Suceso";
const recurso = (id: string) => `sucesos.suceso/${id}`;

/** Lo que el módulo recibe de las apps: la base, las fechas de la concesión y el puerto de la red (ADR 0009 §2). */
export type DependenciasDeSucesos = DependenciasDelPlan & {
  consultasDeRed: ConsultasDeRed;
  /** Hábiles administrativos con feriados nacionales (por omisión, sin asuetos cargados). */
  calendario?: Calendario;
  /**
   * Almacén con bloqueo de objetos para las evidencias (`crearAlmacen` de @crm/archivos; técnico 8.3.4). Sin él, las
   * evidencias no se cargan ni se verifican (503).
   */
  almacen?: Almacen;
  /**
   * Bytes de un archivo de evidencia (T1-129): acota el cuerpo de las rutas que cargan evidencias y la carga misma. La
   * API le pasa `configuracion.archivos.tamanoMaximo` (T1-136); sin él, 50 MiB (`TAMANO_MAXIMO_PREDETERMINADO`).
   */
  tamanoMaximoDeArchivo?: number;
  /** Límites de carga y de verificación de evidencias (T1-129); por omisión, `LIMITES_DE_EVIDENCIAS`. */
  limitesDeEvidencias?: Partial<import("./evidencias.ts").LimitesDeEvidencias>;
  /**
   * Topes de las lecturas que se cortan (T1-142): los antecedentes de la recurrencia (`ANTECEDENTES_MAXIMOS`) y los
   * sucesos de una página del parte diario (`SUCESOS_POR_PAGINA_DEL_PARTE`). Los tests los bajan para probar el corte.
   */
  limitesDeLectura?: { antecedentesDeRecurrencia?: number; sucesosPorPaginaDelParte?: number };
};

/** Conductor o jefe de tren: dato reservado, con nombre o legajo. */
export type PersonaDelAviso = { nombre?: string | null; legajo?: string | null };

/** Lo que carga quien registra el suceso: ubicación, clasificación y los once datos del aviso inicial. */
export type DatosDeSuceso = {
  linea: string;
  ramal?: string | null;
  km?: number | null;
  horaSuceso?: string | null;
  horaConocimiento?: string | null;
  clase: Clase;
  categoria?: string | null;
  subtipo?: string | null;
  gravedad: string;
  victimas?: Victimas;
  conTerceros?: boolean;
  noConformidad?: NoConformidad | null;
  interrumpe: boolean;
  afectaViaPrincipal?: boolean | null;
  marcas?: Marcas;
  tren?: string | null;
  locomotora?: string | null;
  conductor?: PersonaDelAviso | null;
  jefeTren?: PersonaDelAviso | null;
  origen?: string | null;
  destino?: string | null;
  magnitud?: Magnitud | null;
  danosViaM?: number | null;
  clima?: string | null;
  accesoVehicular?: boolean | null;
  otrosDatos?: string | null;
  noAplica?: NoAplica[];
};

export type CambiosDeSuceso = Partial<DatosDeSuceso> & { version: number };

export type RelojRegistrado = {
  clave: string;
  tipo: TipoDeReloj;
  inicio: string;
  vence: string;
  cumplidoEn: string | null;
  descartadoEn: string | null;
  /**
   * Contrato 24.3.1 (T1-172): la hora declarada de un envío retroactivo del hecho relevante con constancia, a validar
   * por otro usuario; ausente en los demás (campo nuevo y compatible: la forma de los demás relojes no cambia). Con
   * ella el reloj no está cumplido ni vencido: `cumplidoEn` es el cumplimiento comprobado (la hora del registro).
   */
  aValidarEn?: string;
};

export type Suceso = {
  id: string;
  numero: string;
  empresaId: string;
  linea: string;
  ramal: string;
  km: number;
  fueraDeLaConcesion: boolean;
  tramoId: string | null;
  estado: EstadoDelSuceso;
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  gravedad: Gravedad;
  registro: Registro;
  noConformidad: NoConformidad | null;
  horaSuceso: string;
  horaConocimiento: string;
  conTerceros: boolean;
  victimas: Victimas;
  interrumpe: boolean;
  afectaViaPrincipal: boolean | null;
  marcas: Marcas;
  tren: string | null;
  locomotora: string | null;
  origen: string | null;
  destino: string | null;
  magnitud: Magnitud | null;
  danosViaM: number | null;
  clima: string | null;
  accesoVehicular: boolean | null;
  otrosDatos: string | null;
  noAplica: NoAplica[];
  datosFaltantes: DatoMinimoId[];
  motivosDeHechoRelevante: string[];
  /** Técnico 8.3.1: hora de inicio de los trabajos de restitución (T1-28). */
  inicioTrabajos: string | null;
  /** Contrato 7.6.4.1: hora real en que se restableció la circulación (T1-28). */
  normalizadoEn: string | null;
  conservarHasta: string;
  version: number;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
};

/**
 * El suceso como lo devuelven las rutas: con su investigación, aparte de su `estado` (T1-384; REQ-SUC-009 y
 * REQ-SUC-012). Se deduce al leerlo, así que no va en la auditoría, en los eventos ni en lo que compara la edición.
 */
export type SucesoConInvestigacion = Suceso & { investigacion: Investigacion };

export type SucesoConRelojes = SucesoConInvestigacion & { relojes: RelojRegistrado[] };

export function consultaDeSucesos(db: Db | Trx) {
  return db
    .selectFrom("sucesos.sucesos as s")
    .select([
      "s.id",
      "s.numero",
      "s.empresa_id",
      "s.linea",
      "s.ramal",
      "s.km",
      "s.fuera_de_la_concesion",
      "s.tramo_id",
      "s.estado",
      "s.clase",
      "s.categoria",
      "s.subtipo",
      "s.gravedad",
      "s.registro",
      "s.no_conformidad",
      "s.hora_suceso",
      "s.hora_conocimiento",
      "s.con_terceros",
      "s.victimas_fatales",
      "s.heridos_graves",
      "s.heridos_leves",
      "s.interrumpe",
      "s.afecta_via_principal",
      "s.incendio",
      "s.derrame",
      "s.dano_ambiental",
      "s.tren",
      "s.locomotora",
      "s.origen",
      "s.destino",
      "s.magnitud",
      "s.danos_via_m",
      "s.clima",
      "s.acceso_vehicular",
      "s.otros_datos",
      "s.no_aplica",
      "s.datos_faltantes",
      "s.motivos_de_hecho_relevante",
      "s.descarte_de_hecho_relevante",
      "s.inicio_trabajos",
      "s.normalizado_en",
      comoTexto("s", "conservar_hasta"),
      "s.version",
      "s.registrado_por",
      "s.registrado_en",
      "s.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeSucesos>["executeTakeFirstOrThrow"]>>;

export const sucesoDe = (f: Fila): Suceso => ({
  id: f.id,
  numero: f.numero,
  empresaId: f.empresa_id,
  linea: f.linea,
  ramal: f.ramal,
  km: Number(f.km),
  fueraDeLaConcesion: f.fuera_de_la_concesion,
  tramoId: f.tramo_id,
  estado: f.estado,
  clase: f.clase,
  categoria: f.categoria,
  subtipo: f.subtipo,
  gravedad: f.gravedad,
  registro: f.registro,
  noConformidad: f.no_conformidad,
  horaSuceso: iso(f.hora_suceso),
  horaConocimiento: iso(f.hora_conocimiento),
  conTerceros: f.con_terceros,
  victimas: { fatales: f.victimas_fatales, heridosGraves: f.heridos_graves, heridosLeves: f.heridos_leves },
  interrumpe: f.interrumpe,
  afectaViaPrincipal: f.afecta_via_principal,
  marcas: { incendio: f.incendio, derrame: f.derrame, danoAmbiental: f.dano_ambiental },
  tren: f.tren,
  locomotora: f.locomotora,
  origen: f.origen,
  destino: f.destino,
  magnitud: (f.magnitud as Magnitud | null) ?? null,
  danosViaM: f.danos_via_m === null ? null : Number(f.danos_via_m),
  clima: f.clima,
  accesoVehicular: f.acceso_vehicular,
  otrosDatos: f.otros_datos,
  noAplica: f.no_aplica as NoAplica[],
  datosFaltantes: f.datos_faltantes,
  motivosDeHechoRelevante: f.motivos_de_hecho_relevante,
  inicioTrabajos: f.inicio_trabajos ? iso(f.inicio_trabajos) : null,
  normalizadoEn: f.normalizado_en ? iso(f.normalizado_en) : null,
  conservarHasta: f.conservar_hasta,
  version: f.version,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
  actualizadoEn: iso(f.actualizado_en),
});

const conInvestigacionDe = (f: Fila & { hechos_de_investigacion: number }): SucesoConInvestigacion => ({
  ...sucesoDe(f),
  investigacion: investigacionDe(f.hechos_de_investigacion),
});

const alcanceDe = (f: { id: string; empresa_id: string; linea: string; ramal: string }) => ({
  tipo: TIPO,
  id: f.id,
  empresa: f.empresa_id,
  linea: f.linea,
  ramal: f.ramal,
});

/** La foto que publican los eventos del suceso: sin datos personales (las víctimas van como cantidades). */
export const fotoDe = (s: Suceso): FotoDelSuceso => ({
  sucesoId: s.id,
  numero: s.numero,
  empresaId: s.empresaId,
  linea: s.linea,
  ramal: s.ramal,
  km: s.km,
  fueraDeLaConcesion: s.fueraDeLaConcesion,
  estado: s.estado,
  clase: s.clase,
  categoria: s.categoria,
  subtipo: s.subtipo,
  gravedad: s.gravedad,
  registro: s.registro,
  horaSuceso: s.horaSuceso,
  horaConocimiento: s.horaConocimiento,
  conTerceros: s.conTerceros,
  victimas: s.victimas,
  interrumpe: s.interrumpe,
  afectaViaPrincipal: s.afectaViaPrincipal,
  marcas: s.marcas,
  datosFaltantes: s.datosFaltantes,
  motivosDeHechoRelevante: s.motivosDeHechoRelevante,
});

/** SO-001 III.2: la no conformidad o deficiencia de seguridad va al SGSO como evento, sin número de suceso. */
const noConformidadDe = (s: Suceso, tipo: NoConformidad): DatosNoConformidadRegistrada => ({
  sucesoId: s.id,
  empresaId: s.empresaId,
  linea: s.linea,
  ramal: s.ramal,
  km: s.km,
  tipo,
  gravedad: s.gravedad as DatosNoConformidadRegistrada["gravedad"],
  categoria: "incidencia",
  subtipo: s.subtipo,
  detectadaEn: s.horaSuceso,
});

const textoONulo = (v: string | null | undefined) => {
  const t = typeof v === "string" ? v.trim() : "";
  return t === "" ? null : t;
};

const personaONula = (p: PersonaDelAviso | null | undefined): PersonaDelAviso | null => {
  const nombre = textoONulo(p?.nombre);
  const legajo = textoONulo(p?.legajo);
  return nombre || legajo ? { nombre, legajo } : null;
};

/** Normaliza lo que entra (espacios, vacíos como null, valores por omisión) antes de validar y guardar. */
function normalizar(d: DatosDeSuceso): DatosDeSuceso {
  return {
    linea: d.linea,
    ramal: textoONulo(d.ramal),
    km: d.km ?? null,
    horaSuceso: d.horaSuceso ?? null,
    horaConocimiento: d.horaConocimiento ?? null,
    clase: d.clase,
    categoria: d.categoria ?? null,
    subtipo: textoONulo(d.subtipo),
    gravedad: d.gravedad,
    victimas: d.victimas ?? SIN_VICTIMAS,
    conTerceros: d.conTerceros ?? false,
    noConformidad: d.noConformidad ?? null,
    interrumpe: d.interrumpe,
    afectaViaPrincipal: d.afectaViaPrincipal ?? null,
    marcas: d.marcas ?? SIN_MARCAS,
    tren: textoONulo(d.tren),
    locomotora: textoONulo(d.locomotora),
    origen: textoONulo(d.origen),
    destino: textoONulo(d.destino),
    magnitud: d.magnitud ?? null,
    danosViaM: d.danosViaM ?? null,
    clima: textoONulo(d.clima),
    accesoVehicular: d.accesoVehicular ?? null,
    otrosDatos: textoONulo(d.otrosDatos),
    noAplica: (d.noAplica ?? []).map((m) => ({ dato: m.dato, fundamento: m.fundamento.trim() })),
  };
}

/** Quién está cargado como conductor y jefe de tren (dato 3 del aviso), sin leer sus datos. */
type Presentes = { conductor: boolean; jefeTren: boolean };

/** Valida todo lo que entra y devuelve lo que se guarda: clasificación, datos faltantes y motivos. */
function validarSuceso(d: DatosDeSuceso, presentes: Presentes) {
  // REQ-SUC-001: sin hora del suceso, hora de conocimiento, ramal y km no hay alta.
  validarAltaDelAviso({ horaSuceso: d.horaSuceso, horaConocimiento: d.horaConocimiento, ramal: d.ramal, km: d.km });
  // REQ-SUC-002: técnico 2.1.1.1 y 2.1.1.9; SO-001 III.1 a III.3.
  const clasificacion = validarClasificacion({
    clase: d.clase,
    categoria: d.categoria ?? null,
    subtipo: d.subtipo ?? null,
    gravedad: d.gravedad,
    victimas: d.victimas ?? SIN_VICTIMAS,
    conTerceros: d.conTerceros ?? false,
    noConformidad: d.noConformidad ?? null,
  });
  const noAplica = d.noAplica ?? [];
  validarNoAplica(noAplica);
  const aviso: DatosDelAviso = {
    ...d,
    // El dato 3 es reservado: alcanza con saber que está.
    conductor: presentes.conductor ? "cargado" : null,
    jefeTren: presentes.jefeTren ? "cargado" : null,
  };
  const faltantes = datosFaltantes(aviso, noAplica).map((f) => f.id);
  // Contrato 24.3.1: motivos sugeridos de hecho relevante.
  const motivos = motivosDeHechoRelevante({
    categoria: clasificacion.categoria,
    gravedad: clasificacion.gravedad,
    victimas: clasificacion.victimas,
    interrumpe: d.interrumpe,
    afectaViaPrincipal: d.afectaViaPrincipal ?? null,
  });
  return { clasificacion, faltantes, motivos };
}

type Validado = ReturnType<typeof validarSuceso>;

const columnas = (d: DatosDeSuceso, v: Validado) => ({
  linea: d.linea,
  ramal: d.ramal as string,
  clase: v.clasificacion.clase,
  categoria: v.clasificacion.categoria,
  subtipo: v.clasificacion.subtipo,
  gravedad: v.clasificacion.gravedad,
  registro: v.clasificacion.registro,
  no_conformidad: v.clasificacion.noConformidad,
  hora_suceso: d.horaSuceso as string,
  hora_conocimiento: d.horaConocimiento as string,
  con_terceros: v.clasificacion.conTerceros,
  victimas_fatales: v.clasificacion.victimas.fatales,
  heridos_graves: v.clasificacion.victimas.heridosGraves,
  heridos_leves: v.clasificacion.victimas.heridosLeves,
  interrumpe: d.interrumpe,
  afecta_via_principal: d.afectaViaPrincipal ?? null,
  incendio: (d.marcas ?? SIN_MARCAS).incendio,
  derrame: (d.marcas ?? SIN_MARCAS).derrame,
  dano_ambiental: (d.marcas ?? SIN_MARCAS).danoAmbiental,
  tren: d.tren ?? null,
  locomotora: d.locomotora ?? null,
  origen: d.origen ?? null,
  destino: d.destino ?? null,
  magnitud: d.magnitud ? JSON.stringify(d.magnitud) : null,
  danos_via_m: d.danosViaM ?? null,
  clima: d.clima ?? null,
  acceso_vehicular: d.accesoVehicular ?? null,
  otros_datos: d.otrosDatos ?? null,
  no_aplica: JSON.stringify(d.noAplica ?? []),
  datos_faltantes: v.faltantes,
  motivos_de_hecho_relevante: v.motivos,
});

/**
 * Ubicación en la concesión a la fecha del suceso, dentro de la transacción (ADR 0009 §2; REQ-RED-001). Fuera de la
 * concesión no se rechaza: el suceso ocurrió igual y queda marcado.
 */
async function ubicar(deps: DependenciasDeSucesos, trx: Db | Trx, d: DatosDeSuceso) {
  const ubicacion = await deps.consultasDeRed.tramo(trx, {
    ramal: d.ramal as string,
    km: d.km as number,
    fecha: fechaCivilAR(new Date(d.horaSuceso as string)),
  });
  return {
    km: ubicacion.km,
    fuera_de_la_concesion: !ubicacion.dentro,
    tramo_id: ubicacion.dentro ? ubicacion.tramo.tramoId : null,
  };
}

/** Número correlativo por empresa, línea y año del suceso; el lock evita que dos altas tomen el mismo. */
async function siguienteNumero(trx: Trx, empresa: string, linea: string, horaSuceso: string) {
  const anio = Number(fechaCivilAR(new Date(horaSuceso)).slice(0, 4));
  const prefijo = prefijoDeNumero(linea, anio);
  await sql`select pg_advisory_xact_lock(hashtext(${`sucesos.numero:${empresa}:${prefijo}`}))`.execute(trx);
  const { rows } = await sql<{ ultimo: number }>`
    select coalesce(max(split_part(numero, '-', 3)::int), 0)::int as ultimo
    from sucesos.sucesos
    where empresa_id = ${empresa} and numero like ${`${prefijo}%`} and split_part(numero, '-', 3) ~ '^[0-9]{1,9}$'
  `.execute(trx);
  return numeroDeSuceso({ linea, anio, correlativo: (rows[0]?.ultimo ?? 0) + 1 });
}

/** Guarda o actualiza el conductor o el jefe de tren (uno por rol) en la tabla reservada. */
async function guardarPersona(
  deps: DependenciasDeSucesos,
  trx: Trx,
  usuario: Usuario,
  sucesoId: string,
  rol: "conductor" | "jefe_tren",
  persona: PersonaDelAviso,
) {
  const datos = { nombre: persona.nombre ?? null, legajo: persona.legajo ?? null };
  const actualizadas = await trx
    .updateTable("sucesos.personas_del_suceso")
    .set({ ...datos, actualizado_en: sql<Date>`now()` })
    .where("suceso_id", "=", sucesoId)
    .where("rol", "=", rol)
    .executeTakeFirst();
  if (Number(actualizadas.numUpdatedRows) > 0) return;
  await trx
    .insertInto("sucesos.personas_del_suceso")
    .values({
      id: nuevoId("per"),
      suceso_id: sucesoId,
      rol,
      ...datos,
      conservar_hasta: conservarDe(deps),
      registrado_por: actorDe(usuario),
    })
    .execute();
}

async function presentesDe(trx: Db | Trx, sucesoId: string): Promise<Presentes> {
  const filas = await trx
    .selectFrom("sucesos.personas_del_suceso")
    .select("rol")
    .where("suceso_id", "=", sucesoId)
    .where("rol", "in", ["conductor", "jefe_tren"])
    .execute();
  const roles = new Set(filas.map((f) => f.rol));
  return { conductor: roles.has("conductor"), jefeTren: roles.has("jefe_tren") };
}

/**
 * Los relojes que corren para el suceso (`dominio/relojes.ts`): se agregan los que faltan y se recalculan los abiertos.
 * Uno abierto que la edición ya no abre (por ejemplo, el suceso dejó de interrumpir) queda descartado con ese
 * fundamento; un reloj cumplido o descartado no se toca.
 */
async function sincronizarRelojes(deps: DependenciasDeSucesos, trx: Trx, f: Fila) {
  // Los pedidos de informe ya notificados siguen corriendo (REQ-SUC-007): solo sus horas, nunca lo reservado.
  const pedidos = await trx
    .selectFrom("sucesos.pedidos_de_informe as p")
    .leftJoin("sucesos.descargos_de_pedido as d", "d.pedido_id", "p.id")
    .select(["p.id", "p.notificado_en", "d.recibido_en"])
    .where("p.suceso_id", "=", f.id)
    .orderBy("p.id")
    .execute();
  // Las demandas y reclamos siguen corriendo con el plazo de su convenio (REQ-SUC-029).
  const demandas = await trx
    .selectFrom("sucesos.demandas_del_suceso")
    .select(["id", "recibida_en", "plazo", "aviso_enviado_en"])
    .where("suceso_id", "=", f.id)
    .orderBy("id")
    .execute();
  const relojes = relojesDelSuceso(
    {
      clase: f.clase,
      interrumpe: f.interrumpe,
      motivosDeHechoRelevante: f.motivos_de_hecho_relevante,
      descarteDeHechoRelevante: f.descarte_de_hecho_relevante ? { fundamento: f.descarte_de_hecho_relevante } : null,
      horaSuceso: new Date(f.hora_suceso),
      horaConocimiento: new Date(f.hora_conocimiento),
      inicioTrabajos: f.inicio_trabajos ? new Date(f.inicio_trabajos) : null,
      normalizacion: f.normalizado_en ? new Date(f.normalizado_en) : null,
      pedidosDeInforme: pedidos.map((p) => ({
        id: p.id,
        notificadoEn: new Date(p.notificado_en),
        descargoEn: p.recibido_en ? new Date(p.recibido_en) : null,
      })),
      demandas: demandas.map((d) => ({
        id: d.id,
        recibidaEn: new Date(d.recibida_en),
        plazo: d.plazo,
        avisoEn: d.aviso_enviado_en ? new Date(d.aviso_enviado_en) : null,
      })),
    },
    deps.calendario ?? calendarioAdministrativo(),
  );
  for (const r of relojes) {
    await trx
      .insertInto("sucesos.relojes_del_suceso")
      .values({
        id: nuevoId("rel"),
        suceso_id: f.id,
        clave: r.id,
        tipo: r.tipo,
        inicio: r.reloj.inicio,
        vence: r.reloj.vencimiento,
        // El hito que lo cumple sale del propio suceso (inicio de trabajos, normalización): queda guardado para que la
        // tarea de alertas no lo tome por abierto (técnico 8.3.1; contrato 7.6.4.1).
        cumplido_en: r.reloj.cumplidoEn,
        conservar_hasta: conservarDe(deps),
      })
      .onConflict((oc) =>
        oc
          .columns(["suceso_id", "clave"])
          .doUpdateSet({
            inicio: r.reloj.inicio,
            vence: r.reloj.vencimiento,
            cumplido_en: r.reloj.cumplidoEn,
            // T1-324: la marca de vencido ya alertado saca al reloj del índice de la tarea de alertas. Si el vencimiento
            // pasa al futuro y el reloj todavía no avisó «por vencer», se borra: vuelve al índice, recibe esa alerta a la
            // hora 18 (técnico 8.3.1; contrato 7.6.4.1 y 24.3.1) y la tarea lo vuelve a marcar. La de vencido ya existe
            // (`una_alerta_por_estado`) y no se repite. Con las dos alertas dadas, la marca queda.
            alertado_vencido_en: sql<Date | null>`case
              when ${r.reloj.vencimiento}::timestamptz > ${ahoraDe(deps)}::timestamptz and not exists (
                select 1 from sucesos.alertas_de_reloj_del_suceso a
                where a.reloj_id = sucesos.relojes_del_suceso.id and a.estado = 'por_vencer')
              then null else sucesos.relojes_del_suceso.alertado_vencido_en end`,
            actualizado_en: sql<Date>`now()`,
          })
          .where("sucesos.relojes_del_suceso.cumplido_en", "is", null)
          .where("sucesos.relojes_del_suceso.descartado_en", "is", null),
      )
      .execute();
  }
  const vigentes = relojes.map((r) => r.id);
  let sobrantes = trx
    .updateTable("sucesos.relojes_del_suceso")
    .set({
      descartado_en: sql<Date>`now()`,
      fundamento_del_descarte: "La edición del suceso ya no lo abre",
      actualizado_en: sql<Date>`now()`,
    })
    .where("suceso_id", "=", f.id)
    .where("cumplido_en", "is", null)
    .where("descartado_en", "is", null);
  if (vigentes.length) sobrantes = sobrantes.where("clave", "not in", vigentes);
  await sobrantes.execute();
}

async function relojesDe(db: Db | Trx, sucesoId: string): Promise<RelojRegistrado[]> {
  const filas = await db
    .selectFrom("sucesos.relojes_del_suceso")
    .select(["clave", "tipo", "inicio", "vence", "cumplido_en", "descartado_en", "a_validar_en"])
    .where("suceso_id", "=", sucesoId)
    // Por vencimiento y, a igual vencimiento, por clave: un orden estable.
    .orderBy("vence")
    .orderBy("clave")
    .execute();
  return filas.map((r) => ({
    clave: r.clave,
    tipo: r.tipo,
    inicio: iso(r.inicio),
    vence: iso(r.vence),
    cumplidoEn: r.cumplido_en ? iso(r.cumplido_en) : null,
    descartadoEn: r.descartado_en ? iso(r.descartado_en) : null,
    ...(r.a_validar_en ? { aValidarEn: iso(r.a_validar_en) } : {}),
  }));
}

const leerFila = (trx: Trx, id: string) => consultaDeSucesos(trx).where("s.id", "=", id).executeTakeFirstOrThrow();

/** Alta del suceso (REQ-SUC-001 y REQ-SUC-002). La empresa es la del usuario; el cuerpo no la trae. */
export async function registrarSuceso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  entrada: DatosDeSuceso,
): Promise<SucesoConInvestigacion> {
  const datos = normalizar(entrada);
  const conductor = personaONula(entrada.conductor);
  const jefeTren = personaONula(entrada.jefeTren);
  const validado = validarSuceso(datos, { conductor: conductor !== null, jefeTren: jefeTren !== null });
  const empresa = exigirAlta(usuario, { linea: datos.linea, ramal: datos.ramal as string });
  return enTransaccion(deps.db, async (trx) => {
    const id = nuevoId("suc");
    const ubicacion = await ubicar(deps, trx, datos);
    await trx
      .insertInto("sucesos.sucesos")
      .values({
        id,
        numero: await siguienteNumero(trx, empresa, datos.linea, datos.horaSuceso as string),
        empresa_id: empresa,
        ...columnas(datos, validado),
        ...ubicacion,
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
      })
      .execute();
    if (conductor) await guardarPersona(deps, trx, usuario, id, "conductor", conductor);
    if (jefeTren) await guardarPersona(deps, trx, usuario, id, "jefe_tren", jefeTren);
    const fila = await leerFila(trx, id);
    await sincronizarRelojes(deps, trx, fila);
    const suceso = sucesoDe(fila);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: auditado("suceso", suceso),
    });
    await publicar(trx, { ...EVENTOS_DE_SUCESOS.sucesoRegistrado, datos: fotoDe(suceso) });
    if (validado.clasificacion.noConformidad) {
      await publicar(trx, {
        ...EVENTOS_DE_SUCESOS.noConformidadRegistrada,
        datos: noConformidadDe(suceso, validado.clasificacion.noConformidad),
      });
    }
    // SO-PE-001 V.3.3.2 a V.3.3.4: un accidente en un paso a nivel abre la orden de relevamiento (REQ-SUC-032).
    await emitirOrdenesDePaso(deps, trx, usuario, id);
    // CCT LF art. 34: un arrollamiento con el conductor identificado abre su seguimiento en personal (REQ-SUC-026).
    await registrarArrollamientoSiCorresponde(deps, trx, usuario, id);
    return conInvestigacion(trx, suceso);
  });
}

/** Un suceso por id, con sus relojes, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerSuceso(deps: DependenciasDeSucesos, usuario: Usuario, id: string): Promise<SucesoConRelojes> {
  const fila = await consultaDeSucesos(deps.db).select(hechosDeInvestigacion).where("s.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return { ...conInvestigacionDe(fila), relojes: await relojesDe(deps.db, id) };
}

export type FiltroDeSucesos = {
  linea?: string;
  ramal?: string;
  estado?: EstadoDelSuceso;
  investigacion?: Investigacion;
  despuesDe?: string;
  limite?: number;
};

/** Los sucesos que el usuario puede ver: el alcance se filtra en la consulta (contrato 7.2.10.2). */
export async function listarSucesos(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  filtro: FiltroDeSucesos = {},
): Promise<{ sucesos: SucesoConInvestigacion[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeSucesos(deps.db)
    .select(hechosDeInvestigacion)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("s.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.estado) consulta = consulta.where("s.estado", "=", filtro.estado);
  if (filtro.investigacion) consulta = consulta.where(conLaInvestigacion(filtro.investigacion));
  if (filtro.despuesDe) consulta = consulta.where("s.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    sucesos: pagina.map(conInvestigacionDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Un alta que se mandó y no se pudo confirmar (T1-327): el cuerpo que se envió y cuánto pasó desde su PRIMER envío,
 * medido por la pantalla con su reloj monotónico (`performance.now()`), en milisegundos enteros de 0 a 24 h.
 */
export type AltaPorVerificar = { alta: DatosDeSuceso; transcurridoMs: number };

/**
 * Margen que se suma al transcurrido que manda la pantalla: cubre lo que tarda el pedido en llegar y la diferencia
 * entre el reloj de la base (el que pone `registrado_en`) y el monotónico de la pantalla. Chico a propósito: una alta
 * igual registrada antes del primer envío no tiene que confundirse con la que se está verificando.
 */
export const MARGEN_DE_LA_VERIFICACION_MS = 2 * 60_000;

/** Tope del transcurrido: la pantalla verifica al reintentar, no días después (lo valida también el esquema). */
export const TRANSCURRIDO_MAXIMO_MS = 24 * 60 * 60_000;

/**
 * Una persona del aviso (conductor o jefe de tren) comparada con lo que guardó EL ALTA, nunca con el estado actual
 * (Ley 25.326, arts. 4, 5 y 9: los datos reservados no se confirman fuera de su lectura auditada, `datos_reservados`).
 * La fila del alta es la que se insertó en su misma transacción (`p.registrado_en = s.registrado_en`, el `now()` de
 * esa transacción). Si después se modificó (`actualizado_en` distinto de `registrado_en`: la tabla no guarda quién ni
 * qué tenía antes), lo que guardó el alta ya no está y la persona queda FUERA de la coincidencia: no se compara ni su
 * presencia ni su nombre ni su legajo. Una fila sumada después del alta (otra transacción) no es del alta y no cuenta.
 * Así la respuesta depende solo de lo que mandó quien registró el alta, nunca de lo que cargó otro usuario después.
 */
const personaIgual = (rol: "conductor" | "jefe_tren", persona: PersonaDelAviso | null) => {
  const delAlta = sql`select 1 from sucesos.personas_del_suceso p
    where p.suceso_id = s.id and p.rol = ${rol} and p.registrado_en = s.registrado_en`;
  const modificada = sql<boolean>`exists (${delAlta} and p.actualizado_en <> p.registrado_en)`;
  const comoLaGuardo = persona
    ? sql<boolean>`exists (${delAlta} and p.actualizado_en = p.registrado_en
        and p.nombre is not distinct from ${persona.nombre ?? null}::text
        and p.legajo is not distinct from ${persona.legajo ?? null}::text)`
    : sql<boolean>`not exists (${delAlta})`;
  return sql<boolean>`(${modificada} or ${comoLaGuardo})`;
};

/**
 * Verifica si un alta que falló sin respuesta (5xx o sin red) quedó registrada, antes de que la pantalla la reenvíe
 * (T1-327; REQ-SUC-001). Coincide solo un suceso que registró este mismo usuario, en su empresa y dentro de su alcance
 * de alta, con TODO el contenido que guarda el alta (el aviso inicial, su clasificación y el conductor y el jefe de
 * tren tal como los guardó el alta: si otro usuario, o cualquiera, los modificó después, quedan fuera de la coincidencia;
 * ver `personaIgual`. Decisión por delegación de la sesión de revisión, 2026-12-21; Ley 25.326, arts. 4, 5 y 9),
 * normalizado igual que al guardarlo (los textos sin espacios, el km a la milésima de `numeric(9, 3)`
 * por el puerto de la red, los metros de vía a `numeric(9, 1)`, las horas como instantes), y registrado después del
 * primer envío: `registrado_en >= now() - (transcurrido + margen)` con el reloj de la base. Contrato 24.3.1: el mismo
 * suceso puede cargarse dos veces y cada alta abre sus plazos; un alta igual anterior al primer envío no es esta. Un
 * cuerpo que el alta rechazaría (422) no pudo registrarse: no hay coincidencia. El más reciente primero.
 */
export async function buscarAltaPropia(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  { alta, transcurridoMs }: AltaPorVerificar,
): Promise<{ sucesos: SucesoConInvestigacion[] }> {
  const datos = normalizar(alta);
  const conductor = personaONula(alta.conductor);
  const jefeTren = personaONula(alta.jefeTren);
  let contenido: ReturnType<typeof columnas>;
  let km: number;
  try {
    // La misma validación y la misma ubicación que el alta: lo que se compara es lo que el alta habría guardado.
    contenido = columnas(datos, validarSuceso(datos, { conductor: conductor !== null, jefeTren: jefeTren !== null }));
    km = (await ubicar(deps, deps.db, datos)).km;
  } catch (error) {
    if (error instanceof ErrorDeDominio && error.estado === 422) return { sucesos: [] };
    throw error;
  }
  const ventanaMs = Math.min(transcurridoMs, TRANSCURRIDO_MAXIMO_MS) + MARGEN_DE_LA_VERIFICACION_MS;
  const c = contenido;
  const igual = (columna: string, valor: unknown, tipo: string) =>
    sql<boolean>`${sql.ref(`s.${columna}`)} is not distinct from cast(${valor} as ${sql.raw(tipo)})`;
  const filas = await consultaDeSucesos(deps.db)
    .select(hechosDeInvestigacion)
    .where(condicionDe(usuario, "escribir", "s", { ramal: true }))
    .where("s.empresa_id", "=", usuario.empresa)
    .where("s.registrado_por", "=", actorDe(usuario))
    .where((eb) =>
      eb.and([
        igual("linea", c.linea, "text"),
        igual("ramal", c.ramal, "text"),
        igual("km", km, "numeric(9, 3)"),
        igual("hora_suceso", c.hora_suceso, "timestamptz"),
        igual("hora_conocimiento", c.hora_conocimiento, "timestamptz"),
        igual("clase", c.clase, "text"),
        igual("categoria", c.categoria, "text"),
        igual("subtipo", c.subtipo, "text"),
        igual("gravedad", c.gravedad, "text"),
        igual("no_conformidad", c.no_conformidad, "text"),
        igual("con_terceros", c.con_terceros, "boolean"),
        igual("victimas_fatales", c.victimas_fatales, "integer"),
        igual("heridos_graves", c.heridos_graves, "integer"),
        igual("heridos_leves", c.heridos_leves, "integer"),
        igual("interrumpe", c.interrumpe, "boolean"),
        igual("afecta_via_principal", c.afecta_via_principal, "boolean"),
        igual("incendio", c.incendio, "boolean"),
        igual("derrame", c.derrame, "boolean"),
        igual("dano_ambiental", c.dano_ambiental, "boolean"),
        igual("tren", c.tren, "text"),
        igual("locomotora", c.locomotora, "text"),
        igual("origen", c.origen, "text"),
        igual("destino", c.destino, "text"),
        igual("magnitud", c.magnitud, "jsonb"),
        igual("danos_via_m", c.danos_via_m, "numeric(9, 1)"),
        igual("clima", c.clima, "text"),
        igual("acceso_vehicular", c.acceso_vehicular, "boolean"),
        igual("otros_datos", c.otros_datos, "text"),
        igual("no_aplica", c.no_aplica, "jsonb"),
        personaIgual("conductor", conductor),
        personaIgual("jefe_tren", jefeTren),
      ]),
    )
    // `registrado_en` lo pone la base al insertar: la ventana se mide con su reloj, no con el de la app.
    .where(sql<boolean>`s.registrado_en >= now() - make_interval(secs => ${ventanaMs}::double precision / 1000)`)
    .orderBy("s.registrado_en", "desc")
    .orderBy("s.id")
    .limit(5)
    .execute();
  return { sucesos: filas.map(conInvestigacionDe) };
}

/** Los datos de entrada que representan a un suceso guardado, para fusionarlos con lo que pide la edición. */
const datosDe = (s: Suceso): DatosDeSuceso => ({
  linea: s.linea,
  ramal: s.ramal,
  km: s.km,
  horaSuceso: s.horaSuceso,
  horaConocimiento: s.horaConocimiento,
  clase: s.clase,
  categoria: s.categoria,
  subtipo: s.subtipo,
  gravedad: s.gravedad,
  victimas: s.victimas,
  conTerceros: s.conTerceros,
  noConformidad: s.noConformidad,
  interrumpe: s.interrumpe,
  afectaViaPrincipal: s.afectaViaPrincipal,
  marcas: s.marcas,
  tren: s.tren,
  locomotora: s.locomotora,
  origen: s.origen,
  destino: s.destino,
  magnitud: s.magnitud,
  danosViaM: s.danosViaM,
  clima: s.clima,
  accesoVehicular: s.accesoVehicular,
  otrosDatos: s.otrosDatos,
  noAplica: s.noAplica,
});

/** Lo que se compara para decir qué cambió: todo el suceso salvo lo que cambia solo con cada escritura. */
const comparable = ({ version: _v, actualizadoEn: _a, ...resto }: Suceso) => resto;

const faltantesComoError = (faltantes: readonly DatoMinimoId[], detalle: string) =>
  new ErrorDeDominio({
    codigo: "datos-faltantes",
    titulo: "Al aviso le faltan datos de los once",
    detalle,
    errores: faltantes.map((id) => ({
      campo: id,
      mensaje: `Falta «${DATOS_MINIMOS.find((d) => d.id === id)?.nombre ?? id}»: cargalo o marcá «no aplica» con su fundamento`,
    })),
  });

/**
 * REQ-SUC-008 (SO-PE-001 V.5): lo que el expediente exige depende también de la clase, la categoría, el subtipo y los
 * terceros del suceso. Reclasificarlo no puede dejar de exigir un documento que ya está cargado, igual que un cambio de
 * los datos del expediente (`validarCambioDelExpediente`): 409. La fila del expediente se bloquea para que un alta de
 * documentos concurrente (FOR SHARE del expediente) espere.
 */
async function validarReclasificacionDelExpediente(
  trx: Trx,
  id: string,
  anterior: Suceso,
  nueva: Pick<Suceso, "clase" | "categoria" | "subtipo" | "conTerceros">,
): Promise<void> {
  const expediente = await trx
    .selectFrom("sucesos.expedientes_del_suceso")
    .select(["con_operador", "con_danos", "paso_a_nivel", "empresa_operadora"])
    .where("suceso_id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  if (!expediente) return;
  const cargados = await trx
    .selectFrom("sucesos.documentos_del_suceso")
    .select("tipo")
    .where("suceso_id", "=", id)
    .execute();
  const delExpediente = {
    conOperador: expediente.con_operador,
    conDanos: expediente.con_danos,
    pasoANivel: expediente.paso_a_nivel as SucesoParaExpediente["pasoANivel"],
  };
  const comoQuedaria = (s: Pick<Suceso, "clase" | "categoria" | "subtipo" | "conTerceros">) => ({
    suceso: {
      clase: s.clase,
      categoria: s.categoria,
      subtipo: s.subtipo,
      conTerceros: s.conTerceros,
      ...delExpediente,
    },
    empresaOperadora: expediente.empresa_operadora,
  });
  validarCambioDelExpediente(
    comoQuedaria(anterior),
    comoQuedaria(nueva),
    cargados.map((d) => d.tipo as TipoDeDocumento),
  );
}

/**
 * Edición del suceso: completar o corregir los once datos, reclasificar, mover la ubicación. La empresa no cambia
 * nunca; si cambian la línea o el ramal, el usuario también tiene que poder escribir en la ubicación nueva. Un suceso
 * informado no puede quedar con datos faltantes. Con una versión vieja, 409.
 */
export async function editarSuceso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeSuceso,
): Promise<SucesoConInvestigacion> {
  return enTransaccion(deps.db, async (trx) => {
    // T1-223 (contrato 7.2.10.2; ley 25.326 art. 9): primero autoriza sin bloquear, así quien no ve el suceso recibe
    // 404 sin esperar el bloqueo de otra transacción; después lo bloquea y vuelve a autorizar, porque el alcance pudo
    // cambiar entre medio (el orden de `BloqueoDelSuceso` en delSuceso.ts).
    const autorizada = async (bloquear: boolean) => {
      const consulta = consultaDeSucesos(trx).where("s.id", "=", id);
      const leida = await (bloquear ? consulta.forUpdate() : consulta).executeTakeFirst();
      if (!leida) throw noEncontrado(TIPO, id);
      exigir(usuario, "escribir", alcanceDe(leida));
      return leida;
    };
    await autorizada(false);
    const fila = await autorizada(true);
    if (cambios.version !== fila.version) throw versionCambiada();
    // Técnico 8.3: un suceso cerrado (T1-30) no cambia más; la base también lo rechaza.
    if (fila.estado === "cerrado") {
      throw new ErrorDeDominio({
        codigo: "conflicto",
        titulo: "El suceso está cerrado",
        estado: 409,
        detalle: "Un suceso cerrado no se edita",
      });
    }

    const anterior = sucesoDe(fila);
    const { version: _, conductor: conductorPedido, jefeTren: jefePedido, ...pedidos } = cambios;
    const despues = normalizar({ ...datosDe(anterior), ...definidos(pedidos) });
    const conductor = personaONula(conductorPedido);
    const jefeTren = personaONula(jefePedido);
    const presentes = await presentesDe(trx, id);
    const validado = validarSuceso(despues, {
      conductor: presentes.conductor || conductor !== null,
      jefeTren: presentes.jefeTren || jefeTren !== null,
    });
    if (despues.linea !== anterior.linea || despues.ramal !== anterior.ramal) {
      exigir(
        usuario,
        "escribir",
        alcanceDe({ id, empresa_id: fila.empresa_id, linea: despues.linea, ramal: despues.ramal as string }),
      );
    }
    // REQ-SUC-028: el convenio de pasajeros vinculado tiene que regir en la línea nueva (anexo 4 de los PBCP).
    if (despues.linea !== anterior.linea) await exigirConvenioEnLaLinea(trx, id, despues.linea);
    if (fila.estado === "informado" && validado.faltantes.length > 0) {
      throw faltantesComoError(validado.faltantes, "Un suceso informado no puede quedar con datos faltantes");
    }
    await validarReclasificacionDelExpediente(trx, id, anterior, validado.clasificacion);
    // REQ-SUC-026 (CCT LF art. 34): con el arrollamiento registrado no deja de serlo (409).
    await exigirArrollamientoVigente(trx, id, validado.clasificacion);
    const otroDia =
      fechaCivilAR(new Date(despues.horaSuceso as string)) !== fechaCivilAR(new Date(anterior.horaSuceso));
    // REQ-SUC-027 (T1-328; ADR 0009 §2): los bienes afectados quedaron ubicados a la fecha civil y en la línea del suceso.
    if (otroDia || despues.linea !== anterior.linea) await exigirSinBienesAfectados(trx, id);

    const reubicar = despues.ramal !== anterior.ramal || despues.km !== anterior.km || otroDia;
    const ubicacion = reubicar
      ? await ubicar(deps, trx, despues)
      : { km: anterior.km, fuera_de_la_concesion: anterior.fueraDeLaConcesion, tramo_id: anterior.tramoId };
    await trx
      .updateTable("sucesos.sucesos")
      .set({ ...columnas(despues, validado), ...ubicacion })
      .where("id", "=", id)
      .execute();
    if (conductor) {
      await exigirLegajoDelArrollamiento(trx, id, conductor.legajo ?? null);
      await guardarPersona(deps, trx, usuario, id, "conductor", conductor);
    }
    if (jefeTren) await guardarPersona(deps, trx, usuario, id, "jefe_tren", jefeTren);

    const intermedio = sucesoDe(await leerFila(trx, id));
    const cambiados = [
      ...camposCambiados(comparable(anterior), comparable(intermedio)),
      ...(conductor ? ["conductor"] : []),
      ...(jefeTren ? ["jefeTren"] : []),
    ];
    if (cambiados.length === 0) return conInvestigacion(trx, anterior);

    await trx
      .updateTable("sucesos.sucesos")
      .set({ version: sql<number>`version + 1`, actualizado_en: sql<Date>`now()` })
      .where("id", "=", id)
      .execute();
    const nueva = await leerFila(trx, id);
    await sincronizarRelojes(deps, trx, nueva);
    // REQ-SUC-028: lo que la estadística por convenio suma del suceso, desde ahora (la de un corte anterior no cambia).
    await actualizarDatosDelVinculo(deps, trx, id);
    const suceso = sucesoDe(nueva);
    await auditarCambio(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      de: "suceso",
      origen: { tabla: "sucesos", id },
      dueno: { sucesoId: id },
      antes: anterior,
      despues: suceso,
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.sucesoActualizado,
      datos: { ...fotoDe(suceso), cambios: cambiados },
    });
    // Una reclasificación puede dejar ver que fue en un paso a nivel (REQ-SUC-032).
    await emitirOrdenesDePaso(deps, trx, usuario, id);
    // O un arrollamiento, o completar el legajo del conductor (REQ-SUC-026).
    await registrarArrollamientoSiCorresponde(deps, trx, usuario, id);
    return conInvestigacion(trx, suceso);
  });
}

/**
 * Paso a «informado» (REQ-SUC-001; SO-PE-001 V.1.1.1): solo sin datos faltantes, o con cada uno marcado «no aplica»
 * con su fundamento. Si falta alguno, 422 con la lista.
 */
export async function informarSuceso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  id: string,
  pedido: { version: number },
): Promise<SucesoConInvestigacion> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeSucesos(trx).where("s.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (pedido.version !== fila.version) throw versionCambiada();
    if (fila.estado !== "registrado") {
      throw new ErrorDeDominio({
        codigo: "conflicto",
        titulo: "El suceso ya fue informado",
        estado: 409,
        detalle: `Está ${fila.estado.replace("_", " ")}`,
      });
    }
    if (fila.datos_faltantes.length > 0) {
      throw faltantesComoError(fila.datos_faltantes, "El suceso no pasa a «informado» mientras falte un dato");
    }
    const anterior = sucesoDe(fila);
    await trx
      .updateTable("sucesos.sucesos")
      .set({ estado: "informado", version: sql<number>`version + 1`, actualizado_en: sql<Date>`now()` })
      .where("id", "=", id)
      .execute();
    const suceso = sucesoDe(await leerFila(trx, id));
    await auditarCambio(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      de: "suceso",
      origen: { tabla: "sucesos", id },
      dueno: { sucesoId: id },
      antes: anterior,
      despues: suceso,
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.sucesoActualizado,
      datos: { ...fotoDe(suceso), cambios: ["estado"] },
    });
    return conInvestigacion(trx, suceso);
  });
}
