// La decisión del sistema de tráfico de cada línea (REQ-TRA-002; PBCG 3.2.11: se comunica dentro de los 120 días de la
// firma del contrato). Una línea en cada estado: comunicada, decidida sin comunicar y sin decidir.
import {
  type CargaDeModulo,
  type Contexto,
  contar,
  deEstaCarga,
  diaDeHace,
  fechaCivil,
  listar,
  pdf,
} from "./contexto.ts";
import { texto } from "./ficticios.ts";
import type { Cliente } from "./sucesos.ts";
import type { Linea } from "./ubicaciones.ts";

type Decision = {
  id: string;
  linea: string;
  version: number;
  decision: string | null;
  fundamento: string | null;
  cantidadDeComunicaciones?: number;
};
type Caso = {
  linea: Linea;
  /** Días entre la firma del contrato y el ancla. */
  firmadoHace: number;
  decision: "mantener_bcyl" | "sistema_alternativo" | null;
  sistema?: string;
  comunicar?: true;
};

const RUTA = "/trafico/decisiones-de-sistema";
const FUNDAMENTO = texto("licencias y adecuaciones inventadas");
const CASOS: readonly Caso[] = [
  { linea: "belgrano", firmadoHace: 150, decision: "mantener_bcyl", comunicar: true },
  { linea: "san-martin", firmadoHace: 100, decision: "sistema_alternativo", sistema: "sistema de tráfico inventado" },
  { linea: "urquiza", firmadoHace: 140, decision: null },
];

export async function cargarTrafico(cliente: Cliente, { ancla, tomaDePosesion }: Contexto): Promise<CargaDeModulo> {
  const pendientes: string[] = [];
  const existentes = await listar<Decision>(cliente, RUTA, "decisiones");
  for (const caso of CASOS) {
    const { linea, firmadoHace, decision, sistema } = caso;
    const registrada =
      existentes.find((d) => d.linea === linea) ??
      (await cliente.hacer<Decision>("concesionario", RUTA, {
        linea,
        firmaDelContrato: diaDeHace(ancla, firmadoHace),
        tomaDePosesion: fechaCivil(tomaDePosesion),
        decision,
        decididaEl: decision && diaDeHace(ancla, firmadoHace - 40),
        sistema: sistema ? texto(sistema) : null,
        fundamento: decision && FUNDAMENTO,
      }));
    if (!caso.comunicar || registrada.cantidadDeComunicaciones) continue;
    // Una decisión que cargó o cambió una persona no se comunica por ella.
    const { registradoPor } = await cliente.leer<{ registradoPor: string }>(
      "concesionario",
      `${RUTA}/${registrada.id}`,
    );
    if (registrada.fundamento !== FUNDAMENTO || registrada.version > 1 || !deEstaCarga(registradoPor)) {
      pendientes.push(`Tráfico, comunicación de la decisión de ${linea}: la cargó o la cambió una persona`);
      continue;
    }
    await cliente.hacer("concesionario", `${RUTA}/${registrada.id}/comunicaciones`, {
      version: registrada.version,
      comunicadaEl: diaDeHace(ancla, firmadoHace - 60),
      referencia: texto("nota inventada a la AC"),
      constancia: pdf(`Constancia de la nota del sistema de tráfico, línea ${linea}`),
    });
  }
  const decisiones = await listar<Decision>(cliente, RUTA, "decisiones");
  const estado = (d: Decision) =>
    d.cantidadDeComunicaciones ? "comunicada" : d.decision ? "decidida sin comunicar" : "sin decidir";
  return { cuenta: contar(decisiones, estado), pendientes };
}
