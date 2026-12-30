// La corrección de la hora de un paso ya informado (REQ-TRA-001; T2-101). Reglas puras.
//
// Contrato 5.5.2: de la hora del primer paso sale si el tren es del concesionario o de BCyL. Los pasos no se editan ni se
// borran (técnico 9.2.5): la hora corregida es un registro aparte, que pide una persona de la concesionaria con motivo y
// respaldo y confirma otra. «Interpretación: validar con el asesor»: el pliego no dice cómo se corrige.
import { ErrorDeDominio } from "@crm/nucleo";
import { instanteDe, ORDEN_DEL_PRIMER_HECHO, type Pertenencia, pertenenciaDe } from "./circulaciones.ts";
import { type ErrorDeCampo, exigirSinErrores } from "./decision.ts";
import { enHoraOficial, LARGO_MAXIMO_DEL_MOTIVO, LARGO_MAXIMO_DEL_RESPALDO, textoAdmitido } from "./tomaDePosesion.ts";

export const PATRON_DE_ID_DE_PASO = "^trc_[0-9a-f-]{36}$";
export const PATRON_DE_ID_DE_CIRCULACION = "^cir_[0-9a-f-]{36}$";

export type NuevaCorreccion = {
  linea: string;
  /** El paso que se corrige. */
  transicionId: string;
  horaCorregida: string;
  motivo: string;
  /** El documento que dice la hora buena. */
  respaldo: string;
};

const faltas = (errores: ErrorDeCampo[]) =>
  exigirSinErrores(errores, "La corrección de la hora", "correccion-invalida");

/** Los datos de una corrección, sin espacios de más, o un 422 con todas las faltas. La hora tiene que haber pasado. */
export function validarCorreccion(
  entrada: NuevaCorreccion,
  ahora: Date,
): { horaCorregida: Date; motivo: string; respaldo: string } {
  const errores: ErrorDeCampo[] = [];
  const falta = (campo: string, mensaje: string) => errores.push({ campo, mensaje });
  const horaCorregida = instanteDe(entrada.horaCorregida);
  const [motivo, respaldo] = [entrada.motivo.trim(), entrada.respaldo.trim()];
  if (horaCorregida === null) falta("horaCorregida", "Fecha y hora con su huso, como 2027-03-01T10:30:00-03:00");
  // Se muestra al segundo: quien confirma tiene que ver lo mismo que se guarda.
  else if (horaCorregida.getUTCMilliseconds()) falta("horaCorregida", "Al segundo, sin fracción de segundo");
  else if (horaCorregida > ahora) {
    falta("horaCorregida", `Esa hora todavía no pasó: ahora son las ${enHoraOficial(ahora)}`);
  }
  if (!textoAdmitido(motivo, LARGO_MAXIMO_DEL_MOTIVO)) {
    falta("motivo", `Por qué se corrige, hasta ${LARGO_MAXIMO_DEL_MOTIVO} caracteres`);
  }
  if (!textoAdmitido(respaldo, LARGO_MAXIMO_DEL_RESPALDO)) {
    falta("respaldo", `El documento que dice la hora buena, hasta ${LARGO_MAXIMO_DEL_RESPALDO} caracteres`);
  }
  faltas(errores);
  return { horaCorregida: horaCorregida as Date, motivo, respaldo };
}

/**
 * Lo que solo se sabe con el paso leído. Se corrige la hora de cualquier paso ya informado; la programación no es un hecho
 * de la operación, y su hora la puso este sistema.
 */
export function exigirQueCorrija(
  paso: { linea: string; orden: number; horaVigente: Date },
  { linea, horaCorregida }: { linea: string; horaCorregida: Date },
): void {
  const errores: ErrorDeCampo[] = [];
  if (paso.linea !== linea) errores.push({ campo: "linea", mensaje: `El paso es de la línea ${paso.linea}` });
  if (paso.orden < ORDEN_DEL_PRIMER_HECHO) {
    errores.push({ campo: "transicionId", mensaje: "Es la programación del tren: su hora la pone el sistema" });
  } else if (enHoraOficial(paso.horaVigente) === enHoraOficial(horaCorregida)) {
    errores.push({ campo: "horaCorregida", mensaje: "Es la misma hora que ya vale para ese paso" });
  }
  faltas(errores);
}

/** El motivo escrito de quien descarta una corrección; 422 si falta. */
export function motivoDelDescarteDeLaCorreccion(motivo: string | null | undefined): string {
  const texto = motivo?.trim() ?? "";
  if (!textoAdmitido(texto, LARGO_MAXIMO_DEL_MOTIVO)) {
    faltas([{ campo: "motivo", mensaje: `Por qué se descarta, hasta ${LARGO_MAXIMO_DEL_MOTIVO} caracteres` }]);
  }
  return texto;
}

export type CambioPorLaCorreccion = {
  /** De quién es el hecho con la hora que valía, y de quién con la corregida. */
  de: Pertenencia;
  a: Pertenencia;
  cambiaElHecho: boolean;
  /** Contrato 5.5.2: el tren es de quien sea su primer hecho, así que solo cambia con él. */
  cambiaElTren: boolean;
};

export const cambioPorLaCorreccion = (
  orden: number,
  { lado_de: de, lado_a: a }: { lado_de: Pertenencia; lado_a: Pertenencia },
): CambioPorLaCorreccion => ({
  de,
  a,
  cambiaElHecho: de !== a,
  cambiaElTren: de !== a && orden === ORDEN_DEL_PRIMER_HECHO,
});

/** Contrato 5.5.2: de quién es un hecho con cada una de las dos horas, contra la toma de posesión que rige. */
export const ladosDe = (vigente: Date, corregida: Date, tomaDePosesion: Date | null) => ({
  lado_de: pertenenciaDe(vigente, tomaDePosesion),
  lado_a: pertenenciaDe(corregida, tomaDePosesion),
});

const error = (codigo: string, titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo, titulo, estado: 409, detalle });

/** Quien confirma lo hace sobre los lados que vio: si la hora de la toma cambió mientras tanto, 409. */
export function exigirLosMismosLados(pedido: ReturnType<typeof ladosDe>, ahora: ReturnType<typeof ladosDe>): void {
  if (pedido.lado_de === ahora.lado_de && pedido.lado_a === ahora.lado_a) return;
  throw error(
    "cambio-de-lado-distinto",
    "Cambió de quién es el hecho con esa corrección",
    `Al pedirla pasaba de «${pedido.lado_de}» a «${pedido.lado_a}»; ahora, de «${ahora.lado_de}» a «${ahora.lado_a}», ` +
      "porque cambió la hora de la toma de posesión. Descartá este pedido y pedila de nuevo",
  );
}

export const correccionPendiente = () =>
  error(
    "correccion-pendiente",
    "El paso ya tiene una corrección sin confirmar",
    "Hay que confirmarla o descartarla antes de pedir otra",
  );
