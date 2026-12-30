// Quién ve por HTTP quién es el Responsable Técnico de Vía (RTV) que decidió una velocidad máxima o una carga por eje, y su
// fundamento (T2-01; REQ-RED-010; decidido por la sesión de revisión el 2026-12-30). Técnico 26.5.1 y 27.13.1.3: el
// concesionario designa al RTV y lo informa a la Autoridad de Control, ante la que responde; 26.5.2: decide las prestaciones
// de la vía. Ley 25.326, arts. 5 inc. 2 b y 11 inc. 3 b: sin su consentimiento, sus datos van solo a quien los necesita para
// una función del Estado o por una obligación legal. Interpretación: validar con el asesor.
import { tieneRol, type Usuario } from "@crm/identidad";
import type { Conexion } from "../contratos.ts";
import type { Rtv } from "../dominio/rtv.ts";
import type { FechaCivil } from "../dominio/vigencia.ts";
import { type DecisionDelRtv, taparFundamentos } from "./decisionesDelRtv.ts";
import { esDelConcesionario } from "./escrituraDelUsuario.ts";
import { type KmDesdeUnDia, kmQueMantiene } from "./kmQueMantiene.ts";
import type { SegmentoPublico } from "./versionesDeSegmento.ts";

/** La CNRT sabe que hay un fundamento cargado, sin su texto. */
export type RtvALaVista = Rtv & ({ fundamento: string | null } | { tieneFundamento: boolean });

/** Lo que ve un usuario del RTV de una decisión sobre un segmento; `undefined` si no ve quién es. */
export type VistaDelRtv = (decision: DecisionDelRtv | null, segmento: KmDesdeUnDia) => RtvALaVista | null | undefined;

/**
 * El concesionario ve el nombre, el cargo y el fundamento; la CNRT, el nombre y el cargo; un subcontratista que hoy mantiene
 * todo el segmento, lo mismo que el concesionario, de lo que cargó su empresa. Los demás, nada.
 */
export async function vistaDelRtv(
  conexion: Conexion,
  usuario: Usuario,
  { ramal, hoy, empresaConcesionaria }: { ramal: string; hoy: FechaCivil; empresaConcesionaria: string },
): Promise<VistaDelRtv> {
  const entera = (d: DecisionDelRtv | null) => d && { nombre: d.nombre, cargo: d.cargo, fundamento: d.fundamento };
  if (esDelConcesionario(usuario, empresaConcesionaria)) return entera;
  if (tieneRol(usuario, "cnrt")) {
    return (d) => d && { nombre: d.nombre, cargo: d.cargo, tieneFundamento: d.fundamento !== null };
  }
  if (!tieneRol(usuario, "subcontratista")) return () => undefined;
  const mantiene = await kmQueMantiene(conexion, { empresa: usuario.empresa, ramal, hoy });
  return (d, segmento) => (d?.empresa === usuario.empresa && mantiene([segmento]) ? entera(d) : undefined);
}

/** Los segmentos, de cualquier capa, con el fundamento de cada decisión del RTV tapado para quien no lo ve. */
export const taparFundamentosDelRtv = <S extends SegmentoPublico>(
  conexion: Conexion,
  ver: VistaDelRtv,
  segmentos: readonly S[],
): Promise<S[]> =>
  taparFundamentos(conexion, segmentos, (decision, segmento) => "fundamento" in (ver(decision, segmento) ?? {}));
