// Emisión y verificación de informes reproducibles (REQ-PLA-009; contrato 24: información incompleta = no
// presentada, 100 UP por día de demora; anexo IV). Un informe se genera desde una plantilla versionada y datos con
// fecha de corte, el PDF queda en el almacén de archivos con bloqueo de objetos (REQ-PLA-008) y la base registra con
// qué se generó. `verificar` lo regenera por el mismo camino y compara huellas: es lo que se muestra ante un sumario.
//
// La plataforma no autoriza: el módulo que emite decide quién puede (con @crm/identidad) y pasa la empresa del
// recurso. Acá cada lectura filtra por esa empresa y un informe de otra responde 404 (contrato 7.2.10.2).
import type { Almacen } from "@crm/archivos";
import { enTransaccion, type Kysely, type Selectable, type Transaction } from "@crm/db";
import { noEncontrado, nuevoId, type Reloj, relojDelSistema } from "@crm/nucleo";
import { generarInforme } from "./generar.ts";
import type { RegistroDePlantillas } from "./plantillas.ts";
import type { TablasDeInformes } from "./tablas.ts";

export type InformeEmitido = {
  id: string;
  empresa: string;
  linea: string | null;
  plantilla: string;
  version: number;
  corte: Date;
  /** SHA-256 del PDF. */
  huella: string;
  /** SHA-256 del JSON canónico de los datos. */
  huellaDatos: string;
  /** Versión exacta del PDF en el almacén de archivos. */
  archivo: { clave: string; version: string };
  tamano: number;
  emitidoEn: Date;
};

export type Verificacion = {
  /** El PDF guardado, el registrado y el regenerado son el mismo. */
  coincide: boolean;
  huellaRegistrada: string;
  huellaArchivo: string;
  huellaRegenerada: string;
};

/** Lo que identifica y alimenta a un informe: la entrada de `emitir` sin `alRegistrar`. */
export type EntradaDeInforme = {
  empresa: string;
  linea?: string | null;
  plantilla: string;
  /** Sin versión, la última registrada. */
  version?: number;
  corte: Date;
  /** JSON plano: las fechas van como texto ISO 8601. */
  datos: unknown;
};

/**
 * Lo que el llamador hace con el informe recién registrado (auditar la emisión y publicar su evento), dentro de la
 * transacción que lo registra en `informes.emitidos`. La `trx` es de la misma base que la del llamador: el módulo la
 * usa con sus tablas (T1-144 la tipa como `Transaction<TablasDeSucesos>`).
 */
// biome-ignore lint/suspicious/noExplicitAny: la transacción es de la base entera; el llamador la tipa con su esquema.
export type AlRegistrarInforme = (trx: Transaction<any>, informe: InformeEmitido) => Promise<void>;

export type ResultadoDeEmision = InformeEmitido & {
  nuevo: boolean;
  /** Con `alRegistrar`: el informe se registró y `alRegistrar` corrió en la misma transacción (o ya estaba emitido). */
  registradoEnTransaccion?: true;
};

export type Informes = {
  /**
   * Genera el PDF, lo guarda en el almacén y registra el informe. Emitir otra vez la misma plantilla, versión,
   * corte y datos para la misma empresa devuelve el ya emitido (`nuevo: false`).
   *
   * Emisión en la transacción del llamador (T1-143; contrato fijado por modulos/sucesos en T1-144, su SPEC.md
   * «Emisión transaccional de informes»; ADR 0012 §1 por analogía): con `alRegistrar`, el PDF se anota y se sube antes y fuera
   * de la transacción, y después, solo si el informe es nuevo, el insert en `informes.emitidos` y `alRegistrar(trx,
   * informe)` van en una misma transacción. Si `alRegistrar` falla, no queda informe (el PDF subido queda anotado sin usar) y
   * el error se propaga tal cual. Una emisión repetida, incluida la que pierde la carrera con otra idéntica, devuelve
   * `nuevo: false` sin llamar a `alRegistrar`. Con `alRegistrar`, el resultado trae `registradoEnTransaccion: true`.
   */
  emitir(entrada: EntradaDeInforme & { alRegistrar?: AlRegistrarInforme }): Promise<ResultadoDeEmision>;
  obtener(referencia: { empresa: string; id: string }): Promise<InformeEmitido>;
  /** Regenera el informe con su plantilla, versión, datos y corte y compara con lo registrado y lo guardado. */
  verificar(referencia: { empresa: string; id: string }): Promise<Verificacion>;
};

type Fila = Selectable<TablasDeInformes["informes.emitidos"]>;

const aInforme = (fila: Fila): InformeEmitido => ({
  id: fila.id,
  empresa: fila.empresa,
  linea: fila.linea,
  plantilla: fila.plantilla,
  version: fila.version_plantilla,
  corte: fila.corte,
  huella: fila.huella,
  huellaDatos: fila.huella_datos,
  archivo: { clave: fila.archivo_clave, version: fila.archivo_version },
  tamano: fila.tamano,
  emitidoEn: fila.emitido_en,
});

export function crearInformes<Esquema>(dependencias: {
  db: Kysely<Esquema>;
  almacen: Almacen;
  plantillas: RegistroDePlantillas;
  reloj?: Reloj;
}): Informes {
  const db = dependencias.db as unknown as Kysely<TablasDeInformes>;
  const { almacen, plantillas, reloj = relojDelSistema } = dependencias;

  const buscar = (empresa: string, id: string) =>
    db
      .selectFrom("informes.emitidos")
      .selectAll()
      .where("empresa", "=", empresa)
      .where("id", "=", id)
      .executeTakeFirst();

  const yaEmitido = (clave: {
    empresa: string;
    plantilla: string;
    version: number;
    corte: Date;
    huellaDatos: string;
  }) =>
    db
      .selectFrom("informes.emitidos")
      .selectAll()
      .where("empresa", "=", clave.empresa)
      .where("plantilla", "=", clave.plantilla)
      .where("version_plantilla", "=", clave.version)
      .where("corte", "=", clave.corte)
      .where("huella_datos", "=", clave.huellaDatos)
      .executeTakeFirst();

  async function obtenerFila(empresa: string, id: string): Promise<Fila> {
    const fila = await buscar(empresa, id);
    if (!fila) throw noEncontrado("Informe", id);
    return fila;
  }

  return {
    async emitir({ empresa, linea = null, plantilla: idPlantilla, version, corte, datos, alRegistrar }) {
      const plantilla = plantillas.obtener(idPlantilla, version);
      const generado = await generarInforme(plantilla, { datos, corte });
      const clave = {
        empresa,
        plantilla: plantilla.id,
        version: plantilla.version,
        corte,
        huellaDatos: generado.huellaDatos,
      };
      // Solo quien pasó `alRegistrar` recibe la marca: es la respuesta a lo que pidió (contrato de T1-144, punto 5).
      const resultado = (fila: Fila, nuevo: boolean): ResultadoDeEmision =>
        alRegistrar ? { ...aInforme(fila), nuevo, registradoEnTransaccion: true } : { ...aInforme(fila), nuevo };
      const existente = await yaEmitido(clave);
      if (existente) return resultado(existente, false);

      // El archivo se sube antes de registrar y fuera de una transacción (no se llama a S3 con una transacción
      // abierta). El almacén no deja borrar (ADR 0002): por eso la clave se anota y se confirma antes, sin auditar, para que
      // quede aunque la auditoría esté ocupada (T1-666; REQ-PLA-003). Si el registro o `alRegistrar` fallan, el PDF no es
      // un informe, y lo nombra su fila en `informes.subidas_de_pdf`. Un reintento sube otro, con otro id: cómo encontrar
      // los que no se usaron, y cuál vale en su lugar, está en db/migraciones/0004-subidas-de-pdf.sql.
      const id = nuevoId("inf");
      const claveDelPdf = `informes/${plantilla.id}/v${plantilla.version}/${id}.pdf`;
      await db
        .insertInto("informes.subidas_de_pdf")
        .values({
          id,
          empresa,
          linea,
          plantilla: plantilla.id,
          version_plantilla: plantilla.version,
          corte,
          documento: generado.documento,
          clave: claveDelPdf,
          huella: generado.huella,
          tamano: generado.pdf.length,
          anotada_en: reloj.ahora(),
        })
        .execute();
      const archivo = await almacen.subir({
        clave: claveDelPdf,
        tipo: "application/pdf",
        contenido: generado.pdf,
      });
      // El registro y lo que el llamador hace con él (auditar, publicar en el outbox) confirman juntos o no queda
      // nada (arquitectura: toda escritura en una transacción que audita y publica).
      const insertada = await enTransaccion(db, async (trx) => {
        const fila = await trx
          .insertInto("informes.emitidos")
          .values({
            id,
            empresa,
            linea,
            plantilla: plantilla.id,
            version_plantilla: plantilla.version,
            corte,
            datos: generado.datos,
            huella_datos: generado.huellaDatos,
            archivo_clave: archivo.clave,
            archivo_version: archivo.version,
            huella: generado.huella,
            tamano: archivo.tamano,
            emitido_en: reloj.ahora(),
          })
          // Con otra emisión idéntica en curso, este insert espera el índice único: si la otra confirma, no inserta;
          // si se deshace (su `alRegistrar` falló), inserta y esta es la nueva.
          .onConflict((c) =>
            c.columns(["empresa", "plantilla", "version_plantilla", "corte", "huella_datos"]).doNothing(),
          )
          .returningAll()
          .executeTakeFirst();
        if (fila) await alRegistrar?.(trx, aInforme(fila));
        return fila;
      });
      if (insertada) return resultado(insertada, true);
      // Otra emisión idéntica ganó la carrera entre la búsqueda y el insert: vale la suya, sin llamar a `alRegistrar`.
      return resultado((await yaEmitido(clave)) as Fila, false);
    },

    async obtener({ empresa, id }) {
      return aInforme(await obtenerFila(empresa, id));
    },

    async verificar({ empresa, id }) {
      const fila = await obtenerFila(empresa, id);
      const plantilla = plantillas.obtener(fila.plantilla, fila.version_plantilla);
      const regenerado = await generarInforme(plantilla, { datos: JSON.parse(fila.datos), corte: fila.corte });
      // `leer` ya verifica que el contenido guardado coincide con la huella que registró el almacén al subirlo.
      const archivo = await almacen.leer({ clave: fila.archivo_clave, version: fila.archivo_version });
      return {
        coincide: archivo.huella === fila.huella && regenerado.huella === fila.huella,
        huellaRegistrada: fila.huella,
        huellaArchivo: archivo.huella,
        huellaRegenerada: regenerado.huella,
      };
    },
  };
}
