// El peaje máximo de cada línea (REQ-PEA-001): el de la adjudicación, dentro del piso y el tope de su PBCP (art. 7), y
// sus cambios. Los valores no se editan: cada uno se reconoce por la clave de su acto.
import {
  type CargaDeModulo,
  type Contexto,
  conLaClave,
  contar,
  diaDeHace,
  LINEAS,
  listar,
  type Tramo,
} from "./contexto.ts";
import { claveDelTexto, textoConClave } from "./ficticios.ts";
import type { Cliente } from "./sucesos.ts";
import type { Linea } from "./ubicaciones.ts";

type Valor = { linea: string; causa: string; acto: { descripcion: string } };
type Caso = { causa: string; hace: number; valor: string; componenteRecomposicion?: string };
/** Un valor de tramo rige por un plazo. */
type CasoDeTramo = Caso & { tramo: Tramo; dias: number };

const RUTA = "/peaje/peaje-maximo";
const CASOS: Record<Linea, readonly Caso[]> = {
  belgrano: [
    { causa: "adjudicacion", hace: 300, valor: "0.01500" },
    { causa: "actualizacion_anual", hace: 60, valor: "0.01560" },
  ],
  "san-martin": [
    { causa: "adjudicacion", hace: 300, valor: "0.01400" },
    { causa: "suba_oo", hace: 90, valor: "0.01470" },
  ],
  urquiza: [
    { causa: "adjudicacion", hace: 300, valor: "0.01600" },
    { causa: "recomposicion", hace: 45, valor: "0.01650", componenteRecomposicion: "0.00050" },
  ],
};
/** Contrato 13.3.1: el aumento del C-14 es de ese ramal. */
const RAMAL_C14 = "c14";

export async function cargarPeaje(cliente: Cliente, { referencia, tramos }: Contexto): Promise<CargaDeModulo> {
  const existentes = await listar<Valor>(cliente, RUTA, "valores");
  const registrar = async (linea: Linea, caso: Caso | CasoDeTramo) => {
    const { causa, hace, valor, componenteRecomposicion } = caso;
    const clave = `${linea}-${causa}`;
    if (conLaClave(existentes, clave, (v) => [v.acto.descripcion])) return;
    await cliente.hacer("concesionario", RUTA, {
      linea,
      causa,
      valor,
      ...(componenteRecomposicion ? { componenteRecomposicion } : {}),
      acto: { descripcion: textoConClave(clave, "acto inventado"), fecha: diaDeHace(referencia, hace + 10) },
      vigenteDesde: diaDeHace(referencia, hace),
      ...("tramo" in caso
        ? {
            tramo: { ramal: caso.tramo.ramal, kmDesde: caso.tramo.kmDesde, kmHasta: caso.tramo.kmHasta },
            vigenteHasta: diaDeHace(referencia, hace - caso.dias),
          }
        : {}),
    });
  };
  const pendientes: string[] = [];
  // El historial no se reescribe hacia atrás: donde una persona ya cargó un valor, estos no entran.
  const deUnaPersona = (linea: Linea) =>
    existentes.some((v) => v.linea === linea && claveDelTexto(v.acto.descripcion) === null);
  for (const linea of LINEAS) {
    if (deUnaPersona(linea)) pendientes.push(`Peaje, línea ${linea}: ya tiene valores que cargó una persona`);
    else for (const caso of CASOS[linea]) await registrar(linea, caso);
  }
  const cuenta = async () => contar(await listar<Valor>(cliente, RUTA, "valores"), (v) => v.causa);
  if (deUnaPersona("belgrano")) return { cuenta: await cuenta(), pendientes };

  const [algunTramo] = tramos.belgrano.filter((t) => t.ramal !== RAMAL_C14);
  const c14 = tramos.belgrano.find((t) => t.ramal === RAMAL_C14);
  if (algunTramo) {
    const caso = { causa: "incremento_temporal_tramo", hace: 30, valor: "0.01700", tramo: algunTramo, dias: 365 };
    await registrar("belgrano", caso);
  } else pendientes.push("Peaje, incremento de un tramo: la red de Belgrano no está cargada");
  if (c14) await registrar("belgrano", { causa: "ramal_c14", hace: 30, valor: "0.01800", tramo: c14, dias: 5 * 365 });
  else pendientes.push("Peaje, aumento del ramal C-14: ese ramal no está en la red");
  return { cuenta: await cuenta(), pendientes };
}
