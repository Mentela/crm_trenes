// Lector tolerante de `sucesos.suceso-registrado` versión 1 (ADR 0009 §3): boletines no importa `@crm/sucesos`. Lee solo lo
// que el boletín guarda y descarta lo demás, también lo que el evento traiga mañana.
//
// REQ-BOL-001: cada suceso tiene su boletín, así que acepta todo lo que acepta el alta de sucesos. Sucesos no rechaza lo que
// cae fuera de la concesión, lo marca (`fueraDeLaConcesion`): cualquier código de línea y de ramal, y un km que entre en
// `numeric(9, 3)`. La empresa es la del token de quien lo registró, tal cual: decide quién lo ve.
//
// Ley 25.326, art. 4 inc. 1 (datos no excesivos): el vínculo y dónde fue. El número que arma sucesos (`BEL-2027-0001`) no
// lleva espacios: una descripción puesta por error en `numero` no se copia.
import { KM_MAXIMO_DE_UN_SUCESO, PATRON_DEL_CODIGO } from "./catalogos.ts";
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
const CODIGO = new RegExp(PATRON_DEL_CODIGO);
const conForma = (valor: unknown, patron: RegExp) => typeof valor === "string" && patron.test(valor);

const VALIDOS: Record<string, (valor: unknown) => boolean> = {
  sucesoId: (v) => conForma(v, IDENTIFICADOR),
  numero: (v) => conForma(v, IDENTIFICADOR),
  empresaId: (v) => typeof v === "string" && v !== "",
  linea: (v) => conForma(v, CODIGO),
  ramal: (v) => conForma(v, CODIGO),
  km: (v) => typeof v === "number" && v >= 0 && v <= KM_MAXIMO_DE_UN_SUCESO,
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
