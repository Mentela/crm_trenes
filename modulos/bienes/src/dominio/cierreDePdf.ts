// Reglas del cierre manual de un PDF del acta del inventario inicial, o de una comunicación de su huella, que quedó
// `pendiente` (T1-534; REQ-BIE-006; contrato 5.4.2; ADR 0002 y 0017). El pliego no lo prevé: la regla es del sistema, la
// misma que la de las fotos perdidas (`cierreDeFotos.ts`). Lo pide una persona del concesionario, con motivo, y lo
// confirma o lo rechaza otra. Un pedido es de un solo PDF: hay uno por acta y por comunicación, y cada uno se mira aparte.
//
// La intención queda en el estado que dice lo que se encontró, con el criterio de la conciliación: que se cierre a mano
// no cambia qué es. `asentada` no es ninguno de esos: a mano no se da por asentado un PDF.
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio } from "@crm/nucleo";
import type { ErrorDeCampo } from "./bienes.ts";
import type { EstadoDePedidoDeCierre, TextosDeLosControles } from "./cierreDeFotos.ts";
import { esElMismoArchivo, MOTIVO_DEL_CIERRE_MAXIMO } from "./cierreDeFotos.ts";
import { esLaMismaPersona } from "./pedidoDeCongelamiento.ts";
import { esTextoGuardable } from "./textosEnLaAuditoria.ts";

/** Lo que se puede encontrar de un PDF pendiente, y en qué estado queda si se cierra. La base lleva la misma lista (0023). */
export const COMO_QUEDA_EL_PDF = {
  "archivo-ausente": "fallida",
  "sin-fila-que-lo-nombre": "huerfana",
  "archivo-sin-huella": "huerfana",
  "otra-huella": "huella-distinta",
  "tamano-distinto": "huella-distinta",
  "otras-versiones-en-la-clave": "huella-distinta",
  "no-es-la-version-registrada": "huella-distinta",
  "marca-de-borrado": "borrada-con-retencion",
  "re-subida-despues-de-un-borrado": "borrada-con-retencion",
} as const;
export type HallazgoDePdf = keyof typeof COMO_QUEDA_EL_PDF;
export type EstadoDePdfCerrado = (typeof COMO_QUEDA_EL_PDF)[HallazgoDePdf];
export const HALLAZGOS_DE_PDF = Object.keys(COMO_QUEDA_EL_PDF) as HallazgoDePdf[];
export const ESTADOS_DE_PDF_CERRADO = [...new Set(Object.values(COMO_QUEDA_EL_PDF))];

const error = (estado: number, codigo: string, titulo: string, detalle: string, errores?: ErrorDeCampo[]) =>
  new ErrorDeDominio({ codigo, titulo, estado, detalle, ...(errores ? { errores } : {}) });

/** El motivo escrito de quien pide, rechaza o retira; 422 `cierre-incompleto` si falta. */
export function motivoDelCierreDePdf(motivo: string | null | undefined): string {
  const texto = motivo?.trim() ?? "";
  if (texto !== "" && texto.length <= MOTIVO_DEL_CIERRE_MAXIMO && esTextoGuardable(texto)) return texto;
  const mensaje = `Motivo escrito, hasta ${MOTIVO_DEL_CIERRE_MAXIMO} caracteres`;
  throw error(422, "cierre-incompleto", "Falta el motivo", mensaje, [{ campo: "motivo", mensaje }]);
}

/** Es del concesionario: el subcontratista y el operador también escriben en bienes (contrato 7.2.10.2). */
export function exigirConcesionarioDelPdf(usuario: Usuario): void {
  if (usuario.roles.includes("concesionario")) return;
  throw error(
    403,
    "prohibido",
    "Acción no permitida",
    "El cierre de un PDF del acta lo pide, lo confirma y lo consulta solo el concesionario",
  );
}

/** Separación de funciones: responde otra persona que la que pidió. La base también lo exige (`responde_otra_persona`). */
export function exigirQueOtraPersonaCierre(pedidoPor: string, actor: string): void {
  if (!esLaMismaPersona(pedidoPor, actor)) return;
  throw error(
    403,
    "separacion-de-funciones",
    "Quien pidió el cierre no lo responde",
    "El cierre de un PDF del acta lo confirma o lo rechaza otro usuario del concesionario",
  );
}

/** Un pedido lo retira solo quien lo pidió. La base también lo exige (`retira_quien_pidio`). */
export function exigirQueRetireElMismo(pedidoPor: string, actor: string): void {
  if (esLaMismaPersona(pedidoPor, actor)) return;
  throw error(
    403,
    "no-es-quien-pidio",
    "El pedido de cierre lo retira quien lo pidió",
    "Otro usuario del concesionario no lo retira: lo confirma o lo rechaza",
  );
}

export function exigirCierreAbierto(estado: EstadoDePedidoDeCierre): void {
  if (estado === "abierto") return;
  if (estado === "retirado") {
    throw error(409, "cierre-retirado", "El pedido de cierre se retiró", "Quien lo pidió lo retiró: ya no se responde");
  }
  throw error(
    409,
    "cierre-ya-respondido",
    "El pedido de cierre ya se respondió",
    `El pedido ya está ${estado}: se responde una sola vez`,
  );
}

/** Lo que se encontró: el hallazgo, la versión mirada, la huella recalculada de su contenido y su tamaño, si se supo. */
export type LoEncontrado = {
  hallazgo: HallazgoDePdf;
  version: string | null;
  huella: string | null;
  tamano?: number | null;
};

/** Quien confirma aprueba lo que el pedido dice que se encontró. Si ahora es otra cosa, 409: se rechaza y se pide de nuevo. */
export function exigirLoMismoQueAlPedir(alPedir: LoEncontrado, ahora: LoEncontrado): void {
  if (alPedir.hallazgo === ahora.hallazgo && esElMismoArchivo(alPedir, ahora)) return;
  throw error(
    409,
    "pdf-con-otro-hallazgo",
    "El almacén responde otra cosa que al pedir el cierre",
    "No se cerró el PDF: hay que rechazar el pedido y pedirlo de nuevo",
    [
      {
        campo: "hallazgo",
        mensaje:
          alPedir.hallazgo === ahora.hallazgo
            ? `Sigue siendo ${ahora.hallazgo}, pero de otra versión o con otro contenido`
            : `Al pedir, ${alPedir.hallazgo}; ahora, ${ahora.hallazgo}`,
      },
    ],
  );
}

/** El 409 `controles-distintos` de un PDF. */
export const CONTROLES_DE_LOS_PDF: TextosDeLosControles = {
  titulo: "El almacén se comprueba con otros PDF que al pedir el cierre",
  detalle: "Falta otro PDF asentado: no se cerró nada. Hay que rechazar el pedido y pedirlo de nuevo",
  campo: "intenciones",
  mensaje: "Se saltearía un PDF asentado que el pedido no dice",
};
