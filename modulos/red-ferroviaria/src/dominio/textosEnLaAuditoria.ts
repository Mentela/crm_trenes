// Textos que la auditoría no copia (T1-500; REQ-PLA-003; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6; ADR 0015;
// `plan/decisiones.md`, 2026-12-25). La cadena no se corrige ni se borra y sale entera en la exportación final: un nombre
// copiado ahí queda para siempre. De cada registro auditado, los textos de `RESERVADOS_EN_LA_AUDITORIA` van como
// «[reservado]», y el valor está en `red_ferroviaria.textos_de_la_auditoria` con el id que lleva el registro.
//
// Va a la tabla lo que nombra a una persona o puede nombrarla (ante la duda, a la tabla). Quedan en claro las referencias,
// los fundamentos, los motivos y las observaciones técnicas, con una ayuda en el campo que pide no escribir datos de
// personas (`AYUDA_SIN_PERSONAS`), y el nombre y el cargo de quien da una conformidad: es la prueba de quién la dio. Es la
// misma regla que en bienes (T1-499); un módulo no importa el dominio de otro.
import type { ErrorDeCampo } from "./vigencia.ts";

/** Lo que va en la auditoría en lugar de un texto reservado. */
export const MARCA_DE_RESERVADO = "[reservado]";

/** Lo que se reserva de cada registro auditado: un campo suyo o el de cada elemento de una de sus listas. */
export const RESERVADOS_EN_LA_AUDITORIA = {
  // REQ-RED-018: quien inspeccionó la obra de arte.
  calificacion: ["inspector"],
  // REQ-RED-012: el titular puede ser una persona, y la descripción nombrarla.
  desvio: ["titular", "descripcion"],
  // REQ-RED-014: la carátula de un expediente nombra a las partes.
  accionLegal: ["tipo", "constancia"],
  // REQ-RED-015: la constancia de una señal colocada remite a un papel, y quien la escribe puede nombrar a quien lo firmó.
  senalColocada: ["constancia"],
  // REQ-RED-023: el nombre del archivo de cada foto del relevamiento.
  discrepancia: ["fuente.fotos[].nombre"],
  // REQ-RED-010: quien decide la velocidad máxima y la carga por eje.
  cambioDelRtv: ["rtv.nombre", "rtv.cargo"],
  // REQ-RED-010: el contacto de una precaución puede ser el nombre de quien está en la vía.
  precaucion: ["contacto"],
  // REQ-RED-004: el nombre del archivo lo escribe quien importa.
  importacion: ["archivo"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

export type RegistroAuditado = keyof typeof RESERVADOS_EN_LA_AUDITORIA;

/** Un texto reservado: qué dato es (`fuente.fotos[].nombre`), dónde estaba (`fuente.fotos[0].nombre`) y qué decía. */
export type TextoReservado = { campo: string; ruta: string; texto: string };

type Objeto = Record<string, unknown>;

/**
 * El cambio como sale en un evento (T1-422; Ley 25.326): su fundamento es un texto libre y puede traer datos de personas.
 * Queda en el módulo y en la auditoría; el evento dice que lo hay.
 */
export const cambioSinFundamento = <C extends { fundamento: string | null }>(cambio: C): C => ({
  ...cambio,
  fundamento: cambio.fundamento === null ? null : MARCA_DE_RESERVADO,
});

/** `registro` con sus textos reservados como «[reservado]» (un `null` sigue `null`), y los textos que tenía. */
export function sinTextosReservados(
  de: RegistroAuditado,
  registro: object,
): { auditado: Objeto; textos: TextoReservado[] } {
  const textos: TextoReservado[] = [];
  const tapar = (valor: unknown, pasos: readonly string[], campo: string, ruta: string): unknown => {
    const [paso, ...resto] = pasos;
    if (paso === undefined) {
      if (typeof valor !== "string") return valor;
      textos.push({ campo, ruta, texto: valor });
      return MARCA_DE_RESERVADO;
    }
    if (typeof valor !== "object" || valor === null) return valor;
    const clave = paso.replace("[]", "");
    const suyo = (valor as Objeto)[clave];
    if (suyo === undefined) return valor;
    const aca = ruta === "" ? clave : `${ruta}.${clave}`;
    const tapado = paso.endsWith("[]")
      ? (suyo as unknown[]).map((elemento, i) => tapar(elemento, resto, campo, `${aca}[${i}]`))
      : tapar(suyo, resto, campo, aca);
    return { ...valor, [clave]: tapado };
  };
  let auditado = { ...registro } as Objeto;
  for (const campo of RESERVADOS_EN_LA_AUDITORIA[de]) auditado = tapar(auditado, campo.split("."), campo, "") as Objeto;
  return { auditado, textos };
}

/**
 * Lo cargado de un listado, sin el nombre del archivo del que salió, a cualquier profundidad: el registro ya dice la página
 * y la fila, y el nombre está en la importación, que no cambia. No hace falta guardarlo otra vez.
 */
export function sinNombreDeArchivo<T>(valor: T): T;
export function sinNombreDeArchivo(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map((suyo) => sinNombreDeArchivo(suyo));
  if (typeof valor !== "object" || valor === null || valor instanceof Date) return valor;
  return Object.fromEntries(
    Object.entries(valor).map(([clave, suyo]) => [
      clave,
      clave === "archivo" && typeof suyo === "string" ? MARCA_DE_RESERVADO : sinNombreDeArchivo(suyo),
    ]),
  );
}

/** La ayuda de los campos que quedan en claro en la auditoría. */
export const AYUDA_SIN_PERSONAS = "No escribas nombres ni datos de personas: queda en la auditoría, que no se corrige";

/** La ayuda del nombre y del cargo de quien da una conformidad: van en claro, así que solo eso. */
export const AYUDA_SOLO_EL_NOMBRE = "Solo el nombre, sin documento, teléfono, correo ni domicilio";
export const AYUDA_SOLO_EL_CARGO =
  "Sin documento, CUIT (tampoco el de la empresa), teléfono, correo ni domicilio. El papel que lo autoriza se cita como " +
  "«instrumento 2027/12345»";

/** Entre la palabra y la cifra: signos y, si está, «N.º», «N°», «nro.», «No.» o «número» («º» llega como «o»). */
const HASTA_LA_CIFRA = String.raw`\W{0,6}(?:n(?:[úu]m(?:eros?)?|ros?|\.?os?)?\W{0,6})?`;
/** Un documento, un CUIL o un teléfono anunciado, con cualquier cifra detrás. */
const DATO_ANUNCIADO = new RegExp(
  String.raw`(?<!\p{L})(?:d\.?\s?n\.?\s?i\.?s?|c\.?\s?u\.?\s?i\.?\s?[lt]s?|tel(?:[ée]fono)?s?|cel(?:ular(?:es)?)?)` +
    String.raw`${HASTA_LA_CIFRA}\d`,
  "iu",
);
/**
 * Documento, pasaporte (con hasta tres letras delante del número), libreta cívica o de enrolamiento: palabras que un cargo
 * puede llevar por otra cosa («documento 12/2027»), así que piden seis cifras, con cualquier separador
 * entre ellas que no sea una letra ni la barra.
 */
const DOCUMENTO_ANUNCIADO = new RegExp(
  String.raw`(?<!\p{L})(?:(?:doc(?:umentos?(?:\s(?:nacional\s)?de\sidentidad)?)?|l\.?\s?[ec]|` +
    String.raw`libreta\s(?:c[íi]vica|de\senrolamiento))${HASTA_LA_CIFRA}|` +
    String.raw`pasaportes?${HASTA_LA_CIFRA}(?:[a-z]{1,3}\W{0,2})?)\d(?:[^\p{L}\p{N}/]{0,3}\d){5}`,
  "iu",
);
/** NFKC: junta la letra con su tilde, y vuelve comunes «º», «№» y las cifras de ancho completo. */
const comun = (texto: string) => texto.normalize("NFKC");

/** Seis cifras o más, con lo que sea en el medio: ningún nombre las lleva. */
const llevaUnNumeroLargo = (nombre: string) => (comun(nombre).match(/\p{Nd}/gu)?.length ?? 0) >= 6;

const llevaUnDato = (texto: string) => {
  const t = comun(texto);
  return t.includes("@") || DATO_ANUNCIADO.test(t) || DOCUMENTO_ANUNCIADO.test(t);
};

/**
 * Las faltas del nombre y el cargo de quien da una conformidad si llevan un documento, un teléfono o un
 * correo: los dos quedan en claro en la auditoría (Ley 25.326). El cargo sí puede citar un número largo (el del poder).
 *
 * Es una red para el error común, no una garantía: un número sin anunciar en el cargo, o anunciado de otra forma, pasa. Y
 * rechaza algún cargo válido («Firmante según documento N.º 2027-12345»): no se afloja, porque dejaría pasar documentos de
 * verdad; el mensaje dice cómo escribirlo.
 */
export function faltasDeLaPersona(
  { nombre, cargo }: { nombre: string | null; cargo: string | null },
  campos: { nombre: string; cargo: string },
): ErrorDeCampo[] {
  return [
    ...(nombre !== null && (llevaUnDato(nombre) || llevaUnNumeroLargo(nombre))
      ? [{ campo: campos.nombre, mensaje: AYUDA_SOLO_EL_NOMBRE }]
      : []),
    ...(cargo !== null && llevaUnDato(cargo) ? [{ campo: campos.cargo, mensaje: AYUDA_SOLO_EL_CARGO }] : []),
  ];
}
