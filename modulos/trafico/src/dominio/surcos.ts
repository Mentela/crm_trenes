// Los surcos: el recorrido y el horario planificados de un tren, con sus versiones (REQ-TRA-005; T2-09). Reglas puras.
//
// Técnico 3.1 inc. 1: la planificación del tráfico define los diagramas y los horarios. Reglamento operativo de San Martín y
// Urquiza, introducción inc. k: los trenes de carga se diagraman según el tráfico; los de pasajeros van con el horario acordado
// con los prestadores y aprobado por la autoridad concedente. La vigencia va por día civil argentino.
import { ErrorDeDominio } from "@crm/nucleo";
import { diaSemana, esFechaCivil, type FechaCivil, sumarDias } from "@crm/plazos";
import { type ErrorDeCampo, exigirSinErrores } from "./decision.ts";
import { enMetros, type KmSinVelocidad, type Medicion, MINUTOS_DEL_DIA, type Punto, ULTIMO_DIA } from "./recorrido.ts";
import { LARGO_MAXIMO_DEL_MOTIVO, LARGO_MAXIMO_DEL_RESPALDO, textoAdmitido } from "./tomaDePosesion.ts";

/** REQ-TRA-005: carga, pasajeros, servicio, zorra o maquinaria. No cambia: un tren de pasajeros no deja de serlo para no aprobarse. */
export const TIPOS_DE_TREN = ["carga", "pasajeros", "servicio", "zorra", "maquinaria"] as const;
export type TipoDeTren = (typeof TIPOS_DE_TREN)[number];

/**
 * Por qué se descarta una versión de pasajeros: la autoridad la rechazó, se cargó por error o empezó su vigencia sin el acto. Es
 * una lista cerrada, sin texto escrito.
 */
export const MOTIVOS_DEL_DESCARTE = ["rechazada", "cargada-por-error", "sin-acto-a-tiempo"] as const;
export type MotivoDelDescarte = (typeof MOTIVOS_DEL_DESCARTE)[number];

/** `HH:MM`, en la hora oficial argentina; `+1` si es del día siguiente al de la salida. */
export const PATRON_DE_HORA_DEL_RECORRIDO = "^([01]\\d|2[0-3]):[0-5]\\d(\\+([1-9]|[12]\\d))?$";
export const MAXIMO_DE_PUNTOS = 200;
/** De cada ramal se lee la red 32 veces o más, con una conexión tomada: el tope acota ese tiempo (medido en T2-118). */
export const MAXIMO_DE_RAMALES = 15;
export const DIAS_DE_LA_SEMANA = 7;

export type PuntoEscrito = {
  ramal: string;
  km: number;
  /** Cuándo llega o pasa. En el origen, cuándo sale. */
  hora: string;
  /** Cuándo sale, si se detiene. */
  salida?: string | null | undefined;
};
export type HorarioEscrito = {
  vigenteDesde: string;
  /** `false`: desde ese día el tren deja de circular. */
  circula?: boolean | undefined;
  /** 1 lunes a 7 domingo. */
  dias?: number[] | undefined;
  recorrido?: PuntoEscrito[] | undefined;
  aceptaKmSinVelocidad?: boolean | undefined;
};
/** Lo que define una versión. Sin `dias` ni `puntos`, el tren deja de circular. */
export type Horario = { vigenteDesde: FechaCivil; dias: number[]; puntos: Punto[] };

const faltas = (errores: ErrorDeCampo[]) => exigirSinErrores(errores, "El surco", "surco-invalido");

/** Una fecha que existe y que la base admite: el año 0000 no existe. */
const esFechaValida = (fecha: string) => esFechaCivil(fecha) && !fecha.startsWith("0000");

function minutoDe(hora: string): number | null {
  if (!new RegExp(PATRON_DE_HORA_DEL_RECORRIDO).test(hora)) return null;
  return Number(hora.slice(6)) * MINUTOS_DEL_DIA + Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));
}
export function horaDe(minuto: number): string {
  const dos = (n: number) => String(n).padStart(2, "0");
  const dias = Math.floor(minuto / MINUTOS_DEL_DIA);
  return `${dos(Math.floor(minuto / 60) % 24)}:${dos(minuto % 60)}${dias > 0 ? `+${dias}` : ""}`;
}

/**
 * Fastify convierte lo que no es del tipo pedido: un km nulo llegaría como 0 y un `circula` nulo como «no circula». Se mira el
 * cuerpo como vino, antes del esquema, y se rechaza en vez de adivinar. Una lista más larga que la admitida no se recorre: la
 * rechaza el esquema, y una falta por cada punto haría una respuesta mucho más grande que el pedido.
 */
export function exigirTiposExactos(cuerpo: unknown): void {
  if (typeof cuerpo !== "object" || cuerpo === null) return;
  const { circula, aceptaKmSinVelocidad, version, dias, recorrido } = cuerpo as Record<string, unknown>;
  const errores: ErrorDeCampo[] = [];
  const falta = (campo: string, mensaje: string) => errores.push({ campo, mensaje });
  for (const [campo, valor] of Object.entries({ circula, aceptaKmSinVelocidad })) {
    if (valor !== undefined && typeof valor !== "boolean") falta(campo, "true o false");
  }
  if (version !== undefined && typeof version !== "number") falta("version", "Un número");
  const sonNumeros = (lista: unknown[]) =>
    lista.length > DIAS_DE_LA_SEMANA || lista.every((d) => typeof d === "number");
  if (dias !== undefined && !(Array.isArray(dias) && sonNumeros(dias))) {
    falta("dias", "Una lista de números, de 1 (lunes) a 7");
  }
  if (Array.isArray(recorrido) && recorrido.length <= MAXIMO_DE_PUNTOS) {
    for (const [i, punto] of recorrido.entries()) {
      if (typeof (punto as { km?: unknown } | null)?.km !== "number") falta(`recorrido/${i}/km`, "Un número");
    }
  }
  faltas(errores);
}

/**
 * Un surco nace circulando: el que nunca circuló no planifica nada. El esquema del alta no tiene `circula` y Fastify lo saca
 * sin avisar, así que la ruta también lo mira en el cuerpo como vino.
 */
export function exigirQueCircule(cuerpo: unknown): void {
  const { circula } = (cuerpo ?? {}) as { circula?: unknown };
  if (circula === undefined || circula === true) return;
  faltas([
    {
      campo: "circula",
      mensaje: "El alta es de un tren que circula. Para que uno deje de circular se carga otra versión de su surco",
    },
  ]);
}

/** Los puntos del recorrido con sus horas hacia adelante, o las faltas. */
function puntosDe(escritos: readonly PuntoEscrito[], errores: ErrorDeCampo[]): Punto[] {
  const puntos: Punto[] = [];
  if (escritos.length < 2 || escritos.length > MAXIMO_DE_PUNTOS) {
    errores.push({ campo: "recorrido", mensaje: `Del origen al destino, de 2 a ${MAXIMO_DE_PUNTOS} puntos` });
    return puntos;
  }
  if (new Set(escritos.map((p) => p.ramal)).size > MAXIMO_DE_RAMALES) {
    errores.push({ campo: "recorrido", mensaje: `Hasta ${MAXIMO_DE_RAMALES} ramales distintos` });
    return puntos;
  }
  for (const [i, { ramal, km, hora, salida }] of escritos.entries()) {
    const falta = (campo: string, mensaje: string) => errores.push({ campo: `recorrido/${i}/${campo}`, mensaje });
    const llega = minutoDe(hora) ?? 0;
    const sale = salida == null ? llega : (minutoDe(salida) ?? -1);
    const punto: Punto = { ramal, km: enMetros(km) / 1000, llega, sale };
    const anterior = puntos.at(-1);
    puntos.push(punto);
    if (sale < llega) falta("salida", "No puede ser anterior a la hora en que llega");
    if (anterior === undefined) {
      if (llega >= MINUTOS_DEL_DIA) falta("hora", "Es la hora de salida del tren: va sin «+1»");
      if (salida != null) falta("salida", "En el origen la hora ya es la de salida");
      continue;
    }
    if (i === escritos.length - 1 && salida != null) falta("salida", "En el destino va solo la hora de llegada");
    const mismoRamal = anterior.ramal === ramal;
    if (mismoRamal && enMetros(anterior.km) === enMetros(km)) {
      falta("km", "Es el mismo que el del punto anterior: si el tren se detiene, va con su salida");
    }
    // Al pasar de un ramal a otro es el mismo lugar: puede ser la misma hora.
    if (llega < anterior.sale || (mismoRamal && llega === anterior.sale)) {
      falta("hora", "Tiene que ser posterior a la del punto anterior; si es del día siguiente, va con «+1»");
    }
    // Cada ramal lleva desde dónde y hasta dónde: con un solo punto no se sabría qué km recorre.
    if (!mismoRamal && escritos[i + 1]?.ramal !== ramal) {
      falta("ramal", "En cada ramal van al menos dos puntos: donde entra y donde sale o termina");
    }
  }
  if (escritos[1]?.ramal !== escritos[0]?.ramal) {
    errores.push({
      campo: "recorrido/0/ramal",
      mensaje: "En cada ramal van al menos dos puntos: donde entra y donde sale",
    });
  }
  return puntos;
}

/**
 * Lo que regía un día que ya empezó no cambia: la versión nueva y el acto de aprobación llegan antes. Un tren para hoy es uno
 * no programado, no un surco. «Interpretación: validar con el asesor».
 */
export function exigirVigenciaPorEmpezar(vigenteDesde: FechaCivil, hoy: FechaCivil): void {
  if (vigenteDesde > hoy) return;
  faltas([{ campo: "vigenteDesde", mensaje: `Posterior a hoy, ${hoy}: ese día ya empezó` }]);
}

/** El horario escrito, o un 422 con todas las faltas. La velocidad de la vía se mira después, con la red. */
export function validarHorario(escrito: HorarioEscrito, hoy: FechaCivil): Horario {
  const errores: ErrorDeCampo[] = [];
  const { vigenteDesde, circula = true } = escrito;
  if (!esFechaValida(vigenteDesde) || vigenteDesde > ULTIMO_DIA) {
    errores.push({ campo: "vigenteDesde", mensaje: `Fecha AAAA-MM-DD que exista, hasta ${ULTIMO_DIA}` });
  }
  const dias = [...new Set(escrito.dias ?? [])].sort((a, b) => a - b);
  let puntos: Punto[] = [];
  if (circula) {
    if (dias.length === 0) errores.push({ campo: "dias", mensaje: "Qué días de la semana circula, de 1 (lunes) a 7" });
    puntos = puntosDe(escrito.recorrido ?? [], errores);
  } else {
    for (const campo of ["dias", "recorrido"] as const) {
      if (escrito[campo] !== undefined) errores.push({ campo, mensaje: "Un tren que deja de circular no lo lleva" });
    }
  }
  faltas(errores);
  exigirVigenciaPorEmpezar(vigenteDesde, hoy);
  return { vigenteDesde, dias, puntos };
}

/** Los ramales del recorrido, sin repetir. */
export const ramalesDe = (puntos: readonly Punto[]) => [...new Set(puntos.map((p) => p.ramal))].sort();

/** El primer día que circula desde uno: con la red de ese día se mide. */
export function primerDiaQueCircula({ vigenteDesde, dias }: Pick<Horario, "vigenteDesde" | "dias">): FechaCivil {
  let dia = vigenteDesde;
  while (!dias.includes(diaSemana(dia) || 7)) dia = sumarDias(dia, 1);
  return dia;
}

/** Un ramal de otra línea no es de este surco: el alcance se mira con la línea (contrato 7.2.10.2). */
export function exigirRamalesDeLaLinea(
  linea: string,
  puntos: readonly Punto[],
  lineaDelRamal: ReadonlyMap<string, string | null>,
): void {
  faltas(
    [...lineaDelRamal].flatMap(([ramal, suya]) =>
      suya === null || suya === linea
        ? []
        : [
            {
              campo: `recorrido/${puntos.findIndex((p) => p.ramal === ramal)}/ramal`,
              mensaje: `El ramal ${ramal} es de la línea ${suya}, no de ${linea}`,
            },
          ],
    ),
  );
}

const error = (estado: number, codigo: string, titulo: string, errores: ErrorDeCampo[]) =>
  new ErrorDeDominio({ codigo, titulo, estado, detalle: errores.map((e) => e.mensaje).join(". "), errores });

/**
 * REQ-TRA-005 y REQ-RED-010: un surco que no respeta la velocidad de los tramos se rechaza, con el tramo que lo impide.
 * `desde` es el día en que deja de cumplir, si no es el primero de su vigencia; `proxima`, la próxima vez que circula, que es
 * cuando deja de cumplir si lo que lo impide empieza después de que pasó.
 */
export function exigirQueRespeteLaVia(
  { fueraDeLaRed, impedimentos }: Medicion,
  desde: FechaCivil | null,
  proxima: FechaCivil,
): void {
  const cuando =
    desde === null
      ? "No es de ningún tramo de la concesión ese día"
      : `Desde el ${desde} no es de ningún tramo de la concesión`;
  faltas(fueraDeLaRed.map((i) => ({ campo: `recorrido/${i}/km`, mensaje: cuando })));
  if (impedimentos.length === 0) return;
  throw error(
    422,
    "surco-mas-rapido-que-la-via",
    "El horario no respeta la velocidad de la vía",
    impedimentos.map((i) => ({
      campo: `recorrido/${i.hasta}`,
      mensaje: `${desdeEl(i.desdeLaProxima ? proxima : desde)}${i.mensaje}`,
    })),
  );
}

const desdeEl = (dia: FechaCivil | null) => (dia === null ? "" : `Desde el ${dia}: `);
const PORQUE = { "sin-dato": "sin dato de velocidad", "sin-via": "no es de ningún tramo de la concesión" } as const;

/**
 * Donde falta la velocidad no se sabe si el tren puede ir a ese ritmo: se rechaza, salvo que se acepte expresamente. Así un
 * hueco de datos no pasa por un tramo controlado. «Interpretación: validar con el asesor».
 */
export function exigirVelocidadEnTodo(sinAceptar: readonly (KmSinVelocidad & { desde: FechaCivil | null })[]): void {
  if (sinAceptar.length === 0) return;
  throw error(
    422,
    "km-sin-velocidad",
    "Hay km del recorrido sin velocidad cargada en la red",
    sinAceptar.map((k) => ({
      campo: "aceptaKmSinVelocidad",
      mensaje: `${desdeEl(k.desde)}Ramal ${k.ramal}, del km ${coma(k.kmDesde)} al ${coma(k.kmHasta)}: ${PORQUE[k.porque]}`,
    })),
  );
}
const coma = (km: number) => String(km).replace(".", ",");

export type NuevaAprobacion = {
  /** La versión que se aprueba. */
  version: number;
  /** El acto de la autoridad concedente: su tipo y su número. */
  acto: string;
  fechaDelActo: string;
  /** El documento del acuerdo con el prestador del servicio. */
  acuerdoConElPrestador: string;
};

/** Los datos del acto, sin espacios de más, o un 422 con todas las faltas. */
export function validarAprobacion(entrada: NuevaAprobacion, hoy: FechaCivil): Omit<NuevaAprobacion, "version"> {
  const [acto, acuerdoConElPrestador] = [entrada.acto.trim(), entrada.acuerdoConElPrestador.trim()];
  const { fechaDelActo } = entrada;
  const errores: ErrorDeCampo[] = [];
  const hasta = `hasta ${LARGO_MAXIMO_DEL_RESPALDO} caracteres`;
  if (!textoAdmitido(acto, LARGO_MAXIMO_DEL_RESPALDO)) {
    errores.push({ campo: "acto", mensaje: `El acto de la autoridad concedente, ${hasta}` });
  }
  if (!textoAdmitido(acuerdoConElPrestador, LARGO_MAXIMO_DEL_RESPALDO)) {
    errores.push({ campo: "acuerdoConElPrestador", mensaje: `El documento del acuerdo, ${hasta}` });
  }
  if (!esFechaValida(fechaDelActo) || fechaDelActo > hoy) {
    errores.push({ campo: "fechaDelActo", mensaje: `Fecha AAAA-MM-DD, hasta hoy, ${hoy}` });
  }
  exigirSinErrores(errores, "El acto de aprobación", "aprobacion-invalida");
  return { acto, fechaDelActo, acuerdoConElPrestador };
}

const conflicto = (codigo: string, titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo, titulo, estado: 409, detalle });

/**
 * Reglamento operativo, introducción inc. k: el acto es de un horario de pasajeros, uno por versión, y se registra antes de que
 * empiece su vigencia: si no, el horario habría regido sin él. `version` es la última; `pedida`, el número de la que se
 * quiere aprobar. Aprobar una que ya tiene otra posterior no pondría en vigencia lo que dice el acto por el tiempo que dice.
 */
export function exigirQueSeApruebe(
  version: { numero: number; tipo: TipoDeTren; aprobada: boolean; vigenteDesde: FechaCivil },
  pedida: number,
  hoy: FechaCivil,
): void {
  if (version.tipo !== "pasajeros") {
    throw conflicto("no-lleva-aprobacion", "Ese surco no lleva acto de aprobación", "Lo lleva solo uno de pasajeros");
  }
  if (pedida < version.numero) {
    throw conflicto(
      "version-reemplazada",
      "Esa versión ya tiene una posterior",
      `La versión ${pedida} ya tiene una posterior, la ${version.numero}, y el acto se registra solo sobre la última. Si el acto ` +
        `aprueba el horario de la ${version.numero}, registralo sobre esa; si aprueba el de la ${pedida}, cargá ese horario como ` +
        "una versión nueva y registralo sobre ella",
    );
  }
  if (version.aprobada) {
    throw conflicto("ya-aprobada", "Esa versión ya está aprobada", "El acto se registra una vez por versión");
  }
  if (version.vigenteDesde <= hoy) {
    throw conflicto(
      "vigencia-ya-empezada",
      "La vigencia pedida ya empezó",
      `Era desde el ${version.vigenteDesde} y no rigió, porque le faltaba el acto. Cargá una versión con vigencia posterior a hoy, ${hoy}`,
    );
  }
}

/** Las versiones de un surco que se pueden aprobar o descartar: la última sin contar las descartadas. */
export type UltimaVersion = {
  numero: number;
  tipo: TipoDeTren;
  aprobada: boolean;
  /** Solo si están todas descartadas. */
  descartada: boolean;
};

/** `pedida` es una que quien pide ve: toda posterior a la última que vale está descartada. */
export function exigirSinDescartar({ numero, descartada }: UltimaVersion, pedida: number): void {
  if (!descartada && pedida <= numero) return;
  throw conflicto(
    "version-descartada",
    "Esa versión está descartada",
    "Cargá otra versión con el horario que corresponde",
  );
}

/**
 * Se descarta la última versión de un horario de pasajeros, sin su acto: nunca rigió, así que no cambia lo que regía ningún día.
 * Con el acto registrado no: la concesionaria no deja sin efecto lo que aprobó la autoridad concedente. «Interpretación: validar
 * con el asesor».
 */
export function exigirQueSeDescarte(version: UltimaVersion, pedida: number): void {
  if (version.tipo !== "pasajeros") {
    throw conflicto(
      "no-lleva-aprobacion",
      "Ese surco no lleva acto de aprobación",
      "Se descarta solo un horario de pasajeros sin su acto. Para cambiar este, cargá otra versión",
    );
  }
  exigirSinDescartar(version, pedida);
  if (pedida < version.numero) {
    throw conflicto(
      "version-reemplazada",
      "Esa versión ya tiene una posterior",
      `La versión ${pedida} ya tiene una posterior, la ${version.numero}, y se descarta solo la última`,
    );
  }
  if (version.aprobada) {
    throw conflicto(
      "ya-aprobada",
      "Esa versión ya está aprobada",
      "Tiene registrado su acto. Para cambiar ese horario, cargá otra versión",
    );
  }
}

/**
 * «Sin acto a tiempo» es que empezó la vigencia y el acto no llegó. Antes de ese día todavía puede llegar, y el motivo no sería
 * cierto: si no se la quiere más, es otro.
 */
export function exigirMotivoCierto(motivo: MotivoDelDescarte, vigenteDesde: FechaCivil, hoy: FechaCivil): void {
  if (motivo !== "sin-acto-a-tiempo" || vigenteDesde <= hoy) return;
  faltas([
    {
      campo: "motivo",
      mensaje:
        `La vigencia de esa versión empieza el ${vigenteDesde}: todavía se puede registrar su acto. Si igual hay que descartarla, ` +
        "el motivo es que la autoridad la rechazó o que se cargó por error",
    },
  ]);
}

/**
 * Por qué se corrige el tipo de un tren. Uno que deja de ser de pasajeros circula sin el acto que lo aprueba (reglamento operativo,
 * introducción inc. k), y lo cambia una sola persona: sin el motivo escrito, 422. En las demás correcciones es opcional.
 * `reemplazado` es el tipo del surco anterior, o `null` si el alta no corrige ninguno.
 */
export function motivoDeLaCorreccion(escrito: string | undefined, reemplazado: TipoDeTren | null): string | null {
  const texto = escrito?.trim() || null;
  const falta = (mensaje: string) => faltas([{ campo: "motivoDeLaCorreccion", mensaje }]);
  if (reemplazado === null && texto !== null) falta("Va solo al corregir el tipo de un tren que ya tiene su surco");
  if (reemplazado === "pasajeros" && texto === null) {
    falta(
      "El surco que ya tiene ese tren es de pasajeros, y con otro tipo circula sin el acto que lo aprueba: escribí por qué se corrige",
    );
  }
  if (texto !== null && !textoAdmitido(texto, LARGO_MAXIMO_DEL_MOTIVO)) {
    falta(`Por qué se corrige el tipo, hasta ${LARGO_MAXIMO_DEL_MOTIVO} caracteres`);
  }
  return texto;
}

/**
 * Lo que impide el alta de un tren cuyo número ya está tomado, de ese operador en esa línea. Lo que quien pide no puede ver va solo
 * en `ocultoLoImpide`, sin decir qué es (contrato 7.2.10.2).
 */
export type TrenYaCargado = {
  /** El tipo de su último surco. */
  tipo: TipoDeTren;
  /** El número de su última versión sin contar las descartadas. */
  ultima: number;
  /** Si quien pide puede cambiar ese surco. */
  loVe: boolean;
  /** La versión de pasajeros sin su acto que todavía se puede aprobar, si la ve. */
  enTramite: { numero: number; circula: boolean; vigenteDesde: FechaCivil } | null;
  /** El que todavía circula el día pedido, si lo ve. */
  circulando: SurcoQueCircula | null;
  /** Una versión en trámite, o una que todavía circula ese día, que no ve. */
  ocultoLoImpide: boolean;
};
/** `hasta` es el último día en que circula; `infinity` si no tiene fin. `delUltimo`: es el último surco del tren, y no uno anterior. */
export type SurcoQueCircula = { tipo: TipoDeTren; hasta: string; delUltimo: boolean };
type TrenPedido = { tren: string; operador: string; linea: string };

const CONSULTALO = "Consultalo con quien planifica la línea entera en la concesionaria";

/**
 * Contrato 7.2.10.2: lo que lo impide es algo que quien pide no ve. Es siempre la misma respuesta, sea lo que sea: que el número está
 * tomado no se puede ocultar, porque es uno solo por línea y operador.
 */
export const trenNoDisponible = ({ tren, operador, linea }: TrenPedido) =>
  new ErrorDeDominio({
    codigo: "tren-no-disponible",
    titulo: "Ese número de tren no está disponible",
    estado: 409,
    detalle:
      `El tren ${tren} no está disponible para ${operador} en la línea ${linea}: puede estar en ramales que no ves. ` +
      CONSULTALO,
    errores: [{ campo: "vigenteDesde", mensaje: "Ese número de tren no está disponible desde ese día" }],
  });

/**
 * Un tren es un solo surco, y un cambio es otra versión. Con otro tipo se da de alta de nuevo, para corregir uno mal cargado: el
 * anterior queda como historia, y el nuevo no circula ningún día en que el otro circula. Primero va lo que quien pide puede ver, y
 * se le dice igual haya o no algo más; lo que no ve se contesta al final y sin nombrarlo.
 */
export function exigirTrenDisponible(
  { tipo, ultima, loVe, enTramite, circulando, ocultoLoImpide }: TrenYaCargado,
  pedido: TrenPedido & { tipo: TipoDeTren },
): void {
  if (!loVe) throw trenNoDisponible(pedido);
  const yaTiene = (detalle: string) => conflicto("tren-con-surco", "Ese tren ya tiene su surco", detalle);
  if (tipo === pedido.tipo) {
    throw yaTiene(
      "Ese operador ya tiene el surco de ese tren en la línea: un horario nuevo se carga como otra versión",
    );
  }
  if (enTramite) {
    const { numero, circula, vigenteDesde } = enTramite;
    const hayPosterior = numero < ultima;
    if (!circula && circulando?.delUltimo) {
      // Es la que lo saca de circulación: descartarla no serviría, porque el tren seguiría circulando.
      throw yaTiene(
        `El surco de ese tren es de tipo ${tipo} y la versión ${numero}, que lo saca de circulación desde el ${vigenteDesde}, ` +
          `espera su acto: ${hayPosterior ? `descartá antes la ${ultima}, que es posterior, ` : ""}registralo y cargá el alta ` +
          "desde ese día o después",
      );
    }
    throw yaTiene(
      `El surco de ese tren es de tipo ${tipo} y tiene la versión ${numero}, que todavía se puede aprobar: descartala antes de ` +
        `darlo de alta como ${pedido.tipo}${hayPosterior ? `. Se descartan desde la última: primero la ${ultima}` : ""}`,
    );
  }
  if (circulando) {
    const { hasta, delUltimo } = circulando;
    if (!delUltimo) {
      throw yaTiene(
        `El tren circula hasta el ${hasta} con un surco anterior, de tipo ${circulando.tipo}: cargá el alta desde el día ` +
          "siguiente a ese o después",
      );
    }
    const sinFin = hasta === "infinity";
    throw yaTiene(
      `El surco de ese tren es de tipo ${tipo} y el tren circula ${sinFin ? "sin fin" : `hasta el ${hasta}`}. Para corregir ` +
        `el tipo, ${sinFin ? `sacalo antes de circulación con otra versión (\`circula: false\`)${tipo === "pasajeros" ? ", registrá su acto" : ""} y ` : ""}cargá el alta desde el día ` +
        "siguiente a ese o después",
    );
  }
  if (ocultoLoImpide) throw trenNoDisponible(pedido);
}

/** El que está en lugar de otro no empieza un día en que el otro todavía circula: serían dos con el mismo número. */
export const todaviaCirculaElAnterior = (vigenteDesde: FechaCivil) =>
  conflicto(
    "tren-con-surco",
    "Ese tren ya tiene su surco",
    `El ${vigenteDesde} ese tren todavía circula con su surco anterior: elegí un día posterior`,
  );

/**
 * Un surco que ya tiene otro en su lugar es historia: no se cambia, ni se aprueba ni se descarta nada en él. A quien no ve el otro
 * no se le dice que está (contrato 7.2.10.2).
 */
export const surcoReemplazado = (veElOtro: boolean) =>
  veElOtro
    ? conflicto(
        "surco-reemplazado",
        "Ese surco ya tiene otro en su lugar",
        "Ese tren se dio de alta de nuevo con otro tipo: el cambio se carga en el surco nuevo",
      )
    : conflicto("tren-no-disponible", "Ese surco ya no se puede cambiar", CONSULTALO);

/** La base no acepta una hora de registro que se aparte de la suya: es lo que dice si un día ya empezó. */
export const relojDesfasado = () =>
  new ErrorDeDominio({
    codigo: "reloj-desfasado",
    titulo: "La hora del sistema no coincide con la de la base",
    estado: 503,
    detalle: "No se guardó nada: hay que corregir el reloj del servidor y volver a intentarlo",
  });

/** El día del diagrama: el pedido, u hoy. */
export function fechaDelDiagrama(pedida: string | undefined, hoy: FechaCivil): FechaCivil {
  const fecha = pedida ?? hoy;
  const errores = esFechaValida(fecha) ? [] : [{ campo: "fecha", mensaje: "Una fecha que exista, como 2027-03-01" }];
  exigirSinErrores(errores, "El diagrama", "dia-invalido");
  return fecha;
}

/** Sin la red no se sabe a qué velocidad se puede ir: no se guarda nada, y nunca se toma como «sin límite». */
export const sinLecturaDeLaRed = () =>
  new ErrorDeDominio({
    codigo: "red-sin-conexion",
    titulo: "No se puede comparar con la velocidad de la vía",
    estado: 503,
    detalle: "No se guardó nada: el sistema no tiene conectada la consulta de velocidades de la red ferroviaria",
  });
