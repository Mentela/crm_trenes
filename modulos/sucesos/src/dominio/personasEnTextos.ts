// Los datos de las personas de un suceso dentro de un texto libre ya cargado (T1-72; Ley 25.326, arts. 4 y 10; SO-001
// IV.3.1.4): las causas y las medidas del registro semestral. A diferencia de una comunicación, que redacta alguien a quien
// se le puede pedir que la corrija, acá la búsqueda es el único filtro automático antes de un documento inalterable: ante la
// duda reserva, y quien emite recibe el aviso. No reconoce un error de tipeo, un apodo, un apellido solo de dos letras o
// de la lista `NO_IDENTIFICAN`, un domicilio abreviado o en letras, un legajo de uno o dos dígitos sin la palabra «legajo»
// ni a quien no está cargado en el suceso.
//
// La regla es reservar, y lo que no se reserva es una lista cerrada (T1-465): el número de un tren, un km o una locomotora en
// un texto que solo habla del servicio, una cantidad detrás de «legajo del maquinista;», una cantidad que coincide con el
// piso o la calle que cruza de un domicilio, y las palabras «legajo», «leg», «DNI» y «CUIL». Cada una se comprueba en cada
// aparición: el mismo número puede ser una cantidad y, más adelante, quien es. Una palabra que falte en esas listas tapa de más; por eso no hay ninguna lista de lo que nombra a alguien.

import { contieneDatosReservadosEnLaComunicacion } from "./comunicaciones.ts";
import { LINEAS_DE_LA_CONCESION } from "./lineas.ts";
import type { DatosDePersona } from "./personas.ts";

/** Palabras que no identifican a nadie: partículas de un apellido, funciones, «sin identificar» y partes de un domicilio. */
const NO_IDENTIFICAN = new Set(
  (
    "del las los san santa don dona sra " +
    "conductor conductora maquinista ayudante guarda jefe jefa tren senalero guardabarrera agente operario peaton " +
    "pasajero pasajera testigo victima personal chofer vehiculo auto camion moto ciclista menor " +
    "persona hombre mujer masculino femenino sin con identificar identificado identificada datos nombre desconocido " +
    "desconocida determinar " +
    "calle avenida ruta piso depto departamento barrio casa altura numero"
  ).split(" "),
);

/** Las que rotulan un número en el nombre («Legajo 1234», «Pérez DNI 30123456»): identifica el número, no ellas (`tieneNumeroRotulado`). */
const ROTULOS_EN_UN_NOMBRE = new Set(["legajo", "legajos", "leg", "legs", "dni", "cuil"]);

/** Lo que acompaña a la calle en un domicilio: solo no la identifica, porque «el pasaje» o «general» están en cualquier texto. */
const NO_IDENTIFICAN_LA_CALLE = new Set(
  (
    "avda pje pasaje gral general nro num diagonal diag boulevard bulevar blvd camino pcia provincia localidad " +
    "manzana mza lote esquina esq entre dpto dto torre block oficina doctor doctora ing ingeniero cnel coronel tte " +
    "teniente cte comandante alte almirante brig brigadier sgto sargento cap capitan pte presidente int intendente"
  ).split(" "),
);

const normalizado = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/[\p{Diacritic}'’]/gu, "")
    .toLocaleLowerCase("es");

const APOSTROFO = /['’‘`´]/g;
/** Sin apóstrofos y con un espacio en su lugar: «D'Angelo» también se escribe «Dangelo», «D Angelo» o «Angelo». */
const formasDe = (texto: string): string[] => [
  ...new Set([normalizado(texto.replace(APOSTROFO, "")), normalizado(texto.replace(APOSTROFO, " "))]),
];

const palabrasQueIdentifican = (normal: string) =>
  (normal.match(/\p{L}+/gu) ?? []).filter((p) => p.length >= 3 && !NO_IDENTIFICAN.has(p));

const palabrasDelNombre = (normal: string) =>
  palabrasQueIdentifican(normal).filter((p) => !ROTULOS_EN_UN_NOMBRE.has(p));

const tienePalabra = (normal: string, palabra: string) =>
  new RegExp(`(?<!\\p{L})(?:${palabra})(?!\\p{L})`, "u").test(normal);

/** Desde acá un número no aparece por casualidad: se busca también pegado a otros (un DNI dentro de un CUIL). */
const DIGITOS_DE_UN_NUMERO_LARGO = 6;

/** El número, con cualquier puntuación o espacio entre sus dígitos. Uno corto no cuenta como parte de otro («1.500»). */
function tieneNumero(normal: string, digitos: string): boolean {
  const separado = [...digitos].join("[^\\p{L}\\p{N}]*");
  const patron =
    digitos.length >= DIGITOS_DE_UN_NUMERO_LARGO ? separado : `(?<!\\d|\\d[.,])0*${separado}(?!\\d|[.,]\\d)`;
  return new RegExp(patron, "u").test(normal);
}

/** Los dígitos que tiene, como mínimo y como máximo, un documento o un teléfono: «4.123.456» y «+54 9 341 555-0101». */
const DIGITOS_DE_UN_DATO = { minimo: 7, maximo: 13 };
/** Los de un teléfono con su característica. */
const DIGITOS_CON_CARACTERISTICA = 10;

/**
 * Qué grupos pueden ser el final de un teléfono en un campo que trae varios seguidos: los cortes que lo reparten entero en
 * teléfonos con característica o, si no se puede, también sin ella. Si no hay ningún reparto, puede ser cualquiera.
 */
function finalesDeUnDato(grupos: readonly string[]): (hasta: number) => boolean {
  const hastaAca = [0];
  for (const g of grupos) hastaAca.push((hastaAca.at(-1) ?? 0) + g.length);
  if ((hastaAca.at(-1) ?? 0) <= DIGITOS_DE_UN_DATO.maximo) return () => true;
  for (const minimo of [DIGITOS_CON_CARACTERISTICA, DIGITOS_DE_UN_DATO.minimo]) {
    const entra = (desde: number, hasta: number) => {
      const largo = (hastaAca[hasta] ?? 0) - (hastaAca[desde] ?? 0);
      return largo >= minimo && largo <= DIGITOS_DE_UN_DATO.maximo;
    };
    const desdeElInicio = new Set([0]);
    for (let i = 1; i <= grupos.length; i++) {
      if ([...desdeElInicio].some((desde) => entra(desde, i))) desdeElInicio.add(i);
    }
    const hastaElFinal = new Set([grupos.length]);
    for (let i = grupos.length - 1; i >= 0; i--) {
      if ([...hastaElFinal].some((hasta) => entra(i, hasta))) hastaElFinal.add(i);
    }
    if (hastaElFinal.has(0)) return (hasta) => desdeElInicio.has(hasta) && hastaElFinal.has(hasta);
  }
  return () => true;
}

/**
 * Los números de un campo que puede traer varios («341 555-0101, 341 555-0202»; «30123456 20-30123456-3»). Los separan la
 * coma, la barra, el salto de línea o una palabra. El espacio no alcanza para saber dónde termina uno («30 123 456»): se
 * toma el número entero y además cada tramo que tenga el largo de un documento o de un teléfono. El valor dice si puede
 * terminar donde termina un teléfono: el que cruza de uno al otro («0101 341 555») no.
 */
function tramosDe(campo: string): Map<string, boolean> {
  const tramos = new Map<string, boolean>();
  const sumar = (digitos: string, termina: boolean) => tramos.set(digitos, termina || tramos.get(digitos) === true);
  // Con la coma y sin ella: también puede ser la puntuación de un solo número («30,123,456»).
  for (const separador of [/[/;|+\n\r]|\p{L}+/u, /[/;|+,\n\r]|\p{L}+/u]) {
    for (const parte of campo.split(separador)) {
      sumar(parte.replace(/\D/g, ""), true);
      const grupos = parte
        .split(/\s+/)
        .map((g) => g.replace(/\D/g, ""))
        .filter((g) => g !== "");
      const terminaEn = finalesDeUnDato(grupos);
      for (let desde = 0; desde < grupos.length; desde++) {
        let tramo = "";
        for (let i = desde; i < grupos.length && tramo.length <= DIGITOS_DE_UN_DATO.maximo; i++) {
          tramo += grupos[i];
          // Sin los ceros de adelante: «011 4567» es la mitad de un teléfono, no uno de siete dígitos.
          if (tramo.replace(/^0+/, "").length >= DIGITOS_DE_UN_DATO.minimo && tramo.length <= DIGITOS_DE_UN_DATO.maximo)
            sumar(tramo, terminaEn(i + 1));
        }
      }
    }
  }
  return tramos;
}
const numerosDe = (campo: string): string[] => [...tramosDe(campo).keys()];

/** Un documento, un legajo o un contacto: sin puntuación, con o sin las letras que lo acompañan («L-1234», «DNI 30…»). */
function tieneCodigo(normal: string, codigo: string): boolean {
  const numeros = numerosDe(codigo)
    .map((n) => n.replace(/^0+/, ""))
    .filter((n) => n.length >= 4);
  if (numeros.some((n) => tieneNumero(normal, n))) return true;
  const junto = [...codigo.replace(/[^\p{L}\p{N}]/gu, "")];
  if (junto.length < 3 || !/\d/.test(codigo)) return false;
  if (junto.every((c) => /\d/.test(c))) return tieneNumero(normal, junto.join(""));
  // Con letras que no son una palabra («L 123») también vale un espacio; «a 123» no nombra al «A-123».
  const entre = /[aeiouy]/.test(codigo) ? "[^\\p{L}\\p{N}\\s]*" : "[^\\p{L}\\p{N}]*";
  return new RegExp(`(?<![\\p{L}\\p{N}])${junto.join(entre)}(?![\\p{L}\\p{N}])`, "u").test(normal);
}

/** Lo que hace de un número una cantidad si lo sigue directamente. Las letras sueltas no están: pueden ser las de un nombre. */
const UNIDADES =
  "dias?|horas?|hs|hrs|minutos?|min|mes|meses|anos?|semanas?|metros?|mts?|km|kms|kilometros?|pesos|" +
  "durmientes?|rieles|riel|bulon|bulones|eclisas?|fijacion|fijaciones";

/** Quién puede tener un legajo, para nombrarlo por su función. */
const CARGO =
  "agentes?|empleados?|empleadas?|conductor(?:a|as|es)?|maquinistas?|ayudantes?|guardas?|jef[ea]s?|choferes|chofer|operari[oa]s?|senaler[oa]s?|guardabarreras?";
/**
 * Otras funciones que pueden llevar su número pegado («legajo del suplente 45»). Van aparte de `CARGO` porque esa lista
 * también decide qué cantidad no se reserva, y una función más ahí tapa de menos.
 */
const OTRA_FUNCION =
  /^(?:suplentes?|relevos?|motorman|motormen|banderiller[oa]s?|cambistas?|despachador(?:a|as|es)?|inspector(?:a|as|es)?|supervisor(?:a|as|es)?|practicantes?|aprendi(?:z|ces))$/;
const PALABRA_LEGAJO = /^(?:legajos?|legs?)$/;
/** Lo que puede ir entre la palabra «legajo» y su número. */
const ANUNCIA_EL_NUMERO = new RegExp(`^(?:n|nº|º|nros?|nums?|numeros?|no|personal(?:es)?|internos?|${CARGO})$`);
/** Lo que une «legajo» con de quién es («legajo de la conductora 45»). Detrás no valen unas letras: «legajo de la vía 45». */
const UNE_CON_DE_QUIEN_ES = /^(?:de|del|la|las|el|los)$/;
/** Un número, con sus puntos de miles: «1.045» es uno solo. */
const NUMERO = /\d+(?:\.\d{3}(?!\d))*/g;
const PARTES_DEL_TEXTO = /\p{L}+|\d+(?:\.\d{3}(?!\d))*|[^\p{L}\d]+/gu;
/** Los contextos en que un número detrás de «legajo del maquinista» es una cantidad: «; 45 días», «, en 45 días», «. 45 %». */
const TRAS_EL_LEGAJO_DE_UN_CARGO = new RegExp(
  `(?<!\\p{L})(?:legajos?|legs?\\.?) (?:del|de|de la|de los|de las) (?:${CARGO}) ?[.,;]\\s{0,3}(?:en )?$`,
  "u",
);
const LARGO_DE_ESE_CONTEXTO = 60;
const SIGUE_UNA_UNIDAD = new RegExp(` {0,2}(?:%|(?:${UNIDADES})(?!\\p{L}))`, "uy");
const sinPuntosNiCeros = (n: string) => n.replaceAll(".", "").replace(/^0+(?=\d)/, "");

const conElJefeEnUnaPalabra = (normal: string) => normal.replace(/(?<!\p{L})(jef[ea]s?) de tren(?!\p{L})/gu, "$1");
/** Si al número que termina en `hasta` lo sigue directamente una unidad. */
function tieneUnidad(texto: string, hasta: number): boolean {
  SIGUE_UNA_UNIDAD.lastIndex = hasta;
  return SIGUE_UNA_UNIDAD.test(texto);
}
/** Si el número que va de `desde` a `hasta` es la cantidad de «legajo del maquinista; 45 días». */
function esUnaCantidad(texto: string, desde: number, hasta: number): boolean {
  return (
    tieneUnidad(texto, hasta) &&
    TRAS_EL_LEGAJO_DE_UN_CARGO.test(texto.slice(Math.max(desde - LARGO_DE_ESE_CONTEXTO, 0), desde))
  );
}

/**
 * Los números que siguen a la palabra «legajo» en un texto: con su «n.º», sus letras («L-7») o de quién es («legajo
 * personal 45»), y los de una lista («legajos 12, 7 y 45»; «legajos 12-45»). Con espacios, el guion es de una lista solo detrás del
 * plural: «legajo 88 - 45 días» nombra uno. No se toma la cantidad que sigue a un punto, una coma o un punto y coma detrás
 * de «legajo del» y el cargo («legajo del maquinista; 45 días»), salvo que el mismo número esté en otro lugar del texto sin
 * una unidad («… para el maquinista 45»). Detrás de `OTRA_FUNCION` se toma solo el que va pegado y sin unidad. Se recorre
 * el texto una cantidad fija de veces, así uno largo no lo traba.
 */
function legajosNombrados(normal: string): Set<string> {
  const legajos = new Set<string>();
  const cantidades = new Set<string>();
  let plural = false;
  // `numero`: espera uno; `union`: leyó «de», «del» o un artículo; `letras`: leyó las que pueden acompañarlo; `separador`: leyó uno y solo sigue si hay otro;
  // `pegado`: leyó otra función, y el número tiene que ser lo que sigue.
  let espera: "nada" | "numero" | "union" | "letras" | "separador" | "pegado" = "nada";
  const texto = conElJefeEnUnaPalabra(normal);
  for (const { 0: parte, index } of texto.matchAll(PARTES_DEL_TEXTO)) {
    if (PALABRA_LEGAJO.test(parte)) {
      espera = "numero";
      plural = parte.endsWith("s");
    } else if (espera === "nada") continue;
    else if (/^\d/.test(parte)) {
      const hasta = index + parte.length;
      if (espera === "separador" || (espera === "pegado" && tieneUnidad(texto, hasta))) {
        espera = "nada";
        continue;
      }
      (esUnaCantidad(texto, index, hasta) ? cantidades : legajos).add(sinPuntosNiCeros(parte));
      espera = "separador";
    } else if (/^\p{L}/u.test(parte)) {
      if (espera === "separador") espera = /^[yeo]$/.test(parte) ? "numero" : "nada";
      else if (espera === "letras") espera = "nada";
      else if (UNE_CON_DE_QUIEN_ES.test(parte)) espera = "union";
      else if (ANUNCIA_EL_NUMERO.test(parte)) espera = "numero";
      else if (OTRA_FUNCION.test(parte)) espera = "pegado";
      else espera = espera === "numero" && [...parte].length <= 3 ? "letras" : "nada";
    } else if (espera === "separador" && (/[,;/]|^[–-]$/.test(parte) || (plural && /[–-]/.test(parte))))
      espera = "numero";
    else if ((espera === "separador" || espera === "pegado") && parte.trim() !== "") espera = "nada";
  }
  if (cantidades.size > 0) {
    for (const { 0: numero, index } of texto.matchAll(NUMERO)) {
      const otro = sinPuntosNiCeros(numero);
      if (cantidades.has(otro) && !tieneUnidad(texto, index + numero.length)) legajos.add(otro);
    }
  }
  return legajos;
}

/** Un legajo corto es también una cantidad cualquiera, y uno puede tener dígito verificador: se los busca donde el texto dice «legajo». */
function tieneLegajoNombrado(normal: string, legajo: string): boolean {
  const cargados = (legajo.match(NUMERO) ?? []).map(sinPuntosNiCeros);
  if (cargados.length === 0) return false;
  const nombrados = legajosNombrados(normal);
  return cargados.some((n) => nombrados.has(n));
}

const DE_UNO_A_VEINTE =
  "dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\\p{L}+|veinte|veinti\\p{L}+";
const DECENAS = "(?:treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)\\p{L}*";
/**
 * Un número escrito en letras, también en una sola palabra: «legajo cuarenta y cinco», «cuarentaicinco», «dosmil». «Un» y
 * «una» no, que son el artículo.
 */
const NUMERO_EN_LETRAS = new RegExp(
  `(?<!\\p{L})(?:cero|uno|${DE_UNO_A_VEINTE}|${DECENAS}|cien|ciento\\p{L}*|(?:\\p{L}+cient|quinient)[oa]s\\p{L}*|` +
    `(?:${DE_UNO_A_VEINTE}|cien)?mil(?:(?:${DE_UNO_A_VEINTE}|uno|cien)|${DECENAS}|ciento\\p{L}*)?)(?!\\p{L})`,
  "u",
);
/** Desde acá, una parte del número alcanza: «el DNI terminado en 456». */
const DIGITOS_DE_UNA_PARTE = 3;

/**
 * Si el nombre rotula un número («Legajo 45») y el texto lleva un rótulo y, en cualquier lugar, ese número: «revisar el
 * legajo del suplente 45», «citar al 45 y archivar en su legajo». El rótulo sin el número no nombra a nadie, y la cantidad
 * de «legajo del maquinista; 45 días» no es el número. Escrito en letras no se compara: se reserva.
 */
function tieneNumeroRotulado(normal: string, nombre: string, otros: readonly string[]): boolean {
  const llevaRotulo = (texto: string) => (texto.match(/\p{L}+/gu) ?? []).some((p) => ROTULOS_EN_UN_NOMBRE.has(p));
  if (!llevaRotulo(nombre) || !llevaRotulo(normal)) return false;
  const numerosEn = (texto: string) => [...(texto.match(NUMERO) ?? []), ...(texto.match(/\d+/g) ?? [])];
  const enteros = [nombre, ...otros].flatMap(numerosEn).map((n) => n.replaceAll(".", ""));
  if (enteros.length === 0) return false;
  const cargados = enteros.map(sinPuntosNiCeros);
  const texto = conElJefeEnUnaPalabra(normal);
  const sinLaCantidad = texto.replace(NUMERO, (numero: string, desde: number) =>
    esUnaCantidad(texto, desde, desde + numero.length) ? " x " : numero,
  );
  const sueltos = numerosEn(sinLaCantidad).map(sinPuntosNiCeros);
  // Con sus ceros y sin ellos: «terminado en 056» es una parte de tres dígitos.
  const partes = (sinLaCantidad.match(NUMERO) ?? [])
    .flatMap((n) => [n.replaceAll(".", ""), sinPuntosNiCeros(n)])
    .filter((n) => n.length >= DIGITOS_DE_UNA_PARTE);
  return (
    NUMERO_EN_LETRAS.test(sinLaCantidad) ||
    cargados.some((c) => tieneNumero(sinLaCantidad, c) || sueltos.includes(c)) ||
    enteros.some((c) => partes.some((n) => c.includes(n)))
  );
}

/**
 * Los códigos que trae un nombre, con las letras que llevan delante («Pérez, L-1234»): el aviso se carga con un solo campo,
 * «Nombre o legajo», y lo que se escribe ahí queda siempre en el nombre.
 */
const codigosDelNombre = (nombre: string): string[] => [
  ...(nombre.match(/(?<![\p{L}\p{N}])(?:\p{L}{1,3}[^\p{L}\p{N}]*)?\d[\d./-]*/gu) ?? []),
];

/**
 * Un tren, un km o una locomotora con su número, dentro de un nombre. «Tren» y «locomotora» van detrás de un artículo, de
 * una coma o al principio: en «jefe de tren 1234», «guarda tren 1234» y «maquinista de locomotora 1234» son la función, y el
 * número puede ser el legajo. Desde siete dígitos es un documento, esté donde esté.
 */
const SU_NUMERO = "\\.? ?(?:(?:nº|n°|nro|num|numero|n)[ .:°º]{0,3})?(\\d{1,6}(?:[.,+]\\d{1,3}){0,2})(?![.,/+-]?\\d)";
const TREN_DEL_NOMBRE = new RegExp(
  `(?:(?<=^ ?|[,;(] ?|(?<!\\p{L})(?:el|la|los|las|del) )(?:trenes|tren|locomotoras?)|(?<!\\p{L})(?:kms?|kilometros?))${SU_NUMERO}`,
  "gu",
);
const TREN_DEL_TEXTO = new RegExp(`(?<!\\p{L})(?:trenes|tren|locomotoras?|kms?|kilometros?)${SU_NUMERO}`, "gu");
const digitosDe = (numero: string) => numero.replace(/\D/g, "").replace(/^0+(?=\d)/, "");

const MESES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|sep?tiembre|octubre|noviembre|diciembre";
/** Las cosas de las que habla un texto sobre el servicio. La «x» es un dato que el documento ya muestra. */
const COSA =
  "tren|trenes|locomotoras?|kms?|kilometros?|demoras?|atrasos?|cancelacion|cancelaciones|interrupcion|interrupciones|" +
  "roturas?|fallas?|averias?|desperfectos?|descarrilamientos?|servicios?|formacion|formaciones|coches?|vagon|vagones|" +
  "vias?|senal|senales|riel|rieles|durmientes?|andenes|anden|x|" +
  // La detención de un tren, no la de una persona.
  "(?:detencion|detenciones)(?= del? (?:(?:la|las|los) )?(?:tren|trenes|formacion|formaciones|servicio|locomotora)(?!\\p{L}))|" +
  `linea (?:${LINEAS_DE_LA_CONCESION.map((l) => normalizado(l.nombre)).join("|")})`;
/** Sin los años, que en un texto así son la edad de alguien. */
const UNIDADES_DEL_SERVICIO = UNIDADES.replace("anos?|", "");
const FECHA = `\\d{1,2}(?:/\\d{1,2}(?:/\\d{2,4})?(?![\\d/])| de (?:${MESES})(?: del? \\d{4}(?!\\d))?(?!\\p{L}))`;
const HORA = "\\d{1,2}:\\d{2}(?!\\d)(?: ?(?:hs|h)(?!\\p{L}))?";
/**
 * Lo único que puede tener un texto para que el número de su tren no se reserve, de a una parte por vez. Un artículo vale solo
 * delante de una cosa, una fecha o una hora, porque «el del servicio» es alguien; un número, solo con lo que cuenta o numera.
 */
const PARTE_SOBRE_EL_SERVICIO = new RegExp(
  [
    `(?:${FECHA}|${HORA})`,
    `\\d{1,6}(?:[.,]\\d{1,3})?(?: {0,2}%| {1,2}(?:${UNIDADES_DEL_SERVICIO}|coches|vagones|trenes)(?!\\p{L}))`,
    "(?<!\\p{L})trenes \\d{1,6}(?:(?:, | y )\\d{1,6}(?!\\d)){0,20}(?!\\d)",
    `(?<!\\p{L})(?:tren|trenes|locomotoras?|kms?|kilometros?|vias?|coches?|senal|senales|vagon|anden)${SU_NUMERO}`,
    `(?<!\\p{L})(?:${COSA})(?: (?:tecnica|mecanica|electrica|total|parcial)(?:es|s)?)?(?!\\p{L})`,
    `(?<!\\p{L})(?:el|la|los|las|un|una|al|del)(?= (?:(?:\\d{1,3} )?(?:${COSA})(?!\\p{L})|${FECHA}))`,
    "(?<!\\p{L})a las (?=\\d{1,2}(?!\\d))(?:\\d{1,2}(?![\\d:]))?",
    "(?<!\\p{L})(?:a|de|en|por|con|sin|entre|desde|hasta|durante|y)(?!\\p{L})",
    "[\\s.,;:()]",
  ].join("|"),
  "uy",
);
function soloHablaDelServicio(normal: string): boolean {
  let desde = 0;
  while (desde < normal.length) {
    PARTE_SOBRE_EL_SERVICIO.lastIndex = desde;
    if (!PARTE_SOBRE_EL_SERVICIO.test(normal)) return false;
    desde = PARTE_SOBRE_EL_SERVICIO.lastIndex;
  }
  return true;
}

/**
 * Si el texto lleva una palabra o un código del nombre. El número de su tren, su km o su locomotora no cuenta donde el
 * texto lo pone detrás de una de esas palabras y no dice nada más que del servicio («Demora del tren 3045»). Lo demás del
 * nombre se busca en el texto entero: el mismo número puede estar también como legajo.
 */
function llevaElNombre(normal: string, nombre: string): boolean {
  const tiene = (texto: string, delNombre: string) =>
    [...partesDelDocumento(delNombre), ...codigosDelNombre(delNombre)].some((c) => tieneCodigo(texto, c)) ||
    palabrasDelNombre(delNombre).some((palabra) => tienePalabra(texto, palabra));
  const trenes = new Set<string>();
  const sinSuTren = nombre.replace(/\s+/g, " ").replace(TREN_DEL_NOMBRE, (entero, numero: string) => {
    const digitos = digitosDe(numero);
    if (digitos.length >= DIGITOS_DE_UN_DATO.minimo) return entero;
    // También sin los metros: al del «km 1234,500» se lo nombra por «el km 1234».
    trenes.add(digitos).add(digitosDe(numero.split(/[,+]/)[0] ?? ""));
    return " tren ";
  });
  if (trenes.size === 0 || !soloHablaDelServicio(normal)) return tiene(normal, nombre);
  const sinTrenes = normal.replace(TREN_DEL_TEXTO, (entero, numero: string) =>
    trenes.has(digitosDe(numero)) ? " x " : entero,
  );
  return tiene(normal, sinSuTren) || tiene(sinTrenes, nombre);
}

/** De un CUIL (once dígitos), el documento; de un teléfono con característica, el final, que es como se lo escribe. */
const partesDelDocumento = (documento: string) => [
  documento,
  ...numerosDe(documento)
    .filter((n) => n.length === 11)
    .map((n) => n.slice(2, 10)),
];
const partesDelContacto = (contacto: string) => [
  contacto,
  ...[...tramosDe(contacto)]
    .filter(([n, termina]) => termina && n.length >= DIGITOS_CON_CARACTERISTICA)
    .map(([n]) => n.slice(-DIGITOS_DE_UN_NUMERO_LARGO)),
  // En un campo con varios, lo que se escribió sin espacios es un teléfono entero, se repartan como se repartan los demás
  // («341-555-0101 555 0202 555 0303»). En uno solo puede ser la mitad: «341555 0101».
  ...(contacto.replace(/\D/g, "").length > DIGITOS_DE_UN_DATO.maximo ? contacto.split(/[\s/;|+,]+|\p{L}+/u) : [])
    .map((n) => n.replace(/\D/g, ""))
    .filter((n) => n.length >= DIGITOS_DE_UN_NUMERO_LARGO && n.length <= DIGITOS_DE_UN_DATO.maximo)
    .map((n) => n.slice(-DIGITOS_DE_UN_NUMERO_LARGO)),
];

/** Lo que va delante del número de una calle que no tiene nombre («Calle 12 Nro. 742»). */
const CALLE_CON_NUMERO = /^(?:calle|avenida|avda|av|diagonal|diag|ruta)$/;
/** Lo que va delante de una altura aunque sea corta y no siga al nombre de la calle («Barrio Norte 2, casa 45»). */
const ANUNCIA_LA_ALTURA = /^(?:n|nro|num|numero|altura|al|casa|lote)$/;
/** Lo que va delante de un número que no es la altura, si es corto. */
const ANUNCIA_EL_INTERIOR = /^(?:piso|depto|departamento|dpto|dto|oficina|of|torre|block|manzana|mza|unidad|uf|pb)$/;
const MES = new RegExp(`^(?:${MESES})$`);
/** Desde acá un número de un domicilio puede ser la altura en cualquier lugar; uno más corto suele ser el piso. */
const DIGITOS_DE_UNA_ALTURA = 3;

/** Los números y alguna de las palabras («Mitre al 742»). */
type Calle = { palabras: string[]; numeros: string[] };

/** Una palabra o un número de un domicilio, con el tramo entre comas en el que está. */
type ParteDelDomicilio = { texto: string; esNumero: boolean; tramo: number; esOrdinal: boolean };

function partesDelDomicilio(domicilio: string): ParteDelDomicilio[] {
  let tramo = 0;
  const partes: ParteDelDomicilio[] = [];
  for (const [texto, ordinal] of domicilio.matchAll(/\p{L}+|\d{1,3}(?:\.\d{3})+(?!\d)|\d+(\s*[°º])?|[,;\n\r]/gu)) {
    if (/^[,;\n\r]/.test(texto)) tramo += 1;
    else {
      const esNumero = /^\d/.test(texto);
      partes.push({
        texto: esNumero ? texto.replace(/\D/g, "") : texto,
        esNumero,
        tramo,
        esOrdinal: ordinal !== undefined,
      });
    }
  }
  return partes;
}

/**
 * Las formas de reconocer un domicilio, sin el piso ni la localidad: cada número que puede ser la altura con las palabras
 * de la calle, o los dos números de una calle sin nombre. Se prueba cada número porque el primero puede ser el código
 * postal, el barrio o parte del nombre de la calle («Quilmes 1878, Mitre 742»; «Mitre y 25 de Mayo 742»).
 */
function callesDe(domicilio: string): Calle[] {
  const partes = partesDelDomicilio(domicilio);
  const identifican = new Set(palabrasQueIdentifican(domicilio));
  const esDeLaCalle = (p: ParteDelDomicilio) =>
    !p.esNumero && identifican.has(p.texto) && !NO_IDENTIFICAN_LA_CALLE.has(p.texto);
  const textos = (lista: readonly ParteDelDomicilio[]) => lista.map((p) => p.texto);
  const conNombre: Calle[] = [];
  const sinNombre: Calle[] = [];
  let diceQueEsUnaCalle = false;

  partes.forEach((numero, i) => {
    if (!numero.esNumero) return;
    const previa = partes[i - 1]?.texto ?? "";
    const antes = partes.slice(0, i);
    const esLarga = numero.texto.length >= DIGITOS_DE_UNA_ALTURA;
    const delInterior = !esLarga && (numero.esOrdinal || ANUNCIA_EL_INTERIOR.test(previa));

    const palabras = antes.filter(esDeLaCalle);
    if (palabras.length > 0) {
      const enSuTramo = !delInterior && palabras.some((p) => p.tramo === numero.tramo);
      if (conNombre.length === 0 || esLarga || enSuTramo || ANUNCIA_LA_ALTURA.test(previa))
        conNombre.push({ palabras: textos(palabras), numeros: [numero.texto] });
    }

    // La altura delante del nombre («742 Mitre»), que no es el día de una fecha («9 de Julio»).
    const siguiente = partes.findIndex((p, j) => j > i && p.esNumero);
    const despues = partes
      .slice(i + 1, siguiente === -1 ? undefined : siguiente)
      .filter((p) => p.tramo === numero.tramo);
    const empiezaUnaFecha = despues[0] !== undefined && (despues[0].texto === "de" || MES.test(despues[0].texto));
    if (palabras.length === 0 && !delInterior && !empiezaUnaFecha && despues.some(esDeLaCalle))
      conNombre.push({ palabras: textos(despues.filter(esDeLaCalle)), numeros: [numero.texto] });

    // La calle con número: el anterior a este, si dice que es una calle o si a este lo anuncia un «N.º».
    const calle = antes.findLastIndex((p) => p.esNumero);
    const anterior = partes[calle];
    if (!anterior) return;
    const trasUnaCalle = CALLE_CON_NUMERO.test(partes[calle - 1]?.texto ?? "");
    if (trasUnaCalle || ANUNCIA_LA_ALTURA.test(previa))
      sinNombre.push({ palabras: [], numeros: [anterior.texto, numero.texto] });
    diceQueEsUnaCalle ||= trasUnaCalle;
  });
  const calles = [...conNombre, ...sinNombre];
  if (conNombre.length > 0 || diceQueEsUnaCalle) return calles;

  // Si no se sabe cuál es la calle («Pasaje 742»), la altura y la palabra que haya.
  const altura = partes.findIndex((p, i) => p.esNumero && partes.slice(0, i).some((q) => identifican.has(q.texto)));
  if (altura === -1) return calles;
  const palabras = textos(partes.slice(0, altura)).filter((p) => identifican.has(p));
  return [...calles, { palabras, numeros: [partes[altura]?.texto ?? ""] }];
}

/**
 * Las palabras que identifican y los números de un domicilio, hasta el primer número que no va solo. Si el texto los lleva
 * todos es ese domicilio, aunque no se sepa cuál es la altura («casa 742 del barrio 12» por «Barrio 12, casa 742»).
 */
function comienzoDelDomicilio(domicilio: string): string[] {
  const partes: string[] = [];
  for (const parte of domicilio.match(/\p{L}+|\d+/gu) ?? []) {
    const esNumero = /^\d/.test(parte);
    if (!esNumero && palabrasQueIdentifican(parte).length === 0) continue;
    partes.push(parte);
    if (esNumero && partes.length >= 2) break;
  }
  return partes.length < 2 ? [] : partes;
}

/** Lo que puede ir delante de una cantidad; detrás de cualquier otra palabra, el número puede ser el del domicilio. */
const ANTES_DE_UNA_CANTIDAD =
  "(?:reponer|repuso|repusieron|cambiar|cambiaron|reemplazar|reemplazaron|colocar|colocaron|retirar|retiraron|faltan|" +
  "faltaban|en|de|por|durante|unos|unas) |(?:un|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez) \\(";
const ALGO_CONTADO = new RegExp(
  `(?<=^|(?<!\\p{L})(?:${ANTES_DE_UNA_CANTIDAD}))\\d{1,2}(?: o \\d{1,2})?(?=\\)? (${UNIDADES}|m(?= de (?:riel|rieles|via)(?!\\p{L})))(?!\\p{L}))`,
  "gu",
);

/** Las unidades que un domicilio también usa, con todas sus grafías. */
const GRAFIAS_DE_UNA_UNIDAD = ["kms?|kilometros?", "m|mts?|metros?"];

/**
 * El texto sin las cantidades de uno o dos dígitos («Reponer 3 durmientes»), que coinciden con el piso o las calles que cruzan
 * de «Mitre 742 entre 3 y 4», salvo que el domicilio use esa unidad, con esa grafía o con otra («km 3»). Las de tres se dejan: pueden ser la altura.
 */
const sinCantidades = (normal: string, domicilio: string) =>
  normal.replace(ALGO_CONTADO, (cantidad, unidad: string) =>
    tienePalabra(domicilio, GRAFIAS_DE_UNA_UNIDAD.find((g) => new RegExp(`^(?:${g})$`).test(unidad)) ?? unidad)
      ? cantidad
      : " x ",
  );

/** La altura con cualquiera de las palabras de la calle: con «Av. Bartolomé Mitre 742» cargado, «Mitre al 742». */
function tieneDomicilio(texto: string, domicilio: string): boolean {
  const normal = sinCantidades(texto, domicilio);
  const tieneParte = (p: string) => (/^\d/.test(p) ? tieneNumero(normal, p) : tienePalabra(normal, p));
  const comienzo = comienzoDelDomicilio(domicilio);
  return (
    (comienzo.length > 0 && comienzo.every(tieneParte)) ||
    callesDe(domicilio).some(
      ({ palabras, numeros }) => numeros.every(tieneParte) && (palabras.length === 0 || palabras.some(tieneParte)),
    )
  );
}

const escapado = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Si el texto lleva algún dato de una de esas personas aunque esté escrito distinto de como se cargó: cualquiera de las
 * palabras de su nombre, en cualquier orden; el documento, el legajo o el teléfono con otra puntuación; la calle con su
 * altura. `publicos` son los datos que el documento ya muestra (el número del suceso y el km): donde el texto los cita no
 * se busca, así un legajo igual a parte de ellos no los reserva.
 */
export function nombraAUnaPersona(
  texto: string,
  personas: readonly DatosDePersona[],
  publicos: readonly string[],
): boolean {
  const formas = formasDe(texto).map((forma) =>
    publicos.reduce(
      (t, p) => t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapado(normalizado(p))}(?![\\p{L}\\p{N}])`, "gu"), " x "),
      forma,
    ),
  );
  return personas.some(
    (persona) =>
      contieneDatosReservadosEnLaComunicacion(
        texto,
        [persona.nombre, persona.documento, persona.legajo, persona.contacto, persona.domicilio].map(
          (dato) => dato ?? null,
        ),
        publicos,
      ) || formas.some((normal) => llevaUnDato(normal, persona)),
  );
}

/** Si el texto, ya normalizado, lleva algún dato de la persona escrito de otra forma. */
function llevaUnDato(normal: string, persona: DatosDePersona): boolean {
  const [documento, legajo, contacto] = [persona.documento, persona.legajo, persona.contacto].map((dato) =>
    normalizado(dato ?? ""),
  ) as [string, string, string];
  const nombres = formasDe(persona.nombre ?? "");
  return (
    nombres.some((nombre) => llevaElNombre(normal, nombre)) ||
    nombres.some((nombre) => tieneNumeroRotulado(normal, nombre, [legajo, documento])) ||
    [...partesDelDocumento(documento), legajo, ...partesDelContacto(contacto)].some((c) => tieneCodigo(normal, c)) ||
    [legajo, ...nombres.flatMap(codigosDelNombre)].some((l) => tieneLegajoNombrado(normal, l)) ||
    (contacto.match(/[^\s/;,()<>]+@[^\s/;,()<>]+/g) ?? []).some((correo) => normal.includes(correo)) ||
    formasDe(persona.domicilio ?? "").some((domicilio) => tieneDomicilio(normal, domicilio))
  );
}
