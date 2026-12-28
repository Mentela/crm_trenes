// Casos de uso de los legajos ambientales de contratistas, subcontratistas, proveedores y explotadores (REQ-AMB-014;
// contrato 19.6.6, 21.4.1 a 21.4.5 y 10.3.1 a 10.3.4; anexo IV 5.5: 5.000 UP por infracción y 1.000 UP por día). Cada
// legajo junta los permisos, seguros y plan de gestión ambiental del tercero, cada uno con su vencimiento y documento
// con huella; con alguno vencido o faltante figura «no habilitado ambientalmente», y asignarlo así a una obra,
// actividad o inmueble deja la asignación con alerta y publica el evento de la alerta. Autorización por recurso
// (contrato 7.2.10.2): el legajo es de la empresa del usuario que lo da de alta y, si lo tiene, de su línea y ramal; sus
// documentos y asignaciones se autorizan por el legajo, y una asignación con ubicación también por la suya.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Recurso, type Usuario } from "@crm/identidad";
import { conflicto, noEncontrado, nuevoId } from "@crm/nucleo";
import {
  type DatosAsignacionDeLegajo,
  type DatosLegajoAmbiental,
  EVENTOS_DE_AMBIENTE,
  type TipoDeDocumentoDeLegajo,
} from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import {
  AVISO_DE_VENCIMIENTO_POR_DEFECTO_DIAS,
  type DatosDeAsignacion,
  type DatosDeDocumentoDeLegajo,
  type DatosDeLegajo,
  type DestinoDeAsignacion,
  erroresDeAsignacion,
  erroresDeDocumentoDeLegajo,
  erroresDeLegajo,
  exigirSinFaltas,
  type Habilitacion,
  habilitacionAmbiental,
  normalizarCuit,
  TIPOS_DE_DOCUMENTO_DE_LEGAJO,
  type TipoDeTercero,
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

const TIPO = "Legajo ambiental";
const recurso = (id: string) => `ambiente.legajo/${id}`;
const CODIGO_INVALIDO = "legajo-invalido";
const TITULO_INVALIDO = "El legajo no es válido";

export type NuevoLegajo = Omit<DatosDeLegajo, "linea" | "ramal"> & { linea?: string | null; ramal?: string | null };

/** Lo que se puede cambiar de un legajo (no el CUIT: identifica al tercero), con la versión que se editó. */
export type CambiosDeLegajo = Partial<Omit<DatosDeLegajo, "cuit">> & { version: number };

export type NuevoDocumentoDeLegajo = Omit<DatosDeDocumentoDeLegajo, "emitidoEl" | "avisoDiasAntes"> & {
  emitidoEl?: string | null;
  avisoDiasAntes?: number;
  documento: DocumentoNuevo;
};

export type NuevaAsignacion = Omit<DatosDeAsignacion, "linea" | "ramal"> & {
  linea?: string | null;
  ramal?: string | null;
};

export type DocumentoDeLegajo = DatosDeDocumentoDeLegajo & {
  id: string;
  estado: Vigencia;
  documento: Documento;
  registradoPor: string;
  registradoEn: string;
};

export type Asignacion = DatosDeAsignacion & {
  id: string;
  legajoId: string;
  empresaId: string;
  /** La habilitación ambiental del tercero al asignarlo. */
  habilitado: boolean;
  faltantes: string[];
  vencidos: string[];
  /** Se asignó sin estar habilitado ambientalmente: generó una alerta. */
  alerta: boolean;
  asignadoPor: string;
  asignadoEn: string;
};

type SituacionDelLegajo = "habilitado_ambientalmente" | "no_habilitado_ambientalmente";

export type ResumenDeLegajo = DatosDeLegajo &
  Habilitacion & {
    id: string;
    empresaId: string;
    situacion: SituacionDelLegajo;
    registradoPor: string;
    registradoEn: string;
    actualizadoEn: string;
    conservarHasta: string;
    version: number;
  };

export type Legajo = ResumenDeLegajo & { documentos: DocumentoDeLegajo[]; asignaciones: Asignacion[] };

function consultaDeLegajos(db: Db | Trx) {
  return db
    .selectFrom("ambiente.legajos_ambientales as g")
    .select([
      "g.id",
      "g.empresa_id",
      "g.linea",
      "g.ramal",
      "g.razon_social",
      "g.cuit",
      "g.tipo",
      "g.registrado_por",
      "g.registrado_en",
      "g.actualizado_en",
      fechaComoTexto("g", "conservar_hasta"),
      "g.version",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeLegajos>["executeTakeFirstOrThrow"]>>;

const datosDe = (fila: Fila): DatosDeLegajo => ({
  razonSocial: fila.razon_social,
  cuit: fila.cuit,
  tipo: fila.tipo,
  linea: fila.linea,
  ramal: fila.ramal,
});

/** Empresa y ubicación de un legajo o una asignación: sin línea o sin ramal, esa dimensión no se puede comprobar. */
const ubicado = (base: Omit<Recurso, "linea" | "ramal">, linea: string | null, ramal: string | null): Recurso => ({
  ...base,
  ...(linea === null ? {} : { linea }),
  ...(ramal === null ? {} : { ramal }),
});

const alcanceDe = (fila: Fila) =>
  ubicado({ tipo: TIPO, id: fila.id, empresa: fila.empresa_id }, fila.linea, fila.ramal);

async function documentosDe(db: Db | Trx, legajoIds: readonly string[]) {
  if (legajoIds.length === 0) return [];
  return db
    .selectFrom("ambiente.documentos_legajo as d")
    .select([
      "d.id",
      "d.legajo_id",
      "d.tipo",
      "d.descripcion",
      fechaComoTexto("d", "emitido_el"),
      fechaComoTexto("d", "vence_el"),
      "d.aviso_dias_antes",
      "d.documento_clave",
      "d.documento_version",
      "d.documento_huella",
      "d.documento_tipo",
      "d.documento_tamano",
      "d.registrado_por",
      "d.registrado_en",
    ])
    .where("d.legajo_id", "in", legajoIds)
    .orderBy("d.registrado_en")
    .orderBy("d.id")
    .execute();
}

const resumenDe = (fila: Fila, habilitacion: Habilitacion): ResumenDeLegajo => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  ...datosDe(fila),
  ...habilitacion,
  situacion: habilitacion.habilitado ? "habilitado_ambientalmente" : "no_habilitado_ambientalmente",
  registradoPor: fila.registrado_por,
  registradoEn: new Date(fila.registrado_en).toISOString(),
  actualizadoEn: new Date(fila.actualizado_en).toISOString(),
  conservarHasta: fila.conservar_hasta,
  version: fila.version,
});

async function asignacionesDe(db: Db | Trx, legajoId: string): Promise<Asignacion[]> {
  const filas = await db
    .selectFrom("ambiente.asignaciones_legajo")
    .selectAll()
    .where("legajo_id", "=", legajoId)
    .orderBy("asignado_en")
    .orderBy("id")
    .execute();
  return filas.map((a) => ({
    id: a.id,
    legajoId: a.legajo_id,
    empresaId: a.empresa_id,
    destino: a.destino,
    objeto: a.objeto,
    linea: a.linea,
    ramal: a.ramal,
    habilitado: a.habilitado,
    faltantes: a.faltantes,
    vencidos: a.vencidos,
    alerta: !a.habilitado,
    asignadoPor: a.asignado_por,
    asignadoEn: new Date(a.asignado_en).toISOString(),
  }));
}

async function armar(db: Db | Trx, fila: Fila, hoy: string): Promise<Legajo> {
  const documentos = (await documentosDe(db, [fila.id])).map(
    (d): DocumentoDeLegajo => ({
      id: d.id,
      tipo: d.tipo,
      descripcion: d.descripcion,
      emitidoEl: d.emitido_el,
      venceEl: d.vence_el,
      avisoDiasAntes: d.aviso_dias_antes,
      estado: vigencia({ venceEl: d.vence_el, avisoDiasAntes: d.aviso_dias_antes }, hoy),
      documento: documentoDe(d),
      registradoPor: d.registrado_por,
      registradoEn: new Date(d.registrado_en).toISOString(),
    }),
  );
  return {
    ...resumenDe(fila, habilitacionAmbiental(documentos, hoy)),
    documentos,
    asignaciones: await asignacionesDe(db, fila.id),
  };
}

const publicado = (l: ResumenDeLegajo): DatosLegajoAmbiental => ({
  legajoId: l.id,
  empresaId: l.empresaId,
  linea: l.linea,
  ramal: l.ramal,
  tipo: l.tipo as TipoDeTercero,
  conservarHasta: l.conservarHasta,
});

/** Para la auditoría y los eventos: el legajo sin sus listas. */
const sinListas = ({ documentos: _, asignaciones: __, ...resumen }: Legajo): ResumenDeLegajo => resumen;

const limpiar = (d: DatosDeLegajo): DatosDeLegajo => ({ ...d, razonSocial: d.razonSocial.trim() });

async function cargar(trx: Trx, usuario: Usuario, id: string, bloquear: "update" | "share") {
  const consulta = consultaDeLegajos(trx).where("g.id", "=", id);
  const fila = await (bloquear === "update" ? consulta.forUpdate() : consulta.forShare()).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "escribir", alcanceDe(fila));
  return fila;
}

/** Alta del legajo ambiental de un tercero (REQ-AMB-014). Un legajo por CUIT en cada empresa: si ya existe, 409. */
export async function registrarLegajo(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevoLegajo,
): Promise<Legajo> {
  const datos = limpiar({
    razonSocial: entrada.razonSocial,
    cuit: entrada.cuit,
    tipo: entrada.tipo,
    linea: entrada.linea ?? null,
    ramal: entrada.ramal ?? null,
  });
  exigirSinFaltas(erroresDeLegajo(datos), CODIGO_INVALIDO, TITULO_INVALIDO);
  const cuit = normalizarCuit(datos.cuit);
  // La empresa es la del usuario, nunca la del cuerpo; la ubicación, si la hay, tiene que estar en su alcance.
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", ubicado({ tipo: TIPO, empresa }, datos.linea, datos.ramal));
  await verificarLineaYRamal(deps.db, datos);
  const hoy = hoyEnArgentina(deps.reloj);

  return enTransaccion(deps.db, async (trx) => {
    const id = nuevoId("leg");
    const insertado = await trx
      .insertInto("ambiente.legajos_ambientales")
      .values({
        id,
        empresa_id: empresa,
        linea: datos.linea,
        ramal: datos.ramal,
        razon_social: datos.razonSocial,
        cuit,
        tipo: datos.tipo,
        registrado_por: actorDe(usuario),
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
      })
      .onConflict((oc) => oc.constraint("un_legajo_por_cuit").doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!insertado) throw conflicto(`La empresa ya tiene un legajo ambiental para el CUIT ${cuit}`);
    const legajo = await armar(trx, await consultaDeLegajos(trx).where("g.id", "=", id).executeTakeFirstOrThrow(), hoy);
    await auditarSinTextos(trx, {
      de: "legajo",
      registro: legajo,
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: sinListas(legajo),
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.legajoRegistrado, datos: publicado(legajo) });
    return legajo;
  });
}

/** Un legajo con sus documentos, su habilitación a hoy y sus asignaciones; si no existe o es ajeno, 404. */
export async function leerLegajo(deps: DependenciasDeLineaDeBase, usuario: Usuario, id: string): Promise<Legajo> {
  const fila = await consultaDeLegajos(deps.db).where("g.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return armar(deps.db, fila, hoyEnArgentina(deps.reloj));
}

export type FiltroDeLegajos = {
  tipo?: string;
  habilitado?: boolean;
  linea?: string;
  despuesDe?: string;
  limite?: number;
};

/** Legajos que el usuario puede ver, filtrados por su alcance y por la habilitación a hoy en la consulta. */
export async function listarLegajos(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeLegajos = {},
): Promise<{ legajos: ResumenDeLegajo[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  const hoy = hoyEnArgentina(deps.reloj);
  let consulta = consultaDeLegajos(deps.db)
    .where(condicionDeAlcance(alcance, "g"))
    .orderBy("g.id")
    .limit(limite + 1);
  if (filtro.tipo) consulta = consulta.where("g.tipo", "=", filtro.tipo);
  if (filtro.linea) consulta = consulta.where("g.linea", "=", filtro.linea);
  if (filtro.despuesDe) consulta = consulta.where("g.id", ">", filtro.despuesDe);
  if (filtro.habilitado !== undefined) {
    // La misma regla que `habilitacionAmbiental`: de cada tipo, algún documento que rige hoy.
    const habilitado = sql<boolean>`(
      select count(distinct d.tipo) from ambiente.documentos_legajo d
       where d.legajo_id = g.id and d.vence_el >= ${hoy}::date
    ) = ${TIPOS_DE_DOCUMENTO_DE_LEGAJO.length}`;
    consulta = consulta.where(filtro.habilitado ? habilitado : sql<boolean>`not ${habilitado}`);
  }
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const documentos = await documentosDe(
    deps.db,
    pagina.map((f) => f.id),
  );
  return {
    legajos: pagina.map((fila) =>
      resumenDe(
        fila,
        habilitacionAmbiental(
          documentos.filter((d) => d.legajo_id === fila.id).map((d) => ({ tipo: d.tipo, venceEl: d.vence_el })),
          hoy,
        ),
      ),
    ),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Edición de un legajo (no su CUIT ni sus documentos). La empresa no cambia nunca; si cambian la línea o el ramal, el
 * usuario también tiene que poder escribir en la ubicación nueva. Con una versión vieja, 409.
 */
export async function editarLegajo(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeLegajo,
): Promise<Legajo> {
  const hoy = hoyEnArgentina(deps.reloj);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await cargar(trx, usuario, id, "update");
    if (cambios.version !== fila.version) throw versionCambiada();

    const antes = datosDe(fila);
    const { version: _, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const despues = limpiar({ ...antes, ...definidos });
    exigirSinFaltas(erroresDeLegajo(despues), CODIGO_INVALIDO, TITULO_INVALIDO);
    const cambiados = camposCambiados(antes, despues);
    if (cambiados.length === 0) return armar(trx, fila, hoy);

    if (despues.linea !== antes.linea || despues.ramal !== antes.ramal) {
      exigir(usuario, "escribir", ubicado({ tipo: TIPO, id, empresa: fila.empresa_id }, despues.linea, despues.ramal));
      await verificarLineaYRamal(trx, despues);
    }

    const anterior = await armar(trx, fila, hoy);
    await trx
      .updateTable("ambiente.legajos_ambientales")
      .set({
        razon_social: despues.razonSocial,
        tipo: despues.tipo,
        linea: despues.linea,
        ramal: despues.ramal,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const legajo = await armar(trx, await consultaDeLegajos(trx).where("g.id", "=", id).executeTakeFirstOrThrow(), hoy);
    await auditarSinTextos(trx, {
      de: "legajo",
      registro: legajo,
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: sinListas(anterior),
      despues: sinListas(legajo),
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.legajoActualizado,
      datos: { ...publicado(legajo), cambios: cambiados, version: legajo.version },
    });
    return legajo;
  });
}

/**
 * Agrega al legajo un permiso, seguro o plan de gestión ambiental con su vencimiento y documento de respaldo. Uno
 * renovado es otro documento: el anterior queda en el legajo.
 */
export async function agregarDocumentoAlLegajo(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  legajoId: string,
  entrada: NuevoDocumentoDeLegajo,
): Promise<Legajo> {
  const datos: DatosDeDocumentoDeLegajo = {
    tipo: entrada.tipo,
    descripcion: entrada.descripcion.trim(),
    emitidoEl: entrada.emitidoEl ?? null,
    venceEl: entrada.venceEl,
    avisoDiasAntes: entrada.avisoDiasAntes ?? AVISO_DE_VENCIMIENTO_POR_DEFECTO_DIAS,
  };
  // Primero el legajo: a uno ajeno no se le sube nada.
  const previo = await consultaDeLegajos(deps.db).where("g.id", "=", legajoId).executeTakeFirst();
  if (!previo) throw noEncontrado(TIPO, legajoId);
  exigir(usuario, "escribir", alcanceDe(previo));
  exigirSinFaltas(erroresDeDocumentoDeLegajo(datos), "documento-de-legajo-invalido", "El documento no es válido");

  const id = nuevoId("dlg");
  const documento = await subirDocumento(deps.almacen, `legajos/${legajoId}/${id}`, entrada.documento);
  const hoy = hoyEnArgentina(deps.reloj);

  return enTransaccion(deps.db, async (trx) => {
    const fila = await cargar(trx, usuario, legajoId, "share");
    await trx
      .insertInto("ambiente.documentos_legajo")
      .values({
        id,
        empresa_id: fila.empresa_id,
        legajo_id: legajoId,
        tipo: datos.tipo,
        descripcion: datos.descripcion,
        emitido_el: datos.emitidoEl,
        vence_el: datos.venceEl,
        aviso_dias_antes: datos.avisoDiasAntes,
        ...columnasDeDocumento(documento),
        registrado_por: actorDe(usuario),
        conservar_hasta: fila.conservar_hasta,
      })
      .execute();
    const legajo = await armar(trx, fila, hoy);
    const agregado = legajo.documentos.find((d) => d.id === id) as DocumentoDeLegajo;
    await auditarSinTextos(trx, {
      de: "documentoDeLegajo",
      registro: legajo,
      actor: actorDe(usuario),
      accion: "agregar-documento",
      recurso: recurso(legajoId),
      despues: agregado,
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.documentoDeLegajoAgregado,
      datos: {
        documentoId: id,
        legajoId,
        empresaId: legajo.empresaId,
        linea: legajo.linea,
        ramal: legajo.ramal,
        tipo: datos.tipo as TipoDeDocumentoDeLegajo,
        emitidoEl: datos.emitidoEl,
        venceEl: datos.venceEl,
        huella: documento.huella,
        habilitado: legajo.habilitado,
      },
    });
    return legajo;
  });
}

/**
 * Asigna el tercero a una obra, actividad o inmueble (REQ-AMB-014). Si no está habilitado ambientalmente, la
 * asignación queda registrada con su alerta (lo faltante y lo vencido) y se publica el evento de la alerta.
 */
export async function asignarLegajo(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  legajoId: string,
  entrada: NuevaAsignacion,
): Promise<Asignacion> {
  const datos: DatosDeAsignacion = {
    destino: entrada.destino,
    objeto: entrada.objeto.trim(),
    linea: entrada.linea ?? null,
    ramal: entrada.ramal ?? null,
  };
  const hoy = hoyEnArgentina(deps.reloj);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await cargar(trx, usuario, legajoId, "share");
    exigirSinFaltas(erroresDeAsignacion(datos), "asignacion-invalida", "La asignación no es válida");
    if (datos.linea !== null) {
      exigir(usuario, "escribir", ubicado({ tipo: "Asignación", empresa: fila.empresa_id }, datos.linea, datos.ramal));
      await verificarLineaYRamal(trx, datos);
    }
    const legajo = await armar(trx, fila, hoy);
    const { habilitado, faltantes, vencidos } = legajo;
    const id = nuevoId("asg");
    await trx
      .insertInto("ambiente.asignaciones_legajo")
      .values({
        id,
        empresa_id: fila.empresa_id,
        legajo_id: legajoId,
        destino: datos.destino,
        objeto: datos.objeto,
        linea: datos.linea,
        ramal: datos.ramal,
        habilitado,
        faltantes,
        vencidos,
        asignado_por: actorDe(usuario),
        conservar_hasta: fila.conservar_hasta,
      })
      .execute();
    const asignacion = (await asignacionesDe(trx, legajoId)).find((a) => a.id === id) as Asignacion;
    await auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "asignar",
      recurso: recurso(legajoId),
      despues: asignacion,
    });
    const publicada: DatosAsignacionDeLegajo = {
      asignacionId: id,
      legajoId,
      empresaId: fila.empresa_id,
      linea: datos.linea,
      ramal: datos.ramal,
      destino: datos.destino as DestinoDeAsignacion,
      objeto: datos.objeto,
      habilitado,
      faltantes,
      vencidos,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.legajoAsignado, datos: publicada });
    // Contrato 21.4 y 10.3: el concesionario responde por el tercero; asignarlo sin habilitación es una alerta.
    if (!habilitado) await publicar(trx, { ...EVENTOS_DE_AMBIENTE.terceroNoHabilitadoAsignado, datos: publicada });
    return asignacion;
  });
}
