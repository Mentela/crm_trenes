// Reservar a mano una causa o una medida al emitir el registro semestral para la CNRT (T1-494; REQ-SUC-014; técnico 8.4.1;
// Ley 25.326, arts. 4 y 10). El filtro (`personasEnTextos.ts`) reconoce solo a las personas cargadas en el suceso: a otra
// la tapa quien presenta, con un motivo. Reglas puras; la base, en `aplicacion/reservasAMano.ts`.
//
// - Qué texto: la medida o el informe por su id y su versión, y además el texto que leyó quien marca. Una causa no tiene id
//   propio: su texto dice cuál es, nunca su lugar en la lista. Con otra versión, 409; si el texto no sale en ese documento, 422.
// - Lo reservado una vez no vuelve a salir por descuido: un documento posterior que lleva ese texto lo tiene que marcar otra
//   vez, o decir con `enClaro` y su motivo que vuelve a salir. Vale la última decisión.
// - Un documento anterior que lo lleva en claro no se registra como enviado por descuido: registrarlo se lo muestra a la CNRT.
//   Si ya se envió de verdad, quien lo registra lo confirma con un motivo (contrato 7.6.5.1).
import { createHash } from "node:crypto";
import { ErrorDeDominio } from "@crm/nucleo";
import { MARCA_DE_RESERVADO } from "./exportacion.ts";
import { LARGO_MINIMO_DEL_FUNDAMENTO } from "./hechoRelevante.ts";
import type { DocumentoRemitido, FilaDelRegistro } from "./parteYRegistro.ts";

export type CampoReservable = "causas" | "medidas";

/** Lo que sale en el documento en lugar del texto: la CNRT ve que lo reservó una persona y no el filtro. */
export const MARCA_A_MANO = `${MARCA_DE_RESERVADO} a mano`;

/** Una marca como la manda quien emite. */
export type PedidoDeReserva = {
  campo: CampoReservable;
  /** El de la medida o, si es una causa, el del informe de investigación que la lleva. */
  id: string;
  /** La versión de la medida o del informe que se leyó. */
  version: number;
  /** El texto entero, tal como se leyó. */
  texto: string;
  /** Un documento anterior lo reservó a mano y en este vuelve a salir. */
  enClaro?: boolean;
  motivo?: string;
};

export type Reserva = Required<PedidoDeReserva>;
export type ReservaDelSuceso = Reserva & { sucesoId: string };

/** Una decisión ya guardada sobre un texto. */
export type DecisionGuardada = {
  sucesoId: string;
  campo: CampoReservable;
  id: string;
  huella: string;
  enClaro: boolean;
};

/** De qué suceso es cada medida o informe que nombran las marcas, y su versión vigente. */
export type OrigenDelTexto = { sucesoId: string; version: number };

export const huellaDelTexto = (texto: string) => createHash("sha256").update(texto, "utf8").digest("hex");

type ErrorDeCampo = { campo: string; mensaje: string };
const invalidas = (errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({ codigo: "reserva-invalida", titulo: "No se puede reservar así", estado: 422, errores });

const conflicto = (codigo: string, titulo: string, detalle: string, errores?: ErrorDeCampo[]) =>
  new ErrorDeDominio({ codigo, titulo, estado: 409, detalle, ...(errores ? { errores } : {}) });

/** Por qué no vale un motivo ya sin espacios alrededor, o null si vale. */
const errorDelMotivo = (motivo: string): string | null => {
  if (motivo.length < LARGO_MINIMO_DEL_FUNDAMENTO) {
    return `Explicá por qué (al menos ${LARGO_MINIMO_DEL_FUNDAMENTO} caracteres). No lo ve la CNRT`;
  }
  return motivo.includes("\u0000") || !motivo.isWellFormed() ? "Tiene un carácter que no se puede guardar" : null;
};

/** Una medida tiene un solo texto; un informe, varias causas. */
const claveDe = (d: { campo: CampoReservable; id: string; huella: string }) =>
  JSON.stringify(d.campo === "medidas" ? [d.campo, d.id] : [d.campo, d.id, d.huella]);
const claveDeLaReserva = (r: Reserva) => claveDe({ ...r, huella: huellaDelTexto(r.texto) });

/**
 * Lo que se comprueba sin leer nada: el motivo es obligatorio y explica algo, y cada texto se marca una sola vez. El parte
 * diario no lleva textos libres (Ley 25.326; SO-001 IV.3.1.4): no hay nada que reservar.
 */
export function validarReservas(tipo: DocumentoRemitido, pedidas: readonly PedidoDeReserva[] = []): Reserva[] {
  if (pedidas.length > 0 && tipo === "parte_diario") {
    throw invalidas([
      { campo: "reservas", mensaje: "El parte diario no lleva causas ni medidas: no hay qué reservar" },
    ]);
  }
  const errores: ErrorDeCampo[] = [];
  const vistas = new Set<string>();
  const reservas = pedidas.map((pedida, i) => {
    const reserva: Reserva = { ...pedida, enClaro: pedida.enClaro === true, motivo: pedida.motivo?.trim() ?? "" };
    const delMotivo = errorDelMotivo(reserva.motivo);
    if (delMotivo) errores.push({ campo: `reservas.${i}.motivo`, mensaje: delMotivo });
    const clave = claveDeLaReserva(reserva);
    if (vistas.has(clave)) errores.push({ campo: `reservas.${i}`, mensaje: "Ese texto está repetido en las marcas" });
    vistas.add(clave);
    return reserva;
  });
  if (errores.length > 0) throw invalidas(errores);
  return reservas;
}

const saleEn = (fila: FilaDelRegistro, r: Pick<Reserva, "campo" | "id" | "texto">) =>
  r.campo === "medidas"
    ? fila.medidasAdoptadas.some((m) => m.medidaId === r.id && m.descripcion === r.texto)
    : fila.causasPresuntas?.includes(r.texto) === true;

/**
 * Cada marca con su suceso, si su texto sale en el documento. `origenes`: los de las medidas y los informes marcados, leídos
 * de la misma foto que `filas`, así lo que se comprueba es lo que se emite.
 */
export function reservasDelDocumento(
  reservas: readonly Reserva[],
  filas: readonly FilaDelRegistro[],
  origenes: ReadonlyMap<string, OrigenDelTexto>,
): ReservaDelSuceso[] {
  const filaDe = new Map(filas.map((f) => [f.sucesoId, f]));
  const errores: ErrorDeCampo[] = [];
  const cambiados = new Set<string>();
  const resueltas = reservas.map((r, i) => {
    const origen = origenes.get(r.id);
    const fila = origen && filaDe.get(origen.sucesoId);
    const entra =
      fila &&
      (r.campo === "medidas" ? fila.medidasAdoptadas.some((m) => m.medidaId === r.id) : fila.causasPresuntas !== null);
    // Lo mismo si no existe, si es de otra línea o si todavía no sale: no se dice cuál (contrato 7.2.10.2).
    if (!origen || !entra) {
      const cuales =
        r.campo === "medidas"
          ? "salen las medidas cumplidas hasta el corte de los sucesos del semestre en la línea"
          : "salen las causas de los informes de investigación firmados hasta el corte, de los sucesos del semestre en la línea";
      errores.push({ campo: `reservas.${i}`, mensaje: `Ese texto no sale en este documento: ${cuales}` });
    } else if (origen.version !== r.version) cambiados.add(fila.numero);
    else if (!saleEn(fila, r)) {
      const donde = r.campo === "medidas" ? "esa medida" : "ese informe";
      errores.push({ campo: `reservas.${i}`, mensaje: `Ese texto no está en ${donde}: mandalo entero, como se lee` });
    }
    return { ...r, sucesoId: origen?.sucesoId ?? "" };
  });
  if (errores.length > 0) throw invalidas(errores);
  if (cambiados.size > 0) {
    throw conflicto(
      "texto-cambiado",
      "Una causa o una medida cambió después de que la leíste",
      `De ${[...cambiados].join(", ")}: volvé a leerla y a marcarla. No se emitió nada`,
    );
  }
  return resueltas;
}

/** Cómo se nombra un texto sin decir qué dice. */
const cualEs = (d: { campo: CampoReservable; id: string }) =>
  d.campo === "medidas" ? `la medida ${d.id}` : `una causa del informe ${d.id}`;

/**
 * Contra lo que ya se decidió en los documentos anteriores del concesionario, en su orden (`anteriores`): un texto que sale
 * en este documento y está reservado a mano se marca otra vez o se deja salir a propósito. Sin esto, corregir el registro con
 * otro corte mandaría en claro el nombre que quien presenta cree reservado (Ley 25.326, art. 4).
 */
export function exigirLoReservadoAntes(
  reservas: readonly Reserva[],
  filas: readonly FilaDelRegistro[],
  anteriores: readonly DecisionGuardada[],
): void {
  const vigentes = new Map(anteriores.map((d) => [claveDe(d), d]));
  const errores = reservas.flatMap((r, i) =>
    r.enClaro && vigentes.get(claveDeLaReserva(r))?.enClaro !== false
      ? [{ campo: `reservas.${i}`, mensaje: "Ese texto no está reservado a mano: sale en claro sin marcarlo" }]
      : [],
  );
  if (errores.length > 0) throw invalidas(errores);
  const decididos = new Set(reservas.map(claveDeLaReserva));
  const filaDe = new Map(filas.map((f) => [f.sucesoId, f]));
  const faltan = [...vigentes].flatMap(([clave, d]) => {
    const fila = filaDe.get(d.sucesoId);
    const sale =
      d.campo === "medidas"
        ? fila?.medidasAdoptadas.some((m) => m.medidaId === d.id)
        : fila?.causasPresuntas?.some((c) => huellaDelTexto(c) === d.huella);
    if (!fila || !sale || d.enClaro || decididos.has(clave)) return [];
    return [{ campo: "reservas", mensaje: `${fila.numero}: ${cualEs(d)}` }];
  });
  if (faltan.length === 0) return;
  throw conflicto(
    "reserva-anterior-sin-decidir",
    "Un documento anterior reservó a mano textos que en este saldrían en claro",
    "Marcalos otra vez o, si tienen que salir, mandalos con `enClaro` y el motivo. No se emitió nada",
    faltan,
  );
}

/** Los textos de un suceso tal como salieron en un documento emitido. */
export type FilaYaEmitida = { sucesoId: string; numero: string; causas: string[] | null; medidas: string[] };
export type TextoEnClaro = { sucesoId: string; numero: string; campo: CampoReservable; id: string };

/**
 * Lo que un documento ya emitido lleva en claro y la última decisión reserva a mano. Se compara con lo que se emitió: un texto
 * que ese documento tapó, a mano (`propias`, sus decisiones) o por el filtro, no cuenta, aunque otra medida diga lo mismo.
 */
export function textosEnClaro(
  filas: readonly FilaYaEmitida[],
  decisiones: readonly DecisionGuardada[],
  propias: readonly DecisionGuardada[],
): TextoEnClaro[] {
  const tapados = new Set(propias.filter((d) => !d.enClaro).map(claveDe));
  const filaDe = new Map(filas.map((f) => [f.sucesoId, f]));
  const vigentes = new Map(decisiones.map((d) => [claveDe(d), d]));
  return [...vigentes].flatMap(([clave, d]) => {
    const fila = filaDe.get(d.sucesoId);
    if (!fila || d.enClaro || tapados.has(clave) || !fila[d.campo]?.some((t) => huellaDelTexto(t) === d.huella))
      return [];
    return [{ sucesoId: d.sucesoId, numero: fila.numero, campo: d.campo, id: d.id }];
  });
}

/** Quien registra un envío dice que ese documento, con esos textos en claro, ya se mandó. */
export type ConfirmacionEnClaro = { motivo?: string };

const confirmacionInvalida = (campo: string, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "confirmacion-invalida",
    titulo: "No se puede confirmar así",
    estado: 422,
    errores: [{ campo, mensaje }],
  });

/**
 * Registrar el envío de un documento que lleva en claro textos reservados a mano. Con un envío registrado lo ve la CNRT, y
 * anularlo no lo vuelve a ocultar (contrato 7.6.5.1): sin confirmar, 409 (Ley 25.326, art. 4). Si ya se mandó hay que poder
 * asentarlo, porque el registro tiene que ser fiel: se confirma con un motivo. Devuelve el motivo, o null si no hacía falta.
 */
export function exigirConfirmacionEnClaro(
  documento: { id: string; corte: string },
  enClaro: readonly TextoEnClaro[],
  confirmacion: ConfirmacionEnClaro | undefined,
): string | null {
  if (enClaro.length === 0) {
    if (!confirmacion) return null;
    throw confirmacionInvalida("confirmaEnClaro", "El documento no lleva en claro ningún texto reservado a mano");
  }
  if (!confirmacion) {
    throw conflicto(
      "envio-con-textos-reservados",
      "El documento lleva en claro textos que se reservaron a mano",
      `Es el ${documento.id}, con corte ${documento.corte}. Si todavía no se mandó, mandá uno que los reserve. Si ya se ` +
        "mandó, registralo con `confirmaEnClaro` y el motivo: desde ahí la CNRT lo ve en el sistema. No se registró nada",
      enClaro.map((t) => ({ campo: t.campo, mensaje: `${t.numero}: ${cualEs(t)}` })),
    );
  }
  const motivo = confirmacion.motivo?.trim() ?? "";
  const error = errorDelMotivo(motivo);
  if (error) throw confirmacionInvalida("confirmaEnClaro.motivo", error);
  return motivo;
}

/** Los textos de unos sucesos que hoy están reservados a mano. */
export type TextosReservados = {
  medida(id: string): boolean;
  /** Un suceso tiene un solo informe: la causa se reconoce por el suceso y su texto. */
  causa(sucesoId: string, texto: string): boolean;
};

/**
 * Lo reservado a mano según la última decisión de cada empresa sobre cada texto, en el orden en que se tomaron. Si dos
 * empresas decidieron distinto, queda reservado (Ley 25.326, art. 10).
 */
export function textosReservadosPor(decisiones: readonly (DecisionGuardada & { empresa: string })[]): TextosReservados {
  const ultimas = new Map(decisiones.map((d) => [`${d.empresa} ${claveDe(d)}`, d]));
  const reservadas = [...ultimas.values()].filter((d) => !d.enClaro);
  const medidas = new Set(reservadas.filter((d) => d.campo === "medidas").map((d) => d.id));
  const causas = new Set(reservadas.filter((d) => d.campo === "causas").map((d) => `${d.sucesoId} ${d.huella}`));
  return {
    medida: (id) => medidas.has(id),
    causa: (sucesoId, texto) => causas.size > 0 && causas.has(`${sucesoId} ${huellaDelTexto(texto)}`),
  };
}

/**
 * El corte ya estaba emitido y no se modifica. Sin marcas se devuelve ese, como siempre; con marcas, solo si son las suyas: si
 * no, quien presenta creería reservado un texto que salió en claro.
 */
export function exigirLasMismasReservas(reservas: readonly Reserva[], guardadas: readonly DecisionGuardada[]): void {
  if (reservas.length === 0) return;
  const conDecision = (clave: string, enClaro: boolean) => `${clave}${enClaro}`;
  const suyas = new Set(guardadas.map((d) => conDecision(claveDe(d), d.enClaro)));
  const iguales =
    suyas.size === reservas.length && reservas.every((r) => suyas.has(conDecision(claveDeLaReserva(r), r.enClaro)));
  if (iguales) return;
  throw conflicto(
    "ya-emitido-con-otras-reservas",
    "Ese corte ya está emitido con otros textos reservados a mano",
    "Lo emitido no cambia: emitilo con otro corte y estas marcas",
  );
}
