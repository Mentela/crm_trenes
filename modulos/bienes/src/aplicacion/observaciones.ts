// Casos de uso de las observaciones y discrepancias del concesionario sobre el estado de los bienes transferidos
// (REQ-BIE-005; contrato 6.1.3, 6.1.5 y 6.3.5). Toda escritura va en una transacción que también audita y publica el
// evento (outbox). Una observación no se edita ni se borra (es la constancia de lo observado): solo se le suman fotos,
// y nada de eso después del cierre del informe inicial de la línea (T1-76, `informesConjuntos.ts`).
//
// Autorización por recurso (contrato 7.2.10.2): una observación se autoriza a través de su bien (empresa, línea y ramal
// actuales), como el relevamiento; el alta toma la empresa del usuario; el listado filtra el alcance en SQL.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosObservacion, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import {
  type DatoDelAnexo,
  type EntradaDeObservacion,
  exigirInformeAbierto,
  type FotoDeObservacion,
  validarFotos,
  validarObservacion,
} from "../dominio/observacion.ts";
import { exigirBienTransferido } from "../dominio/relevamiento.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import {
  alcanceDeLectura,
  type BienDeReferencia,
  bienAutorizado,
  type Db,
  exigirEmpresaDelUsuario,
  instante,
  limiteDeListado,
  type Trx,
} from "./comun.ts";

/** Una foto de la observación, con quién la cargó y cuándo. */
export type FotoGuardada = FotoDeObservacion & { id: string; registradaPor: string; registradaEn: string };

/** Una observación tal como la devuelven las rutas. */
export type Observacion = {
  id: string;
  bienId: string;
  empresaId: string;
  texto: string;
  datoDelAnexo: DatoDelAnexo;
  pideDesafectacion: boolean;
  fotos: FotoGuardada[];
  registradaPor: string;
  registradaEn: string;
};

export type NuevaObservacion = EntradaDeObservacion & { bienId: string };

export type FotosNuevas = { fotos: NonNullable<EntradaDeObservacion["fotos"]> };

export type FiltroDeObservaciones = {
  bienId?: string;
  linea?: string;
  ramal?: string;
  despuesDe?: string;
  limite?: number;
};

const TIPO = "Observacion";
const recurso = (id: string) => `bienes.observacion/${id}`;

/**
 * Toma el candado del informe inicial de la empresa y la línea y dice si ya se cerró. El cierre toma el mismo candado:
 * una observación y el cierre de su línea no se cruzan (contrato 6.3.5).
 */
export async function candadoDelInforme(trx: Trx, empresa: string, linea: string): Promise<boolean> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`bienes.informe-conjunto/${empresa}/${linea}`}, 0))`.execute(
    trx,
  );
  const cerrado = await trx
    .selectFrom("bienes.informes_conjuntos")
    .select("id")
    .where("empresa_id", "=", empresa)
    .where("linea", "=", linea)
    .executeTakeFirst();
  return cerrado !== undefined;
}

/** Las observaciones con sus fotos (en el orden en que se cargaron), en orden de id. */
export async function observacionesPorId(db: Db | Trx, ids: readonly string[]): Promise<Observacion[]> {
  if (ids.length === 0) return [];
  const filas = await db
    .selectFrom("bienes.observaciones")
    .selectAll()
    .where("id", "in", [...ids])
    .orderBy("id")
    .execute();
  const fotos = await db
    .selectFrom("bienes.fotos_de_observacion")
    .select([
      "id",
      "observacion_id",
      "empresa_id",
      "huella",
      "nombre",
      "autor",
      "capturada_en",
      "registrada_por",
      "registrada_en",
    ])
    .where("observacion_id", "in", [...ids])
    .orderBy("secuencia")
    .execute();
  return filas.map((f) => ({
    id: f.id,
    bienId: f.bien_id,
    empresaId: f.empresa_id,
    texto: f.texto,
    datoDelAnexo: { campo: f.anexo_campo, valor: f.anexo_valor },
    pideDesafectacion: f.pide_desafectacion,
    fotos: fotos
      .filter((foto) => foto.observacion_id === f.id && foto.empresa_id === f.empresa_id)
      .map((foto) => ({
        id: foto.id,
        huella: foto.huella,
        nombre: foto.nombre,
        autor: foto.autor,
        capturadaEn: instante(foto.capturada_en),
        registradaPor: foto.registrada_por,
        registradaEn: instante(foto.registrada_en),
      })),
    registradaPor: f.registrada_por,
    registradaEn: instante(f.registrada_en),
  }));
}

/** Las observaciones de unos bienes de una empresa (para el informe conjunto), en orden de id. */
export async function observacionesDeBienes(
  db: Db | Trx,
  empresa: string,
  bienIds: readonly string[],
): Promise<Observacion[]> {
  if (bienIds.length === 0) return [];
  const filas = await db
    .selectFrom("bienes.observaciones")
    .select("id")
    .where("empresa_id", "=", empresa)
    .where("bien_id", "in", [...bienIds])
    .execute();
  return observacionesPorId(
    db,
    filas.map((f) => f.id),
  );
}

const sinRegistro = ({ id: _, registradaPor: __, registradaEn: ___, ...foto }: FotoGuardada) => foto;

const publicada = (o: Observacion, autor: string): DatosObservacion => ({
  observacionId: o.id,
  bienId: o.bienId,
  empresaId: o.empresaId,
  texto: o.texto,
  datoDelAnexo: o.datoDelAnexo,
  pideDesafectacion: o.pideDesafectacion,
  fotos: o.fotos.map(sinRegistro),
  autor,
});

async function guardarFotos(
  trx: Trx,
  usuario: Usuario,
  observacionId: string,
  empresa: string,
  fotos: FotoDeObservacion[],
  ahora: Date,
) {
  if (fotos.length === 0) return;
  await trx
    .insertInto("bienes.fotos_de_observacion")
    .values(
      fotos.map((foto) => ({
        id: nuevoId("fob"),
        observacion_id: observacionId,
        empresa_id: empresa,
        huella: foto.huella,
        nombre: foto.nombre,
        autor: foto.autor,
        capturada_en: foto.capturadaEn,
        registrada_por: actorDe(usuario),
        registrada_en: ahora,
      })),
    )
    .execute();
}

/** La línea del informe cerrado en que entró el bien, si entró en alguno (T1-133). */
async function lineaDelInformeCerrado(trx: Trx, bien: BienDeReferencia): Promise<string | null> {
  const fila = await trx
    .selectFrom("bienes.bienes_de_informe_conjunto")
    .select("linea")
    .where("empresa_id", "=", bien.empresaId)
    .where("bien_id", "=", bien.id)
    .executeTakeFirst();
  return fila?.linea ?? null;
}

/**
 * Contrato 6.3.5: un bien que entró a un informe cerrado ya tuvo su única oportunidad, cualquiera sea su línea o su
 * clase de hoy (T1-133); si no entró, tiene que ser transferido y el informe inicial de su línea actual seguir abierto.
 */
async function exigirObservable(trx: Trx, bien: BienDeReferencia): Promise<void> {
  const cerrado = await candadoDelInforme(trx, bien.empresaId, bien.linea);
  const lineaDelInforme = await lineaDelInformeCerrado(trx, bien);
  if (lineaDelInforme !== null) exigirInformeAbierto(true, lineaDelInforme);
  exigirBienTransferido(bien.clase, bien.id);
  exigirInformeAbierto(cerrado, bien.linea);
}

/**
 * Alta de una observación sobre el estado de un bien transferido (REQ-BIE-005; contrato 6.1.3 y 6.1.5): texto, dato
 * del anexo que contradice, si pide la desafectación y fotos con huella, autor y hora de captura. El bien queda «en
 * discrepancia». Cerrado el informe inicial de su línea, 422 `informe-inicial-cerrado` (contrato 6.3.5).
 */
export async function registrarObservacion(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  entrada: NuevaObservacion,
): Promise<Observacion> {
  const ahora = ahoraDe(deps);
  const { bienId, ...pedido } = entrada;
  return enTransaccion(deps.db, async (trx) => {
    const bien = await bienAutorizado(trx, usuario, "escribir", bienId, { bloquear: true });
    const empresa = exigirEmpresaDelUsuario(usuario, bien);
    await exigirObservable(trx, bien);
    const datos = validarObservacion(pedido, ahora);
    const id = nuevoId("obs");
    await trx
      .insertInto("bienes.observaciones")
      .values({
        id,
        bien_id: bien.id,
        empresa_id: empresa,
        texto: datos.texto,
        anexo_campo: datos.datoDelAnexo.campo,
        anexo_valor: datos.datoDelAnexo.valor,
        pide_desafectacion: datos.pideDesafectacion,
        registrada_por: actorDe(usuario),
        registrada_en: ahora,
      })
      .execute();
    await guardarFotos(trx, usuario, id, empresa, datos.fotos, ahora);
    const [observacion] = await observacionesPorId(trx, [id]);
    if (!observacion) throw noEncontrado(TIPO, id);
    await auditar<TablasDeBienes>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: observacion,
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.observacionRegistrada,
      datos: publicada(observacion, actorDe(usuario)),
    });
    return observacion;
  });
}

/**
 * Una observación por id, cargada a través de su bien; 404 si no existe o el bien es de otro alcance (el 404 nombra la
 * observación, no el bien). Con `bloquear`, el bien no cambia de ubicación hasta el fin de la transacción.
 */
async function observacionAutorizada(
  db: Db | Trx,
  usuario: Usuario,
  id: string,
  accion: "leer" | "escribir",
  bloquear = false,
) {
  const [observacion] = await observacionesPorId(db, [id]);
  if (!observacion) throw noEncontrado(TIPO, id);
  const bien = await bienAutorizado(db, usuario, accion, observacion.bienId, {
    bloquear,
    registro: { tipo: TIPO, id },
  });
  if (bien.empresaId !== observacion.empresaId) throw noEncontrado(TIPO, id);
  return { observacion, bien };
}

/**
 * Suma fotos a una observación (REQ-BIE-005) mientras el informe inicial de la línea siga abierto (contrato 6.3.5). La
 * observación no cambia: solo se agregan fotos, sin repetir una huella. Audita antes y después y publica las nuevas.
 */
export async function agregarFotos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  entrada: FotosNuevas,
): Promise<Observacion> {
  const ahora = ahoraDe(deps);
  return enTransaccion(deps.db, async (trx) => {
    const { observacion: pedida, bien } = await observacionAutorizada(trx, usuario, id, "escribir", true);
    // Contrato 7.2.10.2: como el alta, solo alguien de la empresa del bien suma fotos (404 como fuera del alcance).
    exigirEmpresaDelUsuario(usuario, bien);
    await exigirObservable(trx, bien);
    // Con el candado de la línea tomado: las fotos que sumó otro pedido en paralelo ya están y no se repiten.
    const [anterior = pedida] = await observacionesPorId(trx, [id]);
    const fotos = validarFotos(
      entrada.fotos,
      ahora,
      anterior.fotos.map((f) => f.huella),
    );
    await guardarFotos(trx, usuario, id, anterior.empresaId, fotos, ahora);
    const [observacion] = await observacionesPorId(trx, [id]);
    if (!observacion) throw noEncontrado(TIPO, id);
    await auditar<TablasDeBienes>(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: anterior,
      despues: observacion,
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.observacionAmpliada,
      datos: { ...publicada(observacion, actorDe(usuario)), fotos },
    });
    return observacion;
  });
}

/** Una observación; 404 si no existe o su bien es de otro alcance. */
export async function leerObservacion(deps: DependenciasDeBienes, usuario: Usuario, id: string): Promise<Observacion> {
  return (await observacionAutorizada(deps.db, usuario, id, "leer")).observacion;
}

/**
 * Las observaciones que el usuario puede ver, filtradas por el alcance en SQL sobre el bien (su empresa, línea y ramal
 * actuales) y por `bienId`, `linea` y `ramal`; paginadas por id.
 */
export async function listarObservaciones(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeObservaciones = {},
): Promise<{ observaciones: Observacion[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = deps.db
    .selectFrom("bienes.observaciones as o")
    .innerJoin("bienes.bienes as b", (j) =>
      j.onRef("b.id", "=", "o.bien_id").onRef("b.empresa_id", "=", "o.empresa_id"),
    )
    .select("o.id")
    .where(alcanceDeLectura(usuario).enAlias("b"))
    .orderBy("o.id")
    .limit(limite + 1);
  if (filtro.bienId) consulta = consulta.where("o.bien_id", "=", filtro.bienId);
  if (filtro.linea) consulta = consulta.where("b.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("b.ramal", "=", filtro.ramal);
  if (filtro.despuesDe) consulta = consulta.where("o.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    observaciones: await observacionesPorId(
      deps.db,
      pagina.map((f) => f.id),
    ),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}
