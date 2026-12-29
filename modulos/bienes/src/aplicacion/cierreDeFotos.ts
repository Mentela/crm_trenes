// El cierre manual de las fotos perdidas de las observaciones (T1-398; REQ-BIE-005; contrato 6.1.5, 6.3.5 y 9.6.7; ADR
// 0002). La conciliación no da por perdidas solas más de 10 fotos de una línea en una corrida (T1-393) y, con el informe
// inicial cerrado, ya no se pueden reenviar: un usuario del concesionario pide cerrarlas, con motivo escrito, y otro lo
// confirma o lo rechaza (`plan/decisiones.md`, 2026-12-24). Confirmado, las fotos quedan `fallida`, que no vuelve atrás.
// Mientras esté abierto, quien lo pidió lo puede retirar (T1-417).
//
// También sale así la que está en el almacén y no se puede asentar (T1-536): tiene otro contenido u otro tipo, no tiene
// huella, o el informe inicial de su línea ya se cerró. La conciliación la da por `fallida` sola, salvo que la guardada con
// la que comprueba el almacén se haya perdido, y solo entonces se cierra a mano. Queda `fallida`, igual que si la marcara
// la conciliación: no se asentó y no se va a asentar. El pedido y la auditoría dicen qué se encontró; el archivo no se toca.
//
// Autorización (contrato 7.2.10.2): solo el rol concesionario (403), sobre fotos de su empresa y a través del bien actual
// de cada una (404 fuera del alcance). Quien responde necesita alcance sobre el bien de todas las fotos del pedido.
//
// El almacén se comprueba al pedir y de nuevo al confirmar, con lo mismo que usa la conciliación: primero
// `comprobarParaElCierre`, con las fotos de control, y después `mirarLaFoto` por cada pedida. Si la guardada más cercana a
// una pedida también se perdió, se usa la siguiente que esté bien de cada lado, salvo que en la clave de la pedida esté el
// contenido registrado: eso ya prueba que el almacén es el suyo (T1-534). El pedido dice cuál se salteó y la perdida
// queda registrada (T1-423), también la que aparece recién al confirmar, aunque por eso no se confirme. Esa E/S va antes
// de la transacción, sin filas ni candados tomados: un almacén que no responde no frena a la conciliación ni a las cargas.
// Lo que se vio sigue valiendo adentro porque, con la fila de la foto bloqueada, se vuelve a exigir que siga `pendiente` y
// que su último intento sea más viejo que `ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS`: una subida empezada después de mirar
// habría adelantado esa marca.
//
// Orden de los candados: el pedido, los bienes `FOR SHARE` y las fotos `FOR UPDATE`, por id; bien y foto van en el orden
// de `agregarFotos` y del reintento de la conciliación.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import { type Accion, exigir, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { type DatosCierreDeFotos, type DatosFotoGuardadaPerdida, EVENTOS_DE_BIENES } from "../contratos.ts";
import type { EstadoDeFoto, TablasDeBienes } from "../db/esquema.ts";
import {
  type ArchivoEncontrado,
  type ArchivoMirado,
  type ControlSalteadoDeUnaFoto,
  controlesQueElPedidoNoDice,
  type EntradaDePedidoDeCierre,
  type EstadoDePedidoDeCierre,
  esHallazgoSinAsentar,
  exigirConcesionario,
  exigirMismoHallazgo,
  exigirMismosControles,
  exigirOtraPersona,
  exigirQuienPidio,
  type HallazgoDeFotoPerdida,
  type HallazgoDelCierreDeFotos,
  normalizado,
  validarMotivoDelRechazo,
  validarMotivoDelRetiro,
  validarPedidoDeCierre,
} from "../dominio/cierreDeFotos.ts";
import { MARCA_DE_RESERVADO } from "../dominio/textosEnLaAuditoria.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes, recursoDe } from "./bienes.ts";
import {
  conEsperaDelCandado,
  conHistorial,
  errorDeAlmacenSinComprobar,
  PLAZO_DE_LA_LECTURA_AL_CERRAR_MS,
} from "./cierreManual.ts";
import {
  AlmacenSinComprobar,
  alLogDeError,
  type ControlesDelCierre,
  type ControlSalteado,
  comprobarParaElCierre,
  mirarLaFoto,
} from "./comprobacionDelAlmacen.ts";
import { alcanceDeLectura, type Db, instante, limiteDeListado, type Trx } from "./comun.ts";
import {
  ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS,
  conRetencionMinima,
  type LogDeLaConciliacion,
  motivoParaNoAsentar,
} from "./conciliacionDeFotos.ts";
import { buscarEnElAlmacen, type Hallazgo as HallazgoDeLaClave, porQueSinHuella } from "./conciliacionDePdfsDelActa.ts";
import { ClaveCambiada, codigoDelErrorDelAlmacen, detalleDelError, ErrorDelAlmacen } from "./errorDelAlmacen.ts";
import { almacenDeFotos, tamanoMaximoDe } from "./fotos.ts";
import { informeCerrado, recursoDeObservacion } from "./observaciones.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";

/** Acciones de la auditoría: ninguna es `marcar-foto-fallida`, la del worker. */
export const ACCIONES_DEL_CIERRE_DE_FOTOS = {
  pedir: "pedir-cierre-de-fotos",
  confirmar: "confirmar-cierre-de-fotos",
  rechazar: "rechazar-cierre-de-fotos",
  retirar: "retirar-cierre-de-fotos",
  /** En el recurso de cada observación, con las fotos que la confirmación cerró. */
  cerrar: "cerrar-fotos-perdidas",
  /** En el recurso de la observación de una foto guardada que se perdió (T1-423). */
  registrarPerdida: "registrar-foto-guardada-perdida",
} as const;

/**
 * Desde cuándo una pendiente cuenta como «la conciliación ya no la resuelve sola»: la antigüedad mínima más una hora, el
 * período de la tarea. Para entonces ya hubo una corrida que la podía tomar, y sigue pendiente.
 */
export const ESPERA_DE_LA_CONCILIACION_MS = ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS + 60 * 60 * 1000;

const TIPO = "PedidoDeCierreDeFotos";
const TIPO_DE_FOTO = "FotoDeObservacion";
const recurso = (id: string) => `bienes.cierre-de-fotos/${id}`;

/** Un pedido de cierre tal como lo devuelven las rutas. */
export type PedidoDeCierreDeFotos = {
  id: string;
  empresaId: string;
  linea: string;
  estado: EstadoDePedidoDeCierre;
  motivo: string;
  fotos: {
    fotoId: string;
    observacionId: string;
    bienId: string;
    nombre: string;
    /** El estado actual de la foto: si ya no está `pendiente`, el pedido no se puede confirmar. */
    estado: EstadoDeFoto;
    /** Lo que se encontró al pedir. */
    hallazgo: HallazgoDelCierreDeFotos;
    /** El archivo que está en su clave, sin la huella si no se leyó entero; `null` si no hay (T1-536). */
    encontrado: ArchivoEncontrado | null;
  }[];
  /**
   * Las fotos guardadas que se saltearon al comprobar el almacén, porque también se perdieron (T1-423), y por cuáles de
   * las pedidas, de la que se subió antes a la que se subió después. Los ids van en `null` si es de otra empresa o está
   * fuera del alcance de quien lee (contrato 7.2.10.2).
   */
  controlesSalteados: {
    fotoId: string | null;
    observacionId: string | null;
    bienId: string | null;
    hallazgo: HallazgoDeFotoPerdida;
    /**
     * El último intento de subirla, con el que se decide cuál es la más cercana. Si un intento anterior llegó al almacén y
     * este no, el archivo es de antes. Va siempre, también con los ids en `null`: quien confirma la compara con los
     * cambios de configuración del almacén.
     */
    subidaEn: string;
    fotos: string[];
  }[];
  pedidoPor: string;
  pedidoEn: string;
  respondidoPor: string | null;
  respondidoEn: string | null;
  motivoDelRechazo: string | null;
  /** Cuándo y por qué lo retiró quien lo pidió (T1-417). */
  retiradoEn: string | null;
  motivoDelRetiro: string | null;
};

export type FiltroDeCierresDeFotos = {
  estado?: EstadoDePedidoDeCierre;
  linea?: string;
  /** Solo los que el usuario puede responder: abiertos y pedidos por otra persona (T1-417). */
  porResponder?: boolean;
  despuesDe?: string;
  limite?: number;
};

/** Una foto `pendiente` que la conciliación ya no resuelve sola. */
export type FotoSinConciliar = {
  fotoId: string;
  observacionId: string;
  bien: { id: string; tipo: string; descripcion: string };
  linea: string;
  ramal: string | null;
  nombre: string;
  huella: string;
  registradaEn: string;
  /** Desde cuándo espera: el último intento de subirla. */
  pendienteDesde: string;
  /** El pedido de cierre abierto que la incluye, si hay uno. */
  pedidoDeCierreId: string | null;
};

/** Una foto `guardada` que ya no está en el almacén o no tiene la retención (T1-423). */
export type FotoGuardadaPerdida = {
  fotoId: string;
  observacionId: string;
  bien: { id: string; tipo: string; descripcion: string };
  linea: string;
  ramal: string | null;
  nombre: string;
  huella: string;
  /** Lo último que se registró. */
  hallazgo: HallazgoDeFotoPerdida;
  registradaEn: string;
};

export type FiltroDeFotosGuardadasPerdidas = { linea?: string; despuesDe?: string; limite?: number };

export type FiltroDeFotosSinConciliar = { linea?: string; bienId?: string; despuesDe?: string; limite?: number };

// ---------------------------------------------------------------------------------------------------------------------
// Las fotos: autorización y si se pueden cerrar

type FotoDelCierre = {
  id: string;
  observacionId: string;
  bienId: string;
  empresaId: string;
  linea: string;
  ramal: string | null;
  nombre: string;
  huella: string;
  clave: string;
  tipo: string;
  tamano: number;
  estado: EstadoDeFoto;
  intentadaEn: Date;
};

/** Las fotos de la empresa por id, en el orden pedido, con el bien actual de su observación. Las que no están, faltan. */
async function fotosDeLaEmpresa(db: Db | Trx, empresa: string, ids: readonly string[]): Promise<FotoDelCierre[]> {
  const filas = await db
    .selectFrom("bienes.fotos_de_observacion as f")
    .innerJoin("bienes.observaciones as o", (j) =>
      j.onRef("o.id", "=", "f.observacion_id").onRef("o.empresa_id", "=", "f.empresa_id"),
    )
    .innerJoin("bienes.bienes as b", (j) =>
      j.onRef("b.id", "=", "o.bien_id").onRef("b.empresa_id", "=", "o.empresa_id"),
    )
    .select(["f.id", "f.observacion_id", "f.empresa_id", "f.nombre", "f.huella", "f.archivo_clave", "f.estado"])
    .select(["f.tipo", "f.tamano", "f.intentada_en", "b.id as bien_id", "b.linea", "b.ramal"])
    .where("f.id", "in", [...ids])
    .where("f.empresa_id", "=", empresa)
    .execute();
  return ids.flatMap((id) => {
    const f = filas.find((fila) => fila.id === id);
    if (!f) return [];
    return [
      {
        id: f.id,
        observacionId: f.observacion_id,
        bienId: f.bien_id,
        empresaId: f.empresa_id,
        linea: f.linea,
        ramal: f.ramal,
        nombre: f.nombre,
        huella: f.huella,
        // Una pendiente siempre tiene clave, tipo y tamaño (`pendiente_sin_version` y `archivo_completo`, 0008).
        clave: String(f.archivo_clave),
        tipo: String(f.tipo),
        tamano: Number(f.tamano),
        estado: f.estado,
        intentadaEn: new Date(f.intentada_en),
      },
    ];
  });
}

/** Exige la acción sobre el bien de la foto; fuera del alcance, el 404 que da `noEsta`. */
function exigirSobreLaFoto(usuario: Usuario, accion: Accion, foto: FotoDelCierre, noEsta: () => ErrorDeDominio) {
  try {
    exigir(usuario, accion, recursoDe(foto.bienId, foto.empresaId, foto));
  } catch (error) {
    if (error instanceof ErrorDeDominio && error.estado === 404) throw noEsta();
    throw error;
  }
}

/** Las fotos pedidas, todas de la empresa y del alcance del usuario; si no, 404 que nombra la primera que falta. */
async function fotosParaPedir(db: Db | Trx, usuario: Usuario, ids: readonly string[]): Promise<FotoDelCierre[]> {
  const fotos = await fotosDeLaEmpresa(db, usuario.empresa, ids);
  for (const id of ids) {
    const noEsta = () => noEncontrado(TIPO_DE_FOTO, id);
    const foto = fotos.find((f) => f.id === id);
    if (!foto) throw noEsta();
    exigirSobreLaFoto(usuario, "escribir", foto, noEsta);
  }
  return fotos;
}

const porFoto = (fotos: readonly { id: string }[], mensaje: string) =>
  fotos.map((f) => ({ campo: `fotos/${f.id}`, mensaje }));

/**
 * Que las fotos se puedan cerrar: siguen `pendiente`, sin una subida que pueda estar en curso (el mismo plazo que usa la
 * conciliación) y sin otro pedido abierto. Cada falta es un 409 que nombra las fotos.
 */
async function exigirCerrables(
  db: Db | Trx,
  deps: DependenciasDeBienes,
  fotos: readonly FotoDelCierre[],
  pedidoId: string | null,
): Promise<void> {
  const cerradas = fotos.filter((f) => f.estado !== "pendiente");
  if (cerradas.length > 0) {
    throw new ErrorDeDominio({
      codigo: "foto-no-pendiente",
      titulo: "Una foto ya no está pendiente",
      estado: 409,
      detalle: "Solo se cierra a mano una foto pendiente: si ya se guardó o ya se cerró, no hay nada que cerrar",
      errores: porFoto(cerradas, "Ya no está pendiente"),
    });
  }
  const limite = ahoraDe(deps).getTime() - ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS;
  const enCurso = fotos.filter((f) => f.intentadaEn.getTime() >= limite);
  if (enCurso.length > 0) {
    throw new ErrorDeDominio({
      codigo: "foto-con-carga-en-curso",
      titulo: "Una foto puede tener la subida en curso",
      estado: 409,
      detalle: `Hay que esperar ${ANTIGUEDAD_MINIMA_DE_UNA_PENDIENTE_MS / 60_000} min desde su último intento`,
      errores: porFoto(enCurso, "Subida intentada hace poco"),
    });
  }
  let abiertos = db
    .selectFrom("bienes.fotos_de_pedido_de_cierre as i")
    .innerJoin("bienes.pedidos_de_cierre_de_fotos as p", "p.id", "i.pedido_id")
    .select("i.foto_id as id")
    .where("p.estado", "=", "abierto")
    .where(
      "i.foto_id",
      "in",
      fotos.map((f) => f.id),
    );
  if (pedidoId !== null) abiertos = abiertos.where("p.id", "<>", pedidoId);
  const pedidas = await abiertos.execute();
  if (pedidas.length > 0) {
    throw new ErrorDeDominio({
      codigo: "foto-con-pedido-abierto",
      titulo: "Una foto ya está en un pedido de cierre abierto",
      estado: 409,
      detalle: "Primero hay que confirmar, rechazar o retirar ese pedido",
      errores: porFoto(pedidas, "Ya está en un pedido abierto"),
    });
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// El almacén

const almacenSinComprobar = (detalle: string, causa?: unknown) =>
  errorDeAlmacenSinComprobar("las fotos", `${detalle}: no se cerró ninguna foto`, causa);

/**
 * El mismo texto si no hay ninguna `guardada` y si una de control no se confirmó, sin el motivo ni a qué foto pedida
 * corresponde: la de control puede ser de otra empresa (contrato 7.2.10.2). El detalle está en el log.
 */
const SIN_CONTROL = "El almacén no se pudo comprobar con las fotos que ya están guardadas";

/** Una foto que se puede cerrar: por qué, el archivo que está en su clave y lo que va en la auditoría de lo que se vio. */
type Cerrable = {
  foto: FotoDelCierre;
  hallazgo: HallazgoDelCierreDeFotos;
  encontrado: ArchivoMirado | null;
  detalle: Record<string, unknown>;
};

/** Lo que se vio en el almacén: las fotos que se pueden cerrar, con cuáles se comprobó y cuáles se saltearon. */
type Consulta = { cerrables: Cerrable[] } & ControlesDelCierre;

/** Por qué no se podría asentar una foto cuyo archivo está bien (contrato 6.3.5); `null` si se puede. */
const motivoSinCandado = (trx: Trx, foto: FotoDelCierre) => motivoParaNoAsentar(trx, foto, informeCerrado);

/** El tamaño del archivo si se supo y, si no se leyó entero, por qué no hay huella (T1-565). */
const tamanoAuditado = (hallado: Extract<HallazgoDeLaClave, { tipo: "esta" | "tamano-distinto" }>) => ({
  ...(hallado.tamano === undefined ? {} : { tamano: hallado.tamano }),
  ...(hallado.tipo === "tamano-distinto" ? porQueSinHuella(hallado) : {}),
});

/**
 * Mira las fotos de un pedido en el almacén, cada una una sola vez aunque se pregunte más de una. Un error es un 503: no se
 * cierra ninguna. No escribe nada.
 */
function miradorDeFotos(deps: DependenciasDeBienes, log?: LogDeLaConciliacion) {
  const almacen = almacenDeFotos(deps);
  if (!conRetencionMinima(almacen)) throw almacenSinComprobar("El almacén no permite consultar la retención");
  const vence = Date.now() + PLAZO_DE_LA_LECTURA_AL_CERRAR_MS;
  const guardando = <T>(mirar: (foto: FotoDelCierre) => Promise<T>) => {
    const vistas = new Map<string, Promise<T>>();
    return (foto: FotoDelCierre): Promise<T> => {
      const vista = vistas.get(foto.id) ?? mirar(foto);
      vistas.set(foto.id, vista);
      return vista;
    };
  };
  const sinRespuesta = ({ id, clave }: FotoDelCierre, error: unknown) => {
    const objeto = { fotoId: id, clave, codigo: codigoDelErrorDelAlmacen(error), error: detalleDelError(error) };
    alLogDeError(log, objeto, "El almacén no respondió por una foto del cierre manual: no se cierra ninguna");
    return almacenSinComprobar("El almacén no respondió por una de las fotos", new ErrorDelAlmacen(error, clave));
  };

  /** Si está y si cumple la retención, sin leer el archivo. */
  const mirar = guardando(async (foto) => {
    const respuesta = await mirarLaFoto(almacen, foto.clave);
    if (respuesta.tipo !== "error") return respuesta;
    const { error } = respuesta;
    // El archivo está, aunque no lo subió la API: no es una falla del almacén.
    if (error instanceof ErrorDeDominio && error.codigo === "archivo-sin-huella")
      return { tipo: "sin-huella" } as const;
    throw sinRespuesta(foto, error);
  });

  /** El archivo que está en la clave, con su huella recalculada: el metadato no prueba qué contiene (T1-206). */
  const leer = guardando(async (foto) => {
    if (!conHistorial(almacen)) throw almacenSinComprobar("El almacén no permite consultar las versiones");
    const { clave, huella, tamano, id: documentoId } = foto;
    const plazo = Math.max(1, vence - Date.now());
    const buscada = { clave, huella, tamano, documentoId };
    const hallado = await buscarEnElAlmacen(almacen, buscada, undefined, plazo, tamanoMaximoDe(deps));
    if (hallado.tipo === "error") throw sinRespuesta(foto, hallado.error);
    // Lo que se lee tiene que ser la misma versión de la que se miró la retención y el tipo.
    const vista = await mirar(foto);
    const esOtra = "version" in vista && "version" in hallado && vista.version !== hallado.version;
    if (hallado.tipo === "ausente" || hallado.tipo === "borrada" || esOtra) {
      throw sinRespuesta(foto, new ClaveCambiada(`La clave ${clave} cambió mientras se miraba`));
    }
    return hallado;
  });

  /** Si en la clave está el contenido registrado (SHA-256 recalculado): prueba que el almacén es el de la foto. */
  const esLaRegistrada = async (foto: FotoDelCierre): Promise<boolean> => {
    if ((await mirar(foto)).tipo === "archivo-ausente") return false;
    const hallado = await leer(foto);
    return hallado.tipo === "esta" && hallado.huella === foto.huella;
  };

  /** Por qué no se puede asentar la que está, o `null` si está bien. Los motivos son los de la conciliación. */
  const porQueNoSeAsienta = async (foto: FotoDelCierre): Promise<Cerrable | null> => {
    const [vista, hallado] = [await mirar(foto), await leer(foto)];
    const { version, huella: recalculada, huellaDelMetadato: metadato } = hallado;
    const con = (hallazgo: HallazgoDelCierreDeFotos, detalle: Record<string, unknown> = {}): Cerrable => ({
      foto,
      hallazgo,
      encontrado: { version, huella: recalculada, tamano: hallado.tamano ?? null },
      detalle: {
        version,
        huellas: { intencion: foto.huella, metadato, recalculada },
        ...tamanoAuditado(hallado),
        ...detalle,
      },
    });
    if (vista.tipo === "sin-huella") return con("archivo-sin-huella");
    if (recalculada !== foto.huella || metadato !== foto.huella) return con("otra-huella");
    if (vista.tipo === "esta" && vista.tipoDeContenido !== foto.tipo) {
      return con("otro-tipo", { tipos: { intencion: foto.tipo, encontrado: vista.tipoDeContenido } });
    }
    const motivo = await deps.db.transaction().execute((trx) => motivoSinCandado(trx, foto));
    if (motivo === null) return null;
    // Las demás no llegan hasta acá: sus fotos no se encuentran al pedir.
    if (!esHallazgoSinAsentar(motivo)) throw new Error(`La foto ${foto.id} no se asienta por ${motivo}`);
    return con(motivo);
  };
  return { almacen, mirar, leer, esLaRegistrada, porQueNoSeAsienta };
}

/**
 * Comprueba el almacén y después cada foto (REQ-BIE-005; ADR 0002). 503 si el almacén no se pudo comprobar
 * (`comprobarParaElCierre`; también si todavía no hay ninguna foto guardada) o no respondió por alguna de las pedidas. No
 * escribe nada.
 *
 * Se cierra la que no está o no cumple la retención y, si se perdió la guardada más cercana (T1-536), también la que está y
 * no se puede asentar. 422 `foto-en-el-almacen` por las demás: la que está bien la asienta la conciliación, y con la
 * guardada más cercana sana, la que no se puede asentar la marca ella sola.
 *
 * `conHuella`: las que el pedido dice con qué contenido estaban, para leerlas otra vez aunque no haga falta.
 */
async function consultarLasFotos(
  deps: DependenciasDeBienes,
  fotos: readonly FotoDelCierre[],
  log?: LogDeLaConciliacion,
  conHuella: ReadonlySet<string> = new Set(),
): Promise<Consulta> {
  const { almacen, mirar, leer, esLaRegistrada, porQueNoSeAsienta } = miradorDeFotos(deps, log);
  const leidas = new Set(conHuella);
  let comprobado: ControlesDelCierre | null;
  try {
    comprobado = await comprobarParaElCierre(
      { db: deps.db, almacen, ...(log ? { log } : {}) },
      fotos.map((f) => f.id),
      (id) => {
        leidas.add(id);
        return esLaRegistrada(fotos.find((f) => f.id === id) as FotoDelCierre);
      },
    );
  } catch (error) {
    if (!(error instanceof AlmacenSinComprobar)) throw error;
    throw almacenSinComprobar(SIN_CONTROL, error);
  }
  if (comprobado === null) {
    log?.warn({ fotos: fotos.map((f) => f.id) }, "No hay ninguna foto guardada: no se cierra a mano ninguna");
    throw almacenSinComprobar(SIN_CONTROL);
  }
  const sinSuControl = new Set(comprobado.salteados.flatMap((s) => s.fotos));
  const cerrables: Cerrable[] = [];
  const quedan: FotoDelCierre[] = [];
  for (const foto of fotos) {
    const respuesta = await mirar(foto);
    if (respuesta.tipo === "archivo-ausente") {
      cerrables.push({ foto, hallazgo: respuesta.tipo, encontrado: null, detalle: {} });
    } else if (respuesta.tipo === "sin-retencion-compliance") {
      const { version, retencion } = respuesta;
      const hallado = leidas.has(foto.id) ? await leer(foto) : null;
      const huella = hallado?.huella ?? null;
      const detalle = {
        version,
        retencion,
        ...(hallado ? { huellas: { intencion: foto.huella, recalculada: huella } } : {}),
      };
      // Sin tamaño: se lee solo si hizo falta su contenido para comprobar el almacén, y entonces es el registrado.
      cerrables.push({ foto, hallazgo: respuesta.tipo, encontrado: { version, huella, tamano: null }, detalle });
    } else {
      const cerrable = sinSuControl.has(foto.id) ? await porQueNoSeAsienta(foto) : null;
      if (cerrable) cerrables.push(cerrable);
      else quedan.push(foto);
    }
  }
  if (quedan.length > 0) {
    throw new ErrorDeDominio({
      codigo: "foto-en-el-almacen",
      titulo: "Una foto está en el almacén",
      estado: 422,
      detalle: "Sigue pendiente y la resuelve la conciliación: la asienta o, si no se puede asentar, la marca fallida",
      errores: porFoto(quedan, "Está en el almacén: no se cierra a mano"),
    });
  }
  return { cerrables, ...comprobado };
}

/** Lo que queda en la auditoría de cada foto: qué se encontró, con la clave, la versión, las huellas y la retención. */
const auditadas = (cerrables: readonly Cerrable[]) =>
  cerrables.map(({ foto, hallazgo, detalle }) => ({
    id: foto.id,
    observacionId: foto.observacionId,
    bienId: foto.bienId,
    clave: foto.clave,
    huella: foto.huella,
    respuestaDelAlmacen: { motivo: hallazgo, ...detalle },
  }));

const comoHallazgos = (cerrables: readonly Cerrable[]) =>
  cerrables.map(({ foto, hallazgo, encontrado }) => ({ fotoId: foto.id, hallazgo, encontrado }));

/**
 * Un pedido como va a la auditoría: sin el nombre del archivo de cada foto, que puede nombrar a una persona (T1-499; Ley
 * 25.326). Sigue en la fila de la foto, que el registro nombra por su id y donde no se puede cambiar. Los motivos los saca
 * `auditarSinTextos` (T1-536).
 */
const sinNombres = (pedido: PedidoDeCierreDeFotos) => ({
  ...pedido,
  fotos: pedido.fotos.map((foto) => ({ ...foto, nombre: MARCA_DE_RESERVADO })),
});

// ---------------------------------------------------------------------------------------------------------------------
// El pedido

/**
 * Los controles salteados de esos pedidos, uno por guardada (T1-423). El que es de otra empresa o está fuera del alcance de
 * lectura del usuario sale sin sus ids, pero con cuándo se subió: una o varias pueden ser de un período con otro almacén.
 */
async function controlesSalteados(db: Db | Trx, usuario: Usuario, pedidos: readonly string[]) {
  const filas = await db
    .selectFrom("bienes.controles_salteados_del_cierre as c")
    .innerJoin("bienes.fotos_de_observacion as g", "g.id", "c.control_id")
    .select(["c.pedido_id", "c.foto_id", "c.control_id", "c.hallazgo", "g.intentada_en"])
    .where("c.pedido_id", "in", [...pedidos])
    .orderBy("g.intentada_en")
    .orderBy("c.control_id")
    .orderBy("c.foto_id")
    .execute();
  const visibles =
    filas.length === 0
      ? []
      : await db
          .selectFrom("bienes.fotos_de_observacion as f")
          .innerJoin("bienes.observaciones as o", "o.id", "f.observacion_id")
          .innerJoin("bienes.bienes as b", "b.id", "o.bien_id")
          .select(["f.id", "f.observacion_id", "o.bien_id"])
          .where("f.id", "in", [...new Set(filas.map((f) => f.control_id))])
          .where("f.empresa_id", "=", usuario.empresa)
          .where(alcanceDeLectura(usuario).enAlias("b"))
          .execute();
  return (pedidoId: string): PedidoDeCierreDeFotos["controlesSalteados"] => {
    const delPedido = filas.filter((f) => f.pedido_id === pedidoId);
    return [...new Set(delPedido.map((f) => f.control_id))].flatMap((controlId) => {
      const suyas = delPedido.filter((f) => f.control_id === controlId);
      const visible = visibles.find((v) => v.id === controlId);
      return suyas.slice(0, 1).map(({ hallazgo, intentada_en }) => ({
        fotoId: visible?.id ?? null,
        observacionId: visible?.observacion_id ?? null,
        bienId: visible?.bien_id ?? null,
        hallazgo,
        subidaEn: instante(intentada_en),
        fotos: suyas.map((f) => f.foto_id),
      }));
    });
  };
}

/** Lo que el pedido dice de cada foto, con el tamaño del archivo, que las rutas no muestran (T1-565). */
async function loQueSeVioAlPedir(db: Db, pedidoId: string) {
  const filas = await db
    .selectFrom("bienes.fotos_de_pedido_de_cierre")
    .select(["foto_id", "hallazgo", "version_encontrada", "huella_encontrada", "tamano_encontrado"])
    .where("pedido_id", "=", pedidoId)
    .execute();
  return filas.map((f) => ({
    fotoId: f.foto_id,
    hallazgo: f.hallazgo,
    encontrado:
      f.version_encontrada === null
        ? null
        : {
            version: f.version_encontrada,
            huella: f.huella_encontrada,
            tamano: f.tamano_encontrado === null ? null : Number(f.tamano_encontrado),
          },
  }));
}

type FilaDelPedido = Omit<PedidoDeCierreDeFotos, "fotos" | "controlesSalteados">;

/** Los pedidos por id, en ese orden, con sus fotos y los controles salteados como los ve el usuario. */
async function pedidosPorId(db: Db | Trx, usuario: Usuario, ids: readonly string[]): Promise<PedidoDeCierreDeFotos[]> {
  if (ids.length === 0) return [];
  const filas = await db
    .selectFrom("bienes.pedidos_de_cierre_de_fotos")
    .selectAll()
    .where("id", "in", [...ids])
    .execute();
  const fotos = await db
    .selectFrom("bienes.fotos_de_pedido_de_cierre as i")
    .innerJoin("bienes.fotos_de_observacion as f", "f.id", "i.foto_id")
    .innerJoin("bienes.observaciones as o", "o.id", "f.observacion_id")
    .select(["i.pedido_id", "i.hallazgo", "f.id", "f.observacion_id", "f.nombre", "f.estado", "o.bien_id"])
    .select(["i.version_encontrada", "i.huella_encontrada"])
    .where("i.pedido_id", "in", [...ids])
    .orderBy("f.secuencia")
    .execute();
  const salteadosDe = await controlesSalteados(db, usuario, ids);
  return ids.flatMap((id) => {
    const p = filas.find((fila) => fila.id === id);
    if (!p) return [];
    const fila: FilaDelPedido = {
      id: p.id,
      empresaId: p.empresa_id,
      linea: p.linea,
      estado: p.estado,
      motivo: p.motivo,
      pedidoPor: p.pedido_por,
      pedidoEn: instante(p.pedido_en),
      respondidoPor: p.respondido_por,
      respondidoEn: p.respondido_en === null ? null : instante(p.respondido_en),
      motivoDelRechazo: p.motivo_del_rechazo,
      retiradoEn: p.retirado_en === null ? null : instante(p.retirado_en),
      motivoDelRetiro: p.motivo_del_retiro,
    };
    return [
      {
        ...fila,
        fotos: fotos
          .filter((f) => f.pedido_id === id)
          .map((f) => ({
            fotoId: f.id,
            observacionId: f.observacion_id,
            bienId: f.bien_id,
            nombre: f.nombre,
            estado: f.estado,
            hallazgo: f.hallazgo,
            encontrado:
              f.version_encontrada === null ? null : { version: f.version_encontrada, huella: f.huella_encontrada },
          })),
        controlesSalteados: salteadosDe(id),
      },
    ];
  });
}

/**
 * El pedido de la empresa del usuario, con alcance sobre el bien actual de cada una de sus fotos; si no, 404 que nombra
 * el pedido.
 */
async function pedidoAutorizado(db: Db | Trx, usuario: Usuario, accion: Accion, id: string) {
  const noEsta = () => noEncontrado(TIPO, id);
  const [pedido] = await pedidosPorId(db, usuario, [id]);
  if (!pedido || pedido.empresaId !== usuario.empresa) throw noEsta();
  const fotos = await fotosDeLaEmpresa(
    db,
    usuario.empresa,
    pedido.fotos.map((f) => f.fotoId),
  );
  if (fotos.length !== pedido.fotos.length) throw noEsta();
  for (const foto of fotos) exigirSobreLaFoto(usuario, accion, foto, noEsta);
  return { pedido, fotos };
}

function exigirAbierto(pedido: PedidoDeCierreDeFotos): void {
  if (pedido.estado === "abierto") return;
  if (pedido.estado === "retirado") {
    throw new ErrorDeDominio({
      codigo: "cierre-retirado",
      titulo: "El pedido de cierre se retiró",
      estado: 409,
      detalle: `Quien pidió el cierre ${pedido.id} lo retiró: ya no se responde`,
    });
  }
  throw new ErrorDeDominio({
    codigo: "cierre-ya-respondido",
    titulo: "El pedido de cierre ya se respondió",
    estado: 409,
    detalle: `El pedido ${pedido.id} ya está ${pedido.estado}: se responde una sola vez`,
  });
}

/** El pedido para responderlo: abierto y pedido por otra persona. */
async function pedidoParaResponder(db: Db | Trx, usuario: Usuario, id: string) {
  const encontrado = await pedidoAutorizado(db, usuario, "escribir", id);
  exigirOtraPersona(encontrado.pedido.pedidoPor, actorDe(usuario));
  exigirAbierto(encontrado.pedido);
  return encontrado;
}

/**
 * `exigirCerrables` antes de la transacción, sin candados: entre que se leyó el pedido y se leen sus fotos, otra persona
 * lo pudo responder o retirar. Si una foto no se puede cerrar, se vuelve a leer el pedido, y si ya no está abierto se
 * informa eso y no un problema de la foto (T1-463). Confirmar escribe las fotos y el pedido en la misma transacción: si
 * se vieron las fotos cerradas, esta lectura ve el pedido confirmado.
 */
async function exigirCerrablesDelPedido(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  fotos: readonly FotoDelCierre[],
  id: string,
): Promise<void> {
  try {
    await exigirCerrables(deps.db, deps, fotos, id);
  } catch (error) {
    if (error instanceof ErrorDeDominio) await pedidoParaResponder(deps.db, usuario, id);
    throw error;
  }
}

/** El pedido para retirarlo (T1-417): abierto y pedido por el mismo usuario. El 403 es solo para quien ya lo puede ver. */
async function pedidoParaRetirar(db: Db | Trx, usuario: Usuario, id: string) {
  const { pedido } = await pedidoAutorizado(db, usuario, "escribir", id);
  exigirQuienPidio(pedido.pedidoPor, actorDe(usuario));
  exigirAbierto(pedido);
  return pedido;
}

/** Si vence la espera (la conciliación tiene la fila de una foto mientras consulta el almacén), 409 `foto-ocupada`. */
const fotoOcupada = () =>
  new ErrorDeDominio({
    codigo: "foto-ocupada",
    titulo: "Otra operación está usando las fotos o el pedido",
    estado: 409,
    detalle: "La conciliación, una carga u otro pedido las tiene tomadas: volvé a intentarlo",
  });
const conEspera = (trx: Trx, deps: DependenciasDeBienes, tomar: () => Promise<unknown>) =>
  conEsperaDelCandado(trx, deps, tomar, fotoOcupada);

const tomarPedido = (trx: Trx, id: string) =>
  trx.selectFrom("bienes.pedidos_de_cierre_de_fotos").select("id").where("id", "=", id).forUpdate().execute();

/** Los bienes `FOR SHARE` (no cambian de línea) y después las fotos `FOR UPDATE`, por id (ver la cabecera). */
async function tomarFotos(trx: Trx, fotos: readonly FotoDelCierre[]): Promise<void> {
  const bienes = [...new Set(fotos.map((f) => f.bienId))];
  await trx.selectFrom("bienes.bienes").select("id").where("id", "in", bienes).orderBy("id").forShare().execute();
  await trx
    .selectFrom("bienes.fotos_de_observacion")
    .select("id")
    .where(
      "id",
      "in",
      fotos.map((f) => f.id),
    )
    .orderBy("id")
    .forUpdate()
    .execute();
}

const publicado = (pedido: PedidoDeCierreDeFotos, autor: string, en: string): DatosCierreDeFotos => ({
  cierreId: pedido.id,
  empresaId: pedido.empresaId,
  linea: pedido.linea,
  estado: pedido.estado,
  fotos: pedido.fotos.map(({ fotoId, observacionId, bienId, hallazgo }) => ({
    fotoId,
    observacionId,
    bienId,
    hallazgo,
  })),
  pedidoPor: pedido.pedidoPor,
  en,
  autor,
});

async function releer(trx: Trx, usuario: Usuario, id: string): Promise<PedidoDeCierreDeFotos> {
  const [pedido] = await pedidosPorId(trx, usuario, [id]);
  if (!pedido) throw noEncontrado(TIPO, id);
  return pedido;
}

// ---------------------------------------------------------------------------------------------------------------------
// Las guardadas que se perdieron (T1-423)

const porFotoPedida = (salteados: readonly ControlSalteado[]): ControlSalteadoDeUnaFoto[] =>
  salteados.flatMap(({ id, hallazgo, fotos }) => fotos.map((fotoId) => ({ fotoId, controlId: id, hallazgo })));

/** Los que decía el pedido, con el id de cada control: no salen del caso de uso. */
async function salteadosAlPedir(db: Db, pedidoId: string): Promise<ControlSalteadoDeUnaFoto[]> {
  const filas = await db
    .selectFrom("bienes.controles_salteados_del_cierre")
    .select(["foto_id", "control_id", "hallazgo"])
    .where("pedido_id", "=", pedidoId)
    .execute();
  return filas.map((f) => ({ fotoId: f.foto_id, controlId: f.control_id, hallazgo: f.hallazgo }));
}

/**
 * Registra cada guardada que se perdió, para que alguien la investigue: no cambia su estado. Una vez por foto y hallazgo:
 * la que ya estaba registrada no se audita ni se publica de nuevo. Se insertan en orden de id, así dos pedidos a la vez que
 * saltean las mismas no se traban entre sí (T1-536).
 * Lo que se audita y se publica es de la empresa de la foto: no nombra el pedido con el que se supo, que puede ser de otra.
 */
async function registrarLasPerdidas(trx: Trx, actor: string, ahora: Date, salteados: readonly ControlSalteado[]) {
  if (salteados.length === 0) return;
  const deCadaUna = new Map(salteados.map((s) => [s.id, s]));
  const filas = await trx
    .selectFrom("bienes.fotos_de_observacion as f")
    .innerJoin("bienes.observaciones as o", "o.id", "f.observacion_id")
    .innerJoin("bienes.bienes as b", "b.id", "o.bien_id")
    .select(["f.id", "f.observacion_id", "f.empresa_id", "f.huella", "o.bien_id", "b.linea"])
    .where("f.id", "in", [...deCadaUna.keys()])
    .execute();
  const enOrden = salteados.toSorted((a, b) => (a.id < b.id ? -1 : 1));
  const fotos = enOrden.flatMap(({ id }) => filas.filter((f) => f.id === id));
  const nuevas = await trx
    .insertInto("bienes.fotos_guardadas_perdidas")
    .values(
      fotos.map((f) => ({
        foto_id: f.id,
        empresa_id: f.empresa_id,
        hallazgo: (deCadaUna.get(f.id) as ControlSalteado).hallazgo,
        registrada_por: actor,
        registrada_en: ahora,
      })),
    )
    .onConflict((oc) => oc.columns(["foto_id", "hallazgo"]).doNothing())
    .returning("foto_id")
    .execute();
  const registradas = new Set(nuevas.map((n) => n.foto_id));
  for (const f of fotos.filter(({ id }) => registradas.has(id))) {
    const { id: _id, fotos: _pedidas, ...visto } = deCadaUna.get(f.id) as ControlSalteado;
    await auditar<TablasDeBienes>(trx, {
      actor,
      accion: ACCIONES_DEL_CIERRE_DE_FOTOS.registrarPerdida,
      recurso: recursoDeObservacion(f.observacion_id),
      despues: { fotoId: f.id, bienId: f.bien_id, huella: f.huella, ...visto },
    });
    const datos: DatosFotoGuardadaPerdida = {
      fotoId: f.id,
      observacionId: f.observacion_id,
      bienId: f.bien_id,
      empresaId: f.empresa_id,
      linea: f.linea,
      hallazgo: visto.hallazgo,
      en: instante(ahora),
    };
    await publicar(trx, { ...EVENTOS_DE_BIENES.fotoGuardadaPerdida, datos });
  }
}

/**
 * Las que se saltean al confirmar y el pedido no decía: quedan registradas en su propia transacción, porque la confirmación
 * va a dar 409 y sin esto la pérdida quedaría solo en el log. Va después de autorizar a quien confirma, y repetir la
 * confirmación no las registra de nuevo. Devuelve lo que decía el pedido.
 */
async function registrarLasQueNoDice(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  pedidoId: string,
  salteados: readonly ControlSalteado[],
): Promise<ControlSalteadoDeUnaFoto[]> {
  if (salteados.length === 0) return [];
  const delPedido = await salteadosAlPedir(deps.db, pedidoId);
  const otras = new Set(controlesQueElPedidoNoDice(delPedido, porFotoPedida(salteados)).map((c) => c.controlId));
  if (otras.size > 0) {
    await enTransaccion(deps.db, (trx) =>
      registrarLasPerdidas(
        trx,
        actorDe(usuario),
        ahoraDe(deps),
        salteados.filter((s) => otras.has(s.id)),
      ),
    );
  }
  return delPedido;
}

// ---------------------------------------------------------------------------------------------------------------------
// Escritura

/**
 * Pide cerrar fotos perdidas, o que están y no se pueden asentar (T1-536), elegidas una por una y con motivo escrito
 * (REQ-BIE-005; contrato 6.3.5). Todas de la misma línea (422), hasta `MAXIMO_DE_FOTOS_POR_CIERRE`. No cambia el estado de
 * ninguna: queda abierto hasta que otra persona lo responda, y mientras tanto se pueden reenviar y la conciliación las
 * puede asentar.
 */
export async function pedirCierreDeFotos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  entrada: EntradaDePedidoDeCierre,
  log?: LogDeLaConciliacion,
): Promise<PedidoDeCierreDeFotos> {
  exigirConcesionario(usuario);
  const { motivo, fotos: ids } = validarPedidoDeCierre(entrada);
  const pedidas = await fotosParaPedir(deps.db, usuario, ids);
  exigirUnaLinea(pedidas);
  await exigirCerrables(deps.db, deps, pedidas, null);
  const { cerrables, controles, salteados } = await consultarLasFotos(deps, pedidas, log);
  return enTransaccion(deps.db, async (trx) => {
    await conEspera(trx, deps, () => tomarFotos(trx, pedidas));
    const fotos = await fotosParaPedir(trx, usuario, ids);
    await exigirCerrables(trx, deps, fotos, null);
    const linea = exigirUnaLinea(fotos);
    const id = nuevoId("cdf");
    const pedidoPor = actorDe(usuario);
    const pedidoEn = ahoraDe(deps);
    await trx
      .insertInto("bienes.pedidos_de_cierre_de_fotos")
      .values({
        id,
        empresa_id: usuario.empresa,
        linea,
        motivo,
        cantidad: fotos.length,
        pedido_por: pedidoPor,
        pedido_en: pedidoEn,
      })
      .execute();
    await trx
      .insertInto("bienes.fotos_de_pedido_de_cierre")
      .values(
        cerrables.map(({ foto, hallazgo, encontrado }) => ({
          pedido_id: id,
          foto_id: foto.id,
          empresa_id: usuario.empresa,
          hallazgo,
          version_encontrada: encontrado?.version ?? null,
          huella_encontrada: encontrado?.huella ?? null,
          tamano_encontrado: encontrado?.tamano ?? null,
        })),
      )
      .execute();
    if (salteados.length > 0) {
      await registrarLasPerdidas(trx, pedidoPor, pedidoEn, salteados);
      await trx
        .insertInto("bienes.controles_salteados_del_cierre")
        .values(
          porFotoPedida(salteados).map((s) => ({
            pedido_id: id,
            foto_id: s.fotoId,
            control_id: s.controlId,
            hallazgo: s.hallazgo,
          })),
        )
        .execute();
    }
    const pedido = await releer(trx, usuario, id);
    await auditarSinTextos(trx, {
      de: "cierreDeFotos",
      empresaId: usuario.empresa,
      actor: pedidoPor,
      accion: ACCIONES_DEL_CIERRE_DE_FOTOS.pedir,
      recurso: recurso(id),
      despues: { ...pedido, fotos: auditadas(cerrables), fotosDeControl: controles, controlesSalteados: salteados },
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.cierreDeFotosPedido,
      datos: publicado(pedido, pedidoPor, pedido.pedidoEn),
    });
    return pedido;
  });
}

/** La línea de las fotos; 422 si son de más de una: el pedido lo confirma alguien con alcance sobre esa línea. */
function exigirUnaLinea(fotos: readonly FotoDelCierre[]): string {
  const [linea, ...otras] = new Set(fotos.map((f) => f.linea));
  if (linea !== undefined && otras.length === 0) return linea;
  throw new ErrorDeDominio({
    codigo: "cierre-de-varias-lineas",
    titulo: "Las fotos son de más de una línea",
    estado: 422,
    detalle: "Un pedido de cierre es de una sola línea: hacé uno por línea",
    errores: [{ campo: "fotos", mensaje: "Todas de bienes de la misma línea" }],
  });
}

/**
 * La que tiene bien el archivo se cierra solo porque su bien o su línea no admiten asentarla: con los bienes tomados, que
 * el motivo siga siendo el mismo. Si no, 409 `foto-con-otro-hallazgo`.
 */
async function exigirQueSigaSinAsentarse(trx: Trx, cerrables: readonly Cerrable[]): Promise<void> {
  for (const { foto, hallazgo } of cerrables) {
    if (hallazgo !== "informe-inicial-cerrado" && hallazgo !== "bien-no-transferido") continue;
    if ((await motivoSinCandado(trx, foto)) === hallazgo) continue;
    throw new ErrorDeDominio({
      codigo: "foto-con-otro-hallazgo",
      titulo: "Una foto ya se puede asentar",
      estado: 409,
      detalle: "No se cerró ninguna foto: hay que rechazar el pedido y pedirlo de nuevo",
      errores: porFoto([foto], `Al pedir, ${hallazgo}`),
    });
  }
}

/**
 * Confirma el pedido otra persona del concesionario (REQ-BIE-005): comprueba de nuevo el almacén y cada foto, y las deja
 * todas `fallida`, que no vuelve atrás. Todo o nada: si una ya no está pendiente (409), está bien en el almacén (422) o el
 * almacén no respondió (503), no cierra ninguna y el pedido sigue abierto. Tampoco si el almacén responde por una foto
 * otra cosa que al pedir, u otra versión u otro contenido (409 `foto-con-otro-hallazgo`), o si para comprobarlo hay que
 * saltear una guardada que el pedido no decía (409 `controles-distintos`; esa guardada queda registrada como perdida
 * igual): hay que rechazarlo y pedirlo de nuevo. Si lo pidió el mismo usuario, 403.
 */
export async function confirmarCierreDeFotos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  log?: LogDeLaConciliacion,
): Promise<PedidoDeCierreDeFotos> {
  exigirConcesionario(usuario);
  const { pedido: pedidoAntes, fotos: delPedido } = await pedidoParaResponder(deps.db, usuario, id);
  await exigirCerrablesDelPedido(deps, usuario, delPedido, id);
  const conHuella = new Set(pedidoAntes.fotos.flatMap((f) => (f.encontrado?.huella ? [f.fotoId] : [])));
  const { cerrables, controles, salteados } = await consultarLasFotos(deps, delPedido, log, conHuella);
  const delPedidoSalteados = await registrarLasQueNoDice(deps, usuario, id, salteados);
  // Lo que dice el pedido no cambia (`constancia_inmutable`): alcanza con mirarlo antes de la transacción.
  exigirMismoHallazgo(await loQueSeVioAlPedir(deps.db, id), comoHallazgos(cerrables));
  exigirMismosControles(delPedidoSalteados, porFotoPedida(salteados));
  return enTransaccion(deps.db, async (trx) => {
    await conEspera(trx, deps, async () => {
      await tomarPedido(trx, id);
      await tomarFotos(trx, delPedido);
    });
    const { pedido: anterior, fotos } = await pedidoParaResponder(trx, usuario, id);
    await exigirCerrables(trx, deps, fotos, id);
    await exigirQueSigaSinAsentarse(trx, cerrables);
    const actor = actorDe(usuario);
    const ahora = ahoraDe(deps);
    // Las fotos antes que el pedido: la base no lo deja confirmado si alguna no quedó `fallida`.
    await trx
      .updateTable("bienes.fotos_de_observacion")
      .set({ estado: "fallida" })
      .where(
        "id",
        "in",
        fotos.map((f) => f.id),
      )
      .where("estado", "=", "pendiente")
      .execute();
    await trx
      .updateTable("bienes.pedidos_de_cierre_de_fotos")
      .set({ estado: "confirmado", respondido_por: actor, respondido_en: ahora })
      .where("id", "=", id)
      .execute();
    const pedido = await releer(trx, usuario, id);
    const cerradas = auditadas(cerrables);
    await auditarSinTextos(trx, {
      de: "cierreDeFotos",
      empresaId: usuario.empresa,
      actor,
      accion: ACCIONES_DEL_CIERRE_DE_FOTOS.confirmar,
      recurso: recurso(id),
      antes: sinNombres(anterior),
      despues: { ...pedido, fotos: cerradas, fotosDeControl: controles, controlesSalteados: salteados },
    });
    // El cambio de estado queda también en la historia de cada observación, como el que marca el worker.
    for (const observacionId of new Set(cerradas.map((f) => f.observacionId))) {
      await auditarSinTextos(trx, {
        de: "cierreDeFotos",
        empresaId: usuario.empresa,
        actor,
        accion: ACCIONES_DEL_CIERRE_DE_FOTOS.cerrar,
        recurso: recursoDeObservacion(observacionId),
        despues: {
          cierreId: id,
          motivo: pedido.motivo,
          pedidoPor: pedido.pedidoPor,
          confirmadoPor: actor,
          fotos: cerradas.filter((f) => f.observacionId === observacionId),
        },
      });
    }
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.cierreDeFotosConfirmado,
      datos: publicado(pedido, actor, instante(ahora)),
    });
    return pedido;
  });
}

/**
 * Rechaza el pedido otra persona del concesionario, con su motivo (REQ-BIE-005). No cambia ninguna foto ni consulta el
 * almacén: también sirve para soltar un pedido que ya no se puede confirmar. En la auditoría queda lo que el almacén
 * respondió al pedir.
 */
export async function rechazarCierreDeFotos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  entrada: { motivo?: string | null },
): Promise<PedidoDeCierreDeFotos> {
  exigirConcesionario(usuario);
  await pedidoParaResponder(deps.db, usuario, id);
  const motivo = validarMotivoDelRechazo(entrada.motivo);
  return enTransaccion(deps.db, async (trx) => {
    await conEspera(trx, deps, () => tomarPedido(trx, id));
    const { pedido: anterior } = await pedidoParaResponder(trx, usuario, id);
    const actor = actorDe(usuario);
    const ahora = ahoraDe(deps);
    await trx
      .updateTable("bienes.pedidos_de_cierre_de_fotos")
      .set({ estado: "rechazado", respondido_por: actor, respondido_en: ahora, motivo_del_rechazo: motivo })
      .where("id", "=", id)
      .execute();
    const pedido = await releer(trx, usuario, id);
    await auditarSinTextos(trx, {
      de: "cierreDeFotos",
      empresaId: usuario.empresa,
      actor,
      accion: ACCIONES_DEL_CIERRE_DE_FOTOS.rechazar,
      recurso: recurso(id),
      antes: sinNombres(anterior),
      despues: sinNombres(pedido),
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.cierreDeFotosRechazado,
      datos: publicado(pedido, actor, instante(ahora)),
    });
    return pedido;
  });
}

/**
 * Retira el pedido quien lo pidió, mientras esté abierto y con su motivo (T1-417; REQ-BIE-005; contrato 6.3.5). No cambia
 * ninguna foto ni consulta el almacén: las deja libres para otro pedido. Toma la misma fila que quien responde: si las
 * dos van a la vez gana una y la otra da 409. Otra persona, 403 `no-es-quien-pidio`.
 */
export async function retirarCierreDeFotos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
  entrada: { motivo?: string | null },
): Promise<PedidoDeCierreDeFotos> {
  exigirConcesionario(usuario);
  await pedidoParaRetirar(deps.db, usuario, id);
  const motivo = validarMotivoDelRetiro(entrada.motivo);
  return enTransaccion(deps.db, async (trx) => {
    await conEspera(trx, deps, () => tomarPedido(trx, id));
    const anterior = await pedidoParaRetirar(trx, usuario, id);
    const actor = actorDe(usuario);
    const ahora = ahoraDe(deps);
    await trx
      .updateTable("bienes.pedidos_de_cierre_de_fotos")
      .set({ estado: "retirado", retirado_por: actor, retirado_en: ahora, motivo_del_retiro: motivo })
      .where("id", "=", id)
      .execute();
    const pedido = await releer(trx, usuario, id);
    await auditarSinTextos(trx, {
      de: "cierreDeFotos",
      empresaId: usuario.empresa,
      actor,
      accion: ACCIONES_DEL_CIERRE_DE_FOTOS.retirar,
      recurso: recurso(id),
      antes: sinNombres(anterior),
      despues: sinNombres(pedido),
    });
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.cierreDeFotosRetirado,
      datos: publicado(pedido, actor, instante(ahora)),
    });
    return pedido;
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Lectura

/** Un pedido de cierre, con el motivo que lee quien lo responde; 404 si es de otra empresa o de otro alcance. */
export async function leerCierreDeFotos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  id: string,
): Promise<PedidoDeCierreDeFotos> {
  exigirConcesionario(usuario);
  return (await pedidoAutorizado(deps.db, usuario, "leer", id)).pedido;
}

/**
 * Los pedidos de cierre de la empresa del usuario, filtrados en SQL: solo los que tienen todas sus fotos en bienes de su
 * alcance, como `leerCierreDeFotos`. Con `porResponder`, los abiertos que pidió otra persona (T1-417). Paginados por id:
 * el cursor es solo una cota, no se lee su fila.
 */
export async function listarCierresDeFotos(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeCierresDeFotos = {},
): Promise<{ cierres: PedidoDeCierreDeFotos[]; siguiente: string | null }> {
  exigirConcesionario(usuario);
  const limite = limiteDeListado(filtro.limite);
  let consulta = deps.db
    .selectFrom("bienes.pedidos_de_cierre_de_fotos as p")
    .select("p.id")
    .where("p.empresa_id", "=", usuario.empresa)
    .where("p.cantidad", "=", (eb) =>
      eb
        .selectFrom("bienes.fotos_de_pedido_de_cierre as i")
        .innerJoin("bienes.fotos_de_observacion as f", "f.id", "i.foto_id")
        .innerJoin("bienes.observaciones as o", "o.id", "f.observacion_id")
        .innerJoin("bienes.bienes as b", "b.id", "o.bien_id")
        .select(sql<number>`count(*)::int`.as("visibles"))
        .whereRef("i.pedido_id", "=", "p.id")
        .where(alcanceDeLectura(usuario).enAlias("b")),
    )
    .orderBy("p.id")
    .limit(limite + 1);
  if (filtro.estado) consulta = consulta.where("p.estado", "=", filtro.estado);
  if (filtro.linea) consulta = consulta.where("p.linea", "=", filtro.linea);
  if (filtro.porResponder) {
    // Lo mismo que exige `pedidoParaResponder`: si no, saldría uno que después da 403.
    consulta = consulta
      .where("p.estado", "=", "abierto")
      .where(sql<boolean>`lower(btrim(p.pedido_por)) <> ${normalizado(actorDe(usuario))}`);
  }
  if (filtro.despuesDe) consulta = consulta.where("p.id", ">", filtro.despuesDe);
  const ids = (await consulta.execute()).map((f) => f.id);
  const pagina = ids.slice(0, limite);
  return {
    cierres: await pedidosPorId(deps.db, usuario, pagina),
    siguiente: ids.length > limite ? (pagina.at(-1) ?? null) : null,
  };
}

/**
 * Las fotos `pendiente` de la empresa del usuario que la conciliación ya no resuelve sola: su último intento tiene más de
 * `ESPERA_DE_LA_CONCILIACION_MS`. No consulta el almacén, así que puede haber sanas: las que esperan porque su línea está
 * frenada. Filtradas por el alcance en SQL sobre el bien y paginadas por id.
 */
export async function listarFotosSinConciliar(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeFotosSinConciliar = {},
): Promise<{ fotos: FotoSinConciliar[]; siguiente: string | null }> {
  exigirConcesionario(usuario);
  const limite = limiteDeListado(filtro.limite);
  let consulta = deps.db
    .selectFrom("bienes.fotos_de_observacion as f")
    .innerJoin("bienes.observaciones as o", "o.id", "f.observacion_id")
    .innerJoin("bienes.bienes as b", (j) =>
      j.onRef("b.id", "=", "o.bien_id").onRef("b.empresa_id", "=", "f.empresa_id"),
    )
    .innerJoin("bienes.versiones_bien as v", (j) =>
      j.onRef("v.bien_id", "=", "b.id").on(sql<boolean>`v.vigente_hasta is null`),
    )
    .select(["f.id", "f.observacion_id", "f.nombre", "f.huella", "f.registrada_en", "f.intentada_en"])
    .select(["b.id as bien_id", "b.linea", "b.ramal", "v.tipo as tipo_del_bien", "v.descripcion"])
    .select((eb) =>
      eb
        .selectFrom("bienes.fotos_de_pedido_de_cierre as i")
        .innerJoin("bienes.pedidos_de_cierre_de_fotos as p", "p.id", "i.pedido_id")
        .select("p.id")
        .whereRef("i.foto_id", "=", "f.id")
        .where("p.estado", "=", "abierto")
        .limit(1)
        .as("pedido_id"),
    )
    .where("f.empresa_id", "=", usuario.empresa)
    .where("f.estado", "=", "pendiente")
    .where("f.intentada_en", "<", new Date(ahoraDe(deps).getTime() - ESPERA_DE_LA_CONCILIACION_MS))
    .where(alcanceDeLectura(usuario).enAlias("b"))
    .orderBy("f.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("b.linea", "=", filtro.linea);
  if (filtro.bienId) consulta = consulta.where("b.id", "=", filtro.bienId);
  if (filtro.despuesDe) consulta = consulta.where("f.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    fotos: pagina.map((f) => ({
      fotoId: f.id,
      observacionId: f.observacion_id,
      bien: { id: f.bien_id, tipo: f.tipo_del_bien, descripcion: f.descripcion },
      linea: f.linea,
      ramal: f.ramal,
      nombre: f.nombre,
      huella: f.huella,
      registradaEn: instante(f.registrada_en),
      pendienteDesde: instante(f.intentada_en),
      pedidoDeCierreId: f.pedido_id,
    })),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

/**
 * Las fotos `guardada` de la empresa que ya no están en el almacén o no tienen la retención, para investigarlas (T1-423;
 * REQ-BIE-005; contrato 6.3.5). Son las que se encontraron al pedir o confirmar un cierre: no es una revisión de todas las guardadas.
 * De cada una, lo último que se registró. Con el alcance de lectura sobre su bien, y paginadas por id.
 */
export async function listarFotosGuardadasPerdidas(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  filtro: FiltroDeFotosGuardadasPerdidas = {},
): Promise<{ fotos: FotoGuardadaPerdida[]; siguiente: string | null }> {
  exigirConcesionario(usuario);
  const limite = limiteDeListado(filtro.limite);
  let consulta = deps.db
    .selectFrom("bienes.fotos_guardadas_perdidas as p")
    .innerJoin("bienes.fotos_de_observacion as f", "f.id", "p.foto_id")
    .innerJoin("bienes.observaciones as o", "o.id", "f.observacion_id")
    .innerJoin("bienes.bienes as b", "b.id", "o.bien_id")
    .innerJoin("bienes.versiones_bien as v", (j) =>
      j.onRef("v.bien_id", "=", "b.id").on(sql<boolean>`v.vigente_hasta is null`),
    )
    .distinctOn("p.foto_id")
    .select(["p.foto_id", "p.hallazgo", "p.registrada_en", "f.observacion_id", "f.nombre", "f.huella"])
    .select(["b.id as bien_id", "b.linea", "b.ramal", "v.tipo as tipo_del_bien", "v.descripcion"])
    .where("p.empresa_id", "=", usuario.empresa)
    .where(alcanceDeLectura(usuario).enAlias("b"))
    .orderBy("p.foto_id")
    .orderBy("p.registrada_en", "desc")
    // Si las dos son del mismo instante, la que dice que no está.
    .orderBy("p.hallazgo")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("b.linea", "=", filtro.linea);
  if (filtro.despuesDe) consulta = consulta.where("p.foto_id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    fotos: pagina.map((f) => ({
      fotoId: f.foto_id,
      observacionId: f.observacion_id,
      bien: { id: f.bien_id, tipo: f.tipo_del_bien, descripcion: f.descripcion },
      linea: f.linea,
      ramal: f.ramal,
      nombre: f.nombre,
      huella: f.huella,
      hallazgo: f.hallazgo,
      registradaEn: instante(f.registrada_en),
    })),
    siguiente: filas.length > limite ? (pagina.at(-1)?.foto_id ?? null) : null,
  };
}
