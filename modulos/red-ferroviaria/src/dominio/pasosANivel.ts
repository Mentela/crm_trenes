// Inventario de pasos a nivel (PaN) de las tres líneas (REQ-RED-013), con el informe de carga de los listados
// (REQ-RED-004) y el control de la provincia contra la jurisdicción del km (REQ-RED-020). Reglas puras, sin base.
//
// PBCP Belgrano anexo 1, p. 25 y ss. («Listado de cruces ferroviales oficiales»); PBCP San Martín anexo 1, p. 35–77
// (división, estación, km, nombre y tipo de protección; hallazgo 12, SM-26); PBCP Urquiza anexo 1, p. 40–53 (división,
// ramal, km, tipo, provincia y denominación, sin la protección; hallazgo 13). Técnico 2.1.1.18 (PaN), 27.10.1 y 27.10.4
// (el ferrocarril coloca las señales P.1 y P.3); anexo IV 5.3.3: las multas de PaN dependen de la protección, y las de
// barreras automáticas solo rigen en zona urbana, por eso la protección y la zona urbana se versionan con fecha.
//
// La planilla transcripta tiene las mismas columnas para las tres líneas; lo que un anexo no imprime va vacío y queda
// «sin dato» con su texto original (contrato 5.2.7: lo que no está no se adivina). Lo «sin dato» no se observa en el
// informe (lo haría con cada fila de Urquiza): sale en el listado para relevar. Sí se observa un valor impreso que no
// se reconoce, porque puede ser un error de la transcripción.
//
// En Urquiza la columna tipo (p. 40–53) trae «paso a nivel» o «eje de estación» (hallazgo 13), no vehicular o peatonal:
// «paso a nivel» se carga sin observar la fila, con el tipo «sin dato» (y el carácter, que Urquiza no imprime) para
// relevar; «eje de estación» no es un paso a nivel y sale en el informe como referencia, como en el listado de obras de
// arte (T1-100). Lo que quedó «sin dato» de lo fijo se completa una sola vez con su fundamento; lo cargado no se pisa.
import { ErrorDeDominio } from "@crm/nucleo";
import { leerCampoDeSuperestructura } from "./activosLineales.ts";
import type { CampoSinDato } from "./capas.ts";
import {
  type EntradaDelInforme,
  type EntradaSinArchivo,
  observacion,
  ordenarEntradas,
  rechazo,
  type UbicacionEnElArchivo,
} from "./informeDeCarga.ts";
import { type CodigoDeProvincia, esProvincia, PROVINCIAS } from "./jurisdiccion.ts";
import { enMetros, extremosEnMetros, normalizarKm } from "./km.ts";
import { formatearKm, idDeRamal, type RechazoPosterior } from "./listadoDeRamales.ts";
import { leerPlanilla } from "./planilla.ts";

export const COLUMNAS_DE_PASOS_A_NIVEL = [
  "pagina",
  "fila",
  "ramal",
  "km",
  "denominacion",
  "provincia",
  "tipo",
  "caracter",
  "proteccion",
  "zona_urbana",
  "p1",
  "p3",
] as const;

/** REQ-RED-013: vehicular o peatonal. */
export const TIPOS_DE_PASO = ["vehicular", "peatonal"] as const;
export type TipoDePaso = (typeof TIPOS_DE_PASO)[number];

/** REQ-RED-013: público o particular. */
export const CARACTERES_DE_PASO = ["publico", "particular"] as const;
export type CaracterDePaso = (typeof CARACTERES_DE_PASO)[number];

/** REQ-RED-013; anexo IV 5.3.3: la protección define qué infracciones aplican. */
export const PROTECCIONES_DE_PASO = [
  "senalizacion-pasiva",
  "barrera-manual",
  "barrera-automatica",
  "fonoluminosa",
] as const;
export type ProteccionDePaso = (typeof PROTECCIONES_DE_PASO)[number];

/** Un campo de un PaN: su valor o «sin dato» con el texto que imprimió el anexo. */
export type CampoDePaso<T> = T | CampoSinDato;

/** Lo que el anexo fija de cada PaN y no cambia con el tiempo. */
export type DatosFijosDelPaso = {
  denominacion: CampoDePaso<string>;
  provincia: CampoDePaso<CodigoDeProvincia>;
  tipo: CampoDePaso<TipoDePaso>;
  caracter: CampoDePaso<CaracterDePaso>;
};

/** Lo que se versiona con fecha (anexo IV 5.3.3: el régimen de multa de cada día depende de esto). */
export type AtributosDelPaso = {
  proteccion: CampoDePaso<ProteccionDePaso>;
  zonaUrbana: CampoDePaso<boolean>;
  /** Técnico 27.10.4: señal P.1 colocada. */
  senalP1: CampoDePaso<boolean>;
  /** Técnico 27.10.4: señal P.3 «Cruz de San Andrés» colocada. */
  senalP3: CampoDePaso<boolean>;
};

/** Los campos de un PaN, en el orden en que salen en el listado para relevar. */
export const CAMPOS_DE_PASO_A_NIVEL = [
  "denominacion",
  "provincia",
  "tipo",
  "caracter",
  "proteccion",
  "zonaUrbana",
  "senalP1",
  "senalP3",
] as const;
export type CampoDePasoANivel = (typeof CAMPOS_DE_PASO_A_NIVEL)[number];

/** Un campo sin dato de un PaN, con el texto que imprimió el anexo (vacío si no imprimió nada). */
export type CampoDePasoSinDato = { campo: CampoDePasoANivel; texto: string };

/** Una fila de «eje de estación» del listado de Urquiza: referencia, no PaN (REQ-RED-013). */
export type EjeDeEstacionDelListado = UbicacionEnElArchivo & { codigoDeRamal: string; ramal: string; km: number };

/** Una fila del listado de PaN que se puede cargar si el ramal está en la red y es de la línea. */
export type FilaDePasoANivel = UbicacionEnElArchivo & {
  origen: { archivo: string; pagina: number; fila: number };
  codigoDeRamal: string;
  ramal: string;
  km: number;
  fijos: DatosFijosDelPaso;
  atributos: AtributosDelPaso;
};

export type PasosANivelAnalizados = {
  archivo: string;
  linea: string;
  leidas: number;
  filas: FilaDePasoANivel[];
  ejesDeEstacion: EjeDeEstacionDelListado[];
  entradas: EntradaSinArchivo[];
};

/**
 * El informe de la carga de los PaN de una línea. Importar dos veces el mismo archivo da el mismo. `referencias` son
 * las filas de «eje de estación» de Urquiza, que no se cargan como PaN.
 */
export type InformeDePasosANivel = {
  archivo: string;
  linea: string;
  filas: { leidas: number; cargadas: number; observadas: number; rechazadas: number; referencias: number };
  entradas: EntradaDelInforme[];
};

const comparable = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const PROVINCIA_POR_NOMBRE: ReadonlyMap<string, CodigoDeProvincia> = new Map([
  ...(Object.entries(PROVINCIAS) as [CodigoDeProvincia, string][]).map(
    ([codigo, nombre]) => [comparable(nombre), codigo] as const,
  ),
  ["capital federal", "AR-C"],
  ["caba", "AR-C"],
  ["ciudad de buenos aires", "AR-C"],
  ["bs as", "AR-B"],
  ["pcia de buenos aires", "AR-B"],
  ["provincia de buenos aires", "AR-B"],
  ["tierra del fuego", "AR-V"],
]);

/** La provincia por su nombre como lo imprime el anexo (sin tildes, mayúsculas ni puntos) o su código ISO 3166-2:AR. */
export function leerProvincia(texto: string): CodigoDeProvincia | null {
  const limpio = texto.trim();
  if (esProvincia(limpio.toUpperCase())) return limpio.toUpperCase() as CodigoDeProvincia;
  return PROVINCIA_POR_NOMBRE.get(comparable(limpio)) ?? null;
}

const TIPOS: Record<string, TipoDePaso> = { vehicular: "vehicular", peatonal: "peatonal" };
/** PBCP Urquiza anexo 1, p. 40–53: la columna tipo dice si la fila es un paso a nivel o un eje de estación. */
const TIPO_PASO_A_NIVEL = "paso a nivel";
const TIPO_EJE_DE_ESTACION = "eje de estacion";
const CARACTERES: Record<string, CaracterDePaso> = { publico: "publico", particular: "particular" };
const PROTECCIONES: Record<string, ProteccionDePaso> = {
  "senalizacion pasiva": "senalizacion-pasiva",
  pasiva: "senalizacion-pasiva",
  "barrera manual": "barrera-manual",
  "barreras manuales": "barrera-manual",
  "barrera automatica": "barrera-automatica",
  "barreras automaticas": "barrera-automatica",
  fonoluminosa: "fonoluminosa",
  "senal fonoluminosa": "fonoluminosa",
};
const SI_NO: Record<string, boolean> = { si: true, s: true, no: false, n: false };

const NOMBRES: Record<CampoDePasoANivel, string> = {
  denominacion: "denominación",
  provincia: "provincia",
  tipo: "tipo",
  caracter: "carácter",
  proteccion: "protección",
  zonaUrbana: "zona urbana",
  senalP1: "P.1",
  senalP3: "P.3",
};

/**
 * Lee una celda con su tabla de valores: el valor, «sin dato» con el texto si el anexo no lo informa, o «sin dato»
 * con el texto y la marca `noReconocido` si imprime algo que no se entiende.
 */
function leerCelda<T>(
  celda: string,
  leer: (texto: string) => T | null,
): { valor: CampoDePaso<T>; noReconocido: boolean } {
  const campo = leerCampoDeSuperestructura(celda);
  if (typeof campo !== "string") return { valor: campo, noReconocido: false };
  const valor = leer(campo);
  return valor === null
    ? { valor: { sinDato: true, texto: celda }, noReconocido: true }
    : { valor, noReconocido: false };
}

const deTabla =
  <T>(tabla: Record<string, T>) =>
  (texto: string) =>
    Object.hasOwn(tabla, comparable(texto)) ? (tabla[comparable(texto)] as T) : null;

/**
 * Lo que identifica a un PaN en el inventario: ramal, km y denominación (sin tildes, mayúsculas ni puntos). Dos PaN
 * en el mismo km valen si se llaman distinto (un paso vehicular y uno peatonal).
 */
export function claveDePaso(paso: { ramal: string; km: number; denominacion: CampoDePaso<string> }): string {
  const denominacion = typeof paso.denominacion === "string" ? paso.denominacion : paso.denominacion.texto;
  return `${paso.ramal}/${enMetros(paso.km)}/${comparable(denominacion)}`;
}

/**
 * Lee la planilla de PaN (`COLUMNAS_DE_PASOS_A_NIVEL`) y decide qué filas se pueden cargar. Rechaza la fila sin ramal
 * (`sin-ramal`), con un km que no se puede leer (`progresiva-invalida`) y el PaN que ya vino en el mismo archivo con el
 * mismo ramal, km y denominación (`duplicado`); observa la que imprime un valor que no se reconoce
 * (`valor-no-reconocido`), que queda «sin dato» con su texto.
 */
export function analizarPasosANivel(entrada: {
  linea: string;
  archivo: string;
  contenido: string;
}): PasosANivelAnalizados {
  const { filas: leidas, rechazos } = leerPlanilla(entrada.contenido, COLUMNAS_DE_PASOS_A_NIVEL);
  const entradas: EntradaSinArchivo[] = [...rechazos];
  const filas: FilaDePasoANivel[] = [];
  const ejesDeEstacion: EjeDeEstacionDelListado[] = [];
  const vistas = new Map<string, FilaDePasoANivel>();

  for (const f of leidas) {
    const ubicacion = { lineaDelArchivo: f.lineaDelArchivo, pagina: f.pagina, fila: f.fila, texto: f.texto };
    const c = f.celdas;
    const ramal = c.ramal === "" ? null : idDeRamal(c.ramal);
    if (ramal === null) {
      entradas.push(rechazo(ubicacion, "sin-ramal", "La fila no trae el código del ramal"));
      continue;
    }
    let km: number;
    try {
      km = normalizarKm(c.km);
    } catch (error) {
      if (!(error instanceof ErrorDeDominio)) throw error;
      entradas.push(rechazo(ubicacion, "progresiva-invalida", `El km «${c.km}» no se puede leer: ${error.message}`));
      continue;
    }
    const tipoDeUrquiza = comparable(c.tipo);
    if (tipoDeUrquiza === TIPO_EJE_DE_ESTACION) {
      // PBCP Urquiza anexo 1, p. 40–53: el eje de estación es una referencia, no un paso a nivel.
      entradas.push(
        rechazo(ubicacion, "eje-de-estacion", "Eje de estación: se usa como referencia y no se carga como PaN"),
      );
      ejesDeEstacion.push({ ...ubicacion, codigoDeRamal: c.ramal, ramal, km });
      continue;
    }
    const celdas = {
      denominacion: leerCelda(c.denominacion, (t) => t),
      provincia: leerCelda(c.provincia, leerProvincia),
      // PBCP Urquiza anexo 1, p. 40–53: «paso a nivel» no dice si es vehicular o peatonal; queda para relevar.
      tipo:
        tipoDeUrquiza === TIPO_PASO_A_NIVEL
          ? { valor: { sinDato: true as const, texto: c.tipo }, noReconocido: false }
          : leerCelda(c.tipo, deTabla(TIPOS)),
      caracter: leerCelda(c.caracter, deTabla(CARACTERES)),
      proteccion: leerCelda(c.proteccion, deTabla(PROTECCIONES)),
      zonaUrbana: leerCelda(c.zona_urbana, deTabla(SI_NO)),
      senalP1: leerCelda(c.p1, deTabla(SI_NO)),
      senalP3: leerCelda(c.p3, deTabla(SI_NO)),
    };
    const clave = claveDePaso({ ramal, km, denominacion: celdas.denominacion.valor });
    const anterior = vistas.get(clave);
    if (anterior) {
      entradas.push(
        rechazo(
          ubicacion,
          "duplicado",
          `El PaN ${c.denominacion || "sin denominación"} del km ${formatearKm(km)} del ramal ${c.ramal} ya viene en ` +
            `la fila ${anterior.origen.fila} de la página ${anterior.origen.pagina}`,
        ),
      );
      continue;
    }
    const noReconocidos = CAMPOS_DE_PASO_A_NIVEL.filter((campo) => celdas[campo].noReconocido);
    if (noReconocidos.length > 0) {
      const detalle = noReconocidos
        .map((campo) => `${NOMBRES[campo]}: «${(celdas[campo].valor as CampoSinDato).texto}»`)
        .join("; ");
      entradas.push(observacion(ubicacion, "valor-no-reconocido", detalle));
    }
    const fila: FilaDePasoANivel = {
      ...ubicacion,
      origen: { archivo: entrada.archivo, pagina: f.pagina, fila: f.fila },
      codigoDeRamal: c.ramal,
      ramal,
      km,
      fijos: {
        denominacion: celdas.denominacion.valor,
        provincia: celdas.provincia.valor,
        tipo: celdas.tipo.valor,
        caracter: celdas.caracter.valor,
      },
      atributos: {
        proteccion: celdas.proteccion.valor,
        zonaUrbana: celdas.zonaUrbana.valor,
        senalP1: celdas.senalP1.valor,
        senalP3: celdas.senalP3.valor,
      },
    };
    vistas.set(clave, fila);
    filas.push(fila);
  }
  return {
    archivo: entrada.archivo,
    linea: entrada.linea,
    leidas: leidas.length + rechazos.length,
    filas,
    ejesDeEstacion,
    entradas,
  };
}

/**
 * REQ-RED-020: el detalle de la observación si la provincia que imprime el anexo no es la de la jurisdicción del km;
 * `null` si coinciden, si el km no tiene jurisdicción cargada (eso lo lista `huecosDeJurisdiccion`) o si el anexo no
 * trae la provincia.
 */
export function provinciaDistinta(
  fila: Pick<FilaDePasoANivel, "km" | "codigoDeRamal"> & { fijos: Pick<DatosFijosDelPaso, "provincia"> },
  jurisdiccion: { provincia: { codigo: CodigoDeProvincia; nombre: string } } | undefined,
): string | null {
  const provincia = fila.fijos.provincia;
  if (jurisdiccion === undefined || typeof provincia !== "string" || provincia === jurisdiccion.provincia.codigo) {
    return null;
  }
  return (
    `El anexo dice ${PROVINCIAS[provincia]} y el km ${formatearKm(fila.km)} del ramal ${fila.codigoDeRamal} cae en ` +
    jurisdiccion.provincia.nombre
  );
}

/**
 * Cierra el informe: saca las filas que la aplicación rechazó con datos de la base (y sus observaciones), suma las
 * observaciones que salen de la base (la provincia distinta de la jurisdicción) y cuenta las filas. Una fila de «eje de
 * estación» cuenta como referencia y no como rechazada.
 */
export function cerrarInformeDePasosANivel(
  analizado: PasosANivelAnalizados,
  rechazos: readonly RechazoPosterior[],
  observaciones: readonly RechazoPosterior[],
): { filas: FilaDePasoANivel[]; informe: InformeDePasosANivel } {
  const rechazadas = new Map(rechazos.map((r) => [r.lineaDelArchivo, r]));
  const filas = analizado.filas.filter((f) => !rechazadas.has(f.lineaDelArchivo));
  const entradas = analizado.entradas.filter((e) => e.estado === "rechazada" || !rechazadas.has(e.lineaDelArchivo));
  for (const f of analizado.filas) {
    const r = rechazadas.get(f.lineaDelArchivo);
    if (r) entradas.push(rechazo(f, r.motivo, r.detalle));
  }
  const porLinea = new Map(filas.map((f) => [f.lineaDelArchivo, f]));
  for (const o of observaciones) {
    const f = porLinea.get(o.lineaDelArchivo);
    if (f) entradas.push(observacion(f, o.motivo, o.detalle));
  }
  const ordenadas = ordenarEntradas(entradas).map((e) => ({ archivo: analizado.archivo, ...e }));
  const referencias = new Set(analizado.ejesDeEstacion.map((e) => e.lineaDelArchivo));
  const contar = (estado: EntradaDelInforme["estado"]) =>
    new Set(
      ordenadas.filter((e) => e.estado === estado && !referencias.has(e.lineaDelArchivo)).map((e) => e.lineaDelArchivo),
    ).size;
  return {
    filas,
    informe: {
      archivo: analizado.archivo,
      linea: analizado.linea,
      filas: {
        leidas: analizado.leidas,
        cargadas: filas.length,
        observadas: contar("observada"),
        rechazadas: contar("rechazada"),
        referencias: referencias.size,
      },
      entradas: ordenadas,
    },
  };
}

/**
 * Los PaN del ramal entre dos km (REQ-RED-013: el listado de un tramo), con los extremos, en cualquier orden de los km
 * (los ramales descendentes) y comparando a la milésima.
 */
export function pasosANivelEntre<P extends { ramal: string; km: number }>(
  pasos: readonly P[],
  rango: { ramal: string; kmDesde: number; kmHasta: number },
): P[] {
  const [desde, hasta] = extremosEnMetros(rango);
  return pasos.filter((p) => p.ramal === rango.ramal && enMetros(p.km) >= desde && enMetros(p.km) <= hasta);
}

const esSinDato = (valor: unknown): valor is CampoSinDato =>
  typeof valor === "object" && valor !== null && (valor as CampoSinDato).sinDato === true;

/** Los campos sin dato de un PaN, con el texto del anexo: lo que hay que relevar (REQ-RED-013). */
export function camposSinDato(paso: DatosFijosDelPaso & AtributosDelPaso): CampoDePasoSinDato[] {
  return CAMPOS_DE_PASO_A_NIVEL.flatMap((campo) => {
    const valor = paso[campo];
    return esSinDato(valor) ? [{ campo, texto: valor.texto }] : [];
  });
}

/** Lo que pide un cambio de los atributos versionados de un PaN: uno o varios de ellos. */
export type CambioDeAtributos = Partial<{
  proteccion: ProteccionDePaso;
  zonaUrbana: boolean;
  senalP1: boolean;
  senalP3: boolean;
}>;

type ErrorDeCampo = { campo: string; mensaje: string };

export const pasoANivelInvalido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "paso-a-nivel-invalido",
    titulo: "El paso a nivel no se puede cambiar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

/**
 * Valida el cambio de la protección, la zona urbana o las señales P.1 y P.3 de un PaN: al menos uno, cada uno con un
 * valor del pliego (no se vuelve a «sin dato»). Lanza `paso-a-nivel-invalido` (422) con todos los problemas juntos.
 */
export function validarCambioDeAtributos(entrada: CambioDeAtributos): CambioDeAtributos {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const cambio: CambioDeAtributos = {};
  if (e.proteccion !== undefined) {
    if (PROTECCIONES_DE_PASO.includes(e.proteccion as ProteccionDePaso)) {
      cambio.proteccion = e.proteccion as ProteccionDePaso;
    } else {
      errores.push({ campo: "proteccion", mensaje: `La protección es una de ${PROTECCIONES_DE_PASO.join(", ")}` });
    }
  }
  for (const campo of ["zonaUrbana", "senalP1", "senalP3"] as const) {
    if (e[campo] === undefined) continue;
    if (typeof e[campo] === "boolean") cambio[campo] = e[campo];
    else errores.push({ campo, mensaje: `${NOMBRES[campo]} va como verdadero o falso` });
  }
  if (errores.length === 0 && Object.keys(cambio).length === 0) {
    errores.push({
      campo: "proteccion",
      mensaje: "Indicá qué cambia: la protección, la zona urbana o la presencia de P.1 o P.3",
    });
  }
  if (errores.length > 0) throw pasoANivelInvalido(errores);
  return cambio;
}

/** Los campos fijos de un PaN: lo que imprime el anexo. Cambian solo con una corrección (T1-419). */
export const CAMPOS_FIJOS_DE_PASO = ["denominacion", "provincia", "tipo", "caracter"] as const;
export type CampoFijoDePaso = (typeof CAMPOS_FIJOS_DE_PASO)[number];

/** Los valores con que se completan campos fijos que quedaron «sin dato». */
export type ValoresDeDatosFijos = Partial<{
  denominacion: string;
  provincia: CodigoDeProvincia;
  tipo: TipoDePaso;
  caracter: CaracterDePaso;
}>;

/** Lo que pide completar campos fijos de un PaN: uno o varios, con el fundamento (el relevamiento que los respalda). */
export type EntradaDeDatosFijos = Partial<{
  denominacion: string;
  provincia: string;
  tipo: TipoDePaso;
  caracter: CaracterDePaso;
}> & { fundamento: string };

/** Lee los campos fijos que vengan, cada uno con un valor del pliego (la provincia, por su nombre o su código ISO). */
export function validarDatosFijos(entrada: object): { campos: ValoresDeDatosFijos; errores: ErrorDeCampo[] } {
  const e = entrada as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const campos: ValoresDeDatosFijos = {};
  if (e.denominacion !== undefined) {
    if (typeof e.denominacion === "string" && e.denominacion.trim() !== "") campos.denominacion = e.denominacion.trim();
    else errores.push({ campo: "denominacion", mensaje: "La denominación no puede quedar vacía" });
  }
  if (e.provincia !== undefined) {
    const provincia = typeof e.provincia === "string" ? leerProvincia(e.provincia) : null;
    if (provincia !== null) campos.provincia = provincia;
    else errores.push({ campo: "provincia", mensaje: "La provincia va por su nombre o su código ISO 3166-2:AR" });
  }
  if (e.tipo !== undefined) {
    if (TIPOS_DE_PASO.includes(e.tipo as TipoDePaso)) campos.tipo = e.tipo as TipoDePaso;
    else errores.push({ campo: "tipo", mensaje: `El tipo es uno de ${TIPOS_DE_PASO.join(", ")}` });
  }
  if (e.caracter !== undefined) {
    if (CARACTERES_DE_PASO.includes(e.caracter as CaracterDePaso)) campos.caracter = e.caracter as CaracterDePaso;
    else errores.push({ campo: "caracter", mensaje: `El carácter es uno de ${CARACTERES_DE_PASO.join(", ")}` });
  }
  return { campos, errores };
}

/**
 * Valida el completado de campos fijos de un PaN (REQ-RED-013: lo que el anexo no trae se releva): al menos uno, cada
 * uno con un valor del pliego (la provincia por su nombre o su código ISO), y un fundamento. Lanza
 * `paso-a-nivel-invalido` (422) con todos los problemas juntos.
 */
export function validarCompletadoDeDatosFijos(entrada: EntradaDeDatosFijos): {
  campos: ValoresDeDatosFijos;
  fundamento: string;
} {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const { campos, errores } = validarDatosFijos(e);
  const fundamento = typeof e.fundamento === "string" ? e.fundamento.trim() : "";
  if (fundamento === "") {
    errores.push({
      campo: "fundamento",
      mensaje: "Indicá el fundamento: el relevamiento o el acto que respalda el dato",
    });
  }
  if (errores.length === 0 && Object.keys(campos).length === 0) {
    errores.push({
      campo: "tipo",
      mensaje: "Indicá qué se completa: la denominación, la provincia, el tipo o el carácter",
    });
  }
  if (errores.length > 0) throw pasoANivelInvalido(errores);
  return { campos, fundamento };
}

/**
 * REQ-RED-013 y contrato 24.3.3: solo se completa lo que quedó «sin dato»; un valor ya cargado no se pisa. Lanza
 * `paso-a-nivel-invalido` (422) con cada campo que ya tiene valor.
 */
export function rechazarSiYaTieneValor(fijos: DatosFijosDelPaso, campos: ValoresDeDatosFijos): void {
  const errores = CAMPOS_FIJOS_DE_PASO.filter((c) => campos[c] !== undefined && !esSinDato(fijos[c])).map((c) => ({
    campo: c,
    mensaje: `${NOMBRES[c][0]?.toUpperCase()}${NOMBRES[c].slice(1)} ya tiene valor («${fijos[c] as string}»): un dato cargado no se pisa`,
  }));
  if (errores.length > 0) throw pasoANivelInvalido(errores);
}
