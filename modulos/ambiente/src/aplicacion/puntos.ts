// Casos de uso de los puntos de la línea de base (REQ-AMB-001; contrato 19.4.1; circular 5, consulta 68). Toda
// escritura va en una transacción que también audita y publica el evento (outbox). Autorización por recurso
// (contrato 7.2.10.2): el alta toma la empresa del usuario autenticado y exige su alcance sobre la línea y el ramal; la
// lectura y la edición cargan el punto y llaman `exigir` antes de tocarlo; los listados filtran el alcance en SQL.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { dentroDeAlcance, exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { noEncontrado } from "@crm/nucleo";
import type { Coordenadas } from "@crm/red";
import { type DatosPuntoDeLineaDeBase, EVENTOS_DE_AMBIENTE } from "../contratos.ts";
import type { TablasDeAmbiente } from "../db/esquema.ts";
import { conservarHasta } from "../dominio/conservacion.ts";
import { leerExif } from "../dominio/exif.ts";
import {
  capturasDeFotos,
  type DatosDePunto,
  erroresDePunto,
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

export type NuevoPunto = DatosDePunto & { fotos: readonly FotoNueva[] };

/** Lo que se puede cambiar de un punto, con la versión que se editó (las fotos no se cambian: son evidencia). */
export type CambiosDePunto = Partial<DatosDePunto> & { version: number };

type Registro = {
  id: string;
  empresaId: string;
  conservarHasta: string;
  version: number;
};

export type ResumenDePunto = DatosDePunto & Registro & { cantidadDeFotos: number };

export type Punto = DatosDePunto &
  Registro & {
    registradoPor: string;
    registradoEn: string;
    actualizadoEn: string;
    /** Derivadas de la red a la fecha del relevamiento; `null` si la red ya no permite derivarlas. */
    coordenadas: Coordenadas | null;
    fotos: Foto[];
  };

const TIPO = "Punto de línea de base";
const recurso = (id: string) => `ambiente.punto-linea-base/${id}`;

function consultaDePuntos(db: Db | Trx) {
  return db
    .selectFrom("ambiente.puntos_linea_base as p")
    .select([
      "p.id",
      "p.empresa_id",
      "p.linea",
      "p.ramal",
      "p.km",
      "p.descripcion",
      comoTexto("p", "relevado_el"),
      comoTexto("p", "conservar_hasta"),
      "p.version",
      "p.registrado_por",
      "p.registrado_en",
      "p.actualizado_en",
    ]);
}

type Fila = Awaited<ReturnType<ReturnType<typeof consultaDePuntos>["executeTakeFirstOrThrow"]>>;

const datosDe = (fila: Fila): DatosDePunto => ({
  linea: fila.linea,
  ramal: fila.ramal,
  km: Number(fila.km),
  descripcion: fila.descripcion,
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

async function armar(db: Db | Trx, fila: Fila): Promise<Punto> {
  const datos = datosDe(fila);
  return {
    ...registroDe(fila),
    ...datos,
    registradoPor: fila.registrado_por,
    registradoEn: new Date(fila.registrado_en).toISOString(),
    actualizadoEn: new Date(fila.actualizado_en).toISOString(),
    coordenadas: await coordenadasAlLeer(db, { ramal: datos.ramal, km: datos.km, fecha: datos.relevadoEl }),
    fotos: await fotosDe(db, { puntoId: fila.id }),
  };
}

const publicado = (punto: Punto): DatosPuntoDeLineaDeBase => ({
  puntoId: punto.id,
  empresaId: punto.empresaId,
  linea: punto.linea,
  ramal: punto.ramal,
  km: punto.km,
  descripcion: punto.descripcion,
  relevadoEl: punto.relevadoEl,
  conservarHasta: punto.conservarHasta,
  fotos: punto.fotos.map(fotoPublicada),
});

/** Para la auditoría: el punto sin las coordenadas derivadas. */
const auditable = ({ coordenadas: _, ...punto }: Punto) => punto;

/** Alta de un punto con sus fotos (REQ-AMB-001). `null`: el envío ya se guardó y quien lo mandó no lo puede ver más. */
export async function registrarPunto(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  entrada: NuevoPunto,
  opciones: OpcionesDeEnvio = {},
): Promise<Punto | null> {
  const datos: DatosDePunto = {
    linea: entrada.linea,
    ramal: entrada.ramal,
    km: entrada.km,
    descripcion: entrada.descripcion.trim(),
    relevadoEl: entrada.relevadoEl,
  };
  const { capturas, errores } = capturasDeFotos(
    entrada.fotos.map((f) => ({ tipo: f.tipo, exif: leerExif(f.contenido), dispositivo: f.dispositivo })),
    deps.concesion,
  );
  const faltas = [...erroresDePunto(datos, deps.concesion), ...errores];
  if (!sonSoloDeNumeros(faltas)) exigirSinErrores(faltas, "El punto");
  // La empresa es la del usuario, nunca la del cuerpo; la línea y el ramal tienen que estar en su alcance.
  const empresa = usuario.empresa;
  exigir(usuario, "escribir", { tipo: "Ramal", id: datos.ramal, empresa, linea: datos.linea, ramal: datos.ramal });
  const conservar = conservarHasta(deps.concesion.finDeConcesion);
  const guardar = async (trx: Trx, id: string, fotos: Foto[]) => {
    await trx
      .insertInto("ambiente.puntos_linea_base")
      .values({
        id,
        empresa_id: empresa,
        linea: datos.linea,
        ramal: datos.ramal,
        km: datos.km,
        descripcion: datos.descripcion,
        relevado_el: datos.relevadoEl,
        conservar_hasta: conservar,
        registrado_por: actorDe(usuario),
      })
      .execute();
    await insertarFotos(trx, fotos, { empresaId: empresa, puntoId: id, conservarHasta: conservar });
    const punto = await armar(trx, await consultaDePuntos(trx).where("p.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recurso(id),
      despues: auditable(punto),
    });
    await publicar(trx, { ...EVENTOS_DE_AMBIENTE.puntoDeLineaDeBaseRegistrado, datos: publicado(punto) });
    return punto;
  };

  return guardarConArchivos(deps, usuario, {
    ...opciones,
    operacion: "punto-linea-base",
    prefijos: { registro: "pto", archivo: "fot" },
    carpeta: (id) => `ambiente/linea-de-base/puntos/${id}`,
    datos: { ...datos, dispositivos: entrada.fotos.map((f) => f.dispositivo ?? null) },
    archivos: entrada.fotos,
    leer: (db, id) => leerDelEnvio(db, usuario, id),
    controlar: async () => {
      exigirSinErrores(faltas, "El punto");
      await ubicarEnRed(deps.db, { ...datos, fecha: datos.relevadoEl });
    },
    guardar: (trx, id, archivos) => guardar(trx, id, fotosConCaptura(archivos, capturas)),
  });
}

/** Un punto por id, si el usuario lo puede ver; si no existe o es de otro alcance, 404. */
export async function leerPunto(deps: DependenciasDeLineaDeBase, usuario: Usuario, id: string): Promise<Punto> {
  const fila = await consultaDePuntos(deps.db).where("p.id", "=", id).executeTakeFirst();
  if (!fila) throw noEncontrado(TIPO, id);
  exigir(usuario, "leer", alcanceDe(fila));
  return armar(deps.db, fila);
}

/**
 * El punto que guardó un envío. Si después pasó a un ramal fuera del alcance de quien lo mandó, dice que está y no muestra
 * nada (contrato 7.2.10.2). El rol y el alcance sobre lo que mandó ya se exigieron al empezar el alta.
 */
async function leerDelEnvio(db: Db | Trx, usuario: Usuario, id: string): Promise<YaGuardado<Punto> | null> {
  const fila = await consultaDePuntos(db).where("p.id", "=", id).executeTakeFirst();
  if (!fila) return null;
  return { registro: dentroDeAlcance(usuario, alcanceDe(fila)) ? await armar(db, fila) : null };
}

export type FiltroDePuntos = { linea?: string; ramal?: string; despuesDe?: string; limite?: number };

/** Puntos que el usuario puede ver, filtrados por su alcance en la consulta, por id y de a páginas. */
export async function listarPuntos(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  filtro: FiltroDePuntos = {},
): Promise<{ puntos: ResumenDePunto[]; siguiente: string | null }> {
  const alcance = alcanceDeLectura(filtroDeAlcance(usuario, "leer"));
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDePuntos(deps.db)
    .select(
      sql<number>`(select count(*)::int from ambiente.fotos_linea_base f where f.punto_id = p.id)`.as(
        "cantidad_de_fotos",
      ),
    )
    .where(condicionDeAlcance(alcance, "p"))
    .orderBy("p.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("p.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("p.ramal", "=", filtro.ramal);
  if (filtro.despuesDe) consulta = consulta.where("p.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    puntos: pagina.map((fila) => ({
      ...registroDe(fila),
      ...datosDe(fila),
      cantidadDeFotos: fila.cantidad_de_fotos,
    })),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Edición de un punto (no de sus fotos). La empresa no cambia nunca; si cambian la línea o el ramal, el usuario
 * también tiene que poder escribir en la ubicación nueva. Con una versión vieja, 409.
 */
export async function editarPunto(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  id: string,
  cambios: CambiosDePunto,
): Promise<Punto> {
  return enTransaccion(deps.db, async (trx) => {
    const fila = await consultaDePuntos(trx).where("p.id", "=", id).forUpdate().executeTakeFirst();
    if (!fila) throw noEncontrado(TIPO, id);
    exigir(usuario, "escribir", alcanceDe(fila));
    if (cambios.version !== fila.version) throw versionCambiada();

    const antes = datosDe(fila);
    const { version: _, ...pedidos } = cambios;
    const definidos = Object.fromEntries(Object.entries(pedidos).filter(([, valor]) => valor !== undefined));
    const despues: DatosDePunto = { ...antes, ...definidos };
    despues.descripcion = despues.descripcion.trim();
    exigirSinErrores(erroresDePunto(despues, deps.concesion), "El punto");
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
    if (["linea", "ramal", "km", "relevadoEl"].some((campo) => cambiados.includes(campo))) {
      await ubicarEnRed(trx, { ...despues, fecha: despues.relevadoEl });
    }

    const anterior = await armar(trx, fila);
    await trx
      .updateTable("ambiente.puntos_linea_base")
      .set({
        linea: despues.linea,
        ramal: despues.ramal,
        km: despues.km,
        descripcion: despues.descripcion,
        relevado_el: despues.relevadoEl,
        version: sql<number>`version + 1`,
        actualizado_en: sql<Date>`now()`,
      })
      .where("id", "=", id)
      .execute();
    const punto = await armar(trx, await consultaDePuntos(trx).where("p.id", "=", id).executeTakeFirstOrThrow());
    await auditar<TablasDeAmbiente>(trx, {
      actor: actorDe(usuario),
      accion: "modificar",
      recurso: recurso(id),
      antes: auditable(anterior),
      despues: auditable(punto),
    });
    await publicar(trx, {
      ...EVENTOS_DE_AMBIENTE.puntoDeLineaDeBaseActualizado,
      datos: { ...publicado(punto), cambios: cambiados, version: punto.version },
    });
    return punto;
  });
}
