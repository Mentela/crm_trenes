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
import {
  aFechaArgentina,
  type ErrorDeCampo,
  ESTADOS_DE_BIEN,
  type EstadoDeBien,
  esEstadoDeBien,
  fechaValida,
} from "./bienes.ts";
import type { Existencia } from "./relevamiento.ts";

/** Contrato 5.4.2: las tres partes del Acta de TdP y del inventario que la acompaña (lo firman fuera del sistema). */
export const PARTES_DEL_ACTA = ["concesionario", "concedente", "bcyl"] as const;

export type ParteDelActa = (typeof PARTES_DEL_ACTA)[number];

export type DatosDelActa = {
  /** AAAA-MM-DD del Acta de TdP: desde ahí corren los 2 años del contrato 9.6.7. */
  fechaDelActa: string;
  /** Número o identificación del acta. */
  referenciaDelActa: string;
};

/** Lo que llega del pedido: cualquier campo puede faltar; la validación los informa todos juntos. */
export type EntradaDelActa = {
  fechaDelActa?: string | null;
  referenciaDelActa?: string | null;
};

export const texto = (valor: string | null | undefined) =>
  valor === null || valor === undefined ? null : valor.trim() || null;
export const esParte = (valor: string): valor is ParteDelActa => (PARTES_DEL_ACTA as readonly string[]).includes(valor);

/**
 * Valida los datos del acta con que se congela el inventario (REQ-BIE-006): la fecha del acta (no futura) y su
 * referencia. Las partes no van acá: ADR 0017 (opción A), el acta se firma fuera del sistema con la huella del contenido
 * congelado impresa, y quién firmó según el acta se registra al cargar el PDF (`dominio/actaDelInventario.ts`). Con
 * alguna falta, un 422 `acta-invalida` con todas en `errores`.
 */
export function validarActa(entrada: EntradaDelActa, hoy: string): DatosDelActa {
  const errores: ErrorDeCampo[] = [];
  const fechaDelActa = entrada.fechaDelActa ?? null;
  if (fechaDelActa === null || !fechaValida(fechaDelActa)) {
    errores.push({ campo: "fechaDelActa", mensaje: "Fecha AAAA-MM-DD del Acta de TdP" });
  } else if (fechaDelActa > hoy) {
    errores.push({ campo: "fechaDelActa", mensaje: "El acta no puede tener fecha futura" });
  }
  const referenciaDelActa = texto(entrada.referenciaDelActa);
  // PostgreSQL no guarda el carácter nulo.
  if (referenciaDelActa === null || referenciaDelActa.length > 300 || referenciaDelActa.includes("\0")) {
    errores.push({ campo: "referenciaDelActa", mensaje: "Número o identificación del acta, hasta 300 caracteres" });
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
  return { fechaDelActa: fechaDelActa as string, referenciaDelActa: referenciaDelActa as string };
}

/**
 * Contrato 5.4.1 y 5.4.2; PBCG 2.1.1.1: cada línea tiene una sola Acta de TdP, y con ella se congelan la red y el
 * inventario inicial. Si la red de la línea ya confirmó la suya con otra fecha u otra referencia, 409 con cuál es. Sin
 * acta en la red (`null`, y nada más que `null`) no hay con qué comparar. La misma regla con que la red compara la de
 * bienes: igualdad exacta, sin los espacios de los bordes, que ninguno de los dos guarda. Otras mayúsculas u otros
 * espacios adentro son otra acta.
 */
export function exigirLaDeLaRed(linea: string, acta: DatosDelActa, deLaRed: DatosDelActa | null): void {
  if (deLaRed === null) return;
  const { fechaDelActa, referenciaDelActa } = deLaRed;
  if (acta.fechaDelActa === fechaDelActa && acta.referenciaDelActa === referenciaDelActa.trim()) return;
  throw new ErrorDeDominio({
    codigo: "acta-distinta-de-la-de-la-red",
    titulo: "El acta no es la de la red",
    estado: 409,
    detalle:
      `La red de ${linea} se congeló con el acta «${referenciaDelActa}» del ${fechaDelActa}: el inventario inicial se ` +
      "congela con la misma (contrato 5.4.2). No se congeló nada",
  });
}

/** T1-458 (contrato 5.4.1 y 5.4.2): sin poder leer el acta de la red no se congela, como la red sin la de bienes. */
export const sinControlDeLaRed = () =>
  new ErrorDeDominio({
    codigo: "acta-de-la-red-sin-conexion",
    titulo: "No se puede comparar con el acta de la red",
    estado: 503,
    detalle:
      "No se guardó nada: el sistema no tiene conectada la lectura del acta de la red, y sin compararla no se congela " +
      "el inventario inicial",
  });

/** Contrato 9.6.7 y técnico 26.2.6: los primeros 2 años desde la TdP. */
export const ANIOS_DE_LA_LINEA_DE_BASE = 2;

/**
 * Fin de la línea de base (AAAA-MM-DD, exclusive): el mismo día y mes 2 años después de la TdP. Si la TdP fue un 29 de
 * febrero y el aniversario no es bisiesto, el 1 de marzo (interpretación: validar con el asesor). De una fecha de la que
 * no se puede calcular (`infinity`, que PostgreSQL admite en una fila reescrita), la misma fecha: la verificación tiene que
 * poder decir que no coincide (T1-372).
 */
export function finDeLaLineaDeBase(fechaDelActa: string): string {
  const acta = aFechaArgentina(fechaDelActa) ?? fechaDelActa;
  const [anio, mes, dia] = acta.split("-").map(Number) as [number, number, number];
  const fin = new Date(Date.UTC(anio + ANIOS_DE_LA_LINEA_DE_BASE, mes - 1, dia));
  return Number.isNaN(fin.getTime()) ? acta : fin.toISOString().slice(0, 10);
}

/**
 * Si una fecha cae en los 2 años desde la TdP: desde el día del acta, inclusive, hasta el aniversario, exclusive
 * (contrato 9.6.7). Las dos fechas se llevan antes a fecha argentina AAAA-MM-DD (T1-168): comparadas como texto, una
 * fecha con hora caería del lado equivocado del borde. Una fecha inválida no cae adentro.
 */
export function dentroDeLaLineaDeBase(fechaDelActa: string, fecha: string): boolean {
  const acta = aFechaArgentina(fechaDelActa);
  const dia = aFechaArgentina(fecha);
  if (acta === null || dia === null) return false;
  return dia >= acta && dia < finDeLaLineaDeBase(acta);
}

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
 * respecto del inicio». Un bien que ya faltaba al inicio y sigue faltando (sin estado) no puede estar peor que como se
 * recibió; si aparece con un estado, no hay con qué compararlo. Sin el estado de uno de los dos lados no hay
 * comparación: no se marca deterioro, pero tampoco hay escudo (ver `calificarReclamo`).
 */
export function compararConElInicio(inicial: EstadoInicial, actual: EstadoDeBien | null): ComparacionConElInicio {
  // Contrato 9.6.7: el escudo cubre «las condiciones relevadas en los inventarios de inicio». Un bien que faltaba y sigue
  // sin estado conserva la condición relevada; si aparece con un estado (cargado o constatado por la AC), no hay estado
  // inicial con qué compararlo (T1-168; como un bien sin estado inicial, decisión del 2026-12-01).
  if (inicial.existencia === "faltante") return { comparable: actual === null, deterioro: false };
  if (inicial.estado === null || actual === null) return { comparable: false, deterioro: false };
  return { comparable: true, deterioro: gravedad(actual) > gravedad(inicial.estado) };
}

/**
 * En qué se apoya el estado constatado de un reclamo (ADR 0017, A; T1-175): el acta de constatación de la AC adjunta,
 * con la huella SHA-256 de su PDF, y si ya la confirmó una persona distinta de quien la cargó. Sin respaldo, el estado
 * constatado (si vino) es solo lo que declaró quien cargó el reclamo.
 */
export type RespaldoDeLaConstatacion = {
  huellaDelActa: string;
  confirmada: boolean;
  /** T1-369: la fecha de la TdP que rige, si el acta está marcada y es anterior a ella (`tdpDeLaMarcaVigente`). */
  anteriorALaTdp?: string;
};

/** Lo que se dice de un acta con la marca vigente (contrato 9.6.7 y 5.4.2; T1-369); vacío si no la tiene. */
export const textoDeLaMarca = (respaldo: RespaldoDeLaConstatacion | null): string =>
  respaldo?.anteriorALaTdp === undefined
    ? ""
    : `, anterior al Acta de TdP que rige (${respaldo.anteriorALaTdp}), para revisión`;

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
   * constatado por la AC en el acta de constatación adjunta y confirmada por otra persona (ADR 0017; T1-175).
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
 *
 * ADR 0017 (A + D; T1-175): el escudo pide, además, el `respaldo` del estado constatado: el acta de constatación de la
 * AC adjunta con la huella de su PDF y confirmada por una persona distinta de quien la cargó. Un estado constatado sin
 * acta (lo que declara quien carga el reclamo) o con el acta sin confirmar deja el reclamo «pendiente de constatación»;
 * igual cuenta para marcar un deterioro, porque va contra quien lo declara.
 *
 * Revisión de la PR #248 (T1-175; decisión por delegación del 2026-12-09): con el acta adjunta, el estado `declarado` en
 * el alta del reclamo sigue contando para el deterioro. El estado que califica es el peor entre el del acta y el
 * declarado: un acta que carga el concesionario y confirma un colega no borra un deterioro que ya se declaró.
 *
 * T1-369 (contrato 9.6.7 y 5.4.2): un acta que quedó anterior al Acta de TdP que rige no da el escudo, aunque esté
 * confirmada. Su estado sigue contando para marcar un deterioro, como el de un acta sin confirmar.
 */
export function calificarReclamo(datos: {
  fecha: string;
  lineaDeBase: { fechaDelActa: string; inicial: EstadoInicial } | null;
  actual: EstadoDeBien | null;
  constatado?: EstadoDeBien | null;
  respaldo?: RespaldoDeLaConstatacion | null;
  /** El estado constatado declarado en el alta del reclamo, cuando `constatado` es el del acta adjunta. */
  declarado?: EstadoDeBien | null;
}): EvaluacionDeReclamo {
  const { lineaDeBase } = datos;
  // T1-168: la fecha del reclamo se compara como fecha argentina AAAA-MM-DD.
  const fecha = aFechaArgentina(datos.fecha) ?? datos.fecha;
  const constatado = datos.constatado ?? null;
  const respaldo = datos.respaldo ?? null;
  // Contrato 9.6.7 (revisión de la PR #248): el declarado en el alta solo cuenta junto al acta (sin acta, `constatado`
  // ya es el declarado) y el peor de los dos es el que califica.
  const declarado = respaldo === null ? null : (datos.declarado ?? null);
  const actual = peor(peor(datos.actual, constatado), declarado);
  // ADR 0017 (A): el detalle dice en qué se apoya el estado constatado y no afirma una constatación que el sistema no
  // comprobó (quién constató lo verifica una persona mirando el PDF).
  const enElMaestro = `en el maestro: ${datos.actual ?? "sin estado"}`;
  const origen =
    constatado === null
      ? " (sin estado constatado por la AC ni acta de constatación: es el estado cargado en el maestro por el concesionario)"
      : respaldo === null
        ? ` (estado constatado declarado sin acta de constatación: ${constatado}; ${enElMaestro})`
        : ` (estado que figura en el acta de constatación adjunta (huella ${respaldo.huellaDelActa})` +
          `${respaldo.confirmada ? ", confirmada por otra persona" : ", sin confirmar"}${textoDeLaMarca(respaldo)}: ${constatado}; ` +
          `${declarado === null ? "" : `declarado en el alta del reclamo: ${declarado}; `}${enElMaestro})`;
  const marca = textoDeLaMarca(respaldo);
  const delActaMarcada = marca === "" ? "" : `; el acta de constatación es${marca.slice(1)}`;
  if (lineaDeBase === null) {
    return {
      calificacion: "sin_linea_de_base",
      noSancionable: false,
      cita: null,
      detalle: `El bien no está en un inventario inicial congelado: no hay línea de base con qué comparar${delActaMarcada}`,
    };
  }
  if (!dentroDeLaLineaDeBase(lineaDeBase.fechaDelActa, fecha)) {
    return {
      calificacion: "fuera_de_la_linea_de_base",
      noSancionable: false,
      cita: null,
      detalle:
        `El reclamo es del ${fecha}, fuera de los 2 años desde la TdP (${lineaDeBase.fechaDelActa} al ` +
        `${finDeLaLineaDeBase(lineaDeBase.fechaDelActa)}, exclusive): rige el régimen general del anexo IV` +
        delActaMarcada,
    };
  }
  const { comparable, deterioro } = compararConElInicio(lineaDeBase.inicial, actual);
  const inicial =
    lineaDeBase.inicial.existencia === "faltante" ? "faltante" : (lineaDeBase.inicial.estado ?? "sin estado");
  if (!comparable && lineaDeBase.inicial.existencia === "faltante") {
    return {
      calificacion: "sin_linea_de_base",
      noSancionable: false,
      cita: null,
      detalle:
        `El bien estaba faltante en el inventario inicial y al ${fecha} tiene estado ${actual}${origen}: no hay estado ` +
        "inicial con qué compararlo, el escudo del 9.6.7 cubre solo las condiciones relevadas",
    };
  }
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
  // queda pendiente: ni no sancionable ni sancionable (opción A, Lorenzo, 2026-12-01). ADR 0017 (A + D; T1-175): la
  // constatación es el acta de la AC adjunta con su huella, confirmada por una persona distinta de quien la cargó; un
  // estado constatado sin acta, o el acta sin confirmar, no dan el escudo.
  // Contrato 9.6.7 y 5.4.2 (T1-369): tampoco lo da un acta anterior a la TdP que rige.
  if (constatado === null || respaldo === null || !respaldo.confirmada || respaldo.anteriorALaTdp !== undefined) {
    const falta =
      constatado === null
        ? "el escudo del 9.6.7 pide el estado constatado por la AC, con su acta de constatación adjunta"
        : respaldo === null
          ? "el escudo del 9.6.7 pide el acta de constatación de la AC adjunta con su huella (sin acta de constatación)"
          : respaldo.anteriorALaTdp !== undefined
            ? `el acta de constatación (huella ${respaldo.huellaDelActa}) es anterior al Acta de TdP que rige ` +
              `(${respaldo.anteriorALaTdp}) y no da el escudo del 9.6.7: queda para revisión`
            : `el acta de constatación está adjunta (huella ${respaldo.huellaDelActa}) y falta que la confirme una ` +
              "persona distinta de quien la cargó";
    return {
      calificacion: "pendiente_de_constatacion",
      noSancionable: false,
      cita: CITA_DEL_9_6_7,
      detalle:
        `Pendiente de constatación: sin deterioro según el maestro (${inicial} en el inventario inicial, ` +
        `${actual ?? "sin estado"} al ${fecha})${origen}; ${falta}`,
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
  // T1-168: se guarda la fecha argentina; una fecha con hora pasa al día argentino antes de medir si es futura.
  const fecha = entrada.fecha === null || entrada.fecha === undefined ? null : aFechaArgentina(entrada.fecha.trim());
  if (fecha === null || fecha > hoy) {
    errores.push({ campo: "fecha", mensaje: "Fecha AAAA-MM-DD (o con hora) del reclamo, no futura" });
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
