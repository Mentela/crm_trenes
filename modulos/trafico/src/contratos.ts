// Lo único que otro módulo puede importar de tráfico (ADR 0001 y 0009): los eventos que publica, con su nombre,
// versión y forma, y los tipos públicos de la decisión del sistema. Solo tipos y constantes: nada de implementación.
// La documentación de cada evento está en SPEC.md. Un suscriptor de otro módulo valida los datos por nombre con su
// propio esquema y tolera campos de más (ADR 0009 §3).
import type { Evento } from "@crm/eventos";
import type { DecisionDeSistema, FaltaDelAviso } from "./dominio/catalogos.ts";
import type { EstadoDeCirculacion, FuenteDeTransicion, Pertenencia } from "./dominio/circulaciones.ts";
import type { CambioPorLaCorreccion } from "./dominio/correcciones.ts";
import type { Hito } from "./dominio/reloj.ts";
import type { MotivoDelDescarte, TipoDeTren } from "./dominio/surcos.ts";
import type { CambioDeLado } from "./dominio/tomaDePosesion.ts";

export type { DecisionDeSistema, FaltaDelAviso, LineaDeLaConcesion } from "./dominio/catalogos.ts";
export type { EstadoDeCirculacion, FuenteDeTransicion, Pertenencia } from "./dominio/circulaciones.ts";
export type { CambioPorLaCorreccion } from "./dominio/correcciones.ts";
export type { Hito } from "./dominio/reloj.ts";
export type { MotivoDelDescarte, TipoDeTren } from "./dominio/surcos.ts";
export type { CambioDeLado } from "./dominio/tomaDePosesion.ts";

/** Nombre y versión vigente de cada evento del módulo. Un cambio incompatible de la forma sube la versión. */
export const EVENTOS_DE_TRAFICO = {
  decisionDelSistemaRegistrada: { tipo: "trafico.decision-del-sistema-registrada", version: 1 },
  decisionDelSistemaActualizada: { tipo: "trafico.decision-del-sistema-actualizada", version: 1 },
  sistemaComunicadoALaAc: { tipo: "trafico.sistema-comunicado-a-la-ac", version: 1 },
  comunicacionDelSistemaPendiente: { tipo: "trafico.comunicacion-del-sistema-pendiente", version: 2 },
  tomaDePosesionCargada: { tipo: "trafico.toma-de-posesion-cargada", version: 1 },
  tomaDePosesionFijada: { tipo: "trafico.toma-de-posesion-fijada", version: 1 },
  tomaDePosesionDescartada: { tipo: "trafico.toma-de-posesion-descartada", version: 1 },
  transicionDeCirculacion: { tipo: "trafico.circulacion.transicion", version: 1 },
  correccionDeHoraPedida: { tipo: "trafico.correccion-de-hora-pedida", version: 1 },
  correccionDeHoraConfirmada: { tipo: "trafico.correccion-de-hora-confirmada", version: 1 },
  correccionDeHoraDescartada: { tipo: "trafico.correccion-de-hora-descartada", version: 1 },
  surcoVersionado: { tipo: "trafico.surco.versionado", version: 1 },
  surcoAprobado: { tipo: "trafico.surco.aprobado", version: 1 },
  surcoDescartado: { tipo: "trafico.surco.descartado", version: 1 },
} as const;

/** Empresa y línea del recurso: con esto autoriza quien recibe (contrato 7.2.10.2). La decisión no tiene ramal. */
type Alcance = { empresaId: string; linea: string };

export type DatosDecisionDelSistema = Alcance & {
  decisionId: string;
  /** `AAAA-MM-DD`. */
  firmaDelContrato: string;
  /** `AAAA-MM-DD`. */
  tomaDePosesion: string;
  /** `null` mientras la línea no decidió. */
  decision: DecisionDeSistema | null;
  decididaEl: string | null;
  /** Escrito a mano y en claro, como `fundamento` y `referencia`: la ayuda del campo pide no nombrar personas (T1-503). */
  sistema: string | null;
  fundamento: string | null;
  /** La AC conoce la decisión y el sistema actuales (contrato 5.2.2 inc. 2). */
  comunicacionVigente: boolean;
};

export type Cambios = {
  /** Campos que cambiaron respecto de la versión anterior. */
  cambios: string[];
  /** Versión de la decisión después del cambio. */
  version: number;
};

export type DatosSistemaComunicado = Alcance & {
  comunicacionId: string;
  decisionId: string;
  decision: DecisionDeSistema;
  sistema: string | null;
  /** `AAAA-MM-DD`: fecha de la nota a la AC. */
  comunicadaEl: string;
  /** Número de la nota o del expediente. */
  referencia: string;
  /** SHA-256 de la constancia, en hexadecimal (REQ-PLA-008). */
  huella: string;
};

export type DatosComunicacionPendiente = Alcance & {
  avisoId: string;
  /** `null` si la línea no tiene cargada la transición ni la decisión. */
  decisionId: string | null;
  /** Si falta tomar la decisión o solo comunicarla a la AC. */
  falta: FaltaDelAviso;
  hito: Hito;
  /** Días de anticipación del aviso (30 o 7); `null` si el hito ya venció. */
  umbralDias: number | null;
  /** `AAAA-MM-DD`: último día para comunicar por este hito. */
  venceEl: string;
  /** Días civiles que faltan al emitir el aviso; negativo si el hito ya venció. */
  restanteDias: number;
};

/** Una hora de la toma de posesión de una línea, todavía sin confirmar (REQ-TRA-001; contrato 5.5.2). */
export type DatosTomaDePosesionCargada = Alcance & {
  pedidoId: string;
  /** La versión que deja si se confirma: 1 la primera vez. */
  version: number;
  /** `AAAA-MM-DD`: la del Acta de TdP que confirmó la red. */
  fechaDelActa: string;
  referenciaDelActa: string;
  /** El instante, en la hora oficial argentina: `2027-03-01T10:30:00-03:00`. */
  tomaDePosesion: string;
  /** Escrito a mano y en claro, como `motivo` y `motivoDelDescarte`: la ayuda del campo pide no nombrar personas. */
  respaldo: string;
  /** Por qué se cambia la que regía; `null` la primera vez, si no se escribió. */
  motivo: string | null;
  /**
   * Cuántos trenes y hechos pasan a propios y a BCyL (contrato 5.5.2); `null` en un pedido anterior a T2-102. Son de toda
   * la línea: un operador no los puede ver (contrato 7.2.10.2), así que quien reciba el evento no se los muestra ni reenvía.
   */
  cambianDeLado: CambioDeLado[] | null;
  /** Quien la pidió aceptó que hechos ya propios pasen a BCyL. Tampoco lo ve un operador, ni el motivo ni el del descarte. */
  aceptaPropiasAntes: boolean;
};

/** La hora que confirmó otra persona: desde acá rige. */
export type DatosTomaDePosesionFijada = DatosTomaDePosesionCargada & {
  tomaDePosesionId: string;
  /** El instante que regía antes; `null` la primera vez. */
  anterior: string | null;
};

export type DatosTomaDePosesionDescartada = DatosTomaDePosesionCargada & { motivoDelDescarte: string };

/** Un paso de una circulación, también su programación (REQ-TRA-004). El motivo no va: se lee por la ruta. */
export type DatosTransicionDeCirculacion = Alcance & {
  circulacionId: string;
  transicionId: string;
  /** La empresa que corre el tren. */
  operadorEmpresaId: string;
  /** El ramal de donde sale. */
  ramal: string;
  tren: string;
  /** Los instantes van en la hora oficial argentina: `2027-03-01T10:30:00-03:00`. */
  salidaProgramada: string;
  /** 1 la programación; cada paso suma uno. */
  orden: number;
  desde: EstadoDeCirculacion | null;
  hacia: EstadoDeCirculacion;
  fuente: FuenteDeTransicion;
  horaDelHecho: string;
  horaDeRecepcion: string;
  /**
   * De quién es el hecho al publicarlo; `null` en la programación. La de la circulación es la de su primer hecho, el de
   * `orden` 2, y no la del de hora más temprana. Si después se fija o se cambia la toma de posesión, se
   * vuelve a sacar de `horaDelHecho` y de `trafico.toma-de-posesion-fijada`. Si se corrige la hora, vale la de
   * `trafico.correccion-de-hora-confirmada`.
   */
  pertenencia: Pertenencia | null;
};

/**
 * La corrección de la hora de un paso ya informado (REQ-TRA-001; contrato 5.5.2). Habla de un solo tren. El motivo, el
 * respaldo y quién la pidió no van: se leen por la ruta.
 */
export type DatosCorreccionDeHora = Alcance & {
  pedidoId: string;
  circulacionId: string;
  /** El paso, el mismo id de `trafico.circulacion.transicion`. */
  transicionId: string;
  operadorEmpresaId: string;
  ramal: string;
  tren: string;
  orden: number;
  hacia: EstadoDeCirculacion;
  /** 1 la primera corrección del paso; vale la confirmada de mayor versión. */
  version: number;
  /** La original, que no cambia. */
  horaDelHecho: string;
  /** La que valía al pedirla: la original o la de la corrección anterior. */
  horaAnterior: string;
  horaCorregida: string;
  cambioDeLado: CambioPorLaCorreccion;
};

/** Un punto del recorrido. Las horas son `HH:MM`, en la hora argentina, con `+1` si es del día siguiente al de la salida. */
export type PuntoDelRecorrido = { ramal: string; km: number; hora: string; salida: string };

/** Una versión de un surco (REQ-TRA-005). Habla de un solo tren; quién la registró se lee por la ruta. */
type VersionDelSurco = Alcance & {
  surcoId: string;
  versionId: string;
  /** La empresa que corre el tren: la única operadora que lo puede ver (contrato 7.2.10.2). */
  operadorEmpresaId: string;
  /** Los del recorrido; si deja de circular, los de la versión anterior. */
  ramales: string[];
  tren: string;
  tipo: TipoDeTren;
  /** 1 la primera; entre las que valen, rige la de mayor número que ya empezó. */
  version: number;
  /** `AAAA-MM-DD`, día argentino. */
  vigenteDesde: string;
  /** `false`: desde ese día el tren deja de circular. */
  circula: boolean;
};

export type DatosSurcoVersionado = VersionDelSurco & {
  /** 1 lunes a 7 domingo. */
  dias: number[];
  recorrido: PuntoDelRecorrido[];
  /** De pasajeros: no rige hasta que salga `trafico.surco.aprobado` de esta versión. */
  faltaAprobacion: boolean;
  /** Solo en el alta que corrige el tipo de un tren: el surco anterior, que tenía otro. */
  reemplazaA?: string;
  /** Solo con `reemplazaA`: el id del motivo escrito, nunca el texto (Ley 25.326); nulo si no se escribió. */
  motivoDeLaCorreccionId?: string | null;
};

/** Se registró el acto que aprueba un horario de pasajeros. El acto y el acuerdo se leen por la ruta. */
export type DatosSurcoAprobado = VersionDelSurco;

/** Se descartó una versión de pasajeros que no tenía su acto: nunca rigió ni va a regir. */
export type DatosSurcoDescartado = VersionDelSurco & { motivo: MotivoDelDescarte };

export type EventoDecisionDelSistemaRegistrada = Evento<
  "trafico.decision-del-sistema-registrada",
  DatosDecisionDelSistema
>;
export type EventoDecisionDelSistemaActualizada = Evento<
  "trafico.decision-del-sistema-actualizada",
  DatosDecisionDelSistema & Cambios
>;
export type EventoSistemaComunicadoALaAc = Evento<"trafico.sistema-comunicado-a-la-ac", DatosSistemaComunicado>;
export type EventoComunicacionDelSistemaPendiente = Evento<
  "trafico.comunicacion-del-sistema-pendiente",
  DatosComunicacionPendiente
>;
export type EventoTomaDePosesionCargada = Evento<"trafico.toma-de-posesion-cargada", DatosTomaDePosesionCargada>;
export type EventoTomaDePosesionFijada = Evento<"trafico.toma-de-posesion-fijada", DatosTomaDePosesionFijada>;
export type EventoTomaDePosesionDescartada = Evento<
  "trafico.toma-de-posesion-descartada",
  DatosTomaDePosesionDescartada
>;
export type EventoTransicionDeCirculacion = Evento<"trafico.circulacion.transicion", DatosTransicionDeCirculacion>;
export type EventoCorreccionDeHoraPedida = Evento<"trafico.correccion-de-hora-pedida", DatosCorreccionDeHora>;
export type EventoCorreccionDeHoraConfirmada = Evento<"trafico.correccion-de-hora-confirmada", DatosCorreccionDeHora>;
export type EventoCorreccionDeHoraDescartada = Evento<"trafico.correccion-de-hora-descartada", DatosCorreccionDeHora>;
export type EventoSurcoVersionado = Evento<"trafico.surco.versionado", DatosSurcoVersionado>;
export type EventoSurcoAprobado = Evento<"trafico.surco.aprobado", DatosSurcoAprobado>;
export type EventoSurcoDescartado = Evento<"trafico.surco.descartado", DatosSurcoDescartado>;
