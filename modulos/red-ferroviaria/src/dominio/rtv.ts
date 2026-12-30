// El Responsable Técnico de Vía (RTV) que decide la velocidad máxima y la carga por eje (T2-01; REQ-RED-010). Reglas puras.
//
// Técnico 25.3.7.9 y 26.5.2: el RTV fija las prestaciones máximas de circulación. Anexo IV 5.2: subir la carga o la velocidad
// sin cumplir los requisitos lleva 10.000 UP. Por eso cada cambio de esas dos capas dice quién lo decidió, además de su
// fundamento, y el acto que autoriza una suba (`correccionDeCapas.ts`), por cualquier ruta.
//
// Ley 25.326, arts. 4, 9 y 10: es una persona. Su nombre y su cargo se guardan en `decisiones_del_rtv` y no van en ningún
// evento, puerto ni log; en la auditoría van como «[reservado]». Por HTTP, quién los ve está en `aplicacion/quienVeAlRtv.ts`.
import type { Capa } from "./capas.ts";
import { faltasDeLaPersona } from "./textosEnLaAuditoria.ts";
import { cambioInvalido, type ErrorDeCampo } from "./vigencia.ts";

/** Las capas que decide el RTV, con el dato que lleva el valor. */
export const DATO_QUE_DECIDE_EL_RTV = { velocidad: "kmPorHora", "carga-por-eje": "toneladas" } as const;
export type CapaDelRtv = keyof typeof DATO_QUE_DECIDE_EL_RTV;
export const CAPAS_DEL_RTV = Object.keys(DATO_QUE_DECIDE_EL_RTV) as CapaDelRtv[];

export const laDecideElRtv = (capa: Capa): capa is CapaDelRtv => capa in DATO_QUE_DECIDE_EL_RTV;

export type Rtv = { nombre: string; cargo: string };

const texto = (valor: unknown) => (typeof valor === "string" ? valor.trim() : "");

/**
 * El RTV de un cambio que toca esas capas, con su nombre y su cargo (`cambio-invalido`, 422, si falta alguno o si traen un
 * documento, un teléfono o un correo). En las demás capas no va: nadie lo leería, y quedaría guardado un dato personal de más
 * (Ley 25.326, art. 4).
 */
export function exigirRtv(capas: readonly Capa[], rtv: unknown): Rtv | undefined {
  const deLasSuyas = capas.some(laDecideElRtv);
  if (!deLasSuyas) {
    if (rtv === undefined) return undefined;
    throw cambioInvalido([{ campo: "rtv", mensaje: "El RTV va solo con la velocidad máxima o la carga por eje" }]);
  }
  if (typeof rtv !== "object" || rtv === null) {
    throw cambioInvalido([
      { campo: "rtv", mensaje: "La velocidad máxima y la carga por eje las decide el RTV: va su nombre y su cargo" },
    ]);
  }
  const { nombre, cargo } = rtv as Record<string, unknown>;
  const leido: Rtv = { nombre: texto(nombre), cargo: texto(cargo) };
  const faltan: ErrorDeCampo[] = (["nombre", "cargo"] as const)
    .filter((campo) => leido[campo] === "")
    .map((campo) => ({ campo: `rtv/${campo}`, mensaje: `Falta el ${campo} del RTV que decide el cambio` }));
  const errores = [...faltan, ...faltasDeLaPersona(leido, { nombre: "rtv/nombre", cargo: "rtv/cargo" })];
  if (errores.length > 0) throw cambioInvalido(errores);
  return leido;
}

/** El fundamento del RTV al cargar una de esas capas, aunque también haya un acto (REQ-RED-010). */
export function exigirFundamentoDelRtv(capa: Capa, fundamento: unknown): void {
  if (!laDecideElRtv(capa) || texto(fundamento) !== "") return;
  throw cambioInvalido([{ campo: "fundamento", mensaje: "La decisión del RTV lleva su fundamento, además del acto" }]);
}
