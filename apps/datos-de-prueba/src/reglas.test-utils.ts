// «Nadie es real» (Ley 25.326, arts. 2 y 4): qué puede llevar cada campo que se envía. Lo usan los tests de la carga.
import { expect } from "vitest";
import { esCuilValido, NOMBRES, PREFIJO } from "./ficticios.ts";
import type { Pedido } from "./montaje.ts";

export type Regla = (valor: string) => boolean;

export const con =
  (patron: RegExp): Regla =>
  (valor) =>
    patron.test(valor);
export const libre = con(/^DATO DE PRUEBA: \S/);
export const conSuClave = con(/^DATO DE PRUEBA \[[^\]]+\]: \S/);
export const codigo = con(/^[a-z][a-z0-9_-]*$/);
export const instante = con(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
export const fecha = con(/^\d{4}-\d{2}-\d{2}$/);
export const nombre: Regla = (valor) => (NOMBRES as readonly string[]).includes(valor);
export const pdf: Regla = (valor) => {
  const contenido = Buffer.from(valor, "base64").toString("latin1");
  const textos = [...contenido.matchAll(/^\((.*)\) Tj/gm)].map((m) => m[1]);
  return contenido.startsWith("%PDF-") && textos[0] === PREFIJO;
};
export const foto: Regla = (valor) => {
  const contenido = Buffer.from(valor, "base64").toString("latin1");
  return contenido.slice(1, 4) === "PNG" && contenido.includes(`tEXtComment\0${PREFIJO}: `);
};

/** Cada texto de un cuerpo con la ruta de su campo (sin los índices de las listas). */
function textosDe(valor: unknown, campo = ""): [campo: string, texto: string][] {
  if (typeof valor === "string") return [[campo, valor]];
  if (Array.isArray(valor)) return valor.flatMap((v) => textosDe(v, campo));
  if (valor === null || typeof valor !== "object") return [];
  return Object.entries(valor).flatMap(([clave, v]) => textosDe(v, campo ? `${campo}.${clave}` : clave));
}

export function textosPorCampo(enviados: readonly Pedido[]): Map<string, Set<string>> {
  const textos = new Map<string, Set<string>>();
  for (const { url, cuerpo } of enviados) {
    const ruta = url.replace(/[a-z]{3}_[0-9a-f-]{36}/, ":id");
    for (const [campo, valor] of textosDe(cuerpo)) {
      const clave = `${ruta} ${campo}`;
      textos.set(clave, (textos.get(clave) ?? new Set()).add(valor));
    }
  }
  return textos;
}

/** Los archivos en base64 (`contenido`) y las huellas no son textos: los controla la regla de su campo. */
export function exigirSinDatosDePersonas(textos: Map<string, Set<string>>): void {
  for (const [campo, valores] of textos) {
    if (campo.endsWith("huella") || /[. ]contenido$/.test(campo)) continue;
    for (const valor of valores) {
      for (const [cuil] of valor.matchAll(/\b\d{2}-?\d{8}-?\d\b/g)) expect(esCuilValido(cuil), campo).toBe(false);
      expect(valor, campo).not.toMatch(/\bDNI\b|\b\d{1,2}\.\d{3}\.\d{3}\b/);
      expect(valor.replaceAll("@example.org", ""), campo).not.toContain("@");
      expect(valor, campo).not.toMatch(/\b([A-Z]{3} ?\d{3}|[A-Z]{2} ?\d{3} ?[A-Z]{2})\b/);
    }
  }
}
