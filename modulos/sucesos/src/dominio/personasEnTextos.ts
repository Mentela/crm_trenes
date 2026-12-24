// Los datos de las personas de un suceso dentro de un texto libre ya cargado (T1-72; Ley 25.326, arts. 4 y 10; SO-001
// IV.3.1.4): las causas y las medidas del registro semestral. A diferencia de una comunicación, que redacta alguien a quien
// se le puede pedir que la corrija, acá la búsqueda es el único filtro automático antes de un documento inalterable: ante la
// duda reserva, y quien emite recibe el aviso. No reconoce un error de tipeo, un apodo, un apellido solo de dos letras o
// de la lista `NO_IDENTIFICAN`, un legajo de uno o dos dígitos sin la palabra «legajo» ni a quien no está cargado en el
// suceso.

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

const normalizado = (texto: string) =>
  texto
    .normalize("NFD")
    .replace(/[\p{Diacritic}'’]/gu, "")
    .toLocaleLowerCase("es");

const palabrasQueIdentifican = (normal: string) =>
  (normal.match(/\p{L}+/gu) ?? []).filter((p) => p.length >= 3 && !NO_IDENTIFICAN.has(p));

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

/** Un documento, un legajo o un contacto: sin puntuación, con o sin las letras que lo acompañan («L-1234», «DNI 30…»). */
function tieneCodigo(normal: string, codigo: string): boolean {
  const numeros = codigo
    .split(/[/;]|\p{L}+/u)
    .map((n) => n.replace(/\D/g, "").replace(/^0+/, ""))
    .filter((n) => n.length >= 4);
  if (numeros.some((n) => tieneNumero(normal, n))) return true;
  const junto = [...codigo.replace(/[^\p{L}\p{N}]/gu, "")];
  if (junto.length < 3 || !/\d/.test(codigo)) return false;
  if (junto.every((c) => /\d/.test(c))) return tieneNumero(normal, junto.join(""));
  // Con letras que no son una palabra («L 123») también vale un espacio; «a 123» no nombra al «A-123».
  const entre = /[aeiouy]/.test(codigo) ? "[^\\p{L}\\p{N}\\s]*" : "[^\\p{L}\\p{N}]*";
  return new RegExp(`(?<![\\p{L}\\p{N}])${junto.join(entre)}(?![\\p{L}\\p{N}])`, "u").test(normal);
}

/**
 * Un legajo de menos de cuatro dígitos es también una cantidad cualquiera: se reconoce solo detrás de la palabra
 * «legajo», con su «n.º», sus letras o ceros delante, o dentro de una lista («legajos 12, 7 y 45»).
 */
function tieneLegajoCorto(normal: string, legajo: string): boolean {
  const letras = "(?:\\p{L}{1,3}[^\\p{L}\\p{N}]*)?";
  const anteriores = `(?:${letras}\\d+(?:\\s*[,;/]\\s*|\\s+[yeo]\\s+))*`;
  return (legajo.match(/\d+/g) ?? [])
    .map((n) => n.replace(/^0+(?=\d)/, ""))
    .filter((n) => n.length < 4)
    .some((n) =>
      new RegExp(
        `(?<!\\p{L})(?:legajos?|legs?)(?!\\p{L})[^\\p{L}\\p{N}]*(?:(?:n|nº|no|nro|num|numero)(?!\\p{L})[^\\p{L}\\p{N}]*º?[^\\p{L}\\p{N}]*)?` +
          `${anteriores}${letras}0*${n}(?!\\d|[.,]\\d)`,
        "u",
      ).test(normal),
    );
}

/** De un CUIL (once dígitos), el documento; de un teléfono con característica, el final, que es como se lo escribe. */
const partesDelDocumento = (documento: string) => {
  const digitos = documento.replace(/\D/g, "");
  return digitos.length === 11 ? [documento, digitos.slice(2, 10)] : [documento];
};
const partesDelContacto = (contacto: string) => [
  contacto,
  ...contacto
    .split(/[/;]|\p{L}+/u)
    .map((n) => n.replace(/\D/g, ""))
    .filter((n) => n.length >= 10)
    .map((n) => n.slice(-DIGITOS_DE_UN_NUMERO_LARGO)),
];

/** La calle y la altura, sin el piso ni la localidad: con todas en el texto, es ese domicilio («San Martín al 742»). */
function tieneDomicilio(normal: string, domicilio: string): boolean {
  const partes: string[] = [];
  for (const parte of domicilio.match(/\p{L}+|\d+/gu) ?? []) {
    const esNumero = /^\d/.test(parte);
    if (!esNumero && palabrasQueIdentifican(parte).length === 0) continue;
    partes.push(parte);
    if (esNumero && partes.length >= 2) break;
  }
  if (partes.length < 2) return false;
  return partes.every((p) => (/^\d/.test(p) ? tieneNumero(normal, p) : tienePalabra(normal, p)));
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
  const normal = publicos.reduce(
    (t, p) => t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapado(normalizado(p))}(?![\\p{L}\\p{N}])`, "gu"), " x "),
    normalizado(texto),
  );
  return personas.some((p) => {
    const [nombre, documento, legajo, contacto, domicilio] = [
      p.nombre,
      p.documento,
      p.legajo,
      p.contacto,
      p.domicilio,
    ].map((dato) => normalizado(dato ?? "")) as [string, string, string, string, string];
    return (
      contieneDatosReservadosEnLaComunicacion(
        texto,
        [p.nombre, p.documento, p.legajo, p.contacto, p.domicilio].map((dato) => dato ?? null),
        publicos,
      ) ||
      palabrasQueIdentifican(nombre).some((palabra) => tienePalabra(normal, palabra)) ||
      [...partesDelDocumento(documento), legajo, ...partesDelContacto(contacto)].some((c) => tieneCodigo(normal, c)) ||
      tieneLegajoCorto(normal, legajo) ||
      (contacto.match(/[^\s/;,()<>]+@[^\s/;,()<>]+/g) ?? []).some((correo) => normal.includes(correo)) ||
      tieneDomicilio(normal, domicilio)
    );
  });
}
