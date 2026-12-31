// Trabajo `exportacion.completa` (técnico 9.2.6: al finalizar la concesión se entregan los datos, las configuraciones y
// las bases; REQ-PLA-011; ADR 0015 opción A y ADR 0016 opción A; T1-126).
//
// Lo encola el suscriptor de `exportacion.pedido-aprobado` (contrato de `@crm/exportacion/contratos`) con `{ pedidoId }`
// y `singletonKey` igual al pedido, en una cola `exclusive` (uno solo en cola o activo por pedido). El trabajo:
//  1. Carga el pedido por la capa de aplicación del módulo (`cargarPedidoParaExportar`, con `crm_app`): solo exporta un
//     pedido `aprobado` (o `en-curso`, si es un reintento) que aprobó otra persona (cuatro ojos, plan/decisiones.md).
//     Cualquier otro termina sin exportar, sin cambiar el pedido y sin reintento; lo audita el módulo (`no-exportar`) y
//     queda en el log.
//  2. Pasa el pedido a `en-curso` y audita el inicio, con si lleva los datos reservados, ANTES de abrir la foto: así el
//     archivo ya contiene ese registro (Ley 25.326: quien exporta reservados queda auditado).
//  3. Abre UNA transacción REPEATABLE READ de solo lectura con `crm_exportacion` (DATABASE_URL_EXPORTACION, sin DML) y,
//     dentro de ella, verifica la cadena de auditoría (`verificarCadena`) y exporta cada esquema con
//     `exportarEsquemaCompleto` (T1-127). La cadena verificada es la que va en el archivo. Sin los datos reservados, lo
//     que cada evento declara reservado sale como «[reservado]» (reservadosDeLosEventos.ts, T1-480), y los textos libres
//     de sucesos y sus huellas no salen (`RESERVADOS_POR_ESQUEMA`, T1-469); el informe conjunto y el inventario inicial salen
//     sin los nombres de personas (contenidosDeBienes.ts, T1-509). Con y sin ellos, la dirección de cada sistema
//     suscripto sale solo hasta el puerto (direccionesDeSuscripciones.ts, T1-562). La auditoría sale siempre entera, para que
//     quien recibe recalcule la cadena, y con ella lo que cada módulo auditó en claro, aunque su migración lo marque
//     `reservado` y el manifiesto lo declare excluido de su tabla. Hoy: los fundamentos y las observaciones técnicas de
//     ambiente (los nombres, los contactos y la huella de lo enviado a la AC, solo en los registros de antes de T1-498;
//     después llevan un id y un compromiso con sal), otros nombres que ninguna migración marcó, y el documento de quien firma un acta
//     como representante (bienes, hasta T1-499, y la red, hasta T1-500; algunos salen también en `outbox.datos`), los
//     fundamentos y motivos escritos a mano de acceso, tráfico y exportación (T1-502 a T1-504), el fundamento del descarte de un hecho relevante (REQ-SUC-006;
//     solo en los descartes de antes de T1-532: después lleva un id y un compromiso con sal), quién validó, anuló, registró o emitió un
//     envío a la CNRT (es el `actor`), y la huella de los datos del parte diario y del estado de situación, que no llevan
//     textos escritos a mano, y de cada archivo de las exportaciones de sucesos hechas sin los reservados. De las hechas
//     con ellos y de los datos del registro semestral lleva un compromiso con sal; la sal y las huellas están en
//     `sucesos.huellas_de_la_auditoria`, que solo sale con los reservados (T1-501). Los registros de antes de T1-501
//     siguen con esas huellas en claro. La huella del PDF de cada informe sale también de las tablas: prueba qué se mandó.
//  4. Escribe el manifiesto único (huellas de cada archivo, la cabeza verificada, el snapshot de la foto y las notas de
//     cómo se lee el paquete) y empaqueta en streaming un tar en la carpeta temporal del intento.
//  5. Sube el tar con el almacén de exportaciones (T1-125) con una clave por intento (`intento-<n>.tar`): un reintento
//     no choca con la escritura única de la clave (412).
//  6. Pasa el pedido a `listo` con la clave, la versión, el manifiesto y `venceEl` (vencimiento del almacén), auditado.
// El pedido lo escribe siempre la capa de aplicación de `modulos/exportacion` con `crm_app`, nunca este trabajo directo.
//
// Fallas: la cadena rota y el vencimiento del trabajo pasan el pedido a `fallido` con su motivo, sin reintento; otra
// falla (almacén, base) se reintenta y, en el último intento, deja el pedido `fallido`. Un aborto por apagado del worker
// no es una falla del pedido: pg-boss devuelve el trabajo a la cola y el reintento lo retoma (`en-curso` → `en-curso`).
// En el último intento no hay quien lo retome: ninguna falla, ni el apagado ni la carga del pedido, relanza sin pasar
// antes el pedido a `fallido` (T1-221).
// Con la auditoría ocupada (T1-649; REQ-PLA-003: nada cambia sin su registro) se reintenta el paso, no la exportación:
//  - Marcarla lista: con el paquete ya subido se reintenta solo eso, con un tope. Si no se pudo, se borra el paquete y sigue
//    como cualquier otra falla. Si el proceso muere mientras espera, el log ya dijo la clave de la copia, que vence sola con
//    el ciclo de vida del almacén, y el pedido lo levanta el reintento o `exportacion.vencer-pedidos`.
//  - Anotar que falló: si queda otro intento del trabajo, ese intento solo lo anota y no exporta de nuevo. En el último se
//    prueba unas veces y, si no se pudo, lo cierra `exportacion.vencer-pedidos`.
//    Lo que falta anotar está en la memoria de este proceso. Si el intento siguiente lo toma otro, la cadena rota se vuelve a
//    encontrar al verificarla, antes de exportar nada. Un trabajo vencido se exportaría otra vez: por eso ahí se prueba unas
//    veces en cualquier intento.
// El motivo de la falla queda para siempre en la auditoría y sale en la exportación final: lleva un texto fijo y el
// código del error, nunca su mensaje, que puede citar un dato de una persona (Ley 25.326, art. 4; contrato 24.3.3). En
// el log queda dónde falló cada intento, que escribe trabajos.ts, también sin el mensaje (T1-582).
// La carpeta temporal (`mkdtemp`, `0700`) se borra apenas se subió el paquete, antes de marcarla lista; si no se llegó a
// subir, o ese borrado falló, la borra un `finally`, antes de anotar que falló. Marcarla y anotarlo pueden esperar a la
// auditoría, y los datos en claro no (T1-649). Si el proceso muere antes de borrarla, la borra el worker de esa máquina, al
// arrancar o en su limpieza periódica, cuando ya es más vieja que el vencimiento del trabajo (restos.ts, T1-411).
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as dormir } from "node:timers/promises";
import type { AlmacenDeExportaciones } from "@crm/archivos";
import { AuditoriaOcupada, auditar, verificarCadena } from "@crm/auditoria";
import { crearDb, crearPool, descubrirFuentes, enTransaccion, type Kysely, type Manifiesto, sql } from "@crm/db";
import { codigoSeguro } from "@crm/eventos/fallas";
import {
  type DatosPedidoAprobado,
  EVENTOS_DE_EXPORTACION,
  TRABAJO_DE_EXPORTACION_COMPLETA,
  validarDatosDePedidoAprobado,
} from "@crm/exportacion/contratos";
import {
  ACTOR_DEL_TRABAJO,
  type BaseDelPedido,
  cargarPedidoParaExportar,
  marcarEnCurso,
  marcarFallido,
  marcarListo,
  PedidoNoExportable,
} from "@crm/exportacion/worker";
import { ErrorDeDominio, type Reloj, relojDelSistema } from "@crm/nucleo";
import { NOTA_DE_LOS_CAMBIOS_DEL_SUCESO } from "@crm/sucesos/contratos";
import { HUELLAS_DE_TEXTOS_RESERVADOS, TEXTOS_LIBRES } from "@crm/sucesos/worker";
import type { ConfiguracionDelDisco } from "../configuracionDelDisco.ts";
import { dejarEnElLog, escribirFalla, QUE_QUEDO_EN_EL_LOG } from "../fallas.ts";
import type { ColaDeTrabajo, ContextoDeTrabajo, TrabajoADemanda } from "../trabajos.ts";
import { RAIZ_DEL_MONOREPO } from "../worker.ts";
import { crearAvisosDeRestos } from "./avisosDeRestos.ts";
import {
  type ContenidoTapado,
  leerInformesConHuellaSinSal,
  NOTA_DE_LOS_CONTENIDOS,
  reservarContenidosDeBienes,
} from "./contenidosDeBienes.ts";
import { exportarEsquemaSinDirecciones, NOTA_DE_LAS_DIRECCIONES } from "./direccionesDeSuscripciones.ts";
import { type EntradaDelPaquete, empaquetar } from "./empaquetado.ts";
import { reservarDatosDelEvento } from "./reservadosDeLosEventos.ts";
import { type ReservadosDelEsquema, reservarCampos, reservarManifiestoConReservados } from "./reservadosDeTextos.ts";
import {
  borrarRestosDeExportacion,
  INTERVALO_DE_LA_LIMPIEZA_MS,
  PREFIJO_DE_LA_CARPETA_DEL_INTENTO,
  RestosSinBorrar,
} from "./restos.ts";

/**
 * `expireInSeconds` del trabajo: 6 h. Por omisión pg-boss vence un trabajo activo a los 900 s, y la exportación de toda
 * la concesión (varios GB, todos los esquemas) tarda más: vencería a mitad y se reintentaría sin fin. 6 h alcanza con
 * margen para una corrida fuera de horario (ADR 0016; a revisar en plan/decisiones.md).
 */
export const VENCIMIENTO_DEL_TRABAJO_SEGUNDOS = 21_600;

/** Reintentos después del primer intento, con espera exponencial desde 5 min (un corte del almacén o de la base). */
export const REINTENTOS_DEL_TRABAJO = 2;
export const ESPERA_ENTRE_REINTENTOS_SEGUNDOS = 300;

/**
 * Lo que se espera entre un intento y otro de marcarla lista con la auditoría ocupada (T1-649). Son siete intentos, de hasta
 * 2 s cada uno (`ESPERA_DE_LA_CABEZA_MS`), en menos de 2 min. Lo que más ocupa hoy la auditoría son unos 7 s (la carga
 * inicial de estaciones; T1-640), así que alcanza para varias cargas seguidas. Rendirse antes sale caro: es borrar el paquete,
 * esperar 5 min o más y generar todo de nuevo. Y 2 min no se notan en un trabajo que puede durar 6 h; entre un intento y otro
 * no se retiene ninguna conexión.
 */
export const ESPERAS_PARA_MARCARLA_LISTA_MS: readonly number[] = [2_000, 4_000, 8_000, 16_000, 30_000, 30_000];

/**
 * Lo mismo para anotar que falló, en el último intento del trabajo o si venció: cuatro intentos en unos 22 s, el triple de lo que más
 * ocupa hoy la auditoría. Menos que para marcarla lista porque rendirse cuesta poco: el pedido queda `en-curso` y lo pasa a
 * `fallido` la tarea diaria.
 */
export const ESPERAS_PARA_ANOTAR_LA_FALLA_MS: readonly number[] = [2_000, 4_000, 8_000];

/** Suscriptor del despachador que encola el trabajo al aprobarse el pedido. */
export const SUSCRIPTOR_DEL_PEDIDO_APROBADO = "exportacion.encolar-exportacion-completa";

/**
 * Credenciales que no salen nunca, ni con los datos reservados (técnico 9.2.6, ADR 0003 y T1-127), por esquema y en el
 * formato de `credenciales` de `exportarEsquemaCompleto` (`tabla.columna` del esquema exportado). Se suman a las que la
 * migración marca con el comentario `credencial`. Una columna nueva con nombre de credencial hace fallar el test
 * guardián hasta que se agrega acá o a `COLUMNAS_PERMITIDAS` con su motivo.
 */
export const CREDENCIALES_POR_ESQUEMA: Readonly<Record<string, readonly `${string}.${string}`[]>> = {
  // Secreto HMAC con el que se firman los webhooks de cada suscripción (ADR 0003).
  eventos: ["suscripciones.secreto"],
};

/**
 * Lo que no sale de cada esquema cuando el pedido no lleva los datos reservados (Ley 25.326, arts. 4 y 10), además de lo
 * que la migración comenta como `reservado`. Con ellos, sale todo completo.
 * - `columnas`: no salen. El manifiesto del esquema las lista en `excluidos.columnas`.
 * - `reglas`: mezclan datos comunes y reservados, y sale solo una parte. El manifiesto las lista en `columnasTratadas`.
 */
const RESERVADOS_POR_ESQUEMA: Readonly<Record<string, ReservadosDelEsquema>> = {
  // Las rutas que declara cada evento (T1-480).
  eventos: { columnas: [], reglas: { "outbox.datos": reservarDatosDelEvento } },
  // Los textos libres y la huella de cada uno, con las listas del módulo (T1-469).
  sucesos: reservarCampos(TEXTOS_LIBRES, HUELLAS_DE_TEXTOS_RESERVADOS),
  // Los datos con que se emitió cada informe: el registro semestral copia ahí las causas y las medidas de los sucesos.
  // Es de todos los módulos y cada plantilla le da su forma, así que no sale ninguno, ni la columna con su huella (T1-469).
  // En la auditoría sigue la del parte diario y la del estado de situación, que no llevan textos escritos a mano; la del
  // estado de situación, también en `outbox.datos`. Del registro semestral la auditoría lleva un compromiso con sal (T1-501).
  informes: { columnas: ["emitidos.datos", "emitidos.huella_datos"], reglas: {} },
  exportacion: { columnas: [], reglas: { "pedidos.manifiesto": reservarManifiestoConReservados } },
};

/**
 * Columnas cuyo nombre parece de credencial pero que se exportan, con su motivo (`esquema.tabla.columna`). Vacía: hoy
 * ninguna.
 */
export const COLUMNAS_PERMITIDAS: Readonly<Record<string, string>> = {};

/** Motivo de la falla cuando el trabajo vence (`expireInSeconds`). */
export const MOTIVO_VENCIMIENTO = "venció el trabajo";

/** Motivo de la falla cuando el worker se apaga y no queda un reintento que retome el pedido (T1-221). */
export const MOTIVO_APAGADO_EN_EL_ULTIMO_INTENTO = "el worker se apagó en el último intento";

/**
 * Motivo de la falla cuando el último intento no pudo ni cargar el pedido (T1-221). Sin el texto del error, que puede
 * traer datos del pedido: en el log del worker queda dónde falló (T1-512 y T1-582).
 */
export const MOTIVO_CARGA_FALLIDA = "reintentos agotados: no se pudo cargar el pedido";

export const TIPO_DEL_PAQUETE = "application/x-tar";
export const ARCHIVO_DEL_MANIFIESTO = "manifiesto.json";
export const FORMATO_DEL_PAQUETE = "crm-exportacion-completa";

const DIA_MS = 24 * 60 * 60 * 1000;

/** El manifiesto único del paquete (`manifiesto.json` en su raíz). */
export type ManifiestoDelPaquete = {
  formato: typeof FORMATO_DEL_PAQUETE;
  version: 1;
  pedidoId: string;
  empresaId: string;
  pedidoPor: string;
  aprobadoPor: string | null;
  incluyeReservados: boolean;
  generadoEn: string;
  /** La foto de la base de la que sale todo: el snapshot de la transacción de lectura (`pg_current_snapshot()`). */
  foto: { snapshot: string; aislamiento: "repeatable read" };
  /**
   * La cabeza de la cadena verificada en esa foto: quien recibe la compara con el último registro de
   * `auditoria/registro.csv` del paquete y recalcula la cadena desde el génesis.
   */
  cabeza: { secuencia: number; huella: string };
  /** Lo que quien recibe tiene que saber para no leer mal un archivo (contrato 7.6.4.2; T1-562). */
  notas: string[];
  /** Solo sin los datos reservados: qué se tapó en los contenidos que salen con una parte reservada (T1-509). */
  contenidosTapados?: ContenidoTapado[];
  /** El manifiesto de cada esquema (`exportarEsquemaCompleto`), con lo excluido y las tablas sin permiso. */
  esquemas: Manifiesto[];
  /** Cada archivo del paquete, salvo este manifiesto, con su tamaño y su SHA-256. */
  archivos: { ruta: string; bytes: number; sha256: string }[];
};

/** Lo que el pedido guarda en `manifiesto`: el del paquete más la huella del tar subido. */
export type ManifiestoDelPedido = ManifiestoDelPaquete & { paquete: { sha256: string; bytes: number } };

export type DependenciasDeExportacionCompleta = {
  /** DATABASE_URL_EXPORTACION: `crm_exportacion`, solo lectura. */
  databaseUrlExportacion: string;
  /** El almacén de exportaciones de T1-125. `borrar` deshace una subida que no se pudo registrar en el pedido. */
  almacen: Pick<AlmacenDeExportaciones, "subir" | "borrar">;
  /** Días hasta que el almacén vence la exportación (`ARCHIVOS_EXPORTACIONES_VENCIMIENTO_DIAS`). */
  vencimientoDias: number;
  /** Los esquemas a exportar: por omisión, los que migra el monorepo (`descubrirFuentes`). */
  esquemas?: () => Promise<string[]>;
  reloj?: Reloj;
  /** Dónde se crea la carpeta temporal de cada intento; por omisión, la del sistema. */
  carpetaTemporal?: string;
  /**
   * La máquina y la carpeta del id de su disco, para avisarle a quien opera de un resto que no se pudo borrar (T1-427). La
   * composición la exige; sin ella, solo en los tests, no hay avisos.
   */
  disco?: ConfiguracionDelDisco;
  /** Solo para los tests: cómo borra un resto la limpieza (restos.ts). */
  borrarResto?: (carpeta: string) => Promise<void>;
  /** Solo para los tests: cambia la política de reintentos y el vencimiento (nunca la política `exclusive`). */
  cola?: Partial<Pick<ColaDeTrabajo<DatosPedidoAprobado>, "vencimientoSegundos" | "reintentos" | "esperaSegundos">>;
  /** Solo para los tests: otras esperas con la auditoría ocupada, para no tardar lo que tardan las de verdad en agotarse. */
  esperasMs?: { alMarcarlaLista?: readonly number[]; alAnotarLaFalla?: readonly number[] };
  /** Solo para los tests: se llaman con la carpeta del intento ya creada y con la foto ya abierta. */
  observar?: { alCrearCarpeta?(carpeta: string): Promise<void>; alAbrirFoto?(): Promise<void> };
};

/** La cadena de auditoría no verifica: el trabajo no sube nada y el pedido queda `fallido`. */
export class CadenaRota extends Error {
  constructor(secuencia: number, motivo: string) {
    super(`la cadena de auditoría no verifica: registro ${secuencia}, ${motivo}`);
    this.name = "CadenaRota";
  }
}

const esquemasDelMonorepo = async () => (await descubrirFuentes(RAIZ_DEL_MONOREPO)).map((f) => f.esquema);

const recursoDelPedido = (id: string) => `exportacion.pedido/${id}`;

const enLaCola = ({ trabajoId }: ContextoDeTrabajo) => ({ cola: TRABAJO_DE_EXPORTACION_COMPLETA, id: trabajoId });

/** Ley 25.326, art. 4; contrato 24.3.3: la auditoría no se corrige, así que va el código del error y no su mensaje. */
const motivoDe = (error: unknown) => `reintentos agotados: ${codigoSeguro(error)}. ${QUE_QUEDO_EN_EL_LOG}`;

/**
 * Corre `paso` y, solo si falla porque la auditoría está ocupada, lo repite después de cada espera mientras `seguir` lo
 * permita. Ese error revierte la transacción entera, así que repetirlo no escribe nada dos veces. Cualquier otro sale igual.
 */
async function insistirConLaAuditoria(
  paso: () => Promise<void>,
  opciones: {
    esperasMs: readonly number[];
    senal: AbortSignal;
    seguir(): boolean;
    alEsperar(error: AuditoriaOcupada, esperaMs: number): void;
  },
): Promise<void> {
  const { esperasMs, senal, seguir, alEsperar } = opciones;
  for (let i = 0; ; i++) {
    try {
      return await paso();
    } catch (error) {
      const esperaMs = esperasMs[i];
      if (!(error instanceof AuditoriaOcupada) || esperaMs === undefined || !seguir()) throw error;
      alEsperar(error, esperaMs);
      // Un corte del trabajo despierta la espera. Si ya venía cortado (venció), se espera igual.
      await dormir(esperaMs, undefined, senal.aborted ? {} : { signal: senal }).catch(() => undefined);
      if (!seguir()) throw error;
    }
  }
}

async function sha256De(archivo: string): Promise<string> {
  const huella = createHash("sha256");
  for await (const trozo of createReadStream(archivo)) huella.update(trozo as Buffer);
  return huella.digest("hex");
}

/** Lee el archivo por trozos y corta en cuanto el trabajo se aborta: la subida en curso se cancela (T1-125). */
async function* leerConAborto(archivo: string, senal: AbortSignal): AsyncGenerator<Uint8Array> {
  for await (const trozo of createReadStream(archivo, { highWaterMark: 1024 * 1024 })) {
    senal.throwIfAborted();
    yield trozo as Buffer;
  }
}

/** Los archivos que dejó la exportación de cada esquema, como entradas del paquete (`<esquema>/<archivo>`). */
async function archivosExportados(datos: string, esquemas: readonly string[]): Promise<EntradaDelPaquete[]> {
  const entradas: EntradaDelPaquete[] = [];
  for (const esquema of esquemas) {
    const carpeta = path.join(datos, esquema);
    for (const archivo of (await readdir(carpeta)).sort()) {
      entradas.push({ nombre: `${esquema}/${archivo}`, origen: path.join(carpeta, archivo) });
    }
  }
  return entradas;
}

export function crearTrabajoDeExportacionCompleta(
  dependencias: DependenciasDeExportacionCompleta,
): TrabajoADemanda<DatosPedidoAprobado> {
  const reloj = dependencias.reloj ?? relojDelSistema;
  const esquemas = dependencias.esquemas ?? esquemasDelMonorepo;
  const temporales = dependencias.carpetaTemporal ?? tmpdir();
  const avisos = dependencias.disco && crearAvisosDeRestos({ ...dependencias.disco, temporales });

  const esperasAlMarcarla = dependencias.esperasMs?.alMarcarlaLista ?? ESPERAS_PARA_MARCARLA_LISTA_MS;
  const esperasAlAnotar = dependencias.esperasMs?.alAnotarLaFalla ?? ESPERAS_PARA_ANOTAR_LA_FALLA_MS;
  /** Por trabajo, el motivo de la falla que no se pudo anotar: su próximo intento solo la anota (T1-649). */
  const fallasSinAnotar = new Map<string, string>();

  /** La foto: una transacción de solo lectura con `crm_exportacion`, verificada y exportada. */
  async function exportarFoto(destino: string, incluyeReservados: boolean, { senal, log }: ContextoDeTrabajo) {
    const pool = crearPool({ url: dependencias.databaseUrlExportacion, max: 1 });
    pool.on("error", (error) => escribirFalla(log, error, {}, "error en una conexión ociosa de la exportación"));
    try {
      const db = crearDb<object>(pool);
      const lista = await esquemas();
      return await db
        .transaction()
        .setIsolationLevel("repeatable read")
        .setAccessMode("read only")
        .execute(async (trx) => {
          // La primera consulta fija la foto: todo lo de abajo la ve igual.
          const { rows } = await sql<{ snapshot: string }>`select pg_current_snapshot()::text as snapshot`.execute(trx);
          const snapshot = rows[0]?.snapshot ?? "";
          await dependencias.observar?.alAbrirFoto?.();
          // `verificarCadena` sobre la misma transacción: la cadena verificada es la que se exporta.
          const cadena = await verificarCadenaEn(trx);
          const manifiestos: Manifiesto[] = [];
          const contenidosTapados: ContenidoTapado[] = [];
          for (const esquema of lista) {
            senal.throwIfAborted();
            const contenidos =
              esquema === "bienes" && !incluyeReservados
                ? reservarContenidosDeBienes(await leerInformesConHuellaSinSal(trx))
                : null;
            const manifiesto = await exportarEsquemaSinDirecciones(trx, {
              esquema,
              destino: path.join(destino, esquema),
              formato: "csv",
              incluirReservados: incluyeReservados,
              credenciales: CREDENCIALES_POR_ESQUEMA[esquema] ?? [],
              reservados: { columnas: RESERVADOS_POR_ESQUEMA[esquema]?.columnas ?? [] },
              reglas: RESERVADOS_POR_ESQUEMA[esquema]?.reglas ?? {},
              reglasDeReservadas: contenidos?.reglas ?? {},
              alLeerLote: () => senal.throwIfAborted(),
            });
            manifiestos.push(manifiesto);
            contenidosTapados.push(...(contenidos?.tapados(manifiesto) ?? []));
          }
          return { snapshot, cadena, manifiestos, contenidosTapados, esquemas: lista };
        });
    } finally {
      await pool.end();
    }
  }

  async function exportar(
    pedido: Awaited<ReturnType<typeof marcarEnCurso>>,
    contexto: ContextoDeTrabajo,
    carpeta: string,
  ): Promise<{ clave: string; manifiesto: ManifiestoDelPedido; paquete: string }> {
    const { senal } = contexto;
    const datos = path.join(carpeta, "datos");
    const foto = await exportarFoto(datos, pedido.incluyeReservados, contexto);

    const entradas = await archivosExportados(datos, foto.esquemas);
    const archivos: ManifiestoDelPaquete["archivos"] = [];
    for (const { nombre, origen } of entradas) {
      senal.throwIfAborted();
      archivos.push({ ruta: nombre, bytes: (await stat(origen)).size, sha256: await sha256De(origen) });
    }
    const generadoEn = reloj.ahora();
    const manifiesto: ManifiestoDelPaquete = {
      formato: FORMATO_DEL_PAQUETE,
      version: 1,
      pedidoId: pedido.id,
      empresaId: pedido.empresaId,
      pedidoPor: pedido.pedidoPor,
      aprobadoPor: pedido.resueltoPor,
      incluyeReservados: pedido.incluyeReservados,
      generadoEn: generadoEn.toISOString(),
      foto: { snapshot: foto.snapshot, aislamiento: "repeatable read" },
      cabeza: { secuencia: foto.cadena.registros, huella: foto.cadena.cabeza },
      notas: [
        NOTA_DE_LAS_DIRECCIONES,
        NOTA_DE_LOS_CAMBIOS_DEL_SUCESO,
        ...(foto.contenidosTapados.length > 0 ? [NOTA_DE_LOS_CONTENIDOS] : []),
      ],
      ...(foto.contenidosTapados.length > 0 ? { contenidosTapados: foto.contenidosTapados } : {}),
      esquemas: foto.manifiestos,
      archivos,
    };
    const rutaDelManifiesto = path.join(carpeta, ARCHIVO_DEL_MANIFIESTO);
    await writeFile(rutaDelManifiesto, `${JSON.stringify(manifiesto, null, 2)}\n`, { mode: 0o600 });

    // El paquete en claro, en la carpeta del intento: se escribe por trozos, sin juntarlo en memoria.
    const paquete = path.join(carpeta, "paquete.tar");
    await pipeline(
      Readable.from(
        empaquetar([{ nombre: ARCHIVO_DEL_MANIFIESTO, origen: rutaDelManifiesto }, ...entradas], {
          fecha: generadoEn,
          senal,
        }),
      ),
      createWriteStream(paquete, { mode: 0o600 }),
    );
    const { size } = await stat(paquete);
    return {
      clave: `exportaciones/pedidos/${pedido.id}/intento-${pedido.intentos}.tar`,
      manifiesto: { ...manifiesto, paquete: { sha256: await sha256De(paquete), bytes: size } },
      paquete,
    };
  }

  /**
   * Deja el pedido `fallido` por la capa de aplicación; si ya no puede (otro lo cambió), lo deja en el log. Con la auditoría
   * ocupada, prueba unas veces más si es el último intento del trabajo o si venció; si no se pudo y queda otro intento,
   * lanza, y ese lo anota (T1-649).
   */
  async function fallar(db: BaseDelPedido, contexto: ContextoDeTrabajo, pedidoId: string, motivo: string) {
    const { log, senal, trabajoId, ultimoIntento } = contexto;
    const rastro = { pedidoId, trabajoId, motivo };
    fallasSinAnotar.delete(trabajoId);
    try {
      await insistirConLaAuditoria(() => marcarFallido(db, pedidoId, motivo, { reloj }), {
        esperasMs: esperasAlAnotar,
        senal,
        // Cortado por el apagado quedan unos segundos antes de que el proceso se cierre: no se insiste. Vencido se
        // insiste en cualquier intento: el siguiente lo puede tomar otro proceso, que no sabe que venció.
        seguir: () => (senal.aborted ? !contexto.apagando() : ultimoIntento),
        alEsperar(error, esperaMs) {
          const texto = "la auditoría está ocupada: se vuelve a intentar anotar que la exportación falló";
          dejarEnElLog(log, enLaCola(contexto), error, { ...rastro, esperaMs }, texto);
        },
      });
      log.error(rastro, "exportación completa fallida");
    } catch (error) {
      const texto = "la exportación falló y el pedido no se pudo pasar a fallido";
      dejarEnElLog(log, enLaCola(contexto), error, rastro, texto);
      if (error instanceof AuditoriaOcupada && !ultimoIntento) {
        fallasSinAnotar.set(trabajoId, motivo);
        throw error;
      }
    }
  }

  async function manejar({ pedidoId }: DatosPedidoAprobado, contexto: ContextoDeTrabajo): Promise<void> {
    const { log, senal } = contexto;
    const db = contexto.db as unknown as BaseDelPedido;

    const sinAnotar = fallasSinAnotar.get(contexto.trabajoId);
    if (sinAnotar !== undefined) return fallar(db, contexto, pedidoId, sinAnotar);

    let cargado: Awaited<ReturnType<typeof cargarPedidoParaExportar>>;
    try {
      cargado = await cargarPedidoParaExportar(db, pedidoId, { reloj });
    } catch (error) {
      // Cuatro ojos y estados finales: sin exportar, sin cambiar el pedido y sin reintento (lo auditó el módulo).
      if (error instanceof PedidoNoExportable) {
        log.warn(
          { pedidoId, trabajoId: contexto.trabajoId, motivo: error.motivo },
          "pedido no exportable: no se exporta",
        );
        return;
      }
      if (error instanceof ErrorDeDominio && error.estado === 404) {
        log.warn({ pedidoId, trabajoId: contexto.trabajoId }, "pedido de exportación inexistente: no se exporta");
        return;
      }
      // Sin otro intento, el pedido quedaría `aprobado` y nadie lo volvería a encolar.
      if (contexto.ultimoIntento) await fallar(db, contexto, pedidoId, MOTIVO_CARGA_FALLIDA);
      throw error;
    }

    let carpeta: string | undefined;
    const avisarSinBorrar = (error: unknown) =>
      dejarEnElLog(log, enLaCola(contexto), error, { pedidoId }, "no se pudo borrar la carpeta temporal");
    /** Cómo terminó el intento si falló: qué se anota en el pedido, si toca, y si el error sale hacia la cola. */
    let falla: { error: unknown; motivo?: string; relanzar: boolean } | undefined;
    try {
      // El inicio, con si pide los reservados, auditado antes de abrir la foto: el archivo ya lo contiene.
      const pedido = await enTransaccion(db, async (trx) => {
        const enCurso = await marcarEnCurso(trx, pedidoId, { reloj });
        await auditar(trx as unknown as Kysely<object>, {
          actor: ACTOR_DEL_TRABAJO,
          accion: "exportar",
          recurso: recursoDelPedido(pedidoId),
          despues: {
            pedidoId,
            empresaId: cargado.empresaId,
            pedidoPor: cargado.pedidoPor,
            aprobadoPor: cargado.resueltoPor,
            incluyeReservados: cargado.incluyeReservados,
            intento: enCurso.intentos,
            trabajoId: contexto.trabajoId,
          },
        });
        return enCurso;
      });

      carpeta = await mkdtemp(path.join(temporales, PREFIJO_DE_LA_CARPETA_DEL_INTENTO));
      await chmod(carpeta, 0o700);
      await dependencias.observar?.alCrearCarpeta?.(carpeta);

      const { clave, manifiesto, paquete } = await exportar(pedido, contexto, carpeta);
      senal.throwIfAborted();
      const guardada = await dependencias.almacen.subir({
        clave,
        tipo: TIPO_DEL_PAQUETE,
        contenido: leerConAborto(paquete, senal),
      });
      const venceEl = new Date(reloj.ahora().getTime() + dependencias.vencimientoDias * DIA_MS);
      // Ley 25.326, art. 9 (seguridad de los datos): ya subido, nadie vuelve a leer la carpeta, y marcarla lista puede esperar
      // a la auditoría. Si no se pudo borrar, la exportación sigue y lo vuelve a intentar el `finally`.
      try {
        await rm(carpeta, { recursive: true, force: true });
        carpeta = undefined;
      } catch (error) {
        avisarSinBorrar(error);
      }
      try {
        const archivo = { clave, version: guardada.version, manifiesto, venceEl };
        await insistirConLaAuditoria(() => marcarListo(db, pedidoId, archivo, { reloj }), {
          esperasMs: esperasAlMarcarla,
          senal,
          // Cortado (venció o se apaga), otra corrida puede retomar el pedido: esta ya no lo marca.
          seguir: () => !senal.aborted,
          alEsperar(error, esperaMs) {
            const texto = "la auditoría está ocupada: se vuelve a intentar marcar lista la exportación ya subida";
            // Con la clave: si el proceso muere mientras espera, es la copia que nadie más nombra.
            const rastro = { pedidoId, clave, version: guardada.version, esperaMs };
            dejarEnElLog(log, enLaCola(contexto), error, rastro, texto);
          },
        });
      } catch (error) {
        // Sin el pedido `listo` nadie descargaría ni borraría la copia: se borra ya.
        await dependencias.almacen.borrar({ clave, version: guardada.version }).catch((errorAlBorrar: unknown) => {
          const texto = "no se pudo borrar una exportación sin registrar";
          // La clave va a propósito: es la copia que alguien tiene que borrar a mano.
          dejarEnElLog(log, enLaCola(contexto), errorAlBorrar, { pedidoId, clave }, texto);
        });
        throw error;
      }
      log.info(
        { pedidoId, trabajoId: contexto.trabajoId, clave, bytes: guardada.tamano },
        "exportación completa lista",
      );
    } catch (error) {
      // Acá solo se decide: anotarla puede esperar a la auditoría, y antes hay que borrar la carpeta en claro.
      falla = { error, relanzar: true };
      if (error instanceof CadenaRota) {
        // Su mensaje lo arma `verificarCadena` con textos fijos y números de registro: no cita lo auditado.
        falla = { error, motivo: error.message, relanzar: false };
      } else if (senal.aborted && !contexto.apagando()) {
        // No se relanza: este es el único lugar donde queda el error que cortó el trabajo.
        const rastro = { pedidoId, trabajoId: contexto.trabajoId };
        dejarEnElLog(log, enLaCola(contexto), error, rastro, "la exportación completa venció");
        falla = { error, motivo: MOTIVO_VENCIMIENTO, relanzar: false };
      } else if (contexto.ultimoIntento) {
        // Sin otro intento, el pedido quedaría `en-curso` y nadie lo retomaría. Con otro, un corte (apagado del worker) lo
        // devuelve pg-boss a la cola y el reintento lo retoma.
        falla.motivo = senal.aborted ? MOTIVO_APAGADO_EN_EL_ULTIMO_INTENTO : motivoDe(error);
      }
    } finally {
      if (carpeta) {
        await rm(carpeta, { recursive: true, force: true }).catch((errorAlBorrar: unknown) => {
          // Si la exportación ya había fallado, este error taparía al que la hizo fallar, y el motivo dice que ese quedó
          // en el log. La carpeta la borra después la limpieza de restos (T1-411).
          if (!falla) throw errorAlBorrar;
          avisarSinBorrar(errorAlBorrar);
        });
      }
    }
    if (!falla) return;
    // Ley 25.326, art. 9 (seguridad de los datos): recién ahora, ya sin los CSV en el disco. Si `fallar` lanza, sale de acá
    // hacia la cola.
    if (falla.motivo !== undefined) await fallar(db, contexto, pedidoId, falla.motivo);
    if (falla.relanzar) throw falla.error;
  }

  return {
    nombre: TRABAJO_DE_EXPORTACION_COMPLETA,
    validar: validarDatosDePedidoAprobado,
    cola: {
      politica: "exclusive",
      vencimientoSegundos: VENCIMIENTO_DEL_TRABAJO_SEGUNDOS,
      reintentos: REINTENTOS_DEL_TRABAJO,
      esperaSegundos: ESPERA_ENTRE_REINTENTOS_SEGUNDOS,
      ...dependencias.cola,
      claveUnica: ({ pedidoId }) => pedidoId,
    },
    encoladoPor: {
      suscriptor: SUSCRIPTOR_DEL_PEDIDO_APROBADO,
      tipo: EVENTOS_DE_EXPORTACION.pedidoAprobado.tipo,
      version: EVENTOS_DE_EXPORTACION.pedidoAprobado.version,
    },
    // Ley 25.326, art. 9 (seguridad de los datos): los CSV en claro de un proceso que murió no quedan en el disco.
    // Cada worker limpia su disco, al arrancar y cada media hora (T1-411).
    enCadaProceso: {
      proposito: "limpiar-restos",
      cadaMs: INTERVALO_DE_LA_LIMPIEZA_MS,
      async correr({ log, db }) {
        const ahora = reloj.ahora();
        const vuelta = await avisos?.empezar({ db, log, ahora });
        const fallas = await borrarRestosDeExportacion({
          temporales: vuelta?.temporales ?? temporales,
          antiguedadMs: VENCIMIENTO_DEL_TRABAJO_SEGUNDOS * 1000,
          log,
          ahora,
          ...(dependencias.borrarResto ? { borrar: dependencias.borrarResto } : {}),
        });
        await vuelta?.terminar(fallas);
        if (fallas.length) throw new RestosSinBorrar(fallas);
      },
    },
    manejar,
  };
}

/** `verificarCadena` sobre la transacción de la foto; si no verifica, `CadenaRota`. */
async function verificarCadenaEn(trx: Parameters<typeof verificarCadena>[0]) {
  const resultado = await verificarCadena(trx);
  if (!resultado.integra) {
    const { secuencia, motivo } = resultado.primerError ?? { secuencia: 0, motivo: "sin detalle" };
    throw new CadenaRota(secuencia, motivo);
  }
  return resultado;
}
