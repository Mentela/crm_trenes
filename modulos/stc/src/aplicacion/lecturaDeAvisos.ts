// Lectura de los avisos de STC de la empresa (REQ-STC-002, T1-387): los de 90 y 30 días (`avisos_de_licencia`) y los de
// una línea que no puede operar (`avisos_de_linea`), en un solo listado con los que siguen sin resolver primero. Un aviso
// es una constancia y no cambia: que siga sin resolver se calcula al leer, con la configuración cargada (dominio/
// avisosDeLinea.ts). Solo el concesionario de la empresa los lee: llevan la referencia de la licencia (contrato 7.2.10.2).
import { sql } from "@crm/db";
import { filtroDeAlcance, tieneRol, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, esIdDe, prohibido, relojDelSistema } from "@crm/nucleo";
import { esFechaCivil, fechaCivilAR } from "@crm/plazos";
import { instrumentoSinCubrir, type MotivoSinSistema, sinSistemaDesde } from "../dominio/avisosDeLinea.ts";
import { diaSiguiente, diasEntre } from "../dominio/licencia.ts";
import { alcanceDeLectura, condicionDeAlcance, type DependenciasDeStc, limiteDeListado } from "./comun.ts";
import { configuracionesConRenovaciones, porLinea } from "./sistemas.ts";

export type TipoDeAviso = "licencia-por-vencer" | "licencia-vencida" | "linea-sin-sistema";

export type AvisoDeStc = {
  id: string;
  tipo: TipoDeAviso;
  empresaId: string;
  linea: string;
  /** La línea sigue hoy en la situación que se avisó. */
  sinResolver: boolean;
  /** Por qué no puede operar, en un aviso `linea-sin-sistema`; `null` en los demás. */
  motivo: MotivoSinSistema | null;
  sistemaId: string | null;
  /** La licencia o el contrato; `null` en un aviso `linea-sin-sistema`. */
  referencia: string | null;
  /** Último día del plazo: el de vigencia del instrumento, o el anterior a la TdP. */
  venceEl: string;
  /** Días civiles que faltan hoy para `venceEl`; negativo, los que pasaron. */
  restanteDias: number;
  /** Días de anticipación del aviso; `null` en los de cada día hábil. */
  umbralDias: number | null;
  /**
   * Fecha civil argentina: en `licencia-vencida` y `linea-sin-sistema`, el día en que el aviso tenía que salir, aunque un
   * reintento lo haya emitido después (T1-667); en `licencia-por-vencer`, el día en que salió.
   */
  avisadoEl: string;
};

export type FiltroDeAvisos = { despuesDe?: string; limite?: number };

type Cursor = { sinResolver: boolean; dia: string; id: string };

const armarCursor = ({ sinResolver, dia, id }: Cursor) =>
  Buffer.from(`${sinResolver ? 1 : 0}|${dia}|${id}`).toString("base64url");

/** El `siguiente` de una página anterior; cualquier otra cosa, 400. */
function leerCursor(texto: string): Cursor {
  const [estado = "", dia = "", id = ""] = Buffer.from(texto, "base64url").toString("utf8").split("|");
  const cursor = { sinResolver: estado === "1", dia, id };
  const valido =
    esFechaCivil(dia) &&
    !dia.startsWith("0000") &&
    (esIdDe("avl", id) || esIdDe("avs", id)) &&
    armarCursor(cursor) === texto;
  if (valido) return cursor;
  throw new ErrorDeDominio({
    codigo: "cursor-invalido",
    titulo: "Cursor inválido",
    estado: 400,
    errores: [{ campo: "despuesDe", mensaje: "Usá el `siguiente` de la página anterior" }],
  });
}

/** Lo que hoy sigue pendiente en las líneas de la empresa, para calcular en la consulta qué aviso sigue sin resolver. */
async function pendientesDe(deps: DependenciasDeStc, empresa: string, hoy: string) {
  const grupos = porLinea(await configuracionesConRenovaciones(deps.db, empresa));
  // Un aviso de vencimiento sigue sin resolver si su instrumento es todavía el que hay que renovar.
  const instrumentos = grupos.flatMap(({ linea, configuraciones }) => {
    const pendiente = instrumentoSinCubrir(configuraciones, linea, hoy);
    return pendiente ? [{ linea, venceEl: pendiente.instrumento.venceEl }] : [];
  });
  // Uno de falta de sistema, si la línea no tuvo desde entonces un sistema real con su instrumento vigente; antes de la
  // TdP, si no va a tenerlo ese día. Es la regla con la que se emiten (`sinSistemaEl`).
  const plazos = await deps.db
    .selectFrom("stc.avisos_de_linea as a")
    .select(["a.linea", sql<string>`a.vence_el::text`.as("vence_el")])
    .distinct()
    .where("a.empresa_id", "=", empresa)
    .where("a.motivo", "<>", "instrumento-vencido")
    .execute();
  const sinSistema = plazos.flatMap(({ linea, vence_el: venceEl }) => {
    const tomaDePosesion = diaSiguiente(venceEl);
    // La TdP cambió: el plazo de ese aviso ya no corre, y la tarea vuelve a avisar con la vigente si hace falta.
    if (deps.tomaDePosesion !== undefined && deps.tomaDePosesion !== tomaDePosesion) return [];
    const configuraciones = grupos.find((g) => g.linea === linea)?.configuraciones ?? [];
    const desde = sinSistemaDesde(configuraciones, linea, hoy < tomaDePosesion ? tomaDePosesion : hoy, hoy);
    return desde ? [{ linea, venceEl, desde }] : [];
  });
  return { instrumentos, sinSistema };
}

/** Los avisos de la empresa del usuario, los que siguen sin resolver primero y, dentro de cada grupo, el más nuevo antes. */
export async function listarAvisos(
  deps: DependenciasDeStc,
  usuario: Usuario,
  filtro: FiltroDeAvisos = {},
): Promise<{ avisos: AvisoDeStc[]; siguiente: string | null }> {
  if (!tieneRol(usuario, "concesionario")) throw prohibido("Solo el concesionario ve los avisos del sistema conectado");
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const cursor = filtro.despuesDe === undefined ? null : leerCursor(filtro.despuesDe);
  const limite = limiteDeListado(filtro.limite);
  const hoy = fechaCivilAR((deps.reloj ?? relojDelSistema).ahora());
  const { instrumentos, sinSistema } = await pendientesDe(deps, usuario.empresa, hoy);

  const { rows } = await sql<{
    id: string;
    tipo: TipoDeAviso;
    empresa_id: string;
    linea: string;
    sin_resolver: boolean;
    motivo: AvisoDeStc["motivo"];
    sistema_id: string | null;
    referencia: string | null;
    vence_el: string;
    umbral_dias: number | null;
    dia: string;
  }>`
    with emitidos as (
      select id, 'licencia-por-vencer' as tipo, empresa_id, linea, null as motivo, sistema_id,
             instrumento_referencia as referencia, vence_el, umbral_dias,
             (avisado_en at time zone 'America/Argentina/Buenos_Aires')::date as dia
        from stc.avisos_de_licencia
      union all
      select id, case motivo when 'instrumento-vencido' then 'licencia-vencida' else 'linea-sin-sistema' end,
             empresa_id, linea, nullif(motivo, 'instrumento-vencido'), sistema_id, instrumento_referencia, vence_el,
             umbral_dias, dia
        from stc.avisos_de_linea
    ), avisos as (
      select e.*,
             case when e.tipo = 'linea-sin-sistema' then exists (
               select 1
                 from unnest(${sinSistema.map((p) => p.linea)}::text[], ${sinSistema.map((p) => p.venceEl)}::date[],
                             ${sinSistema.map((p) => p.desde)}::date[]) as p (linea, vence_el, desde)
                where p.linea = e.linea and p.vence_el = e.vence_el and greatest(e.dia, e.vence_el + 1) >= p.desde
             ) else exists (
               select 1
                 from unnest(${instrumentos.map((p) => p.linea)}::text[], ${instrumentos.map((p) => p.venceEl)}::date[])
                      as p (linea, vence_el)
                where p.linea = e.linea and p.vence_el = e.vence_el
             ) end as sin_resolver
        from emitidos e
       where e.empresa_id = ${usuario.empresa} and ${condicionDeAlcance(alcance, "e")}
    )
    select id, tipo, empresa_id, linea, sin_resolver, motivo, sistema_id, referencia, vence_el::text as vence_el,
           umbral_dias, dia::text as dia
      from avisos
     where ${
       cursor
         ? sql<boolean>`(sin_resolver, dia, id) < (${cursor.sinResolver}::boolean, ${cursor.dia}::date, ${cursor.id})`
         : sql<boolean>`true`
     }
     order by sin_resolver desc, dia desc, id desc
     limit ${limite + 1}`.execute(deps.db);

  const pagina = rows.slice(0, limite);
  const ultima = pagina.at(-1);
  return {
    avisos: pagina.map((fila) => ({
      id: fila.id,
      tipo: fila.tipo,
      empresaId: fila.empresa_id,
      linea: fila.linea,
      sinResolver: fila.sin_resolver,
      motivo: fila.motivo,
      sistemaId: fila.sistema_id,
      referencia: fila.referencia,
      venceEl: fila.vence_el,
      restanteDias: diasEntre(hoy, fila.vence_el),
      umbralDias: fila.umbral_dias,
      avisadoEl: fila.dia,
    })),
    siguiente:
      rows.length > limite && ultima
        ? armarCursor({ sinResolver: ultima.sin_resolver, dia: ultima.dia, id: ultima.id })
        : null,
  };
}
