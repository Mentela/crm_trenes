// Casos de uso de la decisión del sistema de tráfico de cada línea y su comunicación a la AC (REQ-TRA-002; contrato
// 5.2.1 inc. 7, 5.2.2 inc. 2 y 7.7.2; PBCG 3.2.11). Toda escritura va en una transacción que también audita y publica
// el evento (outbox). Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario autenticado y
// exige su alcance sobre la línea; la lectura, la edición y la comunicación cargan la decisión y llaman `exigir` antes
// de tocarla; los listados filtran el alcance en SQL.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Recurso, type Usuario } from "@crm/identidad";
import { conflicto, noEncontrado, nuevoId, relojDelSistema } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import { type DatosDecisionDelSistema, type DatosSistemaComunicado, EVENTOS_DE_TRAFICO } from "../contratos.ts";
import type { TablasDeTrafico } from "../db/esquema.ts";
import type { DecisionDeSistema } from "../dominio/catalogos.ts";
import { type Constancia, validarConstancia } from "../dominio/constancia.ts";
import {
  type Comunicado,
  comunicadaVigenteEl,
  type DatosDeComunicacion,
  type DatosDeDecision,
  erroresDeComunicacion,
  erroresDeDecision,
  exigirSinErrores,
} from "../dominio/decision.ts";
import { type EstadoDeHito, estadoDeLosHitos } from "../dominio/reloj.ts";
import {
  actorDe,
  alcanceDeLectura,
  camposCambiados,
  condicionDeLinea,
  conflictoSiDuplicado,
  type Db,
  type DependenciasDeTrafico,
  exigirConcesionario,
  limiteDeListado,
  type Trx,
  versionCambiada,
} from "./comun.ts";

/** Lo que se pide al registrar la transición de una línea; la decisión puede llegar después, con una edición. */
export type NuevaDecision = Pick<DatosDeDecision, "linea" | "firmaDelContrato" | "tomaDePosesion"> &
  Partial<Pick<DatosDeDecision, "decision" | "decididaEl" | "sistema" | "fundamento">>;

/** Lo que se puede cambiar de una decisión, con la versión que se editó. La empresa no cambia nunca. */
export type CambiosDeDecision = Partial<DatosDeDecision> & { version: number };

/** Una comunicación a la AC: la nota con su referencia, su constancia y la versión de la decisión que se comunica. */
export type NuevaComunicacion = DatosDeComunicacion & { version: number; constancia: Constancia };

export type Comunicacion = Comunicado & {
  id: string;
  comunicadaEl: string;
  referencia: string;
  /** Referencia exacta en el almacén y huella SHA-256 (REQ-PLA-008). */
  constancia: { clave: string; version: string; huella: string; tipo: string; tamano: number };
  registradaPor: string;
  registradaEn: string;
};

type Registro = { id: string; empresaId: string; version: number };

type Seguimiento = {
  /** La AC conoce la decisión y el sistema actuales (contrato 5.2.2 inc. 2). */
  comunicacionVigente: boolean;
  /** Estado del reloj en el día 120 y en la TdP. */
  hitos: EstadoDeHito[];
};

export type ResumenDeDecision = DatosDeDecision & Registro & Seguimiento & { cantidadDeComunicaciones: number };

export type Decision = DatosDeDecision &
  Registro &
  Seguimiento & {
    registradoPor: string;
    registradoEn: string;
    actualizadoEn: string;
    comunicaciones: Comunicacion[];
  };

const TIPO = "Decisión del sistema de tráfico";
const recurso = (id: string) => `trafico.decision-de-sistema/${id}`;

const EXTENSIONES: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };

const comoTexto = <C extends string>(columna: C) => sql<string>`${sql.ref(`d.${columna}`)}::text`.as(columna);

function consultaDeDecisiones(db: Db | Trx) {
  return db
    .selectFrom("trafico.decisiones_de_sistema as d")
    .select([
      "d.id",
      "d.empresa_id",
      "d.linea",
      comoTexto("firma_del_contrato"),
      comoTexto("toma_de_posesion"),
      "d.decision",
      comoTexto("decidida_el"),
      "d.sistema",
      "d.fundamento",
      "d.version",
      "d.registrado_por",
      "d.registrado_en",
      "d.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeDecisiones>["executeTakeFirstOrThrow"]>>;

const datosDe = (fila: Fila): DatosDeDecision => ({
  linea: fila.linea,
  firmaDelContrato: fila.firma_del_contrato,
  tomaDePosesion: fila.toma_de_posesion,
  decision: fila.decision,
  // `null::text` también llega como null.
  decididaEl: fila.decidida_el ?? null,
  sistema: fila.sistema,
  fundamento: fila.fundamento,
});

const registroDe = (fila: Fila): Registro => ({ id: fila.id, empresaId: fila.empresa_id, version: fila.version });

/** La decisión es de la línea entera: el recurso no tiene ramal. */
const alcanceDe = (fila: Pick<Fila, "id" | "empresa_id" | "linea">): Recurso => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.empresa_id,
  linea: fila.linea,
});

const hoy = (deps: DependenciasDeTrafico) => (deps.reloj ?? relojDelSistema).ahora();

/** Comunicaciones de las decisiones pedidas, en el orden en que se presentaron. */
async function comunicacionesDe(db: Db | Trx, decisiones: readonly string[]): Promise<Map<string, Comunicacion[]>> {
  const porDecision = new Map<string, Comunicacion[]>(decisiones.map((id) => [id, []]));
  if (decisiones.length === 0) return porDecision;
  const filas = await db
    .selectFrom("trafico.comunicaciones_de_sistema as c")
    .select([
      "c.id",
      "c.decision_id",
      "c.decision",
      "c.sistema",
      sql<string>`c.comunicada_el::text`.as("comunicada_el"),
      "c.referencia",
      "c.clave",
      "c.version_archivo",
      "c.huella",
      "c.tipo",
      "c.tamano",
      "c.registrada_por",
      "c.registrada_en",
    ])
    .where("c.decision_id", "in", decisiones)
    .orderBy("c.comunicada_el")
    .orderBy("c.registrada_en")
    .orderBy("c.id")
    .execute();
  for (const c of filas) {
    porDecision.get(c.decision_id)?.push({
      id: c.id,
      decision: c.decision,
      sistema: c.sistema,
      comunicadaEl: c.comunicada_el,
      referencia: c.referencia,
      constancia: { clave: c.clave, version: c.version_archivo, huella: c.huella, tipo: c.tipo, tamano: c.tamano },
      registradaPor: c.registrada_por,
      registradaEn: new Date(c.registrada_en).toISOString(),
    });
  }
  return porDecision;
}

function seguimiento(datos: DatosDeDecision, comunicaciones: readonly Comunicacion[], ahora: Date): Seguimiento {
  const vigenteEl = comunicadaVigenteEl(datos, comunicaciones);
  return { comunicacionVigente: vigenteEl !== null, hitos: estadoDeLosHitos(datos, vigenteEl, ahora) };
}

async function armar(deps: DependenciasDeTrafico, db: Db | Trx, fila: Fila): Promise<Decision> {
  const datos = datosDe(fila);
  const comunicaciones = (await comunicacionesDe(db, [fila.id])).get(fila.id) ?? [];
  return {
    ...registroDe(fila),
    ...datos,
    registradoPor: fila.registrado_por,
    registradoEn: new Date(fila.registrado_en).toISOString(),
    actualizadoEn: new Date(fila.actualizado_en).toISOString(),
    ...seguimiento(datos, comunicaciones, hoy(deps)),
    comunicaciones,
  };
}

const publicado = (decision: Decision): DatosDecisionDelSistema => ({
  decisionId: decision.id,
  empresaId: decision.empresaId,
  linea: decision.linea,
  firmaDelContrato: decision.firmaDelContrato,
  tomaDePosesion: decision.tomaDePosesion,
  decision: decision.decision,
  decididaEl: decision.decididaEl,
  sistema: decision.sistema,
  fundamento: decision.fundamento,
  comunicacionVigente: decision.comunicacionVigente,
});

/** Para la auditoría: la decisión sin lo que depende de la hora en que se lee (los hitos). */
const auditable = ({ hitos: _, ...decision }: Decision) => decision;

/** Un texto opcional sin espacios de más; vacío cuenta como ausente. */
const textoOpcional = (texto: string | null | undefined) => (texto?.trim() ? texto.trim() : null);

const normalizar = (datos: DatosDeDecision): DatosDeDecision => ({
  ...datos,
  sistema: textoOpcional(datos.sistema),
  fundamento: textoOpcional(datos.fundamento),
});

const UNA_POR_LINEA = "La línea ya tiene su decisión del sistema de tráfico: editala";
const LINEA_COMUNICADA =
  "La decisión ya se comunicó a la AC por su línea: no se mueve a otra (la constancia es de la línea que la presentó)";

/** Fecha de la nota más reciente ya registrada para la decisión, o `null` si nunca se comunicó. */
async function ultimaComunicadaEl(db: Db | Trx, decisionId: string): Promise<string | null> {
  const fila = await db
    .selectFrom("trafico.comunicaciones_de_sistema")
    .select(sql<string | null>`max(comunicada_el)::text`.as("ultima"))
    .where("decision_id", "=", decisionId)
    .executeTakeFirst();
  return fila?.ultima ?? null;
}

function validarComunicacion(
  deps: DependenciasDeTrafico,
  decision: DatosDeDecision,
  datos: DatosDeComunicacion,
  ultima: string | null,
) {
  exigirSinErrores(
    erroresDeComunicacion(decision, datos, fechaCivilAR(hoy(deps)), ultima),
    "La comunicación a la AC",
    "comunicacion-invalida",
  );
}

/**
 * Quién puede dar de alta la transición de una línea, antes de mirar el resto del cuerpo: la empresa es la del
 * usuario, nunca la del cuerpo; la línea tiene que estar en su alcance (404 si no) y el usuario tiene que ser el
 * concesionario (403). La ruta lo llama antes de validar el esquema (`preValidation`), así quien no puede registrar no
 * se entera de qué datos se aceptan (OWASP API Security Top 10 2023, API5: autorización antes que la entrada).
 */
export function exigirPermisoDeAlta(usuario: Usuario, linea: unknown): void {
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", { tipo: TIPO, empresa, ...(typeof linea === "string" ? { linea } : {}) });
  exigirConcesionario(usuario, empresa);
}

/** Alta de la transición de una línea, con su decisión si ya la tomó (REQ-TRA-002). */
export async function registrarDecision(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  entrada: NuevaDecision,
): Promise<Decision> {
  exigirPermisoDeAlta(usuario, entrada.linea);
  const datos = normalizar({
    linea: entrada.linea,
    firmaDelContrato: entrada.firmaDelContrato,
    tomaDePosesion: entrada.tomaDePosesion,
    decision: entrada.decision ?? null,
    decididaEl: entrada.decididaEl ?? null,
    sistema: entrada.sistema ?? null,
    fundamento: entrada.fundamento ?? null,
  });
  exigirSinErrores(erroresDeDecision(datos));
  const empresa = usuario.empresa;
  const id = nuevoId("dst");

  return enTransaccion(deps.db, async (trx) => {
    await conflictoSiDuplicado(
      trx
        .insertInto("trafico.decisiones_de_sistema")
        .values({
          id,
          empresa_id: empresa,
          linea: datos.linea,
          firma_del_contrato: datos.firmaDelContrato,
          toma_de_posesion: datos.tomaDePosesion,
          decision: datos.decision,
          decidida_el: datos.decididaEl,
          sistema: datos.sistema,
          fundamento: datos.fundamento,
          registrado_por: actorDe(usuario),
        })
        .execute(),
      UNA_POR_LINEA,
    );
    const decision = await armar(
      deps,
      trx,
      await consultaDeDecisiones(trx).where("d.id", "=", id).executeTakeFirstOrThrow(),
    );
    await auditar<TablasDeTrafico>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: auditable(decision),
    });
    await publicar(trx, { ...EVENTOS_DE_TRAFICO.decisionDelSistemaRegistrada, datos: publicado(decision) });
    return decision;
  });
}

/** Una decisión por id, si el usuario la puede ver; si no existe o es de otro alcance, 404. */
export async function leerDecision(deps: DependenciasDeTrafico, usuario: Usuario, id: string): Promise<Decision> {
  const fila = await consultaDeDecisiones(deps.db).where("d.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return armar(deps, deps.db, fila);
}

export type FiltroDeDecisiones = { linea?: string; despuesDe?: string; limite?: number };

/** Decisiones que el usuario puede ver, filtradas por su alcance en la consulta, por id y de a páginas. */
export async function listarDecisiones(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  filtro: FiltroDeDecisiones = {},
): Promise<{ decisiones: ResumenDeDecision[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeDecisiones(deps.db)
    .where(condicionDeLinea(alcance, "d"))
    .orderBy("d.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("d.linea", "=", filtro.linea);
  if (filtro.despuesDe) consulta = consulta.where("d.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const comunicaciones = await comunicacionesDe(
    deps.db,
    pagina.map((f) => f.id),
  );
  const ahora = hoy(deps);
  return {
    decisiones: pagina.map((fila) => {
      const datos = datosDe(fila);
      const deLaDecision = comunicaciones.get(fila.id) ?? [];
      return {
        ...registroDe(fila),
        ...datos,
        ...seguimiento(datos, deLaDecision, ahora),
        cantidadDeComunicaciones: deLaDecision.length,
      };
    }),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Edición de una decisión: la toma, la cambia o corrige las fechas de la transición. La empresa no cambia nunca; si
 * cambia la línea, el usuario también tiene que poder escribir en la línea nueva, y no se mueve una decisión ya
 * comunicada a la AC (409). Con una versión vieja, 409.
 */
export async function editarDecision(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeDecision,
): Promise<Decision> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeDecisiones(trx).where("d.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    exigirConcesionario(usuario, fila.empresa_id);
    if (cambios.version !== fila.version) throw versionCambiada();

    const antes = datosDe(fila);
    const { version: _, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const despues = normalizar({ ...antes, ...definidos });
    exigirSinErrores(erroresDeDecision(despues));
    const cambiados = camposCambiados(antes, despues);
    if (cambiados.length === 0) return armar(deps, trx, fila);

    const anterior = await armar(deps, trx, fila);
    if (despues.linea !== antes.linea) {
      exigir(usuario, "escribir", alcanceDe({ id, empresa_id: fila.empresa_id, linea: despues.linea }));
      // La constancia de la comunicación a la AC es de la línea que la presentó (contrato 5.2.2 inc. 2; técnico
      // 9.2.5): desde la primera comunicación, la línea de la decisión no cambia.
      if (anterior.comunicaciones.length > 0) throw conflicto(LINEA_COMUNICADA);
    }
    await conflictoSiDuplicado(
      trx
        .updateTable("trafico.decisiones_de_sistema")
        .set({
          linea: despues.linea,
          firma_del_contrato: despues.firmaDelContrato,
          toma_de_posesion: despues.tomaDePosesion,
          decision: despues.decision,
          decidida_el: despues.decididaEl,
          sistema: despues.sistema,
          fundamento: despues.fundamento,
          version: sql<number>`version + 1`,
          actualizado_en: sql<Date>`now()`,
        })
        .where("id", "=", id)
        .execute(),
      UNA_POR_LINEA,
    );
    const decision = await armar(
      deps,
      trx,
      await consultaDeDecisiones(trx).where("d.id", "=", id).executeTakeFirstOrThrow(),
    );
    await auditar<TablasDeTrafico>(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: auditable(decision),
    });
    await publicar(trx, {
      ...EVENTOS_DE_TRAFICO.decisionDelSistemaActualizada,
      datos: { ...publicado(decision), cambios: cambiados, version: decision.version },
    });
    return decision;
  });
}

/**
 * Comunicación a la AC del sistema que rige desde la TdP (contrato 5.2.2 inc. 2), con su constancia. La constancia
 * se sube al almacén con bloqueo de objetos antes de abrir la transacción (nada de llamadas a terceros adentro): si la
 * transacción falla, queda sin registro que la nombre, pero nunca se pisa. Se comunica la versión de la decisión que
 * vio la persona: si cambió mientras tanto, 409.
 */
export async function registrarComunicacion(
  deps: DependenciasDeTrafico,
  usuario: Usuario,
  id: string,
  entrada: NuevaComunicacion,
): Promise<Decision> {
  const fila = await consultaDeDecisiones(deps.db).where("d.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "escribir", alcanceDe(fila));
  exigirConcesionario(usuario, fila.empresa_id);
  if (entrada.version !== fila.version) throw versionCambiada();
  const datos: DatosDeComunicacion = { comunicadaEl: entrada.comunicadaEl, referencia: entrada.referencia.trim() };
  // Antes de subir la constancia, para no dejar en el almacén una que no se va a registrar.
  validarComunicacion(deps, datosDe(fila), datos, await ultimaComunicadaEl(deps.db, id));
  validarConstancia(entrada.constancia);

  const comunicacionId = nuevoId("cst");
  const guardada = await deps.almacen.subir({
    clave: `trafico/comunicaciones/${id}/${comunicacionId}.${EXTENSIONES[entrada.constancia.tipo] ?? "bin"}`,
    tipo: entrada.constancia.tipo,
    contenido: entrada.constancia.contenido,
  });

  return enTransaccion(deps.db, async (trx) => {
    const actual = await consultaDeDecisiones(trx).where("d.id", "=", id).forUpdate().executeTakeFirst();
    if (!actual) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(actual));
    exigirConcesionario(usuario, actual.empresa_id);
    if (actual.version !== entrada.version) throw versionCambiada();
    // Con la decisión bloqueada: otra comunicación pudo registrarse mientras se subía la constancia.
    validarComunicacion(deps, datosDe(actual), datos, await ultimaComunicadaEl(trx, id));
    const comunicado = { decision: actual.decision as DecisionDeSistema, sistema: actual.sistema };

    await trx
      .insertInto("trafico.comunicaciones_de_sistema")
      .values({
        id: comunicacionId,
        empresa_id: actual.empresa_id,
        decision_id: id,
        decision: comunicado.decision,
        sistema: comunicado.sistema,
        comunicada_el: datos.comunicadaEl,
        referencia: datos.referencia,
        clave: guardada.clave,
        version_archivo: guardada.version,
        huella: guardada.huella,
        tipo: guardada.tipo,
        tamano: guardada.tamano,
        registrada_por: actorDe(usuario),
      })
      .execute();
    const decision = await armar(deps, trx, actual);
    const comunicacion = decision.comunicaciones.find((c) => c.id === comunicacionId);
    await auditar<TablasDeTrafico>(trx, {
      actor: actorDe(usuario),
      accion: "comunicar",
      recurso: recurso(id),
      despues: { comunicacion },
    });
    const evento: DatosSistemaComunicado = {
      comunicacionId,
      decisionId: id,
      empresaId: actual.empresa_id,
      linea: actual.linea,
      ...comunicado,
      comunicadaEl: datos.comunicadaEl,
      referencia: datos.referencia,
      huella: guardada.huella,
    };
    await publicar(trx, { ...EVENTOS_DE_TRAFICO.sistemaComunicadoALaAc, datos: evento });
    return decision;
  });
}
