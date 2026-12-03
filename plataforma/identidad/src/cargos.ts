// Cargos funcionales: el puesto que ocupa el usuario, que habilita a firmar por él (ADR 0013, opción A).
// Van en el token aparte de los roles de base: un cargo no da acciones ni alcance (`exigir`, `puede` y
// `filtroDeAlcance` solo miran `roles` y `alcance`). Su línea o ramal dice dónde lo ocupa: un Jefe de Vía y Obras de
// una línea no firma por otra.

import { ErrorDeDominio } from "@crm/nucleo";
import type { Usuario } from "./permisos.ts";

type DefinicionDeCargo = {
  nombre: string;
  /** Artículo del pliego que pide la firma de este cargo. */
  articulo: string;
};

/** Cargos que firman los documentos del expediente del suceso (SO-PE-001 y SO-001). */
export const CARGOS = {
  // SO-PE-001 V.1.6 a V.1.10: los cuatro jefes firman el informe sectorial de descarrilamiento (/02).
  jefe_via_y_obras: { nombre: "Jefe de Vía y Obras", articulo: "SO-PE-001 V.1.6 a V.1.10" },
  jefe_transporte: { nombre: "Jefe de Transporte", articulo: "SO-PE-001 V.1.6 a V.1.10" },
  jefe_mecanica: { nombre: "Jefe de Mecánica", articulo: "SO-PE-001 V.1.6 a V.1.10" },
  // SO-PE-001 V.1.10 y V.3.7: el Jefe de UP firma el /02, el /03 y la planilla de recursos (/04).
  jefe_up: { nombre: "Jefe de UP", articulo: "SO-PE-001 V.1.6 a V.1.10 y V.3.7" },
  // SO-PE-001 V.2.5: el Referente de SO redacta y firma el informe de incidente (/05).
  referente_so: { nombre: "Referente de Seguridad Operacional", articulo: "SO-PE-001 V.2.5" },
  // SO-001 IV.4.5 y SO-PE-001 V.5: el acta conjunta la firman los responsables de las dos empresas.
  responsable_concesionario: { nombre: "Responsable del concesionario", articulo: "SO-001 IV.4.5; SO-PE-001 V.5" },
  responsable_operador: {
    nombre: "Responsable del operador ferroviario",
    articulo: "SO-001 IV.4.5; SO-PE-001 V.5",
  },
} as const satisfies Record<string, DefinicionDeCargo>;

export type Cargo = keyof typeof CARGOS;

export const esCargo = (valor: string): valor is Cargo => Object.hasOwn(CARGOS, valor);

/**
 * Un cargo que ocupa el usuario. Sin línea, en toda la concesión; con ramal, solo en ese ramal de la línea.
 * Un ramal sin su línea no existe: el texto del cargo (`cargo@linea/ramal`) no lo puede expresar y se leería como un
 * cargo de toda la concesión. El tipo lo impide y `textoDeCargo` lo rechaza si llega igual.
 */
export type CargoOcupado =
  | { readonly cargo: Cargo; readonly linea?: string; readonly ramal?: undefined }
  | { readonly cargo: Cargo; readonly linea: string; readonly ramal: string };

/** Dónde se firma: la línea y el ramal del recurso (el suceso). */
export type Ubicacion = { linea?: string; ramal?: string };

/** Claim del token con los cargos (atributo multivaluado `cargos` del usuario en Keycloak). */
export const CLAIM_CARGOS = "cargos";

// Una línea o un ramal: letras, números, guion, guion bajo o punto. Nunca `*`: un cargo de toda la concesión va sin línea.
const UBICACION = /^[\p{L}\p{N}_.-]+$/u;

/** El cargo como valor del atributo de Keycloak: `cargo`, `cargo@linea` o `cargo@linea/ramal`. */
export function textoDeCargo(ocupado: CargoOcupado): string {
  if (ocupado.linea === undefined) {
    // Perder el ramal convertiría un cargo de un ramal en uno de toda la concesión: se rechaza.
    if (ocupado.ramal !== undefined) throw cargoSinLinea(ocupado.cargo, ocupado.ramal);
    return ocupado.cargo;
  }
  return ocupado.ramal === undefined
    ? `${ocupado.cargo}@${ocupado.linea}`
    : `${ocupado.cargo}@${ocupado.linea}/${ocupado.ramal}`;
}

const cargoSinLinea = (cargo: Cargo, ramal: string) =>
  new ErrorDeDominio({
    codigo: "cargo-sin-linea",
    titulo: "Cargo con ramal y sin línea",
    detalle: `El cargo ${cargo} del ramal ${ramal} no dice de qué línea es`,
  });

function cargoDesdeTexto(valor: unknown): CargoOcupado | null {
  if (typeof valor !== "string") return null;
  const [cargo = "", ubicacion, ...sobra] = valor.split("@");
  if (sobra.length > 0 || !esCargo(cargo)) return null;
  if (ubicacion === undefined) return { cargo };
  const [linea = "", ramal, ...resto] = ubicacion.split("/");
  if (resto.length > 0 || !UBICACION.test(linea)) return null;
  if (ramal === undefined) return { cargo, linea };
  return UBICACION.test(ramal) ? { cargo, linea, ramal } : null;
}

/**
 * Los cargos del claim. Un valor desconocido o mal formado se descarta sin descartar los demás ni rechazar el token:
 * un cargo de menos solo impide firmar por él, nunca da acceso. Un solo valor puede llegar como texto.
 */
export function cargosDesdeClaim(valor: unknown): CargoOcupado[] {
  const lista = typeof valor === "string" ? [valor] : Array.isArray(valor) ? valor : [];
  const vistos = new Set<string>();
  const cargos: CargoOcupado[] = [];
  for (const ocupado of lista.map(cargoDesdeTexto)) {
    if (ocupado === null || vistos.has(textoDeCargo(ocupado))) continue;
    vistos.add(textoDeCargo(ocupado));
    cargos.push(ocupado);
  }
  return cargos;
}

/**
 * El usuario ocupa el cargo en esa ubicación. Un cargo con línea exige la misma línea; con ramal, además el mismo
 * ramal. Sin la línea (o el ramal) de la ubicación no se puede comprobar: un cargo restringido no la cubre.
 * No mira roles, empresa ni alcance: quien firma tiene que pasar además `exigir` y el control de su empresa.
 */
export function ocupaCargo(usuario: Usuario, cargo: Cargo, ubicacion: Ubicacion): boolean {
  return (usuario.cargos ?? []).some(
    (ocupado) =>
      ocupado.cargo === cargo &&
      (ocupado.linea === undefined || ocupado.linea === ubicacion.linea) &&
      (ocupado.ramal === undefined || ocupado.ramal === ubicacion.ramal),
  );
}
