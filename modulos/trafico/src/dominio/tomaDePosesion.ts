// La hora de la toma de posesión de cada línea (REQ-TRA-001; T2-87). Reglas puras.
//
// Contrato 5.5.2: desde la TdP la responsabilidad y el riesgo de la operación son del concesionario; lo anterior es de
// BCyL y del concedente. Contrato 7.1.1 y técnico 9.1.1 a 9.1.3: el sistema de tráfico está operativo desde ese momento.
// La fecha es la del Acta de TdP que confirmó la red (PBCG 2.1.1.1). El pliego no da la hora: la carga una persona de la
// concesionaria con su respaldo, la confirma otra, y nunca se completa sola. «Interpretación: validar con el asesor».
import { ErrorDeDominio } from "@crm/nucleo";
import { esFechaCivil } from "@crm/plazos";
import { type ErrorDeCampo, exigirSinErrores } from "./decision.ts";

/** La hora cargada nace `pendiente` y termina una sola vez: otra persona la confirma, o se descarta con motivo. */
export const ESTADOS_DE_PEDIDO_DE_TOMA = ["pendiente", "confirmado", "descartado"] as const;
export type EstadoDePedidoDeToma = (typeof ESTADOS_DE_PEDIDO_DE_TOMA)[number];

export const LARGO_MAXIMO_DEL_RESPALDO = 300;
export const LARGO_MAXIMO_DEL_MOTIVO = 1000;

/** Una hora del día, `HH:MM`, en la hora oficial argentina. */
export const PATRON_DE_HORA = "^([01]\\d|2[0-3]):[0-5]\\d$";

/** Lo que carga la concesionaria. La fecha se compara con la del acta; la hora no tiene valor por omisión. */
export type HoraDeLaToma = {
  linea: string;
  fechaDelActa: string;
  hora: string;
  /** El documento que respalda la hora. */
  respaldo: string;
  /** Por qué se cambia una hora que ya rige. */
  motivo: string | null;
  /** Acepta expresamente que hechos que ya son propios pasen a BCyL. Sin decirlo, 409. */
  aceptaPropiasAntes: boolean;
};

/** Lo que carga una persona: lo que no dice no se supone. */
export type NuevaHoraDeLaToma = Omit<HoraDeLaToma, "motivo" | "aceptaPropiasAntes"> & {
  motivo?: string | null | undefined;
  aceptaPropiasAntes?: boolean | undefined;
};

const error = (estado: number, codigo: string, titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo, titulo, estado, detalle });

/** Sin el carácter nulo: PostgreSQL no lo guarda. */
export const textoAdmitido = (texto: string, largo: number) =>
  texto.trim() !== "" && texto.length <= largo && !texto.includes("\0");

/** Los datos cargados, sin espacios de más, o un 422 con todas las faltas juntas. */
export function validarHoraDeLaToma(entrada: NuevaHoraDeLaToma): HoraDeLaToma {
  const datos: HoraDeLaToma = {
    linea: entrada.linea,
    fechaDelActa: entrada.fechaDelActa,
    hora: entrada.hora,
    respaldo: entrada.respaldo.trim(),
    motivo: entrada.motivo?.trim() || null,
    aceptaPropiasAntes: entrada.aceptaPropiasAntes === true,
  };
  const errores: ErrorDeCampo[] = [];
  if (!esFechaCivil(datos.fechaDelActa)) errores.push({ campo: "fechaDelActa", mensaje: "Fecha AAAA-MM-DD" });
  if (!new RegExp(PATRON_DE_HORA).test(datos.hora)) {
    errores.push({ campo: "hora", mensaje: "Hora HH:MM, de 00:00 a 23:59, en la hora oficial argentina" });
  }
  if (!textoAdmitido(datos.respaldo, LARGO_MAXIMO_DEL_RESPALDO)) {
    errores.push({
      campo: "respaldo",
      mensaje: `El documento que respalda la hora, hasta ${LARGO_MAXIMO_DEL_RESPALDO} caracteres`,
    });
  }
  if (datos.motivo !== null && !textoAdmitido(datos.motivo, LARGO_MAXIMO_DEL_MOTIVO)) {
    errores.push({ campo: "motivo", mensaje: `Hasta ${LARGO_MAXIMO_DEL_MOTIVO} caracteres` });
  }
  if (datos.motivo === null && datos.aceptaPropiasAntes) {
    errores.push({ campo: "motivo", mensaje: "Decí por qué aceptás que hechos propios pasen a BCyL" });
  }
  faltas(errores);
  return datos;
}

const faltas = (errores: ErrorDeCampo[]) =>
  exigirSinErrores(errores, "La hora de la toma de posesión", "toma-de-posesion-invalida");

/** Cambiar una hora que ya rige exige decir por qué; 422 si falta. */
export function exigirMotivoDelCambio(motivo: string | null): void {
  if (motivo === null) faltas([{ campo: "motivo", mensaje: "La línea ya tiene su hora: decí por qué se cambia" }]);
}

/**
 * Una toma de posesión que todavía no pasó no se carga (técnico 9.1.3: el sistema rige «a partir de» ella); 422. Al
 * confirmar no hace falta mirarlo otra vez: se confirma después de cargarla, y la base exige que ya haya pasado.
 */
export function exigirQueYaPaso(tomaDePosesion: Date, ahora: Date): void {
  if (tomaDePosesion.getTime() <= ahora.getTime()) return;
  faltas([{ campo: "hora", mensaje: `Esa hora todavía no pasó: ahora son las ${enHoraOficial(ahora)}` }]);
}

/** El motivo escrito de quien descarta; 422 si falta. */
export function motivoDelDescarte(motivo: string | null | undefined): string {
  const texto = motivo?.trim() ?? "";
  if (!textoAdmitido(texto, LARGO_MAXIMO_DEL_MOTIVO)) {
    faltas([{ campo: "motivo", mensaje: `Por qué se descarta, hasta ${LARGO_MAXIMO_DEL_MOTIVO} caracteres` }]);
  }
  return texto;
}

/** El instante de una fecha y una hora de la hora oficial argentina, UTC−3 todo el año. */
export const instanteDeLaToma = ({ fechaDelActa, hora }: Pick<HoraDeLaToma, "fechaDelActa" | "hora">) =>
  new Date(`${fechaDelActa}T${hora}:00-03:00`);

/** Un instante en la hora oficial argentina: `2027-03-01T10:30:00-03:00`. */
export const enHoraOficial = (instante: Date) =>
  `${new Date(instante.getTime() - 3 * 3_600_000).toISOString().slice(0, 19)}-03:00`;

/**
 * Contrato 5.5.2: si un hecho es anterior o posterior a la toma de posesión de su línea. `hecho` es la hora en que pasó,
 * nunca la de carga. El mismo instante ya es del concesionario: el sistema rige «a partir de» la TdP (técnico 9.1.3).
 */
export const respectoDeLaToma = (hecho: Date, tomaDePosesion: Date): "anterior" | "posterior" =>
  hecho.getTime() < tomaDePosesion.getTime() ? "anterior" : "posterior";

export type DiferenciaConLaConfiguracion = {
  /** La toma de posesión de la configuración de la concesión, en la hora oficial argentina. */
  configurada: string;
  /** Segundos desde la configurada hasta la de la línea; negativo si la de la línea es anterior. */
  segundos: number;
};

/** Manda la del acta con su hora. Si la configuración de la concesión dice otra, se informa y no bloquea. */
export function diferenciaConLaConfiguracion(
  tomaDePosesion: Date,
  configurada: Date,
): DiferenciaConLaConfiguracion | null {
  const segundos = Math.round((tomaDePosesion.getTime() - configurada.getTime()) / 1000);
  return segundos === 0 ? null : { configurada: enHoraOficial(configurada), segundos };
}

/**
 * La fecha que se carga tiene que ser la del acta que confirmó la red (PBCG 2.1.1.1; contrato 5.4.2). Sin acta
 * confirmada no hay toma de posesión que fijar.
 */
export function exigirElActaDeLaRed<A extends { fechaDelActa: string }>(
  { linea, fechaDelActa }: Pick<HoraDeLaToma, "linea" | "fechaDelActa">,
  acta: A | null,
): A {
  if (acta === null) {
    throw error(
      409,
      "sin-acta-confirmada",
      "La línea no tiene su Acta de Toma de Posesión confirmada",
      `La hora se carga después de confirmar el Acta de Toma de Posesión de ${linea} en la red`,
    );
  }
  if (acta.fechaDelActa !== fechaDelActa) {
    throw error(
      409,
      "fecha-distinta-de-la-del-acta",
      "La fecha no es la del Acta de Toma de Posesión",
      `El acta confirmada de ${linea} es del ${acta.fechaDelActa}, no del ${fechaDelActa}`,
    );
  }
  return acta;
}

/** Cuántos trenes y hechos pasan a cada lado con una hora. Un tren cambia con su primer hecho (contrato 5.5.2). */
export type CuentaDeCambios = {
  trenesAPropia: number;
  hechosAPropia: number;
  trenesABcyl: number;
  hechosABcyl: number;
};

/**
 * Los números y la huella de cuáles son: una hora corregida (T2-101) y un paso nuevo, o dos correcciones, se pueden
 * compensar y dejar los mismos números con otros trenes. Nula en un pedido anterior a la migración 0008.
 */
export type CuentaConHuella = CuentaDeCambios & { huella: string | null };

export type CambioDeLado = {
  /** `pendiente` en la primera hora de la línea; en un cambio, el otro lado. */
  de: "pendiente" | "propia" | "bcyl";
  a: "propia" | "bcyl";
  trenes: number;
  hechos: number;
};

/** Los números como se muestran: siempre los dos lados, también en cero. */
export const cambiosDeLado = (cuenta: CuentaDeCambios, version: number): CambioDeLado[] => [
  {
    de: version === 1 ? "pendiente" : "bcyl",
    a: "propia",
    trenes: cuenta.trenesAPropia,
    hechos: cuenta.hechosAPropia,
  },
  { de: version === 1 ? "pendiente" : "propia", a: "bcyl", trenes: cuenta.trenesABcyl, hechos: cuenta.hechosABcyl },
];

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const enPalabras = (cuenta: CuentaDeCambios) =>
  `${plural(cuenta.trenesAPropia, "tren", "trenes")} y ${plural(cuenta.hechosAPropia, "hecho", "hechos")} a propios, ` +
  `${plural(cuenta.trenesABcyl, "tren", "trenes")} y ${plural(cuenta.hechosABcyl, "hecho", "hechos")} a BCyL`;

/**
 * Contrato 5.5.2: quien confirma lo hace sobre los números que vio. Si entre el pedido y la confirmación cambiaron, 409.
 * Un pedido sin números es anterior a la migración 0007: tampoco hay qué ver. Con los mismos números tienen que ser además
 * los mismos trenes y hechos, y al mismo lado: un pedido anterior a la 0008 no guardó cuáles eran.
 */
export function exigirLosMismosNumeros(pedidos: CuentaConHuella | null, ahora: CuentaConHuella): void {
  const mismosNumeros =
    pedidos !== null &&
    pedidos.trenesAPropia === ahora.trenesAPropia &&
    pedidos.hechosAPropia === ahora.hechosAPropia &&
    pedidos.trenesABcyl === ahora.trenesABcyl &&
    pedidos.hechosABcyl === ahora.hechosABcyl;
  if (mismosNumeros && pedidos.huella === ahora.huella) return;
  const antes = pedidos === null ? "El pedido no los tiene contados" : `Al pedirla pasaban ${enPalabras(pedidos)}`;
  const despues = !mismosNumeros
    ? `ahora pasan ${enPalabras(ahora)}`
    : pedidos.huella === null
      ? "el pedido no tiene guardado cuáles eran"
      : "ahora pasan los mismos números, pero no son los mismos";
  throw error(
    409,
    "cambiaron-los-numeros",
    "Cambió lo que pasa de lado con esa hora",
    `${antes}; ${despues}. Descartá este pedido y pedila de nuevo`,
  );
}

/**
 * Contrato 5.5.2: una hora más tarde pasaría a BCyL hechos que ya son del concesionario. Con alguno, 409, salvo que quien
 * pide lo acepte expresamente (`aceptaPropiasAntes`): si no, una hora confirmada por error demasiado temprano no tendría
 * vuelta.
 */
export function exigirSinPropiasAntes(cuantos: number, tomaDePosesion: Date): void {
  if (cuantos === 0) return;
  throw error(
    409,
    "circulaciones-propias-antes",
    "Hay circulaciones propias antes de esa hora",
    `${cuantos === 1 ? "Un hecho propio" : `${cuantos} hechos propios`} de la línea ${cuantos === 1 ? "quedaría" : "quedarían"} antes de ${enHoraOficial(tomaDePosesion)}`,
  );
}

/** Sin la lectura conectada no se sabe si hay acta: no se guarda nada, y nunca se toma como «sin acta». */
export const sinLecturaDelActa = () =>
  error(
    503,
    "acta-de-la-red-sin-conexion",
    "No se puede comparar con el acta de la red",
    "No se guardó nada: el sistema no tiene conectada la lectura del Acta de Toma de Posesión de la red",
  );

export const pedidoPendiente = (linea: string) =>
  error(
    409,
    "toma-de-posesion-pendiente",
    "La línea ya tiene una hora sin confirmar",
    `Hay una hora de la toma de posesión de ${linea} sin confirmar: hay que confirmarla o descartarla antes de otra`,
  );

export function exigirPedidoPendiente(estado: EstadoDePedidoDeToma): void {
  if (estado === "pendiente") return;
  throw error(409, "pedido-ya-respondido", "La hora ya se respondió", `Ya está ${estado}: se responde una sola vez`);
}

/**
 * La persona sin variantes de escritura: el mismo id con otras mayúsculas u otros espacios no es otra persona. La base
 * compara igual (`trafico.es_la_misma_persona`): por eso las minúsculas van letra por letra y la `İ` turca da `i`.
 */
const normalizada = (actor: string) =>
  Array.from(actor.replace(/\s/g, "").replaceAll("İ", "i"), (letra) => letra.toLowerCase()).join("");
export const esLaMismaPersona = (a: string, b: string) => normalizada(a) === normalizada(b);

/** Separación de funciones: quien cargó la hora no la confirma, como el acta. La base también lo exige. */
export function exigirOtraPersona(
  cargadoPor: string,
  actor: string,
  detalle = "La hora de la toma de posesión la confirma otro usuario de la concesionaria",
): void {
  if (!esLaMismaPersona(cargadoPor, actor)) return;
  throw error(403, "separacion-de-funciones", "Quien cargó la hora no la confirma", detalle);
}
