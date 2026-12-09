// Desafectación y afectación de tramos (REQ-RED-032). Reglas puras, sin base ni reloj: «hoy» llega explícito.
//
// Contrato 6.3.1 a 6.3.3: el concesionario puede pedir al Concedente la desafectación de los bienes que ya no sirven,
// incluidos los tramos no operativos sin interés, por una comunicación con los bienes y las razones, siempre que no
// haya un pedido de Obra Adicional en curso sobre ellos. Contrato 6.3.4: el Concedente responde en 30 Días (corridos),
// con intervención previa de la ADIF o la AABE; contrato 1.2.1.15: si el plazo vence en un día inhábil, pasa al Día
// Hábil siguiente (hábiles administrativos, Ley 19.549, art. 1 bis inc. f). Contrato 6.2.1: el Concedente puede afectar
// otros bienes a pedido del concesionario. Circular 5, C62: el alcance de la concesión es el anexo I; lo cambian solo esos actos.
//
// Las obras adicionales son de otro módulo (OBR, etapa 4) que todavía no existe: como la TdP y las obras comprometidas
// de la clase de vía (`claseDeVia.ts`), quien pide la desafectación informa explícitamente las obras adicionales en
// curso de la línea, y el pedido guarda lo que se informó.
import { ErrorDeDominio } from "@crm/nucleo";
import {
  type Calendario,
  calendarioAdministrativo,
  fechaCivilAR,
  inicioDelDiaAR,
  sumarDiasCorridos,
} from "@crm/plazos";
import { enMetros, extremosEnMetros, normalizarKm } from "./km.ts";
import {
  type CambioConVigencia,
  type DatosDelCambio,
  type ErrorDeCampo,
  esFechaCivil,
  type FechaCivil,
  validarCambio,
} from "./vigencia.ts";

/** Contrato 6.3.4: el Concedente responde el pedido de desafectación en 30 Días (corridos). */
export const DIAS_PARA_LA_RESPUESTA_DEL_CONCEDENTE = 30;

export const RESULTADOS_DE_LA_RESPUESTA = ["aprobado", "rechazado"] as const;
export type ResultadoDeLaRespuesta = (typeof RESULTADOS_DE_LA_RESPUESTA)[number];

/** Estado del pedido a una fecha: el reloj de la respuesta corre hasta que el Concedente responde. */
export type EstadoDelPedido = "en-curso" | "vencido" | ResultadoDeLaRespuesta;

/** Un pedido de Obra Adicional en curso sobre km de la red (contrato 6.3.1 y 7.4), informado por quien pide. */
export type ObraAdicionalEnCurso = { obra: string; ramal: string; kmDesde: number; kmHasta: number };

export type DatosDelPedidoDeDesafectacion = {
  /** Los tramos (su `tramoId`) que se piden desafectar. */
  tramoIds: string[];
  /** La comunicación al Concedente (número de nota o expediente). */
  comunicacion: string;
  /** Las razones del pedido (contrato 6.3.2). */
  razones: string;
  /** El día en que se comunicó el pedido: desde ahí corre el reloj. */
  pedidoEl: FechaCivil;
  /** Las obras adicionales en curso de la línea, informadas por quien pide (vacío si no hay ninguna). */
  obrasAdicionalesEnCurso: ObraAdicionalEnCurso[];
};

export type PedidoValidado = DatosDelPedidoDeDesafectacion & { venceEl: FechaCivil };

export const pedidoInvalido = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({
    codigo: "pedido-invalido",
    titulo: "El pedido de desafectación no se puede registrar",
    estado: 422,
    detalle: errores.map((e) => e.mensaje).join("; "),
    errores,
  });

/** Contrato 6.3.1: no se pide la desafectación de un tramo con un pedido de Obra Adicional en curso. */
export const obraAdicionalEnCurso = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "obra-adicional-en-curso",
    titulo: "El tramo tiene un pedido de Obra Adicional en curso",
    estado: 409,
    detalle,
  });

/**
 * Contrato 6.3.1 a 6.3.4: el pedido se hace sobre el tramo tal como rige; uno con un cambio de progresivas que empieza
 * después del día del pedido no se pide (la aprobación no le podría poner la baja y el pedido quedaría trabado).
 */
export const tramoConProgresivasFuturas = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "tramo-con-progresivas-futuras",
    titulo: "El tramo tiene progresivas nuevas que rigen después del pedido",
    estado: 422,
    detalle,
  });

export const pedidoEnCurso = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "pedido-en-curso",
    titulo: "El tramo ya tiene un pedido de desafectación sin respuesta",
    estado: 409,
    detalle,
  });

export const pedidoRespondido = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "pedido-respondido",
    titulo: "El pedido de desafectación ya tiene su respuesta",
    estado: 409,
    detalle,
  });

const DIA_MS = 86_400_000;
const RE_ID = /^\d{1,18}$/;

const aDia = (fecha: FechaCivil) => Date.parse(`${fecha}T00:00:00Z`) / DIA_MS;

/** Hábiles administrativos con los feriados nacionales, si quien llama no inyecta el calendario con sus cargas. */
const CALENDARIO_POR_DEFECTO: Calendario = calendarioAdministrativo();

/**
 * Contrato 6.3.4: el último día para la respuesta del Concedente, 30 Días corridos después del pedido. Contrato
 * 1.2.1.15: si ese día es inhábil (fin de semana, feriado, puente o asueto del calendario), pasa al Día Hábil siguiente.
 */
export const venceLaRespuesta = (pedidoEl: FechaCivil, calendario: Calendario = CALENDARIO_POR_DEFECTO): FechaCivil =>
  fechaCivilAR(sumarDiasCorridos(inicioDelDiaAR(pedidoEl), DIAS_PARA_LA_RESPUESTA_DEL_CONCEDENTE, calendario));

/**
 * El estado del pedido en `fecha` (REQ-RED-032): con respuesta, su resultado; sin respuesta, en curso hasta el día del
 * vencimiento inclusive y vencido desde el día siguiente. `diasRestantes` es negativo si venció y `null` si se respondió.
 */
export function estadoDelPedido(
  pedido: { venceEl: FechaCivil; resultado: ResultadoDeLaRespuesta | null },
  fecha: FechaCivil,
): { estado: EstadoDelPedido; diasRestantes: number | null } {
  if (pedido.resultado !== null) return { estado: pedido.resultado, diasRestantes: null };
  const diasRestantes = aDia(pedido.venceEl) - aDia(fecha);
  return { estado: diasRestantes < 0 ? "vencido" : "en-curso", diasRestantes };
}

const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

function validarObra(valor: unknown, i: number, errores: ErrorDeCampo[]): ObraAdicionalEnCurso | null {
  const o = (typeof valor === "object" && valor !== null ? valor : {}) as Record<string, unknown>;
  const campo = `obrasAdicionalesEnCurso[${i}]`;
  const largoAntes = errores.length;
  const obra = texto(o.obra);
  const ramal = texto(o.ramal);
  if (obra === "") errores.push({ campo: `${campo}.obra`, mensaje: "Indicá la obra adicional (número o expediente)" });
  if (ramal === "") errores.push({ campo: `${campo}.ramal`, mensaje: "Indicá el ramal de la obra adicional" });
  const km = (clave: "kmDesde" | "kmHasta") => {
    try {
      return normalizarKm(o[clave] as string | number, `${campo}.${clave}`);
    } catch (error) {
      if (!(error instanceof ErrorDeDominio)) throw error;
      errores.push({ campo: `${campo}.${clave}`, mensaje: error.message });
      return null;
    }
  };
  const kmDesde = km("kmDesde");
  const kmHasta = km("kmHasta");
  if (kmDesde !== null && kmHasta !== null && enMetros(kmDesde) === enMetros(kmHasta)) {
    errores.push({
      campo: `${campo}.kmHasta`,
      mensaje: "La obra abarca al menos un tramo de vía: los km no son iguales",
    });
  }
  if (errores.length > largoAntes || kmDesde === null || kmHasta === null) return null;
  return { obra, ramal, kmDesde, kmHasta };
}

/**
 * Valida un pedido de desafectación (contrato 6.3.2): los tramos (sin repetir, ordenados), la comunicación, las razones,
 * el día del pedido (no posterior a hoy) y las obras adicionales en curso informadas (la lista es obligatoria, aunque
 * esté vacía: así el pedido deja constancia de qué se controló). Calcula el vencimiento del reloj (contrato 6.3.4).
 */
export function validarPedidoDeDesafectacion(
  entrada: DatosDelPedidoDeDesafectacion,
  opciones: { hoy: FechaCivil; calendario?: Calendario },
): PedidoValidado {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const ids = Array.isArray(e.tramoIds) ? e.tramoIds.map((id) => String(id).trim()) : [];
  if (ids.length === 0) {
    errores.push({ campo: "tramoIds", mensaje: "Indicá al menos un tramo a desafectar" });
  } else if (ids.some((id) => !RE_ID.test(id))) {
    errores.push({ campo: "tramoIds", mensaje: "Cada tramo se indica con su id" });
  }
  const comunicacion = texto(e.comunicacion);
  if (comunicacion === "") {
    errores.push({ campo: "comunicacion", mensaje: "Indicá la comunicación con que se pide al Concedente" });
  }
  const razones = texto(e.razones);
  if (razones === "") errores.push({ campo: "razones", mensaje: "El pedido lleva sus razones (contrato 6.3.2)" });
  const pedidoEl = e.pedidoEl;
  if (!esFechaCivil(pedidoEl)) {
    errores.push({ campo: "pedidoEl", mensaje: "La fecha del pedido va como AAAA-MM-DD" });
  } else if (pedidoEl > opciones.hoy) {
    errores.push({ campo: "pedidoEl", mensaje: "La fecha del pedido no puede ser posterior a hoy" });
  }
  const obras: ObraAdicionalEnCurso[] = [];
  if (!Array.isArray(e.obrasAdicionalesEnCurso)) {
    errores.push({
      campo: "obrasAdicionalesEnCurso",
      mensaje: "Informá las obras adicionales en curso de la línea (una lista vacía si no hay ninguna)",
    });
  } else {
    e.obrasAdicionalesEnCurso.forEach((o, i) => {
      const obra = validarObra(o, i, errores);
      if (obra) obras.push(obra);
    });
  }
  if (errores.length > 0) throw pedidoInvalido(errores);
  const tramoIds = [...new Set(ids)].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0));
  return {
    tramoIds,
    comunicacion,
    razones,
    pedidoEl: pedidoEl as FechaCivil,
    venceEl: venceLaRespuesta(pedidoEl as FechaCivil, opciones.calendario),
    obrasAdicionalesEnCurso: obras,
  };
}

/**
 * Las obras adicionales en curso que comparten km con el tramo (contrato 6.3.1). Se comparan los extremos de menor a
 * mayor, a la milésima, así valen progresivas descendentes; compartir solo un extremo (contiguos) no cuenta.
 */
export function obrasEnCursoSobre(
  tramo: { ramal: string; kmDesde: number; kmHasta: number },
  obras: readonly ObraAdicionalEnCurso[],
): ObraAdicionalEnCurso[] {
  const [desde, hasta] = extremosEnMetros(tramo);
  return obras.filter((o) => {
    if (o.ramal !== tramo.ramal) return false;
    const [od, oh] = extremosEnMetros(o);
    return od < hasta && desde < oh;
  });
}

export type DatosDeLaRespuesta = DatosDelCambio & { resultado: ResultadoDeLaRespuesta };

export type RespuestaValidada = {
  resultado: ResultadoDeLaRespuesta;
  acto: string;
  actoFecha: FechaCivil;
  fundamento: string | null;
  /** El cambio del alcance que produce una respuesta aprobatoria (REQ-RED-033); `null` si se rechazó. */
  cambio: CambioConVigencia | null;
};

/**
 * Valida la respuesta del Concedente (contrato 6.3.4): aprobado o rechazado, con su acto y fecha, no anterior al pedido.
 * Aprobada, es un cambio de la red con el patrón de vigencia (REQ-RED-033, acto obligatorio): rige desde la fecha del
 * acto salvo otra `vigenteDesde`, y si es retroactiva exige fundamento. Denegada, no cambia la red.
 */
export function validarRespuestaAlPedido(
  entrada: DatosDeLaRespuesta,
  opciones: { pedidoEl: FechaCivil; autor: string; hoy: FechaCivil },
): RespuestaValidada {
  const e = (typeof entrada === "object" && entrada !== null ? entrada : {}) as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const resultado = e.resultado;
  if (!(RESULTADOS_DE_LA_RESPUESTA as readonly unknown[]).includes(resultado)) {
    errores.push({ campo: "resultado", mensaje: "La respuesta del Concedente es «aprobado» o «rechazado»" });
  }
  const actoFecha = e.actoFecha;
  if (esFechaCivil(actoFecha) && actoFecha < opciones.pedidoEl) {
    errores.push({
      campo: "actoFecha",
      mensaje: `La respuesta no puede ser anterior al pedido (${opciones.pedidoEl})`,
    });
  }
  if (resultado === "rechazado") {
    if (texto(e.acto) === "") errores.push({ campo: "acto", mensaje: "Indicá el acto de la respuesta" });
    if (!esFechaCivil(actoFecha)) {
      errores.push({ campo: "actoFecha", mensaje: "Indicá la fecha del acto (AAAA-MM-DD)" });
    } else if (actoFecha > opciones.hoy) {
      errores.push({ campo: "actoFecha", mensaje: "La fecha del acto no puede ser posterior a hoy" });
    }
  }
  if (errores.length > 0) throw pedidoInvalido(errores);
  const fundamento = texto(e.fundamento) === "" ? null : texto(e.fundamento);
  if (resultado === "rechazado") {
    return { resultado, acto: texto(e.acto), actoFecha: actoFecha as FechaCivil, fundamento, cambio: null };
  }
  const cambio = validarCambio(entrada, { autor: opciones.autor, hoy: opciones.hoy, exigirActo: true });
  return {
    resultado: "aprobado",
    acto: cambio.acto as string,
    actoFecha: cambio.actoFecha as FechaCivil,
    fundamento: cambio.fundamento,
    cambio,
  };
}
