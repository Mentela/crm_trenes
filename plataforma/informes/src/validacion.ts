// Validación de los datos que recibe una plantilla. Los datos llegan como JSON (los que se guardan con el informe),
// así que cada plantilla los revisa antes de componer: un dato que falta no puede salir como «undefined» en un
// informe a la CNRT (contrato 24: información incompleta = no presentada).
import { ErrorDeDominio } from "@crm/nucleo";

export const datosInvalidos = (campo: string, mensaje: string) =>
  new ErrorDeDominio({
    codigo: "datos-invalidos",
    titulo: "Datos del informe inválidos",
    estado: 400,
    detalle: `${campo}: ${mensaje}`,
    errores: [{ campo, mensaje }],
  });

export function objeto(valor: unknown, campo: string): Record<string, unknown> {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
    throw datosInvalidos(campo, "Tiene que ser un objeto");
  }
  return valor as Record<string, unknown>;
}

export function texto(valor: unknown, campo: string, opciones: { vacio?: boolean } = {}): string {
  if (typeof valor !== "string") throw datosInvalidos(campo, "Tiene que ser texto");
  if (!opciones.vacio && valor.trim() === "") throw datosInvalidos(campo, "No puede estar vacío");
  return valor;
}

export function textoONulo(valor: unknown, campo: string): string | null {
  if (valor === null) return null;
  if (typeof valor !== "string") throw datosInvalidos(campo, "Tiene que ser texto o null");
  return valor;
}

export function numero(valor: unknown, campo: string, opciones: { minimo?: number } = {}): number {
  if (typeof valor !== "number" || !Number.isFinite(valor)) throw datosInvalidos(campo, "Tiene que ser un número");
  if (opciones.minimo !== undefined && valor < opciones.minimo) {
    throw datosInvalidos(campo, `Tiene que ser mayor o igual a ${opciones.minimo}`);
  }
  return valor;
}

const INSTANTE = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
const DIA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** El día existe en el calendario (rechaza 30 de febrero, que Date corregiría en silencio). */
function diaExiste(anio: string, mes: string, dia: string): boolean {
  const fecha = new Date(Date.UTC(Number(anio), Number(mes) - 1, Number(dia)));
  return fecha.getUTCMonth() === Number(mes) - 1 && fecha.getUTCDate() === Number(dia);
}

/** Instante ISO 8601 con zona horaria explícita (Z u offset): sin zona, la hora sería ambigua. */
export function instante(valor: unknown, campo: string): string {
  const cadena = texto(valor, campo);
  const partes = INSTANTE.exec(cadena);
  if (!partes || !diaExiste(partes[1] as string, partes[2] as string, partes[3] as string)) {
    throw datosInvalidos(campo, "Tiene que ser una fecha y hora ISO 8601 con zona horaria");
  }
  return cadena;
}

export function dia(valor: unknown, campo: string): string {
  const cadena = texto(valor, campo);
  const partes = DIA.exec(cadena);
  if (!partes || !diaExiste(partes[1] as string, partes[2] as string, partes[3] as string)) {
    throw datosInvalidos(campo, "Tiene que ser un día AAAA-MM-DD");
  }
  return cadena;
}

export function lista<T>(valor: unknown, campo: string, item: (valor: unknown, campo: string) => T): T[] {
  if (!Array.isArray(valor)) throw datosInvalidos(campo, "Tiene que ser una lista");
  return valor.map((v, i) => item(v, `${campo}[${i}]`));
}
