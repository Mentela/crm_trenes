// Lógica pura de la app de campo de la línea de base (REQ-AMB-001 y REQ-AMB-002; contrato 19.4.1 a 19.4.3; circular
// 5, consulta 68): valida los formularios de punto y pasivo, arma cada foto con la hora y la posición de su captura y
// arma el alta que la cola sin conexión de @crm/ui guarda y envía. La hora y la posición salen del EXIF del archivo o
// del dispositivo en el momento de adjuntar la foto, nunca del envío: el cuerpo queda fijado al capturar, y la cola lo
// manda tal cual aunque salga días después. Las reglas de fondo (la TdP, la red) las vuelve a aplicar la API.
import { type AlcancePermitido, type DescriptorDeEscritura, type EntradaDeCola, LINEAS, type Linea } from "@crm/ui";
import { type Captura, type ErrorDeCampo, resolverCaptura } from "../dominio/captura.ts";
import { TIPOS_DE_PASIVO, type TipoDePasivo } from "../dominio/catalogos.ts";
import { type DatosExif, leerExif, type PosicionWgs84 } from "../dominio/exif.ts";
import { EXTENSION_ESTIMADA, faltaDeNumero, KM, type ReglaDeNumero } from "../dominio/numeros.ts";

/** Dónde atiende la API la línea de base (`apps/api` monta el módulo bajo `/ambiente`; la web, bajo `/api`). */
export const RUTA_DE_PUNTOS = "/api/ambiente/linea-de-base/puntos";
export const RUTA_DE_PASIVOS = "/api/ambiente/linea-de-base/pasivos";

/** Los mismos topes que la API (dominio/lineaDeBase.ts): JPEG o PNG, hasta 20 por registro. */
export const TIPOS_DE_FOTO = ["image/jpeg", "image/png"] as const;
export const MAXIMO_DE_FOTOS = 20;
const LARGO_MAXIMO_DE_DESCRIPCION = 4000;

export const NOMBRE_DE_TIPO_DE_PASIVO: Record<TipoDePasivo, string> = {
  basural: "Basural",
  rezago_de_infraestructura: "Rezago de infraestructura",
  derrame: "Derrame",
  otro: "Otro",
};

export type Posicion = PosicionWgs84;

/** Una foto lista para enviar: el contenido en base64, el EXIF leído y lo que dio el dispositivo al adjuntarla. */
export type FotoCapturada = {
  id: string;
  nombre: string;
  tipo: string;
  tamano: number;
  contenido: string;
  archivo: DatosExif;
  dispositivo: { tomadaEn: string; posicion?: Posicion };
};

export type Ubicacion = { linea: string; ramal: string; relevadoEl: string };
export type FormularioDePunto = Ubicacion & { km: string; descripcion: string };
export type FormularioDePasivo = Ubicacion & {
  kmInicio: string;
  kmFin: string;
  tipo: string;
  descripcion: string;
  extensionEstimadaM: string;
};

/** Faltas por campo, con el mensaje que dice cómo corregirlo. */
export type Faltas = Partial<Record<string, string>>;

const CODIGO = /^[a-z0-9][a-z0-9-]*$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const DESFASE_ARGENTINA_MS = 3 * 60 * 60 * 1000;

const conPuntoDecimal = (texto: string) => texto.trim().replace(",", ".");

/** Número escrito en el teléfono: con coma o punto decimal. `NaN` si no es un número. */
export function leerNumero(texto: string): number {
  const limpio = conPuntoDecimal(texto);
  return limpio === "" ? Number.NaN : Number(limpio);
}

/** Un número como se escribe en el formulario: «12,345», sin redondearlo. */
const escribirNumero = (n: unknown) => (typeof n === "number" ? String(n).replace(".", ",") : "");

/** Km con coma decimal y resolución de 1 m: «12,400». */
export const formatearKm = (km: number) => km.toFixed(3).replace(".", ",");

/** La fecha civil argentina (UTC−3) de un instante, como `AAAA-MM-DD`. */
export const hoyEnArgentina = (ahora: Date) =>
  new Date(ahora.getTime() - DESFASE_ARGENTINA_MS).toISOString().slice(0, 10);

/** Bytes a base64, de a tramos para no pasar el límite de argumentos con fotos grandes. */
export function aBase64(bytes: Uint8Array): string {
  let binario = "";
  const TRAMO = 0x8000;
  for (let i = 0; i < bytes.length; i += TRAMO) {
    binario += String.fromCharCode(...bytes.subarray(i, i + TRAMO));
  }
  return btoa(binario);
}

/**
 * Arma la foto al adjuntarla: lee su EXIF y fija lo del dispositivo en ese momento. La hora del dispositivo es la del
 * archivo (cuando la cámara del teléfono lo escribió) o, si el archivo no la trae, la de ahora, que es la de captura:
 * contrato 19.4.1, la fecha de la toma y no la de carga.
 */
export function fotoCapturada(
  archivo: { nombre: string; tipo: string; ultimaModificacion: number },
  bytes: Uint8Array,
  { posicion, ahora, id }: { posicion: Posicion | null; ahora: Date; id: string },
): FotoCapturada {
  const tomadaEn = new Date(archivo.ultimaModificacion > 0 ? archivo.ultimaModificacion : ahora.getTime());
  return {
    id,
    nombre: archivo.nombre,
    tipo: archivo.tipo,
    tamano: bytes.length,
    contenido: aBase64(bytes),
    archivo: archivo.tipo === "image/jpeg" ? leerExif(bytes) : {},
    dispositivo: { tomadaEn: tomadaEn.toISOString(), ...(posicion ? { posicion } : {}) },
  };
}

export type CapturaDeFoto = {
  tomadaEn: Date | null;
  origenFecha: Captura["origenFecha"] | null;
  posicion: Posicion | null;
  origenPosicion: Captura["origenPosicion"] | null;
  errores: string[];
};

const MENSAJE_DE_FALTA: Record<string, string> = {
  tomadaEn: "Sin hora de captura: ni la foto ni el teléfono la dieron.",
  posicion: "Sin posición: ni la foto ni el teléfono la dieron. Activá la ubicación.",
};

/**
 * Con qué hora y posición va a quedar la foto, con la misma regla que la API (dominio/captura.ts): primero el EXIF y,
 * para lo que no traiga, el dispositivo. Si falta alguna, la foto no puede entrar y se dice por qué.
 */
export function capturaDeFoto(foto: FotoCapturada): CapturaDeFoto {
  const { captura, errores } = resolverCaptura(foto.archivo, foto.dispositivo, "foto");
  if (captura) return { ...captura, errores: [] };
  return {
    tomadaEn: null,
    origenFecha: null,
    posicion: null,
    origenPosicion: null,
    errores: errores.map((e: ErrorDeCampo) => MENSAJE_DE_FALTA[e.campo.split(".").pop() ?? ""] ?? e.mensaje),
  };
}

const fechaValida = (texto: string) =>
  FECHA.test(texto) && new Date(`${texto}T00:00:00Z`).toISOString().slice(0, 10) === texto;

/** La misma regla que la API (dominio/numeros.ts), sobre lo que escribió la persona: nada se redondea (T1-683). */
function faltasDeNumero(texto: string, campo: string, regla: ReglaDeNumero, faltas: Faltas) {
  const falta = faltaDeNumero(conPuntoDecimal(texto), regla);
  if (falta) faltas[campo] = `${falta}.`;
}

function faltasDeUbicacion(datos: Ubicacion, faltas: Faltas) {
  if (!datos.linea) faltas.linea = "Elegí la línea.";
  else if (!CODIGO.test(datos.linea)) faltas.linea = "Código de línea de la red.";
  if (!datos.ramal.trim()) faltas.ramal = "Indicá el ramal.";
  else if (!CODIGO.test(datos.ramal.trim())) faltas.ramal = "Código del ramal en minúsculas, como c3.";
  if (!fechaValida(datos.relevadoEl)) faltas.relevadoEl = "Fecha del relevamiento.";
}

function faltasDeFotos(fotos: readonly FotoCapturada[], faltas: Faltas) {
  if (fotos.length === 0) {
    faltas.fotos = "Sumá al menos una foto: sin foto no entra a la línea de base.";
    return;
  }
  if (fotos.length > MAXIMO_DE_FOTOS) {
    faltas.fotos = `Hasta ${MAXIMO_DE_FOTOS} fotos por registro.`;
    return;
  }
  for (const foto of fotos) {
    if (!(TIPOS_DE_FOTO as readonly string[]).includes(foto.tipo)) {
      faltas.fotos = `${foto.nombre}: tiene que ser una foto JPEG o PNG.`;
      return;
    }
    const [error] = capturaDeFoto(foto).errores;
    if (error) {
      faltas.fotos = `${foto.nombre}: ${error}`;
      return;
    }
  }
}

function faltasDeDescripcion(texto: string, obligatoria: string | null, faltas: Faltas) {
  if (obligatoria && texto.trim() === "") faltas.descripcion = obligatoria;
  else if (texto.trim().length > LARGO_MAXIMO_DE_DESCRIPCION) {
    faltas.descripcion = `Hasta ${LARGO_MAXIMO_DE_DESCRIPCION} caracteres.`;
  }
}

/** Faltas del formulario de un punto (REQ-AMB-001): ubicación, km, descripción y al menos una foto con su captura. */
export function validarPunto(datos: FormularioDePunto, fotos: readonly FotoCapturada[]): Faltas {
  const faltas: Faltas = {};
  faltasDeUbicacion(datos, faltas);
  faltasDeNumero(datos.km, "km", KM, faltas);
  faltasDeDescripcion(datos.descripcion, "Describí el estado relevado.", faltas);
  faltasDeFotos(fotos, faltas);
  return faltas;
}

/** Faltas del formulario de un pasivo (REQ-AMB-002): tipo del catálogo, «otro» con descripción, km y extensión. */
export function validarPasivo(datos: FormularioDePasivo, fotos: readonly FotoCapturada[]): Faltas {
  const faltas: Faltas = {};
  faltasDeUbicacion(datos, faltas);
  if (!(TIPOS_DE_PASIVO as readonly string[]).includes(datos.tipo)) faltas.tipo = "Elegí el tipo de pasivo.";
  faltasDeDescripcion(
    datos.descripcion,
    datos.tipo === "otro" ? "Con el tipo «Otro», describí el pasivo." : null,
    faltas,
  );
  faltasDeNumero(datos.extensionEstimadaM, "extensionEstimadaM", EXTENSION_ESTIMADA, faltas);
  faltasDeNumero(datos.kmInicio, "kmInicio", KM, faltas);
  faltasDeNumero(datos.kmFin, "kmFin", KM, faltas);
  faltasDeFotos(fotos, faltas);
  return faltas;
}

const fotosDelCuerpo = (fotos: readonly FotoCapturada[]) =>
  fotos.map((f) => ({ tipo: f.tipo, contenido: f.contenido, dispositivo: f.dispositivo }));

/** El alta del punto como la guarda la cola: encolable (no tiene datos reservados) y con las fotos ya fijadas. */
export function escrituraDePunto(datos: FormularioDePunto, fotos: readonly FotoCapturada[]): DescriptorDeEscritura {
  const km = leerNumero(datos.km);
  const ramal = datos.ramal.trim();
  return {
    ruta: RUTA_DE_PUNTOS,
    metodo: "POST",
    sinConexion: true,
    descripcion: `Punto en el ramal ${ramal}, km ${formatearKm(km)}`,
    cuerpo: {
      linea: datos.linea,
      ramal,
      km,
      descripcion: datos.descripcion.trim(),
      relevadoEl: datos.relevadoEl,
      fotos: fotosDelCuerpo(fotos),
    },
  };
}

/** El alta del pasivo como la guarda la cola. */
export function escrituraDePasivo(datos: FormularioDePasivo, fotos: readonly FotoCapturada[]): DescriptorDeEscritura {
  const kmInicio = leerNumero(datos.kmInicio);
  const kmFin = leerNumero(datos.kmFin);
  const ramal = datos.ramal.trim();
  const tipo = NOMBRE_DE_TIPO_DE_PASIVO[datos.tipo as TipoDePasivo]?.toLowerCase() ?? datos.tipo;
  return {
    ruta: RUTA_DE_PASIVOS,
    metodo: "POST",
    sinConexion: true,
    descripcion: `Pasivo (${tipo}) en el ramal ${ramal}, km ${formatearKm(kmInicio)} a ${formatearKm(kmFin)}`,
    cuerpo: {
      linea: datos.linea,
      ramal,
      kmInicio,
      kmFin,
      tipo: datos.tipo,
      descripcion: datos.descripcion.trim() || null,
      extensionEstimadaM: leerNumero(datos.extensionEstimadaM),
      relevadoEl: datos.relevadoEl,
      fotos: fotosDelCuerpo(fotos),
    },
  };
}

/** De lo que el usuario tiene en la cola, las altas de la línea de base (pendientes o rechazadas), en orden. */
export const entradasDeLaLineaDeBase = (entradas: readonly EntradaDeCola[]) =>
  entradas.filter((e) => e.ruta === RUTA_DE_PUNTOS || e.ruta === RUTA_DE_PASIVOS);

/**
 * Lo que decía un alta rechazada, para volver a abrirla en el formulario con sus fotos y corregirla (T1-683). Las fotos son
 * las mismas, con la hora y la posición que quedaron fijadas al sacarlas (contrato 19.4.1): sacarlas de nuevo cambiaría la
 * fecha, y después de la TdP ya no valdrían.
 */
export function formularioDeEntrada(entrada: EntradaDeCola): {
  datos: Partial<FormularioDePunto & FormularioDePasivo>;
  fotos: FotoCapturada[];
} {
  const cuerpo = JSON.parse(entrada.cuerpo ?? "{}") as Record<string, unknown> & {
    fotos?: Pick<FotoCapturada, "tipo" | "contenido" | "dispositivo">[];
  };
  const texto = (campo: string) => (typeof cuerpo[campo] === "string" ? (cuerpo[campo] as string) : "");
  const numero = (campo: string) => escribirNumero(cuerpo[campo]);
  return {
    datos: {
      linea: texto("linea"),
      ramal: texto("ramal"),
      relevadoEl: texto("relevadoEl"),
      descripcion: texto("descripcion"),
      ...(entrada.ruta === RUTA_DE_PUNTOS
        ? { km: numero("km") }
        : {
            tipo: texto("tipo"),
            kmInicio: numero("kmInicio"),
            kmFin: numero("kmFin"),
            extensionEstimadaM: numero("extensionEstimadaM"),
          }),
    },
    fotos: (cuerpo.fotos ?? []).map(({ tipo, contenido, dispositivo }, i) => {
      const bytes = Uint8Array.from(atob(contenido), (c) => c.charCodeAt(0));
      return {
        id: `${entrada.clave}-${i}`,
        nombre: `Foto guardada ${i + 1}`,
        tipo,
        tamano: bytes.length,
        contenido,
        archivo: tipo === "image/jpeg" ? leerExif(bytes) : {},
        dispositivo,
      };
    }),
  };
}

const NOMBRE_DE_CAMPO: Record<string, string> = {
  extensionEstimadaM: "Extensión estimada",
  kmInicio: "Km de inicio",
  kmFin: "Km de fin",
  relevadoEl: "Relevado el",
};

/** El motivo de un rechazo guardado en la cola, con los campos como se llaman en el formulario. */
export const motivoLegible = (mensaje: string) =>
  mensaje.replace(
    /(^|; )(\w+)(?=: )/g,
    (todo, antes, campo) => antes + (NOMBRE_DE_CAMPO[campo] ?? todo.slice(antes.length)),
  );

/**
 * Las líneas y los ramales que el formulario ofrece: los del login. Con todos los ramales, el ramal se escribe (la
 * red todavía no publica su listado); la API rechaza igual lo que quede fuera del alcance (contrato 7.2.10.2).
 */
export function ubicacionesPermitidas({ lineas, ramales }: AlcancePermitido): {
  lineas: readonly Linea[];
  ramales: readonly string[] | null;
} {
  return {
    lineas: typeof lineas === "string" ? LINEAS : LINEAS.filter((l) => lineas.includes(l.id)),
    ramales: typeof ramales === "string" ? null : ramales,
  };
}

/**
 * Los datos como se ven con las líneas y los ramales que la persona tiene ahora (contrato 7.2.10.2): lo que ya no está en
 * su alcance queda sin elegir, con el motivo. Un `select` cuyo valor no está entre sus opciones muestra otra, y se mandaría
 * una ubicación distinta de la que se lee (T1-683). De un rechazado no se sabe si el envío original llegó a guardarse y se
 * perdió la respuesta: por eso no se invita a cambiar la ubicación sin más, que lo cargaría dos veces.
 */
export function segunElAlcance<T extends Ubicacion>(
  datos: T,
  { lineas, ramales }: ReturnType<typeof ubicacionesPermitidas>,
  { corrigiendo }: { corrigiendo: boolean },
): { datos: T; faltas: Faltas } {
  const salida = (otra: string, que: string, la: string) =>
    corrigiendo
      ? `Puede que ya se haya guardado: elegí ${otra} ${que} solo si ${la} que cargaste estaba mal; si no, descartá este registro.`
      : `Elegí ${otra}.`;
  const vigentes = { ...datos };
  const faltas: Faltas = {};
  if (datos.linea && !lineas.some((l) => l.id === datos.linea)) {
    const nombre = LINEAS.find((l) => l.id === datos.linea)?.nombre ?? datos.linea;
    vigentes.linea = "";
    faltas.linea = `Ya no tenés asignada la línea ${nombre}. ${salida("otra", "línea", "la")}`;
  }
  if (datos.ramal && ramales && !ramales.includes(datos.ramal)) {
    vigentes.ramal = "";
    faltas.ramal = `Ya no tenés asignado el ramal ${datos.ramal}. ${salida("otro", "ramal", "el")}`;
  }
  return { datos: vigentes, faltas };
}

/** `AAAA-MM-DD` como `dd/mm/aaaa`. */
export function fechaCorta(fecha: string): string {
  const [anio, mes, dia] = fecha.slice(0, 10).split("-");
  return `${dia}/${mes}/${anio}`;
}

/** Los campos del formulario: lo que la API nombra como `fotos[0].tomadaEn` cae en `fotos`. */
const CAMPOS_DEL_FORMULARIO = new Set([
  "linea",
  "ramal",
  "relevadoEl",
  "km",
  "kmInicio",
  "kmFin",
  "tipo",
  "descripcion",
  "extensionEstimadaM",
  "fotos",
]);

/**
 * Las faltas de un 4xx de la API (problem+json con `errores`) puestas junto a cada campo, para corregir sin perder lo
 * escrito. Lo que no es de un campo del formulario va al mensaje general.
 */
export function faltasDeProblema(problema: {
  detail?: string;
  title?: string;
  errores?: readonly { campo: string; mensaje: string }[];
}): { faltas: Faltas; mensaje: string } {
  const faltas: Faltas = {};
  const sueltas: string[] = [];
  for (const { campo, mensaje } of problema.errores ?? []) {
    const raiz = campo.split(/[.[]/)[0] ?? campo;
    if (!CAMPOS_DEL_FORMULARIO.has(raiz)) sueltas.push(mensaje);
    else faltas[raiz] ??= raiz === campo ? mensaje : `${campo}: ${mensaje}`;
  }
  const mensaje = [problema.title ?? problema.detail ?? "La API rechazó el registro.", ...sueltas].join(" ");
  return { faltas, mensaje };
}
