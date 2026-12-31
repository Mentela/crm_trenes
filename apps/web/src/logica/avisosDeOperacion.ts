// Los avisos para quien opera el sistema, en palabras (ADR 0024; T1-572). La API manda códigos (T1-571,
// apps/api/src/avisosDeOperacion.ts) y acá se dice qué quieren decir. Uno que la pantalla no conoce se muestra igual,
// con su código: un aviso nunca se esconde.
import { fechaHoraOficialCorta, ZONA_OFICIAL } from "@crm/ui";
import { ErrorConCodigo, esRolNoHabilitado } from "./errores.ts";

/** ADR 0024, punto 6: los motivos de una persona son dos, sin texto libre. */
export const MOTIVOS_DE_CIERRE = {
  "carpeta-borrada-a-mano": "Se borró la carpeta",
  "volumen-destruido": "Se destruyó el disco",
} as const;
export type MotivoDeCierre = keyof typeof MOTIVOS_DE_CIERRE;

export type AvisoDeOperacion = {
  id: string;
  tipo: string;
  maquina: string;
  /** Distingue dos máquinas con el mismo nombre. */
  disco: string;
  ruta: string;
  codigo: string;
  desde: string;
  ultimaRevision: string;
  resueltoEn: string | null;
  resolucion: string | null;
  cerradoPor: string | null;
};

export type PaginaDeAvisos = { avisos: AvisoDeOperacion[]; siguiente: string | null; consultadoEn: string };

/** Un aviso con la hora de la API en que se leyó: cada página trae la suya. */
export type AvisoLeido = AvisoDeOperacion & { consultadoEn: string };

/**
 * Los avisos de todas las páginas, sin repetir. Uno que se resuelve entre una página y otra viene dos veces, abierto y
 * resuelto: vale la última.
 */
export function unirPaginas(paginas: readonly PaginaDeAvisos[]): AvisoLeido[] {
  const porId = new Map<string, AvisoLeido>();
  for (const { avisos, consultadoEn } of paginas) {
    for (const aviso of avisos) {
      porId.delete(aviso.id);
      porId.set(aviso.id, { ...aviso, consultadoEn });
    }
  }
  return [...porId.values()];
}

const UNA_HORA = 3_600_000;

/**
 * ADR 0024, consecuencias: si la última revisión de uno abierto pasó hace más de una hora, ese worker puede estar
 * apagado. Se compara con la hora de la API y no con la del navegador, que puede estar mal.
 */
export const sinRevisarHaceMasDeUnaHora = ({ resueltoEn, ultimaRevision, consultadoEn }: AvisoLeido): boolean =>
  resueltoEn === null && Date.parse(consultadoEn) - Date.parse(ultimaRevision) > UNA_HORA;

/** Qué dice la confirmación del cierre a mano: depende de qué es la carpeta del aviso. */
type Cierre = {
  /** Qué hacer antes de cerrarlo si la máquina anda. No promete que se cierre solo: puede no pasar nunca (T1-427). */
  siSigueAndando: string;
  /** Qué borrar en una dada de baja: lo que se resalta y cómo sigue. */
  queBorrar: { resaltado: string; sigue: string };
  motivos: Readonly<Record<MotivoDeCierre, string>>;
};
type Explicacion = { titulo: string; texto: string; cierre: Cierre };

const TIPOS: Readonly<Record<string, Explicacion>> = {
  "resto-de-exportacion-sin-borrar": {
    titulo: "Quedó una carpeta de exportación sin borrar",
    texto:
      "Una exportación se cortó y el sistema no pudo borrar lo que dejó en el disco. La carpeta puede tener datos " +
      "personales sin cifrar.",
    cierre: {
      siSigueAndando:
        "primero borrá la carpeta y esperá una hora, hasta la próxima revisión. Si después el aviso sigue abierto, cerralo " +
        "a mano.",
      queBorrar: {
        resaltado: "La carpeta se tiene que borrar",
        sigue:
          ": no alcanza con cambiarle el nombre ni con moverla, porque los datos personales seguirían en el disco y el " +
          "sistema dejaría de buscarlos.",
      },
      motivos: MOTIVOS_DE_CIERRE,
    },
  },
  "carpeta-de-exportacion-ilegible": {
    titulo: "No se pudo revisar la carpeta de exportaciones",
    texto:
      "El sistema no pudo leer la carpeta donde arma las exportaciones, así que no sabe si quedó algo sin borrar. " +
      "Puede haber datos personales sin cifrar.",
    // Esta carpeta no es un resto: es donde el worker arma las exportaciones, y puede ser la temporal de toda la máquina.
    // Borrada, no sale ninguna exportación y el aviso no se cierra solo, porque para eso hay que poder leerla. El worker
    // borra un resto entre las 6 y las 7 h (apps/worker/src/exportacion/restos.ts): antes, puede estar en uso.
    cierre: {
      siSigueAndando:
        "no borres la carpeta: ahí se arman las exportaciones. Devolvele al sistema el permiso o el acceso para leerla y " +
        "esperá una hora, hasta la próxima revisión. Si después el aviso sigue abierto, cerralo a mano cuando no quede " +
        "adentro ninguna «crm-exportacion-»: una de menos de 7 horas puede ser de una exportación en curso, y esa no se borra.",
      queBorrar: {
        resaltado: "No borres la carpeta entera",
        sigue:
          ": puede ser la temporal de toda la máquina. Hay que borrar, de las carpetas que tiene adentro, las que " +
          "empiezan con «crm-exportacion-»; no alcanza con cambiarles el nombre ni con moverlas, porque los datos " +
          "personales seguirían en el disco y el sistema dejaría de buscarlos.",
      },
      motivos: {
        ...MOTIVOS_DE_CIERRE,
        "carpeta-borrada-a-mano": "No queda adentro ninguna carpeta «crm-exportacion-»",
      },
    },
  },
};

const desconocido = (tipo: string): Explicacion => ({
  titulo: "Hay un problema en una máquina",
  texto: `La pantalla todavía no sabe explicar este aviso: ${tipo}.`,
  cierre: {
    siSigueAndando:
      "primero hay que resolver el problema ahí y esperar una hora, hasta la próxima revisión. Si después el aviso sigue " +
      "abierto, se cierra a mano.",
    queBorrar: {
      resaltado: "No borres nada todavía",
      sigue: ": la pantalla no sabe explicar este aviso. Primero preguntale a quien administra la máquina.",
    },
    motivos: MOTIVOS_DE_CIERRE,
  },
});

export const explicarTipo = (tipo: string): Explicacion =>
  Object.hasOwn(TIPOS, tipo) ? (TIPOS[tipo] as Explicacion) : desconocido(tipo);

const CAUSAS: Readonly<Record<string, string>> = {
  EACCES: "El sistema no tiene permiso sobre la carpeta",
  EPERM: "La máquina no le permite hacerlo al sistema",
  EBUSY: "Otro programa está usando la carpeta",
  ENOTEMPTY: "La carpeta no quedó vacía al borrarla",
  EROFS: "El disco es de solo lectura",
  EIO: "El disco falla al leer o escribir",
  ENOENT: "La carpeta no existe",
  ENOTDIR: "En ese lugar no hay una carpeta",
  ESTALE: "Se perdió la conexión con el disco de red",
  EMFILE: "El sistema tenía demasiados archivos abiertos",
  ENOSPC: "El disco está lleno",
};

export const explicarCausa = (codigo: string): string =>
  Object.hasOwn(CAUSAS, codigo) ? (CAUSAS[codigo] as string) : "La máquina no dio una causa conocida";

/** Un código que se puede buscar o pasarle a quien administra la máquina; `SIN_CODIGO` no dice nada. */
export const codigoParaMostrar = (codigo: string): string | null => (codigo === "SIN_CODIGO" ? null : codigo);

/** El mismo motivo se dice distinto según el tipo de aviso. */
export function explicarResolucion(resolucion: string | null, tipo = ""): string {
  if (resolucion === "ya-no-esta") return "El sistema volvió a revisar y el problema ya no está";
  if (resolucion !== null && Object.hasOwn(MOTIVOS_DE_CIERRE, resolucion)) {
    return explicarTipo(tipo).cierre.motivos[resolucion as MotivoDeCierre];
  }
  return resolucion ?? "Sin dato";
}

const PERSONA = "usuario:";

/** Quién lo cerró. De una persona el sistema guarda el usuario y no el nombre. */
export function explicarCierre(cerradoPor: string | null, usuario: string): string {
  if (cerradoPor === null) return "Sin dato";
  if (cerradoPor === "sistema:operacion") return "El sistema, solo";
  if (!cerradoPor.startsWith(PERSONA)) return cerradoPor;
  const id = cerradoPor.slice(PERSONA.length);
  return id === usuario ? "Vos" : `Otra persona, con el usuario ${id}`;
}

const elAnio = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA_OFICIAL, year: "numeric" });

/** «dd/mm/aaaa hh:mm», siempre en hora de Argentina: un aviso abierto puede ser del año pasado. */
export function fechaYHora(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "Sin dato";
  const [dia, hora] = fechaHoraOficialCorta(fecha).split(" ");
  return `${dia}/${elAnio.format(fecha)} ${hora}`;
}

/**
 * El código que pone esta web al 404 de un aviso que no existe (api.ts): la API contesta `no-encontrado` en ese caso y
 * también cuando el alcance no llega a toda la concesión.
 */
export const AVISO_INEXISTENTE = "aviso-inexistente";

const AUDITORIA_OCUPADA = "auditoria-ocupada";
const es = (error: unknown, estado: number, codigo: string) =>
  error instanceof ErrorConCodigo && error.estado === estado && error.codigo === codigo;

/** Con el rol, pero sin toda la concesión: la API contesta 404. No es una falla, así que no se muestra como un error. */
export const esAlcanceLimitado = (error: unknown): boolean => es(error, 404, "no-encontrado");

/** Con cualquiera de estos, lo que ya se leyó se borra de la memoria: la API dejó de permitir verlo. */
export const yaNoLosPuedeVer = (error: unknown): boolean =>
  esRolNoHabilitado(error) ||
  esAlcanceLimitado(error) ||
  (error instanceof ErrorConCodigo && [401, 403].includes(error.estado));

/** Por qué no se pudieron traer los avisos y qué hacer. */
export function explicarFalla(error: unknown): string {
  if (es(error, 503, AUDITORIA_OCUPADA)) {
    return "Cada consulta queda registrada en la auditoría, que ahora está ocupada. Esperá unos segundos y volvé a pedirlos.";
  }
  if (error instanceof ErrorConCodigo) {
    if (error.estado === 401) return "Tu sesión venció: ingresá de nuevo.";
    if (error.estado === 403) return "Tu rol no permite ver los avisos de operación.";
    return `${error.message} Volvé a pedirlos.`;
  }
  return "Algo falló al pedir los avisos. Volvé a pedirlos.";
}

/** Qué pasó con un cierre que no salió bien. `sigueIgual`: repetirlo no sirve, hay que volver a pedir los avisos. */
export type FallaDelCierre = { titulo: string; texto: string; sigueIgual: boolean };

export function explicarFallaDelCierre(error: unknown): FallaDelCierre {
  if (es(error, 503, AUDITORIA_OCUPADA)) {
    return {
      titulo: "No se cerró: la auditoría está ocupada",
      texto: "El cierre tiene que quedar registrado y ahora no se puede. Esperá unos segundos y probá de nuevo.",
      sigueIgual: false,
    };
  }
  const estado = error instanceof ErrorConCodigo ? error.estado : 0;
  if (estado === 409) {
    return {
      titulo: "Este aviso ya estaba resuelto",
      texto:
        "Lo cerró antes el sistema, otra persona o un intento tuyo anterior. Este cierre no cambió nada. Volvé a pedir " +
        "los avisos para ver cómo quedó.",
      sigueIgual: true,
    };
  }
  if (estado === 404) {
    return {
      titulo: "No se cerró: no encontramos el aviso",
      texto: "Puede que ya no exista. Volvé a pedir los avisos.",
      sigueIgual: true,
    };
  }
  if (esRolNoHabilitado(error) || estado === 401 || estado === 403) {
    return {
      titulo: "No se cerró: tu usuario no puede hacerlo",
      texto: "Tu sesión venció o tu rol cambió. Volvé a pedir los avisos.",
      sigueIgual: true,
    };
  }
  if (estado >= 400 && estado < 500) {
    return {
      titulo: "No se cerró: la API rechazó el pedido",
      texto: `${(error as Error).message} Recargá la página y probá de nuevo.`,
      sigueIgual: false,
    };
  }
  return {
    titulo: "No sabemos si se cerró",
    texto: "El servidor no confirmó el cierre. Probá de nuevo: si ya estaba cerrado, te lo va a decir.",
    sigueIgual: false,
  };
}
