// Casos de uso de los retiros de residuos y materiales hasta su disposición final (REQ-AMB-011; técnico 21.4.1 y 21.4.2,
// 25.2.10.17, 25.3.14 y 25.3.26.1). Cada retiro registra el tipo (catálogo con marca de peligroso), la cantidad y su
// unidad, el origen (obra, ramal y km), el transportista y el destino; uno peligroso no se cierra sin el certificado de
// disposición final con huella; los totales salen por tipo, origen y período.
//
// Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario y exige su alcance sobre la línea y
// el ramal; la lectura, la edición y el cierre cargan el retiro y llaman `exigir`, también sobre la ubicación nueva si
// se mueve; el listado y los totales filtran el alcance en SQL.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosRetiroDeResiduo, type DatosRetiroDeResiduoCerrado, EVENTOS_DE_AMBIENTE } from "../contratos.ts";
import type { ErrorDeCampo } from "../dominio/captura.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { exigirSinFaltas } from "../dominio/documentos.ts";
import {
  type DatosDeRetiro,
  DIMENSIONES_DE_TOTALES,
  type DimensionDeTotales,
  type EstadoDeRetiro,
  erroresDeCierreDeRetiro,
  erroresDeRetiro,
  type PeriodoDeTotales,
  type UnidadDeResiduo,
} from "../dominio/residuos.ts";
import {
  actorDe,
  alcanceDeLectura,
  camposCambiados,
  condicionDeAlcance,
  type Db,
  type DependenciasDeLineaDeBase,
  type Documento,
  type DocumentoNuevo,
  fechaComoTexto,
  hoyEnArgentina,
  limiteDeListado,
  subirDocumento,
  type Trx,
  ubicarEnRed,
  versionCambiada,
} from "./comun.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

const TIPO = "Retiro de residuos";
const recurso = (id: string) => `ambiente.retiro-residuo/${id}`;

export type TipoDeResiduo = { codigo: string; nombre: string; peligroso: boolean };

export type NuevoRetiro = Omit<DatosDeRetiro, "manifiesto"> & { manifiesto?: string | null | undefined };

/** Lo que se puede cambiar de un retiro abierto, con la versión que se editó. */
export type CambiosDeRetiro = Partial<Omit<DatosDeRetiro, "manifiesto">> & {
  manifiesto?: string | null;
  version: number;
};

export type CierreDeRetiro = { version: number; dispuestoEl: string; certificado?: DocumentoNuevo | null };

export type Retiro = DatosDeRetiro & {
  id: string;
  empresaId: string;
  tipoNombre: string;
  /** La marca de peligroso del catálogo al registrar (o cambiar el tipo de) el retiro. */
  peligroso: boolean;
  estado: EstadoDeRetiro;
  dispuestoEl: string | null;
  cerradoPor: string | null;
  cerradoEn: string | null;
  /** El certificado de disposición final con su huella. */
  certificado: Documento | null;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
  conservarHasta: string;
  version: number;
};

function consultaDeRetiros(db: Db | Trx) {
  return db
    .selectFrom("ambiente.retiros_residuos as r")
    .innerJoin("ambiente.tipos_residuo as t", "t.codigo", "r.tipo")
    .select([
      "r.id",
      "r.empresa_id",
      "r.linea",
      "r.ramal",
      "r.km",
      "r.obra",
      "r.tipo",
      "t.nombre as tipo_nombre",
      "r.peligroso",
      "r.cantidad",
      "r.unidad",
      fechaComoTexto("r", "retirado_el"),
      "r.transportista",
      "r.destino",
      "r.manifiesto",
      "r.estado",
      fechaComoTexto("r", "dispuesto_el"),
      "r.cerrado_por",
      "r.cerrado_en",
      "r.certificado_clave",
      "r.certificado_version",
      "r.certificado_huella",
      "r.certificado_tipo",
      "r.certificado_tamano",
      fechaComoTexto("r", "conservar_hasta"),
      "r.version",
      "r.registrado_por",
      "r.registrado_en",
      "r.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeRetiros>["executeTakeFirstOrThrow"]>>;

const iso = (instante: Date | string) => new Date(instante).toISOString();

const datosDe = (fila: Fila): DatosDeRetiro => ({
  linea: fila.linea,
  ramal: fila.ramal,
  km: Number(fila.km),
  obra: fila.obra,
  tipo: fila.tipo,
  cantidad: Number(fila.cantidad),
  unidad: fila.unidad as UnidadDeResiduo,
  retiradoEl: fila.retirado_el,
  transportista: fila.transportista,
  destino: fila.destino,
  manifiesto: fila.manifiesto,
});

const retiroDe = (fila: Fila): Retiro => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  ...datosDe(fila),
  tipoNombre: fila.tipo_nombre,
  peligroso: fila.peligroso,
  estado: fila.estado as EstadoDeRetiro,
  dispuestoEl: fila.dispuesto_el,
  cerradoPor: fila.cerrado_por,
  cerradoEn: fila.cerrado_en ? iso(fila.cerrado_en) : null,
  certificado:
    fila.certificado_clave && fila.certificado_version && fila.certificado_huella && fila.certificado_tipo
      ? {
          clave: fila.certificado_clave,
          version: fila.certificado_version,
          huella: fila.certificado_huella,
          tipo: fila.certificado_tipo,
          tamano: Number(fila.certificado_tamano),
        }
      : null,
  registradoPor: fila.registrado_por,
  registradoEn: iso(fila.registrado_en),
  actualizadoEn: iso(fila.actualizado_en),
  conservarHasta: fila.conservar_hasta,
  version: fila.version,
});

/** Sin la obra, el transportista ni el destino: pueden nombrar a una persona (Ley 25.326); están en la API, como el resto del retiro. */
const publicado = (r: Retiro): DatosRetiroDeResiduo => ({
  retiroId: r.id,
  empresaId: r.empresaId,
  linea: r.linea,
  ramal: r.ramal,
  km: r.km,
  tipo: r.tipo,
  peligroso: r.peligroso,
  cantidad: r.cantidad,
  unidad: r.unidad,
  retiradoEl: r.retiradoEl,
  manifiesto: r.manifiesto,
  estado: r.estado,
  conservarHasta: r.conservarHasta,
});

const ubicacionDe = (empresa: string, datos: { linea: string; ramal: string }, id = "") => ({
  tipo: TIPO,
  id,
  empresa,
  linea: datos.linea,
  ramal: datos.ramal,
});

const exigirRetiroValido = (errores: readonly ErrorDeCampo[]) =>
  exigirSinFaltas(errores, "retiro-invalido", "El retiro de residuos no es válido");

const retiroCerrado = (id: string) =>
  new ErrorDeDominio({
    codigo: "retiro-cerrado",
    titulo: "El retiro ya tiene su disposición final",
    estado: 409,
    detalle: `El retiro ${id} está cerrado: lo dispuesto no cambia`,
  });

const textoONulo = (texto: string | null | undefined) => texto?.trim() || null;

const limpiar = (datos: DatosDeRetiro): DatosDeRetiro => ({
  ...datos,
  obra: datos.obra.trim(),
  transportista: datos.transportista.trim(),
  destino: datos.destino.trim(),
  manifiesto: textoONulo(datos.manifiesto),
});

async function leerFila(db: Db | Trx, id: string): Promise<Fila | undefined> {
  return consultaDeRetiros(db).where("r.id", "=", id).executeTakeFirst();
}

/** El tipo de residuo del catálogo, o la falta en `tipo` si no existe. */
async function tipoDelCatalogo(db: Db | Trx, codigo: string, errores: ErrorDeCampo[]) {
  const tipo = await db
    .selectFrom("ambiente.tipos_residuo")
    .select(["codigo", "peligroso"])
    .where("codigo", "=", codigo)
    .executeTakeFirst();
  if (!tipo) errores.push({ campo: "tipo", mensaje: "Un tipo de residuo del catálogo" });
  return tipo ?? null;
}

/** El catálogo de tipos de residuo, con su marca de peligroso, en su orden. */
export async function catalogoDeResiduos(deps: DependenciasDeLineaDeBase): Promise<{ tipos: TipoDeResiduo[] }> {
  const tipos = await deps.db
    .selectFrom("ambiente.tipos_residuo")
    .select(["codigo", "nombre", "peligroso"])
    .orderBy("orden")
    .execute();
  return { tipos };
}

/**
 * Alta de un retiro de residuos (REQ-AMB-011). La empresa es la del usuario autenticado, nunca la del cuerpo; la línea
 * y el ramal tienen que estar en su alcance y el km en el eje del ramal a la fecha del retiro. Entra abierto.
 */
export async function registrarRetiro(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevoRetiro,
): Promise<Retiro> {
  const datos = limpiar({ ...entrada, manifiesto: entrada.manifiesto ?? null });
  const errores = erroresDeRetiro(datos, { hoy: hoyEnArgentina(deps.reloj) });
  const tipo = await tipoDelCatalogo(deps.db, datos.tipo, errores);
  exigirRetiroValido(errores);
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", ubicacionDe(empresa, datos));
  await ubicarEnRed(deps.db, { linea: datos.linea, ramal: datos.ramal, km: datos.km, fecha: datos.retiradoEl });

  const id = nuevoId("rre");
  return enTransaccion(deps.db, async (trx) => {
    await trx
      .insertInto("ambiente.retiros_residuos")
      .values({
        id,
        empresa_id: empresa,
        linea: datos.linea,
        ramal: datos.ramal,
        km: datos.km,
        obra: datos.obra,
        tipo: datos.tipo,
        peligroso: tipo?.peligroso ?? false,
        cantidad: datos.cantidad,
        unidad: datos.unidad,
        retirado_el: datos.retiradoEl,
        transportista: datos.transportista,
        destino: datos.destino,
        manifiesto: datos.manifiesto,
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const retiro = retiroDe((await leerFila(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "retiro",
      registro: retiro,
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: retiro,
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.retiroDeResiduoRegistrado, datos: publicado(retiro) });
    return retiro;
  });
}

/** Un retiro, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerRetiro(deps: DependenciasDeLineaDeBase, usuario: Usuario, id: string): Promise<Retiro> {
  const fila = await leerFila(deps.db, id);
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", ubicacionDe(fila.empresa_id, fila, id));
  return retiroDe(fila);
}

export type FiltroDeRetiros = {
  linea?: string;
  ramal?: string;
  tipo?: string;
  peligroso?: boolean;
  estado?: EstadoDeRetiro;
  /** `AAAA-MM-DD`, inclusive: por fecha del retiro. */
  desde?: string;
  hasta?: string;
  despuesDe?: string;
  limite?: number;
};

/** Retiros que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarRetiros(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeRetiros = {},
): Promise<{ retiros: Retiro[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeRetiros(deps.db)
    .where(condicionDeAlcance(alcance, "r"))
    .orderBy("r.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("r.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("r.ramal", "=", filtro.ramal);
  if (filtro.tipo) consulta = consulta.where("r.tipo", "=", filtro.tipo);
  if (filtro.peligroso !== undefined) consulta = consulta.where("r.peligroso", "=", filtro.peligroso);
  if (filtro.estado) consulta = consulta.where("r.estado", "=", filtro.estado);
  if (filtro.desde) consulta = consulta.where("r.retirado_el", ">=", filtro.desde);
  if (filtro.hasta) consulta = consulta.where("r.retirado_el", "<=", filtro.hasta);
  if (filtro.despuesDe) consulta = consulta.where("r.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    retiros: pagina.map(retiroDe),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** Carga el retiro para escribir: lo bloquea, exige el alcance, la versión y que siga abierto. */
async function retiroParaEscribir(trx: Trx, usuario: Usuario, id: string, version: number): Promise<Fila> {
  const existe = await trx
    .selectFrom("ambiente.retiros_residuos")
    .select("id")
    .where("id", "=", id)
    .forUpdate()
    .executeTakeFirst();
  const fila = existe ? await leerFila(trx, id) : undefined;
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "escribir", ubicacionDe(fila.empresa_id, fila, id));
  if (version !== fila.version) throw versionCambiada();
  if (fila.estado === "cerrado") throw retiroCerrado(id);
  return fila;
}

/**
 * Edición de un retiro abierto. La empresa no cambia nunca; si cambian la línea o el ramal, la ubicación nueva también
 * tiene que estar en el alcance. Un tipo nuevo trae su marca de peligroso. Con una versión vieja, 409; cerrado, 409.
 */
export async function editarRetiro(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeRetiro,
): Promise<Retiro> {
  const hoy = hoyEnArgentina(deps.reloj);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await retiroParaEscribir(trx, usuario, id, cambios.version);
    const antes = datosDe(fila);
    const pedidos = Object.fromEntries(
      Object.entries(cambios).filter(([campo, valor]) => campo !== "version" && valor !== undefined),
    );
    const despues = limpiar({ ...antes, ...pedidos } as DatosDeRetiro);
    const errores = erroresDeRetiro(despues, { hoy });
    const tipo =
      despues.tipo === antes.tipo ? { peligroso: fila.peligroso } : await tipoDelCatalogo(trx, despues.tipo, errores);
    exigirRetiroValido(errores);
    const cambiados = camposCambiados(antes, despues);
    if (cambiados.length === 0) return retiroDe(fila);

    // La ubicación nueva también tiene que estar en el alcance (contrato 7.2.10.2).
    if (despues.linea !== antes.linea || despues.ramal !== antes.ramal) {
      exigir(usuario, "escribir", ubicacionDe(fila.empresa_id, despues, id));
    }
    if (["linea", "ramal", "km", "retiradoEl"].some((campo) => cambiados.includes(campo))) {
      await ubicarEnRed(trx, { linea: despues.linea, ramal: despues.ramal, km: despues.km, fecha: despues.retiradoEl });
    }

    const anterior = retiroDe(fila);
    await trx
      .updateTable("ambiente.retiros_residuos")
      .set({
        linea: despues.linea,
        ramal: despues.ramal,
        km: despues.km,
        obra: despues.obra,
        tipo: despues.tipo,
        peligroso: tipo?.peligroso ?? fila.peligroso,
        cantidad: despues.cantidad,
        unidad: despues.unidad,
        retirado_el: despues.retiradoEl,
        transportista: despues.transportista,
        destino: despues.destino,
        manifiesto: despues.manifiesto,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const retiro = retiroDe((await leerFila(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "retiro",
      registro: retiro,
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: anterior,
      despues: retiro,
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.retiroDeResiduoActualizado,
      datos: { ...publicado(retiro), cambios: cambiados, version: retiro.version },
    });
    return retiro;
  });
}

/**
 * Cierre de un retiro con su disposición final (REQ-AMB-011). Técnico 21.4.2 y 25.3.14: uno peligroso no se cierra sin
 * el certificado de disposición final, que se sube al almacén con su huella antes de abrir la transacción. Definitivo.
 */
export async function cerrarRetiro(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cierre: CierreDeRetiro,
): Promise<Retiro> {
  const hoy = hoyEnArgentina(deps.reloj);
  const previa = await leerFila(deps.db, id);
  if (!previa) throw noEncontrado(TIPO, id);
  exigir(usuario, "escribir", ubicacionDe(previa.empresa_id, previa, id));
  if (cierre.version !== previa.version) throw versionCambiada();
  if (previa.estado === "cerrado") throw retiroCerrado(id);
  const certificadoNuevo = cierre.certificado ?? null;
  exigirRetiroValido(
    erroresDeCierreDeRetiro(
      { dispuestoEl: cierre.dispuestoEl, certificado: certificadoNuevo ? { tipo: certificadoNuevo.tipo } : null },
      { peligroso: previa.peligroso, retiradoEl: previa.retirado_el, hoy },
    ),
  );
  const certificado = certificadoNuevo
    ? await subirDocumento(deps.almacen, `residuos/${id}/${nuevoId("cdf")}`, certificadoNuevo)
    : null;

  return enTransaccion(deps.db, async (trx) => {
    const fila = await retiroParaEscribir(trx, usuario, id, cierre.version);
    const anterior = retiroDe(fila);
    await trx
      .updateTable("ambiente.retiros_residuos")
      .set({
        estado: "cerrado",
        dispuesto_el: cierre.dispuestoEl,
        cerrado_por: actorDe(usuario),
        cerrado_en: sql<Date>`now()`,
        certificado_clave: certificado?.clave ?? null,
        certificado_version: certificado?.version ?? null,
        certificado_huella: certificado?.huella ?? null,
        certificado_tipo: certificado?.tipo ?? null,
        certificado_tamano: certificado?.tamano ?? null,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const retiro = retiroDe((await leerFila(trx, id)) as Fila);
    await auditarSinTextos(trx, {
      de: "retiro",
      registro: retiro,
      actor: actorDe(usuario),
      accion: "cerrar",
      recurso: recurso(id),
      antes: anterior,
      despues: retiro,
    });
    const datos: DatosRetiroDeResiduoCerrado = {
      ...publicado(retiro),
      dispuestoEl: cierre.dispuestoEl,
      certificadoHuella: retiro.certificado?.huella ?? null,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.retiroDeResiduoCerrado, datos });
    return retiro;
  });
}

export type FiltroDeTotales = {
  /** `AAAA-MM-DD`, inclusive: por fecha del retiro. */
  desde?: string;
  hasta?: string;
  linea?: string;
  ramal?: string;
  tipo?: string;
  peligroso?: boolean;
  /** Por qué dimensiones agrupar (todas si no se pasa); siempre por unidad: no se suman kilos con litros. */
  por?: DimensionDeTotales[];
  periodo?: PeriodoDeTotales;
};

export type TotalDeResiduos = {
  tipo: string | null;
  tipoNombre: string | null;
  peligroso: boolean | null;
  linea: string | null;
  ramal: string | null;
  obra: string | null;
  /** `AAAA-MM` o `AAAA`. */
  periodo: string | null;
  unidad: UnidadDeResiduo;
  cantidad: number;
  retiros: number;
};

/** Tope de filas de los totales. */
export const MAXIMO_DE_TOTALES = 2000;

/**
 * Totales de lo retirado (REQ-AMB-011) por tipo, origen (línea, ramal y obra) y período (mes o año del retiro), siempre
 * por unidad. Solo lo que el usuario puede ver: el alcance se filtra en la consulta.
 */
export async function totalesDeResiduos(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeTotales = {},
): Promise<{
  por: DimensionDeTotales[];
  periodo: PeriodoDeTotales;
  totales: TotalDeResiduos[];
  completo: boolean;
}> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const por = DIMENSIONES_DE_TOTALES.filter((d) => (filtro.por?.length ? filtro.por.includes(d) : true));
  const periodo = filtro.periodo ?? "mes";
  const formato = periodo === "mes" ? "YYYY-MM" : "YYYY";
  const conTipo = por.includes("tipo");
  const conOrigen = por.includes("origen");
  const conPeriodo = por.includes("periodo");
  const nulo = sql`null`;
  // El formato va como literal (sale de un enum cerrado): con un parámetro, el SELECT y el GROUP BY serían expresiones
  // distintas para PostgreSQL.
  const periodoExpr = sql`to_char(r.retirado_el, ${sql.lit(formato)})`;
  const grupos = [
    ...(conTipo ? [sql`r.tipo`, sql`t.nombre`, sql`t.peligroso`] : []),
    ...(conOrigen ? [sql`r.linea`, sql`r.ramal`, sql`r.obra`] : []),
    ...(conPeriodo ? [periodoExpr] : []),
    sql`r.unidad`,
  ];
  const condiciones = [condicionDeAlcance(alcance, "r")];
  if (filtro.desde) condiciones.push(sql<boolean>`r.retirado_el >= ${filtro.desde}::date`);
  if (filtro.hasta) condiciones.push(sql<boolean>`r.retirado_el <= ${filtro.hasta}::date`);
  if (filtro.linea) condiciones.push(sql<boolean>`r.linea = ${filtro.linea}`);
  if (filtro.ramal) condiciones.push(sql<boolean>`r.ramal = ${filtro.ramal}`);
  if (filtro.tipo) condiciones.push(sql<boolean>`r.tipo = ${filtro.tipo}`);
  if (filtro.peligroso !== undefined) condiciones.push(sql<boolean>`r.peligroso = ${filtro.peligroso}`);
  const { rows } = await sql<{
    tipo: string | null;
    tipo_nombre: string | null;
    peligroso: boolean | null;
    linea: string | null;
    ramal: string | null;
    obra: string | null;
    periodo: string | null;
    unidad: string;
    cantidad: string;
    retiros: number;
  }>`
    select ${conTipo ? sql`r.tipo` : nulo} as tipo,
           ${conTipo ? sql`t.nombre` : nulo} as tipo_nombre,
           ${conTipo ? sql`t.peligroso` : nulo} as peligroso,
           ${conOrigen ? sql`r.linea` : nulo} as linea,
           ${conOrigen ? sql`r.ramal` : nulo} as ramal,
           ${conOrigen ? sql`r.obra` : nulo} as obra,
           ${conPeriodo ? periodoExpr : nulo} as periodo,
           r.unidad,
           sum(r.cantidad)::text as cantidad,
           count(*)::int as retiros
      from ambiente.retiros_residuos r
      join ambiente.tipos_residuo t on t.codigo = r.tipo
     where ${sql.join(condiciones, sql` and `)}
     group by ${sql.join(grupos)}
     order by ${sql.join(grupos)}
     limit ${MAXIMO_DE_TOTALES + 1}`.execute(deps.db);
  return {
    por,
    periodo,
    totales: rows.slice(0, MAXIMO_DE_TOTALES).map((f) => ({
      tipo: f.tipo,
      tipoNombre: f.tipo_nombre,
      peligroso: f.peligroso,
      linea: f.linea,
      ramal: f.ramal,
      obra: f.obra,
      periodo: f.periodo,
      unidad: f.unidad as UnidadDeResiduo,
      cantidad: Number(f.cantidad),
      retiros: f.retiros,
    })),
    completo: rows.length <= MAXIMO_DE_TOTALES,
  };
}
