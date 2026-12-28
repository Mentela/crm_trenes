// Reglas puras de la importación de los anexos 1 a 3 del PBCP de cada línea (REQ-BIE-002). Sin base.
//
// PBCP de cada línea, art. 3.1: los bienes transferidos son la red y el estado preliminar de las vías (anexo 1), los
// inmuebles aledaños con su estado «preliminar y tentativo» (anexo 2) y los vehículos y máquinas viales (anexo 3; en San
// Martín también, aunque el art. 3.1 no los nombre: circular 2, consulta 34). Los anexos vienen en PDF; la carga parte
// de su transcripción a una planilla de texto separada por punto y coma (la coma es el separador decimal del pliego),
// con la página y la fila del PDF en las dos primeras columnas: ese es el origen de cada bien. Las líneas vacías y las
// que empiezan con «#» (notas de quien transcribió) no son filas.
//
// Contrato 5.2.7: la información que entrega el Concedente no se da por exacta, así que nada se corrige en silencio ni
// se descarta: una fila que no se puede ubicar o que repite otra entra igual, marcada; la que no se puede leer queda
// en el informe con su texto.
//
// Circular 5, consulta 111 (solo Belgrano): rige lo que lista el anexo III; el Concedente no confirma el guinche de
// Güemes, las zorras, los vagones vivienda o para trasladar maquinaria ni las casillas del personal. Lo que el anexo 3
// lista se transfiere, así que una fila del anexo nunca se excluye por nombrar uno de esos equipos: en Belgrano se
// carga igual y queda observada, para conciliarla contra el anexo III cuando se reciba el inventario. Lo que no figura
// en el anexo no está en la planilla, así que la importación no lo da de alta.
import { ErrorDeDominio } from "@crm/nucleo";
import { type Coordenadas, dentroDeLaArgentina, type TipoDeBien } from "./bienes.ts";

/** Los tres anexos del PBCP que listan bienes transferidos (art. 3.1). */
export const ANEXOS = [1, 2, 3] as const;
export type Anexo = (typeof ANEXOS)[number];

/**
 * Columnas de la planilla de cada anexo. Anexo 1: el listado de ramales (tramo por tramo). Anexo 2: el anexo no trae
 * encabezado; los campos se deducen (hallazgos LB-28, SM-27 y del PBCP Urquiza): nombre, ramal, provincia, estado,
 * coordenadas en grados, minutos y segundos y descripción. Anexo 3: línea, patente, marca, modelo, año y tipo de los
 * vehículos de calle; las máquinas viales, por modelo y cantidad, sin número de serie (LB-30, LB-31, SM-31, SM-32).
 */
export const COLUMNAS_DEL_ANEXO = {
  1: ["pagina", "fila", "ramal", "entre", "km_desde", "km_hasta", "situacion"],
  2: ["pagina", "fila", "nombre", "ramal", "provincia", "estado", "latitud", "longitud", "descripcion"],
  3: ["pagina", "fila", "rubro", "patente", "marca", "modelo", "anio", "tipo", "cantidad"],
} as const satisfies Record<Anexo, readonly string[]>;

/**
 * Por qué una fila queda en el informe. Rechazada: no se carga (no se puede leer, o ya está cargada con otros datos).
 * Excluida: no es un bien transferido (una fila de totales). Observada: se carga, marcada (celda vacía, sin ubicar,
 * duplicado o, en Belgrano, un equipo de la consulta 111 que figura en el anexo 3).
 */
export const MOTIVOS_DEL_INFORME = [
  "fila-desalineada",
  "ubicacion-invalida",
  "fila-repetida",
  "rubro-invalido",
  "fila-ya-cargada-con-otros-datos",
  "fila-de-total",
  "celda-vacia",
  "consulta-111",
  "sin-ubicar",
  "duplicado",
] as const;
export type MotivoDelInforme = (typeof MOTIVOS_DEL_INFORME)[number];

export type EstadoEnElInforme = "rechazada" | "excluida" | "observada";

/** Una fila del informe: dónde está en el archivo y en el anexo, su texto original, qué le pasó y por qué. */
export type EntradaDelInforme = {
  lineaDelArchivo: number;
  pagina: number | null;
  fila: number | null;
  /** El texto de la fila tal como vino. */
  texto: string;
  estado: EstadoEnElInforme;
  motivo: MotivoDelInforme;
  detalle: string;
  /** El bien que quedó de la fila (observada) o el que ya la tenía cargada. */
  bienId?: string;
};

/** El bien que sale de una fila del anexo, antes de pasar por la red y por los ya cargados. */
export type FilaDelAnexo = {
  lineaDelArchivo: number;
  pagina: number;
  fila: number;
  texto: string;
  tipo: TipoDeBien;
  descripcion: string;
  /** Anexo 1: el id del ramal y el km desde, si se leyeron; la red dirá si el km está en el anexo I. */
  ramal: string | null;
  km: number | null;
  /** Anexo 2: las coordenadas en decimales (WGS84), si se leyeron y caen en la Argentina. */
  coordenadas: Coordenadas | null;
  /** Anexo 2: las coordenadas tal como las imprime el anexo, aunque no se hayan podido leer. */
  coordenadasImpresas: { latitud: string; longitud: string } | null;
  /** Por qué no se pudo ubicar (queda por línea, marcada), o `null`. */
  sinUbicar: string | null;
  /** Clave para encontrar duplicados: la patente (anexo 3) o el nombre y las coordenadas (anexo 2). */
  clave: string | null;
};

export type AnexoLeido = { filas: FilaDelAnexo[]; entradas: EntradaDelInforme[] };

export const planillaInvalida = (detalle: string) =>
  new ErrorDeDominio({ codigo: "planilla-invalida", titulo: "El archivo no se puede leer", estado: 422, detalle });

const SEPARADOR = ";";
const RE_ENTERO_POSITIVO = /^[1-9]\d{0,5}$/;
const RE_ID = /^[a-z0-9][a-z0-9-]*$/;
const LARGO_DE_DESCRIPCION = 4000;

/** Minúsculas, sin tildes y con un solo espacio: para comparar lo que el anexo escribe de varias formas. */
const normalizado = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Una cifra como la imprime el pliego: punto de miles y coma decimal («1.057,200»). Sin signo. */
export function numeroImpreso(texto: string): number | null {
  const limpio = texto.trim();
  if (!/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/.test(limpio)) return null;
  return Number(limpio.replace(/\./g, "").replace(",", "."));
}

/** Id del ramal en la red a partir del código impreso («C14» → «c14»); `null` si no queda un código. */
export function idDeRamal(codigo: string): string | null {
  const id = normalizado(codigo)
    .replace(/[\s_/.]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return RE_ID.test(id) ? id : null;
}

const HEMISFERIOS = { lat: { negativo: ["S"], positivo: ["N"] }, lon: { negativo: ["W", "O"], positivo: ["E"] } };
const RE_DMS =
  /^(?<signo>-)?\s*(?<grados>\d{1,3}(?:[.,]\d+)?)\s*(?:[°º˚]|\s)\s*(?:(?<minutos>\d{1,2}(?:[.,]\d+)?)\s*(?:['’′]|\s|$)\s*(?:(?<segundos>\d{1,2}(?:[.,]\d+)?)\s*(?:''|["”″]|$))?)?$/;
const RE_DECIMAL = /^(?<signo>-)?\s*(?<grados>\d{1,3}[.,]\d+)$/;

/**
 * Una coordenada del anexo 2 en decimales (REQ-BIE-002; hallazgo LB-28: «hay que convertir las coordenadas a
 * decimales»). Acepta grados, minutos y segundos (`24°40'12" S`, `25º 29' 36,5'' S`, `68 17 30`), el hemisferio
 * adelante o atrás (S, N, W, O, E) o un signo, y también decimales. Sin hemisferio ni signo vale el del anexo: latitud
 * sur y longitud oeste. Lo que no se puede leer, o minutos o segundos de 60 o más, da `null`: no se adivina.
 */
export function coordenadaDecimal(texto: string, eje: "lat" | "lon"): number | null {
  let resto = texto.trim().toUpperCase();
  let hemisferio: string | null = null;
  const letra = /^([NSEWO])\s*(.*)$/.exec(resto) ?? /^(.*?)\s*([NSEWO])$/.exec(resto);
  if (letra) {
    const [, a = "", b = ""] = letra;
    [hemisferio, resto] = /^[NSEWO]$/.test(a) ? [a, b] : [b, a];
  }
  const partes = RE_DECIMAL.exec(resto)?.groups ?? RE_DMS.exec(resto)?.groups;
  if (!partes) return null;
  const numero = (valor: string | undefined) => (valor === undefined ? 0 : Number(valor.replace(",", ".")));
  const [grados, minutos, segundos] = [numero(partes.grados), numero(partes.minutos), numero(partes.segundos)];
  if (minutos >= 60 || segundos >= 60) return null;
  const valor = grados + minutos / 60 + segundos / 3600;
  if (valor > (eje === "lat" ? 90 : 180)) return null;
  const { negativo, positivo } = HEMISFERIOS[eje];
  if (hemisferio !== null && !negativo.includes(hemisferio) && !positivo.includes(hemisferio)) return null;
  if (hemisferio !== null && partes.signo) return null;
  const esPositivo = hemisferio !== null && positivo.includes(hemisferio);
  return esPositivo ? valor : -valor;
}

/** Clave de duplicado de un vehículo (REQ-BIE-002): la patente sin espacios, guiones ni minúsculas. */
export function claveDePatente(patente: string): string | null {
  const limpia = patente.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return limpia === "" ? null : `patente:${limpia}`;
}

/**
 * Clave de duplicado de un inmueble (REQ-BIE-002): el nombre (sin tildes, mayúsculas ni espacios de más) y las
 * coordenadas redondeadas a cinco decimales (alrededor de un metro). Sin nombre o sin coordenadas no hay clave.
 */
export function claveDeInmueble(nombre: string, coordenadas: Coordenadas | null): string | null {
  const limpio = normalizado(nombre);
  if (limpio === "" || coordenadas === null) return null;
  return `inmueble:${limpio}|${coordenadas.lat.toFixed(5)}|${coordenadas.lon.toFixed(5)}`;
}

/** Circular 5, consulta 111: equipos de Belgrano por los que se preguntó y que el Concedente no confirma. */
const EQUIPOS_DE_LA_CONSULTA_111 = [
  { patron: /\bguinches?\b/, nombre: "guinche" },
  { patron: /\bzorras?\b/, nombre: "zorra" },
  // La consulta pregunta por los vagones vivienda y los de trasladar maquinaria, no por cualquier vagón.
  { patron: /\bvagon(es)?\b.*\b(vivienda|maquinarias?)\b/, nombre: "vagón" },
  { patron: /\bcasillas?\b/, nombre: "casilla" },
] as const;

/** La línea a la que se refiere la consulta 111 (circular 5). */
const LINEA_DE_LA_CONSULTA_111 = "belgrano";

/**
 * El equipo de la consulta 111 que nombra el texto (guinche, zorra, vagón vivienda o para trasladar maquinaria,
 * casilla), o `null`. El Concedente no confirma que existan ni que se transfieran; lo que lista el anexo III, sí.
 */
export function equipoNoConfirmado(texto: string): string | null {
  const limpio = normalizado(texto);
  return EQUIPOS_DE_LA_CONSULTA_111.find((e) => e.patron.test(limpio))?.nombre ?? null;
}

type Celdas<A extends Anexo> = Record<(typeof COLUMNAS_DEL_ANEXO)[A][number], string>;
type FilaLeida<A extends Anexo> = {
  lineaDelArchivo: number;
  pagina: number;
  fila: number;
  texto: string;
  celdas: Celdas<A>;
};

const enteroPositivo = (celda: string | undefined) =>
  celda !== undefined && RE_ENTERO_POSITIVO.test(celda) ? Number(celda) : null;

/**
 * Lee la planilla: el primer renglón que no es nota tiene que ser el encabezado del anexo, o se rechaza el archivo
 * entero (`planilla-invalida`, 422). Una fila con otra cantidad de celdas, sin página o fila válidas, o con la página y
 * la fila de otra anterior va al informe como rechazada, con su texto.
 */
function leerPlanilla<A extends Anexo>(anexo: A, contenido: string) {
  const columnas: readonly string[] = COLUMNAS_DEL_ANEXO[anexo];
  const filas: FilaLeida<A>[] = [];
  const entradas: EntradaDelInforme[] = [];
  const vistas = new Set<string>();
  let encabezado = false;
  contenido.split("\n").forEach((cruda, indice) => {
    const texto = cruda.replace(/\r$/, "");
    if (texto.trim() === "" || texto.trimStart().startsWith("#")) return;
    const celdas = texto.split(SEPARADOR).map((c) => c.trim());
    if (!encabezado) {
      if (celdas.map(normalizado).join(SEPARADOR) !== columnas.join(SEPARADOR)) {
        throw planillaInvalida(`El encabezado del anexo ${anexo} es «${columnas.join(SEPARADOR)}» y llegó «${texto}»`);
      }
      encabezado = true;
      return;
    }
    const pagina = enteroPositivo(celdas[0]);
    const fila = enteroPositivo(celdas[1]);
    const rechazar = (motivo: MotivoDelInforme, detalle: string) =>
      entradas.push({ lineaDelArchivo: indice + 1, pagina, fila, texto, estado: "rechazada", motivo, detalle });
    if (celdas.length !== columnas.length) {
      rechazar(
        "fila-desalineada",
        `La fila tiene ${celdas.length} celdas y el anexo ${anexo} tiene ${columnas.length}`,
      );
      return;
    }
    if (pagina === null || fila === null) {
      rechazar("ubicacion-invalida", "La página y la fila del anexo son enteros mayores que cero");
      return;
    }
    if (vistas.has(`${pagina}/${fila}`)) {
      rechazar("fila-repetida", `Ya hay otra fila ${fila} en la página ${pagina}: el origen de un bien es uno solo`);
      return;
    }
    vistas.add(`${pagina}/${fila}`);
    const porColumna = Object.fromEntries(columnas.map((c, i) => [c, celdas[i] ?? ""])) as Celdas<A>;
    filas.push({ lineaDelArchivo: indice + 1, pagina, fila, texto, celdas: porColumna });
  });
  if (!encabezado) throw planillaInvalida(`El archivo no tiene el encabezado del anexo ${anexo}`);
  return { filas, entradas };
}

const juntar = (partes: (string | null | undefined)[], separador = " ") =>
  partes.filter((p): p is string => typeof p === "string" && p.trim() !== "").join(separador);

/** Sin partir un carácter de dos unidades (un emoji) en el borde: la base guardaría U+FFFD (T1-423). */
const recortar = (texto: string) => {
  const corte = texto.slice(0, LARGO_DE_DESCRIPCION);
  return texto.length > LARGO_DE_DESCRIPCION ? corte.replace(/[\uD800-\uDBFF]$/, "") : corte;
};

type Base = Pick<FilaDelAnexo, "lineaDelArchivo" | "pagina" | "fila" | "texto">;
const sinUbicacion = { ramal: null, km: null, coordenadas: null, coordenadasImpresas: null, sinUbicar: null };

/** Anexo 1: una vía por tramo del listado de ramales, ubicada por su ramal y su km desde. Los totales no son bienes. */
function viaDelAnexo1(f: FilaLeida<1>, base: Base, informe: (e: Omit<EntradaDelInforme, keyof Base>) => void) {
  const { ramal, entre, km_desde, km_hasta, situacion } = f.celdas;
  if (normalizado(ramal) === "total") {
    informe({ estado: "excluida", motivo: "fila-de-total", detalle: "Una fila de totales del listado no es un bien" });
    return null;
  }
  const id = idDeRamal(ramal);
  const km = numeroImpreso(km_desde);
  const sinUbicar =
    id === null
      ? `La fila no tiene un ramal legible («${ramal}»)`
      : km === null
        ? `El km desde no es legible («${km_desde}»)`
        : null;
  const tramo = juntar([km_desde || "?", "a", km_hasta || "?"]);
  const descripcion = juntar(
    [`Vía del ramal ${ramal || "sin código"}${entre ? ` (${entre})` : ""}`, `km ${tramo}`, situacion],
    ", ",
  );
  return {
    ...base,
    ...sinUbicacion,
    tipo: "via",
    descripcion: recortar(descripcion),
    ramal: sinUbicar === null ? id : null,
    km: sinUbicar === null ? km : null,
    sinUbicar,
    clave: null,
  } satisfies FilaDelAnexo;
}

/** Anexo 2: un inmueble aledaño por fila, ubicado por sus coordenadas en grados, minutos y segundos. */
function inmuebleDelAnexo2(f: FilaLeida<2>, base: Base): FilaDelAnexo {
  const { nombre, ramal, provincia, estado, latitud, longitud, descripcion } = f.celdas;
  const lat = coordenadaDecimal(latitud, "lat");
  const lon = coordenadaDecimal(longitud, "lon");
  const leidas = lat === null || lon === null ? null : { lat, lon };
  let sinUbicar: string | null = null;
  if (latitud === "" && longitud === "") sinUbicar = "El anexo no da coordenadas (sin coordenadas)";
  else if (leidas === null) sinUbicar = `Las coordenadas no se pueden leer («${latitud}», «${longitud}»)`;
  else if (!dentroDeLaArgentina(leidas))
    sinUbicar = `Las coordenadas caen fuera de la Argentina («${latitud}», «${longitud}»)`;
  const contexto = juntar([ramal ? `ramal ${ramal}` : null, provincia, estado], ", ");
  const titulo = juntar([nombre || `Inmueble de la p. ${f.pagina}, fila ${f.fila}`, contexto ? `(${contexto})` : null]);
  return {
    ...base,
    ...sinUbicacion,
    tipo: "inmueble",
    descripcion: recortar(juntar([titulo, descripcion], ": ")),
    coordenadas: sinUbicar === null ? leidas : null,
    coordenadasImpresas: latitud === "" && longitud === "" ? null : { latitud, longitud },
    sinUbicar,
    clave: claveDeInmueble(nombre, leidas),
  };
}

const RUBROS: Record<string, TipoDeBien> = { vehiculo: "vehiculo", maquina: "maquina_vial" };

/** Anexo 3: vehículos de calle (con patente) y máquinas viales (por modelo y cantidad), por línea. */
function vehiculoDelAnexo3(
  f: FilaLeida<3>,
  base: Base,
  linea: string,
  informe: (e: Omit<EntradaDelInforme, keyof Base>) => void,
) {
  const { rubro, patente, marca, modelo, anio, tipo, cantidad } = f.celdas;
  const tipoDeBien = Object.entries(RUBROS).find(([palabra]) => normalizado(rubro).includes(palabra))?.[1];
  if (tipoDeBien === undefined) {
    informe({
      estado: "rechazada",
      motivo: "rubro-invalido",
      detalle: `El rubro «${rubro}» no es «vehículos de calle» ni «máquinas viales»`,
    });
    return null;
  }
  const modeloCompleto = juntar([tipo, marca, modelo, tipoDeBien === "vehiculo" ? anio : null]);
  let descripcion: string;
  if (tipoDeBien === "vehiculo") {
    if (patente === "") {
      informe({ estado: "observada", motivo: "celda-vacia", detalle: "El vehículo no tiene patente en el anexo" });
    }
    descripcion = juntar(
      [modeloCompleto, patente ? `patente ${claveDePatente(patente)?.slice(8) ?? patente}` : null],
      ", ",
    );
  } else {
    const unidades = numeroImpreso(cantidad);
    const cuantas = unidades === null ? null : `${unidades} ${unidades === 1 ? "unidad" : "unidades"}`;
    descripcion = `${modeloCompleto}, ${juntar([cuantas, "sin número de serie"])}`;
  }
  // Circular 5, consulta 111: rige el anexo III. La fila figura en él, así que se carga; en Belgrano, si nombra un
  // equipo que el Concedente no confirma, queda observada para conciliarla contra lo que se reciba.
  const equipo = linea === LINEA_DE_LA_CONSULTA_111 ? equipoNoConfirmado(juntar([tipo, marca, modelo])) : null;
  if (equipo !== null) {
    informe({
      estado: "observada",
      motivo: "consulta-111",
      detalle:
        `Nombra un ${equipo}: figura en el anexo 3 y se carga como transferido, pero la circular 5, consulta 111, ` +
        "no confirma ese equipo; conciliar contra el anexo III con el inventario recibido",
    });
  }
  return {
    ...base,
    ...sinUbicacion,
    tipo: tipoDeBien,
    descripcion: recortar(descripcion || `Bien de la p. ${f.pagina}, fila ${f.fila}`),
    clave: tipoDeBien === "vehiculo" ? claveDePatente(patente) : null,
  } satisfies FilaDelAnexo;
}

/**
 * Lee un anexo y devuelve el bien de cada fila con su origen (página y fila), las coordenadas impresas y en
 * decimales, la marca de sin ubicar y la clave de duplicado, más lo que va al informe: las filas que no se pueden
 * leer, las que no son bienes transferidos y las observaciones. `linea` es la del PBCP: la consulta 111 es solo de
 * Belgrano. Rechaza el archivo sin el encabezado del anexo.
 */
export function analizarAnexo(anexo: Anexo, contenido: string, linea: string): AnexoLeido {
  const leido = leerPlanilla(anexo, contenido);
  const entradas = [...leido.entradas];
  const filas: FilaDelAnexo[] = [];
  for (const f of leido.filas) {
    const base: Base = { lineaDelArchivo: f.lineaDelArchivo, pagina: f.pagina, fila: f.fila, texto: f.texto };
    const informe = (e: Omit<EntradaDelInforme, keyof Base>) => entradas.push({ ...base, ...e });
    const bien =
      anexo === 1
        ? viaDelAnexo1(f as FilaLeida<1>, base, informe)
        : anexo === 2
          ? inmuebleDelAnexo2(f as FilaLeida<2>, base)
          : vehiculoDelAnexo3(f as FilaLeida<3>, base, linea, informe);
    if (bien === null) continue;
    if (bien.sinUbicar !== null) informe({ estado: "observada", motivo: "sin-ubicar", detalle: bien.sinUbicar });
    filas.push(bien);
  }
  return { filas, entradas: ordenar(entradas) };
}

/** Orden estable del informe: por línea del archivo y, en una fila, por el orden de los motivos. */
export function ordenar(entradas: readonly EntradaDelInforme[]): EntradaDelInforme[] {
  return [...entradas].sort(
    (a, b) =>
      a.lineaDelArchivo - b.lineaDelArchivo ||
      MOTIVOS_DEL_INFORME.indexOf(a.motivo) - MOTIVOS_DEL_INFORME.indexOf(b.motivo),
  );
}
