// Conformidad de BCyL o de la CNRT a las correcciones del informe inicial de la red (REQ-RED-022 y REQ-RED-023; T1-210;
// contrato 6.1.1, 6.1.4 a 6.1.6, 6.3.5, 9.6.7 y 34.3; ADR 0017, opción A + D).
//
// Una corrección de un dato del pliego que carga el concesionario queda `propuesta` y no mueve la línea de base del
// contrato 9.6.7 hasta que la otra parte del relevamiento conjunto da su conformidad (contrato 6.1.1: el informe inicial
// es del concesionario, la CNRT y BCyL; 6.1.4 a 6.1.6: no lo fija una sola parte).
//
// A: la conformidad es un acta o nota firmada fuera del sistema con la huella de las correcciones que cubre impresa
// antes de firmar (`huellaDeLasCorrecciones`). Se sube su PDF al almacén (COMPLIANCE, con su SHA-256) y se registra la
// «constancia de quién dio la conformidad según el acta» (parte, representante, cargo y fecha), quién la cargó y
// cuándo: nunca una firma. El documento del representante va a `textos_de_la_auditoria`, y la conformidad y su registro
// llevan el id de esa fila (T1-500; Ley 25.326). D: la huella se comunica por medio fehaciente (contrato 34.3) a la CNRT
// y a las partes, con la constancia de envío subida al almacén; la conformidad se encadena en la auditoría en la misma
// transacción y se guarda la secuencia y la huella de ese registro.
//
// Lo que entra en COMPLIANCE no se borra: antes de subir nada se valida la entrada, se exige el permiso y se revisan
// las correcciones, el plazo, la huella y que la conformidad tenga efecto en la línea de base. Las cargas de
// conformidades de una línea se ordenan con un candado de sesión desde antes de subir hasta el final, así que dos
// pedidos concurrentes no suben los dos sus PDF. Dentro de la transacción, con el candado del informe inicial de la
// línea, se vuelve a revisar todo (el cierre o una corrección nueva pudieron entrar mientras se subía el PDF); si el
// pedido falla después de subir algo, se audita el intento rechazado con la clave y la huella de lo subido.
import { type Almacen, huellaSha256, validarArchivo, validarClaveComun } from "@crm/archivos";
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { exigir, SIN_RESTRICCION, tieneRol, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId, prohibido, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import {
  type ArchivoDelAlmacen,
  type Conexion,
  type ConformidadDeCorrecciones,
  type DatosConformidadDeCorreccionesRegistrada,
  EVENTOS_DE_RED_FERROVIARIA,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { huellaDeContenido } from "../dominio/huella.ts";
import {
  type ContenidoDeLaConformidad,
  type CorreccionDeLaConformidad,
  claveDeElemento,
  conformidadesSinEfecto,
  conformidadInvalida,
  contenidoDeLaConformidad,
  correccionYaConforme,
  type DatosDeLaConformidad,
  type DestinatarioDeLaHuella,
  finDelInformeInicial,
  fueraDeTermino,
  type MedioFehaciente,
  type ParteDeLaConformidad,
  sinInventarioDeInicio,
  type TipoDeElemento,
  validarConformidad,
} from "../dominio/inventarioDeInicio.ts";
import type { ErrorDeCampo, FechaCivil } from "../dominio/vigencia.ts";
import { fechaCivilEnArgentina } from "../dominio/vigencia.ts";
import {
  candadoDe,
  correccionesDelInforme,
  describirCierre,
  exigirLinea,
  type FilaDeInventario,
  leerCierre,
  leerInventario,
} from "./inventarioDeInicio.ts";
import { guardarTextos } from "./textosDeLaAuditoria.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.lineas" | "red.ramales">;

/** El acta y la constancia de envío: solo PDF (el almacén acepta también JPEG y PNG). */
const PDF = "application/pdf";

/**
 * Tamaño máximo de cada PDF si el módulo no recibe `tamanoMaximoDeArchivo`: 50 MiB, el valor por omisión de
 * `ARCHIVOS_TAMANO_MAXIMO_MB` (`plataforma/archivos/src/configuracion.ts`).
 */
export const TAMANO_MAXIMO_PREDETERMINADO = 50 * 1024 * 1024;

/** La acción con que se encadena la conformidad en la auditoría. */
export const ACCION_DE_LA_CONFORMIDAD = "registrar-conformidad-de-correcciones";

/** El recurso de la auditoría de una conformidad. */
export const recursoDeLaConformidad = (id: string) => `red-ferroviaria.conformidad-de-correcciones/${id}`;

/** Lo que el caso de uso recibe de la app: la base, el almacén (opcional: sin él, 503), el reloj y el tope de los PDF. */
export type DependenciasDeConformidad<E = unknown> = {
  db: Kysely<E> | Transaction<E>;
  /** Almacén con bloqueo de objetos (`crearAlmacen` de `@crm/archivos`). Sin él, cargar la conformidad responde 503. */
  almacen?: Almacen;
  reloj?: Reloj;
  tamanoMaximoDeArchivo?: number;
};

/** Un PDF tal como llega: tipo y bytes. */
export type PdfNuevo = { tipo?: string | null; contenido?: Uint8Array | null };

/** El pedido: lo que figura en el acta de conformidad (ver `validarConformidad`) y los dos PDF. */
export type PedidoDeConformidad = {
  linea?: unknown;
  discrepancias?: unknown;
  huellaDelContenido?: unknown;
  constancia?: unknown;
  comunicacion?: unknown;
  /** El PDF del acta o nota de conformidad firmada. */
  acta?: PdfNuevo | null;
  /** El PDF de la constancia de envío o recepción de la comunicación fehaciente. */
  constanciaDeEnvio?: PdfNuevo | null;
};

/** Quién carga, en la auditoría: el mismo formato que el resto de la plataforma. */
export const actorDe = (usuario: Usuario) => `usuario:${usuario.id}`;

/**
 * El usuario puede escribir en la red de la línea (y el ramal) según su alcance. La red no es de una empresa (ADR 0009
 * §2, como en `lecturas.ts`): la dimensión empresa no la restringe, salvo un alcance sin ninguna empresa, que no ve
 * nada. Fuera del alcance, 404; un rol de solo lectura (la CNRT; REQ-PLA-006), 403.
 */
function exigirEscrituraEnLaRed(usuario: Usuario, recurso: { linea: string; ramal?: string }) {
  const { alcance } = usuario;
  const sinEmpresas = alcance.empresas !== SIN_RESTRICCION && alcance.empresas.length === 0;
  const deLaRed: Usuario = {
    ...usuario,
    alcance: sinEmpresas
      ? { empresas: SIN_RESTRICCION, lineas: [], ramales: [] }
      : { ...alcance, empresas: SIN_RESTRICCION },
  };
  exigir(deLaRed, "escribir", {
    tipo: "Informe inicial",
    id: recurso.linea,
    empresa: "",
    linea: recurso.linea,
    ...(recurso.ramal === undefined ? {} : { ramal: recurso.ramal }),
  });
}

/**
 * Quién carga la conformidad: un usuario con el rol `concesionario`. Contrato 6.1.1: el informe inicial es del
 * concesionario con la CNRT y BCyL (no de un subcontratista ni de un operador; contrato 7.2.10.2 los separa del
 * concesionario); REQ-PLA-006 y técnico 10.2: `cnrt` es de solo lectura, así que la carga la hace el concesionario con
 * el acta de la otra parte (como en T1-167 y T1-175).
 */
function exigirConcesionario(usuario: Usuario) {
  if (!tieneRol(usuario, "concesionario")) {
    throw prohibido(
      "La conformidad de BCyL o de la CNRT la carga el concesionario con el acta de la otra parte (contrato 6.1.1)",
    );
  }
}

export function almacenDeLasActas(deps: Pick<DependenciasDeConformidad, "almacen">): Almacen {
  if (!deps.almacen) {
    throw new ErrorDeDominio({
      codigo: "almacen-no-configurado",
      titulo: "El almacén de las actas no está disponible",
      estado: 503,
      detalle: "La API no tiene configurado el almacén de archivos con bloqueo de objetos",
    });
  }
  return deps.almacen;
}

type PdfValidado = { contenido: Uint8Array; huella: string };

/**
 * Valida un PDF sin tocar el almacén: solo `application/pdf` (415), hasta el tamaño máximo (413) y con la firma del
 * formato (415). Si no vino, la falta va al 422 con las demás.
 */
export function validarPdf(
  deps: Pick<DependenciasDeConformidad, "tamanoMaximoDeArchivo">,
  archivo: PdfNuevo | null | undefined,
  campo: string,
  errores: ErrorDeCampo[],
): PdfValidado | null {
  const contenido = archivo?.contenido;
  if (!(contenido instanceof Uint8Array) || contenido.length === 0) {
    errores.push({ campo: `${campo}/contenido`, mensaje: "El PDF" });
    return null;
  }
  const tipo = archivo?.tipo ?? "";
  if (tipo !== PDF) {
    throw new ErrorDeDominio({
      codigo: "tipo-no-permitido",
      titulo: "Tipo de archivo no permitido",
      estado: 415,
      detalle: `Solo PDF (${PDF}); llegó ${tipo || "sin tipo"}`,
      errores: [{ campo: `${campo}/tipo`, mensaje: `Solo ${PDF}` }],
    });
  }
  validarArchivo(
    { tipo, contenido },
    { tamanoMaximo: deps.tamanoMaximoDeArchivo ?? TAMANO_MAXIMO_PREDETERMINADO, tiposPermitidos: [PDF] },
  );
  return { contenido, huella: huellaSha256(contenido) };
}

/**
 * Sube el PDF a su clave y comprueba que el almacén guardó el mismo archivo; si no, 502 y nada en la base. Lo que el
 * almacén guardó se anota en `subidos` apenas responde, aunque no coincida, para auditarlo si el pedido falla.
 */
export async function subirPdf(
  almacen: Almacen,
  clave: string,
  pdf: PdfValidado,
  subidos: ArchivoDelAlmacen[],
): Promise<ArchivoDelAlmacen> {
  validarClaveComun(clave);
  let guardado: Awaited<ReturnType<Almacen["subir"]>>;
  try {
    guardado = await almacen.subir({ clave, tipo: PDF, contenido: pdf.contenido });
  } catch (causa) {
    const error = new ErrorDeDominio({
      codigo: "archivo-no-subido",
      titulo: "El almacén no guardó el PDF",
      estado: 502,
      detalle: "No se registró nada: volvé a intentarlo",
    });
    error.cause = causa;
    throw error;
  }
  subidos.push({
    clave: guardado.clave,
    version: guardado.version,
    huella: guardado.huella,
    tamano: pdf.contenido.length,
  });
  if (guardado.clave !== clave || guardado.huella !== pdf.huella) {
    throw new ErrorDeDominio({
      codigo: "huella-del-almacen-no-coincide",
      titulo: "El almacén guardó otro archivo",
      estado: 502,
      detalle: "La huella que devolvió el almacén no es la calculada: no se registró nada",
    });
  }
  return { clave, version: guardado.version, huella: pdf.huella, tamano: pdf.contenido.length };
}

type FilaDeCorreccion = {
  id: string;
  linea: string;
  tipo: string;
  elemento_tipo: TipoDeElemento;
  elemento_id: string;
  ramal: string;
  km_desde: string;
  km_hasta: string;
  atributo: string | null;
  valor_original: unknown;
  valor_nuevo: unknown;
  relevado_el: string;
  acta: string;
  autor: string;
  conforme: boolean;
};

async function leerCorrecciones(conexion: Conexion, ids: readonly string[]): Promise<Map<string, FilaDeCorreccion>> {
  const { rows } = await sql<FilaDeCorreccion>`
    select d.id::text as id, d.linea, d.tipo, d.elemento_tipo, d.elemento_id::text as elemento_id, d.ramal,
           d.km_desde::text as km_desde, d.km_hasta::text as km_hasta, d.atributo, d.valor_original, d.valor_nuevo,
           d.relevado_el::text as relevado_el, d.acta, d.autor, (c.discrepancia_id is not null) as conforme
      from red_ferroviaria.discrepancias_del_informe_inicial d
      left join red_ferroviaria.correcciones_conformes c on c.discrepancia_id = d.id
     where d.id = any(${ids as string[]}::bigint[])`.execute(conexion);
  return new Map(rows.map((f) => [f.id, f]));
}

const aCorreccionDeLaConformidad = (f: FilaDeCorreccion): CorreccionDeLaConformidad => ({
  discrepanciaId: f.id,
  clave: claveDeElemento(f.elemento_tipo, f.elemento_id),
  ramal: f.ramal,
  kmDesde: Number(f.km_desde),
  kmHasta: Number(f.km_hasta),
  atributo: f.atributo as string,
  valorOriginal: f.valor_original,
  valorNuevo: f.valor_nuevo,
  relevadoEl: f.relevado_el,
  acta: f.acta,
});

/**
 * Las correcciones que cubre la conformidad, revisadas: que existan (404), que sean correcciones de la línea (422
 * `conformidad-invalida`) y que el usuario pueda escribir en su ramal (404/403). Devuelve el contenido cuya huella se
 * imprime en el acta.
 */
async function correccionesDeLaLinea(
  conexion: Conexion,
  usuario: Usuario | null,
  linea: string,
  ids: readonly string[],
): Promise<{ contenido: ContenidoDeLaConformidad; filas: FilaDeCorreccion[] }> {
  const porId = await leerCorrecciones(conexion, ids);
  const errores: ErrorDeCampo[] = [];
  const filas: FilaDeCorreccion[] = [];
  ids.forEach((id, i) => {
    const fila = porId.get(id);
    if (!fila) throw noEncontrado("Corrección del informe inicial", id);
    if (fila.linea !== linea) {
      errores.push({ campo: `discrepancias/${i}`, mensaje: `La discrepancia ${id} no es de ${linea}` });
    } else if (fila.tipo !== "correccion") {
      // Contrato 6.1.3: una observación de estado no corrige un dato del pliego ni mueve la línea de base.
      errores.push({
        campo: `discrepancias/${i}`,
        mensaje: `La discrepancia ${id} es una observación de estado: la conformidad es de una corrección`,
      });
    }
    filas.push(fila);
  });
  if (errores.length > 0) throw conformidadInvalida(errores);
  if (usuario) for (const f of filas) exigirEscrituraEnLaRed(usuario, { linea, ramal: f.ramal });
  return { contenido: contenidoDeLaConformidad(linea, filas.map(aCorreccionDeLaConformidad)), filas };
}

/**
 * El inventario de inicio de la línea y que el informe inicial siga abierto. Sin inventario, 422
 * `sin-inventario-de-inicio` (como `registrarDiscrepancia`). Contrato 6.1.1 y 6.3.5: la conformidad es parte del
 * informe inicial conjunto, así que se carga mientras dura esa oportunidad: registrado el cierre de la línea o pasados
 * 120 días de su TdP (`finDelInformeInicial`), `fuera-de-termino` (422). El pliego no dice qué pasa con una conformidad
 * dada después: se toma la opción conservadora (no entra en la línea de base; «Interpretación: validar con el
 * asesor»).
 */
async function informeInicialAbierto(conexion: Conexion, linea: string, hoy: FechaCivil) {
  const inventario = await leerInventario(conexion, linea);
  if (!inventario) {
    throw sinInventarioDeInicio(`${linea} no tiene su inventario de inicio: primero el acta de TdP (contrato 6.1.1)`);
  }
  const cierre = await leerCierre(conexion, linea);
  if (cierre) throw fueraDeTermino(describirCierre(cierre));
  const fin = finDelInformeInicial(inventario.fecha_de_tdp);
  if (hoy > fin) {
    throw fueraDeTermino(
      `El informe inicial de ${linea} venció el ${fin}, a los 120 días de la TdP (${inventario.fecha_de_tdp}): pasada ` +
        "esa oportunidad no se carga la conformidad de una corrección (contrato 6.1.1 y 6.3.5)",
    );
  }
  return inventario;
}

const comoTexto = (v: unknown) => (v === undefined || v === null ? "sin dato" : JSON.stringify(v));

/**
 * La conformidad tiene que corregir la línea de base (contrato 6.1.4 a 6.1.6; contrato 9.6.7): el valor original de
 * cada corrección se fijó al cargarla con las conformidades de ese momento, así que una corrección que ya no encadena
 * con el valor vigente (otra del mismo atributo recibió antes su conformidad, o la recibe en la misma acta) quedaría
 * conforme y sin efecto para siempre, porque la conformidad no se reemplaza. Tampoco se da una conformidad que deje
 * sin efecto otra ya registrada. Las dos cosas son `conformidad-invalida` (422) y se revisan antes de subir los PDF;
 * la salida es cargar otra corrección sobre el valor vigente (`conformidadesSinEfecto`).
 */
async function exigirQueTengaEfecto(conexion: Conexion, inventario: FilaDeInventario, datos: DatosDeLaConformidad) {
  const { cubiertas, desplazadas } = conformidadesSinEfecto(
    inventario.contenido.elementos,
    await correccionesDelInforme(conexion, datos.linea),
    datos.discrepancias,
    { relevadasHasta: finDelInformeInicial(inventario.fecha_de_tdp) },
  );
  const errores: ErrorDeCampo[] = [];
  for (const c of cubiertas) {
    const i = datos.discrepancias.indexOf(c.discrepanciaId);
    errores.push({
      campo: `discrepancias/${i}`,
      mensaje:
        c.motivo === "otro-valor-del-acta"
          ? `La corrección ${c.discrepanciaId} (${c.clave}, ${c.atributo}) se cargó sobre un valor que ya no es el ` +
            "vigente: otra corrección del mismo atributo tiene (o tendría con esta acta) su conformidad. Con la " +
            "conformidad no corregiría la línea de base: cargá otra corrección sobre el valor vigente"
          : `La corrección ${c.discrepanciaId} (${c.clave}, ${c.atributo}) no entraría en la línea de base aun con ` +
            `la conformidad (${c.motivo})`,
    });
  }
  for (const c of desplazadas) {
    errores.push({
      campo: "discrepancias",
      mensaje:
        `Con esta conformidad la corrección ${c.discrepanciaId} (${c.clave}, ${c.atributo}: ` +
        `${comoTexto(c.valorRelevado)}), que ya tiene la suya, dejaría de entrar en la línea de base (${c.motivo}): ` +
        "cargá otra corrección sobre el valor vigente",
    });
  }
  if (errores.length > 0) throw conformidadInvalida(errores);
}

/**
 * Todo lo que se revisa antes de subir los PDF y otra vez dentro de la transacción: la línea (404), el informe inicial
 * abierto (422), las correcciones (404/422/403), cuatro ojos (403: quien cargó una corrección no carga su
 * conformidad, como la confirmación del escudo en T1-175), una sola conformidad por corrección (409), que la
 * conformidad tenga efecto en la línea de base sin dejar sin efecto otra (422; `exigirQueTengaEfecto`), la fecha de la
 * conformidad no anterior al relevamiento (422) y la huella impresa igual a la de las correcciones (422).
 */
async function revisar(
  conexion: Kysely<Tablas>,
  usuario: Usuario,
  datos: DatosDeLaConformidad,
  hoy: FechaCivil,
): Promise<ContenidoDeLaConformidad> {
  await exigirLinea(conexion, datos.linea);
  const inventario = await informeInicialAbierto(conexion, datos.linea, hoy);
  const { contenido, filas } = await correccionesDeLaLinea(conexion, usuario, datos.linea, datos.discrepancias);
  const actor = actorDe(usuario);
  const propias = filas.filter((f) => f.autor === actor || f.autor === usuario.id).map((f) => f.id);
  if (propias.length > 0) {
    throw prohibido(
      `Cargaste ${propias.length === 1 ? "la corrección" : "las correcciones"} ${propias.join(", ")}: su conformidad ` +
        "la carga otra persona (cuatro ojos; ADR 0017)",
    );
  }
  const conformes = filas.filter((f) => f.conforme).map((f) => f.id);
  if (conformes.length > 0) {
    throw correccionYaConforme(
      `${conformes.length === 1 ? "La corrección" : "Las correcciones"} ${conformes.join(", ")} ya ` +
        `${conformes.length === 1 ? "tiene" : "tienen"} su conformidad: no se carga otra ni se reemplaza`,
    );
  }
  await exigirQueTengaEfecto(conexion, inventario, datos);
  // Fechas AAAA-MM-DD: el orden del texto es el del calendario.
  const ultimaRelevada = filas
    .map((f) => f.relevado_el)
    .sort()
    .at(-1) as FechaCivil;
  if (datos.constancia.fecha < ultimaRelevada) {
    throw conformidadInvalida([
      {
        campo: "constancia/fecha",
        mensaje: `La conformidad es de correcciones relevadas hasta el ${ultimaRelevada}: no puede ser anterior`,
      },
    ]);
  }
  const huella = huellaDeContenido(contenido);
  if (huella !== datos.huellaDelContenido) {
    throw conformidadInvalida([
      {
        campo: "huellaDelContenido",
        mensaje:
          `No es la huella de las correcciones que cubre (${huella}): el acta tiene que llevar impresa la de ` +
          "`huellaDeLasCorrecciones` antes de firmarse",
      },
    ]);
  }
  return contenido;
}

/**
 * El contenido de las correcciones que cubriría una conformidad y su huella SHA-256: lo que se imprime en el acta o
 * nota antes de que BCyL o la CNRT la firmen (ADR 0017, A). Rechaza una entrada inválida (`conformidad-invalida`,
 * 422), una corrección que no existe (404) y una discrepancia de otra línea o una observación de estado (422).
 */
export async function huellaDeLasCorrecciones(
  conexion: Conexion,
  consulta: { linea: string; discrepancias: readonly string[] },
): Promise<{ huella: string; contenido: ContenidoDeLaConformidad }> {
  const linea = String(consulta?.linea ?? "");
  const pedidas: readonly unknown[] = Array.isArray(consulta?.discrepancias) ? consulta.discrepancias : [];
  if (pedidas.length === 0) {
    throw conformidadInvalida([{ campo: "discrepancias", mensaje: "Los ids de las correcciones (al menos una)" }]);
  }
  // Cada error nombra la posición en la lista del pedido (T1-258): el id se normaliza sin ceros a la izquierda y un
  // repetido se rechaza en su posición, como `validarConformidad`, en vez de quitarlo y correr las posiciones.
  const ids: string[] = [];
  const errores: ErrorDeCampo[] = [];
  pedidas.forEach((pedida, i) => {
    const id = String(pedida);
    if (!/^\d{1,18}$/.test(id)) {
      errores.push({ campo: `discrepancias/${i}`, mensaje: "El id de una corrección del informe inicial" });
    } else if (ids.includes(String(BigInt(id)))) {
      errores.push({ campo: `discrepancias/${i}`, mensaje: "Sin repetir" });
    } else {
      ids.push(String(BigInt(id)));
    }
  });
  if (errores.length > 0) throw conformidadInvalida(errores);
  // Sin errores, `ids` tiene las posiciones del pedido.
  const { contenido } = await correccionesDeLaLinea(conexion, null, linea, ids);
  return { huella: huellaDeContenido(contenido), contenido };
}

/**
 * Registra la conformidad de BCyL o de la CNRT a una o más correcciones del informe inicial de la línea (T1-210;
 * contrato 6.1.1, 6.1.4 a 6.1.6 y 34.3; ADR 0017, A + D). Con ella cada corrección pasa a `conforme` y entra en la
 * línea de base de la comparación (contrato 9.6.7) con las reglas de `lineaDeBase`.
 *
 * Antes de subir nada: la entrada y los dos PDF (`conformidad-invalida`, 422, con todas las faltas; 415; 413), el
 * alcance del usuario en la línea (404) y el rol `concesionario` (403), la línea (404), el inventario de inicio (422
 * `sin-inventario-de-inicio`), el informe inicial abierto (422 `fuera-de-termino`), las correcciones (404; 422 si es de
 * otra línea o una observación de estado), cuatro ojos (403), una conformidad por corrección (409
 * `correccion-ya-conforme`), que tenga efecto en la línea de base sin dejar sin efecto otra conformidad (422
 * `conformidad-invalida`), la fecha y la huella impresa (422) y el almacén configurado (503 `almacen-no-configurado`).
 * Desde la revisión previa hasta el final, con el candado de sesión de las cargas de conformidades de la línea: si otra
 * carga de la línea lo tiene, 409 `carga-en-curso` sin esperar (`conLaCargaDeLaLinea`). En una transacción con el
 * candado del informe inicial de la línea: la auditoría encadena la conformidad (huella del contenido, del acta y de la
 * constancia de envío), se guarda con la secuencia y la huella de ese registro y se publica
 * `red-ferroviaria.conformidad-de-correcciones-registrada`. Si falla después de subir algún PDF, se audita el intento
 * rechazado (`rechazar-conformidad-de-correcciones`) con lo subido; si esa auditoría también falla, se lanza el error
 * del pedido con el de la auditoría en `falloDeLaAuditoria`.
 *
 * `deps.db` es la conexión raíz, nunca una transacción (T1-258): el intento rechazado se audita después de que la
 * transacción de `guardar` se revirtió y soltó la cabeza de la cadena de auditoría. Dentro de una transacción del
 * llamador ese registro se desharía con ella o, si `guardar` ya auditó, esperaría para siempre la cabeza que tiene esa
 * misma transacción (como `verificarParaTerceros` de `@crm/auditoria`). Con una transacción lanza un `Error` de uso
 * antes de validar nada.
 */
export async function registrarConformidadDeCorrecciones<E>(
  deps: DependenciasDeConformidad<E>,
  usuario: Usuario,
  pedido: PedidoDeConformidad,
): Promise<ConformidadDeCorrecciones> {
  if (deps.db.isTransaction) {
    throw new Error(
      "registrarConformidadDeCorrecciones necesita la conexión raíz, no una transacción: el intento rechazado se " +
        "desharía o esperaría la cabeza de la cadena",
    );
  }
  const reloj = deps.reloj ?? relojDelSistema;
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const { acta: pdfDelActa, constanciaDeEnvio: pdfDeLaConstancia, ...loQueFiguraEnElActa } = pedido ?? {};
  const errores: ErrorDeCampo[] = [];
  let datos: DatosDeLaConformidad | null = null;
  try {
    datos = validarConformidad(loQueFiguraEnElActa, hoy);
  } catch (error) {
    if (!(error instanceof ErrorDeDominio) || error.codigo !== "conformidad-invalida") throw error;
    errores.push(...((error.errores ?? []) as ErrorDeCampo[]));
  }
  const acta = validarPdf(deps as DependenciasDeConformidad, pdfDelActa, "acta", errores);
  const constancia = validarPdf(deps as DependenciasDeConformidad, pdfDeLaConstancia, "constanciaDeEnvio", errores);
  if (errores.length > 0 || !datos || !acta || !constancia) throw conformidadInvalida(errores);

  exigirEscrituraEnLaRed(usuario, { linea: datos.linea });
  exigirConcesionario(usuario);
  const confirmados = datos;
  return conLaCargaDeLaLinea(deps.db as unknown as Kysely<Tablas>, datos.linea, async (db) => {
    await revisar(db, usuario, confirmados, hoy);
    const almacen = almacenDeLasActas(deps as DependenciasDeConformidad);
    const id = nuevoId("cdc");
    const carpeta = `red-ferroviaria/informe-inicial/${confirmados.linea}/conformidades/${id}`;
    const subidos: ArchivoDelAlmacen[] = [];
    try {
      const archivoDelActa = await subirPdf(almacen, `${carpeta}/acta.pdf`, acta, subidos);
      const archivoDeLaConstancia = await subirPdf(almacen, `${carpeta}/constancia-de-envio.pdf`, constancia, subidos);
      return await guardar(db, { id, usuario, reloj, hoy, confirmados, archivoDelActa, archivoDeLaConstancia });
    } catch (error) {
      await auditarIntentoRechazado(db, { id, usuario, confirmados, subidos, error });
      throw error;
    }
  });
}

/** Otra carga de conformidades de la línea tiene el candado: se reintenta después (T1-258). */
export const cargaEnCurso = (linea: string) =>
  new ErrorDeDominio({
    codigo: "carga-en-curso",
    titulo: "Hay otra carga de conformidades de esta línea en curso",
    estado: 409,
    detalle: `Hay otra carga de conformidades de ${linea} en curso; reintentá`,
  });

/**
 * Ordena las cargas de conformidades de una línea desde antes de subir los PDF hasta el final (revisión de seguridad
 * de la PR #254): lo que entra en COMPLIANCE no se borra, así que dos pedidos concurrentes de las mismas correcciones
 * no pueden pasar los dos la revisión previa y subir sus PDF para que el segundo falle con 409 dentro de la
 * transacción. Con una conexión propia se intenta tomar un candado de sesión (`pg_try_advisory_lock`) con otra clave
 * que la del informe inicial (la transacción toma esa con `candadoDe`, sobre la misma conexión) y se suelta al final,
 * falle o no. Si otra carga de la línea lo tiene, no se espera (T1-258: cada pedido en espera retendría una conexión
 * del pool mientras la otra sube sus PDF): se suelta la conexión y responde 409 `carga-en-curso` antes de subir nada.
 */
async function conLaCargaDeLaLinea<R>(
  db: Kysely<Tablas>,
  linea: string,
  trabajo: (db: Kysely<Tablas>) => Promise<R>,
): Promise<R> {
  const clave = `red_ferroviaria.carga-de-conformidades/${linea}`;
  return db.connection().execute(async (conexion) => {
    const { rows } = await sql<{ tomado: boolean }>`
      select pg_try_advisory_lock(hashtextextended(${clave}, 0)) as tomado`.execute(conexion);
    if (!rows[0]?.tomado) throw cargaEnCurso(linea);
    try {
      return await trabajo(conexion);
    } finally {
      await sql`select pg_advisory_unlock(hashtextextended(${clave}, 0))`.execute(conexion);
    }
  });
}

/** La acción con que se audita un pedido de conformidad que falló después de subir algún PDF. */
export const ACCION_DEL_INTENTO_RECHAZADO = "rechazar-conformidad-de-correcciones";

/**
 * Si el pedido falla después de subir algún PDF (el cierre del informe inicial entró mientras se subía, el almacén
 * guardó otro archivo, falló la transacción…), el PDF queda en COMPLIANCE y no se puede borrar: se audita el intento
 * rechazado con la clave, la versión y la huella de lo subido y el error, para que ningún objeto quede sin rastro. Se
 * audita en la conexión raíz del pedido, fuera de la transacción de `guardar`, que ya se revirtió. Si esa auditoría
 * también falla, prevalece el error del pedido (mismo código y estado), con el fallo de la auditoría encadenado en
 * `falloDeLaAuditoria` para que el log lo muestre (T1-258).
 */
async function auditarIntentoRechazado(
  db: Kysely<Tablas>,
  intento: {
    id: string;
    usuario: Usuario;
    confirmados: DatosDeLaConformidad;
    subidos: readonly ArchivoDelAlmacen[];
    error: unknown;
  },
) {
  if (intento.subidos.length === 0) return;
  const { error } = intento;
  try {
    await auditar<Tablas>(db, {
      actor: actorDe(intento.usuario),
      accion: ACCION_DEL_INTENTO_RECHAZADO,
      recurso: recursoDeLaConformidad(intento.id),
      despues: {
        conformidadId: intento.id,
        linea: intento.confirmados.linea,
        discrepancias: intento.confirmados.discrepancias,
        huellaDelContenido: intento.confirmados.huellaDelContenido,
        archivos: intento.subidos,
        error:
          error instanceof ErrorDeDominio
            ? { codigo: error.codigo, estado: error.estado }
            : { codigo: "error-interno", estado: 500 },
      },
    });
  } catch (falloDeLaAuditoria) {
    // Prevalece el error del pedido; el fallo de la auditoría viaja en él, a la vista del log.
    if (error instanceof Error) Object.assign(error, { falloDeLaAuditoria });
  }
}

/** Dentro de una transacción con el candado del informe inicial: revisa otra vez, audita, guarda y publica. */
async function guardar(
  db: Kysely<Tablas>,
  {
    id,
    usuario,
    reloj,
    hoy,
    confirmados,
    archivoDelActa,
    archivoDeLaConstancia,
  }: {
    id: string;
    usuario: Usuario;
    reloj: Reloj;
    hoy: FechaCivil;
    confirmados: DatosDeLaConformidad;
    archivoDelActa: ArchivoDelAlmacen;
    archivoDeLaConstancia: ArchivoDelAlmacen;
  },
): Promise<ConformidadDeCorrecciones> {
  return enTransaccion(db, async (trx) => {
    await candadoDe("informe-inicial", confirmados.linea).execute(trx);
    await revisar(trx, usuario, confirmados, hoy);
    const cargadaPor = actorDe(usuario);
    const cargadaEn = reloj.ahora().toISOString();
    const { documento, ...delActa } = confirmados.constancia;
    const [guardado] = await guardarTextos(
      trx,
      { actor: cargadaPor, recurso: recursoDeLaConformidad(id), linea: confirmados.linea },
      documento === null ? [] : [{ campo: "constancia.documento", ruta: "constancia.documento", texto: documento }],
    );
    const documentoId = guardado?.id ?? null;
    const sinRegistro = {
      conformidadId: id,
      linea: confirmados.linea,
      discrepancias: confirmados.discrepancias,
      huellaDelContenido: confirmados.huellaDelContenido,
      constancia: { ...delActa, documentoId },
      acta: archivoDelActa,
      comunicacion: { ...confirmados.comunicacion, constancia: archivoDeLaConstancia },
      cargadaPor,
      cargadaEn,
    };
    const registro = await auditar<Tablas>(trx, {
      actor: cargadaPor,
      accion: ACCION_DE_LA_CONFORMIDAD,
      recurso: recursoDeLaConformidad(id),
      despues: sinRegistro,
    });
    const { constancia: c, comunicacion: m } = confirmados;
    await sql`
      insert into red_ferroviaria.conformidades_de_correcciones
             (id, linea, huella_del_contenido, parte, representante, cargo, fecha_de_la_conformidad, acta_clave,
              acta_version, acta_huella, acta_tamano, medio, destinatarios, fecha_de_envio, constancia_clave,
              constancia_version, constancia_huella, constancia_tamano, cargada_por, cargada_en, auditoria_secuencia,
              auditoria_huella, documento_id)
      values (${id}, ${confirmados.linea}, ${confirmados.huellaDelContenido}, ${c.parte}, ${c.representante},
              ${c.cargo}, ${c.fecha}::date, ${archivoDelActa.clave}, ${archivoDelActa.version}, ${archivoDelActa.huella},
              ${archivoDelActa.tamano}, ${m.medio}, ${JSON.stringify(m.destinatarios)}::jsonb, ${m.fechaDeEnvio}::date,
              ${archivoDeLaConstancia.clave}, ${archivoDeLaConstancia.version}, ${archivoDeLaConstancia.huella},
              ${archivoDeLaConstancia.tamano}, ${cargadaPor}, ${cargadaEn}::timestamptz, ${registro.secuencia},
              ${registro.huella}, ${documentoId})`.execute(trx);
    await sql`
      insert into red_ferroviaria.correcciones_conformes (discrepancia_id, conformidad_id)
      select unnest(${confirmados.discrepancias}::bigint[]), ${id}`.execute(trx);
    const conformidad: ConformidadDeCorrecciones = {
      ...sinRegistro,
      registro: { secuencia: Number(registro.secuencia), huella: registro.huella },
    };
    const evento: DatosConformidadDeCorreccionesRegistrada = {
      conformidadId: id,
      linea: confirmados.linea,
      discrepancias: confirmados.discrepancias,
      parte: c.parte,
      fechaDeLaConformidad: c.fecha,
      huellaDelContenido: confirmados.huellaDelContenido,
      huellaDelActa: archivoDelActa.huella,
      medio: m.medio,
      destinatarios: m.destinatarios,
      fechaDeEnvio: m.fechaDeEnvio,
      huellaDeLaConstanciaDeEnvio: archivoDeLaConstancia.huella,
      registro: conformidad.registro,
      cargadaEn,
      autor: cargadaPor,
    };
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.conformidadDeCorreccionesRegistrada, datos: evento });
    return conformidad;
  });
}

type FilaDeConformidad = {
  id: string;
  linea: string;
  huella_del_contenido: string;
  parte: ParteDeLaConformidad;
  representante: string;
  documento_id: string | null;
  cargo: string;
  fecha_de_la_conformidad: string;
  acta_clave: string;
  acta_version: string;
  acta_huella: string;
  acta_tamano: string;
  medio: MedioFehaciente;
  destinatarios: DestinatarioDeLaHuella[];
  fecha_de_envio: string;
  constancia_clave: string;
  constancia_version: string;
  constancia_huella: string;
  constancia_tamano: string;
  cargada_por: string;
  cargada_en: Date;
  auditoria_secuencia: string;
  auditoria_huella: string;
  discrepancias: string[];
};

/** Las conformidades de correcciones del informe inicial de una línea, en el orden en que se cargaron. */
export async function conformidadesDelInformeInicial(
  conexion: Conexion,
  consulta: { linea: string },
): Promise<ConformidadDeCorrecciones[]> {
  const linea = String(consulta?.linea ?? "");
  const { rows } = await sql<FilaDeConformidad>`
    select c.*, c.fecha_de_la_conformidad::text as fecha_de_la_conformidad, c.fecha_de_envio::text as fecha_de_envio,
           c.acta_tamano::text as acta_tamano, c.constancia_tamano::text as constancia_tamano,
           c.auditoria_secuencia::text as auditoria_secuencia,
           array(select cc.discrepancia_id::text from red_ferroviaria.correcciones_conformes cc
                  where cc.conformidad_id = c.id order by cc.discrepancia_id) as discrepancias
      from red_ferroviaria.conformidades_de_correcciones c
     where c.linea = ${linea}
     order by c.cargada_en, c.id`.execute(conexion);
  return rows.map((f) => ({
    conformidadId: f.id,
    linea: f.linea,
    discrepancias: f.discrepancias,
    huellaDelContenido: f.huella_del_contenido,
    constancia: {
      parte: f.parte,
      representante: f.representante,
      cargo: f.cargo,
      fecha: f.fecha_de_la_conformidad,
      documentoId: f.documento_id,
    },
    acta: { clave: f.acta_clave, version: f.acta_version, huella: f.acta_huella, tamano: Number(f.acta_tamano) },
    comunicacion: {
      medio: f.medio,
      destinatarios: f.destinatarios,
      fechaDeEnvio: f.fecha_de_envio,
      constancia: {
        clave: f.constancia_clave,
        version: f.constancia_version,
        huella: f.constancia_huella,
        tamano: Number(f.constancia_tamano),
      },
    },
    cargadaPor: f.cargada_por,
    cargadaEn: new Date(f.cargada_en).toISOString(),
    registro: { secuencia: Number(f.auditoria_secuencia), huella: f.auditoria_huella },
  }));
}
