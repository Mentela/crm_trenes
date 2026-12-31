// Inventario de obras de arte (OdA) de las tres líneas (REQ-RED-017), con su calificación fechada (REQ-RED-018), el
// informe de carga de los listados (REQ-RED-004), lo que queda más allá de un límite de la concesión (REQ-RED-007) y la
// provincia contra la jurisdicción del km (REQ-RED-020). Reglas puras, sin base.
//
// PBCP Belgrano anexo 1, p. 57–88 (la p. 88 trae la leyenda de los códigos EA, CB, FB, CR y ES); PBCP San Martín
// anexo 1, p. 28–33 (descripción, luz, material, estado por componente B, R, M, MB y observaciones; hallazgo 12,
// SM-25); PBCP Urquiza anexo 1, p. 30–38 (ramal, km, tipo «obra de arte» o «eje de estación», provincia y longitud;
// hallazgo 13). Técnico 2.1.1.15: OdA son alcantarillas, puentes sobre agua, puentes a desnivel, viaductos y túneles.
// Anexo IV 5.3.1.1: las infracciones sobre OdA de tablero abierto se multiplican por 1,5, por eso un puente sin el dato
// del tablero sale en el listado para relevar. Técnico 27.9.1: cada OdA lleva una calificación de bueno, regular o malo.
//
// La planilla transcripta tiene las mismas columnas para las tres líneas; lo que un anexo no imprime va vacío y queda
// «sin dato» con su texto original (contrato 5.2.7). Las filas de «eje de estación» de Urquiza son referencias: no se
// cargan como OdA y quedan en el informe.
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
import type { CodigoDeProvincia } from "./jurisdiccion.ts";
import { enMetros, extremosEnMetros, normalizarKm } from "./km.ts";
import { type LimiteParaElPunto, limiteSuperado } from "./limites.ts";
import { formatearKm, idDeRamal, type RechazoPosterior } from "./listadoDeRamales.ts";
import { leerProvincia } from "./pasosANivel.ts";
import { leerPlanilla } from "./planilla.ts";
import { esFechaCivil, type FechaCivil } from "./vigencia.ts";

export const COLUMNAS_DE_OBRAS_DE_ARTE = [
  "pagina",
  "fila",
  "ramal",
  "km",
  "tipo",
  "tablero",
  "longitud",
  "luz",
  "material",
  "provincia",
  "estado_tramo",
  "estado_pilares",
  "estado_alas",
  "estado_general",
  "observaciones",
] as const;

/** Técnico 2.1.1.15 y REQ-RED-017: las clases de obra de arte que traen los anexos. */
export const TIPOS_DE_OBRA_DE_ARTE = [
  "puente-metalico",
  "puente-de-hormigon",
  "alcantarilla",
  "viaducto",
  "tunel",
  "puente-a-desnivel",
] as const;
export type TipoDeObraDeArte = (typeof TIPOS_DE_OBRA_DE_ARTE)[number];

/** Anexo IV 5.3.1.1: tablero abierto (× 1,5 en las multas) o cerrado. */
export const TABLEROS = ["abierto", "cerrado"] as const;
export type Tablero = (typeof TABLEROS)[number];

/** Las clases que tienen tablero: un puente sin el dato sale en el listado para relevar (anexo IV 5.3.1.1). */
const TIPOS_CON_TABLERO: readonly TipoDeObraDeArte[] = [
  "puente-metalico",
  "puente-de-hormigon",
  "viaducto",
  "puente-a-desnivel",
];

/** Si la clase tiene tablero; sin saber la clase (`null`), se releva igual. */
export const tieneTablero = (tipo: string | null) =>
  tipo === null || (TIPOS_CON_TABLERO as readonly string[]).includes(tipo);

/** Técnico 27.9.1: la calificación de cada OdA. */
export const CALIFICACIONES = ["bueno", "regular", "malo"] as const;
export type Calificacion = (typeof CALIFICACIONES)[number];

/**
 * Los códigos de estado de los anexos, con su significado (REQ-RED-017). B, R, M y MB son del anexo de San Martín;
 * EA, CB, FB, CR y ES, de la leyenda de la p. 88 del anexo de Belgrano. «MB» se toma como «bueno» («Interpretación:
 * validar con el asesor»: el técnico 27.9.1 solo usa tres niveles) y conserva su valor original.
 */
export const CODIGOS_DE_ESTADO = {
  B: { significado: "bueno", calificacion: "bueno" },
  R: { significado: "regular", calificacion: "regular" },
  M: { significado: "malo", calificacion: "malo" },
  MB: { significado: "muy bueno", calificacion: "bueno" },
  EA: { significado: "eliminar anclas", calificacion: null },
  CB: { significado: "completar perfil de balasto", calificacion: null },
  FB: { significado: "falta de balasto en cabeceras", calificacion: null },
  CR: { significado: "material corroído", calificacion: null },
  ES: { significado: "escurrimiento de balasto", calificacion: null },
} as const satisfies Record<string, { significado: string; calificacion: Calificacion | null }>;
export type CodigoDeEstado = keyof typeof CODIGOS_DE_ESTADO;

/** Los componentes con estado propio (REQ-RED-017): tramo, pilares, alas y estribos, y el estado general. */
export const COMPONENTES_DE_OBRA = ["tramo", "pilares", "alasYEstribos", "general"] as const;
export type ComponenteDeObra = (typeof COMPONENTES_DE_OBRA)[number];

/** El estado de un componente: los códigos que imprimió el anexo con su significado y el texto original. */
export type EstadoDeComponente = { texto: string; codigos: { codigo: CodigoDeEstado; significado: string }[] };

/** Un campo de una OdA: su valor o «sin dato» con el texto que imprimió el anexo. */
export type CampoDeObra<T> = T | CampoSinDato;

/** Lo que el anexo fija de cada OdA. `tablero` es `null` en las clases que no tienen (alcantarilla, túnel). */
export type DatosDeObraDeArte = {
  tipo: CampoDeObra<TipoDeObraDeArte>;
  tablero: CampoDeObra<Tablero> | null;
  /** Longitud en m (Urquiza) o «sin dato» con el texto («Solo menores a 10 mt»). */
  longitud: CampoDeObra<number>;
  /** Luz en m (San Martín). */
  luz: CampoDeObra<number>;
  material: CampoDeObra<string>;
  provincia: CampoDeObra<CodigoDeProvincia>;
  estados: Record<ComponenteDeObra, CampoDeObra<EstadoDeComponente>>;
  observaciones: string | null;
};

/** Los campos que se relevan de una OdA, en el orden en que salen en el listado para relevar. */
export const CAMPOS_DE_OBRA_DE_ARTE = ["tipo", "tablero", "longitud", "material", "provincia"] as const;
export type CampoDeObraDeArte = (typeof CAMPOS_DE_OBRA_DE_ARTE)[number];
export type CampoDeObraSinDato = { campo: CampoDeObraDeArte; texto: string };

/** REQ-RED-007: dentro de la concesión o más allá de un límite. */
export type AlcanceDeLaObra = "concesion" | "fuera-de-la-concesion";

/** Una fila del listado que se puede cargar como OdA si el ramal está en la red y es de la línea. */
export type FilaDeObraDeArte = UbicacionEnElArchivo & {
  origen: { archivo: string; pagina: number; fila: number };
  codigoDeRamal: string;
  ramal: string;
  km: number;
  alcance: AlcanceDeLaObra;
  datos: DatosDeObraDeArte;
  /** La calificación del inventario inicial, del estado general (REQ-RED-018), o `null` si el anexo no la trae. */
  calificacionInicial: { calificacion: Calificacion; valorOriginal: CodigoDeEstado } | null;
};

/** Una fila de «eje de estación» de Urquiza: referencia, no OdA (REQ-RED-017). */
export type EjeDeEstacion = UbicacionEnElArchivo & { codigoDeRamal: string; ramal: string; km: number };

export type ObrasDeArteAnalizadas = {
  archivo: string;
  linea: string;
  leidas: number;
  filas: FilaDeObraDeArte[];
  ejesDeEstacion: EjeDeEstacion[];
  entradas: EntradaSinArchivo[];
};

/** El informe de la carga de las OdA de una línea. `referencias` son las filas de «eje de estación». */
export type InformeDeObrasDeArte = {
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

const TIPOS: Record<string, TipoDeObraDeArte> = {
  "puente metalico": "puente-metalico",
  "puente de hormigon": "puente-de-hormigon",
  "puente de hormigon armado": "puente-de-hormigon",
  alcantarilla: "alcantarilla",
  viaducto: "viaducto",
  tunel: "tunel",
  "puente a desnivel": "puente-a-desnivel",
  "puente a distinto nivel": "puente-a-desnivel",
};
/** Urquiza solo dice «obra de arte»: la clase queda «sin dato» con ese texto, sin observarla. */
const TIPO_GENERICO = "obra de arte";
const EJE_DE_ESTACION = "eje de estacion";
const TABLEROS_POR_TEXTO: Record<string, Tablero> = { abierto: "abierto", cerrado: "cerrado" };

const NOMBRES: Record<string, string> = {
  tipo: "tipo",
  tablero: "tablero",
  longitud: "longitud",
  luz: "luz",
  provincia: "provincia",
  tramo: "estado del tramo",
  pilares: "estado de los pilares",
  alasYEstribos: "estado de las alas y estribos",
  general: "estado general",
};

type Celda<T> = { valor: CampoDeObra<T>; noReconocido: boolean };

function leerCelda<T>(celda: string, leer: (texto: string) => T | null): Celda<T> {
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

/** Metros con coma decimal («12,50»), mayores que cero; `null` si no es un número. */
function leerMetros(texto: string): number | null {
  try {
    const metros = normalizarKm(texto, "metros");
    return metros > 0 ? metros : null;
  } catch (error) {
    if (error instanceof ErrorDeDominio) return null;
    throw error;
  }
}

/** Los códigos de estado de una celda («B», «B EA», «CR, FB»), con su significado; `null` si alguno no se reconoce. */
export function leerEstado(texto: string): EstadoDeComponente | null {
  const partes = texto
    .trim()
    .toUpperCase()
    .split(/[\s,;/+-]+/)
    .filter((p) => p !== "");
  if (partes.length === 0) return null;
  const codigos: EstadoDeComponente["codigos"] = [];
  for (const parte of partes) {
    if (!Object.hasOwn(CODIGOS_DE_ESTADO, parte)) return null;
    const codigo = parte as CodigoDeEstado;
    codigos.push({ codigo, significado: CODIGOS_DE_ESTADO[codigo].significado });
  }
  return { texto: texto.trim(), codigos };
}

/**
 * La calificación del inventario inicial (REQ-RED-018): la del primer código del estado general que es B, R, M o MB
 * («MB» se toma como «bueno» y conserva el valor original), o `null` si el estado general no la trae.
 */
export function calificacionDelEstado(
  estado: CampoDeObra<EstadoDeComponente>,
): { calificacion: Calificacion; valorOriginal: CodigoDeEstado } | null {
  if (esSinDato(estado)) return null;
  for (const { codigo } of estado.codigos) {
    const calificacion = CODIGOS_DE_ESTADO[codigo].calificacion;
    if (calificacion !== null) return { calificacion, valorOriginal: codigo };
  }
  return null;
}

/**
 * Lo que identifica a una OdA en el inventario: ramal, km y el texto del tipo (sin tildes ni mayúsculas). Dos OdA en
 * el mismo km valen si son de tipo distinto (un puente y una alcantarilla de alivio).
 */
export function claveDeObra(obra: { ramal: string; km: number; tipo: CampoDeObra<TipoDeObraDeArte> }): string {
  const tipo = typeof obra.tipo === "string" ? obra.tipo : comparable(obra.tipo.texto);
  return `${obra.ramal}/${enMetros(obra.km)}/${tipo}`;
}

/**
 * Lee la planilla de OdA (`COLUMNAS_DE_OBRAS_DE_ARTE`) y decide qué filas se pueden cargar. Las filas de «eje de
 * estación» no son OdA: quedan como referencia en el informe (`eje-de-estacion`). Rechaza la fila sin ramal
 * (`sin-ramal`), con un km que no se puede leer (`progresiva-invalida`) y la OdA que ya vino en el mismo archivo con el
 * mismo ramal, km y tipo (`duplicado`); observa la que imprime un valor que no se reconoce (`valor-no-reconocido`), que
 * queda «sin dato» con su texto, y la que queda más allá de un límite de la concesión (`fuera-de-la-concesion`), que se
 * carga marcada (REQ-RED-007).
 */
export function analizarObrasDeArte(entrada: {
  linea: string;
  archivo: string;
  contenido: string;
  limites: readonly LimiteParaElPunto[];
}): ObrasDeArteAnalizadas {
  const { filas: leidas, rechazos } = leerPlanilla(entrada.contenido, COLUMNAS_DE_OBRAS_DE_ARTE);
  const entradas: EntradaSinArchivo[] = [...rechazos];
  const filas: FilaDeObraDeArte[] = [];
  const ejesDeEstacion: EjeDeEstacion[] = [];
  const vistas = new Map<string, FilaDeObraDeArte>();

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
    const limite = limiteSuperado(entrada.limites, { ramal, km });
    const fuera = limite ? `Queda más allá del límite de la concesión del km ${formatearKm(limite.km)}: ` : null;
    if (comparable(c.tipo) === EJE_DE_ESTACION) {
      // REQ-RED-017: el eje de estación es una referencia, no una OdA.
      entradas.push(
        rechazo(ubicacion, "eje-de-estacion", "Eje de estación: se usa como referencia y no se carga como OdA"),
      );
      // REQ-RED-007: la estación más allá del límite sale en el informe (Posadas km 598,199 en Urquiza).
      if (fuera) entradas.push(rechazo(ubicacion, "fuera-de-la-concesion", `${fuera}la estación queda afuera`));
      ejesDeEstacion.push({ ...ubicacion, codigoDeRamal: c.ramal, ramal, km });
      continue;
    }
    const tipo: Celda<TipoDeObraDeArte> =
      comparable(c.tipo) === TIPO_GENERICO
        ? { valor: { sinDato: true, texto: c.tipo }, noReconocido: false }
        : leerCelda(c.tipo, deTabla(TIPOS));
    const conTablero = typeof tipo.valor !== "string" || TIPOS_CON_TABLERO.includes(tipo.valor);
    const tablero: Celda<Tablero> | null = conTablero ? leerCelda(c.tablero, deTabla(TABLEROS_POR_TEXTO)) : null;
    const celdas = {
      tipo,
      tablero,
      longitud: leerCelda(c.longitud, leerMetros),
      luz: leerCelda(c.luz, leerMetros),
      provincia: leerCelda(c.provincia, leerProvincia),
      tramo: leerCelda(c.estado_tramo, leerEstado),
      pilares: leerCelda(c.estado_pilares, leerEstado),
      alasYEstribos: leerCelda(c.estado_alas, leerEstado),
      general: leerCelda(c.estado_general, leerEstado),
    };
    // «Solo menores a 10 mt» (Urquiza) no es un número pero es un dato del anexo: queda «sin dato» con su texto.
    if (celdas.longitud.noReconocido && /menor/i.test(c.longitud)) celdas.longitud.noReconocido = false;
    const clave = claveDeObra({ ramal, km, tipo: tipo.valor });
    const anterior = vistas.get(clave);
    if (anterior) {
      entradas.push(
        rechazo(
          ubicacion,
          "duplicado",
          `La OdA ${c.tipo || "sin tipo"} del km ${formatearKm(km)} del ramal ${c.ramal} ya viene en la fila ` +
            `${anterior.origen.fila} de la página ${anterior.origen.pagina}`,
        ),
      );
      continue;
    }
    const noReconocidos = (Object.entries(celdas) as [string, Celda<unknown> | null][]).filter(
      ([, celda]) => celda?.noReconocido,
    );
    if (noReconocidos.length > 0) {
      const detalle = noReconocidos
        .map(([campo, celda]) => `${NOMBRES[campo]}: «${((celda as Celda<unknown>).valor as CampoSinDato).texto}»`)
        .join("; ");
      entradas.push(observacion(ubicacion, "valor-no-reconocido", detalle));
    }
    if (fuera) {
      entradas.push(
        observacion(ubicacion, "fuera-de-la-concesion", `${fuera}se carga marcada «fuera de la concesión»`),
      );
    }
    const material = leerCampoDeSuperestructura(c.material);
    const datos: DatosDeObraDeArte = {
      tipo: tipo.valor,
      tablero: tablero === null ? null : tablero.valor,
      longitud: celdas.longitud.valor,
      luz: celdas.luz.valor,
      material,
      provincia: celdas.provincia.valor,
      estados: {
        tramo: celdas.tramo.valor,
        pilares: celdas.pilares.valor,
        alasYEstribos: celdas.alasYEstribos.valor,
        general: celdas.general.valor,
      },
      observaciones: c.observaciones === "" ? null : c.observaciones,
    };
    const fila: FilaDeObraDeArte = {
      ...ubicacion,
      origen: { archivo: entrada.archivo, pagina: f.pagina, fila: f.fila },
      codigoDeRamal: c.ramal,
      ramal,
      km,
      alcance: limite ? "fuera-de-la-concesion" : "concesion",
      datos,
      calificacionInicial: calificacionDelEstado(datos.estados.general),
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
 * Cierra el informe: saca las filas que la aplicación rechazó con datos de la base (y sus observaciones), suma las
 * observaciones que salen de la base (la provincia distinta de la jurisdicción) y cuenta las filas. Una fila de «eje de
 * estación» cuenta como referencia y no como rechazada.
 */
export function cerrarInformeDeObrasDeArte(
  analizado: ObrasDeArteAnalizadas,
  rechazos: readonly RechazoPosterior[],
  observaciones: readonly RechazoPosterior[],
): { filas: FilaDeObraDeArte[]; informe: InformeDeObrasDeArte } {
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

const esSinDato = (valor: unknown): valor is CampoSinDato =>
  typeof valor === "object" && valor !== null && (valor as CampoSinDato).sinDato === true;

/**
 * Los campos sin dato de una OdA, con el texto del anexo: lo que hay que relevar (REQ-RED-017). La longitud falta solo
 * si tampoco está la luz; el tablero, solo en las clases que lo tienen (o si no se sabe la clase), porque cambia la
 * multa (anexo IV 5.3.1.1).
 */
export function camposDeObraSinDato(
  obra: Pick<DatosDeObraDeArte, "tipo" | "tablero" | "longitud" | "luz" | "material" | "provincia">,
): CampoDeObraSinDato[] {
  const campos: CampoDeObraSinDato[] = [];
  if (esSinDato(obra.tipo)) campos.push({ campo: "tipo", texto: obra.tipo.texto });
  const conTablero = typeof obra.tipo !== "string" || TIPOS_CON_TABLERO.includes(obra.tipo);
  if (conTablero && (obra.tablero === null || esSinDato(obra.tablero))) {
    campos.push({ campo: "tablero", texto: obra.tablero === null ? "" : obra.tablero.texto });
  }
  if (esSinDato(obra.longitud) && esSinDato(obra.luz)) {
    campos.push({ campo: "longitud", texto: obra.longitud.texto.trim() === "" ? obra.luz.texto : obra.longitud.texto });
  }
  if (esSinDato(obra.material)) campos.push({ campo: "material", texto: obra.material.texto });
  if (esSinDato(obra.provincia)) campos.push({ campo: "provincia", texto: obra.provincia.texto });
  return campos;
}

/** Las OdA del ramal entre dos km, con los extremos y en cualquier orden de los km. */
export function obrasDeArteEntre<O extends { ramal: string; km: number }>(
  obras: readonly O[],
  rango: { ramal: string; kmDesde: number; kmHasta: number },
): O[] {
  const [desde, hasta] = extremosEnMetros(rango);
  return obras.filter((o) => o.ramal === rango.ramal && enMetros(o.km) >= desde && enMetros(o.km) <= hasta);
}

// ---------------------------------------------------------------------------------------------------------------------
// Calificación (REQ-RED-018; técnico 27.9.1)
// ---------------------------------------------------------------------------------------------------------------------

/** De dónde sale una calificación: el inventario inicial (el anexo 1) o una inspección. */
export const ORIGENES_DE_CALIFICACION = ["inventario-inicial", "inspeccion"] as const;
export type OrigenDeCalificacion = (typeof ORIGENES_DE_CALIFICACION)[number];

/** Una calificación con su fecha, origen e inspector, y el valor original («MB», «B»). */
export type CalificacionFechada = {
  calificacion: Calificacion;
  valorOriginal: string;
  fecha: FechaCivil;
  origen: OrigenDeCalificacion;
  /** Quien inspeccionó; `null` en el inventario inicial, que es el anexo del pliego. */
  inspector: string | null;
};

/** Lo que pide la calificación de una inspección: «bueno», «regular», «malo» o el código del anexo (B, R, M, MB). */
export type DatosDeCalificacion = {
  calificacion: string;
  fecha: FechaCivil;
  inspector: string;
  observaciones?: string | null;
};

type ErrorDeCampo = { campo: string; mensaje: string };

export const calificacionInvalida = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "calificacion-invalida",
    titulo: "La calificación de la obra de arte no se puede registrar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

/**
 * Valida la calificación de una inspección (técnico 27.9.1): bueno, regular o malo (o B, R, M y MB, que se toma como
 * bueno y conserva el valor original), con fecha AAAA-MM-DD que no sea posterior a `hoy` y el inspector. Lanza
 * `calificacion-invalida` (422) con todos los problemas juntos.
 */
export function validarCalificacion(
  entrada: DatosDeCalificacion,
  hoy: FechaCivil,
): {
  calificacion: Calificacion;
  valorOriginal: string;
  fecha: FechaCivil;
  inspector: string;
  observaciones: string | null;
} {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const original = texto(e.calificacion);
  let calificacion: Calificacion | null = null;
  if (CALIFICACIONES.includes(original.toLowerCase() as Calificacion)) {
    calificacion = original.toLowerCase() as Calificacion;
  } else if (Object.hasOwn(CODIGOS_DE_ESTADO, original.toUpperCase())) {
    calificacion = CODIGOS_DE_ESTADO[original.toUpperCase() as CodigoDeEstado].calificacion;
  }
  if (calificacion === null) {
    errores.push({
      campo: "calificacion",
      mensaje: `La calificación es una de ${CALIFICACIONES.join(", ")} (o B, R, M, MB)`,
    });
  }
  if (!esFechaCivil(e.fecha)) {
    errores.push({ campo: "fecha", mensaje: "La fecha de la inspección va como AAAA-MM-DD" });
  } else if (e.fecha > hoy) {
    errores.push({ campo: "fecha", mensaje: `La inspección no puede ser posterior a hoy (${hoy})` });
  }
  const inspector = texto(e.inspector);
  if (inspector === "") errores.push({ campo: "inspector", mensaje: "Indicá quién inspeccionó la obra de arte" });
  if (errores.length > 0) throw calificacionInvalida(errores);
  const observaciones = texto(e.observaciones);
  return {
    calificacion: calificacion as Calificacion,
    valorOriginal: CALIFICACIONES.includes(original.toLowerCase() as Calificacion)
      ? original.toLowerCase()
      : original.toUpperCase(),
    fecha: e.fecha as FechaCivil,
    inspector,
    observaciones: observaciones === "" ? null : observaciones,
  };
}

/**
 * La calificación vigente a una fecha (REQ-RED-018): la última con fecha **anterior** a ese día, como dice el criterio
 * del requisito; una inspección rige desde el día siguiente al de su fecha. A igual fecha, la registrada después.
 * `null` si no hay ninguna anterior a ese día.
 */
export function calificacionVigenteEn<C extends { fecha: FechaCivil; orden: number }>(
  calificaciones: readonly C[],
  fecha: FechaCivil,
): C | null {
  let vigente: C | null = null;
  for (const c of calificaciones) {
    // REQ-RED-018: «la vigente a una fecha es la última anterior a ese día».
    if (c.fecha >= fecha) continue;
    if (vigente === null || c.fecha > vigente.fecha || (c.fecha === vigente.fecha && c.orden > vigente.orden)) {
      vigente = c;
    }
  }
  return vigente;
}

/**
 * La calificación con que se recibe una obra el día del acta (REQ-RED-022; contrato 6.1.4 a 6.1.6). La del inventario inicial
 * vale desde su propio día, porque dice cómo se recibió: cargada con vigencia desde el día del acta, si no, se congelaría «sin
 * dato». Una inspección de ese día no entra: rige desde el siguiente (REQ-RED-018). «Interpretación: validar con el asesor».
 */
export const calificacionRecibidaEn = <C extends { fecha: FechaCivil; orden: number; origen: OrigenDeCalificacion }>(
  calificaciones: readonly C[],
  fecha: FechaCivil,
): C | null =>
  calificaciones.find((c) => c.origen === "inventario-inicial" && c.fecha === fecha) ??
  calificacionVigenteEn(calificaciones, fecha);
