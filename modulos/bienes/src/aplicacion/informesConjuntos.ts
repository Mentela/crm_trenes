// Cierre del informe conjunto de existencia y estado de los bienes transferidos ante el Concedente (REQ-BIE-003;
// contrato 5.2.1 inc. 1, 6.1.1, 6.1.4 a 6.1.6; PBCG 3.2.2.2), con las observaciones y discrepancias asentadas
// (REQ-BIE-005; contrato 6.1.5) y la identidad de los ocupantes de los inmuebles (contrato 6.1.2 iii). Cerrarlo hace
// caducar el derecho de observar el estado de los bienes (contrato 6.3.5) y cumple el reloj de los 120 días.
//
// La identidad de los ocupantes (dato personal, Ley 25.326) entra al informe solo por `identidadesDeOcupantes` de T1-88:
// con el rol `datos_reservados`, el motivo y una entrada de auditoría por ocupación leída. Sin el rol, el informe no se
// genera (403). El informe guardado no la lleva: vive solo en `bienes.ocupantes`, y el documento para el Concedente la
// vuelve a leer por la misma función. En los dos casos se piden solo las ocupaciones de los bienes del informe, de su
// empresa (Ley 25.326, art. 4: datos adecuados y no excesivos; T1-133). Se autoriza por el informe y sus bienes, no por
// la ocupación: el ocupante de un bien que cambió de línea antes del cierre (su ocupación sigue con la línea vieja)
// entra igual al informe de la línea nueva (contrato 6.1.2 iii; T1-199).
//
// Contrato 6.3.5 (T1-133): el cierre fija cada bien con la línea y la clase que tenía al cerrar
// (`bienes.bienes_de_informe_conjunto`): la observación lo busca por el bien, así que cambiarlo de línea o de clase no
// le devuelve la oportunidad de observar.
//
// Autorización por recurso (contrato 7.2.10.2): el informe es de una empresa y una línea, sin ramal (quien está
// restringido a algunos ramales no lo cierra ni lo ve); el cierre toma la empresa del usuario; leer por id carga el
// informe y llama `exigir`; el listado filtra el alcance en SQL.
import { auditar } from "@crm/auditoria";
import { condicionDeAlcance, enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Recurso, type Usuario } from "@crm/identidad";
import { conflicto, noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosInformeConjuntoCerrado, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { validarCierreDelInforme } from "../dominio/observacion.ts";
import type { Existencia } from "../dominio/relevamiento.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import { type Db, instante, limiteDeListado, type Trx } from "./comun.ts";
import { candadoDelInforme, type Observacion, observacionesDeBienes } from "./observaciones.ts";
import {
  type IdentidadDeOcupante,
  identidadesDeOcupantes,
  type Ocupacion,
  ocupacionesDeBienes,
} from "./ocupaciones.ts";
import { type Relevamiento, relevamientosDeBienes } from "./relevamientos.ts";

/** Una ocupación en el informe; en el documento para el Concedente, con la identidad del ocupante (T1-88). */
export type OcupacionDelInforme = Ocupacion & { identidad?: string | null };

/** Un bien transferido tal como quedó en el informe cerrado. */
export type BienDelInformeCerrado = {
  bienId: string;
  tipo: string;
  descripcion: string;
  ramal: string | null;
  existencia: Existencia;
  relevamiento: Relevamiento | null;
  /** Contrato 6.1.5: tiene alguna observación del concesionario, asentada en el informe. */
  enDiscrepancia: boolean;
  observaciones: Observacion[];
  ocupaciones: OcupacionDelInforme[];
};

export type ResumenDelInforme = {
  id: string;
  empresaId: string;
  linea: string;
  bienes: number;
  enDiscrepancia: number;
  cerradoPor: string;
  cerradoEn: string;
};

export type InformeConjunto = ResumenDelInforme & { contenido: { bienes: BienDelInformeCerrado[] } };

export type PedidoDeCierre = { linea: string; motivo: string };

export type FiltroDeInformes = { linea?: string; despuesDe?: string; limite?: number };

const TIPO = "InformeConjunto";
const recurso = (id: string) => `bienes.informe-conjunto/${id}`;
const recursoDelInforme = (informe: { id?: string; empresaId: string; linea: string }): Recurso => ({
  tipo: TIPO,
  ...(informe.id ? { id: informe.id } : {}),
  empresa: informe.empresaId,
  linea: informe.linea,
});

/** El informe de una empresa y una línea tal como está ahora: cada bien transferido vigente con lo que se relevó. */
export async function armarContenido(trx: Trx, empresa: string, linea: string): Promise<BienDelInformeCerrado[]> {
  const bienes = await trx
    .selectFrom("bienes.versiones_bien")
    .select(["bien_id", "tipo", "descripcion", "ramal"])
    .where(sql<boolean>`vigente_hasta is null`)
    .where("clase", "=", "transferido")
    .where("empresa_id", "=", empresa)
    .where("linea", "=", linea)
    .orderBy("bien_id")
    .execute();
  const ids = bienes.map((b) => b.bien_id);
  const relevamientos = await relevamientosDeBienes(trx, empresa, ids);
  const observaciones = await observacionesDeBienes(trx, empresa, ids);
  const ocupaciones = await ocupacionesDeBienes(trx, empresa, ids);
  return bienes.map((b) => {
    const relevamiento = relevamientos.find((r) => r.bienId === b.bien_id) ?? null;
    const propias = observaciones.filter((o) => o.bienId === b.bien_id);
    return {
      bienId: b.bien_id,
      tipo: b.tipo,
      descripcion: b.descripcion,
      ramal: b.ramal,
      existencia: relevamiento?.existencia ?? "no_relevada",
      relevamiento,
      enDiscrepancia: propias.length > 0,
      observaciones: propias,
      ocupaciones: ocupaciones.filter((o) => o.bienId === b.bien_id),
    };
  });
}

/**
 * Lo que el informe pide leer de los ocupantes: su empresa, su línea, sus bienes y sus ocupaciones (T1-133). Cerrado,
 * también su id: los bienes son los que llevó al cierre, aunque después cambien de línea (T1-199).
 */
const delInforme = (
  informe: { id?: string; empresaId: string; linea: string },
  bienes: readonly BienDelInformeCerrado[],
) => ({
  empresa: informe.empresaId,
  linea: informe.linea,
  ...(informe.id ? { informeId: informe.id } : {}),
  bienIds: bienes.map((b) => b.bienId),
  ocupacionIds: bienes.flatMap((b) => b.ocupaciones.map((o) => o.id)),
});

/** El documento para el Concedente: cada ocupación del informe con la identidad leída por T1-88. */
function conIdentidades(informe: InformeConjunto, identidades: IdentidadDeOcupante[]): InformeConjunto {
  const porOcupacion = new Map(identidades.map((i) => [i.ocupacionId, i.identidad]));
  return {
    ...informe,
    contenido: {
      bienes: informe.contenido.bienes.map((b) => ({
        ...b,
        ocupaciones: b.ocupaciones.map((o) => ({ ...o, identidad: porOcupacion.get(o.id) ?? null })),
      })),
    },
  };
}

function consultaDeInformes(db: Db | Trx) {
  return db
    .selectFrom("bienes.informes_conjuntos as i")
    .select(["i.id", "i.empresa_id", "i.linea", "i.bienes", "i.en_discrepancia", "i.cerrado_por", "i.cerrado_en"]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeInformes>["executeTakeFirstOrThrow"]>>;

const resumenDe = (f: Fila): ResumenDelInforme => ({
  id: f.id,
  empresaId: f.empresa_id,
  linea: f.linea,
  bienes: f.bienes,
  enDiscrepancia: f.en_discrepancia,
  cerradoPor: f.cerrado_por,
  cerradoEn: instante(f.cerrado_en),
});

async function leerPorId(db: Db | Trx, id: string): Promise<InformeConjunto | null> {
  const fila = await consultaDeInformes(db).select("i.contenido").where("i.id", "=", id).executeTakeFirst();
  if (!fila) return null;
  return { ...resumenDe(fila), contenido: fila.contenido as InformeConjunto["contenido"] };
}

/**
 * Cierra el informe conjunto de la línea de la empresa del usuario (REQ-BIE-003) y devuelve el documento para el
 * Concedente, con la identidad de los ocupantes. Exige escribir en la línea entera (404 fuera del alcance), el rol
 * `datos_reservados` y un motivo para leer las identidades (T1-88: 403 y 422), y que ningún bien transferido de la línea
 * siga «no relevado» (422). Uno solo por empresa y línea (409). Todo en una transacción: la lectura auditada de las
 * identidades, el informe, su auditoría y el evento, o nada.
 */
export async function cerrarInformeConjunto(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  pedido: PedidoDeCierre,
): Promise<InformeConjunto> {
  const ahora = ahoraDe(deps);
  const empresa = usuario.empresa;
  const { linea } = pedido;
  exigir(usuario, "escribir", recursoDelInforme({ empresaId: empresa, linea }));
  return enTransaccion(deps.db, async (trx) => {
    // El mismo candado que toma cada observación (contrato 6.3.5): ninguna entra a medio cerrar.
    if (await candadoDelInforme(trx, empresa, linea)) {
      throw conflicto(`El informe conjunto de la línea ${linea} ya está cerrado: es uno solo (contrato 6.1.1)`);
    }
    const bienes = await armarContenido(trx, empresa, linea);
    // Contrato 6.1.2 iii: la identidad de los ocupantes entra solo por la lectura auditada de T1-88 (rol y motivo), y
    // solo la de los bienes de este informe (Ley 25.326, art. 4).
    const identidades = await identidadesDeOcupantes({ ...deps, db: trx }, usuario, {
      ...delInforme({ empresaId: empresa, linea }, bienes),
      motivo: pedido.motivo,
    });
    validarCierreDelInforme(bienes);

    const id = nuevoId("inc");
    const enDiscrepancia = bienes.filter((b) => b.enDiscrepancia).map((b) => b.bienId);
    await trx
      .insertInto("bienes.informes_conjuntos")
      .values({
        id,
        empresa_id: empresa,
        linea,
        contenido: JSON.stringify({ bienes }),
        bienes: bienes.length,
        en_discrepancia: enDiscrepancia.length,
        cerrado_por: actorDe(usuario),
        cerrado_en: ahora,
      })
      .execute();
    // Contrato 6.3.5: la única oportunidad de observar es la del bien que entró al informe, con la línea y la clase que
    // tiene hoy (el informe lleva solo transferidos, 6.1.1); si después cambian, el bien sigue cerrado.
    await trx
      .insertInto("bienes.bienes_de_informe_conjunto")
      .values(
        bienes.map((b) => ({ informe_id: id, bien_id: b.bienId, empresa_id: empresa, linea, clase: "transferido" })),
      )
      .execute();
    const informe = (await leerPorId(trx, id)) as InformeConjunto;
    const { contenido: _, ...resumen } = informe;
    await auditar<TablasDeBienes>(trx, {
      actor: actorDe(usuario),
      accion: "cerrar",
      recurso: recurso(id),
      despues: { ...resumen, bienesEnDiscrepancia: enDiscrepancia },
    });
    const datos: DatosInformeConjuntoCerrado = {
      informeId: id,
      empresaId: empresa,
      linea,
      bienes: bienes.length,
      bienesEnDiscrepancia: enDiscrepancia,
      cerradoEn: resumen.cerradoEn,
      autor: actorDe(usuario),
    };
    await publicar(trx, { ...EVENTOS_DE_BIENES.informeConjuntoCerrado, datos });
    return conIdentidades(informe, identidades);
  });
}

/** El informe cerrado, sin la identidad de los ocupantes; 404 si no existe o es de otra empresa o línea. */
export async function leerInformeConjunto(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
): Promise<InformeConjunto> {
  const informe = await leerPorId(deps.db, id);
  if (!informe) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", recursoDelInforme(informe));
  return informe;
}

/**
 * El documento del informe cerrado para el Concedente: el informe con la identidad de los ocupantes, leída otra vez por
 * T1-88 (rol `datos_reservados`, motivo y auditoría por ocupación). Es la identidad que guarda hoy `bienes.ocupantes`.
 */
export async function documentoDelInformeConjunto(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  motivo: string,
): Promise<InformeConjunto> {
  return enTransaccion(deps.db, async (trx) => {
    const informe = await leerPorId(trx, id);
    if (!informe) throw noEncontrado(TIPO, id);
    exigir(usuario, "leer", recursoDelInforme(informe));
    const identidades = await identidadesDeOcupantes({ ...deps, db: trx }, usuario, {
      ...delInforme(informe, informe.contenido.bienes),
      motivo,
    });
    return conIdentidades(informe, identidades);
  });
}

/** Los informes cerrados que el usuario puede ver (alcance filtrado en SQL), sin su contenido; paginados por id. */
export async function listarInformesConjuntos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeInformes = {},
): Promise<{ informes: ResumenDelInforme[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  const alcance = condicionDeAlcance(filtroDeAlcance(usuario, "leer"), { empresa: "empresa_id", linea: "linea" });
  let consulta = consultaDeInformes(deps.db)
    .where(alcance.enAlias("i"))
    .orderBy("i.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("i.linea", "=", filtro.linea);
  if (filtro.despuesDe) consulta = consulta.where("i.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    informes: pagina.map(resumenDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
