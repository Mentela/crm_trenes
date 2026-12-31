// Lector tolerante de `sucesos.suceso-registrado` versión 1 (ADR 0009 §3): boletines no importa `@crm/sucesos`. Lee solo lo
// que el boletín guarda y descarta lo demás, también lo que el evento traiga mañana.
//
// Ley 25.326, art. 4 inc. 1 (datos no excesivos): el vínculo y dónde fue. Ninguno de estos campos admite un texto libre: los
// identificadores no llevan espacios, así que una descripción puesta por error en `numero` no se copia.
import { KM_MAXIMO, LINEAS_DE_LA_CONCESION, PATRON_DEL_RAMAL } from "./catalogos.ts";
import { kmAlMetro } from "./novedades.ts";

export const EVENTO_DE_SUCESO = "sucesos.suceso-registrado";
export const VERSION_DEL_EVENTO_DE_SUCESO = 1;

export type SucesoDelBoletin = {
  sucesoId: string;
  sucesoNumero: string;
  empresaId: string;
  linea: string;
  ramal: string;
  km: number;
};

/**
 * El evento no se puede leer. El handler falla y el worker lo reintenta y lo deja entre las entregas agotadas, sin frenar a
 * los demás. Nombra los campos y nunca sus valores: el mensaje puede llegar a un log.
 */
export class EventoDeSucesoIlegible extends Error {
  override name = "EventoDeSucesoIlegible";
  constructor(readonly campos: readonly string[]) {
    super(`No se puede leer ${EVENTO_DE_SUCESO}: ${campos.join(", ")}`);
  }
}

const IDENTIFICADOR = /^[A-Za-z0-9_-]{1,100}$/;
const RAMAL = new RegExp(PATRON_DEL_RAMAL);
const conForma = (valor: unknown, patron: RegExp) => typeof valor === "string" && patron.test(valor);

const VALIDOS: Record<string, (valor: unknown) => boolean> = {
  sucesoId: (v) => conForma(v, IDENTIFICADOR),
  numero: (v) => conForma(v, IDENTIFICADOR),
  empresaId: (v) => conForma(v, /^\S{1,200}$/),
  linea: (v) => (LINEAS_DE_LA_CONCESION as readonly unknown[]).includes(v),
  ramal: (v) => conForma(v, RAMAL),
  km: (v) => typeof v === "number" && v >= 0 && v <= KM_MAXIMO,
};

export function leerSuceso(evento: { version: number; datos: unknown }): SucesoDelBoletin {
  // Un cambio incompatible sube la versión. Ignorarla perdería incidentes en silencio: falla y se ve.
  if (evento.version !== VERSION_DEL_EVENTO_DE_SUCESO) throw new EventoDeSucesoIlegible(["version"]);
  const datos = (typeof evento.datos === "object" && evento.datos !== null ? evento.datos : {}) as Record<
    string,
    unknown
  >;
  const campos = Object.keys(VALIDOS).filter((campo) => !VALIDOS[campo]?.(datos[campo]));
  if (campos.length > 0) throw new EventoDeSucesoIlegible(campos);
  return {
    sucesoId: datos.sucesoId as string,
    sucesoNumero: datos.numero as string,
    empresaId: datos.empresaId as string,
    linea: datos.linea as string,
    ramal: datos.ramal as string,
    km: kmAlMetro(datos.km as number),
  };
}
