// La red recibida como la congela el Acta de Toma de Posesión (T1-611; REQ-RED-022; contrato 6.1.4 a 6.1.6 y 9.6.7; técnico
// 26.2.6). Los elementos y sus atributos son de `inventarioDeInicio.ts`; acá va lo que los describe y los respalda, que no
// se compara: comparar no es sancionar, y otro nombre, otra causa u otro responsable no es un deterioro. Reglas puras.
//
// - Los textos van en claro y fuera de `atributos`, porque una discrepancia copia al evento lo que hay ahí.
// - Ley 25.326, art. 4: ni quién cargó cada dato, ni el nombre de los archivos, ni el del inspector, que va por el id de su
//   calificación.
// - Lo corregido antes del acta lleva lo anterior, lo corregido y el id de la corrección.
// - Lo que no se sabe va como «sin dato», y la estación que no se puede ubicar o que está más allá de un límite, en su
//   lista: nada se omite en silencio.
import { ErrorDeDominio } from "@crm/nucleo";
import type { CampoSinDato } from "./capas.ts";
import type { CasoDeCorreccion } from "./datosDePaso.ts";
import { enComun, estaEnAlguno, type Progresivas } from "./elementosEncima.ts";
import type { ElementoDeLaRed } from "./inventarioDeInicio.ts";
import { huecosDeJurisdiccion } from "./jurisdiccion.ts";
import { enMetros, extremosEnMetros } from "./km.ts";
import { limiteSuperado, type TipoDeLimite } from "./limites.ts";
import type { Calificacion } from "./obrasDeArte.ts";
import type { LimitesDePatio, TipoDePunto } from "./puntos.ts";
import {
  type AutorizacionDelConcedente,
  type ExtensionDeResponsable,
  FUNCIONES_DE_RESPONSABLE,
  type FuncionDeResponsable,
  INSTRUMENTO_POR_DEFECTO,
  type TipoDeResponsable,
} from "./responsables.ts";
import type { HabilitacionDeObra } from "./situacion.ts";
import type { ExtensionDeTramo } from "./tramos.ts";
import type { ErrorDeCampo, FechaCivil } from "./vigencia.ts";

/**
 * La versión del contenido que se congela y se firma con la huella. El 1, que no la decía, son los inventarios de antes de
 * T1-611: se leen y se verifican como se guardaron. Si cambia qué se congela o su forma, cambia el número.
 */
export const FORMATO_DEL_INVENTARIO = 2;

/** Lo que no se sabe. */
export const NO_SE_SABE: CampoSinDato = { sinDato: true, texto: "" };
export type OSinDato<T> = T | CampoSinDato;
export const oSinDato = <T>(valor: T | null | undefined): OSinDato<T> => valor ?? NO_SE_SABE;

/** Un texto anterior a una corrección que quien registró el acta pidió no congelar. */
export type TextoOmitido = { omitido: true };
const OMITIDO: TextoOmitido = { omitido: true };

/** Una corrección hecha antes del acta. El id es `<de qué es>/<id de su fila>`. */
export type CorreccionAnterior<Campo extends string, Valor> = {
  correccionId: string;
  campo: Campo;
  /** Estaba mal cargado desde el principio, o cambió un día. Un nombre y una fila del listado siempre estaban mal. */
  caso: CasoDeCorreccion;
  /** Desde cuándo vale lo corregido; `null` si no guarda versiones. */
  desde: FechaCivil | null;
  anterior: Valor;
  corregido: Valor;
};
type Texto = string | TextoOmitido;
export type CorreccionDeNombre = CorreccionAnterior<"nombre", Texto>;

export type PosicionRecibida = { latitud: number; longitud: number };
export type AtributosRecibidos = { tipo: TipoDePunto; limitesDePatio: LimitesDePatio | null };
export type CorreccionDeEstacionRecibida =
  | CorreccionDeNombre
  | CorreccionAnterior<"km", number>
  | CorreccionAnterior<"tipo", AtributosRecibidos>
  | CorreccionAnterior<"posicion", OSinDato<PosicionRecibida>>;

/** Una fila del listado de ramales, con la longitud que imprime la planilla. */
export type FilaRecibida = {
  ramal: string;
  entre: OSinDato<Texto>;
  kmDesde: number;
  kmHasta: number;
  longitudDeLaPlanilla: number;
  vias: OSinDato<number>;
  kmDeVia: OSinDato<number>;
  situacion: string;
};

/**
 * Un cambio de progresivas de un tramo (REQ-RED-003; técnico 24.1.3), con el acto que lo ordena. El id es el de la versión que
 * crea. Explica por qué los km de los atributos no son los que se cargaron de la planilla.
 */
export type CorreccionDeProgresivas = CorreccionAnterior<"progresivas", Progresivas> & {
  acto: OSinDato<string>;
  actoFecha: OSinDato<FechaCivil>;
};

/** Lo que describe y respalda un tramo. */
export type TramoRecibido = {
  nombreDeLaLinea: string;
  nombreDelRamal: string;
  entre: OSinDato<string>;
  vias: OSinDato<number>;
  kmDeVia: OSinDato<number>;
  /** La fila del listado de la que sale; «sin dato» si no sale de uno. */
  fila: OSinDato<{
    filaId: string;
    pagina: number;
    fila: number;
    loCargadoDeLaPlanilla: FilaRecibida & { codigoDeRamal: string; observaciones: string[] };
    correcciones: CorreccionAnterior<"fila", FilaRecibida>[];
  }>;
  situacion: OSinDato<{
    situacionId: string;
    causa: string;
    acto: OSinDato<string>;
    actoFecha: OSinDato<FechaCivil>;
    fundamento: OSinDato<string>;
    habilitacion: HabilitacionDeObra | null;
    desde: FechaCivil;
  }>;
  /** Sus cambios de progresivas, del primero al último. */
  correcciones: CorreccionDeProgresivas[];
};

type CalificacionLeida = { calificacion: Calificacion; valorOriginal: string };

/** Lo que respalda la calificación de una obra de arte (técnico 27.9.1). */
export type ObraRecibida = {
  calificacion: OSinDato<
    CalificacionLeida & {
      calificacionId: string;
      fecha: FechaCivil;
      origen: string;
      observaciones: OSinDato<string>;
      /** Quién inspeccionó, solo por referencia (Ley 25.326, art. 4). */
      inspector: OSinDato<{ calificacionId: string }>;
    }
  >;
  /**
   * Las del estado general del anexo. `calificacion` es la del que valía al principio, del que sale la calificación del
   * inventario inicial; `estado-general`, la de uno posterior, que cambia el estado y no la calificación.
   */
  correcciones: CorreccionAnterior<"calificacion" | "estado-general", OSinDato<CalificacionLeida>>[];
};

export type EstacionRecibida = {
  estacionId: string;
  nombre: string;
  ramal: string;
  km: number;
  /** Desde cuándo está en ese km. */
  desde: FechaCivil;
  tipo: OSinDato<TipoDePunto>;
  /** `null` si no es un patio. */
  limitesDePatio: OSinDato<LimitesDePatio> | null;
  posicion: OSinDato<PosicionRecibida & { latitudOriginal: string; longitudOriginal: string }>;
  fuente: OSinDato<string>;
  /** Los límites de la concesión en los que está justo, y los que quedan adentro del patio. */
  limitesQueToca: { limiteId: string; donde: "en-el-limite" | "cruza-el-patio" }[];
  correcciones: CorreccionDeEstacionRecibida[];
};

export const MOTIVOS_SIN_UBICAR = ["sin-km", "todavia-no-rige", "ya-no-rige", "fuera-de-tramo"] as const;
export type MotivoSinUbicar = (typeof MOTIVOS_SIN_UBICAR)[number];
export type EstacionSinUbicar = {
  estacionId: string;
  nombre: string;
  ramal: string;
  km: OSinDato<number>;
  motivo: MotivoSinUbicar;
  correcciones: CorreccionDeEstacionRecibida[];
};

/**
 * Una estación de un ramal de la línea que está más allá de un límite (REQ-RED-007). No es de la concesión ni cuenta como
 * recibida: va en su lista para que quien confirma vea si está ahí por un km mal cargado.
 */
export type EstacionMasAllaDelLimite = {
  estacionId: string;
  nombre: string;
  ramal: string;
  km: number;
  /** El límite que la deja afuera: el más cercano de los que pasa. */
  limiteId: string;
};

export type LimiteRecibido = {
  limiteId: string;
  ramal: string;
  km: number;
  tipo: TipoDeLimite;
  fuente: string;
  descripcion: OSinDato<string>;
  desde: FechaCivil;
};

/** Contrato 21.1: donde no hay otro cargado, mantiene y opera el concesionario. No es «sin dato». */
export const RESPONSABLE_POR_DEFECTO = "concesionario (por defecto)";
export type ResponsableRecibido = {
  ramal: string;
  kmDesde: number;
  kmHasta: number;
  funcion: FuncionDeResponsable;
} & (
  | {
      responsableId: string;
      responsable: string;
      tipo: TipoDeResponsable;
      instrumento: { acto: string; fecha: OSinDato<FechaCivil> };
      autorizacion: AutorizacionDelConcedente | null;
      fundamento: OSinDato<string>;
      desde: FechaCivil;
    }
  | { responsable: typeof RESPONSABLE_POR_DEFECTO; instrumento: { acto: string } }
);

export type NombresRecibidos = {
  linea: { codigo: string; nombre: string; correcciones: CorreccionDeNombre[] };
  ramales: { ramal: string; nombre: string; correcciones: CorreccionDeNombre[] }[];
};

/** Los textos anteriores que se pueden omitir: el nombre, y el «entre» de una fila del listado. */
export const CAMPOS_QUE_SE_OMITEN = ["nombre", "entre"] as const;
export type CampoQueSeOmite = (typeof CAMPOS_QUE_SE_OMITEN)[number];
export type Omision = { correccionId: string; campo: CampoQueSeOmite; motivo: string };
export type OmisionPedida = { correccionId: string; campo: string; motivo?: string };

/** Un tramo o una obra con lo que lo describe, aparte de sus atributos. */
export type ElementoRecibido = ElementoDeLaRed & { recibido?: TramoRecibido | ObraRecibida };

export type RedRecibida = {
  elementos: ElementoRecibido[];
  nombres: NombresRecibidos;
  estaciones: EstacionRecibida[];
  estacionesSinUbicar: EstacionSinUbicar[];
  estacionesMasAllaDelLimite: EstacionMasAllaDelLimite[];
  limites: LimiteRecibido[];
  responsables: ResponsableRecibido[];
};

// ---------------------------------------------------------------------------------------------------------------------
// Qué entra

/**
 * Dónde queda una estación en la concesión (REQ-RED-007 y REQ-RED-012). Los extremos de un tramo son del tramo, así que la
 * que está justo en el límite entra. Un patio entra entero si parte de sus vías es de un tramo, aunque cruce el límite.
 */
export function dondeQueda(
  estacion: { ramal: string; km: number; limitesDePatio: LimitesDePatio | null },
  tramos: readonly (Progresivas & { ramal: string })[],
  limites: readonly { ramal: string; km: number }[],
): "en-la-concesion" | "mas-alla-del-limite" | "fuera-de-tramo" {
  const delRamal = tramos.filter((t) => t.ramal === estacion.ramal);
  const patio = estacion.limitesDePatio && viasDelPatio(estacion.limitesDePatio);
  if (estaEnAlguno(delRamal, estacion.km) || (patio && delRamal.some((t) => enComun(t, patio) !== null))) {
    return "en-la-concesion";
  }
  return limiteSuperado(limites, estacion) ? "mas-alla-del-limite" : "fuera-de-tramo";
}

const viasDelPatio = (l: LimitesDePatio): Progresivas => ({ kmDesde: l.kmInicio, kmHasta: l.kmFin });

export function limitesQueToca(
  estacion: { ramal: string; km: number; limitesDePatio: LimitesDePatio | null },
  limites: readonly { limiteId: string; ramal: string; km: number }[],
): EstacionRecibida["limitesQueToca"] {
  const patio = estacion.limitesDePatio && extremosEnMetros(viasDelPatio(estacion.limitesDePatio));
  return limites
    .filter((l) => l.ramal === estacion.ramal)
    .flatMap(({ limiteId, km }): EstacionRecibida["limitesQueToca"] => {
      const metros = enMetros(km);
      if (patio && patio[0] < metros && metros < patio[1]) return [{ limiteId, donde: "cruza-el-patio" }];
      return metros === enMetros(estacion.km) ? [{ limiteId, donde: "en-el-limite" }] : [];
    });
}

/** Los km de los tramos sin un responsable cargado, por función: son del concesionario (contrato 21.1). */
export function responsablesPorDefecto(
  tramos: readonly (ExtensionDeTramo & { tramoId: string })[],
  asignaciones: readonly ExtensionDeResponsable[],
  fecha: FechaCivil,
): ResponsableRecibido[] {
  return FUNCIONES_DE_RESPONSABLE.flatMap((funcion) =>
    huecosDeJurisdiccion(
      tramos,
      asignaciones.filter((a) => a.funcion === funcion),
      fecha,
    ).map(({ ramal, kmDesde, kmHasta }) => ({
      ramal,
      kmDesde,
      kmHasta,
      funcion,
      responsable: RESPONSABLE_POR_DEFECTO,
      instrumento: { acto: INSTRUMENTO_POR_DEFECTO },
    })),
  );
}

// ---------------------------------------------------------------------------------------------------------------------
// Omitir un texto anterior a una corrección (Ley 25.326, arts. 4 y 9)

/** Cuántos textos se pueden omitir en un acta: con más, la lista no entraría en el registro de la auditoría. */
export const MAXIMO_DE_OMISIONES = 500;
const MOTIVO_MAXIMO = 1000;

/** Lo que separa las palabras: espacios, puntuación y símbolos (también U+2800, un blanco). */
const ENTRE_PALABRAS = /[\p{White_Space}\p{P}\p{S}]+/u;
/** Lo que no se ve o no cambia qué dice una palabra: tildes, controles e invisibles de Unicode. */
const SIN_IMPORTANCIA = /[\p{M}\p{C}\p{Default_Ignorable_Code_Point}]/gu;
/** Las palabras de un texto, sin contar mayúsculas ni tildes. */
const palabrasDe = (texto: string): string[] =>
  texto
    .normalize("NFKD")
    .toUpperCase()
    .normalize("NFKD")
    .split(ENTRE_PALABRAS)
    .map((p) => p.replace(SIN_IMPORTANCIA, ""))
    .filter((p) => p !== "");
/** Un texto sin contar mayúsculas, tildes, espacios ni puntuación: con el mismo resultado, dicen lo mismo. */
const loQueDice = (texto: string) => palabrasDe(texto).join("");

/** Si algunas de esas palabras, enteras y seguidas, dicen algo de `buscados`, aunque ahí estén separadas de otra forma. */
function dicenAlgoDe(palabras: readonly string[], buscados: ReadonlySet<string>): boolean {
  const masLargo = Math.max(0, ...[...buscados].map((b) => b.length));
  return palabras.some((_, desde) => {
    let dicho = "";
    for (let i = desde; i < palabras.length && dicho.length < masLargo; i += 1) {
      dicho += palabras[i];
      if (buscados.has(dicho)) return true;
    }
    return false;
  });
}

/** Si `texto` es el omitido o lo contiene entero, por palabras enteras: «Parada Juan Pérez» con «Juan Pérez». */
const loContiene = (texto: string, omitido: string) =>
  texto === omitido || dicenAlgoDe(palabrasDe(texto), new Set([loQueDice(omitido)]));

/** No nombran a nadie. «A», «e», «o» y «u» cuentan como palabras: pueden ser una inicial («E. Pérez»). */
const PARTICULAS = new Set(["DE", "DEL", "LA", "LAS", "LO", "LOS", "EL", "AL", "EN", "Y", "DA", "DO", "DI"]);
const sinParticulas = (palabras: readonly string[]) => palabras.filter((p) => !PARTICULAS.has(p));
/**
 * Lo que un motivo no puede decir de un texto omitido, además del texto entero: dos de sus palabras seguidas, en cualquier
 * orden y sin las partículas, o su única palabra. Alcanza para no repetir un nombre y apellido.
 */
function paresDe(texto: string): string[] {
  const palabras = sinParticulas(palabrasDe(texto));
  if (palabras.length === 1) return palabras;
  return palabras.slice(1).flatMap((segunda, i) => [`${palabras[i]}${segunda}`, `${segunda}${palabras[i]}`]);
}

const omisionInvalida = (codigo: string, titulo: string, errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({ codigo, titulo, estado: 422, detalle: errores.map((e) => e.mensaje).join("; "), errores });

/** Las omisiones pedidas, siempre en el mismo orden: van dentro de la huella. Ningún error repite un texto. */
export function validarOmisiones(pedidas: readonly OmisionPedida[] | null | undefined): Omision[] {
  const errores: ErrorDeCampo[] = [];
  const deEstado: ErrorDeCampo[] = [];
  const vistas = new Set<string>();
  const omisiones = (pedidas ?? []).map(({ correccionId, campo, motivo }, i) => {
    const en = `omisiones/${i}`;
    if (!(CAMPOS_QUE_SE_OMITEN as readonly string[]).includes(campo)) {
      deEstado.push({
        campo: `${en}/campo`,
        mensaje: "Solo se omite un texto libre (nombre o entre): el estado recibido se congela siempre",
      });
    }
    const clave = `${correccionId}\n${campo}`;
    if (vistas.has(clave)) errores.push({ campo: en, mensaje: "La omisión está repetida" });
    vistas.add(clave);
    const escrito = typeof motivo === "string" ? motivo.trim() : "";
    if (loQueDice(escrito) === "" || escrito.length > MOTIVO_MAXIMO) {
      errores.push({ campo: `${en}/motivo`, mensaje: `Por qué se omite, hasta ${MOTIVO_MAXIMO} caracteres` });
    }
    return { correccionId, campo: campo as CampoQueSeOmite, motivo: escrito };
  });
  if (deEstado.length > 0) {
    throw omisionInvalida("omision-de-un-valor-de-estado", "Un valor de estado no se omite", deEstado);
  }
  if (omisiones.length > MAXIMO_DE_OMISIONES) {
    errores.push({ campo: "omisiones", mensaje: `Van hasta ${MAXIMO_DE_OMISIONES}` });
  }
  if (errores.length > 0) throw omisionInvalida("omision-invalida", "La omisión no se puede hacer", errores);
  const clave = (o: Omision) => `${o.correccionId}\n${o.campo}`;
  return omisiones.sort((a, b) => (clave(a) < clave(b) ? -1 : 1));
}

/** Un texto anterior a una corrección, de qué es, y el que quedó. */
export type TextoCorregido = {
  correccionId: string;
  campo: CampoQueSeOmite;
  de: { tipo: "linea" | "ramal" | "estacion" | "fila-del-listado"; id: string };
  anterior: string;
  corregido: string | null;
};
type ConVigente = TextoCorregido & { vigente: string | null };

const enTexto = (valor: unknown): string | null => (typeof valor === "string" ? valor : null);
const esDeNombre = (c: { campo: string }): c is CorreccionDeNombre => c.campo === "nombre";
const esDeTramo = (e: ElementoRecibido): e is ElementoRecibido & { recibido: TramoRecibido } =>
  e.tipo === "tramo" && e.recibido !== undefined;

function textosConVigente(red: RedRecibida): ConVigente[] {
  const deNombres = (
    tipo: "linea" | "ramal" | "estacion",
    id: string,
    { nombre, correcciones }: { nombre: string; correcciones: readonly { campo: string }[] },
  ): ConVigente[] =>
    correcciones.filter(esDeNombre).map((c) => ({
      correccionId: c.correccionId,
      campo: "nombre",
      de: { tipo, id },
      anterior: c.anterior as string,
      corregido: enTexto(c.corregido),
      vigente: nombre,
    }));
  return [
    ...deNombres("linea", red.nombres.linea.codigo, red.nombres.linea),
    ...red.nombres.ramales.flatMap((r) => deNombres("ramal", r.ramal, r)),
    ...[...red.estaciones, ...red.estacionesSinUbicar].flatMap((e) => deNombres("estacion", e.estacionId, e)),
    ...red.elementos.filter(esDeTramo).flatMap(({ recibido: { fila, entre } }): ConVigente[] => {
      if ("sinDato" in fila) return [];
      return fila.correcciones.flatMap((c) => {
        const [anterior, corregido] = [enTexto(c.anterior.entre), enTexto(c.corregido.entre)];
        if (anterior === null || anterior === corregido) return [];
        const de = { tipo: "fila-del-listado" as const, id: fila.filaId };
        return [
          { correccionId: c.correccionId, campo: "entre" as const, de, anterior, corregido, vigente: enTexto(entre) },
        ];
      });
    }),
  ];
}

/** Los textos anteriores a una corrección que se pueden omitir, en el orden en que se congelan. */
export const textosCorregidos = (red: RedRecibida): TextoCorregido[] =>
  textosConVigente(red).map(({ vigente: _, ...t }) => t);

const SALVO = "salvo mayúsculas, tildes, espacios o puntuación";

/**
 * La red sin los textos omitidos. Uno omitido sale de toda la historia de ese dato: lo anterior a una corrección es también
 * lo corregido por la que vino antes. Rechaza (`omision-invalida`, 422), sin contar mayúsculas, tildes, espacios ni
 * puntuación:
 * - una corrección que no se congela o que no cambió ese texto;
 * - un texto que es el que vale hoy, o que está entero en ese, que se congela siempre;
 * - uno que queda, de otra forma o dentro de otro texto, en la historia de ese dato: se omite también, o la omisión no tapa
 *   nada;
 * - un motivo que dice un texto omitido, el suyo o el de otra, o dos de sus palabras seguidas: va en claro en lo congelado.
 *
 * Ningún error repite el texto. Con `registrada`, que es volver a armar un acta ya registrada, no rechaza: si una dejó de
 * caber es porque la red cambió, y la huella ya no es la misma.
 */
export function omitirTextos(
  red: RedRecibida,
  omisiones: readonly Omision[],
  { registrada }: { registrada: boolean },
): RedRecibida {
  if (omisiones.length === 0) return red;
  const todos = textosConVigente(red);
  const textos = new Map(todos.map((t) => [`${t.correccionId}\n${t.campo}`, t]));
  const errores: ErrorDeCampo[] = [];
  const omitidos = new Map<string, Set<string>>();
  const claveDe = ({ de }: TextoCorregido) => `${de.tipo}/${de.id}`;
  const rechazar = (correccionId: string, porque: string) =>
    errores.push({ campo: "omisiones", mensaje: `La corrección ${correccionId}: ${porque}` });
  for (const { correccionId, campo } of omisiones) {
    const texto = textos.get(`${correccionId}\n${campo}`);
    if (!texto) {
      rechazar(correccionId, "no está entre las que se congelan, o no cambió ese texto");
      continue;
    }
    if (texto.vigente !== null && loContiene(texto.vigente, texto.anterior)) {
      const cual = texto.anterior === texto.vigente ? "es el que vale hoy" : `está, ${SALVO}, en el que vale hoy`;
      rechazar(correccionId, `su texto anterior ${cual}, y ese se congela: primero hay que corregirlo`);
      continue;
    }
    const clave = claveDe(texto);
    omitidos.set(clave, (omitidos.get(clave) ?? new Set()).add(texto.anterior));
  }
  if (!registrada) {
    for (const t of todos) {
      const suyos = omitidos.get(claveDe(t));
      if (!suyos || suyos.has(t.anterior) || ![...suyos].some((omitido) => loContiene(t.anterior, omitido))) continue;
      const que = `su texto anterior es o contiene, ${SALVO}, uno de los que se omiten`;
      rechazar(t.correccionId, `${que}: hay que omitirla también`);
    }
    const textosOmitidos = [...new Set([...omitidos.values()].flatMap((suyos) => [...suyos]))];
    // Un texto sin ninguna letra ni número estaría en cualquier motivo: no dice nada.
    const dichos = textosOmitidos.map(loQueDice).filter((d) => d !== "");
    const pares = new Set(textosOmitidos.flatMap(paresDe));
    for (const { correccionId, motivo } of omisiones) {
      const palabras = palabrasDe(motivo);
      const dice = palabras.join("");
      const loRepite =
        dichos.some((d) => dice.includes(d)) ||
        dicenAlgoDe(palabras, pares) ||
        dicenAlgoDe(sinParticulas(palabras), pares);
      if (!loRepite) continue;
      const que = "El motivo repite un texto que se omite, o dos palabras seguidas de uno";
      const mensaje = `${correccionId}: ${que}, y el motivo se congela: escribilo sin él`;
      errores.push({ campo: "omisiones", mensaje });
    }
  }
  if (errores.length > 0 && !registrada) {
    throw omisionInvalida("omision-invalida", "La omisión no se puede hacer", errores);
  }
  const sin = <T>(clave: string, valor: T): T | TextoOmitido =>
    typeof valor === "string" && omitidos.get(clave)?.has(valor) ? OMITIDO : valor;
  const sinNombres = <C extends { campo: string }>(clave: string, correcciones: C[]): C[] =>
    correcciones.map((c) =>
      esDeNombre(c) ? { ...c, anterior: sin(clave, c.anterior), corregido: sin(clave, c.corregido) } : c,
    );
  const { linea, ramales } = red.nombres;
  const enEstaciones = <E extends EstacionRecibida | EstacionSinUbicar>(estaciones: E[]): E[] =>
    estaciones.map((e) => ({ ...e, correcciones: sinNombres(`estacion/${e.estacionId}`, e.correcciones) }));
  return {
    ...red,
    nombres: {
      linea: { ...linea, correcciones: sinNombres(`linea/${linea.codigo}`, linea.correcciones) },
      ramales: ramales.map((r) => ({ ...r, correcciones: sinNombres(`ramal/${r.ramal}`, r.correcciones) })),
    },
    estaciones: enEstaciones(red.estaciones),
    estacionesSinUbicar: enEstaciones(red.estacionesSinUbicar),
    elementos: red.elementos.map((e) => {
      if (!esDeTramo(e) || "sinDato" in e.recibido.fila) return e;
      const { fila } = e.recibido;
      const clave = `fila-del-listado/${fila.filaId}`;
      const enFila = <F extends FilaRecibida>(f: F): F => ({ ...f, entre: sin(clave, f.entre) });
      return {
        ...e,
        recibido: {
          ...e.recibido,
          fila: {
            ...fila,
            loCargadoDeLaPlanilla: enFila(fila.loCargadoDeLaPlanilla),
            correcciones: fila.correcciones.map((c) => ({
              ...c,
              anterior: enFila(c.anterior),
              corregido: enFila(c.corregido),
            })),
          },
        },
      };
    }),
  };
}
