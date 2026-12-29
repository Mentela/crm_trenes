// Reglas del cierre manual de las fotos perdidas (T1-398; REQ-BIE-005; contrato 6.1.5, 6.3.5 y 9.6.7; ADR 0002). El
// pliego no prevé este cierre: la regla es del sistema (`plan/decisiones.md`, 2026-12-24). Una foto `fallida` no vuelve
// atrás y respalda el estado de los bienes recibidos, así que un usuario del concesionario lo pide, con motivo escrito,
// y otro lo confirma o lo rechaza.
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import type { ErrorDeCampo } from "./bienes.ts";
import { esTextoGuardable } from "./textosEnLaAuditoria.ts";

/**
 * Tope de fotos de un pedido: 20. Alcanza para destrabar una línea (la conciliación se frena desde 11) y es una lista que
 * quien confirma puede mirar foto por foto. Además acota las consultas al almacén de un pedido. Con más perdidas, van en
 * varios pedidos. La base lleva el mismo tope (`cantidad`, migración 0017).
 */
export const MAXIMO_DE_FOTOS_POR_CIERRE = 20;

/**
 * Cuántas guardadas perdidas seguidas se saltean de cada lado de una foto pedida al buscar una que esté bien (T1-423).
 * Es el máximo de perdidas por línea de la conciliación: con más, lo que falla es el almacén y no una foto. Acota además
 * las consultas de un pedido.
 */
export const MAXIMO_DE_CONTROLES_SALTEADOS = 10;

/** Largo máximo del motivo del pedido, del rechazo y del retiro. */
export const MOTIVO_DEL_CIERRE_MAXIMO = 1000;

/** Un pedido nace `abierto` y, una sola vez, otra persona lo confirma o lo rechaza, o quien lo pidió lo retira (T1-417). */
export const ESTADOS_DE_PEDIDO_DE_CIERRE = ["abierto", "confirmado", "rechazado", "retirado"] as const;
export type EstadoDePedidoDeCierre = (typeof ESTADOS_DE_PEDIDO_DE_CIERRE)[number];

/** Por qué el almacén da por perdida una foto, pendiente o guardada. */
export const HALLAZGOS_DE_FOTO_PERDIDA = ["archivo-ausente", "sin-retencion-compliance"] as const;
export type HallazgoDeFotoPerdida = (typeof HALLAZGOS_DE_FOTO_PERDIDA)[number];

/**
 * Por qué una foto pendiente que está en el almacén no se puede asentar (T1-536): los motivos con los que la conciliación
 * la da por `fallida` sola. `otra-huella`: el contenido o el metadato no es el registrado (contrato 6.1.5);
 * `informe-inicial-cerrado`: el archivo está bien, pero no se asienta nada nuevo (contrato 6.3.5).
 */
export const HALLAZGOS_DE_FOTO_SIN_ASENTAR = [
  "otra-huella",
  "archivo-sin-huella",
  "otro-tipo",
  "informe-inicial-cerrado",
  "bien-no-transferido",
] as const;
export type HallazgoDeFotoSinAsentar = (typeof HALLAZGOS_DE_FOTO_SIN_ASENTAR)[number];

/** Lo que se puede encontrar de una foto que se cierra a mano. La base lleva la misma lista (0024). */
export const HALLAZGOS_DEL_CIERRE_DE_FOTOS = [...HALLAZGOS_DE_FOTO_PERDIDA, ...HALLAZGOS_DE_FOTO_SIN_ASENTAR] as const;
export type HallazgoDelCierreDeFotos = (typeof HALLAZGOS_DEL_CIERRE_DE_FOTOS)[number];

export const esHallazgoSinAsentar = (motivo: string): motivo is HallazgoDeFotoSinAsentar =>
  (HALLAZGOS_DE_FOTO_SIN_ASENTAR as readonly string[]).includes(motivo);

/** El archivo que está en la clave de la foto: su versión y su SHA-256 recalculado, `null` si no se leyó entero. */
export type ArchivoEncontrado = { version: string; huella: string | null };

/** Con su tamaño, si se supo. */
export type ArchivoMirado = ArchivoEncontrado & { tamano?: number | null };

/**
 * Si lo que se ve al confirmar es el mismo archivo que al pedir, de una foto o de un PDF: la misma versión, el mismo tamaño
 * si se sabe en las dos y la misma huella. Uno más largo que el registrado se cierra aunque no se termine de leer, así que
 * la huella puede faltar en una de las dos (T1-565): ahí el tamaño se tiene que saber en las dos.
 */
export function esElMismoArchivo(
  alPedir: { version: string | null; huella: string | null; tamano?: number | null },
  ahora: { version: string | null; huella: string | null; tamano?: number | null },
): boolean {
  if (alPedir.version !== ahora.version) return false;
  const [antes, despues] = [alPedir.tamano ?? null, ahora.tamano ?? null];
  const seSabeElTamano = antes !== null && despues !== null;
  if (seSabeElTamano && antes !== despues) return false;
  if (alPedir.huella === ahora.huella) return true;
  return seSabeElTamano && (alPedir.huella === null || ahora.huella === null);
}

export type EntradaDePedidoDeCierre = { motivo?: string | null; fotos?: readonly string[] | null };

const faltaElMotivo = (motivo: string | null | undefined): ErrorDeCampo[] => {
  const texto = motivo?.trim() ?? "";
  if (texto !== "" && texto.length <= MOTIVO_DEL_CIERRE_MAXIMO && esTextoGuardable(texto)) return [];
  return [{ campo: "motivo", mensaje: `Motivo escrito, hasta ${MOTIVO_DEL_CIERRE_MAXIMO} caracteres` }];
};

/** El pedido con su motivo y sus fotos, elegidas una por una; 422 `cierre-incompleto` con todas las faltas. */
export function validarPedidoDeCierre(entrada: EntradaDePedidoDeCierre): { motivo: string; fotos: string[] } {
  const errores = faltaElMotivo(entrada.motivo);
  const fotos = [...(entrada.fotos ?? [])];
  if (fotos.length === 0) errores.push({ campo: "fotos", mensaje: "Al menos una foto, elegida por su id" });
  if (fotos.length > MAXIMO_DE_FOTOS_POR_CIERRE) {
    errores.push({ campo: "fotos", mensaje: `Hasta ${MAXIMO_DE_FOTOS_POR_CIERRE} fotos por pedido` });
  }
  if (new Set(fotos).size !== fotos.length) errores.push({ campo: "fotos", mensaje: "Una foto está repetida" });
  if (errores.length > 0) {
    throw new ErrorDeDominio({
      codigo: "cierre-incompleto",
      titulo: "El pedido de cierre está incompleto",
      estado: 422,
      detalle: "El cierre de fotos perdidas lleva el motivo escrito y las fotos elegidas una por una",
      errores,
    });
  }
  return { motivo: String(entrada.motivo).trim(), fotos };
}

function motivoObligatorio(motivo: string | null | undefined, titulo: string, detalle: string): string {
  const errores = faltaElMotivo(motivo);
  if (errores.length > 0) {
    throw new ErrorDeDominio({ codigo: "cierre-incompleto", titulo, estado: 422, detalle, errores });
  }
  return String(motivo).trim();
}

/** El motivo de quien rechaza; 422 `cierre-incompleto` si falta. */
export const validarMotivoDelRechazo = (motivo: string | null | undefined): string =>
  motivoObligatorio(
    motivo,
    "Falta el motivo del rechazo",
    "Quien rechaza un pedido de cierre de fotos dice por qué (se guarda reservado; la auditoría lleva solo su id)",
  );

/** El motivo de quien retira su pedido (T1-417); 422 `cierre-incompleto` si falta. */
export const validarMotivoDelRetiro = (motivo: string | null | undefined): string =>
  motivoObligatorio(
    motivo,
    "Falta el motivo del retiro",
    "Quien retira su pedido de cierre de fotos dice por qué (se guarda reservado; la auditoría lleva solo su id)",
  );

/**
 * El cierre de las fotos es del concesionario: el subcontratista y el operador también escriben en bienes, así que
 * `config.permiso` y `exigir` no alcanzan (contrato 7.2.10.2).
 */
export function exigirConcesionario(usuario: Usuario): void {
  if (usuario.roles.includes("concesionario")) return;
  throw new ErrorDeDominio({
    codigo: "prohibido",
    titulo: "Acción no permitida",
    estado: 403,
    detalle: "El cierre de las fotos perdidas lo pide, lo confirma y lo consulta solo el concesionario",
  });
}

/** El actor sin variantes de escritura: el mismo id con otras mayúsculas no es otra persona. */
export const normalizado = (actor: string) => actor.trim().toLowerCase();

/**
 * Separación de funciones: responde (confirma o rechaza) otro usuario que el que pidió. La base lo exige también
 * (`responde_otra_persona`, migración 0017).
 */
export function exigirOtraPersona(pedidoPor: string, actor: string): void {
  if (normalizado(pedidoPor) !== normalizado(actor)) return;
  throw new ErrorDeDominio({
    codigo: "separacion-de-funciones",
    titulo: "Quien pidió el cierre no lo responde",
    estado: 403,
    detalle: "El cierre de las fotos perdidas lo confirma o lo rechaza otro usuario del concesionario",
  });
}

/** Un pedido lo retira solo quien lo pidió (T1-417). La base lo exige también (`retira_quien_pidio`, migración 0018). */
export function exigirQuienPidio(pedidoPor: string, actor: string): void {
  if (normalizado(pedidoPor) === normalizado(actor)) return;
  throw new ErrorDeDominio({
    codigo: "no-es-quien-pidio",
    titulo: "El pedido de cierre lo retira quien lo pidió",
    estado: 403,
    detalle: "Otro usuario del concesionario no lo retira: lo confirma o lo rechaza",
  });
}

type HallazgoDeUnaFoto = {
  fotoId: string;
  hallazgo: HallazgoDelCierreDeFotos;
  encontrado?: ArchivoMirado | null;
};

/**
 * Quien confirma aprueba lo que el pedido dice de cada foto. Si el almacén ahora responde otra cosa (un archivo ausente
 * que apareció sin la retención exigida, o al revés), o el archivo es otra versión o tiene otro contenido (T1-536), 409 que
 * nombra las que cambiaron: se rechaza y se pide de nuevo.
 */
export function exigirMismoHallazgo(
  delPedido: readonly HallazgoDeUnaFoto[],
  alConfirmar: readonly HallazgoDeUnaFoto[],
): void {
  const antes = new Map(delPedido.map((f) => [f.fotoId, f]));
  const cambiadas = alConfirmar.filter((f) => {
    const alPedir = antes.get(f.fotoId);
    const ninguno = { version: null, huella: null };
    return (
      alPedir?.hallazgo !== f.hallazgo || !esElMismoArchivo(alPedir.encontrado ?? ninguno, f.encontrado ?? ninguno)
    );
  });
  if (cambiadas.length === 0) return;
  throw new ErrorDeDominio({
    codigo: "foto-con-otro-hallazgo",
    titulo: "El almacén responde otra cosa que al pedir el cierre",
    estado: 409,
    detalle: "No se cerró ninguna foto: hay que rechazar el pedido y pedirlo de nuevo",
    errores: cambiadas.map((f) => ({
      campo: `fotos/${f.fotoId}`,
      mensaje:
        antes.get(f.fotoId)?.hallazgo === f.hallazgo
          ? `Sigue siendo ${f.hallazgo}, pero de otra versión o con otro contenido`
          : `Al pedir, ${antes.get(f.fotoId)?.hallazgo}; ahora, ${f.hallazgo}`,
    })),
  });
}

/** Una guardada perdida que se salteó al comprobar el almacén por una foto pedida (T1-423). */
export type ControlSalteadoDeUnaFoto = { fotoId: string; controlId: string; hallazgo: HallazgoDeFotoPerdida };

/** Los que hay que saltear al confirmar y el pedido no dice, por foto pedida y con ese mismo hallazgo. */
export function controlesQueElPedidoNoDice(
  delPedido: readonly ControlSalteadoDeUnaFoto[],
  alConfirmar: readonly ControlSalteadoDeUnaFoto[],
): ControlSalteadoDeUnaFoto[] {
  const clave = (c: ControlSalteadoDeUnaFoto) => JSON.stringify([c.fotoId, c.controlId, c.hallazgo]);
  const vistos = new Set(delPedido.map(clave));
  return alConfirmar.filter((c) => !vistos.has(clave(c)));
}

/** Cómo dice el 409 `controles-distintos` lo que se cierra: las fotos o un PDF del acta (T1-534). */
export type TextosDeLosControles = { titulo: string; detalle: string; campo: string; mensaje: string };
const CONTROLES_DE_LAS_FOTOS: TextosDeLosControles = {
  titulo: "El almacén se comprueba con otras fotos que al pedir el cierre",
  detalle: "Falta otra foto guardada: no se cerró ninguna. Hay que rechazar el pedido y pedirlo de nuevo",
  campo: "fotos",
  mensaje: "Se saltearía una foto guardada que el pedido no dice",
};

/**
 * Quien confirma aprueba también con qué se comprobó el almacén. Si ahora hay que saltear una guardada que el pedido no
 * decía, 409 que nombra la foto pedida y no la guardada, que puede ser de otra empresa (contrato 7.2.10.2). Con menos que
 * al pedir el almacén quedó mejor comprobado, y se puede confirmar.
 */
export function exigirMismosControles(
  delPedido: readonly ControlSalteadoDeUnaFoto[],
  alConfirmar: readonly ControlSalteadoDeUnaFoto[],
  textos: TextosDeLosControles = CONTROLES_DE_LAS_FOTOS,
): void {
  const cambiadas = new Set(controlesQueElPedidoNoDice(delPedido, alConfirmar).map((c) => c.fotoId));
  if (cambiadas.size === 0) return;
  throw new ErrorDeDominio({
    codigo: "controles-distintos",
    titulo: textos.titulo,
    estado: 409,
    detalle: textos.detalle,
    errores: [...cambiadas].map((id) => ({ campo: `${textos.campo}/${id}`, mensaje: textos.mensaje })),
  });
}
