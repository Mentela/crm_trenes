// Tablero de seguimiento y estado de situación de una línea (T1-34; REQ-SUC-034; SO-PE-001 V.7 y SO-001 IV.4.8).
//
// El tablero lista los sucesos abiertos (no cerrados) que el usuario puede ver, con todos sus relojes evaluados ahora,
// ordenados por el vencimiento más próximo de un reloj pendiente y paginados con un cursor sobre ese orden. El alcance
// (empresa, línea y ramal del suceso; contrato 7.2.10.2) va en la consulta con `filtroDeAlcance`. Cada reloj vencido o
// cumplido tarde con multa propia lleva su exposición de referencia (T1-35, REQ-SUC-036; anexo IV 3) con el escenario
// de peaje elegido o, sin elegir, el tope de la línea del suceso.
//
// El estado de situación es de toda una línea de una empresa: quien lo pide tiene que ver la línea entera (un
// subcontratista de un ramal no lo ve: 404). Sus datos se arman a una fecha de corte, que no puede ser posterior a
// ahora, solo con lo que había pasado hasta el corte (`dominio/tablero.ts`), así el mismo corte da el mismo contenido.
// Se emite como PDF con @crm/informes (plantilla versionada, almacén con bloqueo de objetos y huella); emitir otra vez
// con el mismo corte devuelve el ya emitido. La emisión nueva se audita y publica su evento juntas (T1-144).
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Usuario } from "@crm/identidad";
import { crearInformes, crearRegistroDePlantillas, type InformeEmitido, type Informes } from "@crm/informes";
import { ErrorDeDominio, esIdDe, noEncontrado } from "@crm/nucleo";
import { type DatosEstadoDeSituacionEmitido, type EstadoDelSuceso, EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import type { Clase, Gravedad } from "../dominio/catalogos.ts";
import { esMotivoAValidar } from "../dominio/comunicaciones.ts";
import {
  ADVERTENCIA_DE_EXPOSICION,
  type ExposicionDeReferencia,
  escenarioPorOmision,
  exposicionDelRelojGuardado,
} from "../dominio/exposicion.ts";
import {
  ESCENARIOS_DE_PEAJE,
  type EscenarioDePeaje,
  escenarioDePeaje,
  UP_POR_PEAJE_MAXIMO,
} from "../dominio/penalidades.ts";
import { estadoDeSituacionV1, PLANTILLA_DE_ESTADO_DE_SITUACION } from "../dominio/plantillaDeEstadoDeSituacion.ts";
import type { EstadoDelReloj, TipoDeReloj } from "../dominio/relojes.ts";
import type { Investigacion } from "../dominio/situacionDeInvestigacion.ts";
import {
  type DatosDelEstadoDeSituacion,
  estadoDelRelojGuardado,
  estadoDeSituacion,
  NOMBRES_DE_RELOJ,
  type RelojGuardado,
} from "../dominio/tablero.ts";
import { actorDe, ahoraDe, condicionDe, conservarDe, type Db, iso, limiteDeListado } from "./comun.ts";
import { errorParaElLog, sinLoQueContesta } from "./errorDelAlmacen.ts";
import { almacenDeEvidencias } from "./evidencias.ts";
import { type ResumenDeRecurrencia, resumenesDeRecurrencia } from "./indicadores.ts";
import { type EmisionTransaccional, emitirConRegistro } from "./informes.ts";
import { conLaInvestigacion, hechosDeInvestigacion, investigacionDe } from "./situacionDeInvestigacion.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";

export type RelojDelTablero = {
  clave: string;
  tipo: TipoDeReloj;
  nombre: string;
  inicio: string;
  vence: string;
  /** Desde cuándo está «por vencer». */
  avisoDesde: string;
  /** Null si no se cumplió o si está a validar. */
  cumplidoEn: string | null;
  estado: EstadoDelReloj;
  /**
   * La hora declarada de un envío retroactivo con constancia, a validar por otro usuario (T1-172; contrato 24.3.1):
   * con ella el estado es `a_validar`, ni cumplido ni vencido. Null en los demás.
   */
  aValidarEn: string | null;
  /**
   * Si está vencido o se cumplió tarde y tiene multa propia: la multa de referencia en UP y en US$ con el escenario de
   * peaje (REQ-SUC-036). Nunca exigible; null en los demás.
   */
  exposicion: ExposicionDeReferencia | null;
};

export type SucesoDelTablero = {
  id: string;
  numero: string;
  linea: string;
  ramal: string;
  km: number;
  estado: EstadoDelSuceso;
  /** Aparte del estado (T1-384): sin abrir, en curso o concluida. */
  investigacion: Investigacion;
  clase: Clase;
  gravedad: Gravedad;
  horaSuceso: string;
  /** El vencimiento más próximo de un reloj pendiente; null si no le queda ninguno. */
  proximoVencimiento: string | null;
  /** Lo mismo que dice `GET /sucesos/:id/recurrencia`, con los antecedentes contados (REQ-SUC-035); sin él, no se pudo calcular. */
  recurrencia?: ResumenDeRecurrencia;
  relojes: RelojDelTablero[];
};

export type FiltroDelTablero = {
  linea?: string;
  ramal?: string;
  investigacion?: Investigacion;
  despuesDe?: string;
  limite?: number;
  /** Id del escenario de peaje para la exposición; sin él, el tope del peaje de la línea de cada suceso. */
  escenario?: string;
};

export type PaginaDelTablero = {
  calculadoEn: string;
  /** El escenario de peaje elegido; null si cada suceso usa el tope de su línea. */
  escenario: EscenarioDePeaje | null;
  /** Anexo IV: la exposición es una lectura propia («Interpretación: validar con el asesor»). */
  advertencia: string;
  sucesos: SucesoDelTablero[];
  siguiente: string | null;
};

/** Sin relojes pendientes, el suceso va al final: su clave de orden es «infinity». */
const SIN_PENDIENTES = "infinity";

/**
 * El próximo vencimiento como texto UTC con los microsegundos que guarda la base: un `Date` lo corta al milisegundo y la
 * página siguiente repetiría el suceso (T1-429; REQ-SUC-034; SO-PE-001 V.7).
 */
const VENCIMIENTO_DEL_CURSOR = sql<
  string | null
>`to_char(t.proximo at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** Un instante UTC que existe, con microsegundos: otra cadena podría no ser un `timestamptz` válido para la base. */
function esInstanteDelCursor(texto: string): boolean {
  const alMilisegundo = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3})\d{3}Z$/.exec(texto)?.[1];
  // La base no tiene año 0. Rearmarlo descarta los que `Date` corre (31 de febrero, hora 24).
  if (!alMilisegundo || texto.startsWith("0000")) return false;
  const instante = new Date(`${alMilisegundo}Z`);
  return !Number.isNaN(instante.getTime()) && instante.toISOString() === `${alMilisegundo}Z`;
}

/** El cursor es el próximo vencimiento (o «infinity») y el id del último suceso de la página. */
const cursorDe = (orden: string, id: string) => Buffer.from(`${orden}|${id}`).toString("base64url");

/** El `siguiente` de una página del tablero; 400 si no tiene su forma (tampoco el de antes, con milisegundos). */
function leerCursor(cursor: string): { orden: string; id: string } {
  const [orden = "", id = "", ...resto] = Buffer.from(cursor, "base64url").toString("utf8").split("|");
  const valido =
    resto.length === 0 &&
    esIdDe("suc", id) &&
    (orden === SIN_PENDIENTES || esInstanteDelCursor(orden)) &&
    // Rearmarlo descarta lo que `Buffer` ignora al decodificar (un signo de más).
    cursorDe(orden, id) === cursor;
  if (!valido) {
    throw new ErrorDeDominio({
      codigo: "cursor-invalido",
      titulo: "Cursor inválido",
      estado: 400,
      errores: [{ campo: "despuesDe", mensaje: "Usá el `siguiente` de la página anterior" }],
    });
  }
  return { orden, id };
}

/** Vencimiento más próximo de los relojes que siguen corriendo (ni cumplidos ni descartados). */
/** Sin corte, todo lo cargado: un instante que ninguna carga alcanza. */
const SIN_CORTE = new Date("9999-12-31T00:00:00Z");

const proximoVencimiento = sql<Date | null>`(
  select min(r.vence) from sucesos.relojes_del_suceso r
  where r.suceso_id = s.id and r.cumplido_en is null and r.descartado_en is null)`;

/**
 * Los relojes guardados de los sucesos. Con `cargadoHasta` (el corte del estado de situación; REQ-SUC-034), solo lo
 * cargado hasta ese instante: el reloj registrado hasta entonces, y su cumplimiento o su descarte si también se cargó
 * hasta entonces (`cumplido_en` y `descartado_en` son la hora del hecho, que puede ser anterior a la carga). Un reloj
 * con historial de cumplimientos (0028 y 0029, T1-172: una constancia cargada después no mueve el cumplimiento, pero puede dejarlo «a validar» si la hora
 * declarada cae en plazo y la del registro no) toma el
 * último cumplimiento registrado hasta el corte, así el estado a un corte anterior al cambio no cambia; está «a
 * validar» al corte si ese último cumplimiento lo dejó a validar (0029), con la hora declarada de su comunicación: al
 * validarla (0030, T1-358) el reloj ya no la guarda, pero a un corte anterior sigue a validar.
 */
async function relojesGuardados(
  db: Db,
  ids: readonly string[],
  cargadoHasta?: Date,
): Promise<Map<string, RelojGuardado[]>> {
  const porSuceso = new Map<string, RelojGuardado[]>();
  if (ids.length === 0) return porSuceso;
  let consulta = db
    .selectFrom("sucesos.relojes_del_suceso")
    .select([
      "suceso_id",
      "clave",
      "tipo",
      "inicio",
      "vence",
      "cumplido_en",
      "descartado_en",
      "cumplimiento_registrado_en",
      "descarte_registrado_en",
      sql<boolean>`exists (
        select 1 from sucesos.cumplimientos_de_reloj as h where h.reloj_id = sucesos.relojes_del_suceso.id)`.as(
        "con_historial",
      ),
      sql<Date | null>`(
        select h.cumplido_en from sucesos.cumplimientos_de_reloj as h
         where h.reloj_id = sucesos.relojes_del_suceso.id and h.registrado_en <= ${cargadoHasta ?? SIN_CORTE}
         order by h.secuencia desc limit 1)`.as("cumplido_al_corte"),
      sql<string | null>`(
        select h.motivo from sucesos.cumplimientos_de_reloj as h
         where h.reloj_id = sucesos.relojes_del_suceso.id and h.registrado_en <= ${cargadoHasta ?? SIN_CORTE}
         order by h.secuencia desc limit 1)`.as("motivo_al_corte"),
      // La misma en todos los destinos: la comunicación sale una sola vez (0016).
      sql<Date | null>`(
        select max(c.enviada_en) from sucesos.comunicaciones_del_suceso as c
         where c.suceso_id = sucesos.relojes_del_suceso.suceso_id and c.destino is not null
           and c.tipo = sucesos.relojes_del_suceso.clave)`.as("declarada_en"),
      "a_validar_en",
    ])
    .where("suceso_id", "in", ids)
    // Por vencimiento y, a igual vencimiento, por clave: un orden estable.
    .orderBy("vence")
    .orderBy("clave");
  if (cargadoHasta) consulta = consulta.where("registrado_en", "<=", cargadoHasta);
  const cargado = (instante: Date | null, cargadoEn: Date | null) =>
    instante && (!cargadoHasta || (cargadoEn && new Date(cargadoEn).getTime() <= cargadoHasta.getTime()))
      ? new Date(instante)
      : null;
  const filas = await consulta.execute();
  for (const f of filas) {
    const aValidarAlCorte = f.motivo_al_corte !== null && esMotivoAValidar(f.motivo_al_corte) ? f.declarada_en : null;
    const aValidarEn = cargadoHasta ? aValidarAlCorte : f.a_validar_en;
    const lista = porSuceso.get(f.suceso_id) ?? [];
    lista.push({
      clave: f.clave,
      tipo: f.tipo,
      inicio: new Date(f.inicio),
      vence: new Date(f.vence),
      cumplidoEn:
        cargadoHasta && f.con_historial && f.cumplido_al_corte
          ? new Date(f.cumplido_al_corte)
          : cargado(f.cumplido_en, f.cumplimiento_registrado_en),
      descartadoEn: cargado(f.descartado_en, f.descarte_registrado_en),
      aValidarEn: aValidarEn ? new Date(aValidarEn) : null,
    });
    porSuceso.set(f.suceso_id, lista);
  }
  return porSuceso;
}

/** El log del pedido (pino). */
export type LogDelTablero = { error: (objeto: object, mensaje: string) => void };

/**
 * La recurrencia de la página o, si no se pudo calcular (la red ferroviaria no responde), ninguna: los relojes de los
 * plazos (contrato 24.3.1) no pueden faltar por un dato que los acompaña. La falla va al log con su
 * clase y su código, sin el mensaje: puede citar un valor de la base (T1-558; Ley 25.326, arts. 4 y 9).
 */
async function recurrenciasOSinDatos(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  ids: readonly string[],
  log?: LogDelTablero,
): Promise<Map<string, ResumenDeRecurrencia>> {
  try {
    return await resumenesDeRecurrencia(deps, usuario, ids);
  } catch (error) {
    log?.error({ error: errorParaElLog(error) }, "No se pudo calcular la recurrencia: el tablero va sin ese dato");
    return new Map();
  }
}

/**
 * Tablero de los sucesos abiertos que el usuario puede ver (REQ-SUC-034), por el vencimiento más próximo y, a igual
 * vencimiento, por id. Los relojes se evalúan ahora; un reloj descartado no está.
 */
export async function tableroDeSucesos(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  filtro: FiltroDelTablero = {},
  log?: LogDelTablero,
): Promise<PaginaDelTablero> {
  const ahora = ahoraDe(deps);
  const limite = limiteDeListado(filtro.limite);
  // Un escenario desconocido se rechaza antes de ir a la base (422).
  const elegido = filtro.escenario ? escenarioDePeaje(filtro.escenario) : null;
  let abiertos = deps.db
    .selectFrom("sucesos.sucesos as s")
    .select([
      "s.id",
      "s.numero",
      "s.linea",
      "s.ramal",
      "s.km",
      "s.estado",
      "s.clase",
      "s.gravedad",
      "s.hora_suceso",
      proximoVencimiento.as("proximo"),
      hechosDeInvestigacion,
    ])
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .where("s.estado", "<>", "cerrado");
  if (filtro.linea) abiertos = abiertos.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) abiertos = abiertos.where("s.ramal", "=", filtro.ramal);
  if (filtro.investigacion) abiertos = abiertos.where(conLaInvestigacion(filtro.investigacion));
  let consulta = deps.db
    .selectFrom(abiertos.as("t"))
    .selectAll()
    .select(VENCIMIENTO_DEL_CURSOR.as("vencimiento_del_cursor"));
  const orden = sql`coalesce(t.proximo, 'infinity'::timestamptz)`;
  if (filtro.despuesDe) {
    const cursor = leerCursor(filtro.despuesDe);
    consulta = consulta.where(sql<boolean>`(${orden}, t.id) > (${cursor.orden}::timestamptz, ${cursor.id})`);
  }
  const filas = await consulta
    .orderBy(orden)
    .orderBy("t.id")
    .limit(limite + 1)
    .execute();
  const pagina = filas.slice(0, limite);
  const ids = pagina.map((f) => f.id);
  const relojes = await relojesGuardados(deps.db, ids);
  // SO-PE-001 V.2.1: la recurrencia de toda la página junta, solo con lo que el usuario ve (T1-153).
  const recurrencias = await recurrenciasOSinDatos(deps, usuario, ids, log);
  const ultimo = pagina.at(-1);
  return {
    calculadoEn: iso(ahora),
    escenario: elegido,
    advertencia: ADVERTENCIA_DE_EXPOSICION,
    sucesos: pagina.map((f) => ({
      id: f.id,
      numero: f.numero,
      linea: f.linea,
      ramal: f.ramal,
      km: Number(f.km),
      estado: f.estado,
      investigacion: investigacionDe(f.hechos_de_investigacion),
      clase: f.clase,
      gravedad: f.gravedad,
      horaSuceso: iso(f.hora_suceso),
      proximoVencimiento: f.proximo ? iso(f.proximo) : null,
      recurrencia: recurrencias.get(f.id),
      relojes: (relojes.get(f.id) ?? []).flatMap((r) => {
        const evaluado = estadoDelRelojGuardado(r, ahora);
        if (!evaluado) return [];
        return [
          {
            clave: r.clave,
            tipo: r.tipo,
            nombre: NOMBRES_DE_RELOJ[r.tipo],
            inicio: iso(r.inicio),
            vence: iso(r.vence),
            avisoDesde: iso(evaluado.avisoDesde),
            cumplidoEn: r.cumplidoEn && evaluado.estado !== "a_validar" ? iso(r.cumplidoEn) : null,
            estado: evaluado.estado,
            aValidarEn: evaluado.estado === "a_validar" && r.aValidarEn ? iso(r.aValidarEn) : null,
            // Anexo IV 3: cambiar el escenario cambia los US$, nunca las UP.
            exposicion: exposicionDelRelojGuardado(r, ahora, elegido ?? escenarioPorOmision(f.linea)),
          },
        ];
      }),
    })),
    siguiente:
      filas.length > limite && ultimo ? cursorDe(ultimo.vencimiento_del_cursor ?? SIN_PENDIENTES, ultimo.id) : null,
  };
}

/**
 * Los escenarios de peaje con que se calcula la exposición (piso y tope de cada línea; PBCP 7.1 y 7.2), con la regla
 * del anexo IV 3 y la advertencia: datos fijos del módulo, para que la pantalla los ofrezca.
 */
export function escenariosDeExposicion() {
  return {
    upPorPeajeMaximo: UP_POR_PEAJE_MAXIMO,
    advertencia: ADVERTENCIA_DE_EXPOSICION,
    escenarios: [...ESCENARIOS_DE_PEAJE],
  };
}

// --- Estado de situación de una línea ------------------------------------------------------------------------------

/** Las plantillas de informes del módulo, con todas sus versiones (las viejas, para regenerar lo ya emitido). */
const PLANTILLAS = crearRegistroDePlantillas([estadoDeSituacionV1]);

export type PedidoDeEstadoDeSituacion = {
  linea: string;
  /** Instante ISO 8601 con zona horaria; no posterior a ahora. */
  corte: string;
  /** Empresa del estado de situación; por omisión, la del usuario. */
  empresa?: string;
};

export type EstadoDeSituacionEmitido = {
  id: string;
  linea: string;
  corte: string;
  plantilla: string;
  version: number;
  huella: string;
  huellaDatos: string;
  emitidoEn: string;
};

const ESTADO_DE_SITUACION = "Estado de situación";
const recursoDelEstado = (id: string) => `sucesos.estado-de-situacion/${id}`;

function informesDe(deps: DependenciasDeSucesos): Informes {
  if (!deps.almacen) {
    throw new ErrorDeDominio({
      codigo: "almacen-no-configurado",
      titulo: "El almacén de informes no está disponible",
      estado: 503,
      detalle: "La API no tiene configurado el almacén de archivos con bloqueo de objetos",
    });
  }
  return crearInformes({
    db: deps.db,
    almacen: sinLoQueContesta(deps.almacen),
    plantillas: PLANTILLAS,
    ...(deps.reloj ? { reloj: deps.reloj } : {}),
  });
}

/** La línea entera de la empresa: sin ramal, un alcance restringido por ramal no la cubre (404). */
const exigirLinea = (usuario: Usuario, accion: "leer" | "escribir", empresa: string, linea: string) =>
  exigir(usuario, accion, { tipo: ESTADO_DE_SITUACION, id: linea, empresa, linea });

function corteDe(deps: DependenciasDeSucesos, corte: string): Date {
  const fecha = new Date(corte);
  if (Number.isNaN(fecha.getTime())) {
    throw new ErrorDeDominio({
      codigo: "corte-invalido",
      titulo: "Fecha de corte inválida",
      estado: 400,
      errores: [{ campo: "corte", mensaje: "Tiene que ser una fecha y hora ISO 8601 con zona horaria" }],
    });
  }
  // Un corte futuro no se puede fijar: lo que todavía no pasó cambiaría su contenido.
  if (fecha.getTime() > ahoraDe(deps).getTime()) {
    throw new ErrorDeDominio({
      codigo: "corte-futuro",
      titulo: "La fecha de corte es posterior a ahora",
      estado: 422,
      errores: [{ campo: "corte", mensaje: "El estado de situación se emite a un corte que ya pasó" }],
    });
  }
  return fecha;
}

async function datosAlCorte(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  empresa: string,
  linea: string,
  corte: Date,
): Promise<DatosDelEstadoDeSituacion> {
  // Abiertos al corte: ocurridos y cargados hasta el corte y no cerrados hasta el corte. La hora de carga
  // (`registrado_en`) la pone la base: un suceso cargado después del corte no está aunque haya ocurrido antes.
  const filas = await deps.db
    .selectFrom("sucesos.sucesos as s")
    .select([
      "s.id",
      "s.numero",
      "s.hora_suceso",
      "s.ramal",
      "s.km",
      "s.clase",
      "s.categoria",
      "s.subtipo",
      "s.gravedad",
    ])
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .where("s.empresa_id", "=", empresa)
    .where("s.linea", "=", linea)
    .where("s.hora_suceso", "<=", corte)
    .where("s.registrado_en", "<=", corte)
    .where((eb) => eb.or([eb("s.cerrado_en", "is", null), eb("s.cerrado_en", ">", corte)]))
    .orderBy("s.id")
    .execute();
  const relojes = await relojesGuardados(
    deps.db,
    filas.map((f) => f.id),
    corte,
  );
  return estadoDeSituacion({
    empresa,
    linea,
    corte,
    sucesos: filas.map((f) => ({
      numero: f.numero,
      horaSuceso: new Date(f.hora_suceso),
      ramal: f.ramal,
      km: Number(f.km),
      clase: f.clase,
      categoria: f.categoria,
      subtipo: f.subtipo,
      gravedad: f.gravedad,
      relojes: relojes.get(f.id) ?? [],
    })),
  });
}

/** Los datos del estado de situación de la línea a la fecha de corte, sin emitirlo (REQ-SUC-034). */
export async function consultarEstadoDeSituacion(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  pedido: PedidoDeEstadoDeSituacion,
): Promise<DatosDelEstadoDeSituacion> {
  const empresa = pedido.empresa ?? usuario.empresa;
  exigirLinea(usuario, "leer", empresa, pedido.linea);
  return datosAlCorte(deps, usuario, empresa, pedido.linea, corteDe(deps, pedido.corte));
}

const emitidoDe = (i: InformeEmitido): EstadoDeSituacionEmitido => ({
  id: i.id,
  linea: i.linea ?? "",
  corte: iso(i.corte),
  plantilla: i.plantilla,
  version: i.version,
  huella: i.huella,
  huellaDatos: i.huellaDatos,
  emitidoEn: iso(i.emitidoEn),
});

/**
 * Emite el estado de situación de la línea de la empresa del usuario a la fecha de corte (SO-001 IV.4.8). Con el
 * mismo corte y el mismo contenido devuelve el ya emitido (`nuevo: false`). La emisión nueva se audita y publica
 * `sucesos.estado-de-situacion-emitido` juntas, en la transacción que registra el informe si @crm/informes cumple el
 * contrato de `informes.ts` (T1-144); si no, en una propia después de registrarlo. `informes` reemplaza el de
 * `deps.almacen` (los tests inyectan un doble).
 */
export async function emitirEstadoDeSituacion(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  pedido: Omit<PedidoDeEstadoDeSituacion, "empresa">,
  informes?: EmisionTransaccional,
): Promise<EstadoDeSituacionEmitido & { nuevo: boolean }> {
  const empresa = usuario.empresa;
  exigirLinea(usuario, "escribir", empresa, pedido.linea);
  const emisor = informes ?? informesDe(deps);
  const corte = corteDe(deps, pedido.corte);
  const datos = await datosAlCorte(deps, usuario, empresa, pedido.linea, corte);
  const informe = await emitirConRegistro(
    { db: deps.db, conservarHasta: conservarDe(deps) },
    emisor,
    { empresa, linea: pedido.linea, plantilla: PLANTILLA_DE_ESTADO_DE_SITUACION, corte, datos },
    async (trx, registrado) => {
      const emitido = emitidoDe(registrado);
      await auditar<TablasDeSucesos>(trx, {
        actor: actorDe(usuario),
        accion: "emitir",
        recurso: recursoDelEstado(registrado.id),
        despues: emitido,
      });
      await publicar(trx, {
        ...EVENTOS_DE_SUCESOS.estadoDeSituacionEmitido,
        datos: {
          informeId: emitido.id,
          empresaId: registrado.empresa,
          linea: emitido.linea,
          corte: emitido.corte,
          plantilla: emitido.plantilla,
          version: emitido.version,
          huella: emitido.huella,
          huellaDatos: emitido.huellaDatos,
          emitidoEn: emitido.emitidoEn,
        } satisfies DatosEstadoDeSituacionEmitido,
      });
    },
  );
  return { ...emitidoDe(informe), nuevo: informe.nuevo };
}

/** Carga un estado de situación emitido si el usuario puede ver su línea; si no, o si es otro informe, 404. */
async function emitidoVisible(deps: DependenciasDeSucesos, usuario: Usuario, id: string, empresa?: string) {
  const informes = informesDe(deps);
  const deEmpresa = empresa ?? usuario.empresa;
  let informe: InformeEmitido;
  try {
    informe = await informes.obtener({ empresa: deEmpresa, id });
  } catch (error) {
    if (error instanceof ErrorDeDominio && error.estado === 404) throw noEncontrado(ESTADO_DE_SITUACION, id);
    throw error;
  }
  if (informe.plantilla !== PLANTILLA_DE_ESTADO_DE_SITUACION || !informe.linea) {
    throw noEncontrado(ESTADO_DE_SITUACION, id);
  }
  exigirLinea(usuario, "leer", informe.empresa, informe.linea);
  return { informes, informe };
}

export async function leerEstadoDeSituacion(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  id: string,
  empresa?: string,
): Promise<EstadoDeSituacionEmitido> {
  return emitidoDe((await emitidoVisible(deps, usuario, id, empresa)).informe);
}

/** El PDF tal como quedó en el almacén (el almacén verifica su huella al leerlo). */
export async function pdfDelEstadoDeSituacion(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  id: string,
  empresa?: string,
): Promise<Uint8Array> {
  const { informe } = await emitidoVisible(deps, usuario, id, empresa);
  const archivo = await almacenDeEvidencias(deps).leer(informe.archivo);
  return archivo.contenido;
}
