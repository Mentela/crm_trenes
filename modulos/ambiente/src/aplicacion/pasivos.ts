// Casos de uso de los pasivos ambientales preexistentes de la línea de base (REQ-AMB-002; contrato 19.4.1 a 19.4.3;
// circular 5, consulta 68: lo que no quede registrado es responsabilidad del concesionario). Misma autorización por
// recurso y misma transacción con auditoría y evento que los puntos (puntos.ts).
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { dentroDeAlcance, exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado } from "@crm/nucleo";
import type { Coordenadas } from "@crm/red";
import { type DatosPasivoDeLineaDeBase, EVENTOS_DE_AMBIENTE, type TipoDePasivo } from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { leerExif } from "../dominio/exif.ts";
import {
  capturasDeFotos,
  type DatosDePasivo,
  erroresDePasivo,
  exigirSinErrores,
  sonSoloDeNumeros,
} from "../dominio/lineaDeBase.ts";
import {
  actorDe,
  alcanceDeLectura,
  camposCambiados,
  comoTexto,
  condicionDeAlcance,
  coordenadasAlLeer,
  type Db,
  type DependenciasDeLineaDeBase,
  type Foto,
  type FotoNueva,
  fotoPublicada,
  fotosConCaptura,
  fotosDe,
  insertarFotos,
  limiteDeListado,
  type Trx,
  ubicarEnRed,
  versionCambiada,
} from "./comun.ts";
import { guardarConArchivos, type OpcionesDeEnvio, type YaGuardado } from "./envios.ts";

export type NuevoPasivo = DatosDePasivo & { fotos: readonly FotoNueva[] };

/** Lo que se puede cambiar de un pasivo, con la versión que se editó (las fotos no se cambian: son evidencia). */
export type CambiosDePasivo = Partial<DatosDePasivo> & { version: number };

type Registro = { id: string; empresaId: string; conservarHasta: string; version: number };

type DatosLeidos = Omit<DatosDePasivo, "tipo"> & { tipo: TipoDePasivo };

export type ResumenDePasivo = DatosLeidos & Registro & { cantidadDeFotos: number };

export type Pasivo = DatosLeidos &
  Registro & {
    registradoPor: string;
    registradoEn: string;
    actualizadoEn: string;
    /** Inicio y fin derivados de la red a la fecha del relevamiento; `null` si la red ya no permite derivarlos. */
    coordenadasInicio: Coordenadas | null;
    coordenadasFin: Coordenadas | null;
    fotos: Foto[];
  };

const TIPO = "Pasivo de línea de base";
const recurso = (id: string) => `ambiente.pasivo-linea-base/${id}`;

function consultaDePasivos(db: Db | Trx) {
  return db
    .selectFrom("ambiente.pasivos_linea_base as p")
    .select([
      "p.id",
      "p.empresa_id",
      "p.linea",
      "p.ramal",
      "p.km_inicio",
      "p.km_fin",
      "p.tipo",
      "p.descripcion",
      "p.extension_estimada_m",
      comoTexto("p", "relevado_el"),
      comoTexto("p", "conservar_hasta"),
      "p.version",
      "p.registrado_por",
      "p.registrado_en",
      "p.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDePasivos>["executeTakeFirstOrThrow"]>>;

const datosDe = (fila: Fila): DatosLeidos => ({
  linea: fila.linea,
  ramal: fila.ramal,
  kmInicio: Number(fila.km_inicio),
  kmFin: Number(fila.km_fin),
  tipo: fila.tipo as TipoDePasivo,
  descripcion: fila.descripcion,
  extensionEstimadaM: Number(fila.extension_estimada_m),
  relevadoEl: fila.relevado_el,
});

const registroDe = (fila: Fila): Registro => ({
  id: fila.id,
  empresaId: fila.empresa_id,
  conservarHasta: fila.conservar_hasta,
  version: fila.version,
});

const alcanceDe = (fila: Fila) => ({
  tipo: TIPO,
  id: fila.id,
  empresa: fila.empresa_id,
  linea: fila.linea,
  ramal: fila.ramal,
});

async function armar(db: Db | Trx, fila: Fila): Promise<Pasivo> {
  const datos = datosDe(fila);
  const { ramal, relevadoEl: fecha } = datos;
  return {
    ...registroDe(fila),
    ...datos,
    registradoPor: fila.registrado_por,
    registradoEn: new Date(fila.registrado_en).toISOString(),
    actualizadoEn: new Date(fila.actualizado_en).toISOString(),
    coordenadasInicio: await coordenadasAlLeer(db, { ramal, km: datos.kmInicio, fecha }),
    coordenadasFin: await coordenadasAlLeer(db, { ramal, km: datos.kmFin, fecha }),
    fotos: await fotosDe(db, { pasivoId: fila.id }),
  };
}

const publicado = (pasivo: Pasivo): DatosPasivoDeLineaDeBase => ({
  pasivoId: pasivo.id,
  empresaId: pasivo.empresaId,
  linea: pasivo.linea,
  ramal: pasivo.ramal,
  kmInicio: pasivo.kmInicio,
  kmFin: pasivo.kmFin,
  tipo: pasivo.tipo,
  descripcion: pasivo.descripcion,
  extensionEstimadaM: pasivo.extensionEstimadaM,
  relevadoEl: pasivo.relevadoEl,
  conservarHasta: pasivo.conservarHasta,
  fotos: pasivo.fotos.map(fotoPublicada),
});

const auditable = ({ coordenadasInicio: _i, coordenadasFin: _f, ...pasivo }: Pasivo) => pasivo;

const limpiar = (descripcion: string | null) => {
  const texto = descripcion?.trim() ?? "";
  return texto === "" ? null : texto;
};

async function ubicarTramo(db: Db | Trx, datos: DatosDePasivo) {
  const comun = { linea: datos.linea, ramal: datos.ramal, fecha: datos.relevadoEl };
  await ubicarEnRed(db, { ...comun, km: datos.kmInicio, campo: "kmInicio" });
  await ubicarEnRed(db, { ...comun, km: datos.kmFin, campo: "kmFin" });
}

/** Alta de un pasivo preexistente con sus fotos (REQ-AMB-002). `null`: el envío ya se guardó y quien lo mandó no lo puede ver más. */
export async function registrarPasivo(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevoPasivo,
  opciones: OpcionesDeEnvio = {},
): Promise<Pasivo | null> {
  const datos: DatosDePasivo = {
    linea: entrada.linea,
    ramal: entrada.ramal,
    kmInicio: entrada.kmInicio,
    kmFin: entrada.kmFin,
    tipo: entrada.tipo,
    descripcion: limpiar(entrada.descripcion),
    extensionEstimadaM: entrada.extensionEstimadaM,
    relevadoEl: entrada.relevadoEl,
  };
  const { capturas, errores } = capturasDeFotos(
    entrada.fotos.map((f) => ({ tipo: f.tipo, exif: leerExif(f.contenido), dispositivo: f.dispositivo })),
    deps.concesion,
  );
  const faltas = [...erroresDePasivo(datos, deps.concesion), ...errores];
  if (!sonSoloDeNumeros(faltas)) exigirSinErrores(faltas, "El pasivo");
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", { tipo: "Ramal", id: datos.ramal, empresa, linea: datos.linea, ramal: datos.ramal });
  const conservar = conservarHasta(deps.concesion.finDeConcesion);
  const guardar = async (trx: Trx, id: string, fotos: Foto[]) => {
    await trx
      .insertInto("ambiente.pasivos_linea_base")
      .values({
        id,
        empresa_id: empresa,
        linea: datos.linea,
        ramal: datos.ramal,
        km_inicio: datos.kmInicio,
        km_fin: datos.kmFin,
        tipo: datos.tipo,
        descripcion: datos.descripcion,
        extension_estimada_m: datos.extensionEstimadaM,
        relevado_el: datos.relevadoEl,
        conservar_hasta: conservar,
        registrado_por: actorDe(usuario),
      })
      .execute();
    await insertarFotos(trx, fotos, { empresaId: empresa, pasivoId: id, conservarHasta: conservar });
    const pasivo = await armar(trx, await consultaDePasivos(trx).where("p.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: auditable(pasivo),
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.pasivoDeLineaDeBaseRegistrado, datos: publicado(pasivo) });
    return pasivo;
  };

  return guardarConArchivos(deps, usuario, {
    ...opciones,
    operacion: "pasivo-linea-base",
    prefijos: { registro: "pas", archivo: "fot" },
    carpeta: (id) => `ambiente/linea-de-base/pasivos/${id}`,
    datos: { ...datos, dispositivos: entrada.fotos.map((f) => f.dispositivo ?? null) },
    archivos: entrada.fotos,
    leer: (db, id) => leerDelEnvio(db, usuario, id),
    controlar: async () => {
      exigirSinErrores(faltas, "El pasivo");
      await ubicarTramo(deps.db, datos);
    },
    guardar: (trx, id, archivos) => guardar(trx, id, fotosConCaptura(archivos, capturas)),
  });
}

/** Un pasivo por id, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerPasivo(deps: DependenciasDeLineaDeBase, usuario: Usuario, id: string): Promise<Pasivo> {
  const fila = await consultaDePasivos(deps.db).where("p.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return armar(deps.db, fila);
}

/**
 * El pasivo que guardó un envío. Si después pasó a un ramal fuera del alcance de quien lo mandó, dice que está y no muestra
 * nada (contrato 7.2.10.2). El rol y el alcance sobre lo que mandó ya se exigieron al empezar el alta.
 */
async function leerDelEnvio(db: Db | Trx, usuario: Usuario, id: string): Promise<YaGuardado<Pasivo> | null> {
  const fila = await consultaDePasivos(db).where("p.id", "=", id).executeTakeFirst();
  if (!fila) return null;
  return { registro: dentroDeAlcance(usuario, alcanceDe(fila)) ? await armar(db, fila) : null };
}

export type FiltroDePasivos = {
  linea?: string;
  ramal?: string;
  tipo?: TipoDePasivo;
  despuesDe?: string;
  limite?: number;
};

/** Pasivos que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarPasivos(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDePasivos = {},
): Promise<{ pasivos: ResumenDePasivo[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDePasivos(deps.db)
    .select(
      sql<number>`(select count(*)::int from ambiente.fotos_linea_base f where f.pasivo_id = p.id)`.as(
        "cantidad_de_fotos",
      ),
    )
    .where(condicionDeAlcance(alcance, "p"))
    .orderBy("p.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("p.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("p.ramal", "=", filtro.ramal);
  if (filtro.tipo) consulta = consulta.where("p.tipo", "=", filtro.tipo);
  if (filtro.despuesDe) consulta = consulta.where("p.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    pasivos: pagina.map((fila) => ({
      ...registroDe(fila),
      ...datosDe(fila),
      cantidadDeFotos: fila.cantidad_de_fotos,
    })),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Edición de un pasivo (no de sus fotos). La empresa no cambia nunca; si cambian la línea o el ramal, el usuario
 * también tiene que poder escribir en la ubicación nueva. Con una versión vieja, 409.
 */
export async function editarPasivo(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDePasivo,
): Promise<Pasivo> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDePasivos(trx).where("p.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (cambios.version !== fila.version) throw versionCambiada();

    const antes: DatosDePasivo = datosDe(fila);
    const { version: _, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const despues: DatosDePasivo = { ...antes, ...definidos };
    despues.descripcion = limpiar(despues.descripcion);
    exigirSinErrores(erroresDePasivo(despues, deps.concesion), "El pasivo");
    const cambiados = camposCambiados(antes, despues);
    if (cambiados.length === 0) return armar(trx, fila);

    if (despues.linea !== antes.linea || despues.ramal !== antes.ramal) {
      exigir(usuario, "escribir", {
        tipo: "Ramal",
        id: despues.ramal,
        empresa: fila.empresa_id,
        linea: despues.linea,
        ramal: despues.ramal,
      });
    }
    if (["linea", "ramal", "kmInicio", "kmFin", "relevadoEl"].some((campo) => cambiados.includes(campo))) {
      await ubicarTramo(trx, despues);
    }

    const anterior = await armar(trx, fila);
    await trx
      .updateTable("ambiente.pasivos_linea_base")
      .set({
        linea: despues.linea,
        ramal: despues.ramal,
        km_inicio: despues.kmInicio,
        km_fin: despues.kmFin,
        tipo: despues.tipo,
        descripcion: despues.descripcion,
        extension_estimada_m: despues.extensionEstimadaM,
        relevado_el: despues.relevadoEl,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const pasivo = await armar(trx, await consultaDePasivos(trx).where("p.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: auditable(pasivo),
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.pasivoDeLineaDeBaseActualizado,
      datos: { ...publicado(pasivo), cambios: cambiados, version: pasivo.version },
    });
    return pasivo;
  });
}

/** Tope de pasivos de una exportación: más que eso, se acota por ramal. */
export const MAXIMO_DE_LA_EXPORTACION = 2000;

export type FiltroDeExportacion = { linea: string; ramal?: string };

/**
 * Listado de pasivos de la línea de base de una línea (y, si se pide, un ramal) con sus fotos y las coordenadas de
 * inicio y fin (REQ-AMB-002), para exportar. Filtra el alcance del usuario en la consulta: nada ajeno entra.
 */
export async function exportarPasivos(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDeExportacion,
): Promise<Pasivo[]> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  let consulta = consultaDePasivos(deps.db)
    .where(condicionDeAlcance(alcance, "p"))
    .where("p.linea", "=", filtro.linea)
    .orderBy("p.ramal")
    .orderBy("p.km_inicio")
    .orderBy("p.id")
    .limit(MAXIMO_DE_LA_EXPORTACION + 1);
  if (filtro.ramal) consulta = consulta.where("p.ramal", "=", filtro.ramal);
  const filas = await consulta.execute();
  if (filas.length > MAXIMO_DE_LA_EXPORTACION) {
    throw new ErrorDeDominio({
      codigo: "exportacion-demasiado-grande",
      titulo: "Demasiados pasivos para una exportación",
      estado: 422,
      detalle: `Más de ${MAXIMO_DE_LA_EXPORTACION} pasivos: exportá de a un ramal`,
      errores: [{ campo: "ramal", mensaje: "Elegí un ramal" }],
    });
  }
  const pasivos: Pasivo[] = [];
  for (const fila of filas) pasivos.push(await armar(deps.db, fila));
  return pasivos;
}
