// Si cada operador es apto (REQ-ACC-020; contrato 7.2.6.1 a 7.2.6.3; técnico 5.6.1 a 5.6.4) y las acreditaciones que se suman
// a las seis condiciones. La aptitud no se escribe a mano: sale de las evidencias que aceptó o revocó el concesionario. Cada
// cambio queda en `acceso.aptitudes` y se publica como `acceso.operador.aptitud`, al aceptar o revocar y en la tarea
// programada, que encuentra lo que venció y avisa 30 días antes.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Usuario } from "@crm/identidad";
import { conflicto, noEncontrado, nuevoId, relojDelSistema } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import { type DatosAptitudDeOperador, type DatosCondicionPorVencer, EVENTOS_DE_ACCESO } from "../contratos.ts";
import type { TablasDeAcceso } from "../db/esquema.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import {
  type AcreditacionExigida,
  type AptitudEvaluada,
  type CausaDeFalta,
  CONDICIONES_DEL_OPERADOR,
  type EvidenciaEvaluada,
  evaluarOperador,
  type Falta,
  motivoDe,
} from "../dominio/fiscalizacion.ts";
import { type ErrorDeCampo, exigirSinErrores, fechaValida, LARGO_MAXIMO_DE_TEXTO } from "../dominio/operadores.ts";
import { actorDe } from "../dominio/separacion.ts";
import {
  ahora,
  comoTexto,
  comoTextoOpcional,
  type Db,
  type DependenciasDeAcceso,
  esDuplicado,
  exigirFiscalizador,
  hoy,
  iso,
  type Trx,
} from "./comun.ts";

export type EvidenciaConResponsable = EvidenciaEvaluada & {
  operadorId: string;
  unidadId: string | null;
  responsable: string;
};

/** Las evidencias aceptadas alguna vez, de esos operadores (solo las suyas, no las de sus unidades) o de esas unidades. */
export async function evidenciasEvaluables(
  db: Db | Trx,
  de: { operadores: readonly string[] | "todos" } | { unidades: readonly string[] },
): Promise<EvidenciaConResponsable[]> {
  let consulta = db
    .selectFrom("acceso.evidencias as e")
    .select([
      "e.id",
      "e.operador_id",
      "e.unidad_id",
      "e.condicion",
      "e.estado",
      comoTextoOpcional("e", "vence_el"),
      "e.presentada_en",
      "e.revocada_en",
      "e.responsable",
    ])
    .where("e.estado", "in", ["aceptada", "revocada"]);
  if ("unidades" in de) consulta = consulta.where(sql<boolean>`e.unidad_id = any(${[...de.unidades]}::text[])`);
  else {
    consulta = consulta.where("e.unidad_id", "is", null);
    if (de.operadores !== "todos") {
      consulta = consulta.where(sql<boolean>`e.operador_id = any(${[...de.operadores]}::text[])`);
    }
  }
  const filas = await consulta.execute();
  return filas.map((f) => ({
    id: f.id,
    operadorId: f.operador_id,
    unidadId: f.unidad_id,
    condicion: f.condicion,
    estado: f.estado as "aceptada" | "revocada",
    venceEl: f.vence_el,
    presentadaEn: f.presentada_en,
    revocadaEn: f.revocada_en,
    responsable: f.responsable,
  }));
}

const acreditacionesVigentes = async (db: Db | Trx): Promise<AcreditacionExigida[]> =>
  (
    await db
      .selectFrom("acceso.acreditaciones as a")
      .select(["a.codigo", "a.descripcion", comoTexto("a", "exigible_desde")])
      .where("a.retirada_en", "is", null)
      .orderBy("a.codigo")
      .execute()
  ).map((a) => ({ codigo: a.codigo, descripcion: a.descripcion, exigibleDesde: a.exigible_desde }));

type OperadorFiscalizado = {
  id: string;
  operador_empresa_id: string;
  linea: string;
  alta_confirmada: boolean;
  /** Lo último que se publicó; `null` si todavía no se publicó nada. */
  ultima: { numero: number; apto: boolean; desde: string; faltas: Falta[] } | null;
};

/** Los operadores con su última aptitud publicada, en una sola consulta. */
async function operadoresFiscalizados(db: Db | Trx, id?: string): Promise<OperadorFiscalizado[]> {
  const { rows } = await sql<OperadorFiscalizado>`
    select o.id, o.operador_empresa_id, o.linea, o.alta_confirmada_en is not null as alta_confirmada,
           (select jsonb_build_object('numero', a.numero, 'apto', a.apto, 'desde', a.desde, 'faltas', a.faltas)
              from acceso.aptitudes a where a.operador_id = o.id order by a.numero desc limit 1) as ultima
      from acceso.operadores o
     where ${id === undefined ? sql`true` : sql`o.id = ${id}`}
     order by o.id`.execute(db);
  return rows;
}

const mismasFaltas = (a: readonly Falta[], b: readonly Falta[]) => motivoDe(a) === motivoDe(b);

const cambio = ({ ultima }: OperadorFiscalizado, { apto, faltas }: AptitudEvaluada<unknown>) =>
  ultima === null || ultima.apto !== apto || !mismasFaltas(ultima.faltas, faltas);

/** Lo que hay que tener tomado antes de evaluar y guardar: así dos cambios del mismo operador van uno después del otro. */
export const bloquearOperador = (trx: Trx, id: string) =>
  trx.selectFrom("acceso.operadores").select("id").where("id", "=", id).forUpdate().executeTakeFirstOrThrow();

const evaluar = async (deps: DependenciasDeAcceso, db: Db | Trx, operador: OperadorFiscalizado) =>
  evaluarOperador(
    {
      altaConfirmada: operador.alta_confirmada,
      evidencias: await evidenciasEvaluables(db, { operadores: [operador.id] }),
    },
    await acreditacionesVigentes(db),
    hoy(deps),
  );

/** Lo que llevan las filas que escribe la fiscalización sobre un operador. */
const deEste = (deps: DependenciasDeAcceso, operador: OperadorFiscalizado, actor: string) => ({
  empresa_id: deps.concesion.empresa,
  operador_empresa_id: operador.operador_empresa_id,
  linea: operador.linea,
  operador_id: operador.id,
  conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
  registrado_por: actor,
  registrado_en: ahora(deps),
});

/** Evalúa a un operador ya bloqueado y, si cambió, lo guarda, lo audita y lo publica. */
export async function reevaluarAptitud(
  deps: DependenciasDeAcceso,
  trx: Trx,
  operadorId: string,
  actor: string,
): Promise<{ operador: OperadorFiscalizado; evaluada: AptitudEvaluada<EvidenciaConResponsable> }> {
  const [operador] = await operadoresFiscalizados(trx, operadorId);
  if (!operador) throw noEncontrado("Operador", operadorId);
  const evaluada = await evaluar(deps, trx, operador);
  if (!cambio(operador, evaluada)) return { operador, evaluada };
  const { apto, faltas } = evaluada;
  const { ultima } = operador;
  const desde = ultima && ultima.apto === apto ? iso(ultima.desde) : iso(ahora(deps));
  const comun = deEste(deps, operador, actor);
  const datos: DatosAptitudDeOperador = {
    operadorId,
    empresaId: comun.empresa_id,
    operadorEmpresaId: comun.operador_empresa_id,
    linea: comun.linea,
    apto,
    desde,
    motivo: motivoDe(faltas),
    faltas,
  };
  await trx
    .insertInto("acceso.aptitudes")
    .values({
      ...comun,
      id: nuevoId("apt"),
      numero: (ultima?.numero ?? 0) + 1,
      apto,
      desde,
      faltas: JSON.stringify(faltas),
    })
    .execute();
  await auditar<TablasDeAcceso>(trx, {
    actor,
    accion: apto ? "pasar-a-apto" : "pasar-a-no-apto",
    recurso: `acceso.aptitud/${operadorId}`,
    ...(ultima ? { antes: { apto: ultima.apto, desde: iso(ultima.desde), faltas: ultima.faltas } } : {}),
    despues: datos,
  });
  await publicar(trx, { ...EVENTOS_DE_ACCESO.aptitudDeOperador, datos });
  return { operador, evaluada };
}

export type AptitudDeOperador = {
  operadorId: string;
  operadorEmpresaId: string;
  linea: string;
  apto: boolean;
  desde: string | null;
  faltas: Falta[];
  condiciones: {
    condicion: string;
    nombre: string;
    causa: CausaDeFalta | null;
    porVencer: boolean;
    evidenciaId: string | null;
    venceEl: string | null;
    responsable: string | null;
  }[];
};

/**
 * La aptitud calculada ahora, con cada condición, su evidencia, su vencimiento y su responsable. `desde` es `null` si cambió
 * y la tarea todavía no lo publicó.
 */
export async function leerAptitud(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  operadorId: string,
): Promise<AptitudDeOperador> {
  const [operador] = await operadoresFiscalizados(deps.db, operadorId);
  if (!operador) throw noEncontrado("Operador", operadorId);
  const { operador_empresa_id: empresa, linea, ultima } = operador;
  exigir(usuario, "leer", { tipo: "Operador", id: operadorId, empresa, linea });
  const { apto, faltas, condiciones } = await evaluar(deps, deps.db, operador);
  return {
    operadorId,
    operadorEmpresaId: empresa,
    linea,
    apto,
    desde: ultima?.apto === apto ? iso(ultima.desde) : null,
    faltas,
    condiciones: condiciones.map(({ evidencia, ...condicion }) => ({
      ...condicion,
      evidenciaId: evidencia?.id ?? null,
      venceEl: evidencia?.venceEl ?? null,
      responsable: evidencia?.responsable ?? null,
    })),
  };
}

export const ACTOR_DE_LA_FISCALIZACION = "sistema:acceso.fiscalizacion-de-operadores";

/** Avisa una sola vez cada evidencia vigente a 30 días o menos de vencer. */
async function avisar(
  deps: DependenciasDeAcceso,
  trx: Trx,
  operador: OperadorFiscalizado,
  { condiciones }: AptitudEvaluada<EvidenciaConResponsable>,
) {
  const comun = deEste(deps, operador, ACTOR_DE_LA_FISCALIZACION);
  for (const { condicion, evidencia, porVencer } of condiciones) {
    if (!porVencer || !evidencia?.venceEl) continue;
    const id = nuevoId("avi");
    const nuevo = await trx
      .insertInto("acceso.avisos_de_vencimiento")
      .values({ ...comun, id, evidencia_id: evidencia.id, vence_el: evidencia.venceEl })
      .onConflict((oc) => oc.constraint("un_aviso_por_evidencia").doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!nuevo) continue;
    const datos: DatosCondicionPorVencer = {
      operadorId: operador.id,
      empresaId: comun.empresa_id,
      operadorEmpresaId: comun.operador_empresa_id,
      linea: comun.linea,
      condicion,
      evidenciaId: evidencia.id,
      venceEl: evidencia.venceEl,
    };
    await auditar<TablasDeAcceso>(trx, {
      actor: ACTOR_DE_LA_FISCALIZACION,
      accion: "avisar",
      recurso: `acceso.aviso-de-vencimiento/${id}`,
      despues: datos,
    });
    await publicar(trx, { ...EVENTOS_DE_ACCESO.condicionPorVencer, datos });
  }
}

/**
 * Lo que corre la tarea programada: pasa a «no apto» a quien se le venció algo y avisa lo que está por vencer. Lee a todos
 * los operadores de una vez y abre una transacción solo por cada uno con algo que hacer. Si uno falla, sigue con los demás y
 * al final falla la corrida, para que quede en el log y se reintente; lo que ya se hizo no se repite.
 */
export async function fiscalizarOperadores(
  deps: Pick<DependenciasDeAcceso, "db" | "concesion" | "reloj">,
  senal?: AbortSignal,
): Promise<void> {
  const { db } = deps;
  const operadores = await operadoresFiscalizados(db);
  const acreditaciones = await acreditacionesVigentes(db);
  const evidencias = Map.groupBy(await evidenciasEvaluables(db, { operadores: "todos" }), (e) => e.operadorId);
  const avisadas = new Set(
    (await db.selectFrom("acceso.avisos_de_vencimiento").select("evidencia_id").execute()).map((a) => a.evidencia_id),
  );
  const fallas: unknown[] = [];
  for (const operador of operadores) {
    if (senal?.aborted) break;
    const evaluada = evaluarOperador(
      { altaConfirmada: operador.alta_confirmada, evidencias: evidencias.get(operador.id) ?? [] },
      acreditaciones,
      fechaCivilAR((deps.reloj ?? relojDelSistema).ahora()),
    );
    const falta = evaluada.condiciones.some((c) => c.porVencer && c.evidencia && !avisadas.has(c.evidencia.id));
    if (!cambio(operador, evaluada) && !falta) continue;
    try {
      await enTransaccion(db, async (trx) => {
        await bloquearOperador(trx, operador.id);
        const actual = await reevaluarAptitud(deps, trx, operador.id, ACTOR_DE_LA_FISCALIZACION);
        await avisar(deps, trx, actual.operador, actual.evaluada);
      });
    } catch (error) {
      fallas.push(error);
    }
  }
  if (fallas.length > 0) {
    throw new Error(`No se pudo fiscalizar a ${fallas.length} de ${operadores.length} operadores`, {
      cause: fallas[0],
    });
  }
}

export type Acreditacion = {
  id: string;
  empresaId: string;
  codigo: string;
  descripcion: string;
  exigibleDesde: string;
  retiro: { en: string; por: string; motivo: string } | null;
  conservarHasta: string;
  registradoPor: string;
  registradoEn: string;
};

export type NuevaAcreditacion = { codigo: string; descripcion: string; exigibleDesde: string };

const consultaDeAcreditaciones = (db: Db | Trx) =>
  db
    .selectFrom("acceso.acreditaciones as a")
    .select([
      "a.id",
      "a.empresa_id",
      "a.codigo",
      "a.descripcion",
      comoTexto("a", "exigible_desde"),
      "a.retirada_en",
      "a.retirada_por",
      "a.motivo_del_retiro",
      comoTexto("a", "conservar_hasta"),
      "a.registrado_por",
      "a.registrado_en",
    ]);
type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeAcreditaciones>["executeTakeFirstOrThrow"]>>;

const acreditacionDe = (fila: Fila): Acreditacion => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  codigo: fila.codigo,
  descripcion: fila.descripcion,
  exigibleDesde: fila.exigible_desde,
  retiro:
    fila.retirada_en && fila.retirada_por
      ? { en: iso(fila.retirada_en), por: fila.retirada_por, motivo: fila.motivo_del_retiro ?? "" }
      : null,
  conservarHasta: fila.conservar_hasta,
  registradoPor: fila.registrado_por,
  registradoEn: iso(fila.registrado_en),
});

/** Las acreditaciones que se suman a las seis condiciones. Las ve todo usuario: son lo que se le exige a un operador. */
export async function listarAcreditaciones(deps: DependenciasDeAcceso): Promise<{ acreditaciones: Acreditacion[] }> {
  const filas = await consultaDeAcreditaciones(deps.db).orderBy("a.codigo").execute();
  return { acreditaciones: filas.map(acreditacionDe) };
}

/**
 * Técnico 5.6.4: exige a todos los operadores una acreditación más. Rige desde mañana o después, así el operador la conoce
 * antes de que le falte; ese día la tarea programada pasa a «no apto» a quien no la tenga.
 */
export async function exigirAcreditacion(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  entrada: NuevaAcreditacion,
): Promise<Acreditacion> {
  exigirFiscalizador(deps, usuario);
  const descripcion = entrada.descripcion.trim();
  const errores: ErrorDeCampo[] = [];
  if (Object.hasOwn(CONDICIONES_DEL_OPERADOR, entrada.codigo) || entrada.codigo === "alta-del-operador") {
    errores.push({ campo: "codigo", mensaje: "Ya es una de las condiciones de todo operador" });
  }
  if (descripcion === "") errores.push({ campo: "descripcion", mensaje: "Qué acredita" });
  if (!fechaValida(entrada.exigibleDesde) || entrada.exigibleDesde <= hoy(deps)) {
    errores.push({ campo: "exigibleDesde", mensaje: "AAAA-MM-DD, desde mañana" });
  }
  exigirSinErrores(errores, "La acreditación", "acreditacion-invalida");
  const id = nuevoId("acr");
  const actor = actorDe(usuario);
  try {
    return await enTransaccion(deps.db, async (trx) => {
      await trx
        .insertInto("acceso.acreditaciones")
        .values({
          id,
          empresa_id: usuario.empresa,
          codigo: entrada.codigo,
          descripcion,
          exigible_desde: entrada.exigibleDesde,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
          registrado_por: actor,
          registrado_en: ahora(deps),
        })
        .execute();
      const creada = acreditacionDe(
        await consultaDeAcreditaciones(trx).where("a.id", "=", id).executeTakeFirstOrThrow(),
      );
      await auditar<TablasDeAcceso>(trx, {
        actor,
        accion: "exigir",
        recurso: `acceso.acreditacion/${id}`,
        despues: creada,
      });
      const { empresaId, codigo, exigibleDesde } = creada;
      await publicar(trx, {
        ...EVENTOS_DE_ACCESO.acreditacionExigida,
        datos: { acreditacionId: id, empresaId, codigo, exigibleDesde },
      });
      return creada;
    });
  } catch (error) {
    if (esDuplicado(error)) throw conflicto("Ese código ya se usó: una acreditación retirada tampoco lo libera");
    throw error;
  }
}

/** Deja de exigirla. Quien solo por ella no era apto vuelve a serlo con la próxima corrida de la tarea programada. */
export async function retirarAcreditacion(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  entrada: { motivo: string },
): Promise<Acreditacion> {
  exigirFiscalizador(deps, usuario);
  const motivo = motivoObligatorio(entrada.motivo);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeAcreditaciones(trx).where("a.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado("Acreditación", id);
    if (fila.retirada_en) throw conflicto("La acreditación ya está retirada");
    const actor = actorDe(usuario);
    const retirada_en = ahora(deps);
    await trx
      .updateTable("acceso.acreditaciones")
      .set({ retirada_en, retirada_por: actor, motivo_del_retiro: motivo })
      .where("id", "=", id)
      .execute();
    const antes = acreditacionDe(fila);
    const despues: Acreditacion = { ...antes, retiro: { en: iso(retirada_en), por: actor, motivo } };
    await auditar<TablasDeAcceso>(trx, {
      actor,
      accion: "retirar",
      recurso: `acceso.acreditacion/${id}`,
      antes,
      despues,
    });
    const { empresaId, codigo } = antes;
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.acreditacionRetirada,
      datos: { acreditacionId: id, empresaId, codigo, retiradaEn: iso(retirada_en) },
    });
    return despues;
  });
}

/** Un motivo escrito a mano, sin espacios alrededor; vacío, 422. */
export function motivoObligatorio(texto: string | undefined): string {
  const motivo = (texto ?? "").trim();
  if (motivo === "" || motivo.length > LARGO_MAXIMO_DE_TEXTO) {
    exigirSinErrores([{ campo: "motivo", mensaje: "Por qué" }], "El motivo", "falta-el-motivo");
  }
  return motivo;
}
