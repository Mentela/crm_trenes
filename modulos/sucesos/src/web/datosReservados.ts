// Lectura auditada de los datos reservados del suceso desde el detalle (T1-87; REQ-SUC-007 y REQ-SUC-024; Ley
// 25.326): el pedido a `POST /sucesos/:id/datos-reservados/lecturas` con el motivo y lo que devuelve. No pasa por
// TanStack Query a propósito: lo leído vive solo en el estado del componente que lo muestra y se va al ocultarlo o al
// salir de la página, sin quedar en ninguna caché del cliente (la API, además, responde `cache-control: no-store`).
import { type Pedir, pedir } from "@crm/ui";
import { mensajeDeError } from "./api.ts";
import type { Problema } from "./modelo.ts";

type Texto = string | null;

export type PersonaReservada = {
  id: string;
  rol: string;
  nombre: Texto;
  documento: Texto;
  legajo: Texto;
  domicilio: Texto;
  contacto: Texto;
  lesiones: Texto;
  registradaEn: string;
};

export type VersionReservada = {
  numero: number;
  contenido: Record<string, unknown>;
  huella: string;
  motivo: Texto;
  registradaEn: string;
};

export type DocumentoReservado = {
  id: string;
  tipo: string;
  nombre: string;
  formulario: string;
  versiones: VersionReservada[];
};

export type PedidoReservado = {
  id: string;
  notificadoEn: string;
  agente: { nombre: Texto; legajo: Texto };
  contenido: Record<string, unknown>;
  huella: string;
  descargo: {
    id: string;
    firmadoEn: string;
    recibidoEn: string;
    contenido: Record<string, unknown>;
    huella: string;
  } | null;
};

export type DatosReservados = {
  sucesoId: string;
  personas: PersonaReservada[];
  documentos: DocumentoReservado[];
  pedidosDeInforme: PedidoReservado[];
};

/** El mismo tope que valida la API (`dominio/datosReservados.ts`). */
export const MOTIVO_MAXIMO = 500;

export const ROLES_DE_PERSONA: Record<string, string> = {
  conductor: "Conductor",
  jefe_tren: "Jefe de tren",
  testigo: "Testigo",
  victima: "Víctima",
  conductor_vehiculo: "Conductor de vehículo",
  socorrista: "Socorrista",
  personal: "Personal",
};

export const rolDePersona = (rol: string) => ROLES_DE_PERSONA[rol] ?? rol;

/** Los datos de una persona, en el orden del formulario /03, solo los que tienen valor. */
export function filasDePersona(p: PersonaReservada): { termino: string; valor: string }[] {
  const filas: [string, Texto][] = [
    ["Nombre", p.nombre],
    ["Documento", p.documento],
    ["Legajo", p.legajo],
    ["Domicilio", p.domicilio],
    ["Contacto", p.contacto],
    ["Lesiones", p.lesiones],
  ];
  return filas.filter((f): f is [string, string] => f[1] !== null).map(([termino, valor]) => ({ termino, valor }));
}

/** El contenido libre de un formulario en renglones de clave y valor; lo que no es texto va como JSON. */
export function filasDeContenido(contenido: Record<string, unknown>): { termino: string; valor: string }[] {
  return Object.entries(contenido).map(([termino, valor]) => ({
    termino,
    valor: typeof valor === "string" ? valor : JSON.stringify(valor),
  }));
}

/** Quién es el agente de un pedido: su nombre, su legajo o los dos. */
export function agenteDe(agente: PedidoReservado["agente"]): string {
  return [agente.nombre, agente.legajo && `legajo ${agente.legajo}`].filter(Boolean).join(", ") || "Sin identificar";
}

export type ResultadoDeLectura = { ok: true; datos: DatosReservados } | { ok: false; estado: number; mensaje: string };

function mensajeDeLectura(estado: number, problema: Problema): string {
  if (estado === 403) return "Tu usuario no tiene el rol de datos reservados, o tu rol no permite leer.";
  if (estado === 404) return "No encontramos el suceso, o está fuera de tu alcance.";
  return mensajeDeError(estado, problema.detail ?? problema.title);
}

/** Pide los datos reservados del suceso con el motivo, que queda en la auditoría. */
export async function leerDatosReservados(
  rutaDelSuceso: string,
  motivo: string,
  cliente: Pedir = pedir,
): Promise<ResultadoDeLectura> {
  let respuesta: Response;
  try {
    respuesta = await cliente(`${rutaDelSuceso}/datos-reservados/lecturas`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ motivo }),
      cache: "no-store",
    });
  } catch {
    return { ok: false, estado: 0, mensaje: mensajeDeError(0) };
  }
  if (respuesta.ok) return { ok: true, datos: (await respuesta.json()) as DatosReservados };
  let problema: Problema = {};
  try {
    problema = (await respuesta.json()) as Problema;
  } catch {
    // Sin cuerpo problem+json: el mensaje sale del estado.
  }
  return { ok: false, estado: respuesta.status, mensaje: mensajeDeLectura(respuesta.status, problema) };
}
