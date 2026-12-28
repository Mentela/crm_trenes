// Casos de uso de las licencias y permisos ambientales (REQ-AMB-005; contrato 19.1.2, 19.3.2 y 4.1.1 inc. 24; 11.4 y
// anexo IV 5.5: 3.000 UP por incidente de no obtención). Cada licencia tiene autoridad emisora, número, alcance (obra,
// instalación, línea o ramal, y lo que cubre), emisión, vencimiento, anticipación del aviso y documento de respaldo con
// huella. Una renovación es otra licencia sobre el mismo objeto: el tablero muestra «sin permiso vigente» lo que no
// tiene ninguna licencia que rija hoy. Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del
// usuario y exige su alcance sobre la línea y el ramal; la lectura y la edición cargan la licencia y llaman `exigir`.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosLicenciaAmbiental, EVENTOS_DE_AMBIENTE } from "../contratos.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import {
  type AlcanceDeLaLicencia,
  type AlcanceDeLicencia,
  AVISO_DE_VENCIMIENTO_POR_DEFECTO_DIAS,
  claveDelObjeto,
  type DatosDeLicencia,
  erroresDeLicencia,
  exigirSinFaltas,
  type SituacionDelObjeto,
  situacionDelObjeto,
  type Vigencia,
  vigencia,
} from "../dominio/documentos.ts";
import {
  actorDe,
  alcanceDeLectura,
  camposCambiados,
  columnasDeDocumento,
  condicionDeAlcance,
  type Db,
  type DependenciasDeLineaDeBase,
  type Documento,
  type DocumentoNuevo,
  documentoDe,
  fechaComoTexto,
  hoyEnArgentina,
  limiteDeListado,
  subirDocumento,
  type Trx,
  verificarLineaYRamal,
  versionCambiada,
} from "./comun.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

const TIPO = "Licencia ambiental";
const recurso = (id: string) => `ambiente.licencia/${id}`;
const CODIGO_INVALIDO = "licencia-invalida";
const TITULO_INVALIDO = "La licencia no es válida";

type AlcanceEnEntrada = { tipo: string; linea: string; ramal?: string | null; objeto: string };

export type NuevaLicencia = Omit<DatosDeLicencia, "alcance" | "avisoDiasAntes"> & {
  alcance: AlcanceEnEntrada;
  avisoDiasAntes?: number;
  documento: DocumentoNuevo;
};

/** Lo que se puede cambiar de una licencia (no su documento), con la versión que se editó. */
export type CambiosDeLicencia = Partial<Omit<DatosDeLicencia, "alcance">> & {
  alcance?: AlcanceEnEntrada;
  version: number;
};

export type Licencia = DatosDeLicencia & {
  id: string;
  empresaId: string;
  /** Vigencia a hoy: «por vencer» desde `avisoDiasAntes` días antes del vencimiento. */
  estado: Vigencia;
  documento: Documento;
  registradaPor: string;
  registradaEn: string;
  actualizadoEn: string;
  conservarHasta: string;
  version: number;
};

function consultaDeLicencias(db: Db | Trx) {
  return db
    .selectFrom("ambiente.licencias as l")
    .select([
      "l.id",
      "l.empresa_id",
      "l.linea",
      "l.ramal",
      "l.alcance",
      "l.objeto",
      "l.autoridad",
      "l.numero",
      fechaComoTexto("l", "emitida_el"),
      fechaComoTexto("l", "vence_el"),
      "l.aviso_dias_antes",
      "l.documento_clave",
      "l.documento_version",
      "l.documento_huella",
      "l.documento_tipo",
      "l.documento_tamano",
      "l.registrada_por",
      "l.registrada_en",
      "l.actualizado_en",
      fechaComoTexto("l", "conservar_hasta"),
      "l.version",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeLicencias>["executeTakeFirstOrThrow"]>>;

const datosDe = (fila: Fila): DatosDeLicencia => ({
  autoridad: fila.autoridad,
  numero: fila.numero,
  alcance: { tipo: fila.alcance, linea: fila.linea, ramal: fila.ramal, objeto: fila.objeto },
  emitidaEl: fila.emitida_el,
  venceEl: fila.vence_el,
  avisoDiasAntes: fila.aviso_dias_antes,
});

const licenciaDe = (fila: Fila, hoy: string): Licencia => {
  const datos = datosDe(fila);
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    ...datos,
    estado: vigencia(datos, hoy),
    documento: documentoDe(fila),
    registradaPor: fila.registrada_por,
    registradaEn: new Date(fila.registrada_en).toISOString(),
    actualizadoEn: new Date(fila.actualizado_en).toISOString(),
    conservarHasta: fila.conservar_hasta,
    version: fila.version,
  };
};

const ubicacionDe = (alcance: AlcanceDeLaLicencia) => ({
  tipo: "Ramal",
  id: alcance.ramal ?? alcance.linea,
  linea: alcance.linea,
  ...(alcance.ramal === null ? {} : { ramal: alcance.ramal }),
});

const alcanceDe = (fila: Fila) => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.empresa_id,
  linea: fila.linea,
  ...(fila.ramal === null ? {} : { ramal: fila.ramal }),
});

/** Sin el objeto: puede nombrar a una persona (Ley 25.326); está en la API, como el resto de la licencia. */
const publicada = (l: Licencia): DatosLicenciaAmbiental => ({
  licenciaId: l.id,
  empresaId: l.empresaId,
  linea: l.alcance.linea,
  ramal: l.alcance.ramal,
  alcance: l.alcance.tipo as AlcanceDeLicencia,
  autoridad: l.autoridad,
  numero: l.numero,
  emitidaEl: l.emitidaEl,
  venceEl: l.venceEl,
  avisoDiasAntes: l.avisoDiasAntes,
  huella: l.documento.huella,
  conservarHasta: l.conservarHasta,
});

const normalizarAlcance = (alcance: AlcanceEnEntrada): AlcanceDeLaLicencia => ({
  tipo: alcance.tipo,
  linea: alcance.linea,
  ramal: alcance.ramal ?? null,
  objeto: alcance.objeto.trim(),
});

const limpiar = (datos: DatosDeLicencia): DatosDeLicencia => ({
  ...datos,
  autoridad: datos.autoridad.trim(),
  numero: datos.numero.trim(),
  alcance: normalizarAlcance(datos.alcance),
});

/** Los campos de una licencia, planos, para saber cuáles cambiaron. */
const planos = (d: DatosDeLicencia) => ({
  autoridad: d.autoridad,
  numero: d.numero,
  "alcance.tipo": d.alcance.tipo,
  "alcance.linea": d.alcance.linea,
  "alcance.ramal": d.alcance.ramal,
  "alcance.objeto": d.alcance.objeto,
  emitidaEl: d.emitidaEl,
  venceEl: d.venceEl,
  avisoDiasAntes: d.avisoDiasAntes,
});

const columnasDeDatos = (d: DatosDeLicencia) => ({
  linea: d.alcance.linea,
  ramal: d.alcance.ramal,
  alcance: d.alcance.tipo,
  objeto: d.alcance.objeto,
  objeto_clave: claveDelObjeto(d.alcance.objeto),
  autoridad: d.autoridad,
  numero: d.numero,
  emitida_el: d.emitidaEl,
  vence_el: d.venceEl,
  aviso_dias_antes: d.avisoDiasAntes,
});

/** Alta de una licencia o permiso con su documento de respaldo (REQ-AMB-005). */
export async function registrarLicencia(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevaLicencia,
): Promise<Licencia> {
  const datos = limpiar({
    autoridad: entrada.autoridad,
    numero: entrada.numero,
    alcance: normalizarAlcance(entrada.alcance),
    emitidaEl: entrada.emitidaEl,
    venceEl: entrada.venceEl,
    avisoDiasAntes: entrada.avisoDiasAntes ?? AVISO_DE_VENCIMIENTO_POR_DEFECTO_DIAS,
  });
  exigirSinFaltas(erroresDeLicencia(datos), CODIGO_INVALIDO, TITULO_INVALIDO);
  // La empresa es la del usuario, nunca la del cuerpo; la línea y el ramal tienen que estar en su alcance.
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", { ...ubicacionDe(datos.alcance), empresa });
  await verificarLineaYRamal(deps.db, {
    linea: datos.alcance.linea,
    ramal: datos.alcance.ramal,
    campos: { linea: "alcance.linea", ramal: "alcance.ramal" },
  });

  const id = nuevoId("lic");
  const documento = await subirDocumento(deps.almacen, `licencias/${id}`, entrada.documento);
  const hoy = hoyEnArgentina(deps.reloj);

  return enTransaccion(deps.db, async (trx) => {
    await trx
      .insertInto("ambiente.licencias")
      .values({
        id,
        empresa_id: empresa,
        ...columnasDeDatos(datos),
        ...columnasDeDocumento(documento),
        registrada_por: actorDe(usuario),
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
      })
      .execute();
    const licencia = licenciaDe(await consultaDeLicencias(trx).where("l.id", "=", id).executeTakeFirstOrThrow(), hoy);
    await auditarSinTextos(trx, {
      de: "licencia",
      registro: licencia,
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: licencia,
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.licenciaRegistrada, datos: publicada(licencia) });
    return licencia;
  });
}

/** Una licencia por id, si el usuario la puede ver; si no existe o es de otro alcance, 404. */
export async function leerLicencia(deps: DependenciasDeLineaDeBase, usuario: Usuario, id: string): Promise<Licencia> {
  const fila = await consultaDeLicencias(deps.db).where("l.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return licenciaDe(fila, hoyEnArgentina(deps.reloj));
}

export type FiltroDeLicencias = { linea?: string; ramal?: string; despuesDe?: string; limite?: number };

/** Licencias que el usuario puede ver, filtradas por su alcance en la consulta, por id y de a páginas. */
export async function listarLicencias(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeLicencias = {},
): Promise<{ licencias: Licencia[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeLicencias(deps.db)
    .where(condicionDeAlcance(alcance, "l"))
    .orderBy("l.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("l.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("l.ramal", "=", filtro.ramal);
  if (filtro.despuesDe) consulta = consulta.where("l.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const hoy = hoyEnArgentina(deps.reloj);
  return {
    licencias: pagina.map((fila) => licenciaDe(fila, hoy)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Edición de una licencia (no de su documento: uno nuevo es otra licencia). La empresa no cambia nunca; si cambian la
 * línea o el ramal, el usuario también tiene que poder escribir en la ubicación nueva. Con una versión vieja, 409.
 */
export async function editarLicencia(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeLicencia,
): Promise<Licencia> {
  const hoy = hoyEnArgentina(deps.reloj);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeLicencias(trx).where("l.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (cambios.version !== fila.version) throw versionCambiada();

    const antes = datosDe(fila);
    const { version: _, alcance, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const despues = limpiar({ ...antes, ...definidos, alcance: alcance ? normalizarAlcance(alcance) : antes.alcance });
    exigirSinFaltas(erroresDeLicencia(despues), CODIGO_INVALIDO, TITULO_INVALIDO);
    const cambiados = camposCambiados(planos(antes), planos(despues));
    if (cambiados.length === 0) return licenciaDe(fila, hoy);

    if (despues.alcance.linea !== antes.alcance.linea || despues.alcance.ramal !== antes.alcance.ramal) {
      exigir(usuario, "escribir", { ...ubicacionDe(despues.alcance), empresa: fila.empresa_id });
      await verificarLineaYRamal(trx, {
        linea: despues.alcance.linea,
        ramal: despues.alcance.ramal,
        campos: { linea: "alcance.linea", ramal: "alcance.ramal" },
      });
    }

    const anterior = licenciaDe(fila, hoy);
    await trx
      .updateTable("ambiente.licencias")
      .set({ ...columnasDeDatos(despues), version: sql<number>`version + 1`, actualizado_en: sql<Date>`now()` })
      .where("id", "=", id)
      .execute();
    const licencia = licenciaDe(await consultaDeLicencias(trx).where("l.id", "=", id).executeTakeFirstOrThrow(), hoy);
    await auditarSinTextos(trx, {
      de: "licencia",
      registro: licencia,
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: anterior,
      despues: licencia,
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.licenciaActualizada,
      datos: { ...publicada(licencia), cambios: cambiados, version: licencia.version },
    });
    return licencia;
  });
}

export type ObjetoDelTablero = {
  /** Cursor de la página: empresa, línea, ramal, alcance y objeto normalizado. */
  clave: string;
  empresaId: string;
  linea: string;
  ramal: string | null;
  alcance: string;
  /** Como se escribió en la licencia más reciente. */
  objeto: string;
  situacion: SituacionDelObjeto;
  /** El vencimiento más lejano entre sus licencias. */
  venceEl: string;
  /** Sus licencias, de la más reciente a la más vieja por vencimiento. */
  licencias: string[];
};

export type FiltroDelTablero = {
  linea?: string;
  situacion?: SituacionDelObjeto;
  despuesDe?: string;
  limite?: number;
};

/**
 * Tablero de las obras, instalaciones y actividades con licencia (REQ-AMB-005): cada objeto con sus licencias y su
 * situación a hoy; «sin permiso vigente» si ninguna rige. Filtrado por el alcance en SQL y paginado por su clave.
 */
export async function tableroDeLicencias(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDelTablero = {},
): Promise<{ objetos: ObjetoDelTablero[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  const hoy = hoyEnArgentina(deps.reloj);
  const clave = sql<string>`(concat_ws('|', l.empresa_id, l.linea, coalesce(l.ramal, ''), l.alcance, l.objeto_clave) collate "C")`;
  let consulta = deps.db
    .selectFrom("ambiente.licencias as l")
    .select([
      clave.as("clave"),
      "l.empresa_id",
      "l.linea",
      "l.ramal",
      "l.alcance",
      sql<string>`(array_agg(l.objeto order by l.registrada_en desc))[1]`.as("objeto"),
      sql<string[]>`array_agg(l.vence_el::text order by l.vence_el desc, l.id)`.as("vencimientos"),
      sql<string[]>`array_agg(l.id order by l.vence_el desc, l.id)`.as("licencias"),
    ])
    .where(condicionDeAlcance(alcance, "l"))
    .groupBy(["l.empresa_id", "l.linea", "l.ramal", "l.alcance", "l.objeto_clave"])
    .orderBy(clave)
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("l.linea", "=", filtro.linea);
  if (filtro.despuesDe) consulta = consulta.where(clave, ">", filtro.despuesDe);
  // Contrato 11.4: «sin permiso vigente» si ninguna licencia del objeto rige hoy (la misma regla que `situacionDelObjeto`).
  if (filtro.situacion) {
    const algunaVigente = sql<boolean>`max(l.vence_el) >= ${hoy}::date`;
    consulta = consulta.having(
      filtro.situacion === "con_permiso_vigente" ? algunaVigente : sql<boolean>`not ${algunaVigente}`,
    );
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    objetos: pagina.map((f) => ({
      clave: f.clave,
      empresaId: f.empresa_id,
      linea: f.linea,
      ramal: f.ramal,
      alcance: f.alcance,
      objeto: f.objeto,
      situacion: situacionDelObjeto(f.vencimientos, hoy),
      venceEl: f.vencimientos[0] as string,
      licencias: f.licencias,
    })),
    siguiente: filas.length > limite ? (pagina.at(-1)?.clave ?? null) : null,
  };
}
