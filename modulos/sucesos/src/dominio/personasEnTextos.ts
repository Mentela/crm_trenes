// Los datos de las personas de un suceso dentro de un texto libre ya cargado (T1-72; Ley 25.326, arts. 4 y 10; SO-001
// IV.3.1.4): las causas y las medidas del registro semestral. A diferencia de una comunicación, que redacta alguien a quien
// se le puede pedir que la corrija, acá la búsqueda es el único filtro automático antes de un documento inalterable: ante la
// duda reserva, y quien emite recibe el aviso. No reconoce un error de tipeo, un apodo, un apellido solo de dos letras o
// de la lista `NO_IDENTIFICAN`, un domicilio abreviado o en letras, un legajo de uno o dos dígitos sin la palabra «legajo»
// ni a quien no está cargado en el suceso.

import { contieneDatosReservadosEnLaComunicacion } from "./comunicaciones.ts";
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

/**
 * Las que rotulan un número dentro de un nombre («Legajo 1234», «Pérez DNI 30123456», «Conductor de la locomotora 9403»).
 * Van aparte porque en un domicilio pueden ser lo único que hay («Kilómetro 5»).
 */
const ROTULOS_EN_UN_NOMBRE = new Set(
  "legajo legajos leg legs dni cuil cuit nro trenes locomotora locomotoras kilometro kilometros".split(" "),
);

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
  new RegExp(`(?<!\\p{L})${palabra}(?!\\p{L})`, "u").test(normal);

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

/** Quién puede tener un legajo, para nombrarlo por su función. */
const CARGO =
  "agentes?|empleados?|empleadas?|conductor(?:a|as|es)?|maquinistas?|ayudantes?|guardas?|jef[ea]s?|choferes|chofer|operari[oa]s?|senaler[oa]s?|guardabarreras?";
const ES_UN_CARGO = new RegExp(`^(?:${CARGO})$`);
const PALABRA_LEGAJO = /^(?:legajos?|legs?)$/;
/** Lo que puede ir entre la palabra «legajo» y su número. */
const ANUNCIA_EL_NUMERO = new RegExp(`^(?:n|nº|º|nros?|nums?|numeros?|no|personal(?:es)?|internos?|${CARGO})$`);
/** Lo que une «legajo» con de quién es («legajo de la conductora 45»). Detrás no valen unas letras: «legajo de la vía 45». */
const UNE_CON_DE_QUIEN_ES = /^(?:de|del|la|las|el|los)$/;
/** Un número, con sus puntos de miles: «1.045» es uno solo. */
const NUMERO = /\d+(?:\.\d{3}(?!\d))*/g;
const PARTES_DEL_TEXTO = /\p{L}+|\d+(?:\.\d{3}(?!\d))*|[^\p{L}\d]+/gu;
/** Lo que hace de un número una cantidad: la palabra que sigue («45 días», «45 %»). La «y» no: une dos legajos. */
const CUENTA_ALGO = /[^\S\n]*(?:(?![yeo](?!\p{L}))\p{L}|%)/uy;
const LETRAS_DE_UN_LEGAJO = /(?<!\p{L})(?:\p{L}{1,3}[-./]?|[b-df-hj-np-tv-z] )$/u;
const sinPuntosNiCeros = (n: string) => n.replaceAll(".", "").replace(/^0+(?=\d)/, "");

/**
 * Los números que siguen a la palabra «legajo» en un texto: con su «n.º», sus letras («L-7») o de quién es («legajo
 * personal 45»), y los de una lista («legajos 12, 7 y 45»; «legajos 12-45»). Con espacios, el guion es de una lista solo detrás del
 * plural: «legajo 88 - 45 días» nombra uno. Un punto, una coma o un punto y coma detrás del cargo corta si lo que sigue es
 * una cantidad («legajo del maquinista; 45 días»); si no, se toma igual («legajo del maquinista, N.º 45»). Se recorre el
 * texto una sola vez, así uno largo no lo traba.
 */
function legajosNombrados(normal: string): Set<string> {
  const legajos = new Set<string>();
  let plural = false;
  // `numero`: espera uno; `union`: leyó «de», «del» o un artículo; `letras`: leyó las que pueden acompañarlo; `separador`: leyó uno y solo sigue si hay otro.
  let espera: "nada" | "numero" | "union" | "letras" | "separador" = "nada";
  let trasUnCargo = false;
  let cortado = false;
  const texto = normal.replace(/(?<!\p{L})(jef[ea]s?) de tren(?!\p{L})/gu, "$1");
  const cuentaAlgo = (desde: number) => {
    CUENTA_ALGO.lastIndex = desde;
    return CUENTA_ALGO.test(texto);
  };
  for (const { 0: parte, index } of texto.matchAll(PARTES_DEL_TEXTO)) {
    if (/^\p{L}/u.test(parte)) trasUnCargo = ES_UN_CARGO.test(parte);
    else if (trasUnCargo) {
      cortado = /[.,;]/.test(parte);
      trasUnCargo = false;
    }
    if (PALABRA_LEGAJO.test(parte)) {
      espera = "numero";
      plural = parte.endsWith("s");
      cortado = false;
    } else if (espera === "nada") continue;
    else if (/^\d/.test(parte)) {
      // Las letras del legajo («L-45», «L 45») lo nombran; las de «en 45 días», no.
      const conLetras = LETRAS_DE_UN_LEGAJO.test(texto.slice(Math.max(index - 5, 0), index));
      const esCantidad = cortado && !conLetras && cuentaAlgo(index + parte.length);
      if (espera !== "separador" && !esCantidad) legajos.add(sinPuntosNiCeros(parte));
      espera = espera === "separador" || esCantidad ? "nada" : "separador";
      cortado = false;
    } else if (/^\p{L}/u.test(parte)) {
      if (espera === "separador") espera = /^[yeo]$/.test(parte) ? "numero" : "nada";
      else if (espera === "letras") espera = "nada";
      else if (UNE_CON_DE_QUIEN_ES.test(parte)) espera = "union";
      else if (ANUNCIA_EL_NUMERO.test(parte)) {
        espera = "numero";
        cortado = false;
      } else espera = espera === "numero" && [...parte].length <= 3 ? "letras" : "nada";
    } else if (espera === "separador" && (/[,;/]|^[–-]$/.test(parte) || (plural && /[–-]/.test(parte))))
      espera = "numero";
    else if (espera === "separador" && parte.trim() !== "") espera = "nada";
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

/**
 * Los códigos que trae un nombre, con las letras que llevan delante («Pérez, L-1234»): el aviso se carga con un solo campo,
 * «Nombre o legajo», y lo que se escribe ahí queda siempre en el nombre.
 */
const codigosDelNombre = (nombre: string): string[] => [
  ...(nombre.match(/(?<![\p{L}\p{N}])(?:\p{L}{1,3}[^\p{L}\p{N}]*)?\d[\d./-]*/gu) ?? []),
];

/**
 * El número de un tren, un km o una locomotora no es un código personal (T1-465). «De tren» y «jefe tren» son la función,
 * así que el número que sigue puede ser el legajo; y desde siete dígitos es un documento, esté donde esté. Si no es claro
 * que es del tren («tren, 1234»; «tren 3045-1234»), queda como código.
 */
const NUMERO_DE_UN_TREN =
  /(?<!\p{L})(?:(?<!(?<!\p{L})(?:de|jef[ea]s?) )tren(?:es)?|locomotoras?|kms?\.?|kilometros?) ?(?:(?:n|nº|º|nro|num|numero)[ .:°º]*)?(\d+(?:[.,+]\d+)*)(?![.,/+-]?\d)/gu;
const DIGITOS_DE_UN_TREN = DIGITOS_DE_UN_DATO.minimo - 1;

function numerosDeTrenes(nombre: string): { sinTrenes: string; trenes: string[] } {
  const trenes: string[] = [];
  const sinTrenes = nombre.replace(/\s+/g, " ").replace(NUMERO_DE_UN_TREN, (entero, numero: string) => {
    const digitos = numero.replace(/\D/g, "");
    if (digitos.length > DIGITOS_DE_UN_TREN) return entero;
    // También sin los metros: al del «km 1234,500» se lo nombra por «el km 1234».
    for (const n of [digitos, ...numerosDe(numero.replace(/[.,+]/g, "/")).filter((n) => n.length >= 4)])
      trenes.push(n.replace(/^0+(?=\d)/, ""));
    return " tren ";
  });
  return { sinTrenes: trenes.length === 0 ? nombre : sinTrenes, trenes };
}

/**
 * Quien puede estar en un suceso, dicho por su función o por lo que hacía («quien llevaba el tren»). Es más amplia que
 * `NO_IDENTIFICAN`, porque el texto puede usar otra palabra que la cargada.
 */
const ALGUIEN = new RegExp(
  `(?<!\\p{L})(?:${CARGO}|personal|personas?|peaton(?:a|as|es)?|pasajer[oa]s?|usuari[oa]s?|testigos?|victimas?|hombres?|mujer(?:es)?|` +
    "senor(?:a|as|es)?|sujetos?|individuos?|ninos?|ninas?|jovenes|joven|ancian[oa]s?|vecin[oa]s?|heridos?|heridas?|" +
    "lesionad[oa]s?|fallecid[oa]s?|occis[oa]s?|accidentad[oa]s?|arrollad[oa]s?|acompanantes?|ciclistas?|motociclistas?|" +
    "automovilistas?|camioner[oa]s?|motorman|motormans|motormen|fogoneros?|foguistas?|auxiliar(?:es)?|inspector(?:a|as|es)?|" +
    "supervisor(?:a|as|es)?|operador(?:a|as|es)?|trabajador(?:a|as|es)?|obrer[oa]s?|capataz|capataces|cambistas?|" +
    "banderiller[oa]s?|tripul\\p{L}*|conduc\\p{L}*|manej\\p{L}*|quien(?:es)?|(?<!en )(?:al|el|la|los|las) que)(?!\\p{L})",
  "u",
);
/** Nombran a una persona solo si están también en el nombre cargado («Auto km 210»): si no, son la causa («choque con un auto»). */
const VEHICULO_O_MENOR = ["vehiculos?", "autos?", "camion(?:es)?", "motos?", "menor(?:es)?"].map(
  (palabra) => new RegExp(`(?<!\\p{L})${palabra}(?!\\p{L})`, "u"),
);
/** Desde acá se busca el número del tren suelto; uno más corto, solo detrás de «tren» o «km» o de la función. */
const DIGITOS_DE_UN_TREN_SUELTO = 3;

/**
 * El tren o el km del nombre junto con alguien, en cualquier orden y en cualquier parte del texto («Tren 3045: el
 * maquinista se durmió»), o el número en el lugar de una persona («citar al 3045»). «Demora del tren 3045» no nombra a nadie.
 */
function nombraAAlguienPorSuTren(normal: string, tren: string, nombre: string): boolean {
  const numero = `0*${[...tren].join("[.,+]?")}(?!\\d|[.,]\\d)`;
  const separa = "[^\\p{L}\\p{N}]";
  const tiene = (patron: string) => new RegExp(`(?<!\\p{L})${patron}`, "u").test(normal);
  const esSuelto = tren.length >= DIGITOS_DE_UN_TREN_SUELTO;
  if (esSuelto && tiene(`(?:al|el|la|del)${separa}*${numero}`)) return true;
  const hayAlguien = ALGUIEN.test(normal) || VEHICULO_O_MENOR.some((v) => v.test(nombre) && v.test(normal));
  if (!hayAlguien) return false;
  if (esSuelto) return tieneNumero(normal, tren) || tiene(`(?:${CARGO})${separa}*${numero}`);
  return tiene(
    `(?:${CARGO}|tren(?:es)?|locomotoras?|kms?|kilometros?)(?:${separa}+(?:de|del|la|el|en|al|n|nº|º|nro|num|numero)(?!\\p{L})){0,4}${separa}*${numero}`,
  );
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
  // Lo que se escribió sin espacios es un teléfono entero, se repartan como se repartan los demás: «341-555-0101 555 0202».
  ...contacto
    .split(/[\s/;|+,]+|\p{L}+/u)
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
const MES = /^(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|sep?tiembre|octubre|noviembre|diciembre)$/;
/** Desde acá un número de un domicilio puede ser la altura en cualquier lugar; uno más corto suele ser el piso. */
const DIGITOS_DE_UNA_ALTURA = 3;

/** Va entre lo que anuncia un número y el número («piso N° 3»). */
const ES_UN_NUMERAL = /^(?:n|nº|º|nro|num|numero)$/;

/**
 * Los números y alguna de las palabras («Mitre al 742»). Si el número es el piso o una de las calles que cruzan, no vale donde
 * el texto lo usa para otra cosa («3 durmientes»). La `letra` es la que lo sigue («Mitre 2 B»).
 */
type Calle = { palabras: string[]; numeros: string[]; interior?: { letra: string | null } };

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

    const siguiente = partes.findIndex((p, j) => j > i && p.esNumero);
    const despues = partes
      .slice(i + 1, siguiente === -1 ? undefined : siguiente)
      .filter((p) => p.tramo === numero.tramo);
    const empiezaUnaFecha = despues[0] !== undefined && (despues[0].texto === "de" || MES.test(despues[0].texto));

    // «Piso N° 3», y el número corto que sigue a la altura sin otra calle en el medio («Mitre 742 entre 3 y 4»).
    const anuncio = antes.findLast((p) => !ES_UN_NUMERAL.test(p.texto))?.texto ?? "";
    const altura = antes.findLastIndex((p) => p.esNumero && p.texto.length >= DIGITOS_DE_UNA_ALTURA);
    const antesDeLaAltura = partes[altura - 1]?.texto ?? "";
    const trasLaAltura =
      antes.slice(0, Math.max(altura, 0)).some(esDeLaCalle) &&
      !antes.slice(altura).some((p) => esDeLaCalle(p) && p.texto !== "calles") &&
      // «Manzana 120» o «calle 120» no son una altura: el que sigue todavía puede serlo.
      !ANUNCIA_EL_INTERIOR.test(antesDeLaAltura) &&
      !CALLE_CON_NUMERO.test(antesDeLaAltura) &&
      !ANUNCIA_LA_ALTURA.test(previa) &&
      !empiezaUnaFecha;
    const enElInterior = !esLarga && (ANUNCIA_EL_INTERIOR.test(anuncio) || trasLaAltura);
    // El departamento («2 B», «piso N° 3, depto B»), que no es la «y» de «3 y 4».
    const [posible, queSigue] = partes.slice(i + 1).filter((p) => !ANUNCIA_EL_INTERIOR.test(p.texto));
    const uneNumeros =
      /^[yeo]$/.test(posible?.texto ?? "") && queSigue?.esNumero === true && queSigue.tramo === posible?.tramo;
    const esUnDepto = posible?.texto.length === 1 && !posible.esNumero && !uneNumeros;
    const letra = esUnDepto ? posible.texto : null;
    const dondeVale = enElInterior ? { interior: { letra } } : {};

    const palabras = antes.filter(esDeLaCalle);
    if (palabras.length > 0) {
      const enSuTramo = !delInterior && palabras.some((p) => p.tramo === numero.tramo);
      if (conNombre.length === 0 || esLarga || enSuTramo || ANUNCIA_LA_ALTURA.test(previa))
        conNombre.push({
          palabras: textos(palabras),
          numeros: [numero.texto],
          ...(conNombre.length > 0 ? dondeVale : {}),
        });
    }

    // La altura delante del nombre («742 Mitre»), que no es el día de una fecha («9 de Julio»).
    if (palabras.length === 0 && !delInterior && !empiezaUnaFecha && despues.some(esDeLaCalle))
      conNombre.push({ palabras: textos(despues.filter(esDeLaCalle)), numeros: [numero.texto], ...dondeVale });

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

const ANTES_DEL_INTERIOR =
  "entre|casi|calles?|avenida|avda|av|la|esquina|esq|piso|p|depto|departamento|dpto|dto|oficina|of|torre|block|manzana|mza|unidad|uf|pb";

/** Lo que sigue a una cantidad: un plural («3 durmientes») o una unidad («3 m»), que no sea una localidad de las líneas. */
const CONTADO =
  "(?!(?:tras|detras|atras|antes|despues|mas|menos|bis|calles|quilmes|buenos|bs|lomas|mercedes|posadas|corrientes|flores|olivos)(?!\\p{L}))(?:\\p{L}{2,}s|mil|m|mts?|km|cm|mm|h|hs|hrs?|min|seg|dia|tn|ton|kg|kv)(?!\\p{L})";
/** Lo que cuenta un 1, que no va en plural. Es una lista porque detrás de «Mitre, 1» puede venir cualquier otra palabra. */
const CONTADO_UNA_VEZ =
  "(?:durmiente|riel|tramo|metro|kilometro|hora|minuto|mes|semana|tren|coche|vagon|locomotora|barrera|senal|cambio|desvio|eclisa|bulon|fijacion|poste|cable|equipo|cuadrilla)(?!\\p{L})";

/** Lo que lleva un número que no es de un domicilio: «vía 3», «andenes 3 y 4», «a las 3». */
const NUMERADOS = (
  "via vias anden andenes km kms kilometro kilometros tren trenes locomotora locomotoras coche coches vagon vagones " +
  "senal senales nivel pn cambio cambios desvio desvios articulo articulos art"
).split(" ");

/** El texto sin los números de una vía, un andén, una fecha o una hora, salvo que el domicilio use esa palabra («km 3»). */
function sinNumerosDeOtraCosa(normal: string, palabrasDelDomicilio: readonly string[]): string {
  const numerados = NUMERADOS.filter((p) => !palabrasDelDomicilio.includes(p)).join("|");
  return normal
    .replace(
      new RegExp(
        `(?<!\\p{L})(?:${numerados}|a las)\\.? ?(?:(?:nº|n°|nro|num|numero|n)[.º°]{0,2} ?)?\\d+(?:(?:, ?| [yeoa] | ?- ?)\\d+(?!\\d))*`,
        "gu",
      ),
      " x ",
    )
    .replace(/(?<!\d)\d{1,2}(?:\/\d{1,2}\/\d{2,4}|:\d{2})(?!\d)/g, " x ")
    .replace(/(?<!\d)\d{1,2} de (\p{L}+)/gu, (fecha, mes: string) => (MES.test(mes) ? " x " : fecha));
}

/**
 * Si el texto usa ese número como el piso, el departamento o una de las calles que cruzan. Las formas de un domicilio son
 * muchas («3 esquina Mitre», «Mitre y la 3», «Mitre P. 3»), así que ante la duda lo es: solo no vale el que cuenta algo
 * («3 durmientes») o numera otra cosa («vía 3»), y aun así vale si está escrito como en un domicilio («Mitre entre 3 y 4»).
 */
function tieneInterior(
  normal: string,
  numero: string,
  palabras: readonly string[],
  letra: string | null,
  domicilio: string,
): boolean {
  const n = `0*${numero}(?!\\d|[.,]\\d)`;
  const separa = "[^\\p{L}\\p{N}]";
  const formas = [
    `(?<!\\p{L})(?:${ANTES_DEL_INTERIOR})(?:${separa}+(?:n|nº|º|nro|num|numero|calles?|la|las|el)(?!\\p{L})){0,3}${separa}*${n}`,
    `(?<!\\p{L})(?:e/|(?:${palabras.join("|")})${separa}+(?:y|e|con|al)(?!\\p{L}))${separa}*${n}`,
    `(?<!\\p{L})(?:${palabras.join("|")})${separa}+${n}${separa}+(?:[ye]${separa}+)?\\d`,
    `(?<!\\d|\\d[.,])${n}${separa}+[ye]${separa}+(?:${palabras.join("|")})(?!\\p{L})`,
    `(?<!\\d|\\d[.,])${n}(?:\\s*[°º]|(?:er|ro|do|to|mo|vo|no)(?!\\p{L})|${separa}*piso(?!\\p{L}))`,
    ...(letra ? [`(?<!\\d|\\d[.,])${n}${separa}*${letra}(?!\\p{L})`] : []),
  ];
  if (new RegExp(formas.join("|"), "u").test(normal)) return true;

  const delDomicilio = domicilio.match(/\p{L}+/gu) ?? [];
  const esDelDomicilio = `(?!(?:${delDomicilio.join("|")})(?!\\p{L}))`;
  const cuentaUno = Number(numero) === 1 ? `|${CONTADO_UNA_VEZ}` : "";
  // «3 o 4 durmientes» también es una cantidad.
  const cantidad = `(?: ?(?:[yoa-]|al?) ?\\d+)?(?: ?%|[ )]{0,3}${esDelDomicilio}(?:${CONTADO}${cuentaUno}))`;
  return new RegExp(`(?<!\\d|\\d[.,])${n}(?!${cantidad})`, "u").test(sinNumerosDeOtraCosa(normal, delDomicilio));
}

/** La altura con cualquiera de las palabras de la calle: con «Av. Bartolomé Mitre 742» cargado, «Mitre al 742». */
function tieneDomicilio(normal: string, domicilio: string): boolean {
  const tieneParte = (p: string) => (/^\d/.test(p) ? tieneNumero(normal, p) : tienePalabra(normal, p));
  const comienzo = comienzoDelDomicilio(domicilio);
  return (
    (comienzo.length > 0 && comienzo.every(tieneParte)) ||
    callesDe(domicilio).some(
      ({ palabras, numeros, interior }) =>
        numeros.every((n) =>
          interior ? tieneInterior(normal, n, palabras, interior.letra, domicilio) : tieneParte(n),
        ) &&
        (palabras.length === 0 || palabras.some(tieneParte)),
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
  const sinTrenes = nombres.map(numerosDeTrenes);
  return (
    nombres.flatMap(palabrasDelNombre).some((palabra) => tienePalabra(normal, palabra)) ||
    [
      ...partesDelDocumento(documento),
      legajo,
      ...partesDelContacto(contacto),
      ...sinTrenes.flatMap((n) => [...partesDelDocumento(n.sinTrenes), ...codigosDelNombre(n.sinTrenes)]),
    ].some((c) => tieneCodigo(normal, c)) ||
    sinTrenes.some((n, i) => n.trenes.some((tren) => nombraAAlguienPorSuTren(normal, tren, nombres[i] ?? ""))) ||
    [legajo, ...nombres.flatMap(codigosDelNombre)].some((l) => tieneLegajoNombrado(normal, l)) ||
    (contacto.match(/[^\s/;,()<>]+@[^\s/;,()<>]+/g) ?? []).some((correo) => normal.includes(correo)) ||
    formasDe(persona.domicilio ?? "").some((domicilio) => tieneDomicilio(normal, domicilio))
  );
}
