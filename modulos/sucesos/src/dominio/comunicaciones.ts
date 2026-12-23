// Comunicaciones del suceso con efecto ante una autoridad o un tercero, con su texto y la constancia de lo enviado
// (T1-73; REQ-SUC-006, REQ-SUC-026 y REQ-SUC-028). Reglas puras: los casos de uso de `aplicacion/comunicaciones.ts`
// las aplican dentro de la transacción.
//
// - Contrato 24.3.1 (y 4.1.1 inc. 20): el hecho relevante se informa al Concedente y a la CNRT dentro de las 24 h de
//   conocido; la comunicación que sale con hora y constancia cumple el reloj.
// - CCT LF art. 34 y CCT UF (anexo 4 de los PBCP; Res. SRT 558/2009 y 65/2011): el arrollamiento se comunica al
//   registro habilitado por la CNRT y se denuncia de inmediato a la ART.
// - Acuerdo Marco SOFSE–BCyL 2014, arts. 7 y 8: el suceso con un tren de pasajeros se informa a la Autoridad de
//   Control con copia al operador de pasajeros.
//
// El texto lo redacta el sistema con los datos del suceso que no son personales (número, ramal y km, horas, tipología,
// gravedad, víctimas como cantidades, interrupción, motivos y el convenio): nunca nombres, documentos, legajos ni
// contactos (Ley 25.326; SO-001 IV.3.1.4). La constancia es la huella SHA-256 del texto enviado (`huellaDelTexto`).
import { decimalArgentino, fechaHoraArgentina } from "@crm/informes";
import { ErrorDeDominio } from "@crm/nucleo";
import { type Categoria, type Clase, type Gravedad, gravedad, nombreDeTipologia, type Victimas } from "./catalogos.ts";
import { type Destino, NORMA_ARROLLAMIENTOS } from "./derivacion.ts";

export type TipoDeComunicacionConConstancia = "hecho_relevante" | "arrollamiento" | "informe_pasajeros";

export const TIPOS_DE_COMUNICACION: readonly TipoDeComunicacionConConstancia[] = [
  "hecho_relevante",
  "arrollamiento",
  "informe_pasajeros",
];

/** El destinatario principal o quien recibe copia (Acuerdo Marco art. 7: «dar copia» al operador). */
export type PapelDelDestino = "destinatario" | "copia";

export type DestinoDeLaComunicacion = { destino: Destino; papel: PapelDelDestino };

export type DefinicionDeComunicacion = {
  nombre: string;
  norma: string;
  destinos: readonly DestinoDeLaComunicacion[];
};

export const COMUNICACIONES: Record<TipoDeComunicacionConConstancia, DefinicionDeComunicacion> = {
  // Contrato 24.3.1: «informar al Concedente y a la Autoridad de Control» dentro de las 24 h.
  hecho_relevante: {
    nombre: "Hecho relevante",
    norma: "Contrato 24.3.1 y 4.1.1 inc. 20",
    destinos: [
      { destino: "concedente", papel: "destinatario" },
      { destino: "cnrt", papel: "destinatario" },
    ],
  },
  // CCT LF art. 34: comunicar al registro habilitado por la CNRT y denuncia inmediata a la ART.
  arrollamiento: {
    nombre: "Arrollamiento",
    norma: NORMA_ARROLLAMIENTOS,
    destinos: [
      { destino: "registro_arrollamientos_cnrt", papel: "destinatario" },
      { destino: "art", papel: "destinatario" },
    ],
  },
  // Acuerdo Marco SOFSE–BCyL 2014, arts. 7 y 8: informar a la Autoridad de Control y dar copia a SOFSE.
  informe_pasajeros: {
    nombre: "Informe del suceso con tren de pasajeros",
    norma: "Acuerdo Marco SOFSE–BCyL 2014, arts. 7 y 8",
    destinos: [
      { destino: "cnrt", papel: "destinatario" },
      { destino: "operador_pasajeros", papel: "copia" },
    ],
  },
};

/** Canales escritos: los que dejan constancia del texto enviado (el teléfono o la radio no). */
export const CANALES_DE_COMUNICACION = {
  correo_electronico: "Correo electrónico",
  nota: "Nota presentada en mesa de entradas",
  tramites_a_distancia: "Trámites a Distancia (TAD / GDE)",
} as const;

export type CanalDeComunicacion = keyof typeof CANALES_DE_COMUNICACION;

export const esTipoDeComunicacion = (valor: string): valor is TipoDeComunicacionConConstancia =>
  (TIPOS_DE_COMUNICACION as readonly string[]).includes(valor);

/** Los datos no personales del suceso con los que se redacta la comunicación. */
export type DatosDeLaComunicacion = {
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  horaSuceso: Date;
  horaConocimiento: Date;
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  gravedad: Gravedad;
  /** Cantidades, nunca identidades (Ley 25.326). */
  victimas: Victimas;
  interrumpe: boolean;
  afectaViaPrincipal: boolean | null;
  /** Identificación del tren (número de servicio), no de su personal. */
  tren: string | null;
  motivos: readonly string[];
  /** El convenio del tren de pasajeros, si el suceso está vinculado (REQ-SUC-028). */
  convenio: { nombre: string; operador: string; tren: string } | null;
};

export type TextoDeLaComunicacion = { asunto: string; texto: string };

const km = (valor: number) => decimalArgentino(valor, 3);
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

const RESERVA =
  "Los datos personales de las personas involucradas son reservados (Ley 25.326): se entregan por separado a quien " +
  "esté autorizado a recibirlos.";

function interrupcion(d: DatosDeLaComunicacion): string {
  if (!d.interrumpe) return "no";
  return d.afectaViaPrincipal === true ? "sí, en la vía principal" : "sí";
}

/** Las líneas del suceso que van en toda comunicación: qué, dónde, cuándo y con qué consecuencias. */
function datosDelSuceso(d: DatosDeLaComunicacion): string[] {
  const v = d.victimas;
  return [
    `Suceso: ${d.numero}`,
    `Ubicación: línea ${d.linea}, ramal ${d.ramal}, km ${km(d.km)}`,
    `Fecha y hora del suceso: ${fechaHoraArgentina(d.horaSuceso)}`,
    `Toma de conocimiento: ${fechaHoraArgentina(d.horaConocimiento)}`,
    `Tipología: ${nombreDeTipologia(d.categoria, d.subtipo)} (${d.clase})`,
    `Gravedad: ${gravedad(d.gravedad)?.nombre ?? d.gravedad}`,
    `Víctimas: ${plural(v.fatales, "fatal", "fatales")}, ${plural(v.heridosGraves, "herido grave", "heridos graves")}, ${plural(v.heridosLeves, "herido leve", "heridos leves")}`,
    `Interrupción de la circulación: ${interrupcion(d)}`,
    ...(d.tren ? [`Tren: ${d.tren}`] : []),
  ];
}

const sinConvenio = () =>
  new ErrorDeDominio({
    codigo: "suceso-sin-convenio",
    titulo: "El suceso no está vinculado a un convenio de pasajeros",
    detalle: "Vinculá el suceso al convenio que corresponde: el informe a la CNRT sale con copia a su operador",
  });

/**
 * Redacta el asunto y el texto de la comunicación con los datos no personales del suceso. Determinista: los mismos
 * datos dan el mismo texto y la misma huella, así quien envía confirma que sale lo que leyó.
 */
export function redactarComunicacion(
  tipo: TipoDeComunicacionConConstancia,
  d: DatosDeLaComunicacion,
): TextoDeLaComunicacion {
  const def = COMUNICACIONES[tipo];
  const asunto = `${def.nombre} · suceso ${d.numero} · ${d.linea}, ramal ${d.ramal}, km ${km(d.km)}`;
  const cuerpo = (introduccion: string, extra: string[], cierre: string[] = []) =>
    [introduccion, "", ...datosDelSuceso(d), ...extra, "", ...cierre, RESERVA, "", `Norma: ${def.norma}`].join("\n");
  switch (tipo) {
    case "hecho_relevante":
      return {
        asunto,
        texto: cuerpo(
          "Se informa, en los términos de la cláusula 24.3.1 del contrato de concesión, el siguiente hecho relevante.",
          [`Motivos: ${d.motivos.join("; ")}`],
        ),
      };
    case "arrollamiento":
      return {
        asunto,
        texto: cuerpo(
          "Se comunica el arrollamiento ocurrido con un tren de la concesión, con el conductor identificado por la " +
            "empresa, a los efectos del CCT LF art. 34 y del CCT UF (registro de arrollamientos y denuncia a la ART).",
          [],
          ["El conductor queda sujeto a la evaluación psicofísica y al seguimiento que fija el convenio colectivo."],
        ),
      };
    case "informe_pasajeros": {
      const c = d.convenio;
      if (!c) throw sinConvenio();
      return {
        asunto,
        texto: cuerpo(
          "Se informa a la Autoridad de Control el suceso con un tren de pasajeros, en los términos de los arts. 7 y 8 " +
            "del Acuerdo Marco SOFSE–BCyL 2014.",
          [`Convenio: ${c.nombre}`, `Tren de pasajeros: ${c.tren}`],
          [`Copia: ${c.operador}`],
        ),
      };
    }
  }
}

export type EnvioADestino = {
  destino: string;
  destinatario: string;
  /** Nota libre sobre la recepción (T1-73): se guarda, pero no prueba nada (T1-172). */
  constancia?: string | null;
  /** Evidencia del suceso con su huella que prueba el envío a ese destino (T1-172): el acuse o el comprobante. */
  evidenciaId?: string | null;
};

export type EnvioDeComunicacion = {
  canal: string;
  enviadaEn: Date;
  envios: readonly EnvioADestino[];
};

export type EnvioValidado = {
  destino: Destino;
  papel: PapelDelDestino;
  destinatario: string;
  constancia: string | null;
};

/**
 * Valida el envío: un canal escrito, la hora entre el suceso y ahora, y uno por cada destino de la comunicación, con
 * su destinatario (dirección, mesa de entradas) y la constancia de recepción si ya se tiene. 422 con todo junto.
 */
export function validarEnvioDeComunicacion(
  e: EnvioDeComunicacion,
  contexto: { tipo: TipoDeComunicacionConConstancia; horaSuceso: Date; ahora: Date },
): EnvioValidado[] {
  const errores: { campo: string; mensaje: string }[] = [];
  const def = COMUNICACIONES[contexto.tipo];
  if (!Object.hasOwn(CANALES_DE_COMUNICACION, e.canal)) {
    errores.push({ campo: "canal", mensaje: "Tiene que ser un canal escrito: correo, nota o TAD" });
  }
  const t = e.enviadaEn.getTime();
  if (Number.isNaN(t)) errores.push({ campo: "enviadaEn", mensaje: "La hora del envío no es válida" });
  else if (t < contexto.horaSuceso.getTime()) {
    errores.push({ campo: "enviadaEn", mensaje: "No puede ser anterior al suceso" });
  } else if (t > contexto.ahora.getTime() + MARGEN_DE_REGISTRO_MS) {
    errores.push({ campo: "enviadaEn", mensaje: "No puede ser a futuro" });
  }
  const esperados = def.destinos.map((d) => d.destino as string);
  const pedidos = e.envios.map((x) => x.destino);
  const mismos =
    pedidos.length === esperados.length &&
    new Set(pedidos).size === pedidos.length &&
    pedidos.every((p) => esperados.includes(p));
  if (!mismos) {
    errores.push({
      campo: "envios",
      mensaje: `Va una vez a cada destino de la comunicación: ${esperados.join(", ")}`,
    });
  }
  const validados: EnvioValidado[] = [];
  for (const { destino, papel } of def.destinos) {
    const envio = e.envios.find((x) => x.destino === destino);
    if (!envio) continue;
    const destinatario = envio.destinatario?.trim() ?? "";
    if (!destinatario) {
      errores.push({ campo: `envios.${destino}.destinatario`, mensaje: "Falta a quién (dirección o mesa) se envió" });
    }
    validados.push({ destino, papel, destinatario, constancia: envio.constancia?.trim() || null });
  }
  if (errores.length) {
    throw new ErrorDeDominio({ codigo: "comunicacion-invalida", titulo: "El envío no es válido", errores });
  }
  return validados;
}

// --- Cumplimiento del reloj por el envío (T1-172) ------------------------------------------------------------------

/**
 * Margen entre la hora declarada del envío y su registro: la carga y la diferencia de relojes. Más que eso, el envío es
 * retroactivo. Sin artículo del pliego (contrato 24.3.1 fija las 24 h, no un margen de carga): plan/decisiones.md,
 * 2026-12-01 (T1-172), pendiente de validar con el asesor. También acota cuánto puede adelantarse a la hora del
 * servidor.
 */
export const MARGEN_DE_REGISTRO_MS = 15 * 60 * 1000;

const INSTANTE_CON_ZONA = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * Un instante ISO 8601 con zona (`Z` u offset), o null. Sin zona la hora depende del reloj de quien la lee, y la hora
 * del envío decide si el hecho relevante salió en plazo (contrato 24.3.1). Rechaza las fechas que no existen.
 */
export function instanteConZona(valor: unknown): Date | null {
  if (typeof valor !== "string") return null;
  const partes = INSTANTE_CON_ZONA.exec(valor);
  if (!partes) return null;
  const [, anio, mes, dia, hora, minuto, segundo] = partes.map(Number);
  const civil = new Date(Date.UTC(anio as number, (mes as number) - 1, dia as number));
  const existe =
    civil.getUTCFullYear() === anio &&
    civil.getUTCMonth() === (mes as number) - 1 &&
    civil.getUTCDate() === dia &&
    (hora as number) < 24 &&
    (minuto as number) < 60 &&
    (Number.isNaN(segundo) || (segundo as number) < 60);
  const instante = new Date(valor);
  return existe && !Number.isNaN(instante.getTime()) ? instante : null;
}

/** El instante con zona, o 422 con el campo y un mensaje que pide la zona horaria. */
export function exigirInstanteConZona(valor: unknown, campo: string): Date {
  const instante = instanteConZona(valor);
  if (instante) return instante;
  throw new ErrorDeDominio({
    codigo: "comunicacion-invalida",
    titulo: "El envío no es válido",
    errores: [
      {
        campo,
        mensaje:
          "Tiene que ser un instante ISO 8601 con zona horaria: Z o un offset como -03:00 (2027-07-08T11:30:00-03:00)",
      },
    ],
  });
}

/** El envío se registró más de `MARGEN_DE_REGISTRO_MS` después de la hora que declara (contrato 24.3.1). */
export const esEnvioRetroactivo = (enviadaEn: Date, registradoEn: Date) =>
  registradoEn.getTime() - enviadaEn.getTime() > MARGEN_DE_REGISTRO_MS;

/**
 * Por qué el reloj quedó cumplido a esa hora: lo guarda el historial de cumplimientos (0028). Los `_a_validar` (0029)
 * son un envío retroactivo con la evidencia de cada destino: la hora declarada queda a validar por una persona. Los
 * `validacion_` (0030, T1-358) son lo que esa persona decidió, con cada destino ya decidido.
 */
export type MotivoDelCumplimiento =
  | "envio"
  | "envio_retroactivo_sin_constancia"
  | "constancia_asociada"
  | "envio_retroactivo_a_validar"
  | "constancia_asociada_a_validar"
  | "validacion_aprobada"
  | "validacion_rechazada";

/** Si el motivo deja el cumplimiento «a validar»: ni cumplido ni vencido hasta que lo valide una persona (0029). */
export const esMotivoAValidar = (motivo: string) =>
  motivo === "envio_retroactivo_a_validar" || motivo === "constancia_asociada_a_validar";

/**
 * Si validar la hora declarada de un envío retroactivo cambiaría algo (contrato 24.3.1: comunicado dentro de las 24 h):
 * solo cuando la hora declarada cae en plazo y el cumplimiento comprobado (el registro) no. Si el registro ya cumple,
 * es verdad sin validar nada; si la declarada tampoco cae en plazo, validarla no lo pone en plazo. El vencimiento es
 * inclusivo, como `enPlazo` (`cumplido <= vence`) y el estado del tablero (`estadoDelRelojGuardado`).
 */
export const validarCambiaElPlazo = (e: { enviadaEn: Date; cumplidoEn: Date; vence: Date }) =>
  e.enviadaEn.getTime() <= e.vence.getTime() && e.cumplidoEn.getTime() > e.vence.getTime();

/**
 * A qué hora cumple el reloj del hecho relevante un envío (contrato 24.3.1: lo prueba la constancia, no lo que declara
 * quien registra). No retroactivo, a su hora. Retroactivo sin constancia, a la hora del registro, aunque para entonces
 * el reloj ya hubiera vencido. Retroactivo con constancia (una evidencia del suceso con huella por cada destino):
 * - si la hora del registro ya está dentro del plazo (`vence`, inclusivo), cumple a esa hora con el motivo normal
 *   (`envio`): es verdad sin validar nada (segunda revisión de la PR #384);
 * - si la hora declarada daría en plazo y la del registro no, queda «a validar» (`aValidarEn`, la hora declarada): el
 *   sistema no sabe qué prueba la evidencia (un archivo subido hoy no prueba un envío de ayer), así que el reloj no se
 *   da por cumplido en plazo ni por vencido hasta que otro usuario lo valide; mientras tanto guarda, como cumplimiento
 *   comprobado, la hora del registro (revisión de la PR #384);
 * - si tampoco la declarada daría en plazo, cumple tarde a la hora del registro, con el motivo normal.
 * Sin `vence` (no se conoce el plazo) no se puede saber si el registro cumple: con constancia queda a validar.
 */
export function cumplimientoDelEnvio(e: {
  enviadaEn: Date;
  registradoEn: Date;
  conConstancia: boolean;
  vence?: Date;
}): {
  cumplidoEn: Date;
  motivo: MotivoDelCumplimiento;
  aValidarEn?: Date;
} {
  if (!esEnvioRetroactivo(e.enviadaEn, e.registradoEn)) return { cumplidoEn: e.enviadaEn, motivo: "envio" };
  if (!e.conConstancia) return { cumplidoEn: e.registradoEn, motivo: "envio_retroactivo_sin_constancia" };
  if (e.vence && !validarCambiaElPlazo({ enviadaEn: e.enviadaEn, cumplidoEn: e.registradoEn, vence: e.vence })) {
    return { cumplidoEn: e.registradoEn, motivo: "envio" };
  }
  return { cumplidoEn: e.registradoEn, motivo: "envio_retroactivo_a_validar", aValidarEn: e.enviadaEn };
}

/**
 * La evidencia se cargó antes de la hora declarada del envío, más allá del margen de carga y de reloj
 * (`MARGEN_DE_REGISTRO_MS`): no puede ser el acuse ni el comprobante de ese envío (contrato 24.3.1). Dentro del margen
 * es la diferencia de relojes entre el cliente de correo y el servidor, y vale.
 */
export const cargadaAntesDelEnvio = (cargadaEn: Date, enviadaEn: Date | null) =>
  enviadaEn !== null && cargadaEn.getTime() < enviadaEn.getTime() - MARGEN_DE_REGISTRO_MS;

// --- Datos reservados como tokens (T1-172) ---------------------------------------------------------------------------

/** Una palabra: letras y dígitos, con puntuación interna que no la corta (`L-1234`, `24.3.1`, `210,500`, `a@b.ar`). */
const TOKEN = /[\p{L}\p{N}]+(?:[.,\-/_@+'][\p{L}\p{N}]+)*/gu;

const tokens = (texto: string): string[] =>
  texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es")
    .match(TOKEN) ?? [];

/** La secuencia de tokens `buscada` aparece entera y seguida dentro de `en`. */
function contiene(en: readonly string[], buscada: readonly string[]): boolean {
  if (buscada.length === 0) return false;
  for (let i = 0; i + buscada.length <= en.length; i++) {
    if (buscada.every((t, j) => en[i + j] === t)) return true;
  }
  return false;
}

/**
 * Los datos no personales que la comunicación cita por sí misma: el número del suceso, el km y la norma. Un legajo o
 * un documento que coincide con uno de ellos no es lo que el texto dice (Ley 25.326 protege a la persona, no al número).
 */
export function datosPublicosDeLaComunicacion(
  tipo: TipoDeComunicacionConConstancia,
  d: Pick<DatosDeLaComunicacion, "numero" | "km">,
): string[] {
  return [d.numero, km(d.km), COMUNICACIONES[tipo].norma];
}

/**
 * Si el texto lleva alguno de los datos personales reservados del suceso (Ley 25.326; SO-001 IV.3.1.4), comparado por
 * palabras completas sin distinguir mayúsculas, acentos ni espacios: «2027» no está en «BEL-2027-0042» ni «500» en
 * «210,500». Un dato con dígitos (legajo, documento) que coincide con un dato público de la comunicación (número, km,
 * norma) no cuenta: si no, el legajo «2014» bloquearía para siempre el informe del Acuerdo Marco 2014. Los datos de
 * menos de 3 caracteres no se buscan.
 */
export function contieneDatosReservadosEnLaComunicacion(
  texto: string,
  reservados: readonly (string | null)[],
  publicos: readonly string[],
): boolean {
  const delTexto = tokens(texto);
  const deLosPublicos = publicos.map(tokens);
  return reservados.some((dato) => {
    if (!dato) return false;
    const buscado = tokens(dato);
    if (buscado.join(" ").length < 3) return false;
    const esNumerico = /\p{N}/u.test(dato);
    if (esNumerico && deLosPublicos.some((p) => contiene(p, buscado))) return false;
    return contiene(delTexto, buscado);
  });
}
