// Exportación de un esquema en formato abierto con manifiesto de huellas (técnico 9.2.6: al final de la concesión se
// entregan datos, configuraciones y bases; REQ-PLA-011). Cada tabla sale en un archivo CSV o JSON y `manifiesto.json`
// lista tabla, filas y la huella SHA-256 de cada archivo, para que quien recibe pueda verificar que nada cambió.
//
// - Filtro obligatorio: cada tabla exportada necesita su filtro, armado con `condicionDeAlcance` (la misma semántica
//   que `dentroDeAlcance` de @crm/identidad, sin importarlo) sobre sus columnas o sobre la raíz a la que llega por un
//   camino de uniones. Exportar todo es otra función, `exportarEsquemaCompleto`, no una opción (contrato 7.2.10.2:
//   cada empresa ve solo lo suyo).
// - Datos personales reservados (Ley 25.326): las tablas y columnas con el comentario `reservado` en su migración, más
//   las que pase el llamador, quedan fuera salvo `incluirReservados: true`, que el llamador audita.
// - Credenciales (T1-127): las columnas con el comentario `credencial`, más las que pase el llamador en
//   `credenciales`, quedan fuera SIEMPRE, también con `incluirReservados`. Se excluyen y no se enmascaran: un valor
//   enmascarado no le sirve a quien recibe y deja en el archivo un dato derivado del secreto (secreto HMAC de los
//   webhooks, ADR 0003). El manifiesto las lista aparte, sin valor ni huella.
// - Una parte de una columna (Ley 25.326, arts. 4 y 10; T1-479): si una columna mezcla datos comunes y reservados (como
//   `eventos.outbox.datos`), el llamador pasa en `reglas` una función pura que recibe una copia de los textos de la
//   fila y devuelve el texto que sale. Solo sin `incluirReservados`; el manifiesto lista esas columnas en
//   `columnasTratadas`. Nunca sale el valor sin tratar: si la regla lanza o no devuelve un texto o `null`, la
//   exportación falla, y el error no lleva el valor ni la causa, que lo podría citar. T1-488: si devuelve una promesa,
//   su rechazo queda atendido, para que Node no escriba ese error; y una regla sobre la clave primaria falla antes de
//   escribir nada, porque el orden de las filas sigue el valor original y da una pista.
// - Una parte de una columna reservada (Ley 25.326, art. 4; T1-563): `reglas` no vale sobre una columna reservada. Para
//   sacar tapado lo que una migración marca `reservado`, la exportación completa recibe `reglasDeReservadas`, que vale
//   solo sobre esas columnas. Son dos opciones para que nadie saque una columna reservada creyendo que era común, y la
//   marca queda puesta: si falta la regla, la columna entera sigue afuera.
// - Determinista: cada valor sale con su representación de texto de PostgreSQL (zona horaria y estilos fijos) y las
//   filas en el orden de la clave primaria; los mismos datos dan las mismas huellas.
// - Por lotes: un cursor dentro de una transacción REPEATABLE READ de solo lectura, de hasta `tamanoDeLote` filas por vez.
// - Por partes (técnico 9.2.6, T1-644): la entrega no puede fallar por la cantidad de datos. El archivo se escribe a medida
//   que se arma, sin juntar un lote ni una fila en un solo texto. Y un lote se corta antes de pasar
//   `BYTES_POR_LECTURA`: otro cursor, con el mismo filtro y el mismo orden, mide las filas sin traerlas. El límite que
//   queda es el de una fila: cada columna tiene que entrar en un texto de Node (unos 512 MB) y la fila en 1 GB, que es lo
//   que PostgreSQL manda de una vez. Con una regla, además, lo que la regla use.
// - Una sola foto para varios esquemas (T1-127, entrega final de T1-126): si `db` es una transacción del llamador, la
//   exportación la usa en lugar de abrir otra, como `verificarCadena` de @crm/auditoria, y exige que sea REPEATABLE
//   READ o SERIALIZABLE de solo lectura. Trabaja dentro de un savepoint que deshace al terminar: el formato fijo y el
//   cursor no quedan en la transacción del llamador.
// - Tablas sin permiso (T1-152): `exportarEsquemaCompleto` consulta el catálogo antes de leer y saltea, sin fallar, las
//   tablas que el rol actual no puede leer (sin USAGE en el esquema o sin SELECT en la tabla; p. ej. las de un dueño
//   que el migrador no pudo asumir, lecturaDeExportacion.ts). Nunca en silencio: el manifiesto las lista siempre en
//   `excluidos.tablasSinPermiso`, con su dueño, aunque sea vacía.
// - El paquete no pisa nada (técnico 9.2.6, T1-220): quien recibe tiene que poder confiar en que cada archivo es lo que
//   dice el manifiesto. (1) Una tabla cuyo archivo se llamaría como `manifiesto.json` (una tabla `manifiesto` en JSON)
//   hace fallar la exportación antes de crear, abrir o borrar ningún archivo: si no, el manifiesto la reescribiría y su
//   huella no verificaría. (2) `destino` tiene que no existir o ser una carpeta vacía, y no un enlace simbólico; cada
//   archivo se crea con `wx` (falla si ya existe, también si es un enlace, que así no se sigue) y nunca se trunca ni
//   se borra lo que la exportación no creó. (3) T1-246: `destino` se resuelve una sola vez y todo (control, creación,
//   apertura y borrado) usa esa ruta absoluta; si no existía se crea sin `recursive`, así algo que aparece entre el
//   control y la creación (carpeta, archivo o enlace) hace fallar la exportación en lugar de recibir el paquete.
import { createHash } from "node:crypto";
import { type FileHandle, lstat, mkdir, open, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { isPromise } from "node:util/types";
import { type Kysely, type RawBuilder, sql, type Transaction } from "kysely";

export class ErrorDeExportacion extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorDeExportacion";
  }
}

/** Una dimensión del alcance sin restricción; el mismo valor que `SIN_RESTRICCION` de @crm/identidad. */
export const SIN_RESTRICCION = "sin-restriccion";

/** Valores planos del alcance (la forma de `Alcance` de @crm/identidad, que este paquete no importa). */
export type AlcanceDeExportacion = {
  empresas: typeof SIN_RESTRICCION | readonly string[];
  lineas: typeof SIN_RESTRICCION | readonly string[];
  ramales: typeof SIN_RESTRICCION | readonly string[];
};

/** Columnas de la tabla raíz que guardan cada dimensión; una que falta cuenta como dato ausente. */
export type ColumnasDeAlcance = { empresa?: string; linea?: string; ramal?: string };

/** Condición de alcance lista para aplicar a una tabla con el alias que le dé la consulta. */
export type CondicionDeAlcance = { enAlias(alias: string): RawBuilder<boolean> };

/**
 * Traduce el alcance a SQL con la misma semántica que `cubre()` de @crm/identidad: una dimensión sin restricción deja
 * pasar todo; una restringida exige que la fila tenga el dato (no NULL) y que esté en la lista. `null` (lo que
 * devuelve `filtroDeAlcance` cuando ningún rol permite la acción) no deja pasar nada.
 */
export function condicionDeAlcance(
  alcance: AlcanceDeExportacion | null,
  columnas: ColumnasDeAlcance,
): CondicionDeAlcance {
  return {
    enAlias(alias) {
      if (!alcance) return sql<boolean>`false`;
      const dimensiones = [
        [alcance.empresas, columnas.empresa],
        [alcance.lineas, columnas.linea],
        [alcance.ramales, columnas.ramal],
      ] as const;
      const partes = dimensiones.map(([ambito, columna]) => {
        if (ambito === SIN_RESTRICCION) return sql<boolean>`true`;
        // Sin la columna no se puede comprobar: con la dimensión restringida, queda fuera.
        if (!columna) return sql<boolean>`false`;
        const ref = sql.ref(`${alias}.${columna}`);
        return sql<boolean>`(${ref} is not null and ${ref}::text = any(${[...ambito]}::text[]))`;
      });
      return sql<boolean>`coalesce(${sql.join(partes, sql` and `)}, false)`;
    },
  };
}

/** Un paso del camino de uniones: `columna` de la tabla anterior apunta a `tabla.referencia` (por defecto, `id`). */
export type PasoDeUnion = { tabla: string; columna: string; referencia?: string };

/**
 * Cómo filtrar una tabla: la condición sobre sus propias columnas, o el camino de uniones hasta la tabla raíz (del
 * mismo esquema) que tiene `empresa_id`, `linea` y `ramal`, con la condición sobre esa raíz.
 */
export type FiltroDeTabla = { condicion: CondicionDeAlcance; camino?: readonly PasoDeUnion[] };

export type FormatoDeExportacion = "csv" | "json";

/**
 * Las columnas de una fila que salen en el archivo (nunca las reservadas ni las credenciales), con su representación
 * de texto de PostgreSQL: un `jsonb` es el texto de su JSON y un `text[]`, el literal `{a,b}`. Una regla de
 * `reglasDeReservadas` recibe además la columna reservada suya, y ninguna otra.
 */
export type FilaDeTexto = Record<string, string | null>;

/** Qué sale en una columna, a partir de una copia de la fila. Tiene que ser pura: los mismos datos, el mismo texto. */
export type ReglaDeColumna = (fila: FilaDeTexto) => string | null;

type OpcionesComunes = {
  esquema: string;
  /**
   * Carpeta donde se escriben los archivos y `manifiesto.json`: tiene que no existir (se crea) o ser una carpeta vacía,
   * y no un enlace simbólico.
   */
  destino: string;
  formato?: FormatoDeExportacion;
  /** Tablas y columnas reservadas además de las que el esquema marca con el comentario `reservado`. */
  reservados?: { tablas?: readonly string[]; columnas?: readonly `${string}.${string}`[] };
  /** Incluye los datos reservados. El llamador tiene que auditar la exportación (Ley 25.326). */
  incluirReservados?: boolean;
  /**
   * Columnas con credenciales (`tabla.columna`) además de las que el esquema marca con el comentario `credencial`.
   * Quedan fuera siempre, también con `incluirReservados`.
   */
  credenciales?: readonly `${string}.${string}`[];
  /**
   * Qué sale en una columna que mezcla datos comunes y reservados, por `tabla.columna`. No se aplican con
   * `incluirReservados`: la columna sale completa. Una regla para una columna que no existe, que ya está reservada,
   * que es una credencial o que es parte de la clave primaria hace fallar la exportación, también con `incluirReservados`.
   */
  reglas?: Readonly<Record<`${string}.${string}`, ReglaDeColumna>>;
  /** Filas por lote leído de la base, como mucho (por defecto, 1000): con filas grandes el lote es más chico (T1-644). */
  tamanoDeLote?: number;
  /** Se llama después de leer cada lote; sirve para observar la lectura. */
  alLeerLote?: (tabla: string, filas: number) => void;
};

export type OpcionesDeExportacionCompleta = OpcionesComunes & {
  /**
   * Qué sale en una columna que la migración marca `reservado`, por `tabla.columna` (Ley 25.326, art. 4; T1-563). Sin
   * esto, la columna queda afuera entera. No se aplican con `incluirReservados`: la columna sale completa. Hace fallar
   * la exportación, también con `incluirReservados`, una regla para una columna que no existe, que la migración no
   * marca, que es una credencial, que es parte de la clave primaria, que es de una tabla reservada entera, o que está
   * también en `reglas` o en `reservados.columnas`.
   */
  reglasDeReservadas?: Readonly<Record<`${string}.${string}`, ReglaDeColumna>>;
};

export type OpcionesDeExportacion = OpcionesComunes & {
  /** Filtro de cada tabla que se exporta. Una tabla sin filtro hace fallar la exportación. */
  filtros: Readonly<Record<string, FiltroDeTabla>>;
};

export type TablaExportada = { tabla: string; archivo: string; filas: number; huella: string; columnas: string[] };

export type Manifiesto = {
  esquema: string;
  formato: FormatoDeExportacion;
  /** `true` si la exportación incluye datos reservados (y por eso tiene que estar auditada). */
  incluyeReservados: boolean;
  tablas: TablaExportada[];
  /**
   * Columnas exportadas (`tabla.columna`) cuyo valor pasó por una regla del llamador, que pudo reservar una parte.
   * Solo si hay.
   */
  columnasTratadas?: string[];
  /**
   * Lo que quedó fuera por reservado: tablas y columnas como `tabla.columna`. `credenciales` (solo si hay) lista las
   * columnas con credenciales, que nunca salen.
   */
  excluidos: {
    tablas: string[];
    columnas: string[];
    credenciales?: string[];
    /**
     * Solo en la exportación completa, y siempre presente en ella (vacía si no hay): tablas del esquema que el rol
     * que exporta no puede leer, con su dueño. No se exportaron.
     */
    tablasSinPermiso?: TablaSinPermiso[];
  };
};

export type TablaSinPermiso = { tabla: string; dueno: string };

export const ARCHIVO_DE_MANIFIESTO = "manifiesto.json";
/** Modo de los archivos del paquete: pueden llevar datos reservados, solo los lee el dueño. */
const MODO_DE_ARCHIVO = 0o600;

/** Cuánto se lee de la base de una vez, como mucho (T1-644). Una fila más grande se lee sola. */
const BYTES_POR_LECTURA = 16 * 1024 * 1024;
/** Caracteres que se juntan antes de escribirlos, y de a cuántos se escribe un campo más largo que eso (T1-644). */
const CARACTERES_POR_ESCRITURA = 1024 * 1024;
/** De a cuánto se lee cada archivo al comprobar una exportación recibida (T1-653). */
const BYTES_POR_TROZO = 1024 * 1024;

const IDENTIFICADOR = /^[a-z_][a-z0-9_]{0,62}$/;
const MARCA_DE_RESERVADO = /^\s*reservado\b/i;
// También `credenciales`: ante la duda, una columna queda fuera.
const MARCA_DE_CREDENCIAL = /^\s*credencial(es)?\b/i;
/** Aislamientos que dan una sola foto de la base a toda la transacción. */
const AISLAMIENTOS_DE_FOTO = new Set(["repeatable read", "serializable"]);

type Columna = {
  nombre: string;
  /** La reserva la migración o el llamador. */
  reservada: boolean;
  /** La migración la marca `reservado`: lo dice el catálogo, no el llamador (T1-563). */
  marcada: boolean;
  /** El llamador la reserva entera, en `reservados.columnas`. */
  reservadaPorElLlamador: boolean;
  credencial: boolean;
};
type Tabla = {
  nombre: string;
  reservada: boolean;
  columnas: Columna[];
  clave: string[];
  dueno: string;
  /** El rol actual tiene USAGE en el esquema y SELECT en la tabla. */
  legible: boolean;
};

// biome-ignore lint/suspicious/noExplicitAny: la exportación lee cualquier esquema, sin tipos de Kysely.
type Db = Kysely<any>;

/** Exporta las tablas de `esquema` con el filtro de cada una. Devuelve el manifiesto que también escribe. */
export function exportarEsquema(db: Db, opciones: OpcionesDeExportacion): Promise<Manifiesto> {
  return exportar(db, opciones, opciones.filtros);
}

/**
 * Exporta TODAS las filas de `esquema`, sin filtro de alcance. Solo para la entrega completa al final de la concesión
 * (T1-61); cualquier otra exportación usa `exportarEsquema` con el filtro de cada tabla.
 */
export function exportarEsquemaCompleto(db: Db, opciones: OpcionesDeExportacionCompleta): Promise<Manifiesto> {
  return exportar(db, opciones, null);
}

async function exportar(
  db: Db,
  opciones: OpcionesDeExportacionCompleta,
  filtros: Readonly<Record<string, FiltroDeTabla>> | null,
): Promise<Manifiesto> {
  const { esquema, tamanoDeLote = 1000 } = opciones;
  if (!IDENTIFICADOR.test(esquema)) throw new ErrorDeExportacion(`Esquema inválido "${esquema}"`);
  if (!Number.isInteger(tamanoDeLote) || tamanoDeLote < 1) {
    throw new ErrorDeExportacion("tamanoDeLote tiene que ser un entero positivo");
  }

  if (db.isTransaction) return exportarEnTransaccionDelLlamador(db as Transaction<unknown>, opciones, filtros);
  // Una sola foto de la base para todas las tablas: REPEATABLE READ y solo lectura.
  return db
    .transaction()
    .setIsolationLevel("repeatable read")
    .setAccessMode("read only")
    .execute((trx) => exportarEnFoto(trx, opciones, filtros));
}

/**
 * Exporta dentro de la transacción del llamador, que tiene que dar una sola foto y no escribir. El savepoint deshace
 * al final los `set local` de formato y el cursor, haya terminado bien o no: el llamador sigue con su configuración.
 */
async function exportarEnTransaccionDelLlamador(
  trx: Transaction<unknown>,
  opciones: OpcionesDeExportacionCompleta,
  filtros: Readonly<Record<string, FiltroDeTabla>> | null,
): Promise<Manifiesto> {
  const { rows } = await sql<{ aislamiento: string; solo_lectura: string }>`
    select current_setting('transaction_isolation') as aislamiento,
           current_setting('transaction_read_only') as solo_lectura
  `.execute(trx);
  const { aislamiento = "", solo_lectura } = rows[0] ?? {};
  if (!AISLAMIENTOS_DE_FOTO.has(aislamiento)) {
    throw new ErrorDeExportacion(
      `La transacción del llamador es ${aislamiento.toUpperCase()}: la exportación necesita REPEATABLE READ o SERIALIZABLE para ver una sola foto`,
    );
  }
  if (solo_lectura !== "on") {
    throw new ErrorDeExportacion("La transacción del llamador tiene que ser de solo lectura");
  }
  await sql`savepoint crm_exportacion`.execute(trx);
  const deshacer = () => sql`rollback to savepoint crm_exportacion; release savepoint crm_exportacion`.execute(trx);
  let manifiesto: Manifiesto;
  try {
    manifiesto = await exportarEnFoto(trx, opciones, filtros);
  } catch (error) {
    // Si tampoco se puede deshacer (conexión caída), el error que importa es el de la exportación.
    await deshacer().catch(() => undefined);
    throw error;
  }
  await deshacer();
  return manifiesto;
}

async function exportarEnFoto(
  trx: Transaction<unknown>,
  opciones: OpcionesDeExportacionCompleta,
  filtros: Readonly<Record<string, FiltroDeTabla>> | null,
): Promise<Manifiesto> {
  const { esquema, destino, formato = "csv", incluirReservados = false, tamanoDeLote = 1000 } = opciones;
  // Representación de texto estable, sin depender de la configuración de la sesión.
  await sql`set local timezone = 'UTC'; set local datestyle = 'ISO, YMD'; set local intervalstyle = 'postgres'; set local extra_float_digits = 1`.execute(
    trx,
  );
  const tablas = marcarCredenciales(
    marcarReservados(await leerCatalogo(trx, esquema), opciones.reservados),
    opciones.credenciales,
  );
  // La exportación completa saltea lo que no puede leer y lo lista en el manifiesto; la filtrada lee lo que pide.
  const sinPermiso = filtros ? [] : tablas.filter((t) => !t.legible);
  const aExportar = tablas.filter((t) => (incluirReservados || !t.reservada) && !sinPermiso.includes(t));
  // Técnico 9.2.6 (T1-183, T1-201): el nombre se controla en todo lo que se va a escribir, sea legible o no, antes de
  // crear, abrir o borrar ningún archivo: es parte de la ruta y uno como `../x` escribiría fuera de `destino`. Lo que
  // no se escribe no se controla: la exportación completa saltea una tabla ilegible y la lista en `tablasSinPermiso`,
  // tenga el nombre que tenga.
  for (const tabla of aExportar) {
    if (!IDENTIFICADOR.test(tabla.nombre)) {
      throw new ErrorDeExportacion(`La tabla "${esquema}.${tabla.nombre}" no tiene un nombre exportable`);
    }
    // Técnico 9.2.6 (T1-220): el archivo de una tabla no puede ser el manifiesto, que lo reescribiría.
    if (archivoDeTabla(tabla, formato) === ARCHIVO_DE_MANIFIESTO) {
      throw new ErrorDeExportacion(
        `La tabla "${esquema}.${tabla.nombre}" se exportaría a ${ARCHIVO_DE_MANIFIESTO}, que es el manifiesto: exportala en otro formato`,
      );
    }
  }
  if (filtros) validarFiltros(tablas, aExportar, filtros);
  // Una columna con regla propia pasa por `reglas` o por `reglasDeReservadas`: la segunda dice si está en las dos.
  const reglas = [
    ...validarReglasDeReservadas(tablas, opciones, filtros !== null),
    ...validarReglas(tablas, opciones.reglas),
  ];
  // Las que se aplican de verdad: ninguna con los datos reservados, ni en una tabla que no se exporta.
  const aplicadas = incluirReservados ? [] : reglas.filter((r) => aExportar.some((t) => t.nombre === r.tabla));
  const conRegla = (tabla: Tabla, columna: Columna) =>
    aplicadas.some((r) => r.tabla === tabla.nombre && r.columna === columna.nombre);

  const carpeta = await prepararDestino(destino);
  const exportadas: TablaExportada[] = [];
  for (const tabla of aExportar) {
    // Técnico 9.2.6 y ADR 0003: una credencial no sale nunca, ni con los datos reservados. Ley 25.326 (T1-563): sin
    // ellos, una columna reservada sale solo si tiene su propia regla.
    const columnas = tabla.columnas
      .filter((c) => !c.credencial && (incluirReservados || !c.reservada || conRegla(tabla, c)))
      .map((c) => c.nombre);
    exportadas.push(
      await exportarTabla(trx, {
        esquema,
        tabla,
        columnas,
        reglas: aplicadas.filter((r) => r.tabla === tabla.nombre),
        filtro: filtros?.[tabla.nombre] ?? null,
        formato,
        carpeta,
        tamanoDeLote,
        alLeerLote: opciones.alLeerLote,
      }),
    );
  }

  const credenciales = tablas
    .flatMap((t) => t.columnas.filter((c) => c.credencial).map((c) => `${t.nombre}.${c.nombre}`))
    .sort();
  const columnasTratadas = aplicadas.map((r) => r.nombre).sort();
  const manifiesto: Manifiesto = {
    esquema,
    formato,
    incluyeReservados: incluirReservados,
    tablas: exportadas,
    ...(columnasTratadas.length > 0 ? { columnasTratadas } : {}),
    excluidos: {
      ...(incluirReservados
        ? { tablas: [], columnas: [] }
        : {
            tablas: tablas.filter((t) => t.reservada).map((t) => t.nombre),
            columnas: tablas
              .filter((t) => !t.reservada)
              .flatMap((t) =>
                t.columnas
                  .filter((c) => c.reservada && !c.credencial && !conRegla(t, c))
                  .map((c) => `${t.nombre}.${c.nombre}`),
              )
              .sort(),
          }),
      ...(credenciales.length > 0 ? { credenciales } : {}),
      ...(filtros ? {} : { tablasSinPermiso: sinPermiso.map((t) => ({ tabla: t.nombre, dueno: t.dueno })) }),
    },
  };
  const handle = await crearArchivo(carpeta, ARCHIVO_DE_MANIFIESTO);
  try {
    // Técnico 9.2.6 (T1-644): `write` puede escribir solo una parte, sin fallar, si el disco se está llenando.
    await handle.writeFile(`${JSON.stringify(manifiesto, null, 2)}\n`);
  } catch (error) {
    await handle.close();
    await rm(path.join(carpeta, ARCHIVO_DE_MANIFIESTO), { force: true });
    throw error;
  }
  await handle.close();
  return manifiesto;
}

const archivoDeTabla = (tabla: Tabla, formato: FormatoDeExportacion) => `${tabla.nombre}.${formato}`;

/**
 * Técnico 9.2.6 (T1-220): `destino` no existe (se crea, con las carpetas intermedias) o es una carpeta vacía que no es
 * un enlace simbólico (`lstat` no lo sigue). Si no, falla sin escribir nada.
 *
 * T1-246: devuelve la ruta absoluta que controló, la única que se usa después: con `destino` relativo, un cambio del
 * directorio de trabajo haría que lo controlado y lo escrito fueran carpetas distintas. La carpeta final se crea sin
 * `recursive`, que no fallaría si entre el `lstat` y el `mkdir` apareciera ahí una carpeta con archivos o un enlace.
 */
async function prepararDestino(destino: string): Promise<string> {
  // Sin la barra final: `lstat("enlace/")` seguiría el enlace.
  const carpeta = path.resolve(destino);
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(carpeta);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    await mkdir(path.dirname(carpeta), { recursive: true });
    try {
      await mkdir(carpeta);
    } catch (errorAlCrear) {
      if ((errorAlCrear as NodeJS.ErrnoException).code === "EEXIST") {
        throw new ErrorDeExportacion(
          `El destino "${destino}" apareció mientras se preparaba: tiene que ser una carpeta nueva o vacía`,
        );
      }
      throw errorAlCrear;
    }
    return carpeta;
  }
  if (info.isSymbolicLink()) {
    throw new ErrorDeExportacion(
      `El destino "${destino}" es un enlace simbólico: tiene que ser una carpeta nueva o vacía`,
    );
  }
  if (!info.isDirectory()) {
    throw new ErrorDeExportacion(`El destino "${destino}" no es una carpeta: tiene que ser una carpeta nueva o vacía`);
  }
  if ((await readdir(carpeta)).length > 0) {
    throw new ErrorDeExportacion(`El destino "${destino}" no está vacío: tiene que ser una carpeta nueva o vacía`);
  }
  return carpeta;
}

/**
 * Crea un archivo del paquete con `wx` (técnico 9.2.6, T1-220): falla si ya existe, también si es un enlace simbólico,
 * que así no se sigue; nunca trunca lo que estaba.
 */
async function crearArchivo(carpeta: string, archivo: string) {
  try {
    return await open(path.join(carpeta, archivo), "wx", MODO_DE_ARCHIVO);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      throw new ErrorDeExportacion(`${archivo} ya existe en el destino: la exportación no pisa lo que no creó`);
    }
    throw error;
  }
}

async function leerCatalogo(trx: Transaction<unknown>, esquema: string): Promise<Tabla[]> {
  const { rows } = await sql<{
    tabla: string;
    comentario_tabla: string | null;
    columna: string;
    comentario_columna: string | null;
    en_clave: number | null;
    dueno: string;
    legible: boolean;
  }>`
    select c.relname as tabla,
           pg_get_userbyid(c.relowner) as dueno,
           has_schema_privilege(n.oid, 'USAGE') and has_table_privilege(c.oid, 'SELECT') as legible,
           obj_description(c.oid, 'pg_class') as comentario_tabla,
           a.attname as columna,
           col_description(c.oid, a.attnum) as comentario_columna,
           array_position(i.indkey::int2[], a.attnum) as en_clave
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    left join pg_index i on i.indrelid = c.oid and i.indisprimary
    where n.nspname = ${esquema} and c.relkind in ('r', 'p') and not c.relispartition
    order by c.relname, a.attnum
  `.execute(trx);

  const tablas = new Map<string, Tabla>();
  const claves = new Map<string, [number, string][]>();
  for (const fila of rows) {
    let tabla = tablas.get(fila.tabla);
    if (!tabla) {
      tabla = {
        nombre: fila.tabla,
        reservada: MARCA_DE_RESERVADO.test(fila.comentario_tabla ?? ""),
        columnas: [],
        clave: [],
        dueno: fila.dueno,
        legible: fila.legible,
      };
      tablas.set(fila.tabla, tabla);
      claves.set(fila.tabla, []);
    }
    const marcada = MARCA_DE_RESERVADO.test(fila.comentario_columna ?? "");
    tabla.columnas.push({
      nombre: fila.columna,
      reservada: marcada,
      marcada,
      reservadaPorElLlamador: false,
      credencial: MARCA_DE_CREDENCIAL.test(fila.comentario_columna ?? ""),
    });
    if (fila.en_clave !== null) claves.get(fila.tabla)?.push([fila.en_clave, fila.columna]);
  }
  for (const tabla of tablas.values()) {
    tabla.clave = (claves.get(tabla.nombre) ?? []).sort(([a], [b]) => a - b).map(([, columna]) => columna);
  }
  return [...tablas.values()];
}

function marcarReservados(tablas: Tabla[], reservados: OpcionesComunes["reservados"]): Tabla[] {
  const porNombre = new Map(tablas.map((t) => [t.nombre, t]));
  for (const nombre of reservados?.tablas ?? []) {
    const tabla = porNombre.get(nombre);
    if (!tabla) throw new ErrorDeExportacion(`La tabla reservada "${nombre}" no existe en el esquema`);
    tabla.reservada = true;
  }
  for (const nombre of reservados?.columnas ?? []) {
    const [tabla, columna] = nombre.split(".");
    const encontrada = porNombre.get(tabla ?? "")?.columnas.find((c) => c.nombre === columna);
    if (!encontrada) throw new ErrorDeExportacion(`La columna reservada "${nombre}" no existe en el esquema`);
    encontrada.reservada = true;
    encontrada.reservadaPorElLlamador = true;
  }
  return tablas;
}

function marcarCredenciales(tablas: Tabla[], credenciales: OpcionesComunes["credenciales"]): Tabla[] {
  const porNombre = new Map(tablas.map((t) => [t.nombre, t]));
  for (const nombre of credenciales ?? []) {
    const [tabla, columna] = nombre.split(".");
    const encontrada = porNombre.get(tabla ?? "")?.columnas.find((c) => c.nombre === columna);
    if (!encontrada) throw new ErrorDeExportacion(`La columna de credenciales "${nombre}" no existe en el esquema`);
    encontrada.credencial = true;
  }
  return tablas;
}

type ReglaValidada = {
  nombre: string;
  tabla: string;
  columna: string;
  /** Es de `reglasDeReservadas`: las demás reglas de la tabla no ven su columna. */
  deReservada: boolean;
  regla: ReglaDeColumna;
};

const columnasPorNombre = (tablas: Tabla[]) =>
  new Map<string, readonly [Tabla, Columna]>(
    tablas.flatMap((t) => t.columnas.map((c) => [`${t.nombre}.${c.nombre}`, [t, c]] as const)),
  );

/** Ley 25.326 (T1-479): una regla que no se puede aplicar es un error del llamador, nunca un valor que sale igual. */
function validarReglas(tablas: Tabla[], reglas: OpcionesComunes["reglas"]): ReglaValidada[] {
  const columnas = columnasPorNombre(tablas);
  return Object.entries(reglas ?? {}).map(([nombre, regla]) => {
    const encontrada = columnas.get(nombre);
    if (!encontrada) throw new ErrorDeExportacion(`La columna con regla "${nombre}" no existe en el esquema`);
    const [tabla, columna] = encontrada;
    if (columna.credencial) {
      throw new ErrorDeExportacion(`La columna con regla "${nombre}" es una credencial, que no sale nunca`);
    }
    if (tabla.reservada || columna.reservada) {
      throw new ErrorDeExportacion(`La columna con regla "${nombre}" ya está reservada: no sale ninguna parte`);
    }
    // Ley 25.326 (T1-488): las filas salen ordenadas por el valor original de la clave, y el orden da una pista.
    if (tabla.clave.includes(columna.nombre)) {
      throw new ErrorDeExportacion(
        `La columna con regla "${nombre}" es parte de la clave primaria: las filas salen en el orden de su valor original`,
      );
    }
    if (typeof regla !== "function") throw new ErrorDeExportacion(`La regla de "${nombre}" no es una función`);
    return { nombre, tabla: tabla.nombre, columna: columna.nombre, deReservada: false, regla };
  });
}

/**
 * Ley 25.326, art. 4 (T1-563): una regla de reservadas vale solo sobre una columna que la migración marca `reservado`.
 * Que el llamador la reserve no alcanza, y que además la reserve entera es una contradicción: ante la duda no sale.
 */
function validarReglasDeReservadas(
  tablas: Tabla[],
  { reglasDeReservadas, reglas }: OpcionesDeExportacionCompleta,
  conFiltros: boolean,
): ReglaValidada[] {
  if (reglasDeReservadas && conFiltros) {
    throw new ErrorDeExportacion("`reglasDeReservadas` vale solo en `exportarEsquemaCompleto`");
  }
  const columnas = columnasPorNombre(tablas);
  return Object.entries(reglasDeReservadas ?? {}).map(([nombre, regla]) => {
    const falla = (motivo: string) =>
      new ErrorDeExportacion(`La columna con regla de reservadas "${nombre}" ${motivo}`);
    const encontrada = columnas.get(nombre);
    if (!encontrada) throw falla("no existe en el esquema");
    const [tabla, columna] = encontrada;
    if (columna.credencial) throw falla("es una credencial, que no sale nunca");
    if (tabla.reservada) throw falla("es de una tabla reservada entera: no sale ninguna parte");
    if (!columna.marcada) throw falla("no está marcada `reservado` en su migración: si es común, va en `reglas`");
    if (columna.reservadaPorElLlamador) throw falla("está también en `reservados.columnas`, que la deja afuera entera");
    // Las filas salen ordenadas por el valor original de la clave, y el orden da una pista (T1-488).
    if (tabla.clave.includes(columna.nombre)) {
      throw falla("es parte de la clave primaria: las filas salen en el orden de su valor original");
    }
    if (reglas && Object.hasOwn(reglas, nombre)) throw falla("está también en `reglas`");
    if (typeof regla !== "function") throw new ErrorDeExportacion(`La regla de "${nombre}" no es una función`);
    return { nombre, tabla: tabla.nombre, columna: columna.nombre, deReservada: true, regla };
  });
}

const nada = () => undefined;

/**
 * Ley 25.326 (T1-488): si una regla devolvió una promesa, atiende su rechazo. Sin esto, Node escribe en la consola el
 * error, que puede citar el valor, y termina el proceso. Nunca lanza. De un objeto con `then` que no es una promesa
 * puede fallar leer `then`, llamarlo o, si es asincrónico, la promesa que devuelve.
 */
function atenderRechazo(valor: unknown): void {
  try {
    let promesa = valor;
    if (!isPromise(valor)) {
      const then = (valor as { then?: unknown } | undefined)?.then;
      if (typeof then === "function") promesa = then.call(valor, nada, nada);
    }
    if (isPromise(promesa)) Promise.prototype.then.call(promesa, nada, nada);
  } catch {
    // El error puede citar el valor: no se guarda ni se escribe.
  }
}

/**
 * La fila que sale, con cada columna con regla reemplazada. Cada regla recibe su propia copia de la fila leída, sin las
 * columnas reservadas de las otras reglas (Ley 25.326, art. 4; T1-563). Los errores no llevan el valor ni la causa:
 * terminan en un log o en el motivo de falla de un pedido.
 */
function aplicarReglas(fila: FilaDeTexto, reglas: ReglaValidada[], numero: number): FilaDeTexto {
  if (reglas.length === 0) return fila;
  const reservadas = reglas.filter((r) => r.deReservada).map((r) => r.columna);
  const tratada = { ...fila };
  for (const { nombre, columna, regla } of reglas) {
    const copia = { ...fila };
    for (const reservada of reservadas) if (reservada !== columna) delete copia[reservada];
    let valor: unknown;
    try {
      valor = regla(copia);
    } catch {
      throw new ErrorDeExportacion(`La regla de la columna "${nombre}" falló en la fila ${numero} de la exportación`);
    }
    // Un sustituto suelto no tiene forma en UTF-8: el archivo diría otra cosa que lo que devolvió la regla.
    if (valor !== null && !(typeof valor === "string" && valor.isWellFormed())) {
      atenderRechazo(valor);
      throw new ErrorDeExportacion(
        `La regla de la columna "${nombre}" no devolvió un texto ni null en la fila ${numero} de la exportación`,
      );
    }
    tratada[columna] = valor;
  }
  return tratada;
}

function validarFiltros(tablas: Tabla[], aExportar: Tabla[], filtros: Readonly<Record<string, FiltroDeTabla>>) {
  const existentes = new Set(tablas.map((t) => t.nombre));
  const desconocidas = Object.keys(filtros).filter((t) => !existentes.has(t));
  if (desconocidas.length > 0) {
    throw new ErrorDeExportacion(`Hay filtros para tablas que no existen: ${desconocidas.join(", ")}`);
  }
  const sinFiltro = aExportar.filter((t) => !Object.hasOwn(filtros, t.nombre)).map((t) => t.nombre);
  if (sinFiltro.length > 0) {
    throw new ErrorDeExportacion(
      `Tablas sin filtro de alcance: ${sinFiltro.join(", ")}. Pasá su filtro o usá exportarEsquemaCompleto`,
    );
  }
  for (const [tabla, filtro] of Object.entries(filtros)) {
    for (const paso of filtro.camino ?? []) {
      if (!existentes.has(paso.tabla)) {
        throw new ErrorDeExportacion(`El camino de "${tabla}" pasa por "${paso.tabla}", que no existe en el esquema`);
      }
    }
  }
}

/** Condición WHERE de la tabla `t`: la propia o un EXISTS por el camino de uniones hasta la raíz. */
function condicionDeFiltro(esquema: string, filtro: FiltroDeTabla): RawBuilder<boolean> {
  const camino = filtro.camino ?? [];
  if (camino.length === 0) return filtro.condicion.enAlias("t");
  const uniones = camino.map((paso, i) => {
    const alias = `u${i}`;
    const anterior = i === 0 ? "t" : `u${i - 1}`;
    return {
      tabla: sql`${sql.table(`${esquema}.${paso.tabla}`)} as ${sql.id(alias)}`,
      igualdad: sql`${sql.ref(`${anterior}.${paso.columna}`)} = ${sql.ref(`${alias}.${paso.referencia ?? "id"}`)}`,
    };
  });
  return sql<boolean>`exists (
    select 1 from ${sql.join(uniones.map((u) => u.tabla))}
    where ${sql.join([...uniones.map((u) => u.igualdad), filtro.condicion.enAlias(`u${camino.length - 1}`)], sql` and `)}
  )`;
}

async function exportarTabla(
  trx: Transaction<unknown>,
  {
    esquema,
    tabla,
    columnas,
    reglas,
    filtro,
    formato,
    carpeta,
    tamanoDeLote,
    alLeerLote,
  }: {
    esquema: string;
    tabla: Tabla;
    columnas: string[];
    /** Las de esta tabla; ninguna con `incluirReservados`. */
    reglas: ReglaValidada[];
    filtro: FiltroDeTabla | null;
    formato: FormatoDeExportacion;
    /** La ruta absoluta que devolvió `prepararDestino` (T1-246). */
    carpeta: string;
    tamanoDeLote: number;
    alLeerLote: OpcionesComunes["alLeerLote"];
  },
): Promise<TablaExportada> {
  const archivo = archivoDeTabla(tabla, formato);
  const seleccion = sql.join(columnas.map((c) => sql`${sql.ref(`t.${c}`)}::text as ${sql.id(c)}`));
  // Orden total y estable: la clave primaria, o la fila entera como texto si la tabla no tiene.
  const orden = tabla.clave.length > 0 ? sql.join(tabla.clave.map((c) => sql.ref(`t.${c}`))) : sql`t::text collate "C"`;
  const donde = filtro ? condicionDeFiltro(esquema, filtro) : sql`true`;

  const desde = sql`from ${sql.table(`${esquema}.${tabla.nombre}`)} as t where ${donde} order by ${orden}`;
  // Lo que ocupa cada fila como texto. `float8` llega como número y no se desborda.
  const ocupa = sql.join(
    [sql`0::float8`, ...columnas.map((c) => sql`coalesce(octet_length(${sql.ref(`t.${c}`)}::text), 0)`)],
    sql` + `,
  );

  // En el JSON, el orden de las claves de un objeto: una que es un número va primero.
  const claves = Object.keys(Object.fromEntries(columnas.map((c) => [c, null])));

  const hash = createHash("sha256");
  // Si la apertura falla no hay nada que borrar: con `wx`, el `rm` de abajo solo borra lo que este llamado creó.
  const handle = await crearArchivo(carpeta, archivo);
  let filas = 0;
  try {
    let pendiente = "";
    const volcar = async () => {
      const contenido = Buffer.from(pendiente);
      pendiente = "";
      hash.update(contenido);
      // `writeFile` sigue desde donde quedó y, a diferencia de `write`, insiste hasta escribir todo.
      await handle.writeFile(contenido);
    };
    /** Solo espera cuando hay que escribir: con filas chicas, esperar por cada parte tardaría más que armarlas. */
    const escribir = async (partes: Iterable<string>) => {
      for (const parte of partes) {
        pendiente += parte;
        if (pendiente.length >= CARACTERES_POR_ESCRITURA) await volcar();
      }
    };
    await escribir([formato === "csv" ? `${columnas.map(campoCsv).join(",")}\n` : "["]);

    // T1-644: la foto es una sola y el orden es el mismo, así que los dos cursores recorren las mismas filas.
    await sql`declare crm_exportacion_medida no scroll cursor for select ${ocupa} as bytes ${desde}`.execute(trx);
    await sql`declare crm_exportacion no scroll cursor for select ${seleccion} ${desde}`.execute(trx);
    for (;;) {
      const { rows: medidas } = await sql<{ bytes: number }>`
        fetch forward ${sql.lit(tamanoDeLote)} from crm_exportacion_medida`.execute(trx);
      for (const cantidad of repartir(medidas.map((m) => m.bytes))) {
        const { rows } = await sql<FilaDeTexto>`fetch forward ${sql.lit(cantidad)} from crm_exportacion`.execute(trx);
        if (rows.length !== cantidad) {
          throw new ErrorDeExportacion(`La lectura de "${esquema}.${tabla.nombre}" dio otra cantidad de filas`);
        }
        alLeerLote?.(tabla.nombre, rows.length);
        for (const leida of rows) {
          const fila = aplicarReglas(leida, reglas, filas + 1);
          if (formato === "csv") await escribir(filaCsv(fila, columnas));
          else {
            await escribir([filas === 0 ? "\n" : ",\n"]);
            await escribir(filaJson(fila, claves));
          }
          filas++;
        }
      }
      if (medidas.length < tamanoDeLote) break;
    }
    // Técnico 9.2.6: la entrega no sale incompleta sin avisar. El corte lo decide lo medido, así que se comprueba que al
    // cursor que lee no le quede ninguna fila.
    const { rows: sobrantes } = await sql`fetch forward 1 from crm_exportacion`.execute(trx);
    if (sobrantes.length > 0) {
      throw new ErrorDeExportacion(`La lectura de "${esquema}.${tabla.nombre}" tiene más filas que las medidas`);
    }
    await sql`close crm_exportacion; close crm_exportacion_medida`.execute(trx);
    if (formato === "json") await escribir([filas === 0 ? "]\n" : "\n]\n"]);
    await volcar();
  } catch (error) {
    await handle.close();
    await rm(path.join(carpeta, archivo), { force: true });
    throw error;
  }
  await handle.close();
  return { tabla: tabla.nombre, archivo, filas, huella: hash.digest("hex"), columnas };
}

/** Cuántas filas leer cada vez para no pasar `BYTES_POR_LECTURA` (T1-644); nunca menos de una. */
function* repartir(medidas: readonly number[]): Generator<number> {
  let cantidad = 0;
  let suma = 0;
  for (const bytes of medidas) {
    if (cantidad > 0 && suma + bytes > BYTES_POR_LECTURA) {
      yield cantidad;
      cantidad = 0;
      suma = 0;
    }
    cantidad++;
    suma += bytes;
  }
  if (cantidad > 0) yield cantidad;
}

/** Una fila en CSV, por partes: ningún campo largo se copia entero (T1-644). */
function* filaCsv(fila: FilaDeTexto, columnas: readonly string[]): Generator<string> {
  let separador = "";
  for (const columna of columnas) {
    yield separador;
    separador = ",";
    const valor = fila[columna] ?? null;
    if (valor === null) continue;
    if (valor.length <= CARACTERES_POR_ESCRITURA) yield campoCsv(valor);
    else if (!llevaComillas(valor)) yield* enPartes(valor);
    else {
      yield '"';
      for (const parte of enPartes(valor)) yield duplicarComillas(parte);
      yield '"';
    }
  }
  yield "\n";
}

/** Una fila en JSON, por partes: el mismo texto que da `JSON.stringify` con el objeto entero (T1-644). */
function* filaJson(fila: FilaDeTexto, claves: readonly string[]): Generator<string> {
  let separador = "{";
  for (const clave of claves) {
    yield `${separador}${JSON.stringify(clave)}:`;
    separador = ",";
    const valor = fila[clave] ?? null;
    if (valor === null || valor.length <= CARACTERES_POR_ESCRITURA) yield JSON.stringify(valor);
    else {
      yield '"';
      for (const parte of enPartes(valor)) yield JSON.stringify(parte).slice(1, -1);
      yield '"';
    }
  }
  yield claves.length > 0 ? "}" : "{}";
}

/** El texto en partes de hasta `CARACTERES_POR_ESCRITURA`, sin separar un par sustituto: suelto, no tiene UTF-8. */
function* enPartes(texto: string): Generator<string> {
  for (let desde = 0; desde < texto.length; ) {
    let hasta = Math.min(desde + CARACTERES_POR_ESCRITURA, texto.length);
    const ultimo = texto.charCodeAt(hasta - 1);
    if (hasta < texto.length && ultimo >= 0xd800 && ultimo <= 0xdbff) hasta--;
    yield texto.slice(desde, hasta);
    desde = hasta;
  }
}

/**
 * Campo CSV (RFC 4180): entre comillas si tiene coma, comillas o fin de línea, y siempre el texto vacío, así un campo
 * vacío sin comillas es NULL y `""` es el texto vacío.
 */
function campoCsv(valor: string): string {
  return valor === "" || llevaComillas(valor) ? `"${duplicarComillas(valor)}"` : valor;
}

const llevaComillas = (valor: string) => /[",\r\n]/.test(valor);
const duplicarComillas = (valor: string) => valor.replaceAll('"', '""');

export type ResultadoDeVerificacion = {
  /** `true` solo si se leyeron enteros todos los archivos del manifiesto y coinciden sus huellas. */
  valida: boolean;
  /** Se leyeron enteros y su huella no coincide. */
  alterados: string[];
  /** No están en la carpeta. */
  faltantes: string[];
  /** Están, pero no se pudieron leer enteros: no se sabe si cambiaron. Solo si hay. */
  ilegibles?: string[];
};

/** Lo que la verificación usa del manifiesto. */
type ArchivoConHuella = Pick<TablaExportada, "archivo" | "huella">;

/**
 * Recalcula la huella de cada archivo del manifiesto de `carpeta` y dice cuáles cambiaron, faltan o no se pudieron
 * leer. Técnico 9.2.6 (T1-653): lee por trozos, así que no hay un tamaño máximo, y lo que no se pudo leer nunca se da
 * por bueno. Sin un manifiesto legible no hay qué comparar: lanza `ErrorDeExportacion`, sin citar su contenido.
 */
export async function verificarExportacion(carpeta: string): Promise<ResultadoDeVerificacion> {
  const alterados: string[] = [];
  const faltantes: string[] = [];
  const ilegibles: string[] = [];
  for (const { archivo, huella } of await leerManifiesto(carpeta)) {
    const leida = await huellaDelArchivo(path.join(carpeta, archivo));
    if (leida === "falta") faltantes.push(archivo);
    else if (leida === "ilegible") ilegibles.push(archivo);
    else if (leida.huella !== huella) alterados.push(archivo);
  }
  const valida = alterados.length === 0 && faltantes.length === 0 && ilegibles.length === 0;
  return { valida, alterados, faltantes, ...(ilegibles.length > 0 ? { ilegibles } : {}) };
}

const codigoDe = (error: unknown) => (error as NodeJS.ErrnoException | null)?.code;

/**
 * Los archivos que lista el manifiesto. Los errores no llevan la causa ni lo leído: `JSON.parse` cita el texto, y el
 * paquete puede tener datos reservados.
 */
async function leerManifiesto(carpeta: string): Promise<ArchivoConHuella[]> {
  let texto: string;
  try {
    texto = await readFile(path.join(carpeta, ARCHIVO_DE_MANIFIESTO), "utf8");
  } catch (error) {
    const codigo = codigoDe(error);
    if (codigo === "ENOENT") throw new ErrorDeExportacion(`Falta ${ARCHIVO_DE_MANIFIESTO}`);
    throw new ErrorDeExportacion(`No se pudo leer ${ARCHIVO_DE_MANIFIESTO} (${codigo ?? "error desconocido"})`);
  }
  let tablas: unknown;
  try {
    tablas = (JSON.parse(texto) as Partial<Manifiesto> | null)?.tablas;
  } catch {
    throw new ErrorDeExportacion(`${ARCHIVO_DE_MANIFIESTO} está roto: no es un JSON válido`);
  }
  if (!Array.isArray(tablas)) throw new ErrorDeExportacion(`${ARCHIVO_DE_MANIFIESTO} está roto: no lista las tablas`);
  return tablas.map((tabla: Partial<ArchivoConHuella> | null, i) => {
    const { archivo, huella } = tabla ?? {};
    // Solo archivos de la carpeta: una ruta a otro lado comprobaría algo que no es del paquete.
    if (typeof archivo !== "string" || typeof huella !== "string" || path.basename(archivo) !== archivo) {
      throw new ErrorDeExportacion(
        `${ARCHIVO_DE_MANIFIESTO} está roto: la tabla ${i + 1} no dice su archivo y su huella`,
      );
    }
    return { archivo, huella };
  });
}

/** La huella de un archivo, leído por trozos. Solo falta si no existe al abrirlo; con cualquier otro error, ilegible. */
async function huellaDelArchivo(ruta: string): Promise<{ huella: string } | "falta" | "ilegible"> {
  let handle: FileHandle;
  try {
    handle = await open(ruta, "r");
  } catch (error) {
    return codigoDe(error) === "ENOENT" ? "falta" : "ilegible";
  }
  try {
    const hash = createHash("sha256");
    try {
      const trozo = Buffer.allocUnsafe(BYTES_POR_TROZO);
      for (;;) {
        const { bytesRead } = await handle.read(trozo, 0, trozo.length, null);
        if (bytesRead === 0) break;
        hash.update(trozo.subarray(0, bytesRead));
      }
    } finally {
      await handle.close();
    }
    return { huella: hash.digest("hex") };
  } catch {
    // Un error a mitad de la lectura o al cerrar: lo que se alcanzó a leer no dice nada del archivo.
    return "ilegible";
  }
}
