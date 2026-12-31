// La constatación de la AC en el reclamo, con el acta adjunta con su huella, confirmada por otra persona, encadenada en
// la auditoría y, si se comunica, con la constancia del envío (REQ-BIE-007; contrato 9.6.7 y 34.3; anexo IV 5, regla
// general; ADR 0017, opción A + D; T1-175).
//
// A: el escudo del 9.6.7 (`no_sancionable`) no queda en manos de quien se beneficia de él (concesionario,
// subcontratista u operador: los únicos que escriben; `cnrt` es de solo lectura). Pide el acta (o el acuse) de
// constatación de la AC: su PDF en el almacén (bloqueo COMPLIANCE, SHA-256), el estado que figura en ella, cargado en el
// mismo paso, y la constancia de quién constató según el acta (nombre y cargo en la AC y la fecha), aparte de quién
// cargó el reclamo. Tres controles más (revisión de la PR #200, `plan/decisiones.md`): la huella del acta es única
// entre los reclamos de la empresa (409; por empresa desde la revisión de la PR #248); el estado constatado se carga
// con el acta (sin él, 422; después no se carga); y el escudo lo confirma, en un paso propio, una persona distinta de
// quien cargó el acta (403 si es la misma).
// D: la carga, la confirmación y cada comunicación fehaciente de la huella (contrato 34.3) se encadenan en la auditoría
// y el módulo guarda la secuencia y la huella del registro; la verificación lee el PDF con `almacen.leer` y compara con
// el registro encadenado (`comprobarRegistro`, T1-182). Quién constató lo verifica una persona mirando el PDF.
//
// Lo que entra en COMPLIANCE no se borra: antes de subir nada, el reclamo se busca con la empresa del usuario (nunca la
// del cuerpo), se exige escribir sobre su empresa, línea y ramal, el archivo se valida (solo PDF, hasta el tamaño máximo
// de las cargas) y la huella calculada sobre lo recibido no tiene que estar en otro reclamo.
//
// T1-252 (revisión de la PR #248): esas comprobaciones y la subida van dentro de los candados, en una transacción que
// dura hasta guardar. Primero la fila del reclamo (`FOR UPDATE`) y después, siempre en ese orden, un candado por empresa
// y huella del acta: dos pedidos del mismo reclamo, o dos reclamos con la misma acta, no suben los dos su PDF para que
// el segundo falle después. Si el pedido falla igual después de subir, lo subido queda en COMPLIANCE y el intento
// rechazado se audita en su propia transacción, con la clave, la versión y la huella de cada archivo y el código del
// error (como `rechazar-conformidad-de-correcciones` de T1-210). Si la subida lanza o no responde a tiempo, el objeto
// pudo quedar escrito igual: se audita su clave y huella como subida sin confirmar (`version: null`). Con topes, para
// que un almacén lento no agote el pool de toda la API: la subida espera la respuesta hasta `subidaMs` (504) y quien
// espera la fila o el candado de la huella, hasta `esperaDelCandadoMs` (409 `reclamo-ocupado`). Con el mismo tope se
// espera la cabeza de la cadena de auditoría, ya con el PDF subido (503 `auditoria-ocupada`, T1-363).
//
// T1-369: entre la fila del reclamo y la huella se toma, compartido, el candado de las constataciones de la empresa, que
// el congelamiento de un inventario inicial toma exclusivo (`candadoDeLasConstataciones.ts`).
import { validarClaveComun } from "@crm/archivos";
import { auditar, type EntradaDeAuditoria, type RegistroDeAuditoria } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import {
  type DatosConstatacionDelReclamo,
  type DatosHuellaDeLaConstatacionComunicada,
  EVENTOS_DE_BIENES,
} from "../contratos.ts";
import type { TablasDeBienes } from "../db/esquema.ts";
import { type EntradaDeComunicacion, validarComunicacion } from "../dominio/actaDelInventario.ts";
import { fechaArgentina } from "../dominio/bienes.ts";
import {
  type EntradaDeConstatacion,
  faltaPorFechaAnterior,
  type LimitesDeLaConstatacion,
  validarConstatacion,
} from "../dominio/constatacion.ts";
import { actorDe, ahoraDe, type DependenciasDeBienes } from "./bienes.ts";
import { type Db, instante, type Trx } from "./comun.ts";
import { tdpDelReclamo } from "./constatacionesAnterioresALaTdp.ts";
import {
  type ArchivoAnotado,
  type ArchivoGuardadoDelActa,
  almacenDeLasActas,
  contraElRegistro,
  incompleto,
  type PdfNuevo,
  PLAZO_DE_SUBIDA_MS,
  subirPdf,
  validarPdf,
} from "./evidencias.ts";
import { alertasDe, type LogDeLaVerificacion } from "./historialDeLosPdfDelActa.ts";
import {
  type ArchivosLeidos,
  auditarLoVisto,
  conLosPdfLeidos,
  contraLoLeido,
  lecturaDe,
  nombrePara,
  type PdfPorVerificar,
  sinLeerNada,
} from "./lecturaDeLosPdf.ts";
import {
  type ComunicacionDeLaConstatacion,
  type ConstatacionDelReclamo,
  esCandadoVencido,
  esperaDelCandado,
  esperarAlCongelamiento,
  exigirSobreElReclamo,
  type Reclamo,
  reclamoOcupado,
  reclamoPorId,
  recursoDeReclamo,
  TIPO_DEL_RECLAMO,
  tomarReclamoParaEscribir,
} from "./reclamos.ts";
import { registroDeLaTerminada } from "./registroDeLaVerificacion.ts";

/** Acciones con que se encadenan en la auditoría los pasos de la constatación. */
export const ACCIONES_DE_LA_CONSTATACION = {
  adjuntar: "adjuntar-constatacion",
  confirmar: "confirmar-constatacion",
  comunicar: "comunicar-huella-de-la-constatacion",
} as const;

/** Acciones con que se audita un pedido que falló después de subir su PDF a COMPLIANCE (T1-252). */
export const ACCIONES_DEL_INTENTO_RECHAZADO = {
  adjuntar: "rechazar-constatacion-del-reclamo",
  comunicar: "rechazar-comunicacion-de-la-constatacion",
} as const;

export type PedidoDeConstatacion = EntradaDeConstatacion & { archivo?: PdfNuevo | null };

export type PedidoDeComunicacionDeLaConstatacion = EntradaDeComunicacion & { constanciaDeEnvio?: PdfNuevo | null };

// ---------------------------------------------------------------------------------------------------------------------
// Autorización, antes de subir nada

/**
 * El reclamo de la empresa del usuario (nunca la del cuerpo) con `exigir(usuario, "escribir", …)` sobre su empresa,
 * línea y ramal: si no existe, es de otra empresa o está fuera del alcance, 404; sin permiso de escritura, 403. Con
 * `bloquear`, en una transacción, toma la fila del reclamo hasta el final: dos pasos del mismo reclamo van en orden.
 */
async function reclamoParaEscribir(db: Db | Trx, usuario: Usuario, id: string, bloquear = false): Promise<Reclamo> {
  const reclamo = await reclamoPorId(db, id, { empresa: usuario.empresa, bloquear });
  if (!reclamo) throw noEncontrado(TIPO_DEL_RECLAMO, id);
  exigirSobreElReclamo(usuario, "escribir", reclamo);
  return reclamo;
}

const FALTA_EN_EL_ACTA = "Falta lo que figura en el acta de constatación o su PDF (contrato 9.6.7)";

/**
 * Contra qué fechas se mide la del acta (T1-253): la del reclamo y la del Acta de TdP que rige para el bien, si la hay.
 * Contrato 9.6.7 y 5.4.2 (T1-318, revisión de la PR #404): rige la más tardía entre la TdP de la línea del reclamo, esté
 * o no el bien en ese inventario inicial, y la `fechaDelActa` de la línea de base del bien (`evaluacion`, que sale de
 * `lineaDeBaseEnSql`): nunca se acepta un acta anterior a una TdP que aplique al bien. Sin ninguna, solo el reclamo. La
 * línea de base sigue decidiendo además la calificación del escudo. `reclamo` se leyó con `db` (con la fila tomada,
 * `reclamoPorId` lo lee en una sentencia posterior al candado, así la línea de base está al día en la misma `trx`).
 */
const limitesDe = async (db: Db | Trx, reclamo: Reclamo): Promise<LimitesDeLaConstatacion> => ({
  fechaDelReclamo: reclamo.fecha,
  fechaDeLaTdp: await tdpDelReclamo(db, reclamo),
});

/** Contrato 9.6.7: la constatación y su acta no se editan ni se borran, como el estado constatado del alta. */
const reclamoInmutable = (detalle: string) =>
  new ErrorDeDominio({
    codigo: "reclamo-inmutable",
    titulo: "La constatación de la AC y su acta no se cambian ni se borran",
    estado: 422,
    detalle,
  });

const yaAdjunta = (id: string) =>
  reclamoInmutable(
    `El reclamo ${id} ya tiene su acta de constatación: no se reemplaza, no se edita ni se borra (contrato 9.6.7)`,
  );

const sinActa = (id: string) =>
  new ErrorDeDominio({
    codigo: "constatacion-sin-acta",
    titulo: "El reclamo no tiene el acta de constatación de la AC adjunta",
    estado: 422,
    detalle: `Adjuntá primero el acta de constatación del reclamo ${id} con el estado que figura en ella`,
  });

/**
 * Revisión de la PR #200: la misma acta no respalda dos reclamos. Se comprueba con la huella de lo recibido. Revisión de
 * la PR #248: solo entre los reclamos de la misma empresa; global, otra empresa podría bloquear el escudo adjuntando el
 * mismo PDF y el 409 le confirmaría que ese PDF existe.
 */
async function exigirHuellaUnica(db: Db | Trx, empresaId: string, huella: string): Promise<void> {
  const repetida = await db
    .selectFrom("bienes.constataciones_de_reclamo as c")
    .innerJoin("bienes.reclamos_de_la_ac as r", "r.id", "c.reclamo_id")
    .select("c.reclamo_id")
    .where("r.empresa_id", "=", empresaId)
    .where("c.archivo_huella", "=", huella)
    .executeTakeFirst();
  if (repetida) {
    throw conflicto(
      "Esa acta de constatación (la misma huella SHA-256) ya está adjunta a otro reclamo: cada reclamo lleva la suya",
    );
  }
}

const esClaveRepetida = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";

/**
 * T1-252: el candado por empresa y huella del acta, hasta el final de la transacción. Se toma siempre después del de la
 * fila del reclamo (orden fijo, para no trabarse): serializa dos reclamos distintos con la misma acta, que el candado
 * del reclamo solo no frena, así que la comprobación de huella única que sigue ve lo que guardó el otro.
 */
async function candadoDeLaHuella(trx: Trx, empresaId: string, huella: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`bienes.huella-de-constatacion/${empresaId}/${huella}`}, 0))`.execute(
    trx,
  );
}

/**
 * T1-252: la transacción que sube dentro de los candados, con topes. Cada candado se espera hasta `esperaDelCandadoMs`
 * (`lock_timeout` local de la transacción): con el almacén lento, los pedidos que esperan no agotan el pool de conexiones
 * de toda la API. La subida, a su vez, espera la respuesta del almacén hasta `subidaMs` (`subirPdf`).
 *
 * El tope vale para toda la transacción y el 55P03 no dice qué candado venció, así que no se traduce acá sino donde se
 * espera cada uno (T1-363): la fila del reclamo y el candado de la huella, 409 `reclamo-ocupado` (`esperandoElReclamo`);
 * la cabeza de la cadena de auditoría, 503 `auditoria-ocupada` con `Retry-After` (`auditarConTope`), que además ocurre
 * con el PDF ya subido. Cualquier otro 55P03 sale como error interno, sin decir que el reclamo está ocupado.
 */
const enTransaccionConTopes = <R>(deps: DependenciasDeBienes, trabajo: (trx: Trx) => Promise<R>): Promise<R> =>
  enTransaccion(deps.db, async (trx) => {
    await sql`select set_config('lock_timeout', ${`${esperaDelCandado(deps)}ms`}, true)`.execute(trx);
    return trabajo(trx);
  });

/** Corre lo que espera la fila del reclamo o el candado de la huella: si la espera vence, 409 `reclamo-ocupado`. */
async function esperandoElReclamo<R>(deps: DependenciasDeBienes, tomar: () => Promise<R>): Promise<R> {
  try {
    return await tomar();
  } catch (error) {
    if (!esCandadoVencido(error)) throw error;
    throw reclamoOcupado(esperaDelCandado(deps), error, "el reclamo o la misma acta");
  }
}

/**
 * T1-363: 503 para quien esperó la cabeza de la cadena de auditoría más que el tope. La cabeza es una sola para todo el
 * sistema: no la tiene tomada otro pedido de este reclamo, sino cualquier escritura auditada. `reintentarEnSegundos` es
 * el header `Retry-After`, que pone la ruta: lo mismo que se esperó.
 */
export class AuditoriaOcupada extends ErrorDeDominio {
  readonly reintentarEnSegundos: number;

  constructor(esperaMs: number, causa: unknown) {
    const reintentarEnSegundos = Math.max(1, Math.ceil(esperaMs / 1000));
    super({
      codigo: "auditoria-ocupada",
      titulo: "La auditoría está ocupada",
      estado: 503,
      detalle:
        `Otra escritura tiene tomada la auditoría desde hace más de ${esperaMs} ms: no se guardó el registro. ` +
        `Reintentá en ${reintentarEnSegundos} s (header Retry-After).`,
    });
    this.reintentarEnSegundos = reintentarEnSegundos;
    this.cause = causa;
  }
}

/** `auditar` dentro de una transacción con topes: si vence la espera de la cabeza de la cadena, `AuditoriaOcupada`. */
async function auditarConTope(
  trx: Trx,
  deps: DependenciasDeBienes,
  entrada: EntradaDeAuditoria,
): Promise<RegistroDeAuditoria> {
  try {
    return await auditar<TablasDeBienes>(trx, entrada);
  } catch (error) {
    if (!esCandadoVencido(error)) throw error;
    throw new AuditoriaOcupada(esperaDelCandado(deps), error);
  }
}

const plazoDeSubida = (deps: DependenciasDeBienes) => deps.plazosDeLasCargas?.subidaMs ?? PLAZO_DE_SUBIDA_MS;

/**
 * El intento rechazado se audita en la conexión raíz, después de que la transacción del pedido se revirtió: dentro de
 * una transacción del llamador ese registro se desharía con ella. Por eso estas escrituras exigen la conexión raíz.
 */
function exigirConexionRaiz(deps: DependenciasDeBienes, operacion: string): void {
  if (deps.db.isTransaction) {
    throw new Error(
      `${operacion} necesita la conexión raíz, no una transacción: el intento rechazado después de subir se desharía`,
    );
  }
}

type IntentoDeCarga<R> = {
  usuario: Usuario;
  accion: string;
  reclamoId: string;
  despues: Record<string, unknown>;
  /** Lo que el pedido iba a guardar, si el reclamo ya lo tiene (por el id que le puso el intento); si no, `null`. */
  guardado: (reclamo: Reclamo) => R | null;
};

/**
 * T1-363: lo que el pedido iba a guardar, si quedó guardado pese al error; `null` si no. Se mira con la conexión raíz.
 * Si se llegó a mandar el `COMMIT`, la base puede estar todavía confirmando: se espera la fila del reclamo (que esa
 * transacción tiene tomada hasta terminar) antes de leer, con el tope de `enTransaccionConTopes`. Si no se llegó, no
 * hay nada que esperar: otro pedido que tenga la fila no hace incierto el resultado de este.
 */
async function buscarLoGuardado<R>(
  deps: DependenciasDeBienes,
  { reclamoId, guardado }: IntentoDeCarga<R>,
  llegoAlCommit: boolean,
): Promise<R | null> {
  const reclamo = llegoAlCommit
    ? await enTransaccionConTopes(deps, (trx) => reclamoPorId(trx, reclamoId, { bloquear: true }))
    : await reclamoPorId(deps.db, reclamoId);
  return reclamo ? guardado(reclamo) : null;
}

/**
 * Corre `trabajo` en la transacción con topes que sube y guarda y, si falla después de subir algún PDF, audita el
 * intento rechazado con lo subido y el código del error (ADR 0015 y 0017: lo que entra en COMPLIANCE no se borra, así que
 * ningún objeto queda sin rastro) y relanza el error del pedido. Si esa auditoría también falla, prevalece el error del
 * pedido, con el fallo de la auditoría en `falloDeLaAuditoria` para que el log lo muestre.
 *
 * T1-363: la cadena la lee la CNRT, así que no puede decir «rechazado» de algo que se guardó. Un error puede llegar con
 * el `COMMIT` confirmado (se perdió la respuesta): antes de auditar se mira si lo del pedido quedó guardado; si quedó, no
 * se audita un rechazo (su registro ya está encadenado, en la misma transacción) y se devuelve lo guardado, como si el
 * error no hubiera ocurrido. Si no se pudo mirar, se audita con `resultadoIncierto: true`: el rechazo no es seguro.
 *
 * La auditoría del intento espera la cabeza de la cadena sin tope, como toda escritura auditada fuera de
 * `enTransaccionConTopes`: con la cabeza tomada, la respuesta sale recién cuando el intento quedó registrado.
 */
async function conElIntentoAuditado<R>(
  deps: DependenciasDeBienes,
  intento: IntentoDeCarga<R>,
  subidos: ArchivoAnotado[],
  trabajo: (trx: Trx) => Promise<R>,
): Promise<R> {
  let llegoAlCommit = false;
  try {
    return await enTransaccionConTopes(deps, async (trx) => {
      const resultado = await trabajo(trx);
      llegoAlCommit = true;
      return resultado;
    });
  } catch (error) {
    if (subidos.length > 0) {
      let resultadoIncierto = false;
      try {
        const guardado = await buscarLoGuardado(deps, intento, llegoAlCommit);
        if (guardado) return guardado;
      } catch {
        resultadoIncierto = true;
      }
      try {
        await auditar<TablasDeBienes>(deps.db, {
          actor: actorDe(intento.usuario),
          accion: intento.accion,
          recurso: recursoDeReclamo(intento.reclamoId),
          despues: {
            ...intento.despues,
            reclamoId: intento.reclamoId,
            archivos: subidos,
            error:
              error instanceof ErrorDeDominio
                ? { codigo: error.codigo, estado: error.estado }
                : { codigo: "error-interno", estado: 500 },
            ...(resultadoIncierto ? { resultadoIncierto } : {}),
          },
        });
      } catch (falloDeLaAuditoria) {
        if (error instanceof Error) Object.assign(error, { falloDeLaAuditoria });
      }
    }
    throw error;
  }
}

const datosDelEvento = (reclamo: Reclamo, autor: string, en: string): DatosConstatacionDelReclamo => {
  const c = reclamo.constatacion as NonNullable<Reclamo["constatacion"]>;
  return {
    reclamoId: reclamo.id,
    constatacionId: c.id,
    bienId: reclamo.bienId,
    empresaId: reclamo.empresaId,
    linea: reclamo.linea,
    ramal: reclamo.ramal,
    estadoConstatado: c.estadoConstatado,
    fechaDeConstatacion: c.fechaDeConstatacion,
    huellaDelActa: c.archivo.huella,
    confirmada: c.confirmacion !== null,
    calificacion: reclamo.evaluacion.calificacion,
    en,
    autor,
  };
};

// ---------------------------------------------------------------------------------------------------------------------
// Escritura

/**
 * Adjunta el acta de constatación de la AC al reclamo (REQ-BIE-007; ADR 0017, A): el PDF (al almacén, con su SHA-256),
 * el estado que figura en ella y la constancia de quién constató según el acta, en un solo paso. Antes de subir nada:
 * el reclamo de la empresa del usuario y `exigir` escribir (404/403), solo PDF (415), hasta el tamaño máximo (413), el
 * estado, quién constató, la fecha y el PDF (422 con todas las faltas); después, en una transacción con la fila del
 * reclamo tomada, el de las constataciones de la empresa (T1-369) y luego el de la empresa y la huella (T1-252), una sola acta por reclamo (422
 * `reclamo-inmutable`), la huella en ningún otro reclamo (409) y el almacén configurado (503). En la misma transacción,
 * con los candados: sube el PDF, la auditoría encadena el acta y el reclamo guarda la secuencia y la huella de ese
 * registro. Si vence la espera de la cabeza de la auditoría, 503 `auditoria-ocupada` (T1-363). Si falla después de subir
 * y el acta no quedó guardada, se audita `rechazar-constatacion-del-reclamo` con lo subido; si quedó guardada (se perdió
 * la respuesta del `COMMIT`), se devuelve el reclamo guardado. El reclamo queda
 * pendiente de constatación hasta que lo confirme otra persona. `deps.db` es la conexión raíz.
 */
export async function adjuntarActaDeConstatacion(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  reclamoId: string,
  pedido: PedidoDeConstatacion,
): Promise<Reclamo> {
  exigirConexionRaiz(deps, "adjuntarActaDeConstatacion");
  // Los candados se toman recién después de la empresa y el permiso: un pedido sin permiso no espera ni bloquea a nadie.
  const reclamo = await reclamoParaEscribir(deps.db, usuario, reclamoId);
  const { pdf, errores: erroresDelPdf } = validarPdf(deps, pedido.archivo, "archivo");
  // Contrato 9.6.7 y 5.4.2 (T1-253 y T1-318): el acta no es anterior al reclamo ni al Acta de TdP que rige para el bien,
  // la más tardía entre la de la línea del reclamo y la de su línea de base, si hay alguna.
  const limites = await limitesDe(deps.db, reclamo);
  const { datos, errores } = validarConstatacion(pedido, fechaArgentina(ahoraDe(deps)), limites);
  const faltas = [...errores, ...erroresDelPdf];
  if (faltas.length > 0 || !pdf || !datos) {
    throw incompleto("constatacion-incompleta", FALTA_EN_EL_ACTA, faltas);
  }
  const id = nuevoId("cra");
  const subidos: ArchivoAnotado[] = [];
  const intento: IntentoDeCarga<Reclamo> = {
    usuario,
    accion: ACCIONES_DEL_INTENTO_RECHAZADO.adjuntar,
    reclamoId,
    despues: { constatacionId: id },
    guardado: (r) => (r.constatacion?.id === id ? r : null),
  };

  return conElIntentoAuditado(deps, intento, subidos, async (trx) => {
    // Contrato 9.6.7: una sola acta por reclamo, comprobada con la fila tomada hasta guardar (T1-252).
    const tomado = await esperandoElReclamo(deps, () => reclamoParaEscribir(trx, usuario, reclamoId, true));
    if (tomado.constatacion) throw yaAdjunta(reclamoId);
    // T1-369: un congelamiento de la empresa en curso termina antes, y el reclamo se vuelve a leer después del candado, con
    // la TdP y la línea de base que haya dejado. Uno que empiece ahora espera a que esta acta quede guardada, y la marca.
    await esperarAlCongelamiento(trx, deps, tomado.empresaId);
    const actual = await reclamoParaEscribir(trx, usuario, reclamoId);
    // Contrato 9.6.7 y 5.4.2 (T1-253 y T1-318): de nuevo con la fila tomada, por si cambió el bien (y con él la línea
    // del reclamo, su TdP y la línea de base, que `actual` trae leída después de los candados en esta `trx`) o se congeló
    // el inventario inicial de la línea. Rige la más tardía entre la TdP de la línea del reclamo y la de la línea de base.
    const falta = faltaPorFechaAnterior(datos.fechaDeConstatacion, await limitesDe(trx, actual));
    if (falta) throw incompleto("constatacion-incompleta", FALTA_EN_EL_ACTA, [falta]);
    await esperandoElReclamo(deps, () => candadoDeLaHuella(trx, actual.empresaId, pdf.huella));
    await exigirHuellaUnica(trx, actual.empresaId, pdf.huella);
    const almacen = almacenDeLasActas(deps);
    const clave = `bienes/${actual.empresaId}/reclamos/${reclamoId}/constataciones/${id}.pdf`;
    validarClaveComun(clave);
    const archivo = await subirPdf(almacen, clave, pdf, subidos, plazoDeSubida(deps));
    return guardarActa(trx, deps, usuario, { id, reclamoId, actual, datos, archivo });
  });
}

/** Dentro de la transacción con los candados, con el PDF ya subido: audita, guarda y publica. */
async function guardarActa(
  trx: Trx,
  deps: DependenciasDeBienes,
  usuario: Usuario,
  {
    id,
    reclamoId,
    actual,
    datos,
    archivo,
  }: {
    id: string;
    reclamoId: string;
    actual: Reclamo;
    datos: NonNullable<ReturnType<typeof validarConstatacion>["datos"]>;
    archivo: ArchivoGuardadoDelActa;
  },
): Promise<Reclamo> {
  const cargadaPor = actorDe(usuario);
  const cargadaEn = instante(ahoraDe(deps));
  const registro = await auditarConTope(trx, deps, {
    actor: cargadaPor,
    accion: ACCIONES_DE_LA_CONSTATACION.adjuntar,
    recurso: recursoDeReclamo(reclamoId),
    despues: {
      constatacionId: id,
      reclamoId,
      bienId: actual.bienId,
      estadoConstatado: datos.estadoConstatado,
      constatadaPor: datos.constatadaPor,
      fechaDeConstatacion: datos.fechaDeConstatacion,
      archivo,
      cargadaPor,
      cargadaEn,
    },
  });
  try {
    // El trigger `huella_del_acta_unica_por_empresa` toma su propio candado de la huella al insertar.
    await esperandoElReclamo(deps, () =>
      trx
        .insertInto("bienes.constataciones_de_reclamo")
        .values({
          id,
          reclamo_id: reclamoId,
          estado_constatado: datos.estadoConstatado,
          constato_nombre: datos.constatadaPor.nombre,
          constato_cargo: datos.constatadaPor.cargo,
          fecha_de_constatacion: datos.fechaDeConstatacion,
          archivo_clave: archivo.clave,
          archivo_version: archivo.version,
          archivo_huella: archivo.huella,
          archivo_tamano: archivo.tamano,
          cargada_por: cargadaPor,
          cargada_en: cargadaEn,
          auditoria_secuencia: registro.secuencia,
          auditoria_huella: registro.huella,
        })
        .execute(),
    );
  } catch (error) {
    // Otro pedido adjuntó la misma acta entre la comprobación y la inserción: la base lo frena (huella única por empresa).
    if (esClaveRepetida(error)) throw conflicto("Esa acta de constatación ya está adjunta a otro reclamo");
    throw error;
  }
  const adjunta = (await reclamoPorId(trx, reclamoId)) as Reclamo;
  await publicar(trx, {
    ...EVENTOS_DE_BIENES.constatacionDelReclamoAdjuntada,
    datos: datosDelEvento(adjunta, cargadaPor, cargadaEn),
  });
  return adjunta;
}

/**
 * Confirma el escudo, en un paso propio, una persona distinta de quien cargó el acta de constatación (separación de
 * funciones; revisión de la PR #200): si confirma quien la cargó, 403 y no cambia nada. El reclamo de la empresa del
 * usuario y `exigir` escribir (404/403), antes de tomar la fila y otra vez con ella tomada; si la fila está tomada más que
 * `esperaDelCandadoMs`, 409 `reclamo-ocupado` (T1-307); sin acta, 422 `constatacion-sin-acta`; ya confirmada, 422
 * `reclamo-inmutable`. La confirmación se encadena en la auditoría con la huella del acta.
 *
 * T1-369: no toma el candado de las constataciones. Su registro no lleva la calificación, y la de la respuesta y el evento
 * se lee después de auditar: con la cabeza de la auditoría tomada, un congelamiento ya terminó o todavía no guardó nada.
 */
export async function confirmarConstatacion(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  reclamoId: string,
): Promise<Reclamo> {
  // T1-307: se autoriza antes de tomar la fila, sin candado (404/403 sin esperar a nadie), y la fila se toma con el tope
  // de espera (409 `reclamo-ocupado`) y autorizando otra vez sobre ella.
  await reclamoParaEscribir(deps.db, usuario, reclamoId);
  return enTransaccion(deps.db, async (trx) => {
    const reclamo = await tomarReclamoParaEscribir(trx, deps, usuario, reclamoId);
    const constatacion = reclamo.constatacion;
    if (!constatacion) throw sinActa(reclamoId);
    if (constatacion.confirmacion) {
      throw reclamoInmutable(`La constatación del reclamo ${reclamoId} ya está confirmada: no se vuelve a confirmar`);
    }
    const confirmadaPor = actorDe(usuario);
    if (confirmadaPor === constatacion.cargadaPor) {
      throw new ErrorDeDominio({
        codigo: "separacion-de-funciones",
        titulo: "Quien cargó el acta de constatación no la confirma",
        estado: 403,
        detalle: "El escudo del contrato 9.6.7 lo confirma una persona distinta de quien cargó el acta",
      });
    }
    const id = nuevoId("ccr");
    const confirmadaEn = instante(ahoraDe(deps));
    const registro = await auditar<TablasDeBienes>(trx, {
      actor: confirmadaPor,
      accion: ACCIONES_DE_LA_CONSTATACION.confirmar,
      recurso: recursoDeReclamo(reclamoId),
      despues: {
        confirmacionId: id,
        constatacionId: constatacion.id,
        reclamoId,
        huellaDelActa: constatacion.archivo.huella,
        confirmadaPor,
        confirmadaEn,
      },
    });
    await trx
      .insertInto("bienes.confirmaciones_de_constatacion")
      .values({
        id,
        constatacion_id: constatacion.id,
        reclamo_id: reclamoId,
        confirmada_por: confirmadaPor,
        confirmada_en: confirmadaEn,
        auditoria_secuencia: registro.secuencia,
        auditoria_huella: registro.huella,
      })
      .execute();
    const confirmado = (await reclamoPorId(trx, reclamoId)) as Reclamo;
    await publicar(trx, {
      ...EVENTOS_DE_BIENES.constatacionDelReclamoConfirmada,
      datos: datosDelEvento(confirmado, confirmadaPor, confirmadaEn),
    });
    return confirmado;
  });
}

/**
 * Cambiar o borrar el acta de constatación ya cargada (contrato 9.6.7): después de autorizar sobre el reclamo (404/403),
 * siempre 422 `reclamo-inmutable`; sin acta, 422 `constatacion-sin-acta` (se adjunta una sola vez, con su POST).
 */
export async function rechazarCambioDeLaConstatacion(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  reclamoId: string,
): Promise<never> {
  const reclamo = await reclamoParaEscribir(deps.db, usuario, reclamoId);
  if (!reclamo.constatacion) throw sinActa(reclamoId);
  throw reclamoInmutable(
    `El acta de constatación del reclamo ${reclamoId} y lo que figura en ella no se cambian ni se borran: para ` +
      "corregirla, cargá otro reclamo con su acta",
  );
}

/**
 * Registra la comunicación fehaciente de la huella del acta de constatación (contrato 34.3; ADR 0017, D): medio,
 * destinatarios, fecha de envío (no antes de la constatación) y la constancia de envío o recepción en PDF, al almacén
 * con su huella. Mismas comprobaciones que el acta antes de subir nada; sin el acta, 422 `constatacion-sin-acta`. En una
 * transacción con la fila del reclamo tomada desde antes de subir (T1-252): sube la constancia, la auditoría encadena
 * la huella del acta y la de la constancia. Si vence la espera de la cabeza de la auditoría, 503 `auditoria-ocupada`
 * (T1-363). Si falla después de subir y la comunicación no quedó guardada, se audita
 * `rechazar-comunicacion-de-la-constatacion` con lo subido; si quedó, se devuelve la guardada. `deps.db` es la conexión
 * raíz.
 */
export async function comunicarHuellaDeLaConstatacion(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  reclamoId: string,
  pedido: PedidoDeComunicacionDeLaConstatacion,
): Promise<ComunicacionDeLaConstatacion> {
  exigirConexionRaiz(deps, "comunicarHuellaDeLaConstatacion");
  // Los candados se toman recién después de la empresa y el permiso: un pedido sin permiso no espera ni bloquea a nadie.
  const reclamo = await reclamoParaEscribir(deps.db, usuario, reclamoId);
  const { pdf, errores: erroresDelPdf } = validarPdf(deps, pedido.constanciaDeEnvio, "constanciaDeEnvio");
  const desde = reclamo.constatacion?.fechaDeConstatacion ?? reclamo.fecha;
  const { datos, errores } = validarComunicacion(pedido, desde, fechaArgentina(ahoraDe(deps)));
  const faltas = [...errores, ...erroresDelPdf];
  if (faltas.length > 0 || !pdf || !datos) {
    throw incompleto("comunicacion-incompleta", "La comunicación de la huella está incompleta (contrato 34.3)", faltas);
  }
  // El acta, una vez adjunta, no se cambia ni se borra (contrato 9.6.7): si no estaba, no se sube nada.
  if (!reclamo.constatacion) throw sinActa(reclamoId);

  const id = nuevoId("ccc");
  const subidos: ArchivoAnotado[] = [];
  const intento: IntentoDeCarga<ComunicacionDeLaConstatacion> = {
    usuario,
    accion: ACCIONES_DEL_INTENTO_RECHAZADO.comunicar,
    reclamoId,
    despues: { comunicacionId: id },
    guardado: (r) => r.constatacion?.comunicaciones.find((c) => c.id === id) ?? null,
  };

  return conElIntentoAuditado(deps, intento, subidos, async (trx) => {
    const actual = await esperandoElReclamo(deps, () => reclamoParaEscribir(trx, usuario, reclamoId, true));
    const constatacion = actual.constatacion;
    if (!constatacion) throw sinActa(reclamoId);
    const almacen = almacenDeLasActas(deps);
    const clave = `bienes/${actual.empresaId}/reclamos/${reclamoId}/comunicaciones/${id}.pdf`;
    validarClaveComun(clave);
    const constanciaDeEnvio = await subirPdf(almacen, clave, pdf, subidos, plazoDeSubida(deps));
    return guardarComunicacion(trx, deps, usuario, { id, reclamoId, actual, constatacion, datos, constanciaDeEnvio });
  });
}

/** Dentro de la transacción con la fila del reclamo, con la constancia ya subida: audita, guarda y publica. */
async function guardarComunicacion(
  trx: Trx,
  deps: DependenciasDeBienes,
  usuario: Usuario,
  {
    id,
    reclamoId,
    actual,
    constatacion,
    datos,
    constanciaDeEnvio,
  }: {
    id: string;
    reclamoId: string;
    actual: Reclamo;
    constatacion: NonNullable<Reclamo["constatacion"]>;
    datos: NonNullable<ReturnType<typeof validarComunicacion>["datos"]>;
    constanciaDeEnvio: ArchivoGuardadoDelActa;
  },
): Promise<ComunicacionDeLaConstatacion> {
  const registradaPor = actorDe(usuario);
  const registradaEn = instante(ahoraDe(deps));
  const huellaDelActa = constatacion.archivo.huella;
  const registro = await auditarConTope(trx, deps, {
    actor: registradaPor,
    accion: ACCIONES_DE_LA_CONSTATACION.comunicar,
    recurso: recursoDeReclamo(reclamoId),
    despues: {
      comunicacionId: id,
      constatacionId: constatacion.id,
      reclamoId,
      ...datos,
      huellaDelActa,
      constanciaDeEnvio,
      registradaPor,
      registradaEn,
    },
  });
  await trx
    .insertInto("bienes.comunicaciones_de_constatacion")
    .values({
      id,
      constatacion_id: constatacion.id,
      reclamo_id: reclamoId,
      medio: datos.medio,
      destinatarios: datos.destinatarios,
      fecha_de_envio: datos.fechaDeEnvio,
      huella_del_acta: huellaDelActa,
      constancia_clave: constanciaDeEnvio.clave,
      constancia_version: constanciaDeEnvio.version,
      constancia_huella: constanciaDeEnvio.huella,
      constancia_tamano: constanciaDeEnvio.tamano,
      registrada_por: registradaPor,
      registrada_en: registradaEn,
      auditoria_secuencia: registro.secuencia,
      auditoria_huella: registro.huella,
    })
    .execute();
  const evento: DatosHuellaDeLaConstatacionComunicada = {
    comunicacionId: id,
    reclamoId,
    constatacionId: constatacion.id,
    empresaId: actual.empresaId,
    linea: actual.linea,
    ramal: actual.ramal,
    medio: datos.medio,
    destinatarios: datos.destinatarios,
    fechaDeEnvio: datos.fechaDeEnvio,
    huellaDelActa,
    registradaEn,
    autor: registradaPor,
  };
  await publicar(trx, { ...EVENTOS_DE_BIENES.huellaDeLaConstatacionComunicada, datos: evento });
  return {
    id,
    ...datos,
    huellaDelActa,
    constanciaDeEnvio,
    registradaPor,
    registradaEn,
    registro: { secuencia: registro.secuencia, huella: registro.huella },
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Verificación (ADR 0017, D)

/** Qué se comprobó y contra qué. */
export type ComprobacionDeLaConstatacion = {
  comprobado: "acta-de-constatacion" | "confirmacion" | "constancia-de-envio";
  contra: "almacen" | "registro-de-la-constatacion" | "registro-de-la-confirmacion" | "registro-de-la-comunicacion";
  coincide: boolean;
  /** No se pudo mirar todo y lo que se miró no muestra un problema: no coincide, pero tampoco hay una alteración vista. */
  sinVerificar?: true;
  /** En palabras: qué registro, qué documento o qué no coincidió. Nunca la clave ni la versión del almacén (T1-356). */
  detalle: string;
};

export type VerificacionDeLaConstatacion = {
  reclamoId: string;
  /** Hay acta y todas las comprobaciones coinciden; `false` también si alguna no se pudo verificar (`sinVerificar`). */
  integro: boolean;
  comprobaciones: ComprobacionDeLaConstatacion[];
  quienConstato: string;
};

/** El sistema no afirma quién constató: lo que registra es lo que figura en el acta, cargado por una persona. */
export const QUIEN_CONSTATO =
  "El sistema verifica que el PDF guardado es el que se adjuntó y que coincide con lo encadenado en la auditoría; " +
  "quién constató y qué estado figura en el acta lo verifica una persona mirando el PDF (ADR 0017)";

const comprobacion = (
  comprobado: ComprobacionDeLaConstatacion["comprobado"],
  contra: ComprobacionDeLaConstatacion["contra"],
  problema: string | null,
  enOrden: string,
): ComprobacionDeLaConstatacion => ({ comprobado, contra, coincide: problema === null, detalle: problema ?? enOrden });

const actaDe = (constatacion: ConstatacionDelReclamo): PdfPorVerificar<"acta-de-constatacion"> => ({
  comprobado: "acta-de-constatacion",
  documentoId: constatacion.id,
  archivo: constatacion.archivo,
});

const constanciaDe = (comunicacion: ComunicacionDeLaConstatacion): PdfPorVerificar<"constancia-de-envio"> => ({
  comprobado: "constancia-de-envio",
  documentoId: comunicacion.id,
  archivo: comunicacion.constanciaDeEnvio,
});

/** El PDF del acta y los de las constancias de envío de un reclamo. */
const archivosDe = ({ constatacion }: Reclamo): PdfPorVerificar[] =>
  constatacion ? [actaDe(constatacion), ...constatacion.comunicaciones.map(constanciaDe)] : [];

/** La acción con que se audita lo visto por una verificación que no terminó (T1-372; como la del inventario, T1-356). */
export const ACCION_DE_CONSTATACION_INCOMPLETA = "verificar-constatacion-incompleta";

/**
 * Verifica la constatación del reclamo (REQ-BIE-007; ADR 0017, D): lee del almacén el PDF del acta y cada constancia de
 * envío (que `leer` verifica por su SHA-256) y compara lo guardado en el reclamo con los registros encadenados en la
 * auditoría (`comprobarRegistro`, T1-182): el acta con lo que figura en ella, la confirmación y cada comunicación. Dice
 * qué comprobó y contra qué; sin acta no hay nada que comprobar (`integro: false`). Queda en la auditoría.
 *
 * T1-372 (contrato 9.6.7 y 34.3): de cada PDF mira también el historial de su clave, con el criterio de la verificación
 * del inventario (`lecturaDeLosPdf.ts`). El acta funda el escudo del concesionario: si se borró y se volvió a subir, aun
 * con los mismos bytes, no coincide. Lo que vio queda en la auditoría aunque la verificación falle después.
 */
export async function verificarConstatacion(
  deps: DependenciasDeBienes,
  usuario: Usuario,
  reclamoId: string,
  log?: LogDeLaVerificacion,
): Promise<VerificacionDeLaConstatacion> {
  const leido = await reclamoPorId(deps.db, reclamoId);
  if (!leido) throw noEncontrado(TIPO_DEL_RECLAMO, reclamoId);
  exigirSobreElReclamo(usuario, "leer", leido);
  const leidos = sinLeerNada();
  try {
    const lectura = { deps, leidos, alertas: alertasDe(log, { reclamoId }) };
    return await conLosPdfLeidos(lectura, archivosDe(leido), (estanLeidos) =>
      enTransaccion(deps.db, (trx) => compararYAuditar(trx, usuario, reclamoId, leidos, estanLeidos)),
    );
  } catch (error) {
    const incompleta = {
      accion: ACCION_DE_CONSTATACION_INCOMPLETA,
      recurso: recursoDeReclamo(reclamoId),
      registro: { reclamoId },
    };
    await auditarLoVisto(deps, usuario, incompleta, leidos, log);
    throw error;
  }
}

/** Compara el reclamo con los registros encadenados y lo leído, y audita el resultado; `null` si falta leer un PDF. */
async function compararYAuditar(
  trx: Trx,
  usuario: Usuario,
  reclamoId: string,
  leidos: ArchivosLeidos,
  estanLeidos: (pdfs: PdfPorVerificar[]) => boolean,
): Promise<VerificacionDeLaConstatacion | null> {
  const reclamo = (await reclamoPorId(trx, reclamoId)) as Reclamo;
  exigirSobreElReclamo(usuario, "leer", reclamo);
  const pdfs = archivosDe(reclamo);
  if (!estanLeidos(pdfs)) return null;
  const recurso = recursoDeReclamo(reclamoId);
  const contra = (registro: { secuencia: number; huella: string }, accion: string, esperado: Record<string, unknown>) =>
    contraElRegistro(trx, registro, recurso, "este reclamo", accion, esperado);
  const comprobaciones: ComprobacionDeLaConstatacion[] = [];
  /** Por documento, qué no coincidió con su registro: las comprobaciones no lo nombran. */
  const malRegistrados = new Map<string, string>();
  const c = reclamo.constatacion;
  if (c) {
    comprobaciones.push(contraLoLeido(leidos, actaDe(c)));
    const delActa = await contra(c.registro, ACCIONES_DE_LA_CONSTATACION.adjuntar, {
      constatacionId: c.id,
      reclamoId,
      bienId: reclamo.bienId,
      estadoConstatado: c.estadoConstatado,
      constatadaPor: c.constatadaPor,
      fechaDeConstatacion: c.fechaDeConstatacion,
      archivo: c.archivo,
      cargadaPor: c.cargadaPor,
      cargadaEn: c.cargadaEn,
    });
    if (delActa !== null) malRegistrados.set(c.id, delActa);
    comprobaciones.push(
      comprobacion(
        "acta-de-constatacion",
        "registro-de-la-constatacion",
        delActa,
        `El PDF, el estado y la constancia de quién constató según el acta coinciden con el registro ` +
          `${c.registro.secuencia} de la auditoría (${ACCIONES_DE_LA_CONSTATACION.adjuntar})`,
      ),
    );
    if (c.confirmacion) {
      const f = c.confirmacion;
      const problema = await contra(f.registro, ACCIONES_DE_LA_CONSTATACION.confirmar, {
        confirmacionId: f.id,
        constatacionId: c.id,
        huellaDelActa: c.archivo.huella,
        confirmadaPor: f.confirmadaPor,
        confirmadaEn: f.confirmadaEn,
      });
      comprobaciones.push(
        comprobacion(
          "confirmacion",
          "registro-de-la-confirmacion",
          problema,
          `La confirmación de ${f.confirmadaPor} coincide con el registro ${f.registro.secuencia} de la auditoría`,
        ),
      );
    }
    for (const m of c.comunicaciones) {
      comprobaciones.push(contraLoLeido(leidos, constanciaDe(m)));
      const problema = await contra(m.registro, ACCIONES_DE_LA_CONSTATACION.comunicar, {
        comunicacionId: m.id,
        constatacionId: c.id,
        medio: m.medio,
        destinatarios: m.destinatarios,
        fechaDeEnvio: m.fechaDeEnvio,
        huellaDelActa: c.archivo.huella,
        constanciaDeEnvio: m.constanciaDeEnvio,
        registradaPor: m.registradaPor,
        registradaEn: m.registradaEn,
      });
      if (problema !== null) malRegistrados.set(m.id, problema);
      comprobaciones.push(
        comprobacion(
          "constancia-de-envio",
          "registro-de-la-comunicacion",
          problema,
          `La comunicación ${m.id} (${m.medio}, ${m.fechaDeEnvio}) coincide con el registro ${m.registro.secuencia} ` +
            "de la auditoría",
        ),
      );
    }
  }
  const resultado: VerificacionDeLaConstatacion = {
    reclamoId,
    integro: comprobaciones.length > 0 && comprobaciones.every((x) => x.coincide),
    comprobaciones,
    quienConstato: QUIEN_CONSTATO,
  };
  const archivos = pdfs.map((pdf) => ({ ...nombrePara(pdf), problema: lecturaDe(leidos, pdf).problema }));
  // La respuesta la lee cualquier rol con lectura: la clave y las versiones van solo acá (T1-356).
  const detalle = { comprobaciones, ...(archivos.length > 0 ? { archivos } : {}) };
  const porAcotar = {
    fijo: { reclamoId, integro: resultado.integro, quienConstato: QUIEN_CONSTATO },
    detalle,
    pdfs: pdfs.map((pdf) => ({ ...nombrePara(pdf), motivos: lecturaDe(leidos, pdf).motivos })),
    contraElRegistro: malRegistrados,
    comprobaciones: {
      sinPdf: comprobaciones.filter((x) => x.comprobado === "confirmacion" && !x.coincide),
      habia: comprobaciones.length,
    },
  };
  await auditar<TablasDeBienes>(trx, {
    actor: actorDe(usuario),
    accion: "verificar-constatacion",
    recurso,
    despues: registroDeLaTerminada(porAcotar, leidos),
  });
  return resultado;
}
