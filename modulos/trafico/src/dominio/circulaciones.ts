// Las circulaciones y su máquina de estados (REQ-TRA-004, REQ-TRA-036 y REQ-TRA-001; T2-05). Reglas puras.
//
// Técnico 9.2.1 inc. 1 y 3: las tres líneas usan el mismo proceso y cada paso queda con quién, cuándo y desde qué fuente.
// Técnico 9.1.1 a 9.1.3 y contrato 5.5.2: el sistema opera desde la toma de posesión de la línea; lo anterior es de BCyL.
import { ErrorDeDominio } from "@crm/nucleo";
import { esFechaCivil } from "@crm/plazos";
import { type ErrorDeCampo, exigirSinErrores } from "./decision.ts";
import { LARGO_MAXIMO_DEL_MOTIVO, respectoDeLaToma } from "./tomaDePosesion.ts";

export const ESTADOS_DE_CIRCULACION = [
  "programada",
  "alistada",
  "lista_para_partir",
  "con_auv",
  "en_marcha",
  "arribada",
  "cerrada",
  "cancelada",
] as const;
export type EstadoDeCirculacion = (typeof ESTADOS_DE_CIRCULACION)[number];
/** Los que se informan: `programada` es el alta. */
export type EstadoInformado = Exclude<EstadoDeCirculacion, "programada">;
export const ESTADOS_INFORMADOS = ESTADOS_DE_CIRCULACION.filter((e): e is EstadoInformado => e !== "programada");

/**
 * Técnico 9.2.1 inc. 1 («procesos operativos estandarizados»): a qué estados se pasa desde cada uno, en las tres líneas.
 * Un tren que ya salió no se cancela: arriba, aunque sea antes de su destino. La base lo exige igual (migración 0005).
 */
export const TRANSICIONES: Readonly<Record<EstadoDeCirculacion, readonly EstadoInformado[]>> = {
  programada: ["alistada", "cancelada"],
  alistada: ["lista_para_partir", "cancelada"],
  lista_para_partir: ["con_auv", "cancelada"],
  con_auv: ["en_marcha", "cancelada"],
  en_marcha: ["arribada"],
  arribada: ["cerrada"],
  cerrada: [],
  cancelada: [],
};

const NOMBRES: Readonly<Record<EstadoDeCirculacion, string>> = {
  programada: "programada",
  alistada: "alistada",
  lista_para_partir: "lista para partir",
  con_auv: "con AUV",
  en_marcha: "en marcha",
  arribada: "arribada",
  cerrada: "cerrada",
  cancelada: "cancelada",
};
const nombre = (estado: EstadoDeCirculacion) => `«${NOMBRES[estado]}»`;

/** REQ-TRA-004: una transición no permitida se rechaza (409) diciendo por qué. */
export function exigirTransicion(desde: EstadoDeCirculacion, hacia: EstadoInformado): void {
  const posibles = TRANSICIONES[desde];
  if (posibles.includes(hacia)) return;
  const salida =
    posibles.length === 0
      ? `${nombre(desde)} es un estado final`
      : `desde ${nombre(desde)} solo pasa a ${posibles.map(nombre).join(" o ")}`;
  throw new ErrorDeDominio({
    codigo: "transicion-no-permitida",
    titulo: "La circulación no puede pasar a ese estado",
    estado: 409,
    detalle: `No puede pasar a ${nombre(hacia)}: ${salida}`,
  });
}

/** REQ-TRA-004: de dónde sale cada transición. `cct` es la programación, que se hace en este sistema. */
export const FUENTES_DE_TRANSICION = ["stc", "operador", "cct", "carga_manual"] as const;
export type FuenteDeTransicion = (typeof FUENTES_DE_TRANSICION)[number];
/** Los canales autenticados por los que llega una transición: la fuente es el canal, nunca lo que dice el cuerpo. */
export type CanalDeTransicion = Exclude<FuenteDeTransicion, "cct">;

/**
 * Los pasos del control de tráfico (Belgrano, reglamento operativo, art. 151: el CCT tiene el despacho y el control de la
 * marcha). Llegan del STC o de la concesionaria; T2-13 suma la designación vigente de controlador.
 */
const DEL_CONTROL: readonly EstadoDeCirculacion[] = ["con_auv", "en_marcha", "cerrada", "cancelada"];
export const esDelControlDeTrafico = (estado: EstadoDeCirculacion) => DEL_CONTROL.includes(estado);

/** De quién es un hecho. `pendiente`: la línea todavía no tiene fijada su toma de posesión. */
export const PERTENENCIAS = ["pendiente", "propia", "bcyl"] as const;
export type Pertenencia = (typeof PERTENENCIAS)[number];

/**
 * Contrato 5.5.2 y técnico 9.1.3: por la hora del hecho, nunca la de carga. Sin la toma de posesión fijada queda
 * pendiente: no se rechaza ni cuenta como propio. En el mismo instante ya es propio.
 */
export function pertenenciaDe(hecho: Date, tomaDePosesion: Date | null): Pertenencia {
  if (tomaDePosesion === null) return "pendiente";
  return respectoDeLaToma(hecho, tomaDePosesion) === "posterior" ? "propia" : "bcyl";
}

/**
 * El orden del primer hecho de una circulación: el 1 es la programación, que no es un hecho de la operación. De él sale
 * de quién es el tren (contrato 5.5.2), por orden y no por la hora más temprana: así una hora corrida en otro paso afecta
 * solo a ese paso. «Interpretación: validar con el asesor».
 */
export const ORDEN_DEL_PRIMER_HECHO = 2;

/** Un instante con su huso. El año, de este siglo: el resto es un error de tipeo. */
export const PATRON_DE_INSTANTE =
  "^20\\d{2}-\\d{2}-\\d{2}T([01]\\d|2[0-3]):[0-5]\\d(:[0-5]\\d(\\.\\d{1,3})?)?(Z|[+-]\\d{2}:\\d{2})$";

/** El instante escrito, o `null` si no existe: JavaScript toma el 30 de febrero como el 2 de marzo. */
export function instanteDe(texto: string): Date | null {
  if (!new RegExp(PATRON_DE_INSTANTE).test(texto) || !esFechaCivil(texto.slice(0, 10))) return null;
  const instante = new Date(texto);
  return Number.isNaN(instante.getTime()) ? null : instante;
}

const INSTANTE_INVALIDO = "Fecha y hora con su huso, como 2027-03-01T10:30:00-03:00";

export const PATRON_DE_CODIGO = "^[a-z0-9][a-z0-9-]{0,79}$";
/** El número de un tren como lo escriben: los espacios de los bordes no cuentan y se sacan al guardarlo. */
export const PATRON_DE_TREN = "^ *[A-Za-z0-9]([A-Za-z0-9 ./-]{0,38}[A-Za-z0-9./-])? *$";
export const numeroDelTren = (escrito: string) => escrito.trim();

/**
 * Técnico 9.2.1 inc. 1: un tren se programa una vez. Con otro igual sin cancelar, 409: es un doble clic o un error. Solo
 * sugiere cancelar el otro si desde su estado se puede (`TRANSICIONES`).
 */
export function exigirQueNoEsteProgramada(existente: { id: string; estado: EstadoDeCirculacion } | undefined): void {
  if (existente === undefined) return;
  const salida = TRANSICIONES[existente.estado].includes("cancelada")
    ? "Para programarlo de nuevo, primero cancelá ese"
    : "Ese tren ya salió: revisá la salida o el número";
  throw new ErrorDeDominio({
    codigo: "circulacion-ya-programada",
    titulo: "Ese tren ya está programado",
    estado: 409,
    detalle: `Ya está en ${existente.id}, con la misma línea, ramal, número, operador y salida. ${salida}`,
  });
}

export type NuevaCirculacion = {
  linea: string;
  /** El ramal de donde sale. */
  ramal: string;
  tren: string;
  /** La empresa que corre el tren. */
  operadorEmpresaId: string;
  salidaProgramada: string;
};

/**
 * La salida programada, o un 422. Va al segundo, como se muestra: una con fracción se vería igual que otra y pasaría por
 * otro tren (técnico 9.2.1 inc. 1), y truncarla sería guardar otra cosa que la escrita. Los demás campos los acota el
 * esquema de la ruta.
 */
export function salidaProgramadaDe({ salidaProgramada }: Pick<NuevaCirculacion, "salidaProgramada">): Date {
  const salida = instanteDe(salidaProgramada);
  if (salida === null) faltas([{ campo: "salidaProgramada", mensaje: INSTANTE_INVALIDO }]);
  if (salida?.getUTCMilliseconds()) {
    faltas([{ campo: "salidaProgramada", mensaje: "Al segundo, sin fracción de segundo" }]);
  }
  return salida as Date;
}

export type InformeDeTransicion = { estado: EstadoInformado; horaDelHecho: string; motivo?: string | null | undefined };

/** Los datos de una transición, o un 422 con todas las faltas. Una persona dice por qué cancela; el STC puede no darlo. */
export function validarTransicion(
  canal: CanalDeTransicion,
  entrada: InformeDeTransicion,
): { hacia: EstadoInformado; horaDelHecho: Date; motivo: string | null } {
  const errores: ErrorDeCampo[] = [];
  const horaDelHecho = instanteDe(entrada.horaDelHecho);
  const motivo = entrada.motivo?.trim() || null;
  if (horaDelHecho === null) errores.push({ campo: "horaDelHecho", mensaje: INSTANTE_INVALIDO });
  if (motivo === null && entrada.estado === "cancelada" && canal !== "stc") {
    errores.push({ campo: "motivo", mensaje: "Decí por qué se cancela" });
  } else if (motivo !== null && (motivo.length > LARGO_MAXIMO_DEL_MOTIVO || motivo.includes("\0"))) {
    errores.push({ campo: "motivo", mensaje: `Hasta ${LARGO_MAXIMO_DEL_MOTIVO} caracteres` });
  }
  faltas(errores);
  return { hacia: entrada.estado, horaDelHecho: horaDelHecho as Date, motivo };
}

const faltas = (errores: ErrorDeCampo[]) => exigirSinErrores(errores, "La circulación", "circulacion-invalida");
