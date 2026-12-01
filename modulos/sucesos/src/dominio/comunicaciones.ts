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

export type EnvioADestino = { destino: string; destinatario: string; constancia?: string | null };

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
  } else if (t > contexto.ahora.getTime()) errores.push({ campo: "enviadaEn", mensaje: "No puede ser a futuro" });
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
