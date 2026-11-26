// Plantillas versionadas (REQ-PLA-009). Una plantilla es código: valida los datos y los compone en un Documento.
// Una versión ya usada para emitir no se edita nunca: un cambio de formato es una versión nueva, y la anterior
// queda registrada para poder regenerar los informes que se emitieron con ella ante un sumario.
import { ErrorDeDominio } from "@crm/nucleo";
import type { Documento } from "./documento.ts";

export type ContextoDePlantilla = {
  /** Fecha de corte de los datos: el informe dice «al» este momento. */
  corte: Date;
};

export type Plantilla<Datos> = {
  /** Minúsculas, dígitos y guiones: forma parte de la clave del archivo. */
  id: string;
  /** Entero positivo. */
  version: number;
  /** Revisa los datos (que llegan como JSON) y los devuelve tipados; lanza `datos-invalidos` si no sirven. */
  validar(datos: unknown): Datos;
  /** Arma el documento. Tiene que ser pura: nada de `new Date()`, azar ni Intl (ver formatos.ts). */
  componer(datos: Datos, contexto: ContextoDePlantilla): Documento;
};

/** Cualquier plantilla, sin importar el tipo de sus datos (lo que `validar` devuelve es lo que `componer` recibe). */
export type PlantillaRegistrable = {
  id: string;
  version: number;
  validar(datos: unknown): unknown;
  componer(datos: never, contexto: ContextoDePlantilla): Documento;
};

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

export function definirPlantilla<Datos>(plantilla: Plantilla<Datos>): Plantilla<Datos> {
  if (!ID.test(plantilla.id)) {
    throw new Error(`Id de plantilla inválido: "${plantilla.id}" (minúsculas, dígitos y guiones, hasta 40)`);
  }
  if (!Number.isInteger(plantilla.version) || plantilla.version < 1) {
    throw new Error(`Versión de plantilla inválida: ${plantilla.version} (entero positivo)`);
  }
  return plantilla;
}

export type RegistroDePlantillas = {
  /** Una versión exacta o, sin versión, la última. Lanza `plantilla-desconocida` (404) si no está. */
  obtener(id: string, version?: number): PlantillaRegistrable;
  /** Versiones registradas de una plantilla, de menor a mayor. */
  versiones(id: string): number[];
};

const desconocida = (id: string, version?: number) =>
  new ErrorDeDominio({
    codigo: "plantilla-desconocida",
    titulo: "Plantilla de informe desconocida",
    estado: 404,
    detalle: version === undefined ? id : `${id} v${version}`,
  });

export function crearRegistroDePlantillas(plantillas: readonly PlantillaRegistrable[]): RegistroDePlantillas {
  const porId = new Map<string, Map<number, PlantillaRegistrable>>();
  for (const plantilla of plantillas) {
    const versiones = porId.get(plantilla.id) ?? new Map<number, PlantillaRegistrable>();
    if (versiones.has(plantilla.version)) {
      throw new Error(`La plantilla ${plantilla.id} v${plantilla.version} ya está registrada`);
    }
    versiones.set(plantilla.version, plantilla);
    porId.set(plantilla.id, versiones);
  }
  const versiones = (id: string) => [...(porId.get(id)?.keys() ?? [])].sort((a, b) => a - b);

  return {
    versiones,
    obtener(id, version) {
      const buscada = version ?? versiones(id).at(-1);
      const plantilla = buscada === undefined ? undefined : porId.get(id)?.get(buscada);
      if (!plantilla) throw desconocida(id, version);
      return plantilla;
    },
  };
}
