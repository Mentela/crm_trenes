// Revisar los sucesos registrados antes de cargar la red (T1-442; REQ-RED-001; circular 5, C62; contrato 24.3). Un suceso
// guarda si su ubicación cae fuera de la concesión según la red que había al registrarlo; si la red se carga después, queda
// marcado aunque no lo esté. Una persona ve cuáles cambiarían y a qué valor, y confirma los que vio, con un motivo. Nada se
// corrige solo: ni al cargar la red ni en una tarea del worker.
//
// - Se revisan los marcados fuera de la concesión. Para que uno esté marcado adentro, su tramo ya tenía que estar cargado.
// - Cada uno se ubica como en el alta: el puerto `ConsultasDeRed` (ADR 0009 §2), a la fecha del suceso.
// - La corrección cambia la marca y el tramo, nada más. Los relojes, las órdenes de paso, los avisos y los textos de las
//   comunicaciones no dependen de la marca y no se recalculan. Lo presentado queda como se presentó, y la vista previa dice
//   en qué figura cada suceso, de lo que el usuario ve en el resto del módulo.
// - Cada corrección deja una fila en `correcciones_de_ubicacion`, que sale en el expediente también sin los reservados: el que
//   se entrega después dice qué cambió y cuándo respecto de uno entregado antes (contrato 7.6.4.2).
//
// Autorización (contrato 7.2.10.2): permiso de escritura y alcance sobre toda la línea, además del suceso.
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { fechaCivilAR } from "@crm/plazos";
import type { TramoDeLaUbicacion } from "@crm/red-ferroviaria/contratos";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import {
  DOCUMENTOS_EN_QUE_FIGURA,
  type DocumentoEnQueFigura,
  type ImpedimentoDeLaCorreccion,
  impedimentoDeLaCorreccion,
  SUCESOS_POR_REVISION,
  validarMotivoDeLaCorreccion,
} from "../dominio/revisionDeUbicaciones.ts";
import { fotosDeSucesos, registrarCambiosDelSuceso } from "./cambiosDelSuceso.ts";
import { actorDe, condicionDe, enFoto, exigirAlta, type Trx, veTodasLasEmpresas } from "./comun.ts";
import { enviadoOVisible, veLoEmitidoSinEnviar } from "./documentosEnviados.ts";
import { esConcesionarioDelSuceso } from "./exportacion.ts";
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
  /**
   * De esos, los que constan enviados: un parte o un registro emitido puede no tener un envío que valga. Null en
   * `pedido_de_autoridad`: la fila se guarda igual si una evidencia no coincidía con su huella y no se entregó nada.
   */
  enviados: number | null;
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
  /** Lo que el usuario no ve en el resto del módulo, haya o no documentos: `figuraEn` no dice nada de esos tipos. */
  noSeMuestran: DocumentoEnQueFigura[];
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

/**
 * Busca el tramo que contiene hoy la ubicación de un suceso a su fecha, o null si sigue fuera de la concesión. Vale para una
 * transacción: a la red le pregunta una sola vez por cada ramal, km y fecha.
 */
function buscadorDeTramos(deps: DependenciasDeSucesos, trx: Trx) {
  const vistos = new Map<string, TramoDeLaUbicacion | null>();
  return async (suceso: Suceso): Promise<TramoDeLaUbicacion | null> => {
    const lugar = JSON.stringify([suceso.ramal, suceso.km, fechaCivilAR(new Date(suceso.horaSuceso))]);
    const visto = vistos.get(lugar);
    if (visto !== undefined) return visto;
    const ubicacion = await ubicacionEnLaRed(deps, trx, suceso);
    const tramo = ubicacion.dentro ? ubicacion.tramo : null;
    vistos.set(lugar, tramo);
    return tramo;
  };
}

/**
 * Los tipos que el usuario no ve de ese suceso (contrato 7.2.10.2). Los demás los ve quien puede leer el suceso. La diferencia
 * con las demás rutas del módulo: no mira la línea del documento. Si el suceso cambió de línea después de emitido un parte o un
 * registro, quien ve entera solo la línea nueva se entera de que figura en uno de la otra: el tipo, la cantidad y si se envió.
 */
function queNoVe(usuario: Usuario, suceso: Pick<Suceso, "empresaId">): DocumentoEnQueFigura[] {
  const veLosDocumentosALaCnrt = veTodasLasEmpresas(usuario.alcance);
  return DOCUMENTOS_EN_QUE_FIGURA.filter((documento) => {
    // El parte y el registro llevan sucesos de todas las empresas de la línea: `documentosALaCnrt.ts`.
    if (documento === "parte_diario" || documento === "registro_semestral") return !veLosDocumentosALaCnrt;
    // Contrato 7.6.4.2: el expediente para la autoridad lo arma solo el concesionario del suceso (`exportacion.ts`).
    if (documento === "pedido_de_autoridad") return !esConcesionarioDelSuceso(usuario, suceso.empresaId);
    return false;
  });
}

/** Un suceso de la vista previa, antes de buscar en qué figura. */
type SinFigurar = Omit<SucesoPorRevisar, "figuraEn" | "noSeMuestran">;

/**
 * Suma a cada suceso en qué figura, solo tipos y cantidades: ni a quién se envió, ni qué decía, ni quién lo pidió (Ley
 * 25.326). Lo que el usuario no ve no se consulta: va en `noSeMuestran`, con el mismo valor haya o no documentos. Los pedidos
 * de una autoridad anteriores a la migración 0033 (T1-473) no se cuentan: quedaron solo en la auditoría, de otro esquema. Un
 * parte o un registro emitido que no consta como mandado se cuenta solo para el concesionario (T1-495 y T1-553).
 */
async function conLoQueLosLleva(
  trx: Trx,
  usuario: Usuario,
  sucesos: readonly SinFigurar[],
): Promise<SucesoPorRevisar[]> {
  const completos = sucesos.map((s) => ({ ...s, figuraEn: [] as FiguraEn[], noSeMuestran: queNoVe(usuario, s) }));
  if (completos.length === 0) return completos;
  const ids = completos.map((s) => s.id);
  const queVen = (documento: DocumentoEnQueFigura) =>
    completos.filter((s) => !s.noSeMuestran.includes(documento)).map((s) => s.id);
  const { rows } = await sql<FiguraEn & { suceso_id: string }>`
    select suceso_id, documento, count(*)::int as cantidad,
      case when documento <> 'pedido_de_autoridad' then (count(*) filter (where enviado))::int end as enviados from (
      select e.id as suceso_id, d.tipo as documento, exists (
          select 1 from sucesos.envios_a_la_cnrt v where v.documento_id = d.id
            and not exists (select 1 from sucesos.anulaciones_de_envio_a_la_cnrt a where a.envio_id = v.id)) as enviado
        from sucesos.documentos_a_la_cnrt d cross join lateral jsonb_array_elements_text(d.sucesos) as e (id)
        where ((d.tipo = 'parte_diario' and e.id = any(${queVen("parte_diario")}))
          or (d.tipo = 'registro_semestral' and e.id = any(${queVen("registro_semestral")})))
          and ${enviadoOVisible(veLoEmitidoSinEnviar(usuario), sql.ref("d.id"))}
      union all select suceso_id, 'comunicacion', true from sucesos.comunicaciones_del_suceso
        where suceso_id = any(${ids}) and enviada_en is not null
      union all select suceso_id, 'aviso', true from sucesos.avisos_del_suceso
        where suceso_id = any(${ids}) and enviado_en is not null
      union all select suceso_id, 'aviso_de_demanda', true from sucesos.demandas_del_suceso
        where suceso_id = any(${ids}) and aviso_enviado_en is not null
      union all select suceso_id, 'expediente_presentado', true from sucesos.expedientes_del_suceso
        where suceso_id = any(${ids}) and presentado_en is not null
      union all select suceso_id, 'pedido_de_autoridad', null from sucesos.textos_de_la_auditoria
        where suceso_id = any(${queVen("pedido_de_autoridad")}) and tipo = 'acceso' and campo = 'autoridad'
    ) f group by suceso_id, documento order by suceso_id, documento collate "C"`.execute(trx);
  const porId = new Map(completos.map((s) => [s.id, s]));
  for (const { suceso_id, ...figura } of rows) porId.get(suceso_id)?.figuraEn.push(figura);
  return completos;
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
    const tramoDe = buscadorDeTramos(deps, trx);
    const cambian: SinFigurar[] = [];
    for (const suceso of pagina) {
      const tramo = await tramoDe(suceso);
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
    return {
      sucesos: await conLoQueLosLleva(trx, usuario, cambian),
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
function porQueNo(suceso: Suceso, visto: SucesoVisto, tramo: TramoDeLaUbicacion | null) {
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
 * el lugar de cada uno, y no se corrige ninguno. De cada uno, en una transacción: la marca y el tramo nuevos, su fila en
 * `correcciones_de_ubicacion`, el motivo en su tabla, la auditoría con el valor anterior, el nuevo, quién y cuándo, y `sucesos.suceso-actualizado`.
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
    const tramoDe = buscadorDeTramos(deps, trx);
    const errores: { campo: string; mensaje: string }[] = [];
    for (const [i, visto] of pedido.sucesos.entries()) {
      const suceso = sucesos.get(visto.id) as Suceso;
      const mensaje = porQueNo(suceso, visto, await tramoDe(suceso));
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
    const antes = await fotosDeSucesos(trx, ids);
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
    const corregidas = (await consultaDeSucesos(trx).where("s.id", "in", ids).orderBy("s.id").execute()).map(sucesoDe);
    await trx
      .insertInto("sucesos.correcciones_de_ubicacion")
      .values(
        corregidas.map((suceso) => {
          const anterior = sucesos.get(suceso.id) as Suceso;
          return {
            id: nuevoId("cdu"),
            suceso_id: suceso.id,
            version: suceso.version,
            fuera_de_la_concesion_anterior: anterior.fueraDeLaConcesion,
            fuera_de_la_concesion_nueva: suceso.fueraDeLaConcesion,
            tramo_anterior: anterior.tramoId,
            tramo_nuevo: suceso.tramoId,
            conservar_hasta: suceso.conservarHasta,
          };
        }),
      )
      .execute();
    // También en la lista de lo que cambió desde el alta (T1-496): tiene que estar completa por sí sola.
    const guardados = await registrarCambiosDelSuceso(trx, antes);
    // La auditoría va al final: toma la cabeza de la cadena y frena a las demás escrituras.
    const corregidos: UbicacionCorregida[] = [];
    for (const suceso of corregidas) {
      const { id, numero, version } = suceso;
      const anterior = sucesos.get(id) as Suceso;
      await auditarCambio(trx, {
        actor: actorDe(usuario),
        accion: "modificar",
        recurso: recursoDelSuceso(id),
        de: "suceso",
        cambios: guardados.get(id) ?? [],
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
