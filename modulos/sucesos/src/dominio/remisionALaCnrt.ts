// Remisión a la CNRT del parte diario y del registro semestral (T1-72; REQ-SUC-014, REQ-SUC-015 y REQ-SUC-018): qué sale
// en cada documento, qué se exige para registrar que se envió y a qué hora cumple su reloj. Reglas puras; los casos de
// uso están en `aplicacion/documentosALaCnrt.ts` y las plantillas en `plantillasALaCnrt.ts`.
//
// Un envío registrado tarde cuenta como los del hecho relevante (decisiones del 2026-12-18 y del 2026-12-22 en
// `plan/decisiones.md`; T1-172 y T1-358): la hora declarada no la prueba quien la carga. Vale también acá porque la demora
// del registro se multa por día (anexo IV 5.5) y el parte es diario (SO-PE-001 V.1.12).

import { decimalArgentino } from "@crm/informes";
import { ErrorDeDominio } from "@crm/nucleo";
import { gravedad, nombreDeTipologia } from "./catalogos.ts";
import {
  CANALES_DE_COMUNICACION,
  type CanalDeComunicacion,
  esEnvioRetroactivo,
  MARGEN_DE_REGISTRO_MS,
} from "./comunicaciones.ts";
import { MARCA_DE_RESERVADO } from "./exportacion.ts";
import { LARGO_MINIMO_DEL_FUNDAMENTO } from "./hechoRelevante.ts";
import type { FilaDelRegistro, NovedadDelParte, ParteDiario, TipoDeAmpliacion } from "./parteYRegistro.ts";
import type { DatosDePersona } from "./personas.ts";
import { nombraAUnaPersona } from "./personasEnTextos.ts";
import type {
  DatosDelParteEmitido,
  DatosDelRegistroEmitido,
  FilaEmitida,
  NovedadEmitida,
} from "./plantillasALaCnrt.ts";
import { MARCA_A_MANO, type ReservaDelSuceso, type TextoDelDocumento } from "./reservasAMano.ts";
import type { DecisionSobreElEnvio } from "./validacionDeEnvio.ts";

// --- Contenido de cada documento ------------------------------------------------------------------------------------

const NOMBRES_DE_AMPLIACION: Record<TipoDeAmpliacion, string> = {
  inicio_de_trabajos: "Inicio de los trabajos",
  normalizacion: "Normalización",
  expediente_presentado: "Expediente presentado",
  informe_firmado: "Informe de investigación firmado",
  medida_cumplida: "Medida cumplida",
  medida_verificada: "Medida verificada",
  cierre: "Cierre del suceso",
};

/** `linea` es el nombre de la línea, no su identificador: sale en el encabezado del documento. */
type Encabezado = { empresa: string; linea: string; corte: Date; leidoEn: Date };

const encabezado = (e: Encabezado) => ({
  empresa: e.empresa,
  linea: e.linea,
  corte: e.corte.toISOString(),
  leidoEn: e.leidoEn.toISOString(),
});

const nombreDeGravedad = (id: string) => gravedad(id)?.nombre ?? id;

/**
 * El número de un suceso en el documento. Cada empresa numera los suyos por línea y año (`siguienteNumero`): el que cargó
 * otra sale con ella al lado («BEL-2027-0042 (contratista)»), porque dos sucesos distintos pueden tener el mismo.
 */
const numeroEnElDocumento = (numero: string, empresa: string, delDocumento: string) =>
  empresa === delDocumento ? numero : `${numero} (${empresa})`;

const novedadEmitida = (n: NovedadDelParte, numero: string): NovedadEmitida => ({
  numero,
  hora: n.horaSuceso,
  ramal: n.ramal,
  km: n.km,
  clase: n.clase,
  tipologia: nombreDeTipologia(n.categoria, n.subtipo),
  gravedad: nombreDeGravedad(n.gravedad),
  interrumpe: n.interrumpe,
  victimas: { ...n.victimas },
  normalizadoEn: n.normalizadoEn,
  cerradoEn: n.cerradoEn,
});

/**
 * Lo que lleva el parte (formulario SO-PE-001/01): los nombres de los catálogos van escritos, así un cambio de catálogo no
 * altera un parte ya emitido. Ley 25.326 y SO-001 IV.3.1.4: de las personas, solo cuántas víctimas; ningún texto libre.
 */
export function datosDelParteEmitido(
  parte: ParteDiario,
  /** `empresaDe`: la que cargó cada suceso, por su id. */
  e: Encabezado & { empresaDe: ReadonlyMap<string, string> },
): DatosDelParteEmitido {
  const numero = (n: { sucesoId: string; numero: string }) =>
    numeroEnElDocumento(n.numero, e.empresaDe.get(n.sucesoId) ?? e.empresa, e.empresa);
  return {
    ...encabezado(e),
    dia: parte.dia,
    novedadesDelDia: parte.novedadesDelDia.map((n) => novedadEmitida(n, numero(n))),
    novedadesAnteriores: parte.novedadesAnteriores.map((n) => novedadEmitida(n, numero(n))),
    ampliaciones: parte.ampliaciones.map((a) => ({
      numero: numero(a),
      tipo: NOMBRES_DE_AMPLIACION[a.tipo],
      en: a.en,
    })),
    cortesDeVia: parte.cortesDeVia.map((c) => ({
      numero: numero(c),
      ramal: c.ramal,
      km: c.km,
      desde: c.desde,
      minutos: c.minutos,
    })),
  };
}

/** Una fila del registro con lo que el documento necesita además: quién cargó el suceso y si ya se normalizó al corte. */
export type FilaParaEmitir = FilaDelRegistro & {
  empresa: string;
  normalizadoEn: string | null;
  /** El informe de investigación del que salen las causas. */
  informeId: string | null;
};

/**
 * Un texto libre del registro que salió reservado: el del suceso `numero`, en ese campo. `aMano`: alguno de los de ese campo lo
 * reservó una persona al emitir (T1-494); si falta, los tapó todos el filtro.
 */
export type TextoReservado = { numero: string; campo: "causas" | "medidas"; aMano?: true };

/**
 * Lo que lleva el registro (técnico 8.4.1; contrato 7.6.5.1): los siete campos de cada suceso. Las causas y las medidas son
 * texto libre: el que nombra a una persona del suceso, o trae su documento, legajo, contacto o domicilio, sale como
 * «[reservado]» (Ley 25.326, arts. 4 y 10; SO-001 IV.3.1.4) y queda en `reservados`, para que quien emite lo sepa antes de
 * enviarlo: incompleto cuenta como no presentado (contrato 24). Qué reconoce y qué no, en `personasEnTextos.ts`. Lo que quien
 * emite marcó en `reservas` sale como «[reservado] a mano»; con `enClaro` no se marca, y el filtro lo mira igual. Lo que no se
 * tapó queda en `enClaro`, para compararlo con lo reservado (T1-559).
 */
export function datosDelRegistroEmitido(
  filas: readonly FilaParaEmitir[],
  e: Encabezado & {
    semestre: { numero: number; desde: string; hasta: string };
    personasDe: ReadonlyMap<string, readonly DatosDePersona[]>;
    reservas?: readonly ReservaDelSuceso[];
  },
): { datos: DatosDelRegistroEmitido; reservados: TextoReservado[]; enClaro: TextoDelDocumento[] } {
  const reservados: TextoReservado[] = [];
  const enClaro: TextoDelDocumento[] = [];
  // Una medida se reconoce por su id; una causa, que no tiene, por su suceso (lleva un solo informe) y su texto.
  const claveDe = (campo: TextoReservado["campo"], de: string, valor: string) => JSON.stringify([campo, de, valor]);
  const aMano = new Set(
    (e.reservas ?? [])
      .filter((r) => !r.enClaro)
      .map((r) => claveDe(r.campo, r.campo === "medidas" ? r.id : r.sucesoId, r.texto)),
  );
  const emitida = (f: FilaParaEmitir): FilaEmitida => {
    const numero = numeroEnElDocumento(f.numero, f.empresa, e.empresa);
    const personas = e.personasDe.get(f.sucesoId) ?? [];
    // El número y el km los cita el propio registro: un legajo igual a ellos no los reserva.
    const publicos = [f.numero, decimalArgentino(f.lugar.km, 3)];
    const texto = (valor: string, campo: TextoReservado["campo"], id: string) => {
      const marcado = aMano.has(claveDe(campo, campo === "medidas" ? id : f.sucesoId, valor));
      if (!marcado && !nombraAUnaPersona(valor, personas, publicos)) {
        enClaro.push({ sucesoId: f.sucesoId, numero, campo, id, texto: valor });
        return valor;
      }
      let reservado = reservados.find((r) => r.numero === numero && r.campo === campo);
      if (!reservado) {
        reservado = { numero, campo };
        reservados.push(reservado);
      }
      if (!marcado) return MARCA_DE_RESERVADO;
      reservado.aMano = true;
      return MARCA_A_MANO;
    };
    return {
      numero,
      fecha: f.fecha,
      ramal: f.lugar.ramal,
      km: f.lugar.km,
      registro: f.tipologia.registro,
      clase: f.tipologia.clase,
      tipologia: nombreDeTipologia(f.tipologia.categoria, f.tipologia.subtipo),
      gravedad: nombreDeGravedad(f.tipologia.gravedad),
      causas: f.causasPresuntas?.map((c) => texto(c, "causas", f.informeId ?? "")) ?? null,
      consecuencias: {
        victimas: { ...f.consecuencias.victimas },
        conTerceros: f.consecuencias.conTerceros,
        interrumpe: f.consecuencias.interrumpe,
        interrupcionMinutos: f.consecuencias.interrupcionMinutos,
        normalizadoEn: f.normalizadoEn,
        danosViaM: f.consecuencias.danosViaM,
        marcas: { ...f.consecuencias.marcas },
      },
      medidas: f.medidasAdoptadas.map((m) => ({
        descripcion: texto(m.descripcion, "medidas", m.medidaId),
        cumplidaEn: m.cumplidaEn,
        verificadaEn: m.verificadaEn,
      })),
      informeConjunto: f.informeConjunto && {
        version: f.informeConjunto.version,
        firmadoEn: f.informeConjunto.firmadoEn,
      },
    };
  };
  return { datos: { ...encabezado(e), semestre: { ...e.semestre }, filas: filas.map(emitida) }, reservados, enClaro };
}

// --- Envío ----------------------------------------------------------------------------------------------------------

export type EnvioDelDocumento = {
  enviadoEn: Date;
  canal: string;
  destinatario: string;
  constancia: string;
};

const MINUTO_MS = 60_000;

/**
 * El envío de un documento emitido (SO-PE-001 V.1.12: por correo; contrato 7.6.5.1): por un canal escrito, a quién, con qué
 * constancia y a qué hora. No pudo salir antes de emitirse (al minuto, que es lo que muestra un correo) ni a futuro, salvo
 * el margen de reloj de los demás envíos. Todos los errores juntos, con 422.
 */
export function validarEnvioDelDocumento(
  e: EnvioDelDocumento,
  contexto: { emitidoEn: Date; ahora: Date },
): { canal: CanalDeComunicacion; destinatario: string; constancia: string } {
  const errores: { campo: string; mensaje: string }[] = [];
  if (!Object.hasOwn(CANALES_DE_COMUNICACION, e.canal)) {
    errores.push({ campo: "canal", mensaje: "Tiene que ser un canal escrito: correo, nota o TAD" });
  }
  const minutoDeEmision = Math.floor(contexto.emitidoEn.getTime() / MINUTO_MS) * MINUTO_MS;
  if (e.enviadoEn.getTime() < minutoDeEmision) {
    errores.push({ campo: "enviadoEn", mensaje: "No puede ser anterior a la emisión del documento" });
  } else if (e.enviadoEn.getTime() > contexto.ahora.getTime() + MARGEN_DE_REGISTRO_MS) {
    errores.push({ campo: "enviadoEn", mensaje: "No puede ser a futuro" });
  }
  const destinatario = e.destinatario.trim();
  const constancia = e.constancia.trim();
  if (!destinatario) errores.push({ campo: "destinatario", mensaje: "Falta a quién (dirección o mesa) se envió" });
  if (!constancia) {
    errores.push({ campo: "constancia", mensaje: "Falta la constancia: el acuse, el número de trámite o de nota" });
  }
  if (errores.length > 0) {
    throw new ErrorDeDominio({ codigo: "envio-invalido", titulo: "El envío no es válido", estado: 422, errores });
  }
  return { canal: e.canal as CanalDeComunicacion, destinatario, constancia };
}

/** Un envío registrado del período, con lo que se decidió sobre él. */
export type EnvioRegistrado = {
  enviadoEn: Date;
  registradoEn: Date;
  /** Trae el archivo que prueba el envío (el acuse, el correo enviado). */
  conArchivo: boolean;
  decision: DecisionSobreElEnvio | null;
  /** La decisión es la que se admite después de un rechazo del período (T1-474). */
  trasUnRechazo: boolean;
  /** Cuándo se anuló: queda en el historial y no cumple nada. */
  anuladoEn: Date | null;
};

/**
 * Por qué dejó de valer un envío, a la vista de la CNRT (T1-474; contrato 7.6.5.1 y 24): sin esto vería un período que pasa
 * de cumplido a vencido sin explicación. Es una lista cerrada, así no lleva nada de quien la carga (Ley 25.326). La
 * misma lista está en la migración 0034. Dos dicen que el documento nunca se mandó, y sin otro envío la CNRT deja de verlo
 * (`documentosEnviados.ts`, T1-553).
 */
export const CAUSAS_DE_ANULACION = ["rebotado", "cargado_por_error", "documento_equivocado", "otra"] as const;

export type CausaDeAnulacion = (typeof CAUSAS_DE_ANULACION)[number];

/** Contrato 24: la causa es obligatoria. 422 si falta o no es de la lista. */
export function validarCausaDeLaAnulacion(causa: string | null | undefined): CausaDeAnulacion {
  const valida = CAUSAS_DE_ANULACION.find((c) => c === causa);
  if (valida) return valida;
  throw new ErrorDeDominio({
    codigo: "anulacion-sin-causa",
    titulo: "Anular el envío exige una causa",
    estado: 422,
    errores: [
      { campo: "causa", mensaje: "Elegí por qué no vale: rebotó, cargado por error, documento equivocado u otra" },
    ],
  });
}

/**
 * Por qué se anula un envío (T1-452; contrato 24): sin él, el período figuraría como presentado y después no, sin que nadie
 * sepa por qué. 422 si falta o no explica nada.
 */
export function validarMotivoDeLaAnulacion(motivo: string | undefined): string {
  const limpio = motivo?.trim() ?? "";
  if (limpio.length < LARGO_MINIMO_DEL_FUNDAMENTO) {
    throw new ErrorDeDominio({
      codigo: "anulacion-sin-motivo",
      titulo: "Anular el envío exige un motivo",
      estado: 422,
      errores: [
        {
          campo: "motivo",
          mensaje: `Explicá por qué el envío no vale (al menos ${LARGO_MINIMO_DEL_FUNDAMENTO} caracteres)`,
        },
      ],
    });
  }
  return limpio;
}

/**
 * `pendiente`: sin enviar; `a_validar`: enviado y registrado, pero la hora declarada en plazo la tiene que aprobar otra
 * persona. Ninguno de los dos cuenta como cumplido.
 */
export type EstadoDeLaRemision = "pendiente" | "vencida" | "a_validar" | "cumplida" | "cumplida_tarde";

export type CumplimientoDeLaRemision = { estado: EstadoDeLaRemision; cumplidaEn: Date | null; aValidarEn: Date | null };

/** La hora comprobada: la declarada si se registró en el momento o se aprobó; si no, la del registro. */
const horaComprobada = (e: EnvioRegistrado) =>
  !esEnvioRetroactivo(e.enviadoEn, e.registradoEn) || e.decision === "aprobada" ? e.enviadoEn : e.registradoEn;

/** Validarlo cambia algo: no está anulado, se cargó después del plazo, con archivo y una hora declarada en plazo, y nadie decidió. */
const esEnvioAValidar = (e: EnvioRegistrado, vence: Date) =>
  e.anuladoEn === null &&
  e.decision === null &&
  e.conArchivo &&
  e.enviadoEn.getTime() <= vence.getTime() &&
  horaComprobada(e).getTime() > vence.getTime();

/**
 * Los envíos del período que otra persona puede validar. Con un rechazo no se prueba con otra persona hasta que alguien
 * apruebe: solo si el envío rechazado se anuló, se decide una vez más, sobre uno registrado después de anularlo (T1-474;
 * contrato 24). Esa decisión es la única, aunque se apruebe y después se anule. La base lo exige también (0034).
 */
export function enviosAValidar<E extends EnvioRegistrado>(envios: readonly E[], vence: Date): E[] {
  const candidatos = envios.filter((e) => esEnvioAValidar(e, vence));
  const rechazado = envios.find((e) => e.decision === "rechazada");
  if (!rechazado) return candidatos;
  const { anuladoEn } = rechazado;
  if (!anuladoEn || envios.some((e) => e.trasUnRechazo)) return [];
  return candidatos.filter((e) => e.registradoEn.getTime() >= anuladoEn.getTime());
}

/**
 * Cómo está la remisión de un período con todos sus envíos (técnico 8.4.1; contrato 7.6.5.1; anexo IV 5.5; SO-PE-001
 * V.1.12): cumple el primero, a su hora comprobada; un reenvío no la empeora. Un envío anulado no cumple nada, pero su
 * rechazo sigue contando (`enviosAValidar`): así anular, por sí solo, nunca mejora cómo está el período.
 */
export function cumplimientoDeLaRemision(
  envios: readonly EnvioRegistrado[],
  vence: Date,
  ahora: Date,
): CumplimientoDeLaRemision {
  const vigentes = envios.filter((e) => e.anuladoEn === null);
  if (vigentes.length === 0) {
    return { estado: ahora.getTime() > vence.getTime() ? "vencida" : "pendiente", cumplidaEn: null, aValidarEn: null };
  }
  const cumplidaEn = new Date(Math.min(...vigentes.map((e) => horaComprobada(e).getTime())));
  if (cumplidaEn.getTime() <= vence.getTime()) return { estado: "cumplida", cumplidaEn, aValidarEn: null };
  const aValidar = enviosAValidar(envios, vence);
  if (aValidar.length === 0) return { estado: "cumplida_tarde", cumplidaEn, aValidarEn: null };
  return {
    estado: "a_validar",
    cumplidaEn: null,
    aValidarEn: new Date(Math.min(...aValidar.map((e) => e.enviadoEn.getTime()))),
  };
}
