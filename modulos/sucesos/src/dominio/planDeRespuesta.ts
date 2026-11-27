// Plan de respuesta ante emergencias (PRE): qué versión rige, sus revisiones, los simulacros y la capacitación anual
// (REQ-SUC-019 a REQ-SUC-022; contrato 7.6.2; técnico 8.1). Reglas puras: la fecha de «hoy» y la hora actual entran
// como parámetro (en la aplicación salen del `Reloj` inyectado), nunca de `new Date()`.
import { ErrorDeDominio } from "@crm/nucleo";
import { crearReloj, type EstadoReloj, esFechaCivil, evaluarReloj, fechaCivilAR, inicioDelDiaAR } from "@crm/plazos";

export type ErrorDeCampo = { campo: string; mensaje: string };

/**
 * Técnico 8.1.6 y anexo 1: mientras el concesionario no presente su propio PRE, rige el de BCyL (norma SO-001 y
 * procedimiento SO-PE-001).
 */
export const ANEXO_1 = ["SO-001", "SO-PE-001"] as const;

/** Contrato 7.6.2.3 y técnico 8.1.4: el PRE se revisa al menos una vez por año. */
export const MESES_ENTRE_REVISIONES = 12;
/** Contrato 7.6.2.4: simulacros periódicos; se toma al menos uno por año («Interpretación: validar con el asesor»). */
export const MESES_ENTRE_SIMULACROS = 12;
/** Días antes del vencimiento en que los relojes anuales empiezan a avisar, si la configuración no dice otra cosa. */
export const AVISO_POR_DEFECTO_DIAS = 30;

/** Técnico 8.1.4: revisión ante cambios significativos en la infraestructura o en la operación. */
export const TIPOS_DE_CAMBIO = ["infraestructura", "operacion"] as const;
export type TipoDeCambio = (typeof TIPOS_DE_CAMBIO)[number];

/** Contrato 7.6.2.4: los simulacros se hacen con los operadores y los organismos públicos; también participa personal propio. */
export const TIPOS_DE_PARTICIPANTE = ["operador", "organismo", "propio"] as const;
export type TipoDeParticipante = (typeof TIPOS_DE_PARTICIPANTE)[number];

export const ESTADOS_DE_ACCION = ["pendiente", "cumplida"] as const;
export type EstadoDeAccion = (typeof ESTADOS_DE_ACCION)[number];

/** Técnico 8.1.7 inc. 3: se capacita al personal operativo y jerárquico. */
export const CATEGORIAS_DE_PERSONAL = ["operativo", "jerarquico"] as const;
export type CategoriaDePersonal = (typeof CATEGORIAS_DE_PERSONAL)[number];

const CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const HUELLA = /^[0-9a-f]{64}$/;

const vacio = (texto: string | null | undefined) => !texto || texto.trim() === "";

function texto(errores: ErrorDeCampo[], campo: string, valor: string, mensaje: string, maximo = 4000) {
  if (vacio(valor)) errores.push({ campo, mensaje });
  else if (valor.length > maximo) errores.push({ campo, mensaje: `Hasta ${maximo} caracteres` });
}

/** Una fecha `AAAA-MM-DD` válida, no posterior a hoy: lo registrado ya pasó. */
function fechaPasada(errores: ErrorDeCampo[], campo: string, fecha: string, hoy: string, que: string) {
  if (!esFechaCivil(fecha)) errores.push({ campo, mensaje: "Fecha AAAA-MM-DD válida" });
  else if (fecha > hoy) errores.push({ campo, mensaje: `${que} no puede ser futura` });
}

/** Lanza un ErrorDeDominio 422 con todas las faltas juntas. */
export function exigirSinErrores(errores: readonly ErrorDeCampo[], que: string): void {
  if (errores.length === 0) return;
  throw new ErrorDeDominio({
    codigo: "plan-de-respuesta-invalido",
    titulo: `${que} no cumple con el plan de respuesta`,
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores: [...errores],
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Versiones del PRE (REQ-SUC-019 y REQ-SUC-020)

export type DatosDeVersion = {
  titulo: string;
  /** Referencia del documento del PRE (código y revisión). */
  documento: string;
  /** Fecha de la revisión que dio lugar a esta versión. */
  revisadaEl: string;
  motivo: string;
  responsable: string;
  /** Desde cuándo rige, una vez comunicada a la CNRT. */
  vigenteDesde: string;
};

/** Contrato 7.6.2.3: cada revisión queda como versión, con su fecha, su motivo y su responsable. */
export function erroresDeVersion(datos: DatosDeVersion, hoy: string): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  texto(errores, "titulo", datos.titulo, "Título del PRE", 400);
  texto(errores, "documento", datos.documento, "Referencia del documento del PRE", 400);
  fechaPasada(errores, "revisadaEl", datos.revisadaEl, hoy, "La revisión");
  texto(errores, "motivo", datos.motivo, "Motivo de la revisión (anual o cambio significativo)");
  texto(errores, "responsable", datos.responsable, "Responsable de la revisión", 200);
  if (!esFechaCivil(datos.vigenteDesde)) errores.push({ campo: "vigenteDesde", mensaje: "Fecha AAAA-MM-DD válida" });
  else if (esFechaCivil(datos.revisadaEl) && datos.vigenteDesde < datos.revisadaEl) {
    errores.push({ campo: "vigenteDesde", mensaje: "Una versión no rige antes de su revisión" });
  }
  return errores;
}

export type Comunicacion = { comunicadaEl: string; constancia: string };

/** Contrato 7.6.2.1: el PRE se comunica a la CNRT; queda la fecha y la constancia. */
export function erroresDeComunicacion(
  datos: Comunicacion,
  version: Pick<DatosDeVersion, "revisadaEl">,
  hoy: string,
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  fechaPasada(errores, "comunicadaEl", datos.comunicadaEl, hoy, "La comunicación");
  if (esFechaCivil(datos.comunicadaEl) && datos.comunicadaEl < version.revisadaEl) {
    errores.push({ campo: "comunicadaEl", mensaje: "No se comunica antes de revisarse" });
  }
  texto(errores, "constancia", datos.constancia, "Constancia de la comunicación a la CNRT", 400);
  return errores;
}

export type Coordinacion = { operador: string; coordinadaEl: string; constancia: string };

/** Contrato 7.6.2.2: el PRE se coordina con cada operador; queda la fecha y la constancia. */
export function erroresDeCoordinacion(
  datos: Coordinacion,
  version: Pick<DatosDeVersion, "revisadaEl">,
  hoy: string,
): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  texto(errores, "operador", datos.operador, "Operador con el que se coordinó", 200);
  fechaPasada(errores, "coordinadaEl", datos.coordinadaEl, hoy, "La coordinación");
  if (esFechaCivil(datos.coordinadaEl) && datos.coordinadaEl < version.revisadaEl) {
    errores.push({ campo: "coordinadaEl", mensaje: "No se coordina una versión antes de revisarla" });
  }
  texto(errores, "constancia", datos.constancia, "Constancia de la coordinación", 400);
  return errores;
}

export type VersionParaVigencia = { numero: number; vigenteDesde: string; comunicadaEl: string | null };

export type PlanVigente<V extends VersionParaVigencia> =
  | { origen: "propio"; version: V; documentos: null }
  | { origen: "anexo_1"; version: null; documentos: typeof ANEXO_1 };

/**
 * Qué PRE rige en una fecha (contrato 7.6.2.1; técnico 8.1.6): la última versión propia comunicada a la CNRT a esa
 * fecha cuya vigencia ya empezó (la de vigencia más reciente; a igual vigencia, la de número mayor). Sin ninguna,
 * rige el del anexo 1.
 */
export function planVigente<V extends VersionParaVigencia>(versiones: readonly V[], fecha: string): PlanVigente<V> {
  const candidatas = versiones.filter(
    (v) => v.comunicadaEl !== null && v.comunicadaEl <= fecha && v.vigenteDesde <= fecha,
  );
  const vigente = candidatas.reduce<V | null>((mejor, v) => {
    if (!mejor) return v;
    if (v.vigenteDesde !== mejor.vigenteDesde) return v.vigenteDesde > mejor.vigenteDesde ? v : mejor;
    return v.numero > mejor.numero ? v : mejor;
  }, null);
  return vigente
    ? { origen: "propio", version: vigente, documentos: null }
    : { origen: "anexo_1", version: null, documentos: ANEXO_1 };
}

// ---------------------------------------------------------------------------------------------------------------
// Relojes anuales (REQ-SUC-020 y REQ-SUC-021)

/**
 * Suma meses a una fecha civil. Si el día no existe en el mes de llegada (un 29 de febrero, un 31), queda el último
 * día de ese mes: el plazo vence dentro del mes que corresponde y nunca después.
 */
export function sumarMeses(fecha: string, meses: number): string {
  const [anio, mes, dia] = fecha.split("-").map(Number) as [number, number, number];
  const total = anio * 12 + (mes - 1) + meses;
  const anioNuevo = Math.floor(total / 12);
  const mesNuevo = (total % 12) + 1;
  const ultimo = new Date(Date.UTC(anioNuevo, mesNuevo, 0)).getUTCDate();
  const d = Math.min(dia, ultimo);
  return `${String(anioNuevo).padStart(4, "0")}-${String(mesNuevo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

const DIA_MS = 86_400_000;

export type RelojAnual = {
  /** Fecha desde la que corre: el último registro o, si no hay, la toma de posesión. */
  base: string;
  /** Último instante dentro del plazo (fin del día, hora argentina). */
  vence: Date;
  avisoDesde: Date;
  estado: Exclude<EstadoReloj, "cumplido">;
};

/**
 * Reloj de una obligación anual (revisión del PRE, simulacro): vence a los 12 meses de la última vez que se cumplió,
 * al final de ese día, y avisa desde `avisoDiasAntes` días antes. Sin ningún registro, corre desde la toma de
 * posesión: desde ahí rige el PRE del anexo 1 y empieza la obligación. El plazo en días lo cuenta `@crm/plazos`.
 */
export function relojAnual(
  datos: { ultima: string | null; tomaDePosesion: Date; meses?: number; avisoDiasAntes?: number },
  ahora: Date,
): RelojAnual {
  const dias = datos.avisoDiasAntes ?? AVISO_POR_DEFECTO_DIAS;
  if (!(Number.isFinite(dias) && dias >= 0)) throw new Error(`Anticipación del aviso inválida: ${dias} días`);
  const base = datos.ultima ?? fechaCivilAR(datos.tomaDePosesion);
  const limite = sumarMeses(base, datos.meses ?? 12);
  const cantidad = Math.round((Date.parse(`${limite}T12:00:00Z`) - Date.parse(`${base}T12:00:00Z`)) / DIA_MS);
  const reloj = crearReloj({
    inicio: inicioDelDiaAR(base),
    plazo: { unidad: "dias_corridos", cantidad },
    umbral: { horasAntes: dias * 24 },
  });
  const { estado } = evaluarReloj(reloj, ahora);
  return {
    base,
    vence: reloj.vencimiento,
    avisoDesde: reloj.avisoDesde,
    estado: estado === "cumplido" ? "en_curso" : estado,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Cambios significativos (REQ-SUC-020)

export type DatosDeCambio = { tipo: TipoDeCambio; descripcion: string; ocurridoEl: string };

/** Técnico 8.1.4: un cambio significativo en la infraestructura o la operación abre una revisión pendiente. */
export function erroresDeCambioSignificativo(datos: DatosDeCambio, hoy: string): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!(TIPOS_DE_CAMBIO as readonly string[]).includes(datos.tipo)) {
    errores.push({ campo: "tipo", mensaje: "Cambio en la infraestructura o en la operación (técnico 8.1.4)" });
  }
  texto(errores, "descripcion", datos.descripcion, "Qué cambió");
  fechaPasada(errores, "ocurridoEl", datos.ocurridoEl, hoy, "El cambio");
  return errores;
}

// ---------------------------------------------------------------------------------------------------------------
// Simulacros (REQ-SUC-021)

export type Participante = { tipo: TipoDeParticipante; nombre: string };
export type Evidencia = { referencia: string; huella?: string | null | undefined };
export type AccionDerivada = {
  descripcion: string;
  responsable: string;
  /** Fecha `AAAA-MM-DD` comprometida, o null si no se fijó. */
  vence: string | null;
  estado: EstadoDeAccion;
  evidencia: Evidencia | null;
};

export type DatosDeSimulacro = {
  linea: string;
  ramal: string;
  km: number;
  fecha: string;
  escenario: string;
  participantes: readonly Participante[];
  resultados: string;
  acciones: readonly AccionDerivada[];
};

/**
 * Contrato 7.6.2.4 y técnico 8.1.5: cada simulacro registra fecha, escenario, participantes (con al menos un operador
 * u organismo público), resultados y acciones derivadas; una acción cumplida lleva su evidencia.
 */
export function erroresDeSimulacro(datos: DatosDeSimulacro, hoy: string): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!CODIGO.test(datos.linea)) errores.push({ campo: "linea", mensaje: "Código de línea" });
  if (!CODIGO.test(datos.ramal)) errores.push({ campo: "ramal", mensaje: "Código de ramal" });
  if (!(Number.isFinite(datos.km) && datos.km >= 0)) errores.push({ campo: "km", mensaje: "Km no negativo" });
  fechaPasada(errores, "fecha", datos.fecha, hoy, "La fecha del simulacro");
  texto(errores, "escenario", datos.escenario, "Escenario simulado");
  datos.participantes.forEach((p, i) => {
    if (!(TIPOS_DE_PARTICIPANTE as readonly string[]).includes(p.tipo)) {
      errores.push({ campo: `participantes/${i}/tipo`, mensaje: "Operador, organismo o personal propio" });
    }
    texto(errores, `participantes/${i}/nombre`, p.nombre, "Nombre del participante", 200);
  });
  if (!datos.participantes.some((p) => p.tipo === "operador" || p.tipo === "organismo")) {
    errores.push({
      campo: "participantes",
      mensaje: "Al menos un operador u organismo público (contrato 7.6.2.4)",
    });
  }
  texto(errores, "resultados", datos.resultados, "Resultados del simulacro");
  datos.acciones.forEach((a, i) => {
    const campo = `acciones/${i}`;
    texto(errores, `${campo}/descripcion`, a.descripcion, "Qué hay que hacer");
    texto(errores, `${campo}/responsable`, a.responsable, "Responsable de la acción", 200);
    if (a.vence !== null && !esFechaCivil(a.vence)) {
      errores.push({ campo: `${campo}/vence`, mensaje: "Fecha AAAA-MM-DD válida" });
    }
    if (!(ESTADOS_DE_ACCION as readonly string[]).includes(a.estado)) {
      errores.push({ campo: `${campo}/estado`, mensaje: "Pendiente o cumplida" });
    }
    if (a.evidencia) {
      texto(errores, `${campo}/evidencia/referencia`, a.evidencia.referencia, "Referencia de la evidencia", 400);
      if (a.evidencia.huella != null && !HUELLA.test(a.evidencia.huella)) {
        errores.push({ campo: `${campo}/evidencia/huella`, mensaje: "SHA-256 en hexadecimal (64 caracteres)" });
      }
    } else if (a.estado === "cumplida") {
      errores.push({ campo: `${campo}/evidencia`, mensaje: "Una acción cumplida lleva su evidencia" });
    }
  });
  return errores;
}

// ---------------------------------------------------------------------------------------------------------------
// Personal alcanzado y capacitaciones (REQ-SUC-022)

export type DatosDePersonal = { linea: string; legajo: string; nombre: string; categoria: CategoriaDePersonal };

export function erroresDePersonal(datos: DatosDePersonal): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!CODIGO.test(datos.linea)) errores.push({ campo: "linea", mensaje: "Código de línea" });
  texto(errores, "legajo", datos.legajo, "Legajo", 40);
  texto(errores, "nombre", datos.nombre, "Nombre y apellido", 200);
  if (!(CATEGORIAS_DE_PERSONAL as readonly string[]).includes(datos.categoria)) {
    errores.push({ campo: "categoria", mensaje: "Personal operativo o jerárquico (técnico 8.1.7 inc. 3)" });
  }
  return errores;
}

export type DatosDeCapacitacion = {
  linea: string;
  fecha: string;
  contenido: string;
  instructor: string;
  /** Legajos de quienes asistieron. */
  asistentes: readonly string[];
  /** Referencia de la constancia (acta, planilla firmada). */
  constancia: string;
};

/** Técnico 8.1.7 inc. 3: cada capacitación registra fecha, contenido, instructor, asistentes y constancia. */
export function erroresDeCapacitacion(datos: DatosDeCapacitacion, hoy: string): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!CODIGO.test(datos.linea)) errores.push({ campo: "linea", mensaje: "Código de línea" });
  fechaPasada(errores, "fecha", datos.fecha, hoy, "La fecha de la capacitación");
  texto(errores, "contenido", datos.contenido, "Contenido de la capacitación");
  texto(errores, "instructor", datos.instructor, "Instructor", 200);
  if (datos.asistentes.length === 0) errores.push({ campo: "asistentes", mensaje: "Al menos un asistente" });
  else if (datos.asistentes.some((l) => vacio(l))) errores.push({ campo: "asistentes", mensaje: "Legajos sin vacíos" });
  else if (new Set(datos.asistentes).size !== datos.asistentes.length) {
    errores.push({ campo: "asistentes", mensaje: "Cada asistente una sola vez" });
  }
  texto(errores, "constancia", datos.constancia, "Constancia de la capacitación", 400);
  return errores;
}

export type PersonalAlcanzado = {
  legajo: string;
  nombre: string;
  categoria: CategoriaDePersonal;
  activo: boolean;
  linea: string;
};

/**
 * Técnico 8.1.7 inc. 3: al cierre del año calendario, el personal operativo y jerárquico activo que no tuvo ninguna
 * capacitación en el PRE ese año, ordenado por legajo.
 */
export function faltantesDeCapacitacion<P extends PersonalAlcanzado>(
  personal: readonly P[],
  capacitaciones: readonly { fecha: string; asistentes: readonly string[] }[],
  anio: number,
): P[] {
  const prefijo = `${String(anio).padStart(4, "0")}-`;
  const capacitados = new Set(capacitaciones.filter((c) => c.fecha.startsWith(prefijo)).flatMap((c) => c.asistentes));
  return personal
    .filter((p) => p.activo && (CATEGORIAS_DE_PERSONAL as readonly string[]).includes(p.categoria))
    .filter((p) => !capacitados.has(p.legajo))
    .sort((a, b) => (a.legajo < b.legajo ? -1 : a.legajo > b.legajo ? 1 : 0));
}

export type CapacitacionExportada = {
  id: string;
  empresaId: string;
  linea: string;
  fecha: string;
  contenido: string;
  instructor: string;
  constancia: string;
  /** Nombre y categoría salen del padrón; null si el legajo ya no figura en él. */
  asistentes: { legajo: string; nombre: string | null; categoria: string | null }[];
};

export const COLUMNAS_DEL_CSV = [
  "capacitacion_id",
  "empresa_id",
  "linea",
  "fecha",
  "contenido",
  "instructor",
  "constancia",
  "legajo",
  "nombre",
  "categoria",
] as const;

/** Una celda CSV (RFC 4180). Lo que una planilla tomaría como fórmula lleva un apóstrofo adelante. */
function celda(valor: string | null): string {
  if (valor === null) return "";
  const seguro = /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
  return /[",\r\n]/.test(seguro) ? `"${seguro.replaceAll('"', '""')}"` : seguro;
}

/** Técnico 8.1.7 inc. 3: el registro de capacitaciones de un año, para la CNRT, con una fila por asistente. */
export function capacitacionesEnCsv(capacitaciones: readonly CapacitacionExportada[]): string {
  const filas = [COLUMNAS_DEL_CSV.join(",")];
  for (const c of capacitaciones) {
    for (const a of c.asistentes) {
      filas.push(
        [c.id, c.empresaId, c.linea, c.fecha, c.contenido, c.instructor, c.constancia, a.legajo, a.nombre, a.categoria]
          .map(celda)
          .join(","),
      );
    }
  }
  return `${filas.join("\r\n")}\r\n`;
}
