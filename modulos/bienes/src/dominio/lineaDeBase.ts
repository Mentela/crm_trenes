// Reglas puras del inventario inicial firmado en el Acta de TdP (REQ-BIE-006) y de la línea de base de los dos primeros
// años (REQ-BIE-007).
//
// Contrato 5.4.2 y 1.1.1.158: el Acta de Toma de Posesión la firman el concesionario, el Concedente y BCyL, y va
// acompañada del inventario de la cláusula 6.1 firmado por representantes de las partes. Ese inventario se congela: un
// contenido fijo, identificable por la huella SHA-256 de su JSON canónico, que los cambios posteriores del inventario
// vivo no alteran.
//
// Contrato 9.6.7 y técnico 26.2.6 (anexo IV 5, regla general; circular 5, consultas 121 a 125): durante los primeros 2
// años desde la TdP el concesionario conserva las condiciones iniciales de los bienes y solo se le sanciona lo que
// modifique las condiciones relevadas en los inventarios de inicio. El inventario inicial es la línea de base legal.
import { ErrorDeDominio } from "@crm/nucleo";
import { type ErrorDeCampo, ESTADOS_DE_BIEN, type EstadoDeBien, esEstadoDeBien, fechaValida } from "./bienes.ts";
import type { Existencia } from "./relevamiento.ts";

/** Contrato 5.4.2: las tres partes que firman el Acta de TdP y el inventario que la acompaña. */
export const PARTES_DEL_ACTA = ["concesionario", "concedente", "bcyl"] as const;

export type ParteDelActa = (typeof PARTES_DEL_ACTA)[number];

/** La constancia de firma de una parte: quién firmó, en representación de qué y cuándo. */
export type FirmaDelActa = { parte: ParteDelActa; firmante: string; representacion: string; fecha: string };

export type DatosDelActa = {
  /** AAAA-MM-DD del Acta de TdP: desde ahí corren los 2 años del contrato 9.6.7. */
  fechaDelActa: string;
  /** Número o identificación del acta. */
  referenciaDelActa: string;
  firmas: FirmaDelActa[];
};

/** Lo que llega del pedido: cualquier campo puede faltar; la validación los informa todos juntos. */
export type EntradaDelActa = {
  fechaDelActa?: string | null;
  referenciaDelActa?: string | null;
  firmas?:
    | { parte?: string | null; firmante?: string | null; representacion?: string | null; fecha?: string | null }[]
    | null;
};

const texto = (valor: string | null | undefined) =>
  valor === null || valor === undefined ? null : valor.trim() || null;
const esParte = (valor: string): valor is ParteDelActa => (PARTES_DEL_ACTA as readonly string[]).includes(valor);

/**
 * Valida el acta y las constancias de firma (REQ-BIE-006): la fecha del acta (no futura), su referencia y una firma de
 * cada una de las tres partes, con el firmante, a quién representa y la fecha (no antes del acta ni futura). Con alguna
 * falta, un 422 `acta-invalida` con todas en `errores`.
 */
export function validarActa(entrada: EntradaDelActa, hoy: string): DatosDelActa {
  const errores: ErrorDeCampo[] = [];
  const fechaDelActa = entrada.fechaDelActa ?? null;
  const fechaUtil = fechaDelActa !== null && fechaValida(fechaDelActa) && fechaDelActa <= hoy;
  if (fechaDelActa === null || !fechaValida(fechaDelActa)) {
    errores.push({ campo: "fechaDelActa", mensaje: "Fecha AAAA-MM-DD del Acta de TdP" });
  } else if (fechaDelActa > hoy) {
    errores.push({ campo: "fechaDelActa", mensaje: "El acta no puede tener fecha futura" });
  }
  const referenciaDelActa = texto(entrada.referenciaDelActa);
  if (referenciaDelActa === null || referenciaDelActa.length > 300) {
    errores.push({ campo: "referenciaDelActa", mensaje: "Número o identificación del acta, hasta 300 caracteres" });
  }

  const firmas: FirmaDelActa[] = [];
  const vistas = new Set<string>();
  (entrada.firmas ?? []).forEach((firma, i) => {
    const campo = (nombre: string) => `firmas/${i}/${nombre}`;
    const parte = firma.parte ?? "";
    if (!esParte(parte)) {
      errores.push({ campo: campo("parte"), mensaje: `Una de: ${PARTES_DEL_ACTA.join(", ")} (contrato 5.4.2)` });
    } else if (vistas.has(parte)) {
      errores.push({ campo: campo("parte"), mensaje: "Una sola firma por parte" });
    }
    vistas.add(parte);
    const firmante = texto(firma.firmante);
    if (firmante === null || firmante.length > 300) {
      errores.push({ campo: campo("firmante"), mensaje: "Nombre y documento de quien firma, hasta 300 caracteres" });
    }
    const representacion = texto(firma.representacion);
    if (representacion === null || representacion.length > 300) {
      errores.push({ campo: campo("representacion"), mensaje: "Cargo o poder con que firma, hasta 300 caracteres" });
    }
    const fecha = firma.fecha ?? null;
    if (fecha === null || !fechaValida(fecha) || fecha > hoy) {
      errores.push({ campo: campo("fecha"), mensaje: "Fecha AAAA-MM-DD de la firma, no futura" });
    } else if (fechaUtil && fecha < (fechaDelActa as string)) {
      errores.push({ campo: campo("fecha"), mensaje: "La firma va con el acta: no antes del acta" });
    }
    if (esParte(parte) && firmante && representacion && fecha) firmas.push({ parte, firmante, representacion, fecha });
  });
  for (const parte of PARTES_DEL_ACTA) {
    if (!vistas.has(parte)) errores.push({ campo: `firmas/${parte}`, mensaje: "Falta la firma de esta parte (5.4.2)" });
  }

  if (errores.length > 0) {
    throw new ErrorDeDominio({
      codigo: "acta-invalida",
      titulo: "El acta no tiene lo que pide el contrato 5.4.2",
      estado: 422,
      detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
      errores,
    });
  }
  return { fechaDelActa: fechaDelActa as string, referenciaDelActa: referenciaDelActa as string, firmas };
}

/** Contrato 9.6.7 y técnico 26.2.6: los primeros 2 años desde la TdP. */
export const ANIOS_DE_LA_LINEA_DE_BASE = 2;

/**
 * Fin de la línea de base (AAAA-MM-DD, exclusive): el mismo día y mes 2 años después de la TdP. Si la TdP fue un 29 de
 * febrero y el aniversario no es bisiesto, el 1 de marzo (interpretación: validar con el asesor).
 */
export function finDeLaLineaDeBase(fechaDelActa: string): string {
  const [anio, mes, dia] = fechaDelActa.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(anio + ANIOS_DE_LA_LINEA_DE_BASE, mes - 1, dia)).toISOString().slice(0, 10);
}

/** Si una fecha cae en los 2 años desde la TdP: desde el día del acta, inclusive, hasta el aniversario, exclusive. */
export const dentroDeLaLineaDeBase = (fechaDelActa: string, fecha: string): boolean =>
  fecha >= fechaDelActa && fecha < finDeLaLineaDeBase(fechaDelActa);

/** Cómo estaba un bien en el inventario inicial congelado: su existencia relevada y su estado. */
export type EstadoInicial = { existencia: Existencia; estado: EstadoDeBien | null };

/** Posición en la escala: cuanto más alta, peor (`ESTADOS_DE_BIEN` va de mejor a peor). */
const gravedad = (estado: EstadoDeBien) => ESTADOS_DE_BIEN.indexOf(estado);

/** El peor de dos estados; si falta uno, el otro. */
const peor = (a: EstadoDeBien | null, b: EstadoDeBien | null): EstadoDeBien | null =>
  a === null ? b : b === null ? a : gravedad(b) > gravedad(a) ? b : a;

export type ComparacionConElInicio = {
  /** Si hay con qué comparar: el estado de los dos lados, o un bien que ya faltaba al inicio. */
  comparable: boolean;
  /** «Deterioro respecto del inicio»: solo un estado peor que el inicial (contrato 9.6.7). */
  deterioro: boolean;
};

/**
 * Compara el estado actual de un bien con el del inventario inicial (REQ-BIE-007): solo un estado peor es «deterioro
 * respecto del inicio». Un bien que ya faltaba al inicio no puede estar peor que como se recibió. Sin el estado de uno
 * de los dos lados no hay comparación: no se marca deterioro, pero tampoco hay escudo (ver `calificarReclamo`).
 */
export function compararConElInicio(inicial: EstadoInicial, actual: EstadoDeBien | null): ComparacionConElInicio {
  if (inicial.existencia === "faltante") return { comparable: true, deterioro: false };
  if (inicial.estado === null || actual === null) return { comparable: false, deterioro: false };
  return { comparable: true, deterioro: gravedad(actual) > gravedad(inicial.estado) };
}

/** La cita que acompaña la calificación de un reclamo en la línea de base. */
export const CITA_DEL_9_6_7 =
  "Contrato 9.6.7 (y técnico 26.2.6): durante los primeros 2 años desde la Toma de Posesión solo se sanciona lo que " +
  "modifique las condiciones relevadas en los inventarios de inicio";

export const CALIFICACIONES_DE_RECLAMO = [
  "no_sancionable",
  "pendiente_de_constatacion",
  "deterioro_respecto_del_inicio",
  "fuera_de_la_linea_de_base",
  "sin_linea_de_base",
] as const;

export type CalificacionDeReclamo = (typeof CALIFICACIONES_DE_RECLAMO)[number];

export type EvaluacionDeReclamo = {
  calificacion: CalificacionDeReclamo;
  /**
   * Solo `true` cuando el contrato 9.6.7 lo deja fuera de sanción: dentro de los 2 años, sin deterioro y con el estado
   * constatado por la AC.
   */
  noSancionable: boolean;
  /** La cita del 9.6.7 cuando el reclamo cae en la línea de base; `null` si no. */
  cita: string | null;
  detalle: string;
};

/**
 * Califica un reclamo de la AC sobre un bien (REQ-BIE-007; contrato 9.6.7): dentro de los 2 años desde la TdP, sobre un
 * bien sin deterioro respecto del inventario inicial, queda «no sancionable» con la cita del 9.6.7 si la AC constató el
 * estado (si no, «pendiente de constatación»); con deterioro, es sancionable por el deterioro. Fuera de los 2 años rige el régimen general (anexo IV). Sin inventario inicial
 * congelado, sin el bien en él o sin el estado para comparar, el sistema no lo califica: lo tiene que mirar una persona.
 *
 * El estado al reclamo es el peor entre el que constata la AC en el reclamo (`constatado`) y el del maestro a esa fecha
 * (`actual`, cargado por el concesionario): el que se beneficia del escudo no puede taparlo con lo que carga él
 * (interpretación conservadora, validar con el asesor). Sin constatación de la AC, el maestro alcanza para marcar el
 * deterioro que el concesionario mismo cargó, pero no para dar el escudo: el reclamo queda «pendiente de constatación»
 * (decisión de Lorenzo del 2026-12-01, opción A de la revisión de la PR #173).
 */
export function calificarReclamo(datos: {
  fecha: string;
  lineaDeBase: { fechaDelActa: string; inicial: EstadoInicial } | null;
  actual: EstadoDeBien | null;
  constatado?: EstadoDeBien | null;
}): EvaluacionDeReclamo {
  const { fecha, lineaDeBase } = datos;
  const constatado = datos.constatado ?? null;
  const actual = peor(datos.actual, constatado);
  const origen =
    constatado === null
      ? " (sin estado constatado por la AC: es el estado cargado en el maestro por el concesionario)"
      : ` (constatado por la AC: ${constatado}; en el maestro: ${datos.actual ?? "sin estado"})`;
  if (lineaDeBase === null) {
    return {
      calificacion: "sin_linea_de_base",
      noSancionable: false,
      cita: null,
      detalle: "El bien no está en un inventario inicial congelado: no hay línea de base con qué comparar",
    };
  }
  if (!dentroDeLaLineaDeBase(lineaDeBase.fechaDelActa, fecha)) {
    return {
      calificacion: "fuera_de_la_linea_de_base",
      noSancionable: false,
      cita: null,
      detalle:
        `El reclamo es del ${fecha}, fuera de los 2 años desde la TdP (${lineaDeBase.fechaDelActa} al ` +
        `${finDeLaLineaDeBase(lineaDeBase.fechaDelActa)}, exclusive): rige el régimen general del anexo IV`,
    };
  }
  const { comparable, deterioro } = compararConElInicio(lineaDeBase.inicial, actual);
  const inicial =
    lineaDeBase.inicial.existencia === "faltante" ? "faltante" : (lineaDeBase.inicial.estado ?? "sin estado");
  if (!comparable) {
    return {
      calificacion: "sin_linea_de_base",
      noSancionable: false,
      cita: null,
      detalle: `Falta el estado del bien para comparar (inicial: ${inicial}; al ${fecha}: ${actual ?? "sin estado"})${origen}`,
    };
  }
  if (deterioro) {
    return {
      calificacion: "deterioro_respecto_del_inicio",
      noSancionable: false,
      cita: CITA_DEL_9_6_7,
      detalle: `Deterioro respecto del inicio: ${inicial} en el inventario inicial, ${actual} al ${fecha}${origen}`,
    };
  }
  // Contrato 9.6.7 y anexo IV 5 (regla general): el escudo protege «las condiciones relevadas en los inventarios de
  // inicio»; que no se modificaron lo dice la AC, no el estado que carga el concesionario. Sin su constatación, el reclamo
  // queda pendiente: ni no sancionable ni sancionable (opción A, Lorenzo, 2026-12-01).
  if (constatado === null) {
    return {
      calificacion: "pendiente_de_constatacion",
      noSancionable: false,
      cita: CITA_DEL_9_6_7,
      detalle:
        `Pendiente de constatación: sin deterioro según el maestro (${inicial} en el inventario inicial, ` +
        `${actual ?? "sin estado"} al ${fecha})${origen}; el escudo del 9.6.7 pide el estado constatado por la AC`,
    };
  }
  return {
    calificacion: "no_sancionable",
    noSancionable: true,
    cita: CITA_DEL_9_6_7,
    detalle: `Sin deterioro respecto del inicio: ${inicial} en el inventario inicial, ${actual ?? "sin estado"} al ${fecha}${origen}`,
  };
}

/**
 * Un reclamo de la AC sobre un bien, tal como se guarda. `estadoConstatado` es el estado en que la AC dice haber
 * encontrado el bien (la escala del estado); es opcional.
 */
export type DatosDeReclamo = {
  fecha: string;
  referencia: string;
  descripcion: string;
  estadoConstatado?: EstadoDeBien;
};

export type EntradaDeReclamo = {
  fecha?: string | null;
  referencia?: string | null;
  descripcion?: string | null;
  estadoConstatado?: string | null;
};

/**
 * Valida un reclamo de la AC: la fecha (AAAA-MM-DD, no futura), la referencia de la nota o el acta de la AC y qué
 * reclama; si viene, el estado que constata la AC, de la escala. Con alguna falta, un 422 `reclamo-invalido` con todas
 * en `errores`.
 */
export function validarReclamo(entrada: EntradaDeReclamo, hoy: string): DatosDeReclamo {
  const errores: ErrorDeCampo[] = [];
  const fecha = entrada.fecha ?? null;
  if (fecha === null || !fechaValida(fecha) || fecha > hoy) {
    errores.push({ campo: "fecha", mensaje: "Fecha AAAA-MM-DD del reclamo, no futura" });
  }
  const referencia = texto(entrada.referencia);
  if (referencia === null || referencia.length > 300) {
    errores.push({ campo: "referencia", mensaje: "Nota, acta o expediente de la AC, hasta 300 caracteres" });
  }
  const descripcion = texto(entrada.descripcion);
  if (descripcion === null || descripcion.length > 4000) {
    errores.push({ campo: "descripcion", mensaje: "Qué reclama la AC sobre el bien, hasta 4000 caracteres" });
  }
  const estadoConstatado = entrada.estadoConstatado ?? null;
  if (estadoConstatado !== null && !esEstadoDeBien(estadoConstatado)) {
    errores.push({ campo: "estadoConstatado", mensaje: `Uno de: ${ESTADOS_DE_BIEN.join(", ")}` });
  }
  if (errores.length > 0) {
    throw new ErrorDeDominio({
      codigo: "reclamo-invalido",
      titulo: "El reclamo no está completo",
      estado: 422,
      detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
      errores,
    });
  }
  return {
    fecha: fecha as string,
    referencia: referencia as string,
    descripcion: descripcion as string,
    ...(estadoConstatado === null ? {} : { estadoConstatado: estadoConstatado as EstadoDeBien }),
  };
}
