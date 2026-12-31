// Guardar algo que trae archivos (T1-665; REQ-PLA-003; Ley 25.326, art. 9; técnico 17.2.2). El almacén no deja borrar
// (COMPLIANCE, ADR 0002) y `auditar()` contesta 503 si la auditoría está ocupada (T1-640), así que el orden es:
//
//   1. Anotar y confirmar el envío y la clave de cada archivo (`envios_con_archivos` y `cargas_de_archivos`, 0016). No se
//      audita: tiene que quedar aunque la auditoría esté ocupada, y no guarda nada del registro.
//   2. Subir cada archivo a su clave, fuera de toda transacción.
//   3. Guardar, auditar y publicar en una transacción. Si falla, lo subido queda con algo que lo nombra.
//
// Con `Idempotency-Key`, el mismo envío otra vez encuentra lo anotado: usa el mismo id y las mismas claves, sube solo lo que
// falte y, si ya se había guardado, contesta lo guardado, o solo que ya está si esa persona no lo puede ver más. La clave vale para una persona en su empresa y para un contenido:
// con otro, 422 sin decir nada de lo anterior; la de otra persona no se busca.
import { type Almacen, huellaSha256, TIPOS, type TipoArchivo, validarArchivo } from "@crm/archivos";
import { enTransaccion, sql } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, nuevoId } from "@crm/nucleo";
import { conservarHasta } from "../dominio/conservacion.ts";
import { type MarcaDeUnEnvio, marcaDelEnvio } from "../dominio/envios.ts";
import { actorDe, type Db, type DependenciasDeLineaDeBase, type Documento, type Trx } from "./comun.ts";

/** Lo que el pedido trae además de su cuerpo. */
export type OpcionesDeEnvio = { claveDeIdempotencia?: string | undefined };

/** Un archivo ya subido, con el id que va a tener su fila. */
export type ArchivoDelEnvio = Documento & { id: string };

type Carga = { id: string; clave: string; tipo: string; tamano: number; huella: string };
type Envio = { id: string; registroId: string; cargas: Carga[]; repetido: boolean };

/** Lo que ya se guardó con un envío. `registro: null`: está, pero en un ramal que quien lo mandó no puede ver. */
export type YaGuardado<T> = { registro: T | null };

export type AltaConArchivos<T> = OpcionesDeEnvio & {
  /** Qué alta es: `punto-linea-base`. La misma clave en otra alta es otro contenido. */
  operacion: string;
  /** Prefijos de los ids: el de lo que se crea y el de cada archivo. */
  prefijos: { registro: string; archivo: string };
  /** Carpeta del almacén donde van los archivos de lo que se crea. */
  carpeta: (registroId: string) => string;
  datos: unknown;
  archivos: readonly { tipo: string; contenido: Uint8Array }[];
  /** Lo que ya se guardó con ese id; `null` si todavía no se guardó. */
  leer: (db: Db | Trx, registroId: string) => Promise<YaGuardado<T> | null>;
  /** Lo que se controla contra la base antes de anotar y de subir. No corre si el envío ya se guardó. */
  controlar: () => Promise<void>;
  /** Guarda, audita y publica. */
  guardar: (trx: Trx, registroId: string, archivos: ArchivoDelEnvio[]) => Promise<T>;
};

const EXTENSIONES: Record<TipoArchivo, string> = { "application/pdf": "pdf", "image/png": "png", "image/jpeg": "jpg" };
/**
 * Lo mismo que controla el almacén al subir. El tamaño, solo si la app pasa `tamanoMaximoDeArchivo`: sin él lo rechaza el
 * almacén, cuando los archivos anteriores ya quedaron subidos (y anotados).
 */
const limitesDe = ({ tamanoMaximoDeArchivo }: DependenciasDeLineaDeBase) => ({
  tamanoMaximo: tamanoMaximoDeArchivo ?? Number.POSITIVE_INFINITY,
  tiposPermitidos: Object.keys(TIPOS) as TipoArchivo[],
});

const claveUsada = () =>
  new ErrorDeDominio({
    codigo: "clave-de-idempotencia-usada",
    titulo: "La clave de idempotencia ya se usó",
    estado: 422,
    detalle: "Ya mandaste otra cosa con esta clave de idempotencia: esto no se guardó. Volvé a cargarlo",
  });

const archivoDistinto = () =>
  new ErrorDeDominio({
    codigo: "archivo-del-envio-distinto",
    titulo: "El archivo guardado no es el de este envío",
    estado: 409,
    detalle: "En el almacén hay otro archivo en el lugar de uno de este envío: esto no se guardó. Volvé a cargarlo",
  });

/**
 * 503 `envio-en-curso`: el mismo envío se está guardando en este momento. Es pasajero, así que la cola del teléfono lo
 * reintenta; un 409 lo daría por rechazado. No espera: retendría una conexión mientras el otro espera la auditoría.
 */
export class EnvioEnCurso extends ErrorDeDominio {
  readonly reintentarEnSegundos = 2;
  constructor() {
    super({
      codigo: "envio-en-curso",
      titulo: "El mismo envío se está guardando",
      estado: 503,
      detalle: "Este mismo envío se está guardando en este momento. Volvé a intentarlo en 2 s.",
    });
  }
}

/** El envío que esta persona anotó con esta clave, o `null`. Con otro contenido, 422. */
async function buscarEnvio(db: Db | Trx, usuario: Usuario, marca: MarcaDeUnEnvio | null): Promise<Envio | null> {
  if (!marca) return null;
  const envio = await db
    .selectFrom("ambiente.envios_con_archivos")
    .select(["id", "registro_id", "sello_del_contenido"])
    .where("empresa_id", "=", usuario.empresa)
    .where("enviado_por", "=", actorDe(usuario))
    .where("huella_de_la_clave", "=", marca.huellaDeLaClave)
    .executeTakeFirst();
  if (!envio) return null;
  if (envio.sello_del_contenido !== marca.selloDelContenido) throw claveUsada();
  const cargas = await db
    .selectFrom("ambiente.cargas_de_archivos")
    .select(["id", "clave", "tipo", "tamano", "huella"])
    .where("envio_id", "=", envio.id)
    .orderBy("orden")
    .execute();
  return {
    id: envio.id,
    registroId: envio.registro_id,
    cargas: cargas.map((c) => ({ ...c, tamano: Number(c.tamano) })),
    repetido: true,
  };
}

/** Anota el envío con sus archivos y lo confirma. Si otro igual se adelantó, devuelve el del otro. */
async function anotarEnvio<T>(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  alta: AltaConArchivos<T>,
  { marca, huellas }: { marca: MarcaDeUnEnvio | null; huellas: string[] },
): Promise<Envio> {
  const registroId = nuevoId(alta.prefijos.registro);
  const envio: Envio = {
    id: nuevoId("env"),
    registroId,
    cargas: alta.archivos.map(({ tipo, contenido }, i) => {
      const id = nuevoId(alta.prefijos.archivo);
      const nombre = `${id}.${EXTENSIONES[tipo as TipoArchivo]}`;
      return {
        id,
        clave: `${alta.carpeta(registroId)}/${nombre}`,
        tipo,
        tamano: contenido.length,
        huella: huellas[i] as string,
      };
    }),
    repetido: false,
  };
  const comun = { empresa_id: usuario.empresa, conservar_hasta: conservarHasta(deps.concesion.finDeConcesion) };
  return enTransaccion(deps.db, async (trx) => {
    const anotado = await trx
      .insertInto("ambiente.envios_con_archivos")
      .values({
        ...comun,
        id: envio.id,
        operacion: alta.operacion,
        registro_id: registroId,
        huella_de_la_clave: marca?.huellaDeLaClave ?? null,
        sello_del_contenido: marca?.selloDelContenido ?? null,
        enviado_por: actorDe(usuario),
      })
      .onConflict((oc) => oc.constraint("un_envio_por_clave").doNothing())
      .returning("id")
      .executeTakeFirst();
    if (!anotado) {
      // El INSERT esperó a que el otro confirmara: ya se ve, y con sus cargas.
      const otro = await buscarEnvio(trx, usuario, marca);
      if (!otro) throw new EnvioEnCurso();
      return otro;
    }
    await trx
      .insertInto("ambiente.cargas_de_archivos")
      .values(envio.cargas.map((c, i) => ({ ...comun, ...c, envio_id: envio.id, orden: i + 1 })))
      .execute();
    return envio;
  });
}

/** El archivo de una carga, si ya está en el almacén. Solo vale si es exactamente el anotado y está bloqueado. */
async function yaSubido(almacen: Almacen, carga: Carga): Promise<ArchivoDelEnvio | null> {
  if (!almacen.consultar) throw new Error("El almacén de ambiente tiene que poder consultar una clave");
  const hallado = await almacen.consultar(carga.clave).catch((error: unknown) => {
    // Un error del almacén puede nombrar la clave, que no sale en la respuesta ni en el log.
    if (error instanceof ErrorDeDominio) throw archivoDistinto();
    if (error instanceof Error && error.message.includes(carga.clave))
      throw new Error("El almacén contestó algo inesperado sobre un archivo de un envío");
    throw error;
  });
  if (!hallado) return null;
  const es =
    hallado.huella === carga.huella &&
    hallado.tamano === carga.tamano &&
    hallado.tipo === carga.tipo &&
    hallado.modoBloqueo === "COMPLIANCE";
  if (!es) throw archivoDistinto();
  return { ...carga, version: hallado.version };
}

async function subirCarga(almacen: Almacen, carga: Carga, contenido: Uint8Array, repetido: boolean) {
  const anterior = repetido ? await yaSubido(almacen, carga) : null;
  if (anterior) return anterior;
  try {
    const { version } = await almacen.subir({ clave: carga.clave, tipo: carga.tipo, contenido });
    return { ...carga, version };
  } catch (error) {
    // Una clave se escribe una sola vez: si ya hay algo, lo subió el mismo envío, que llegó dos veces a la vez, o un intento
    // cuya respuesta no volvió.
    if (!(error instanceof ErrorDeDominio && error.codigo === "conflicto")) throw error;
    const suyo = await yaSubido(almacen, carga);
    if (!suyo) throw archivoDistinto();
    return suyo;
  }
}

/**
 * Anota, sube y guarda, en ese orden, o contesta lo que ya se guardó con el mismo envío. `null`: ya se guardó, pero quien
 * lo mandó no lo puede ver más (`YaGuardado`).
 */
export async function guardarConArchivos<T>(
  deps: DependenciasDeLineaDeBase,
  usuario: Usuario,
  alta: AltaConArchivos<T>,
): Promise<T | null> {
  const huellas = alta.archivos.map(({ contenido }) => huellaSha256(contenido));
  const { claveDeIdempotencia, operacion, datos } = alta;
  const archivos = alta.archivos.map(({ tipo }, i) => ({ tipo, huella: huellas[i] as string }));
  const marca = claveDeIdempotencia ? marcaDelEnvio(claveDeIdempotencia, { operacion, datos, archivos }) : null;

  const anterior = await buscarEnvio(deps.db, usuario, marca);
  const guardado = anterior && (await alta.leer(deps.db, anterior.registroId));
  if (guardado) return guardado.registro;
  // Antes de anotar: con un archivo que el almacén va a rechazar no se sube ninguno. Lo ya guardado no se vuelve a mirar: el
  // máximo pudo bajar después.
  for (const archivo of alta.archivos) validarArchivo(archivo, limitesDe(deps));
  await alta.controlar();
  const envio = anterior ?? (await anotarEnvio(deps, usuario, alta, { marca, huellas }));

  const subidos: ArchivoDelEnvio[] = [];
  for (const [i, carga] of envio.cargas.entries()) {
    const { contenido } = alta.archivos[i] as { contenido: Uint8Array };
    subidos.push(await subirCarga(deps.almacen, carga, contenido, envio.repetido));
  }

  return enTransaccion(deps.db, async (trx) => {
    // Dos envíos iguales a la vez llegan acá con el mismo id: guarda uno, y el otro contesta lo guardado o reintenta.
    const { rows } = await sql<{ tomado: boolean }>`
      select pg_try_advisory_xact_lock(hashtextextended(${`ambiente.envio:${envio.id}`}, 0)) as tomado`.execute(trx);
    if (!rows[0]?.tomado) throw new EnvioEnCurso();
    const delOtro = await alta.leer(trx, envio.registroId);
    return delOtro ? delOtro.registro : alta.guardar(trx, envio.registroId, subidos);
  });
}
