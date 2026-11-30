// Sistema conectado de una línea (REQ-STC-002). Contrato 5.2.1 inc. 7: en la transición se decide si se mantienen los
// sistemas de BCyL con sus licencias o se propone otro que cumpla el técnico art. 9. Contrato 7.7.2: el sistema de BCyL
// con licencias vigentes, o un sistema alternativo con «las licencias, certificaciones y adecuaciones necesarias».
// PBCP Belgrano anexo 4: ningún contrato de software ni licencia del STC pasa al concesionario, así que el instrumento
// que respalda cada línea se registra con su vigencia.

import { ErrorDeDominio } from "@crm/nucleo";
import { esFechaCivil } from "@crm/plazos";
import {
  esLineaDeLaConcesion,
  esTipoDeInstrumento,
  esTipoDeSistema,
  type TipoDeInstrumento,
  type TipoDeSistema,
} from "./catalogos.ts";

/** Licencia o contrato que respalda el sistema, con su vigencia (fechas `AAAA-MM-DD`, ambas inclusive). */
export type Instrumento = {
  tipo: TipoDeInstrumento;
  /** Número o identificación del instrumento. */
  referencia: string;
  vigenteDesde: string;
  /** Último día de vigencia. */
  venceEl: string;
};

export type DatosDeSistema = {
  linea: string;
  tipo: TipoDeSistema;
  /** Nombre del sistema o de su proveedor. */
  nombre: string;
  /** `null` solo para el simulador. */
  instrumento: Instrumento | null;
  /** Fecha (`AAAA-MM-DD`) desde la que rige esta configuración en la línea. */
  rigeDesde: string;
};

export type ErrorDeCampo = { campo: string; mensaje: string };

export const LARGO_MAXIMO = 200;

const texto = (valor: string, campo: string, que: string): ErrorDeCampo[] => {
  if (valor.trim() === "") return [{ campo, mensaje: `${que} obligatorio` }];
  if (valor.length > LARGO_MAXIMO) return [{ campo, mensaje: `${que} de hasta ${LARGO_MAXIMO} caracteres` }];
  return [];
};

const fecha = (valor: string, campo: string): ErrorDeCampo[] =>
  esFechaCivil(valor) ? [] : [{ campo, mensaje: "Fecha AAAA-MM-DD válida" }];

/** Las faltas de una licencia o un contrato; `prefijo` antecede cada campo (`instrumento.` en el alta del sistema). */
export function erroresDeInstrumento(instrumento: Instrumento, prefijo = ""): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!esTipoDeInstrumento(instrumento.tipo)) {
    errores.push({ campo: `${prefijo}tipo`, mensaje: "Licencia o contrato (contrato 7.7.2)" });
  }
  errores.push(...texto(instrumento.referencia, `${prefijo}referencia`, "Referencia del instrumento"));
  const desde = fecha(instrumento.vigenteDesde, `${prefijo}vigenteDesde`);
  const hasta = fecha(instrumento.venceEl, `${prefijo}venceEl`);
  errores.push(...desde, ...hasta);
  if (desde.length === 0 && hasta.length === 0 && instrumento.venceEl <= instrumento.vigenteDesde) {
    errores.push({ campo: `${prefijo}venceEl`, mensaje: "Vencimiento posterior al inicio de la vigencia" });
  }
  return errores;
}

/** Todas las faltas de los datos, por campo y en orden estable. */
export function erroresDeSistema(datos: DatosDeSistema): ErrorDeCampo[] {
  const errores: ErrorDeCampo[] = [];
  if (!esLineaDeLaConcesion(datos.linea)) {
    errores.push({ campo: "linea", mensaje: "Belgrano, San Martín o Urquiza" });
  }
  if (!esTipoDeSistema(datos.tipo)) {
    errores.push({ campo: "tipo", mensaje: "STC de BCyL, sistema alternativo o simulador (contrato 7.7.2)" });
  }
  errores.push(...texto(datos.nombre, "nombre", "Nombre del sistema"));
  errores.push(...fecha(datos.rigeDesde, "rigeDesde"));
  if (datos.tipo === "simulador") {
    if (datos.instrumento !== null) {
      errores.push({ campo: "instrumento", mensaje: "El simulador no lleva licencia ni contrato" });
    }
  } else if (esTipoDeSistema(datos.tipo)) {
    // Contrato 7.7.2: un sistema real solo opera con su licencia o su contrato.
    if (datos.instrumento === null) {
      errores.push({ campo: "instrumento", mensaje: "Licencia o contrato que respalda el sistema (contrato 7.7.2)" });
    } else {
      errores.push(...erroresDeInstrumento(datos.instrumento, "instrumento."));
    }
  }
  return errores;
}

/** Lanza un 422 con todas las faltas juntas. */
export function exigirSinErrores(errores: readonly ErrorDeCampo[]): void {
  if (errores.length === 0) return;
  throw new ErrorDeDominio({
    codigo: "sistema-conectado-invalido",
    titulo: "El sistema conectado de la línea no es válido",
    estado: 422,
    detalle: errores.map((e) => `${e.campo}: ${e.mensaje}`).join("; "),
    errores: [...errores],
  });
}
