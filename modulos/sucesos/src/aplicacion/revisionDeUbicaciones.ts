// Revisar los sucesos registrados antes de cargar la red (T1-442; REQ-RED-001; circular 5, C62; contrato 24.3). Un suceso
// guarda si su ubicación cae fuera de la concesión según la red que había al registrarlo; si la red se carga después, queda
// marcado aunque no lo esté. Una persona ve cuáles cambiarían y a qué valor, y confirma los que vio, con un motivo. Nada se
// corrige solo: ni al cargar la red ni en una tarea del worker.
//
// - Se revisan los marcados fuera de la concesión. Para que uno esté marcado adentro, su tramo ya tenía que estar cargado.
// - Cada uno se ubica como en el alta: el puerto `ConsultasDeRed` (ADR 0009 §2), a la fecha del suceso.
// - La corrección cambia la marca y el tramo, nada más. Los relojes, las órdenes de paso, los avisos y los textos de las
//   comunicaciones no dependen de la marca y no se recalculan. Lo presentado queda como se presentó, y la vista previa dice
//   en qué figura cada suceso.
//
// Autorización (contrato 7.2.10.2): permiso de escritura y alcance sobre toda la línea, además del suceso.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import {
  type DocumentoEnQueFigura,
  type ImpedimentoDeLaCorreccion,
  impedimentoDeLaCorreccion,
  SUCESOS_POR_REVISION,
  validarMotivoDeLaCorreccion,
} from "../dominio/revisionDeUbicaciones.ts";
import { actorDe, condicionDe, enFoto, exigirAlta, type Trx } from "./comun.ts";
import {
  alcanceDe,
  consultaDeSucesos,
  type DependenciasDeSucesos,
  fotoDe,
  recursoDelSuceso,
  type Suceso,
  sucesoDe,
  ubicacionEnLaRed,
} from "./sucesos.ts";
import { auditarCambio } from "./textosDeLaAuditoria.ts";

/** Lo que se corrige: la marca y el tramo que contiene la ubicación a la fecha del suceso. */
export type UbicacionRevisada = Pick<Suceso, "fueraDeLaConcesion" | "tramoId">;

export type FiguraEn = {
  documento: DocumentoEnQueFigura;
  cantidad: number;
  /** De esos, los que constan enviados: un parte o un registro emitido puede no tener un envío que valga. */
  enviados: number;
};

export type SucesoPorRevisar = Pick<
  Suceso,
  "id" | "numero" | "empresaId" | "linea" | "ramal" | "km" | "horaSuceso" | "estado" | "version"
> & {
  actual: UbicacionRevisada;
  propuesto: { fueraDeLaConcesion: false; tramoId: string };
  tramo: { linea: string; ramal: string; kmDesde: number; kmHasta: number };
  /** Por qué se muestra y no se corrige, o null si se puede confirmar. */
  impedimento: ImpedimentoDeLaCorreccion | null;
  figuraEn: FiguraEn[];
};

export type PaginaDeLaRevision = {
  /** Los de la página que cambiarían. */
  sucesos: SucesoPorRevisar[];
  /** Cuántos marcados fuera de la concesión se miraron en la página: los que no están en `sucesos` siguen afuera. */
  revisados: number;
  siguiente: string | null;
};

const ubicacionDe = (s: Suceso): UbicacionRevisada => ({
  fueraDeLaConcesion: s.fueraDeLaConcesion,
  tramoId: s.tramoId,
});

/** El tramo que contiene hoy la ubicación del suceso a su fecha, o null si sigue fuera de la concesión. */
async function tramoDelSuceso(deps: DependenciasDeSucesos, trx: Trx, suceso: Suceso) {
  const ubicacion = await ubicacionEnLaRed(deps, trx, suceso);
  return ubicacion.dentro ? ubicacion.tramo : null;
}

/** En qué figura cada suceso, solo tipos y cantidades: ni a quién se envió, ni qué decía, ni quién lo pidió (Ley 25.326). */
async function figuranEn(trx: Trx, ids: readonly string[]): Promise<Map<string, FiguraEn[]>> {
  const figuran = new Map<string, FiguraEn[]>();
  if (ids.length === 0) return figuran;
  const { rows } = await sql<FiguraEn & { suceso_id: string }>`
    select suceso_id, documento, count(*)::int as cantidad, (count(*) filter (where enviado))::int as enviados from (
      select e.id as suceso_id, d.tipo as documento, exists (
          select 1 from sucesos.envios_a_la_cnrt v where v.documento_id = d.id
            and not exists (select 1 from sucesos.anulaciones_de_envio_a_la_cnrt a where a.envio_id = v.id)) as enviado
        from sucesos.documentos_a_la_cnrt d cross join lateral jsonb_array_elements_text(d.sucesos) as e (id)
        where e.id = any(${ids})
      union all select suceso_id, 'comunicacion', true from sucesos.comunicaciones_del_suceso
        where suceso_id = any(${ids}) and enviada_en is not null
      union all select suceso_id, 'aviso', true from sucesos.avisos_del_suceso
        where suceso_id = any(${ids}) and enviado_en is not null
      union all select suceso_id, 'aviso_de_demanda', true from sucesos.demandas_del_suceso
        where suceso_id = any(${ids}) and aviso_enviado_en is not null
      union all select suceso_id, 'expediente_presentado', true from sucesos.expedientes_del_suceso
        where suceso_id = any(${ids}) and presentado_en is not null
      union all select suceso_id, 'pedido_de_autoridad', true from sucesos.textos_de_la_auditoria
        where suceso_id = any(${ids}) and tipo = 'acceso' and campo = 'autoridad'
    ) f group by suceso_id, documento order by suceso_id, documento collate "C"`.execute(trx);
  for (const { suceso_id, ...figura } of rows) figuran.set(suceso_id, [...(figuran.get(suceso_id) ?? []), figura]);
  return figuran;
}

/**
 * La vista previa: de los sucesos de la línea marcados fuera de la concesión, los que hoy caen adentro, con el valor de
 * ahora y el propuesto. Corre en una transacción de solo lectura: no puede escribir. Por páginas, en orden de id.
 */
export async function revisarUbicaciones(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  pedido: { linea: string; despuesDe?: string; limite?: number },
): Promise<PaginaDeLaRevision> {
  exigirAlta(usuario, { linea: pedido.linea });
  const limite = pedido.limite ?? SUCESOS_POR_REVISION;
  return enFoto(deps, async (trx) => {
    let consulta = consultaDeSucesos(trx)
      .where(condicionDe(usuario, "escribir", "s", { ramal: true }))
      .where("s.linea", "=", pedido.linea)
      .where("s.fuera_de_la_concesion", "=", true)
      .orderBy("s.id")
      .limit(limite + 1);
    if (pedido.despuesDe) consulta = consulta.where("s.id", ">", pedido.despuesDe);
    const filas = await consulta.execute();
    const pagina = filas.slice(0, limite).map(sucesoDe);
    const cambian: Omit<SucesoPorRevisar, "figuraEn">[] = [];
    for (const suceso of pagina) {
      const tramo = await tramoDelSuceso(deps, trx, suceso);
      if (!tramo) continue;
      const { id, numero, empresaId, linea, ramal, km, horaSuceso, estado, version } = suceso;
      cambian.push({
        ...{ id, numero, empresaId, linea, ramal, km, horaSuceso, estado, version },
        actual: ubicacionDe(suceso),
        propuesto: { fueraDeLaConcesion: false, tramoId: tramo.tramoId },
        tramo: { linea: tramo.linea, ramal: tramo.ramal, kmDesde: tramo.kmDesde, kmHasta: tramo.kmHasta },
        impedimento: impedimentoDeLaCorreccion(suceso, tramo),
      });
    }
    const figuran = await figuranEn(
      trx,
      cambian.map((s) => s.id),
    );
    return {
      sucesos: cambian.map((s) => ({ ...s, figuraEn: figuran.get(s.id) ?? [] })),
      revisados: pagina.length,
      siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
    };
  });
}

/** Un suceso como se lo vio en la vista previa: su versión y el tramo propuesto. */
export type SucesoVisto = { id: string; version: number; tramoId: string };

export type CorreccionDeUbicaciones = { motivo: string; sucesos: SucesoVisto[] };

export type UbicacionCorregida = {
  id: string;
  numero: string;
  version: number;
  anterior: UbicacionRevisada;
  nuevo: UbicacionRevisada;
};

/** Los sucesos pedidos, en orden de id; 404 si alguno no existe o está fuera del alcance, sin decir cuál de las dos. */
async function autorizados(trx: Trx, usuario: Usuario, ids: readonly string[], bloquear: boolean) {
  // En orden de id: dos confirmaciones con los mismos sucesos se esperan, no se traban.
  const consulta = consultaDeSucesos(trx).where("s.id", "in", ids).orderBy("s.id");
  const filas = new Map((await (bloquear ? consulta.forUpdate() : consulta).execute()).map((f) => [f.id, f]));
  return new Map(
    ids.map((id) => {
      const fila = filas.get(id);
      if (!fila) throw noEncontrado("Suceso", id);
      exigir(usuario, "escribir", alcanceDe(fila));
      const { empresa_id: empresa, linea } = fila;
      exigir(usuario, "escribir", { tipo: "Línea", id: linea, empresa, linea });
      return [id, sucesoDe(fila)] as const;
    }),
  );
}

/** Por qué no se corrige lo que se confirmó, o null si sigue como se vio. */
function porQueNo(suceso: Suceso, visto: SucesoVisto, tramo: Awaited<ReturnType<typeof tramoDelSuceso>>) {
  if (suceso.version !== visto.version) return "Cambió desde la vista previa";
  if (!suceso.fueraDeLaConcesion) return "Ya no está marcado fuera de la concesión";
  if (tramo?.tramoId !== visto.tramoId) return "La red cambió desde la vista previa";
  const impedimento = impedimentoDeLaCorreccion(suceso, tramo);
  if (impedimento === "cerrado") return "Está cerrado y no cambia más";
  if (impedimento) return "El ramal es de otra línea: se corrige editando el suceso";
  return null;
}

/**
 * La confirmación: corrige los sucesos que la persona vio. Si uno cambió desde la vista previa (el suceso o la red), 409 con
 * el lugar de cada uno, y no se corrige ninguno. De cada uno, en una transacción: la marca y el tramo nuevos, el motivo en
 * su tabla, la auditoría con el valor anterior, el nuevo, quién y cuándo, y `sucesos.suceso-actualizado`.
 */
export async function corregirUbicaciones(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  pedido: CorreccionDeUbicaciones,
): Promise<{ corregidos: UbicacionCorregida[] }> {
  const motivo = validarMotivoDeLaCorreccion(pedido.motivo);
  const ids = pedido.sucesos.map((s) => s.id);
  const repetido = ids.findIndex((id, i) => ids.indexOf(id) !== i);
  if (repetido >= 0) {
    throw new ErrorDeDominio({
      codigo: "validacion",
      titulo: "Un suceso está dos veces",
      estado: 422,
      errores: [{ campo: `sucesos/${repetido}`, mensaje: "Va una sola vez" }],
    });
  }
  return enTransaccion(deps.db, async (trx) => {
    // El orden de `BloqueoDelSuceso` (delSuceso.ts): autoriza sin bloquear, así quien no los ve recibe 404 sin esperar;
    // después los bloquea y vuelve a autorizar.
    await autorizados(trx, usuario, ids, false);
    const sucesos = await autorizados(trx, usuario, ids, true);
    const errores: { campo: string; mensaje: string }[] = [];
    for (const [i, visto] of pedido.sucesos.entries()) {
      const suceso = sucesos.get(visto.id) as Suceso;
      const mensaje = porQueNo(suceso, visto, await tramoDelSuceso(deps, trx, suceso));
      if (mensaje) errores.push({ campo: `sucesos/${i}`, mensaje });
    }
    if (errores.length > 0) {
      throw new ErrorDeDominio({
        codigo: "revision-desactualizada",
        titulo: "Algún suceso no está como en la vista previa",
        estado: 409,
        detalle: "No se corrigió ninguno: volvé a pedir la vista previa",
        errores,
      });
    }
    for (const { id, tramoId } of pedido.sucesos) {
      await trx
        .updateTable("sucesos.sucesos")
        .set({
          fuera_de_la_concesion: false,
          tramo_id: tramoId,
          version: sql<number>`version + 1`,
          actualizado_en: sql<Date>`now()`,
        })
        .where("id", "=", id)
        .execute();
    }
    // La auditoría va al final: toma la cabeza de la cadena y frena a las demás escrituras.
    const corregidas = await consultaDeSucesos(trx).where("s.id", "in", ids).orderBy("s.id").execute();
    const corregidos: UbicacionCorregida[] = [];
    for (const suceso of corregidas.map(sucesoDe)) {
      const { id, numero, version } = suceso;
      const anterior = sucesos.get(id) as Suceso;
      await auditarCambio(trx, {
        actor: actorDe(usuario),
        accion: "modificar",
        recurso: recursoDelSuceso(id),
        de: "suceso",
        origen: { tabla: "sucesos", id },
        dueno: { sucesoId: id },
        antes: anterior,
        despues: suceso,
        motivo,
      });
      await publicar(trx, {
        ...EVENTOS_DE_SUCESOS.sucesoActualizado,
        datos: { ...fotoDe(suceso), cambios: ["fueraDeLaConcesion", "tramoId"] },
      });
      corregidos.push({ id, numero, version, anterior: ubicacionDe(anterior), nuevo: ubicacionDe(suceso) });
    }
    return { corregidos };
  });
}
