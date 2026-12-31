// Exportación de los antecedentes ambientales en formato abierto con sus huellas verificables (REQ-AMB-021; contrato
// 24.3.3: se conservan durante la concesión y 10 años más, y se entregan). Usa `exportarEsquema` de @crm/db (T1-56):
// cada tabla del esquema `ambiente` sale en un CSV o JSON y `manifiesto.json` lista la huella SHA-256 de cada archivo.
// Las filas de las fotos y los documentos llevan la clave, la versión y la huella de su archivo en el almacén.
//
// Alcance (contrato 7.2.10.2): cada tabla se filtra en SQL con `condicionDeAlcance` de @crm/db armada con
// `filtroDeAlcance` del usuario, sobre sus propias columnas o, en las tablas hijas, sobre la raíz a la que llegan por su
// camino de uniones. Una tabla nueva sin filtro hace fallar la exportación: quien la agrega, agrega su filtro acá. Los
// datos personales reservados (comentario `reservado` en la migración) no salen (opción por omisión de T1-56). Cada
// exportación queda auditada.
import { auditar } from "@crm/auditoria";
import {
  type CondicionDeAlcance,
  condicionDeAlcance,
  enTransaccion,
  exportarEsquema,
  type FiltroDeTabla,
  type FormatoDeExportacion,
  type Manifiesto,
  SIN_RESTRICCION,
  sql,
} from "@crm/db";
import { type Alcance, filtroDeAlcance, type Usuario } from "@crm/identidad";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { actorDe, alcanceDeLectura, type DependenciasDeLineaDeBase } from "./comun.ts";

export const RECURSO_DE_EXPORTACION = "ambiente.exportacion";

/** Raíces con empresa, línea y ramal propios. */
const RAICES = [
  "puntos_linea_base",
  "pasivos_linea_base",
  "licencias",
  "legajos_ambientales",
  "asignaciones_legajo",
  "avisos_vencimiento",
  "pasivos_detectados",
  "remediaciones_pasivos",
  "avisos_remediacion",
  "inspecciones_ambientales",
  "desvios_ambientales",
  "acciones_correctivas",
  "avisos_accion_correctiva",
  "incidentes_ambientales",
  "retiros_residuos",
  "registros_sociales",
  "reclamos_comunidad",
  "avisos_reclamo",
  "pedidos_informacion",
] as const;

/**
 * Registros de toda una línea (sin ramal): un usuario restringido a algunos ramales no los ve, como en la lectura. Las
 * presentaciones a la AC van acá: la del SGAS no tiene línea, y solo la ve quien ve toda la empresa, como al SGAS.
 */
const DE_LINEA = [
  "versiones_linea_base",
  "actos_ac_linea_base",
  "avisos_reloj_linea_base",
  "presentaciones_ac",
] as const;

/**
 * Registros de toda la empresa (sin línea ni ramal): el SGAS, su reloj, los textos de la auditoría, sin el texto, las
 * huellas que la auditoría compromete, una tabla reservada que no sale, y los archivos anotados antes de subirlos.
 */
const DE_EMPRESA = [
  "versiones_sgas",
  "avisos_reloj_sgas",
  "textos_de_la_auditoria",
  "huellas_de_la_auditoria",
  "envios_con_archivos",
  "cargas_de_archivos",
] as const;

/** Tablas hijas: el camino de uniones hasta su raíz (cada paso, la columna que apunta al `id` de la siguiente). */
const HIJAS: Record<string, readonly { tabla: string; columna: string }[]> = {
  documentos_legajo: [{ tabla: "legajos_ambientales", columna: "legajo_id" }],
  evidencias_remediacion: [{ tabla: "remediaciones_pasivos", columna: "remediacion_id" }],
  evidencias_inspeccion: [{ tabla: "inspecciones_ambientales", columna: "inspeccion_id" }],
  evidencias_accion_correctiva: [{ tabla: "acciones_correctivas", columna: "accion_id" }],
  verificaciones_eficacia: [{ tabla: "acciones_correctivas", columna: "accion_id" }],
  medidas_contencion: [{ tabla: "incidentes_ambientales", columna: "incidente_id" }],
  avisos_seguridad_trabajo: [{ tabla: "incidentes_ambientales", columna: "incidente_id" }],
  evidencias_medida_contencion: [
    { tabla: "medidas_contencion", columna: "medida_id" },
    { tabla: "incidentes_ambientales", columna: "incidente_id" },
  ],
  documentos_pedido_informacion: [{ tabla: "pedidos_informacion", columna: "pedido_id" }],
  // Los envíos a la AC se ven como su pasivo o su pedido, aunque después se muevan de línea o de ramal.
  comunicaciones_pasivo: [{ tabla: "pasivos_detectados", columna: "pasivo_detectado_id" }],
  respuestas_pedido_informacion: [{ tabla: "pedidos_informacion", columna: "pedido_id" }],
};

/** Catálogos del esquema (aspectos de inspección y tipos de residuo): no son de ninguna empresa y salen enteros. */
const CATALOGOS = ["aspectos_inspeccion", "tipos_residuo"] as const;

const SIN_ALCANCE = { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION } as const;

/** El filtro de cada tabla del esquema para el alcance del usuario. */
export function filtrosDeAmbiente(alcance: Alcance): Record<string, FiltroDeTabla> {
  const raiz = condicionDeAlcance(alcance, { empresa: "empresa_id", linea: "linea", ramal: "ramal" });
  const deLinea = condicionDeAlcance(alcance, { empresa: "empresa_id", linea: "linea" });
  const deEmpresa = condicionDeAlcance(alcance, { empresa: "empresa_id" });
  // Una foto de la línea de base es de un punto o de un pasivo (nunca de los dos): pasa si su padre pasa.
  const fotos: CondicionDeAlcance = {
    enAlias: (alias) => sql<boolean>`(
      exists (select 1 from ambiente.puntos_linea_base as fp
              where fp.id = ${sql.ref(`${alias}.punto_id`)} and ${raiz.enAlias("fp")})
      or exists (select 1 from ambiente.pasivos_linea_base as fa
                 where fa.id = ${sql.ref(`${alias}.pasivo_id`)} and ${raiz.enAlias("fa")}))`,
  };
  const todoElCatalogo = condicionDeAlcance(SIN_ALCANCE, {});
  return {
    ...Object.fromEntries(RAICES.map((t) => [t, { condicion: raiz }])),
    ...Object.fromEntries(DE_LINEA.map((t) => [t, { condicion: deLinea }])),
    ...Object.fromEntries(DE_EMPRESA.map((t) => [t, { condicion: deEmpresa }])),
    ...Object.fromEntries(Object.entries(HIJAS).map(([t, camino]) => [t, { condicion: raiz, camino }])),
    ...Object.fromEntries(CATALOGOS.map((t) => [t, { condicion: todoElCatalogo }])),
    fotos_linea_base: { condicion: fotos },
  };
}

/**
 * Exporta los antecedentes ambientales que el usuario puede ver a la carpeta `destino`: un archivo por tabla y
 * `manifiesto.json` con sus huellas, que `verificarExportacion` de @crm/db recalcula. Sin datos personales reservados.
 * Queda auditada con el alcance, el formato y la huella de cada archivo. Las huellas van en claro porque son de archivos
 * que nunca llevan los datos reservados ni las huellas de un texto reservado: si algún día el módulo los exporta, van con un compromiso con sal, como en
 * `apps/worker/src/exportacion/exportacionCompleta.ts` (T1-501), porque un texto corto se adivina probando su huella.
 */
export async function exportarAntecedentes(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  opciones: { destino: string; formato?: FormatoDeExportacion },
): Promise<Manifiesto> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const formato = opciones.formato ?? "csv";
  const manifiesto = await exportarEsquema(deps.db, {
    esquema: "ambiente",
    destino: opciones.destino,
    formato,
    filtros: filtrosDeAmbiente(alcance),
  });
  await enTransaccion(deps.db, (trx) =>
    auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "exportar",
      recurso: RECURSO_DE_EXPORTACION,
      despues: {
        alcance,
        formato,
        incluyeReservados: manifiesto.incluyeReservados,
        excluidos: manifiesto.excluidos,
        tablas: manifiesto.tablas.map(({ tabla, filas, huella }) => ({ tabla, filas, huella })),
      },
    }),
  );
  return manifiesto;
}
