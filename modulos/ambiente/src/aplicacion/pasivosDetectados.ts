// Casos de uso de los pasivos ambientales detectados después de la TdP (REQ-AMB-006 y REQ-AMB-007; contrato 19.5.1 a
// 19.5.3, 23.7 y 30.2.1; circular 5, consulta 68). Al registrar o leer un pasivo se muestran los de la línea de base
// aprobada del mismo ramal dentro de la tolerancia; una persona lo clasifica con fundamento y la clasificación queda en
// la auditoría. «Preexistente no conocido» abre el reloj del aviso a la AC (20 días hábiles; la comunicación con
// constancia es T1-79). Autorización por recurso (contrato 7.2.10.2): el alta toma la empresa del usuario y exige su
// alcance sobre la línea y el ramal; la lectura, la edición y la clasificación cargan el pasivo y llaman `exigir`.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId, relojDelSistema } from "@crm/nucleo";
import type { EstadoReloj } from "@crm/plazos";
import {
  type DatosPasivoDetectado,
  type DatosPasivoDetectadoClasificado,
  EVENTOS_DE_AMBIENTE,
  type TipoDePasivo,
} from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { fechaArgentina } from "../dominio/lineaDeBase.ts";
import {
  type Clasificacion,
  type Coincidencia,
  coincidenciasConLaLineaDeBase,
  type DatosDePasivoDetectado,
  erroresDeClasificacion,
  erroresDePasivoDetectado,
  estadoDelAviso,
  exigirSinFaltas,
  toleranciaValida,
  vencimientoDelAviso,
} from "../dominio/pasivosDetectados.ts";
import { aCargoDelConcesionario } from "../dominio/remediacion.ts";
import type { ContenidoDeLineaDeBase, PasivoCongelado } from "../dominio/versiones.ts";
import {
  actorDe,
  alcanceDeLectura,
  camposCambiados,
  condicionDeAlcance,
  type Db,
  type DependenciasDeLineaDeBase,
  limiteDeListado,
  type Trx,
  ubicarEnRed,
  versionCambiada,
} from "./comun.ts";
import { seguirAlPasivo, tienePlanDeRemediacion } from "./remediaciones.ts";

const TIPO = "Pasivo detectado";
const recurso = (id: string) => `ambiente.pasivo-detectado/${id}`;

export type NuevoPasivoDetectado = DatosDePasivoDetectado;

/** Lo que se puede cambiar de un pasivo detectado (no su clasificación), con la versión que se editó. */
export type CambiosDePasivoDetectado = Partial<DatosDePasivoDetectado> & { version: number };

export type PedidoDeClasificacion = {
  clasificacion: string;
  fundamento: string;
  /** Solo para «incluido en la línea de base»: el pasivo de la versión aprobada. */
  pasivoLineaBaseId?: string | null;
  version: number;
};

/** Reloj del aviso a la AC del preexistente no conocido (REQ-AMB-007), a la hora de la lectura. */
export type RelojDelAviso = { venceEn: string; estado: EstadoReloj };

export type ResumenDePasivoDetectado = Omit<DatosDePasivoDetectado, "tipo"> & {
  id: string;
  empresaId: string;
  tipo: TipoDePasivo;
  clasificacion: Clasificacion | null;
  fundamento: string | null;
  pasivoLineaBaseId: string | null;
  versionLineaBaseId: string | null;
  clasificadoPor: string | null;
  clasificadoEn: string | null;
  reloj: RelojDelAviso | null;
  registradoPor: string;
  registradoEn: string;
  actualizadoEn: string;
  conservarHasta: string;
  version: number;
};

/** La versión aprobada de la línea de base contra la que se compara. */
export type LineaDeBaseAprobada = { versionId: string; numero: number; aprobadaEl: string };

export type PasivoDetectado = ResumenDePasivoDetectado & {
  /** `null` si la empresa no tiene línea de base aprobada en la línea: nada se clasifica como «incluido». */
  lineaDeBaseAprobada: LineaDeBaseAprobada | null;
  toleranciaKm: number;
  /** Pasivos de la línea de base aprobada del mismo ramal dentro de la tolerancia, del más cercano al más lejano. */
  coincidencias: Coincidencia[];
};

function consultaDePasivosDetectados(db: Db | Trx) {
  return db
    .selectFrom("ambiente.pasivos_detectados as d")
    .select([
      "d.id",
      "d.empresa_id",
      "d.linea",
      "d.ramal",
      "d.km_inicio",
      "d.km_fin",
      "d.tipo",
      "d.descripcion",
      "d.detectado_en",
      "d.clasificacion",
      "d.fundamento",
      "d.pasivo_linea_base_id",
      "d.version_linea_base_id",
      "d.clasificado_por",
      "d.clasificado_en",
      "d.aviso_vence_en",
      sql<string>`d.conservar_hasta::text`.as("conservar_hasta"),
      "d.version",
      "d.registrado_por",
      "d.registrado_en",
      "d.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDePasivosDetectados>["executeTakeFirstOrThrow"]>>;

const iso = (instante: Date | string) => new Date(instante).toISOString();

const datosDe = (fila: Fila): DatosDePasivoDetectado => ({
  linea: fila.linea,
  ramal: fila.ramal,
  kmInicio: Number(fila.km_inicio),
  kmFin: Number(fila.km_fin),
  tipo: fila.tipo,
  descripcion: fila.descripcion,
  detectadoEn: iso(fila.detectado_en),
});

function resumenDe(fila: Fila, ahora: Date): ResumenDePasivoDetectado {
  const detectado = new Date(fila.detectado_en);
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    ...datosDe(fila),
    tipo: fila.tipo as TipoDePasivo,
    clasificacion: fila.clasificacion as Clasificacion | null,
    fundamento: fila.fundamento,
    pasivoLineaBaseId: fila.pasivo_linea_base_id,
    versionLineaBaseId: fila.version_linea_base_id,
    clasificadoPor: fila.clasificado_por,
    clasificadoEn: fila.clasificado_en ? iso(fila.clasificado_en) : null,
    reloj: fila.aviso_vence_en ? { venceEn: iso(fila.aviso_vence_en), estado: estadoDelAviso(detectado, ahora) } : null,
    registradoPor: fila.registrado_por,
    registradoEn: iso(fila.registrado_en),
    actualizadoEn: iso(fila.actualizado_en),
    conservarHasta: fila.conservar_hasta,
    version: fila.version,
  };
}

const alcanceDe = (fila: Fila) => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.empresa_id,
  linea: fila.linea,
  ramal: fila.ramal,
});

const ubicacionDe = (empresa: string, datos: { linea: string; ramal: string }) => ({
  tipo: "Ramal",
  id: datos.ramal,
  empresa,
  linea: datos.linea,
  ramal: datos.ramal,
});

/**
 * La última versión aprobada por la AC de la línea de base de la empresa en la línea, con sus pasivos congelados. Una
 * versión posterior observada no la deja sin efecto: sigue siendo la última aprobada.
 */
async function lineaDeBaseAprobada(
  db: Db | Trx,
  empresa: string,
  linea: string,
): Promise<(LineaDeBaseAprobada & { pasivos: PasivoCongelado[] }) | null> {
  const fila = await db
    .selectFrom("ambiente.versiones_linea_base as v")
    .innerJoin("ambiente.actos_ac_linea_base as a", "a.version_id", "v.id")
    .select(["v.id", "v.numero", "v.contenido", sql<string>`a.fecha::text`.as("aprobada_el")])
    .where("v.empresa_id", "=", empresa)
    .where("v.linea", "=", linea)
    .where("v.estado", "=", "aprobada")
    .orderBy("v.numero", "desc")
    .limit(1)
    .executeTakeFirst();
  if (!fila) return null;
  return {
    versionId: fila.id,
    numero: fila.numero,
    aprobadaEl: fila.aprobada_el,
    pasivos: (fila.contenido as ContenidoDeLineaDeBase).pasivos,
  };
}

async function armar(deps: DependenciasDeLineaDeBase, db: Db | Trx, fila: Fila, ahora: Date): Promise<PasivoDetectado> {
  const resumen = resumenDe(fila, ahora);
  const toleranciaKm = toleranciaValida(deps.toleranciaDeCoincidenciaKm);
  const aprobada = await lineaDeBaseAprobada(db, fila.empresa_id, fila.linea);
  return {
    ...resumen,
    lineaDeBaseAprobada: aprobada
      ? { versionId: aprobada.versionId, numero: aprobada.numero, aprobadaEl: aprobada.aprobadaEl }
      : null,
    toleranciaKm,
    coincidencias: aprobada ? coincidenciasConLaLineaDeBase(resumen, aprobada.pasivos, toleranciaKm) : [],
  };
}

const publicado = (p: ResumenDePasivoDetectado): DatosPasivoDetectado => ({
  pasivoDetectadoId: p.id,
  empresaId: p.empresaId,
  linea: p.linea,
  ramal: p.ramal,
  kmInicio: p.kmInicio,
  kmFin: p.kmFin,
  tipo: p.tipo,
  descripcion: p.descripcion,
  detectadoEn: p.detectadoEn,
  clasificacion: p.clasificacion,
  pasivoLineaBaseId: p.pasivoLineaBaseId,
  versionLineaBaseId: p.versionLineaBaseId,
  avisoVenceEn: p.reloj?.venceEn ?? null,
  conservarHasta: p.conservarHasta,
});

/** Lo que queda en la auditoría: el registro sin lo que se calcula a la hora de leer. */
const auditable = ({ reloj, ...resto }: ResumenDePasivoDetectado) => ({
  ...resto,
  avisoVenceEn: reloj?.venceEn ?? null,
});

const limpiar = (datos: DatosDePasivoDetectado): DatosDePasivoDetectado => ({
  ...datos,
  descripcion: datos.descripcion.trim(),
});

async function ubicarTramo(db: Db | Trx, datos: DatosDePasivoDetectado) {
  const comun = { linea: datos.linea, ramal: datos.ramal, fecha: fechaArgentina(new Date(datos.detectadoEn)) };
  await ubicarEnRed(db, { ...comun, km: datos.kmInicio, campo: "kmInicio" });
  await ubicarEnRed(db, { ...comun, km: datos.kmFin, campo: "kmFin" });
}

const ahoraDe = (deps: DependenciasDeLineaDeBase) => (deps.reloj ?? relojDelSistema).ahora();

/** Alta de un pasivo detectado después de la TdP, sin clasificar; devuelve las coincidencias propuestas (REQ-AMB-006). */
export async function registrarPasivoDetectado(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevoPasivoDetectado,
): Promise<PasivoDetectado> {
  const ahora = ahoraDe(deps);
  const datos = limpiar({
    linea: entrada.linea,
    ramal: entrada.ramal,
    kmInicio: entrada.kmInicio,
    kmFin: entrada.kmFin,
    tipo: entrada.tipo,
    descripcion: entrada.descripcion,
    detectadoEn: entrada.detectadoEn,
  });
  exigirSinFaltas(erroresDePasivoDetectado(datos, deps.concesion, ahora));
  // La empresa es la del usuario, nunca la del cuerpo; la línea y el ramal tienen que estar en su alcance.
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", ubicacionDe(empresa, datos));
  await ubicarTramo(deps.db, datos);

  const id = nuevoId("pdt");
  return enTransaccion(deps.db, async (trx) => {
    await trx
      .insertInto("ambiente.pasivos_detectados")
      .values({
        id,
        empresa_id: empresa,
        linea: datos.linea,
        ramal: datos.ramal,
        km_inicio: datos.kmInicio,
        km_fin: datos.kmFin,
        tipo: datos.tipo,
        descripcion: datos.descripcion,
        detectado_en: datos.detectadoEn,
        conservar_hasta: conservarHasta(deps.concesion.finDeConcesion),
        registrado_por: actorDe(usuario),
      })
      .execute();
    const fila = await consultaDePasivosDetectados(trx).where("d.id", "=", id).executeTakeFirstOrThrow();
    const pasivo = await armar(deps, trx, fila, ahora);
    await auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: auditable(pasivo),
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.pasivoDetectadoRegistrado, datos: publicado(pasivo) });
    return pasivo;
  });
}

/** Un pasivo detectado con sus coincidencias, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerPasivoDetectado(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
): Promise<PasivoDetectado> {
  const fila = await consultaDePasivosDetectados(deps.db).where("d.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return armar(deps, deps.db, fila, ahoraDe(deps));
}

export type FiltroDePasivosDetectados = {
  linea?: string;
  ramal?: string;
  /** Una clasificación, o `sin_clasificar`. */
  clasificacion?: Clasificacion | "sin_clasificar";
  despuesDe?: string;
  limite?: number;
};

/** Pasivos detectados que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarPasivosDetectados(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDePasivosDetectados = {},
): Promise<{ pasivos: ResumenDePasivoDetectado[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDePasivosDetectados(deps.db)
    .where(condicionDeAlcance(alcance, "d"))
    .orderBy("d.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("d.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("d.ramal", "=", filtro.ramal);
  if (filtro.clasificacion === "sin_clasificar") consulta = consulta.where("d.clasificacion", "is", null);
  else if (filtro.clasificacion) consulta = consulta.where("d.clasificacion", "=", filtro.clasificacion);
  if (filtro.despuesDe) consulta = consulta.where("d.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  const ahora = ahoraDe(deps);
  return {
    pasivos: pagina.map((fila) => resumenDe(fila, ahora)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Edición de un pasivo detectado (no de su clasificación). La empresa no cambia nunca; si cambian la línea o el ramal,
 * el usuario también tiene que poder escribir en la ubicación nueva. Un «incluido en la línea de base» no cambia de
 * línea ni de ramal: su vínculo es con un pasivo de ese ramal. Con una versión vieja, 409.
 */
export async function editarPasivoDetectado(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDePasivoDetectado,
): Promise<PasivoDetectado> {
  const ahora = ahoraDe(deps);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDePasivosDetectados(trx).where("d.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (cambios.version !== fila.version) throw versionCambiada();

    const antes = datosDe(fila);
    const { version: _, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const despues = limpiar({ ...antes, ...definidos });
    exigirSinFaltas(erroresDePasivoDetectado(despues, deps.concesion, ahora));
    // Mismo instante escrito de otra forma: no es un cambio.
    if (new Date(despues.detectadoEn).getTime() === new Date(antes.detectadoEn).getTime()) {
      despues.detectadoEn = antes.detectadoEn;
    }
    const cambiados = camposCambiados(antes, despues);
    if (cambiados.length === 0) return armar(deps, trx, fila, ahora);

    const mueve = despues.linea !== antes.linea || despues.ramal !== antes.ramal;
    if (mueve) {
      exigir(usuario, "escribir", ubicacionDe(fila.empresa_id, despues));
      if (fila.clasificacion === "incluido_en_linea_de_base") {
        exigirSinFaltas([
          {
            campo: "ramal",
            mensaje: "Un pasivo incluido en la línea de base no cambia de línea ni de ramal: reclasificalo antes",
          },
        ]);
      }
    }
    if (["linea", "ramal", "kmInicio", "kmFin", "detectadoEn"].some((campo) => cambiados.includes(campo))) {
      await ubicarTramo(trx, despues);
    }

    const anterior = resumenDe(fila, ahora);
    await trx
      .updateTable("ambiente.pasivos_detectados")
      .set({
        linea: despues.linea,
        ramal: despues.ramal,
        km_inicio: despues.kmInicio,
        km_fin: despues.kmFin,
        tipo: despues.tipo,
        descripcion: despues.descripcion,
        detectado_en: despues.detectadoEn,
        // REQ-AMB-007: el reloj del aviso corre desde la detección; si la detección cambia, el vencimiento también.
        ...(fila.clasificacion === "preexistente_no_conocido"
          ? { aviso_vence_en: vencimientoDelAviso(new Date(despues.detectadoEn)) }
          : {}),
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    // REQ-AMB-008: su plan de remediación, si lo tiene, lo sigue a la ubicación nueva.
    if (mueve) {
      const ubicacion = { linea: despues.linea, ramal: despues.ramal };
      await seguirAlPasivo(trx, usuario, id, ubicacion, fechaArgentina(ahora));
    }
    const nueva = await consultaDePasivosDetectados(trx).where("d.id", "=", id).executeTakeFirstOrThrow();
    const pasivo = await armar(deps, trx, nueva, ahora);
    await auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: auditable(pasivo),
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.pasivoDetectadoActualizado,
      datos: { ...publicado(pasivo), cambios: cambiados, version: pasivo.version },
    });
    return pasivo;
  });
}

/**
 * Clasifica un pasivo detectado contra la línea de base aprobada (REQ-AMB-006): una de tres, con fundamento, y queda en
 * la auditoría con el antes y el después. Sin línea de base aprobada, nada se clasifica como «incluido en la línea de
 * base». «Preexistente no conocido» abre el reloj del aviso a la AC (REQ-AMB-007). Se puede reclasificar con la
 * versión vigente: cada clasificación queda auditada.
 */
export async function clasificarPasivoDetectado(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  pedido: PedidoDeClasificacion,
): Promise<PasivoDetectado> {
  const ahora = ahoraDe(deps);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDePasivosDetectados(trx).where("d.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (pedido.version !== fila.version) throw versionCambiada();

    const aprobada = await lineaDeBaseAprobada(trx, fila.empresa_id, fila.linea);
    exigirSinFaltas(
      erroresDeClasificacion(pedido, {
        ramal: fila.ramal,
        lineaDeBaseAprobada: aprobada !== null,
        pasivosDeLaBase: aprobada?.pasivos ?? [],
      }),
    );
    const clasificacion = pedido.clasificacion as Clasificacion;
    // REQ-AMB-008: un pasivo con plan de remediación no sale de «a cargo del concesionario» por una reclasificación.
    if (!aCargoDelConcesionario(clasificacion) && (await tienePlanDeRemediacion(trx, id))) {
      exigirSinFaltas([
        {
          campo: "clasificacion",
          mensaje: "Tiene plan de remediación a cargo del concesionario: no se reclasifica fuera de su cargo",
        },
      ]);
    }
    const incluido = clasificacion === "incluido_en_linea_de_base";

    const anterior = resumenDe(fila, ahora);
    await trx
      .updateTable("ambiente.pasivos_detectados")
      .set({
        clasificacion,
        fundamento: pedido.fundamento.trim(),
        pasivo_linea_base_id: incluido ? (pedido.pasivoLineaBaseId ?? null) : null,
        version_linea_base_id: incluido ? (aprobada?.versionId ?? null) : null,
        clasificado_por: actorDe(usuario),
        clasificado_en: ahora,
        aviso_vence_en:
          clasificacion === "preexistente_no_conocido" ? vencimientoDelAviso(new Date(fila.detectado_en)) : null,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const nueva = await consultaDePasivosDetectados(trx).where("d.id", "=", id).executeTakeFirstOrThrow();
    const pasivo = await armar(deps, trx, nueva, ahora);
    await auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "clasificar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: auditable(pasivo),
    });
    const datos: DatosPasivoDetectadoClasificado = {
      ...publicado(pasivo),
      clasificacion,
      clasificacionAnterior: anterior.clasificacion,
      fundamento: pasivo.fundamento as string,
      version: pasivo.version,
    };
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.pasivoDetectadoClasificado, datos });
    return pasivo;
  });
}
