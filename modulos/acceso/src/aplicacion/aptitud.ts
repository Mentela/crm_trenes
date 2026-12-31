// Si cada operador es apto (REQ-ACC-020; contrato 7.2.6.1 a 7.2.6.3; técnico 5.6.1 a 5.6.4) y las acreditaciones que se suman
// a las seis condiciones. La aptitud no se escribe a mano: sale de las evidencias que aceptó o revocó el concesionario. Cada
// cambio queda en `acceso.aptitudes`, con desde cuándo y cuándo se detectó, y se publica como `acceso.operador.aptitud`: antes de
// aplicar un cambio, lo que ya había vencido; después, lo que cambió. La tarea programada encuentra lo demás y avisa 30 días antes.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Usuario } from "@crm/identidad";
import { conflicto, noEncontrado, nuevoId } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import { type DatosAptitudDeOperador, type DatosCondicionPorVencer, EVENTOS_DE_ACCESO } from "../contratos.ts";
import type { TablasDeAcceso } from "../db/esquema.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import {
  type AcreditacionExigida,
  type AptitudEvaluada,
  type AptitudRegistrada,
  type CausaDeFalta,
  CONDICIONES_DEL_OPERADOR,
  type EvidenciaEvaluada,
  evaluarOperador,
  type Falta,
  loQueVencio,
  motivoDe,
  siguienteAptitud,
} from "../dominio/fiscalizacion.ts";
import { type ErrorDeCampo, exigirSinErrores, fechaValida, LARGO_MAXIMO_DE_TEXTO } from "../dominio/operadores.ts";
import { actorDe } from "../dominio/separacion.ts";
import {
  ahora,
  comoTexto,
  comoTextoOpcional,
  type Db,
  type DelSistema,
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
  registrado_en: Date;
  /** Lo último que se registró y se publicó; `null` si todavía nada. */
  ultima: AptitudRegistrada | null;
};

type FilaDeOperador = Omit<OperadorFiscalizado, "ultima"> & {
  ultima: (Omit<AptitudRegistrada, "desde" | "detectadaEn"> & { desde: string; detectadaEn: string }) | null;
};

/** Los operadores con su última aptitud registrada, en una sola consulta. */
async function operadoresFiscalizados(db: Db | Trx, id?: string): Promise<OperadorFiscalizado[]> {
  const { rows } = await sql<FilaDeOperador>`
    select o.id, o.operador_empresa_id, o.linea, o.alta_confirmada_en is not null as alta_confirmada, o.registrado_en,
           (select jsonb_build_object('numero', a.numero, 'apto', a.apto, 'desde', a.desde,
                                      'detectadaEn', a.detectada_en, 'faltas', a.faltas)
              from acceso.aptitudes a where a.operador_id = o.id order by a.numero desc limit 1) as ultima
      from acceso.operadores o
     where ${id === undefined ? sql`true` : sql`o.id = ${id}`}
     order by o.id`.execute(db);
  return rows.map(({ ultima, ...operador }) => ({
    ...operador,
    ultima: ultima && { ...ultima, desde: new Date(ultima.desde), detectadaEn: new Date(ultima.detectadaEn) },
  }));
}

/** Lo que hay que tener tomado antes de evaluar y guardar: así dos cambios del mismo operador van uno después del otro. */
export const bloquearOperador = (trx: Trx, id: string) =>
  trx.selectFrom("acceso.operadores").select("id").where("id", "=", id).forUpdate().executeTakeFirstOrThrow();

/** Un operador con todo lo que hace falta para evaluarlo. */
async function porEvaluar(db: Db | Trx, id: string) {
  const [operador] = await operadoresFiscalizados(db, id);
  if (!operador) throw noEncontrado("Operador", id);
  const evidencias = await evidenciasEvaluables(db, { operadores: [id] });
  const acreditaciones = await acreditacionesVigentes(db);
  return { operador, situacion: { altaConfirmada: operador.alta_confirmada, evidencias }, acreditaciones };
}

/** Lo que llevan las filas que escribe la fiscalización sobre un operador. */
const deEste = (deps: DelSistema, operador: OperadorFiscalizado, actor: string) => ({
  empresa_id: deps.concesion.empresa,
  operador_empresa_id: operador.operador_empresa_id,
  linea: operador.linea,
  operador_id: operador.id,
  conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
  registrado_por: actor,
  registrado_en: ahora(deps),
});

const comoDatos = ({ numero, apto, desde, detectadaEn, faltas }: AptitudRegistrada) => ({
  numero,
  apto,
  desde: iso(desde),
  detectadaEn: iso(detectadaEn),
  faltas,
});

/** Guarda, audita y publica un cambio de aptitud de un operador ya bloqueado. */
async function registrarAptitud(
  deps: DelSistema,
  trx: Trx,
  operador: OperadorFiscalizado,
  { anterior, nueva }: { anterior: AptitudRegistrada | null; nueva: AptitudRegistrada },
  actor: string,
) {
  const comun = deEste(deps, operador, actor);
  const { numero, apto, desde, detectadaEn, faltas } = comoDatos(nueva);
  const datos: DatosAptitudDeOperador = {
    operadorId: operador.id,
    empresaId: comun.empresa_id,
    operadorEmpresaId: comun.operador_empresa_id,
    linea: comun.linea,
    numero,
    apto,
    desde,
    detectadaEn,
    motivo: motivoDe(faltas),
    faltas,
  };
  await trx
    .insertInto("acceso.aptitudes")
    .values({
      ...comun,
      id: nuevoId("apt"),
      numero,
      apto,
      desde,
      detectada_en: detectadaEn,
      faltas: JSON.stringify(faltas),
    })
    .execute();
  await auditar<TablasDeAcceso>(trx, {
    actor,
    accion: apto ? "pasar-a-apto" : "pasar-a-no-apto",
    recurso: `acceso.aptitud/${operador.id}`,
    ...(anterior ? { antes: comoDatos(anterior) } : {}),
    despues: datos,
  });
  await publicar(trx, { ...EVENTOS_DE_ACCESO.aptitudDeOperador, datos });
}

/**
 * Registra y publica lo que ya había vencido de un operador bloqueado. Va antes de todo cambio que toque su aptitud: si no, al
 * renovar antes de que corra la tarea se perdería el período en que no fue apto (anexo IV 5.2). Lo detecta el sistema, aunque
 * lo dispare el pedido de una persona.
 */
export async function registrarLoVencido(deps: DelSistema, trx: Trx, operadorId: string): Promise<void> {
  const { operador, situacion, acreditaciones } = await porEvaluar(trx, operadorId);
  let anterior = operador.ultima;
  for (const nueva of loQueVencio(anterior, situacion, acreditaciones, ahora(deps))) {
    await registrarAptitud(deps, trx, operador, { anterior, nueva }, ACTOR_DE_LA_FISCALIZACION);
    anterior = nueva;
  }
}

/**
 * Lo mismo para varios operadores: los bloquea todos, en orden, antes de auditar nada. Si tomara uno después de auditar,
 * esperaría a quien ya lo tiene y espera la cabeza de la auditoría.
 */
export async function registrarLoVencidoDe(
  deps: DelSistema,
  trx: Trx,
  de: { operadorEmpresaId: string } | "todos",
): Promise<string[]> {
  let consulta = trx.selectFrom("acceso.operadores").select("id").orderBy("id").forUpdate();
  if (de !== "todos") consulta = consulta.where("operador_empresa_id", "=", de.operadorEmpresaId);
  const ids = (await consulta.execute()).map((o) => o.id);
  for (const id of ids) await registrarLoVencido(deps, trx, id);
  return ids;
}

/** Evalúa a un operador ya bloqueado, con lo vencido ya registrado, y, si cambió, lo guarda, lo audita y lo publica. */
export async function reevaluarAptitud(
  deps: DelSistema,
  trx: Trx,
  operadorId: string,
  actor: string,
): Promise<{ operador: OperadorFiscalizado; evaluada: AptitudEvaluada<EvidenciaConResponsable> }> {
  const { operador, situacion, acreditaciones } = await porEvaluar(trx, operadorId);
  const evaluada = evaluarOperador(situacion, acreditaciones, hoy(deps));
  const { ultima: anterior } = operador;
  // El que nunca fue apto no lo es desde que se registró.
  const instante = anterior || evaluada.apto ? ahora(deps) : operador.registrado_en;
  const nueva = siguienteAptitud(anterior, evaluada, instante, ahora(deps));
  if (nueva) await registrarAptitud(deps, trx, operador, { anterior, nueva }, actor);
  return { operador, evaluada };
}

/**
 * Lo mismo después de un cambio que no es de una evidencia (el alta confirmada, una acreditación retirada). Si todavía no se
 * registró nada del operador, lo hace la tarea programada: para quien recibe los eventos, sin ninguno no es apto.
 */
export async function reevaluarSiYaSeRegistro(deps: DelSistema, trx: Trx, id: string, actor: string) {
  const [operador] = await operadoresFiscalizados(trx, id);
  if (operador?.ultima) await reevaluarAptitud(deps, trx, id, actor);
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
 * La aptitud calculada ahora, con la fecha de hoy, haya corrido o no la tarea, y con cada condición, su evidencia, su
 * vencimiento y su responsable. `desde` es el que registraría la tarea; `null`, si todavía no se registró nada del operador.
 */
export async function leerAptitud(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  operadorId: string,
): Promise<AptitudDeOperador> {
  const { operador, situacion, acreditaciones } = await porEvaluar(deps.db, operadorId);
  const { operador_empresa_id: empresa, linea, ultima } = operador;
  exigir(usuario, "leer", { tipo: "Operador", id: operadorId, empresa, linea });
  const { apto, faltas, condiciones } = evaluarOperador(situacion, acreditaciones, hoy(deps));
  const vigente = loQueVencio(ultima, situacion, acreditaciones, ahora(deps)).at(-1) ?? ultima;
  return {
    operadorId,
    operadorEmpresaId: empresa,
    linea,
    apto,
    desde: vigente?.apto === apto ? iso(vigente.desde) : null,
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
  deps: DelSistema,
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
  deps: DelSistema & Pick<DependenciasDeAcceso, "db">,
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
    const instante = ahora(deps);
    const evaluada = evaluarOperador(
      { altaConfirmada: operador.alta_confirmada, evidencias: evidencias.get(operador.id) ?? [] },
      acreditaciones,
      fechaCivilAR(instante),
    );
    const falta = evaluada.condiciones.some((c) => c.porVencer && c.evidencia && !avisadas.has(c.evidencia.id));
    if (!siguienteAptitud(operador.ultima, evaluada, instante, instante) && !falta) continue;
    try {
      await enTransaccion(db, async (trx) => {
        await bloquearOperador(trx, operador.id);
        await registrarLoVencido(deps, trx, operador.id);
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
 * antes de que le falte; desde ese día no es apto quien no la tenga. No cambia nada de lo que ya venció, así que no hace falta
 * registrarlo antes.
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

/** Deja de exigirla. Quien solo por ella no era apto vuelve a serlo en el acto, y queda registrado desde cuándo no lo fue. */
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
    const operadores = await registrarLoVencidoDe(deps, trx, "todos");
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
    for (const operador of operadores) await reevaluarSiYaSeRegistro(deps, trx, operador, actor);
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
