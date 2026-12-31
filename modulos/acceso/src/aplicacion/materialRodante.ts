// Material rodante de los operadores (REQ-ACC-021; técnico 5.4.3.1, 5.6.3 inc. 4 y 6, y 27.8.2): el registro de cada unidad
// con su tara, sus mediciones de rueda, el diámetro mínimo de cada tipo, la compatibilidad que informa STC y si una formación
// se puede declarar apta. Lo escribe solo el concesionario; el operador adjunta las evidencias (`evidencias.ts`).
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { type Evento, publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { conflicto, noEncontrado, nuevoId } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import { type DatosUnidad, EVENTOS_DE_ACCESO } from "../contratos.ts";
import type { TablasDeAcceso } from "../db/esquema.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import {
  ADELANTO_TOLERADO_MS,
  type CondicionDeLaUnidad,
  errorDeDiametro,
  errorDeIdentificacion,
  errorDeTara,
  evaluarUnidad,
  type FaltaDeLaUnidad,
  formacionApta,
  leerCompatibilidadDeStc,
  normalizarIdentificacion,
  type TipoDeUnidad,
} from "../dominio/materialRodante.ts";
import { exigirSinErrores, fechaValida, LARGO_MAXIMO_DE_TEXTO } from "../dominio/operadores.ts";
import { actorDe } from "../dominio/separacion.ts";
import { evidenciasEvaluables, registrarLoVencidoDe } from "./aptitud.ts";
import {
  ahora,
  alcanceDeLectura,
  comoTexto,
  condicionDeAlcance,
  type Db,
  type DelSistema,
  type DependenciasDeAcceso,
  esDuplicado,
  exigirFiscalizador,
  hoy,
  iso,
  limiteDeListado,
  type Trx,
} from "./comun.ts";

export type Unidad = {
  id: string;
  empresaId: string;
  operadorId: string;
  operadorEmpresaId: string;
  linea: string;
  identificacion: string;
  tipo: TipoDeUnidad;
  taraKg: number;
  conservarHasta: string;
  version: number;
  registradoPor: string;
  registradoEn: string;
};

export type UnidadConSituacion = Unidad & {
  condiciones: { condicion: CondicionDeLaUnidad; evidenciaId: string | null; venceEl: string | null }[];
  /** La última que informó STC; `null`, todavía ninguna: vale la que aceptó el concesionario. */
  compatibilidadDeStc: { compatible: boolean; identificador: string; version: string; verificadaEn: string } | null;
  rueda: { diametroMm: number; medidaEl: string } | null;
  minimoMm: number | null;
  habilitada: boolean;
  faltas: FaltaDeLaUnidad[];
};

const TIPO = "Unidad";
const recurso = (id: string) => `acceso.unidad/${id}`;

/** Más adelantada de lo que se le tolera al reloj de STC: no se sabe cuándo se verificó, solo que fue antes de recibirla. */
const ES_FUTURA = sql<boolean>`(s.verificada_en > s.registrado_en + ${ADELANTO_TOLERADO_MS}::int * interval '1 millisecond')`;
/** Su lugar por el reloj de STC: la fecha de la verificación, o la de recepción si es futura. */
const ORDEN = sql<Date>`case when ${ES_FUTURA} then s.registrado_en else s.verificada_en end`;
/** De cuándo es por nuestro reloj, nunca después de recibida. Con este instante se compara una revocación. */
const DE_CUANDO_ES = sql<Date>`least(s.verificada_en, s.registrado_en)`;

/**
 * Un «compatible» vale solo si es posterior a TODOS los incompatibles de su locomotora por los dos relojes, y si es futuro,
 * también por la fecha que declara. En un empate, o si las cuentas no coinciden, gana el incompatible: ante la duda, no es apta.
 */
const LE_GANA_A_TODO_INCOMPATIBLE = sql<boolean>`(
  ${ORDEN} > incompatibles.orden and ${DE_CUANDO_ES} > incompatibles.en
  and (not ${ES_FUTURA} or s.verificada_en > incompatibles.declarada))`;

/** Además, uno futuro deja de valer con la primera verificación que llega después de él: no vuelve cuando llega su fecha. */
const NO_ES_UNA_FUTURA_REEMPLAZADA = sql<boolean>`(
  not ${ES_FUTURA}
  or not exists (
    select 1 from acceso.compatibilidades_de_stc p
     where p.operador_empresa_id = s.operador_empresa_id and p.locomotora = s.locomotora and p.secuencia > s.secuencia))`;

/**
 * Cada unidad con su última medición, el mínimo que rige para su tipo y lo último que dijo STC: una sola consulta, la única
 * que decide qué verificación vale, para la unidad, el listado, la formación y la revocación del equipo.
 *
 * De STC sale el último «compatible» que vale; si no hay ninguno, el último «incompatible», que cuenta en el acto aunque su
 * fecha sea futura. Recibir otro incompatible nunca vuelve apta a una unidad. La tabla de casos: `../http/ordenDeStc.test.ts`.
 */
const consultaDeUnidades = (db: Db | Trx, ahora: Date) =>
  db
    .selectFrom("acceso.unidades as u")
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom("acceso.mediciones_de_rueda as m")
          .select(["m.diametro_mm", comoTexto("m", "medida_el")])
          .whereRef("m.unidad_id", "=", "u.id")
          .orderBy("m.medida_el", "desc")
          .orderBy("m.secuencia", "desc")
          .limit(1)
          .as("rueda"),
      (join) => join.onTrue(),
    )
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom("acceso.diametros_minimos as d")
          .select("d.minimo_mm")
          .whereRef("d.tipo", "=", "u.tipo")
          .where("d.rige_desde", "<=", sql<Date>`${fechaCivilAR(ahora)}::date`)
          .orderBy("d.rige_desde", "desc")
          .orderBy("d.secuencia", "desc")
          .limit(1)
          .as("minimo"),
      (join) => join.onTrue(),
    )
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom("acceso.compatibilidades_de_stc as s")
          .select([
            sql<Date>`coalesce(max(${ORDEN}), '-infinity')`.as("orden"),
            sql<Date>`coalesce(max(${DE_CUANDO_ES}), '-infinity')`.as("en"),
            sql<Date>`coalesce(max(s.verificada_en), '-infinity')`.as("declarada"),
          ])
          .whereRef("s.operador_empresa_id", "=", "u.operador_empresa_id")
          .whereRef("s.locomotora", "=", "u.identificacion")
          .where("s.compatible", "=", false)
          .as("incompatibles"),
      (join) => join.onTrue(),
    )
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom("acceso.compatibilidades_de_stc as s")
          .select(["s.compatible", "s.identificador", "s.version_de_la_terminal", "s.verificada_en"])
          .select(DE_CUANDO_ES.as("en"))
          .whereRef("s.operador_empresa_id", "=", "u.operador_empresa_id")
          .whereRef("s.locomotora", "=", "u.identificacion")
          .where((e) =>
            e.or([
              e("s.compatible", "=", false),
              e.and([
                e("s.verificada_en", "<=", new Date(ahora.getTime() + ADELANTO_TOLERADO_MS)),
                LE_GANA_A_TODO_INCOMPATIBLE,
                NO_ES_UNA_FUTURA_REEMPLAZADA,
              ]),
            ]),
          )
          .orderBy("s.compatible", "desc")
          .orderBy(DE_CUANDO_ES, "desc")
          .orderBy("s.secuencia", "desc")
          .limit(1)
          .as("stc"),
      (join) => join.onTrue(),
    )
    .select([
      "u.id",
      "u.empresa_id",
      "u.operador_id",
      "u.operador_empresa_id",
      "u.linea",
      "u.identificacion",
      "u.tipo",
      "u.tara_kg",
      comoTexto("u", "conservar_hasta"),
      "u.version",
      "u.registrado_por",
      "u.registrado_en",
      "rueda.diametro_mm",
      "rueda.medida_el",
      "minimo.minimo_mm",
      "stc.compatible",
      "stc.identificador",
      "stc.version_de_la_terminal",
      "stc.verificada_en",
      "stc.en",
    ]);
type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeUnidades>["executeTakeFirstOrThrow"]>>;

const unidadDe = (fila: Fila): Unidad => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  operadorId: fila.operador_id,
  operadorEmpresaId: fila.operador_empresa_id,
  linea: fila.linea,
  identificacion: fila.identificacion,
  tipo: fila.tipo,
  taraKg: fila.tara_kg,
  conservarHasta: fila.conservar_hasta,
  version: fila.version,
  registradoPor: fila.registrado_por,
  registradoEn: iso(fila.registrado_en),
});

/** Cada unidad con lo que le falta. Las evidencias de todas salen de una sola consulta. */
async function conSituacion(db: Db | Trx, filas: readonly Fila[], hoy: string): Promise<UnidadConSituacion[]> {
  const evidencias = Map.groupBy(
    await evidenciasEvaluables(db, { unidades: filas.map((f) => f.id) }),
    (e) => e.unidadId ?? "",
  );
  return filas.map((fila) => {
    const rueda =
      fila.diametro_mm === null || fila.medida_el === null
        ? null
        : { diametroMm: Number(fila.diametro_mm), medidaEl: fila.medida_el };
    const minimoMm = fila.minimo_mm === null ? null : Number(fila.minimo_mm);
    const { faltas, condiciones } = evaluarUnidad(
      {
        evidencias: evidencias.get(fila.id) ?? [],
        stc: fila.compatible === null || !fila.en ? null : { compatible: fila.compatible, en: fila.en },
        diametroMm: rueda?.diametroMm ?? null,
        minimoMm,
      },
      hoy,
    );
    return {
      ...unidadDe(fila),
      condiciones: (Object.keys(condiciones) as CondicionDeLaUnidad[]).map((condicion) => ({
        condicion,
        evidenciaId: condiciones[condicion].evidencia?.id ?? null,
        venceEl: condiciones[condicion].evidencia?.venceEl ?? null,
      })),
      compatibilidadDeStc:
        fila.compatible === null || !fila.verificada_en
          ? null
          : {
              compatible: fila.compatible,
              identificador: fila.identificador ?? "",
              version: fila.version_de_la_terminal ?? "",
              verificadaEn: iso(fila.verificada_en),
            },
      rueda,
      minimoMm,
      habilitada: faltas.length === 0,
      faltas,
    };
  });
}

const alcanceDe = (fila: { id: string; operador_empresa_id: string; linea: string }) => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.operador_empresa_id,
  linea: fila.linea,
});

const publicada = (u: Unidad): DatosUnidad => ({
  unidadId: u.id,
  empresaId: u.empresaId,
  operadorEmpresaId: u.operadorEmpresaId,
  linea: u.linea,
  operadorId: u.operadorId,
  identificacion: u.identificacion,
  tipo: u.tipo,
  taraKg: u.taraKg,
});

async function unidadPorId(deps: DependenciasDeAcceso, db: Db | Trx, id: string): Promise<UnidadConSituacion> {
  const fila = await consultaDeUnidades(db, ahora(deps)).where("u.id", "=", id).executeTakeFirstOrThrow();
  const [unidad] = await conSituacion(db, [fila], hoy(deps));
  return unidad as UnidadConSituacion;
}

const operadorPorId = async (db: Db, id: string) => {
  const operador = await db
    .selectFrom("acceso.operadores")
    .select(["id", "operador_empresa_id", "linea"])
    .where("id", "=", id)
    .executeTakeFirst();
  if (!operador) throw noEncontrado("Operador", id);
  return { ...operador, alcance: { ...alcanceDe(operador), tipo: "Operador" } };
};

export type NuevaUnidad = { operadorId: string; identificacion: string; tipo: TipoDeUnidad; taraKg: number };

/** Registra una unidad de un operador. Queda sin habilitar hasta que se acepten sus evidencias y se mida su rueda. */
export async function registrarUnidad(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  entrada: NuevaUnidad,
): Promise<UnidadConSituacion> {
  const operador = await operadorPorId(deps.db, entrada.operadorId);
  exigirFiscalizador(deps, usuario, operador.alcance);
  const identificacion = normalizarIdentificacion(entrada.identificacion);
  exigirSinErrores(
    [...errorDeIdentificacion(identificacion), ...errorDeTara(entrada.taraKg)],
    "La unidad",
    "unidad-invalida",
  );
  const id = nuevoId("uni");
  const actor = actorDe(usuario);
  try {
    return await enTransaccion(deps.db, async (trx) => {
      await trx
        .insertInto("acceso.unidades")
        .values({
          id,
          empresa_id: usuario.empresa,
          operador_empresa_id: operador.operador_empresa_id,
          linea: operador.linea,
          operador_id: operador.id,
          identificacion,
          tipo: entrada.tipo,
          tara_kg: entrada.taraKg,
          conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
          registrado_por: actor,
          registrado_en: ahora(deps),
        })
        .execute();
      const unidad = await unidadPorId(deps, trx, id);
      const datos = publicada(unidad);
      await auditar<TablasDeAcceso>(trx, { actor, accion: "registrar", recurso: recurso(id), despues: datos });
      await publicar(trx, { ...EVENTOS_DE_ACCESO.unidadRegistrada, datos });
      return unidad;
    });
  } catch (error) {
    if (esDuplicado(error)) throw conflicto(`El operador ya tiene la unidad ${identificacion}`);
    throw error;
  }
}

export type CorreccionDeUnidad = { tipo: TipoDeUnidad; taraKg: number };

/** Corrige el tipo y la tara de una unidad: de ellos salen su mínimo de rueda y el tope del peaje de pasajeros. */
export async function corregirUnidad(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  { tipo, taraKg }: CorreccionDeUnidad,
): Promise<UnidadConSituacion> {
  return enTransaccion(deps.db, async (trx) => {
    const antes = await unidadParaEscribir(deps, trx, usuario, id);
    exigirSinErrores(errorDeTara(taraKg), "La unidad", "unidad-invalida");
    await trx
      .updateTable("acceso.unidades")
      .set({ tipo, tara_kg: taraKg, version: sql<number>`version + 1` })
      .where("id", "=", id)
      .execute();
    const unidad = await unidadPorId(deps, trx, id);
    const datos = publicada(unidad);
    await auditar<TablasDeAcceso>(trx, {
      actor: actorDe(usuario),
      accion: "corregir",
      recurso: recurso(id),
      antes,
      despues: datos,
    });
    await publicar(trx, { ...EVENTOS_DE_ACCESO.unidadCorregida, datos });
    return unidad;
  });
}

/** La unidad bloqueada, si quien pide es el concesionario; con lo que se publica de ella. */
async function unidadParaEscribir(deps: DependenciasDeAcceso, trx: Trx, usuario: Usuario, id: string) {
  const u = await trx.selectFrom("acceso.unidades").selectAll().where("id", "=", id).forUpdate().executeTakeFirst();
  if (!u) {
    exigirFiscalizador(deps, usuario);
    throw noEncontrado(TIPO, id);
  }
  exigirFiscalizador(deps, usuario, alcanceDe(u));
  return {
    unidadId: u.id,
    empresaId: u.empresa_id,
    operadorEmpresaId: u.operador_empresa_id,
    linea: u.linea,
    operadorId: u.operador_id,
    identificacion: u.identificacion,
    tipo: u.tipo,
    taraKg: u.tara_kg,
  } satisfies DatosUnidad;
}

export type NuevaMedicion = { diametroMm: number; medidaEl: string };

/** Técnico 27.8.2: el diámetro medido, el de la rueda más chica de la unidad. Vale la última medición por su fecha. */
export async function medirRueda(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
  { diametroMm, medidaEl }: NuevaMedicion,
): Promise<UnidadConSituacion> {
  return enTransaccion(deps.db, async (trx) => {
    const { unidadId, operadorEmpresaId, linea } = await unidadParaEscribir(deps, trx, usuario, id);
    const errores = errorDeDiametro(diametroMm, "diametroMm");
    if (!fechaValida(medidaEl) || medidaEl > hoy(deps)) {
      errores.push({ campo: "medidaEl", mensaje: "El día de la medición, como AAAA-MM-DD, no posterior a hoy" });
    }
    exigirSinErrores(errores, "La medición", "medicion-invalida");
    const actor = actorDe(usuario);
    await trx
      .insertInto("acceso.mediciones_de_rueda")
      .values({
        id: nuevoId("med"),
        empresa_id: usuario.empresa,
        operador_empresa_id: operadorEmpresaId,
        linea,
        unidad_id: unidadId,
        diametro_mm: diametroMm,
        medida_el: medidaEl,
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        registrado_por: actor,
        registrado_en: ahora(deps),
      })
      .execute();
    const datos = { unidadId, empresaId: usuario.empresa, operadorEmpresaId, linea, diametroMm, medidaEl };
    await auditar<TablasDeAcceso>(trx, { actor, accion: "medir-rueda", recurso: recurso(id), despues: datos });
    await publicar(trx, { ...EVENTOS_DE_ACCESO.ruedaMedida, datos });
    return unidadPorId(deps, trx, id);
  });
}

export async function leerUnidad(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  id: string,
): Promise<UnidadConSituacion> {
  const fila = await consultaDeUnidades(deps.db, ahora(deps)).where("u.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  const [unidad] = await conSituacion(deps.db, [fila], hoy(deps));
  return unidad as UnidadConSituacion;
}

export type FiltroDeUnidades = { operadorId?: string; tipo?: TipoDeUnidad; despuesDe?: string; limite?: number };

export async function listarUnidades(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  filtro: FiltroDeUnidades,
): Promise<{ unidades: UnidadConSituacion[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeUnidades(deps.db, ahora(deps))
    .where(condicionDeAlcance(alcanceDeLectura(filtroDeAlcance(usuario, "leer")), "u"))
    .orderBy("u.id")
    .limit(limite + 1);
  if (filtro.operadorId) consulta = consulta.where("u.operador_id", "=", filtro.operadorId);
  if (filtro.tipo) consulta = consulta.where("u.tipo", "=", filtro.tipo);
  if (filtro.despuesDe) consulta = consulta.where("u.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    unidades: await conSituacion(deps.db, pagina, hoy(deps)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/** Tope técnico de la consulta, no del pliego. */
const UNIDADES_POR_FORMACION = 200;

export type AptitudDeFormacion = {
  operadorId: string;
  apta: boolean;
  unidades: { identificacion: string; unidadId: string | null; faltas: FaltaDeLaUnidad[] }[];
};

/**
 * Si una formación del operador se puede declarar apta (REQ-ACC-021): todas sus unidades registradas, habilitadas, con equipo
 * compatible y la rueda en su mínimo. Mira el material rodante; que el operador sea apto es `leerAptitud`.
 */
export async function evaluarFormacion(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  operadorId: string,
  identificaciones: readonly string[],
): Promise<AptitudDeFormacion> {
  const operador = await operadorPorId(deps.db, operadorId);
  exigir(usuario, "leer", operador.alcance);
  const pedidas = [...new Set(identificaciones.map(normalizarIdentificacion))].filter((texto) => texto !== "");
  if (pedidas.length === 0 || pedidas.length > UNIDADES_POR_FORMACION) {
    const mensaje = `Entre 1 y ${UNIDADES_POR_FORMACION} unidades distintas`;
    exigirSinErrores([{ campo: "unidades", mensaje }], "La formación", "formacion-invalida");
  }
  const filas = await consultaDeUnidades(deps.db, ahora(deps))
    .where("u.operador_id", "=", operadorId)
    .where("u.identificacion", "in", pedidas)
    .execute();
  const registradas = new Map(
    (await conSituacion(deps.db, filas, hoy(deps))).map((unidad) => [unidad.identificacion, unidad]),
  );
  const unidades = pedidas.map((identificacion) => {
    const unidad = registradas.get(identificacion);
    const sinRegistrar: FaltaDeLaUnidad[] = [{ condicion: "unidad", causa: "sin-registrar" }];
    return { identificacion, unidadId: unidad?.id ?? null, faltas: unidad?.faltas ?? sinRegistrar };
  });
  return { operadorId, apta: formacionApta(unidades), unidades };
}

export type DiametroMinimo = {
  id: string;
  empresaId: string;
  tipo: TipoDeUnidad;
  minimoMm: number;
  fundamento: string;
  rigeDesde: string;
  conservarHasta: string;
  registradoPor: string;
  registradoEn: string;
};

export type NuevoDiametroMinimo = { tipo: TipoDeUnidad; minimoMm: number; fundamento: string; rigeDesde: string };

/** Los mínimos configurados, el más nuevo de cada tipo primero. Los ve todo usuario: son lo que se le exige a un operador. */
export async function listarDiametrosMinimos(deps: DependenciasDeAcceso): Promise<{ minimos: DiametroMinimo[] }> {
  const filas = await deps.db
    .selectFrom("acceso.diametros_minimos as d")
    .select([
      "d.id",
      "d.empresa_id",
      "d.tipo",
      "d.minimo_mm",
      "d.fundamento",
      comoTexto("d", "rige_desde"),
      comoTexto("d", "conservar_hasta"),
      "d.registrado_por",
      "d.registrado_en",
    ])
    .orderBy("d.tipo")
    .orderBy("d.rige_desde", "desc")
    .orderBy("d.secuencia", "desc")
    .execute();
  return {
    minimos: filas.map((fila) => ({
      id: fila.id,
      empresaId: fila.empresa_id,
      tipo: fila.tipo,
      minimoMm: Number(fila.minimo_mm),
      fundamento: fila.fundamento,
      rigeDesde: fila.rige_desde,
      conservarHasta: fila.conservar_hasta,
      registradoPor: fila.registrado_por,
      registradoEn: iso(fila.registrado_en),
    })),
  };
}

/**
 * Técnico 27.8.2: el diámetro mínimo que se exige a un tipo de unidad, con la norma de la que sale. El pliego no trae el
 * número. Uno nuevo no cambia los anteriores: rige el de fecha más reciente que ya empezó y, con la misma fecha, el último.
 */
export async function fijarDiametroMinimo(
  deps: DependenciasDeAcceso,
  usuario: Usuario,
  entrada: NuevoDiametroMinimo,
): Promise<DiametroMinimo> {
  exigirFiscalizador(deps, usuario);
  const { tipo, minimoMm, rigeDesde } = entrada;
  const fundamento = entrada.fundamento.trim();
  const errores = errorDeDiametro(minimoMm, "minimoMm");
  if (fundamento === "" || fundamento.length > LARGO_MAXIMO_DE_TEXTO) {
    errores.push({ campo: "fundamento", mensaje: "La norma de la que sale" });
  }
  if (!fechaValida(rigeDesde) || rigeDesde < hoy(deps)) {
    errores.push({ campo: "rigeDesde", mensaje: "AAAA-MM-DD, desde hoy" });
  }
  exigirSinErrores(errores, "El diámetro mínimo", "diametro-invalido");
  const minimo: DiametroMinimo = {
    id: nuevoId("dmi"),
    empresaId: usuario.empresa,
    tipo,
    minimoMm,
    fundamento,
    rigeDesde,
    conservarHasta: conservarHasta(deps.concesion.finDeConcesion),
    registradoPor: actorDe(usuario),
    registradoEn: iso(ahora(deps)),
  };
  await enTransaccion(deps.db, async (trx) => {
    await trx
      .insertInto("acceso.diametros_minimos")
      .values({
        id: minimo.id,
        empresa_id: minimo.empresaId,
        tipo,
        minimo_mm: minimoMm,
        fundamento,
        rige_desde: rigeDesde,
        conservar_hasta: minimo.conservarHasta,
        registrado_por: minimo.registradoPor,
        registrado_en: minimo.registradoEn,
      })
      .execute();
    await auditar<TablasDeAcceso>(trx, {
      actor: minimo.registradoPor,
      accion: "fijar",
      recurso: `acceso.diametro-minimo/${minimo.id}`,
      despues: minimo,
    });
    await publicar(trx, {
      ...EVENTOS_DE_ACCESO.diametroMinimoFijado,
      datos: { diametroMinimoId: minimo.id, empresaId: minimo.empresaId, tipo, minimoMm, rigeDesde },
    });
  });
  return minimo;
}

export const COMPATIBILIDAD_DESDE_STC = "acceso.compatibilidad-desde-stc";
const VERSION_DE_LA_COMPATIBILIDAD = 1;

/**
 * Guarda lo que informa STC de la terminal de una locomotora (`stc.terminal.compatibilidad`; ADR 0009 §3). Idempotente por el
 * id del evento; uno que llega tarde no pisa al más nuevo, porque vale el de verificación más reciente. Como todo cambio que
 * puede tocar la aptitud, registra antes lo que ya había vencido de ese operador. Uno que no se puede leer falla, para que se reintente y quede a la vista: ignorarlo dejaría circular con un equipo incompatible.
 */
export async function guardarCompatibilidadDeStc(deps: DelSistema, trx: Trx, evento: Evento): Promise<void> {
  const lectura = leerCompatibilidadDeStc(evento.datos);
  if (evento.version !== VERSION_DE_LA_COMPATIBILIDAD || "invalidos" in lectura) {
    const campos = "invalidos" in lectura ? lectura.invalidos : ["version del evento"];
    throw new Error(`${evento.tipo} no se puede leer: ${campos.join(", ")}`);
  }
  const { leida } = lectura;
  await registrarLoVencidoDe(deps, trx, leida);
  const id = nuevoId("cst");
  const nueva = await trx
    .insertInto("acceso.compatibilidades_de_stc")
    .values({
      id,
      empresa_id: deps.concesion.empresa,
      operador_empresa_id: leida.operadorEmpresaId,
      locomotora: leida.locomotora,
      identificador: leida.identificador,
      version_de_la_terminal: leida.version,
      compatible: leida.compatible,
      verificada_en: leida.verificadaEn,
      evento_id: evento.id,
      conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
      registrado_en: ahora(deps),
    })
    .onConflict((oc) => oc.column("evento_id").doNothing())
    .returning("id")
    .executeTakeFirst();
  if (!nueva) return;
  await auditar<TablasDeAcceso>(trx, {
    actor: `sistema:${COMPATIBILIDAD_DESDE_STC}`,
    accion: "recibir",
    recurso: `acceso.compatibilidad-de-stc/${id}`,
    despues: { ...leida, verificadaEn: iso(leida.verificadaEn), eventoId: evento.id },
  });
}
