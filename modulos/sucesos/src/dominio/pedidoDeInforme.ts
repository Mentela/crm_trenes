// Pedido de informe al personal interviniente y su descargo (SO-PE-001 V.1.11 y V.3.4 a V.3.7; formularios /06 y
// /07; REQ-SUC-007). Normalizada la circulación, el referente de Seguridad Operacional pide informe a cada agente, que
// responde por escrito dentro de las 48 h de notificado (el reloj está en `relojes.ts`). El agente, lo que se le
// pregunta y lo que responde son datos reservados (Ley 25.326): la huella de cada uno queda en la tabla reservada, con
// el dato, porque la de un contenido chico se recupera probando candidatos.
import { createHash } from "node:crypto";
import { ErrorDeDominio } from "@crm/nucleo";

export type AgenteDelPedido = { nombre?: string | null; legajo?: string | null };

type ErrorDeCampo = { campo: string; mensaje: string };

const esInstante = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
const lleno = (valor: string | null | undefined) => typeof valor === "string" && valor.trim() !== "";

function lanzar(errores: ErrorDeCampo[], titulo: string) {
  if (errores.length) throw new ErrorDeDominio({ codigo: "validacion", titulo, errores });
}

/** Un instante entre `desde` y `hasta` (ambos incluidos), con el mensaje de cada extremo. */
function entre(
  errores: ErrorDeCampo[],
  campo: string,
  valor: Date,
  desde: { en: Date; deQue: string },
  hasta: Date,
): void {
  if (!esInstante(valor)) errores.push({ campo, mensaje: "No es un instante válido" });
  else if (valor.getTime() < desde.en.getTime())
    errores.push({ campo, mensaje: `No puede ser anterior a ${desde.deQue}` });
  else if (valor.getTime() > hasta.getTime()) errores.push({ campo, mensaje: "No puede estar en el futuro" });
}

/**
 * SO-PE-001 V.3.4: el pedido va a un agente identificado (nombre o legajo) y se notifica después del suceso; la
 * notificación no se registra a futuro, porque desde ahí corren las 48 h.
 */
export function validarPedidoDeInforme(
  pedido: { agente: AgenteDelPedido; notificadoEn: Date },
  contexto: { horaSuceso: Date; ahora: Date },
): void {
  const errores: ErrorDeCampo[] = [];
  if (!lleno(pedido.agente.nombre) && !lleno(pedido.agente.legajo)) {
    errores.push({ campo: "agente", mensaje: "Identificá al agente con su nombre o su legajo" });
  }
  entre(
    errores,
    "notificadoEn",
    pedido.notificadoEn,
    { en: contexto.horaSuceso, deQue: "la hora del suceso" },
    contexto.ahora,
  );
  lanzar(errores, "El pedido de informe no es válido");
}

/**
 * SO-PE-001 V.3.4 a V.3.7 y formulario /07: el descargo lo firma el agente después de que se le notificó el pedido, y se
 * recibe firmado (la recepción cumple el reloj). Ninguna de las dos horas va a futuro.
 */
export function validarDescargo(
  descargo: { firmadoEn: Date; recibidoEn: Date },
  contexto: { notificadoEn: Date; ahora: Date },
): void {
  const errores: ErrorDeCampo[] = [];
  entre(
    errores,
    "firmadoEn",
    descargo.firmadoEn,
    { en: contexto.notificadoEn, deQue: "la notificación del pedido" },
    contexto.ahora,
  );
  // Se recibe firmado: nunca antes de la firma (ni, por lo tanto, de la notificación).
  const firmaValida = esInstante(descargo.firmadoEn) && descargo.firmadoEn.getTime() >= contexto.notificadoEn.getTime();
  const desde = firmaValida
    ? { en: descargo.firmadoEn, deQue: "su firma" }
    : { en: contexto.notificadoEn, deQue: "la notificación del pedido" };
  entre(errores, "recibidoEn", descargo.recibidoEn, desde, contexto.ahora);
  lanzar(errores, "El descargo no es válido");
}

/** JSON con las claves ordenadas, en profundidad: el mismo dato da siempre la misma huella. */
function canonico(valor: unknown): string {
  if (valor === null || typeof valor !== "object") return JSON.stringify(valor ?? null);
  const entradas = Object.entries(valor as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entradas.map(([k, v]) => `${JSON.stringify(k)}:${canonico(v)}`).join(",")}}`;
}

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");

/** SHA-256 de lo notificado: el agente y el contenido del formulario /06. Va solo a la tabla reservada. */
export const huellaDelPedido = (agente: AgenteDelPedido, contenido: Record<string, string>) =>
  sha256(canonico({ agente: { nombre: agente.nombre ?? null, legajo: agente.legajo ?? null }, contenido }));

/** SHA-256 del descargo (formulario /07). Va solo a la tabla reservada. */
export const huellaDelDescargo = (contenido: Record<string, string>) => sha256(canonico({ contenido }));
