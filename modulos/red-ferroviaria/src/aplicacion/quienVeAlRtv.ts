// Quién ve por HTTP quién es el Responsable Técnico de Vía (RTV) que decidió una velocidad máxima o una carga por eje, y su
// fundamento (T2-01; REQ-RED-010; decidido por la sesión de revisión el 2026-12-30). Técnico 26.5.1 y 27.13.1.3: el
// concesionario designa al RTV y lo informa a la Autoridad de Control, ante la que responde; 26.5.2: decide las prestaciones
// de la vía. Ley 25.326, arts. 5 inc. 2 b y 11 inc. 3 b: sin su consentimiento, sus datos van solo a quien los necesita para
// una función del Estado o por una obligación legal. Interpretación: validar con el asesor.
import { tieneRol, type Usuario } from "@crm/identidad";
import type { Conexion } from "../contratos.ts";
import { laDecideElRtv, type Rtv } from "../dominio/rtv.ts";
import { MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import type { FechaCivil } from "../dominio/vigencia.ts";
import { type DecisionDelRtv, decisionesDeLosRespaldos } from "./decisionesDelRtv.ts";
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

/**
 * Los segmentos con el fundamento de cada decisión del RTV tapado para quien no lo ve: es el mismo texto, en el cambio de la
 * versión y en `respaldos`. Lo que no decidió un RTV, como lo importado del anexo III, no se tapa.
 */
export async function taparFundamentosDelRtv<S extends SegmentoPublico>(
  conexion: Conexion,
  ver: VistaDelRtv,
  segmentos: readonly S[],
): Promise<S[]> {
  const suyos = segmentos.filter((s) => laDecideElRtv(s.capa)).map((s) => s.versionId);
  const decisiones = await decisionesDeLosRespaldos(conexion, suyos);
  return segmentos.map((s) => {
    const deEsta = decisiones.filter((d) => d.versionId === s.versionId);
    if (deEsta.length === 0) return s;
    const tapar = <T extends { fundamento: string | null }>(dato: T, campos: readonly string[]): T => {
      const decision = deEsta.find((d) => campos.includes(d.campo))?.decision;
      if (decision === undefined || dato.fundamento === null) return dato;
      const visto = ver(decision, s);
      return visto && "fundamento" in visto ? dato : { ...dato, fundamento: MARCA_DE_RESERVADO };
    };
    const conCampos = deEsta.some((d) => d.campo !== "");
    return {
      ...s,
      cambio: tapar(s.cambio, [""]),
      // Una versión sin respaldos propios los tiene todos en su cambio.
      respaldos: s.respaldos.map((r) => tapar(r, conCampos ? r.campos : ["", ...r.campos])),
    };
  });
}
