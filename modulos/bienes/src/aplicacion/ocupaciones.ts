// Casos de uso de la ocupación de los inmuebles (REQ-BIE-004; contrato 6.1.2; PBCP anexo 2 de cada línea). Toda
// escritura va en una transacción que también audita y publica el evento (outbox).
//
// La identidad del ocupante (contrato 6.1.2 iii) es un dato personal (Ley 25.326): se guarda en `bienes.ocupantes`
// (tabla `reservado`), ningún caso de uso de este archivo la devuelve ni la lee, y la auditoría guarda solo el id del
// registro, nunca el valor ni una huella suya. Solo la leen `leerOcupante` e `identidadesDeOcupantes` (T1-88), al final
// del archivo: con el rol `datos_reservados` (T1-86), dentro del alcance y con cada lectura auditada con su motivo
// (la del informe conjunto, dentro del alcance sobre el informe y no sobre la ocupación; T1-199).
//
// Autorización por recurso (contrato 7.2.10.2): una ocupación se autoriza a través de su bien y, además, por su propia
// línea y ramal (el de su zona); el alta toma la empresa del usuario; si cambia el ramal, se exige también el nuevo.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, puede, rolPermite, tieneRol, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, prohibido } from "@crm/nucleo";
import { type DatosOcupacion, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import type { Coordenadas } from "../dominio/bienes.ts";
import { fechaArgentina } from "../dominio/bienes.ts";
import {
  type CaracterDeOcupacion,
  type DatosDeOcupacion,
  type EntradaDeOcupacion,
  type EstadoDeOcupacion,
  estadoDeOcupacion,
  exigirInmueble,
  validarMotivoDeLectura,
  validarOcupacion,
  validarOcupante,
} from "../dominio/ocupacion.ts";
import type { Existencia } from "../dominio/relevamiento.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes, recursoDe } from "./bienes.ts";
import {
  alcanceDeLectura,
  type BienDeReferencia,
  bienAutorizado,
  type Db,
  exigirEmpresaDelUsuario,
  fechaDe,
  instante,
  limiteDeListado,
  registroCambiado,
  type Trx,
} from "./comun.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

/** Una ocupación tal como la devuelven las rutas: nunca lleva la identidad del ocupante. */
export type Ocupacion = DatosDeOcupacion & {
  id: string;
  bienId: string;
  empresaId: string;
  linea: string;
  ramal: string | null;
  version: number;
  registradaPor: string;
  registradaEn: string;
  actualizadaPor: string;
  actualizadaEn: string;
};

/** El alta: la ocupación y, si se conoce, la identidad del ocupante (se guarda reservada y no vuelve). */
export type NuevaOcupacion = EntradaDeOcupacion & { bienId: string; ocupante?: string | null };

/** Solo lo que cambia; `ocupante: null` borra la identidad cargada. */
export type CambiosDeOcupacion = EntradaDeOcupacion & { version: number; ocupante?: string | null };

export type FiltroDeOcupaciones = {
  bienId?: string;
  linea?: string;
  ramal?: string;
  caracter?: CaracterDeOcupacion;
  /** `true`: solo las que siguen ocupando la zona (sin fecha de liberación). */
  vigentes?: boolean;
  despuesDe?: string;
  limite?: number;
};

export type OcupacionDelInmueble = { bienId: string; estado: EstadoDeOcupacion; ocupaciones: Ocupacion[] };

const TIPO = "Ocupacion";
const recurso = (id: string) => `bienes.ocupacion/${id}`;
/** El registro reservado de la identidad del ocupante: la auditoría lo nombra solo por el id de la ocupación. */
const recursoDelOcupante = (id: string) => `bienes.ocupante/${id}`;

// Solo columnas de `bienes.ocupaciones`: fuera de la lectura auditada de T1-88, ninguna consulta de este archivo toca
// `bienes.ocupantes` para leer.
function consultaDeOcupaciones(db: Db | Trx) {
  return db
    .selectFrom("bienes.ocupaciones as o")
    .select([
      "o.id",
      "o.bien_id",
      "o.empresa_id",
      "o.linea",
      "o.ramal",
      "o.zona_poligono",
      "o.zona_ramal",
      sql<string | null>`o.zona_km_desde::text`.as("zona_km_desde"),
      sql<string | null>`o.zona_km_hasta::text`.as("zona_km_hasta"),
      "o.caracter",
      "o.detalle",
      sql<string | null>`o.desde::text`.as("desde"),
      sql<string | null>`o.liberada_el::text`.as("liberada_el"),
      "o.version",
      "o.registrada_por",
      "o.registrada_en",
      "o.actualizada_por",
      "o.actualizada_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDeOcupaciones>["executeTakeFirstOrThrow"]>>;

/** El polígono se guarda como GeoJSON (`[lon, lat]`, anillo cerrado) y se devuelve como vértices `{ lat, lon }`. */
const aGeoJson = (poligono: Coordenadas[]) => {
  const anillo = poligono.map((v) => [v.lon, v.lat]);
  const primero = anillo[0];
  return { type: "Polygon", coordinates: [primero ? [...anillo, primero] : anillo] };
};

function deGeoJson(valor: unknown): Coordenadas[] | null {
  if (valor === null || valor === undefined) return null;
  const anillo = (valor as { coordinates: number[][][] }).coordinates[0] ?? [];
  return anillo.slice(0, -1).map(([lon, lat]) => ({ lat: lat as number, lon: lon as number }));
}

function ocupacionDe(fila: Fila): Ocupacion {
  return {
    id: fila.id,
    bienId: fila.bien_id,
    empresaId: fila.empresa_id,
    linea: fila.linea,
    ramal: fila.ramal,
    zona: {
      poligono: deGeoJson(fila.zona_poligono),
      tramo:
        fila.zona_ramal === null || fila.zona_km_desde === null || fila.zona_km_hasta === null
          ? null
          : { ramal: fila.zona_ramal, kmDesde: Number(fila.zona_km_desde), kmHasta: Number(fila.zona_km_hasta) },
    },
    caracter: fila.caracter as CaracterDeOcupacion,
    detalle: fila.detalle,
    desde: fechaDe(fila.desde),
    liberadaEl: fechaDe(fila.liberada_el),
    version: fila.version,
    registradaPor: fila.registrada_por,
    registradaEn: instante(fila.registrada_en),
    actualizadaPor: fila.actualizada_por,
    actualizadaEn: instante(fila.actualizada_en),
  };
}

const datosDe = (o: Ocupacion): DatosDeOcupacion => ({
  zona: o.zona,
  caracter: o.caracter,
  detalle: o.detalle,
  desde: o.desde,
  liberadaEl: o.liberadaEl,
});

/** Lo que publican los eventos: sin el detalle, que puede nombrar a quien ocupa (T1-499; Ley 25.326). */
const publicada = (o: Ocupacion): DatosOcupacion => ({
  ocupacionId: o.id,
  bienId: o.bienId,
  empresaId: o.empresaId,
  linea: o.linea,
  ramal: o.ramal,
  version: o.version,
  zona: o.zona,
  caracter: o.caracter,
  desde: o.desde,
  liberadaEl: o.liberadaEl,
  autor: o.actualizadaPor,
});

const leerPorId = async (db: Db | Trx, id: string) => {
  const fila = await consultaDeOcupaciones(db).where("o.id", "=", id).executeTakeFirst();
  return fila ? ocupacionDe(fila) : null;
};

/**
 * La línea y el ramal de la ocupación: la línea del bien y el ramal del tramo de su zona o, si la zona es solo un
 * polígono, el del bien. El ramal del tramo tiene que ser de la línea del bien (`plataforma/red`).
 */
async function ubicacionDeLaOcupacion(trx: Trx, bien: BienDeReferencia, datos: DatosDeOcupacion) {
  const tramo = datos.zona.tramo;
  if (tramo === null) return { linea: bien.linea, ramal: bien.ramal };
  const { rows } = await sql<{ linea: string }>`select linea from red.ramales where id = ${tramo.ramal}`.execute(trx);
  if (rows[0]?.linea !== bien.linea) {
    throw new ErrorDeDominio({
      codigo: "ramal-fuera-de-la-linea",
      titulo: "El ramal no es de esa línea",
      estado: 422,
      detalle: `El ramal ${tramo.ramal} no está en la línea ${bien.linea} del inmueble`,
      errores: [{ campo: "zona/tramo/ramal", mensaje: "Ramal de la línea del inmueble" }],
    });
  }
  return { linea: bien.linea, ramal: tramo.ramal };
}

const columnasDeZona = (datos: DatosDeOcupacion) => ({
  zona_poligono: datos.zona.poligono === null ? null : JSON.stringify(aGeoJson(datos.zona.poligono)),
  zona_ramal: datos.zona.tramo?.ramal ?? null,
  zona_km_desde: datos.zona.tramo?.kmDesde ?? null,
  zona_km_hasta: datos.zona.tramo?.kmHasta ?? null,
});

/**
 * Guarda la identidad del ocupante en la tabla reservada y lo audita solo por el id del registro: ni el valor ni una
 * huella suya (un nombre o un DNI se recuperan probando candidatos contra un SHA-256 simple).
 */
async function guardarOcupante(
  trx: Trx,
  usuario: Usuario,
  ocupacionId: string,
  empresa: string,
  identidad: string | null,
  ahora: Date,
  alta: boolean,
) {
  await trx
    .insertInto("bienes.ocupantes")
    .values({
      ocupacion_id: ocupacionId,
      empresa_id: empresa,
      identidad,
      registrado_por: actorDe(usuario),
      registrado_en: ahora,
      actualizado_por: actorDe(usuario),
      actualizado_en: ahora,
    })
    .onConflict((oc) =>
      oc.column("ocupacion_id").doUpdateSet({ identidad, actualizado_por: actorDe(usuario), actualizado_en: ahora }),
    )
    .execute();
  await auditar<TablasDeBienes>(trx, {
    actor: actorDe(usuario),
    accion: alta ? "crear" : "modificar",
    recurso: recursoDelOcupante(ocupacionId),
    despues: { ocupacionId },
  });
}

/**
 * Alta de una ocupación de un inmueble (REQ-BIE-004): no se guarda sin zona ni carácter. La identidad del ocupante es
 * opcional, se guarda reservada y la respuesta no la incluye.
 */
export async function registrarOcupacion(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  entrada: NuevaOcupacion,
): Promise<Ocupacion> {
  const ahora = ahoraDe(deps);
  const { bienId, ocupante, ...pedido } = entrada;
  return enTransaccion(deps.db, async (trx) => {
    const bien = await bienAutorizado(trx, usuario, "escribir", bienId, { bloquear: true });
    const empresa = exigirEmpresaDelUsuario(usuario, bien);
    exigirInmueble(bien.tipo, bien.id);
    const datos = validarOcupacion(pedido, fechaArgentina(ahora));
    const identidad = validarOcupante(ocupante);
    const id = nuevoId("ocu");
    const ubicacion = await ubicacionDeLaOcupacion(trx, bien, datos);
    exigir(usuario, "escribir", { ...recursoDe(id, empresa, ubicacion), tipo: TIPO });

    await trx
      .insertInto("bienes.ocupaciones")
      .values({
        id,
        bien_id: bien.id,
        empresa_id: empresa,
        linea: ubicacion.linea,
        ramal: ubicacion.ramal,
        ...columnasDeZona(datos),
        caracter: datos.caracter,
        detalle: datos.detalle,
        desde: datos.desde,
        liberada_el: datos.liberadaEl,
        registrada_por: actorDe(usuario),
        registrada_en: ahora,
        actualizada_por: actorDe(usuario),
        actualizada_en: ahora,
      })
      .execute();
    const ocupacion = (await leerPorId(trx, id)) as Ocupacion;
    await auditarSinTextos(trx, {
      de: "ocupacion",
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      empresaId: empresa,
      despues: ocupacion,
    });
    if (identidad !== null) await guardarOcupante(trx, usuario, id, empresa, identidad, ahora, true);
    await publicar(trx, { ...EVENTOS_DE_BIENES.ocupacionRegistrada, datos: publicada(ocupacion) });
    return ocupacion;
  });
}

const CAMPOS = ["zona", "caracter", "detalle", "desde", "liberadaEl"] as const;

/**
 * Edición de una ocupación con control de versión (409). La empresa no cambia nunca; si cambia la línea o el ramal de
 * su zona, también se exige escribir en la ubicación nueva. `ocupante` reemplaza la identidad (o la borra con `null`)
 * sin devolverla.
 */
export async function editarOcupacion(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  cambios: CambiosDeOcupacion,
): Promise<Ocupacion> {
  const ahora = ahoraDe(deps);
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDeOcupaciones(trx).where("o.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    const anterior = ocupacionDe(fila);
    const bien = await bienAutorizado(trx, usuario, "escribir", anterior.bienId, { registro: { tipo: TIPO, id } });
    if (bien.empresaId !== anterior.empresaId) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", { ...recursoDe(id, anterior.empresaId, anterior), tipo: TIPO });
    if (cambios.version !== anterior.version) throw registroCambiado("la ocupación");

    const { version: _, ocupante, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const despues = validarOcupacion({ ...datosDe(anterior), ...definidos }, fechaArgentina(ahora));
    const identidad = ocupante === undefined ? undefined : validarOcupante(ocupante);
    const cambiados: string[] = CAMPOS.filter(
      (campo) => JSON.stringify(despues[campo]) !== JSON.stringify(datosDe(anterior)[campo]),
    );
    if (identidad !== undefined) cambiados.push("ocupante");
    if (cambiados.length === 0) return anterior;

    const ubicacion = await ubicacionDeLaOcupacion(trx, bien, despues);
    if (ubicacion.linea !== anterior.linea || ubicacion.ramal !== anterior.ramal) {
      exigir(usuario, "escribir", { ...recursoDe(id, anterior.empresaId, ubicacion), tipo: TIPO });
    }

    await trx
      .updateTable("bienes.ocupaciones")
      .set({
        linea: ubicacion.linea,
        ramal: ubicacion.ramal,
        ...columnasDeZona(despues),
        caracter: despues.caracter,
        detalle: despues.detalle,
        desde: despues.desde,
        liberada_el: despues.liberadaEl,
        version: anterior.version + 1,
        actualizada_por: actorDe(usuario),
        actualizada_en: ahora,
      })
      .where("id", "=", id)
      .execute();
    const ocupacion = (await leerPorId(trx, id)) as Ocupacion;
    await auditarSinTextos(trx, {
      de: "ocupacion",
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      empresaId: anterior.empresaId,
      antes: anterior,
      despues: ocupacion,
    });
    if (identidad !== undefined) {
      const existia = await trx
        .selectFrom("bienes.ocupantes")
        .select("ocupacion_id")
        .where("ocupacion_id", "=", id)
        .executeTakeFirst();
      await guardarOcupante(trx, usuario, id, anterior.empresaId, identidad, ahora, existia === undefined);
    }
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.ocupacionModificada,
      datos: { ...publicada(ocupacion), cambios: cambiados },
    });
    return ocupacion;
  });
}

/** Exige leer la ocupación a través de su bien y por su propia línea y ramal; si no, 404. */
async function exigirLectura(db: Db | Trx, usuario: Usuario, ocupacion: Ocupacion) {
  const bien = await bienAutorizado(db, usuario, "leer", ocupacion.bienId, {
    registro: { tipo: TIPO, id: ocupacion.id },
  });
  if (bien.empresaId !== ocupacion.empresaId) throw noEncontrado(TIPO, ocupacion.id);
  exigir(usuario, "leer", { ...recursoDe(ocupacion.id, ocupacion.empresaId, ocupacion), tipo: TIPO });
}

/** Una ocupación por id, sin la identidad del ocupante; 404 si no existe o es de otro alcance. */
export async function leerOcupacion(deps: DependenciasDeBienes, usuario: Usuario, id: string): Promise<Ocupacion> {
  const ocupacion = await leerPorId(deps.db, id);
  if (!ocupacion) throw noEncontrado(TIPO, id);
  await exigirLectura(deps.db, usuario, ocupacion);
  return ocupacion;
}

/**
 * Las ocupaciones que el usuario puede ver, filtradas por su alcance en SQL sobre la ocupación y sobre su bien, en
 * orden de id y de a páginas. Sin la identidad de los ocupantes.
 */
export async function listarOcupaciones(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeOcupaciones = {},
): Promise<{ ocupaciones: Ocupacion[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  const alcance = alcanceDeLectura(usuario);
  let consulta = consultaDeOcupaciones(deps.db)
    .innerJoin("bienes.bienes as b", (j) =>
      j.onRef("b.id", "=", "o.bien_id").onRef("b.empresa_id", "=", "o.empresa_id"),
    )
    .where(alcance.enAlias("o"))
    .where(alcance.enAlias("b"))
    .orderBy("o.id")
    .limit(limite + 1);
  if (filtro.bienId) consulta = consulta.where("o.bien_id", "=", filtro.bienId);
  if (filtro.linea) consulta = consulta.where("o.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("o.ramal", "=", filtro.ramal);
  if (filtro.caracter) consulta = consulta.where("o.caracter", "=", filtro.caracter);
  if (filtro.vigentes === true) consulta = consulta.where("o.liberada_el", "is", null);
  if (filtro.despuesDe) consulta = consulta.where("o.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite).map(ocupacionDe);
  return { ocupaciones: pagina, siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null };
}

/**
 * El estado de ocupación de un inmueble (REQ-BIE-004): ocupado si tiene alguna ocupación sin liberar; libre si no y
 * está verificado en el relevamiento o se liberaron todas; si no, sin relevar. Lista las ocupaciones que el usuario
 * puede ver, sin la identidad de los ocupantes.
 */
export async function ocupacionDelInmueble(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  bienId: string,
): Promise<OcupacionDelInmueble> {
  const bien = await bienAutorizado(deps.db, usuario, "leer", bienId);
  exigirInmueble(bien.tipo, bien.id);
  const todas = await deps.db
    .selectFrom("bienes.ocupaciones")
    .select(sql<string | null>`liberada_el::text`.as("liberada_el"))
    .where("bien_id", "=", bien.id)
    .where("empresa_id", "=", bien.empresaId)
    .execute();
  const relevamiento = await deps.db
    .selectFrom("bienes.relevamientos")
    .select("existencia")
    .where("bien_id", "=", bien.id)
    .where("empresa_id", "=", bien.empresaId)
    .executeTakeFirst();
  const estado = estadoDeOcupacion(
    todas.map((o) => ({ liberadaEl: o.liberada_el })),
    (relevamiento?.existencia as Existencia | undefined) ?? null,
  );
  const visibles = await consultaDeOcupaciones(deps.db)
    .where("o.bien_id", "=", bien.id)
    .where("o.empresa_id", "=", bien.empresaId)
    .where(alcanceDeLectura(usuario).enAlias("o"))
    .orderBy("o.id")
    .execute();
  return { bienId: bien.id, estado, ocupaciones: visibles.map(ocupacionDe) };
}

/** Las ocupaciones de unos inmuebles de una empresa (para el informe conjunto, T1-76), sin la identidad del ocupante. */
export async function ocupacionesDeBienes(
  db: Db | Trx,
  empresa: string,
  bienIds: readonly string[],
): Promise<Ocupacion[]> {
  if (bienIds.length === 0) return [];
  const filas = await consultaDeOcupaciones(db)
    .where("o.empresa_id", "=", empresa)
    .where("o.bien_id", "in", [...bienIds])
    .orderBy("o.id")
    .execute();
  return filas.map(ocupacionDe);
}

/** La identidad del ocupante de una ocupación, como la devuelve la lectura auditada; `null` si no se cargó. */
export type IdentidadDeOcupante = { ocupacionId: string; bienId: string; identidad: string | null };

/**
 * Las identidades que pide el informe conjunto de una empresa y una línea: solo las de las ocupaciones de sus bienes
 * (Ley 25.326, art. 4: datos adecuados y no excesivos; T1-133). Con `ocupacionIds`, además, solo esas ocupaciones.
 * Con `informeId` (el documento de un informe cerrado), los bienes son los que ese informe llevó al cierre (T1-199).
 */
export type PedidoDeIdentidades = {
  empresa: string;
  linea: string;
  informeId?: string;
  bienIds: readonly string[];
  ocupacionIds?: readonly string[];
  motivo: string;
};

/**
 * Ley 25.326: la identidad del ocupante solo la lee quien tiene el rol `datos_reservados` (T1-86) por nombre, además
 * de un rol que permita leer; el rol no amplía el alcance (empresa, línea y ramal), que sigue aplicando `exigir`.
 */
function exigirRolDeDatosReservados(usuario: Usuario) {
  if (!tieneRol(usuario, "datos_reservados") || !rolPermite(usuario, "leer")) {
    throw prohibido("Leer la identidad de los ocupantes exige el rol de datos reservados (Ley 25.326)");
  }
}

/**
 * Cada lectura queda en la auditoría con el usuario, la ocupación y el id del motivo (T1-499: puede nombrar a quien se
 * consulta, y va a la tabla reservada); nunca con el valor leído.
 */
const auditarLectura = (trx: Trx, usuario: Usuario, empresaId: string, ocupacionId: string, motivo: string) =>
  auditarSinTextos(trx, {
    de: "lecturaDelOcupante",
    actor: actorDe(usuario),
    accion: "leer",
    recurso: recursoDelOcupante(ocupacionId),
    empresaId,
    despues: { ocupacionId, motivo },
  });

/**
 * Lectura auditada de la identidad del ocupante de una ocupación (REQ-BIE-004; contrato 6.1.2 iii; Ley 25.326). Sin el
 * rol `datos_reservados`, 403; la ocupación se carga y se autoriza a través de su bien y por su propia línea y ramal
 * (404 si es de otro alcance); el motivo es obligatorio (422). La lectura y su auditoría van en la misma transacción.
 */
export async function leerOcupante(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  motivo: string | null | undefined,
): Promise<IdentidadDeOcupante> {
  exigirRolDeDatosReservados(usuario);
  const motivoValido = validarMotivoDeLectura(motivo);
  return enTransaccion(deps.db, async (trx) => {
    const ocupacion = await leerPorId(trx, id);
    if (!ocupacion) throw noEncontrado(TIPO, id);
    await exigirLectura(trx, usuario, ocupacion);
    const ocupante = await trx
      .selectFrom("bienes.ocupantes")
      .select("identidad")
      .where("ocupacion_id", "=", ocupacion.id)
      .where("empresa_id", "=", ocupacion.empresaId)
      .executeTakeFirst();
    await auditarLectura(trx, usuario, ocupacion.empresaId, ocupacion.id, motivoValido);
    return { ocupacionId: ocupacion.id, bienId: ocupacion.bienId, identidad: ocupante?.identidad ?? null };
  });
}

/**
 * La identidad de los ocupantes de los bienes de un informe inicial (contrato 6.1.2 iii; T1-76), con la misma
 * exigencia que `leerOcupante`: rol `datos_reservados` (403), motivo obligatorio (422) y una entrada de auditoría por
 * ocupación leída.
 *
 * Se autoriza por el informe y por sus bienes, no por la ocupación (T1-199): la línea y el ramal de una ocupación se
 * fijan al crearla y no siguen al bien, así que el ocupante de un bien que cambió de línea antes del cierre queda con
 * la línea vieja; el informe de la línea nueva lo lleva igual (contrato 6.1.2 iii). Sin alcance de lectura sobre la
 * empresa y la línea del informe (como `exigir` sobre el informe en `informesConjuntos.ts`), no lee ni audita nada.
 *
 * Ley 25.326, art. 4 (T1-133): la consulta se limita en SQL a la empresa del informe y a sus bienes (y, si se piden,
 * a sus ocupaciones): sin `informeId`, los bienes pedidos que hoy están en la línea del informe (al cierre); con
 * `informeId`, solo los que ese informe cerrado llevó (`bienes_de_informe_conjunto`), aunque después hayan cambiado de
 * línea. No lee ni audita ocupantes que el informe no lleva aunque el usuario los alcance. Devuelve esas ocupaciones en
 * orden de id, con `identidad: null` si no se cargó.
 */
export async function identidadesDeOcupantes(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  pedido: PedidoDeIdentidades,
): Promise<IdentidadDeOcupante[]> {
  exigirRolDeDatosReservados(usuario);
  const motivo = validarMotivoDeLectura(pedido.motivo);
  const { empresa, linea, informeId, bienIds, ocupacionIds } = pedido;
  if (!puede(usuario, "leer", { tipo: "InformeConjunto", empresa, linea })) return [];
  if (bienIds.length === 0 || ocupacionIds?.length === 0) return [];
  return enTransaccion(deps.db, async (trx) => {
    let consulta = trx
      .selectFrom("bienes.ocupaciones as o")
      .innerJoin("bienes.bienes as b", (j) =>
        j.onRef("b.id", "=", "o.bien_id").onRef("b.empresa_id", "=", "o.empresa_id"),
      )
      .leftJoin("bienes.ocupantes as p", (j) =>
        j.onRef("p.ocupacion_id", "=", "o.id").onRef("p.empresa_id", "=", "o.empresa_id"),
      )
      .select(["o.id", "o.bien_id", "p.identidad"])
      .where("o.empresa_id", "=", empresa)
      .where("o.bien_id", "in", [...bienIds])
      .orderBy("o.id");
    consulta = informeId
      ? consulta.where(({ exists, selectFrom }) =>
          exists(
            selectFrom("bienes.bienes_de_informe_conjunto as d")
              .select("d.bien_id")
              .where("d.informe_id", "=", informeId)
              .where("d.empresa_id", "=", empresa)
              .where("d.linea", "=", linea)
              .whereRef("d.bien_id", "=", "o.bien_id"),
          ),
        )
      : consulta.where("b.linea", "=", linea);
    if (ocupacionIds) consulta = consulta.where("o.id", "in", [...ocupacionIds]);
    const filas = await consulta.execute();
    for (const fila of filas) await auditarLectura(trx, usuario, empresa, fila.id, motivo);
    return filas.map((f) => ({ ocupacionId: f.id, bienId: f.bien_id, identidad: f.identidad ?? null }));
  });
}
