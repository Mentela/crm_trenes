// Reglas puras del maestro de bienes (REQ-BIE-001 y REQ-BIE-008). Cada regla cita el artículo del que sale.
import { ErrorDeDominio } from "@crm/nucleo";

/**
 * Contrato 1.1.1.20 (bienes concesionados) y PBCG 3.2.2.1: las cinco clases de bienes del inventario.
 * - `transferido`: bienes transferidos por el Concedente (contrato 1.1.1.21; anexos 1 a 3 del PBCP).
 * - `instrumental`: instrumental de medición y control (técnico 18).
 * - `material`: materiales e insumos para obras (técnico 21).
 * - `incorporado`: bienes incorporados en adición o en reemplazo (contrato 1.1.1.20 inc. iv).
 * - `resultante_de_obra`: bienes que resultan de las obras (contrato 1.1.1.20 inc. v).
 */
export const CLASES_DE_BIEN = ["transferido", "instrumental", "material", "incorporado", "resultante_de_obra"] as const;

export type ClaseDeBien = (typeof CLASES_DE_BIEN)[number];

/**
 * Cómo se ubica un bien (REQ-BIE-001): por ramal y km; un inmueble, por ramal y km o por coordenadas (anexo 2 del PBCP,
 * que los lista con coordenadas); un vehículo o una máquina vial, por línea (anexo 3 del PBCP).
 */
export type UbicacionDelTipo = "km" | "inmueble" | "linea";

/**
 * Tipos de bien con su forma de ubicación. Interpretación (validar con el asesor): el pliego no trae un catálogo de
 * tipos; este cubre los anexos 1 a 3 del PBCP y las clases del contrato 1.1.1.20, y crece con una migración.
 */
const UBICACION_POR_TIPO = {
  via: "km",
  obra_de_arte: "km",
  estacion: "km",
  instalacion: "km",
  instrumental: "km",
  material: "km",
  otro: "km",
  inmueble: "inmueble",
  vehiculo: "linea",
  maquina_vial: "linea",
} as const satisfies Record<string, UbicacionDelTipo>;

export type TipoDeBien = keyof typeof UBICACION_POR_TIPO;

export const TIPOS_DE_BIEN = Object.keys(UBICACION_POR_TIPO) as TipoDeBien[];

export const ubicacionDelTipo = (tipo: TipoDeBien): UbicacionDelTipo => UBICACION_POR_TIPO[tipo];

export type Coordenadas = { lat: number; lon: number };

/**
 * Estado de un bien, de mejor a peor (REQ-BIE-007 y REQ-BIE-022: bueno, regular, malo o fuera de servicio). Es lo que
 * compara la línea de base de los dos primeros años (contrato 9.6.7) entre el inventario inicial y el vivo.
 * Interpretación (validar con el asesor): el pliego no fija una escala única; los anexos del PBCP califican la
 * conservación (muy bueno a malo) y el técnico 27.9.1 las obras de arte (bueno, regular o malo).
 */
export const ESTADOS_DE_BIEN = ["bueno", "regular", "malo", "fuera_de_servicio"] as const;

export type EstadoDeBien = (typeof ESTADOS_DE_BIEN)[number];

export const esEstadoDeBien = (valor: string): valor is EstadoDeBien =>
  (ESTADOS_DE_BIEN as readonly string[]).includes(valor);

/** Acto del Concedente que afecta a la concesión un bien fuera del anexo I (contrato 6.2.1; circular 5, consulta 62). */
export type ActoDeAfectacion = { referencia: string; fecha: string };

/** Un bien tal como queda en una versión del maestro. */
export type DatosDeBien = {
  clase: ClaseDeBien;
  linea: string;
  tipo: TipoDeBien;
  descripcion: string;
  ramal: string | null;
  km: number | null;
  coordenadas: Coordenadas | null;
  actoDeAfectacion: ActoDeAfectacion | null;
  /**
   * REQ-BIE-002: una fila de los anexos 1 a 3 del PBCP que no se pudo ubicar entra igual, por línea y marcada, para no
   * descartarla; solo está cuando es cierto (los bienes ubicados no llevan la clave). La quita darle una ubicación.
   */
  sinUbicar?: true;
  /** REQ-BIE-007: el estado del bien en esta versión; solo está cuando se cargó (como `sinUbicar`). */
  estado?: EstadoDeBien;
};

/** Lo que llega de una carga: cualquier campo puede faltar; la validación los informa todos juntos. */
export type EntradaDeBien = {
  clase?: string | null;
  linea?: string | null;
  tipo?: string | null;
  descripcion?: string | null;
  ramal?: string | null;
  km?: number | null;
  coordenadas?: Coordenadas | null;
  actoDeAfectacion?: ActoDeAfectacion | null;
  /** Solo la importación de los anexos (REQ-BIE-002): acepta el bien sin ubicación, marcado. */
  sinUbicar?: boolean | null;
  /** REQ-BIE-007: el estado del bien; `null` lo quita. */
  estado?: string | null;
};

export type ErrorDeCampo = { campo: string; mensaje: string };

const CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** Km con resolución de 1 m, como lo guarda `plataforma/red` (`numeric(9, 3)`). */
const KM_MAXIMO = 999_999.999;
/** Interpretación: la Argentina continental, para atajar latitud y longitud invertidas. */
const LATITUD = [-56, -21] as const;
const LONGITUD = [-74, -53] as const;

/** La Argentina no tiene horario de verano: UTC-3 todo el año. */
const DESFASE_ARGENTINA_MS = 3 * 60 * 60 * 1000;

export function fechaValida(texto: string): boolean {
  if (!FECHA.test(texto)) return false;
  // Un mes o un día fuera de rango (2027-13-01) da una fecha inválida: es falso, no una excepción.
  const fecha = new Date(`${texto}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === texto;
}

/** La fecha civil en la Argentina de un instante. */
export const fechaArgentina = (instante: Date) =>
  new Date(instante.getTime() - DESFASE_ARGENTINA_MS).toISOString().slice(0, 10);

/** Fecha y hora ISO 8601 (con «T» o un espacio), con o sin zona: AAAA-MM-DDThh:mm[:ss[.fff]][Z|±hh:mm]. */
const FECHA_Y_HORA = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?)(Z|[+-]\d{2}:?\d{2})?$/;

/**
 * Lleva un texto a la fecha argentina AAAA-MM-DD (T1-168): una fecha queda igual; una fecha con hora y zona pasa al día
 * que era en la Argentina en ese instante (UTC−3, sin horario de verano); sin zona, la hora se toma como argentina.
 * Cualquier otra cosa (o una fecha u hora imposible) da `null`: no se adivina. Así una fecha con hora no cae del lado
 * equivocado de una ventana medida en días argentinos (contrato 9.6.7: los 2 años desde la TdP).
 */
export function aFechaArgentina(texto: string): string | null {
  if (fechaValida(texto)) return texto;
  const partes = FECHA_Y_HORA.exec(texto);
  if (!partes) return null;
  const [, dia, hora, zona] = partes as unknown as [string, string, string, string | undefined];
  if (!fechaValida(dia)) return null;
  const [hh, mm] = hora.split(":").map(Number) as [number, number];
  if (hh > 23 || mm > 59 || Number(hora.split(":")[2]?.slice(0, 2) ?? 0) > 59) return null;
  const desfase = zona === undefined ? "-03:00" : zona === "Z" ? "Z" : zona.replace(/^([+-]\d{2}):?(\d{2})$/, "$1:$2");
  const instante = new Date(`${dia}T${hora}${desfase}`);
  return Number.isNaN(instante.getTime()) ? null : fechaArgentina(instante);
}

/**
 * Corte para reconstruir el inventario «tal como estaba» una fecha (REQ-BIE-001): la medianoche siguiente en la
 * Argentina, exclusive. Lo que cambió ese día ya cuenta.
 */
export function finDelDiaArgentino(fecha: string): Date {
  const siguiente = new Date(`${fecha}T00:00:00Z`).getTime() + 24 * 60 * 60 * 1000;
  return new Date(siguiente + DESFASE_ARGENTINA_MS);
}

const vacio = (texto: string | null | undefined) => texto === null || texto === undefined || texto.trim() === "";
const presente = <T>(valor: T | null | undefined): valor is T => valor !== null && valor !== undefined;
const dentroDe = (valor: number, [min, max]: readonly [number, number]) =>
  Number.isFinite(valor) && valor >= min && valor <= max;

/** Las coordenadas caen en la Argentina continental (interpretación: ataja latitud y longitud invertidas). */
export const dentroDeLaArgentina = (coordenadas: Coordenadas) =>
  dentroDe(coordenadas.lat, LATITUD) && dentroDe(coordenadas.lon, LONGITUD);

/**
 * REQ-BIE-002: el bien de un anexo queda sin ubicar si lo pide la importación, su tipo se ubica (un vehículo o una
 * máquina vial van por línea: siempre tienen ubicación) y no trae ninguna.
 */
const quedaSinUbicar = (entrada: EntradaDeBien, tipo: TipoDeBien) =>
  entrada.sinUbicar === true &&
  ubicacionDelTipo(tipo) !== "linea" &&
  !presente(entrada.ramal) &&
  !presente(entrada.km) &&
  !presente(entrada.coordenadas);

const esClase = (valor: string): valor is ClaseDeBien => (CLASES_DE_BIEN as readonly string[]).includes(valor);
const esTipo = (valor: string): valor is TipoDeBien => Object.hasOwn(UBICACION_POR_TIPO, valor);

function erroresDeUbicacion(entrada: EntradaDeBien, tipo: TipoDeBien, errores: ErrorDeCampo[]) {
  const forma = ubicacionDelTipo(tipo);
  const { ramal, km, coordenadas } = entrada;
  if (forma === "linea") {
    // Anexo 3 del PBCP: los vehículos y las máquinas viales se inventarían por línea.
    if (presente(ramal)) errores.push({ campo: "ramal", mensaje: "Un vehículo o una máquina vial va por línea" });
    if (presente(km)) errores.push({ campo: "km", mensaje: "Un vehículo o una máquina vial va por línea" });
    if (presente(coordenadas))
      errores.push({ campo: "coordenadas", mensaje: "Solo los inmuebles van por coordenadas" });
    return;
  }
  const porKm = presente(ramal) || presente(km);
  if (forma === "km" || porKm || !presente(coordenadas)) {
    if (!presente(ramal)) {
      const mensaje = forma === "inmueble" ? "Ramal y km, o coordenadas" : "Ramal de la línea";
      errores.push({ campo: "ramal", mensaje });
    } else if (!CODIGO.test(ramal)) {
      errores.push({ campo: "ramal", mensaje: "Código del ramal en minúsculas (como c3)" });
    }
    if (!presente(km)) {
      if (forma === "km" || presente(ramal)) errores.push({ campo: "km", mensaje: "Progresiva del ramal" });
    } else if (!dentroDe(km, [0, KM_MAXIMO])) {
      errores.push({ campo: "km", mensaje: "Progresiva entre 0 y 999999,999" });
    }
  }
  if (presente(coordenadas)) {
    if (forma === "km") {
      // La ubicación es ramal y km: las coordenadas se derivan de la red (`plataforma/red`).
      errores.push({ campo: "coordenadas", mensaje: "Solo los inmuebles van por coordenadas" });
      return;
    }
    if (!dentroDe(coordenadas.lat, LATITUD)) {
      errores.push({ campo: "coordenadas.lat", mensaje: "Latitud de la Argentina, entre -56 y -21" });
    }
    if (!dentroDe(coordenadas.lon, LONGITUD)) {
      errores.push({ campo: "coordenadas.lon", mensaje: "Longitud de la Argentina, entre -74 y -53" });
    }
  }
}

function erroresDeActo(acto: ActoDeAfectacion, hoy: string, errores: ErrorDeCampo[]) {
  if (vacio(acto.referencia) || acto.referencia.trim().length > 500) {
    errores.push({ campo: "actoDeAfectacion.referencia", mensaje: "Tipo, número y organismo del acto (hasta 500)" });
  }
  if (!fechaValida(acto.fecha) || acto.fecha > hoy) {
    errores.push({ campo: "actoDeAfectacion.fecha", mensaje: "Fecha AAAA-MM-DD del acto, no futura" });
  }
}

/**
 * Faltas de un bien (REQ-BIE-001: clase, línea, tipo y ubicación; contrato 1.1.1.20 y 1.1.1.78), todas juntas. `hoy`
 * es la fecha argentina de la carga: el acto de afectación no puede ser futuro.
 */
export function erroresDeBien(entrada: EntradaDeBien, hoy: string): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  const { clase, linea, tipo, descripcion } = entrada;
  if (!presente(clase) || !esClase(clase)) {
    errores.push({ campo: "clase", mensaje: `Una de las cinco clases: ${CLASES_DE_BIEN.join(", ")}` });
  }
  if (vacio(linea) || !CODIGO.test(linea as string)) {
    errores.push({ campo: "linea", mensaje: "Código de la línea (belgrano, san-martin o urquiza)" });
  }
  const tipoValido = presente(tipo) && esTipo(tipo);
  if (!tipoValido) errores.push({ campo: "tipo", mensaje: `Uno de: ${TIPOS_DE_BIEN.join(", ")}` });
  if (vacio(descripcion) || (descripcion as string).trim().length > 4000) {
    errores.push({ campo: "descripcion", mensaje: "Qué bien es (hasta 4000 caracteres)" });
  }
  if (tipoValido && !quedaSinUbicar(entrada, tipo)) erroresDeUbicacion(entrada, tipo, errores);
  if (presente(entrada.actoDeAfectacion)) erroresDeActo(entrada.actoDeAfectacion, hoy, errores);
  if (presente(entrada.estado) && !esEstadoDeBien(entrada.estado)) {
    errores.push({ campo: "estado", mensaje: `Uno de: ${ESTADOS_DE_BIEN.join(", ")}` });
  }
  return errores;
}

/** Valida y normaliza un bien; con alguna falta, un 422 `bien-invalido` con todas en `errores`. */
export function validarBien(entrada: EntradaDeBien, hoy: string): DatosDeBien {
  const errores = erroresDeBien(entrada, hoy);
  if (errores.length > 0) {
    throw new ErrorDeDominio({
      codigo: "bien-invalido",
      titulo: "El bien no cumple con el maestro de bienes",
      estado: 422,
      detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
      errores,
    });
  }
  const acto = entrada.actoDeAfectacion;
  return {
    clase: entrada.clase as ClaseDeBien,
    linea: entrada.linea as string,
    tipo: entrada.tipo as TipoDeBien,
    descripcion: (entrada.descripcion as string).trim(),
    ramal: entrada.ramal ?? null,
    km: presente(entrada.km) ? Math.round(entrada.km * 1000) / 1000 : null,
    coordenadas: entrada.coordenadas ? { lat: entrada.coordenadas.lat, lon: entrada.coordenadas.lon } : null,
    actoDeAfectacion: acto ? { referencia: acto.referencia.trim(), fecha: acto.fecha } : null,
    ...(quedaSinUbicar(entrada, entrada.tipo as TipoDeBien) ? { sinUbicar: true as const } : {}),
    ...(presente(entrada.estado) ? { estado: entrada.estado as EstadoDeBien } : {}),
  };
}

/**
 * Circular 5, consulta 62 y PBCG 3.2.2.1 inc. 1 ap. a: los tramos que no están en el anexo I de cada PBCP no forman
 * parte de la concesión, salvo que el Concedente afecte otros bienes a pedido del concesionario (contrato 6.2.1). Un
 * bien ubicado fuera del anexo I (según RED, a la fecha) solo entra con el acto de afectación registrado (REQ-BIE-008).
 */
export function exigirDentroDelAnexoI(
  ubicacion: { dentro: boolean; ramal: string; km: number; fecha: string },
  acto: ActoDeAfectacion | null,
): void {
  if (ubicacion.dentro || acto) return;
  throw new ErrorDeDominio({
    codigo: "fuera-del-anexo-i",
    titulo: "El bien está fuera de la concesión",
    estado: 422,
    detalle:
      `El km ${ubicacion.km} del ramal ${ubicacion.ramal} no está en un tramo del anexo I al ${ubicacion.fecha}: ` +
      "registrá el acto de afectación del Concedente (contrato 6.2.1; circular 5, consulta 62)",
    errores: [{ campo: "km", mensaje: "Dentro de un tramo del anexo I, o con el acto de afectación del Concedente" }],
  });
}

/**
 * Los campos de un bien cuyo valor cambió (los objetos se comparan por valor). Mira las claves de los dos lados: la
 * marca `sinUbicar` está solo mientras es cierta.
 */
export const camposCambiados = (antes: DatosDeBien, despues: DatosDeBien): string[] =>
  ([...new Set([...Object.keys(despues), ...Object.keys(antes)])] as (keyof DatosDeBien)[]).filter(
    (campo) => JSON.stringify(antes[campo]) !== JSON.stringify(despues[campo]),
  );
