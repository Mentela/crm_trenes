// Emisión y verificación de informes reproducibles (REQ-PLA-009; contrato 24: información incompleta = no
// presentada, 100 UP por día de demora; anexo IV). Un informe se genera desde una plantilla versionada y datos con
// fecha de corte, el PDF queda en el almacén de archivos con bloqueo de objetos (REQ-PLA-008) y la base registra con
// qué se generó. `verificar` lo regenera por el mismo camino y compara huellas: es lo que se muestra ante un sumario.
//
// La plataforma no autoriza: el módulo que emite decide quién puede (con @crm/identidad) y pasa la empresa del
// recurso. Acá cada lectura filtra por esa empresa y un informe de otra responde 404 (contrato 7.2.10.2).
import type { Almacen } from "@crm/archivos";
import type { Kysely, Selectable } from "@crm/db";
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

export type Informes = {
  /**
   * Genera el PDF, lo guarda en el almacén y registra el informe. Emitir otra vez la misma plantilla, versión,
   * corte y datos para la misma empresa devuelve el ya emitido (`nuevo: false`).
   */
  emitir(entrada: {
    empresa: string;
    linea?: string | null;
    plantilla: string;
    /** Sin versión, la última registrada. */
    version?: number;
    corte: Date;
    /** JSON plano: las fechas van como texto ISO 8601. */
    datos: unknown;
  }): Promise<InformeEmitido & { nuevo: boolean }>;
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
    async emitir({ empresa, linea = null, plantilla: idPlantilla, version, corte, datos }) {
      const plantilla = plantillas.obtener(idPlantilla, version);
      const generado = await generarInforme(plantilla, { datos, corte });
      const clave = {
        empresa,
        plantilla: plantilla.id,
        version: plantilla.version,
        corte,
        huellaDatos: generado.huellaDatos,
      };
      const existente = await yaEmitido(clave);
      if (existente) return { ...aInforme(existente), nuevo: false };

      // El archivo se sube antes de registrar y fuera de una transacción (no se llama a S3 con una transacción
      // abierta). Si el registro falla, queda un PDF bloqueado sin fila: ocupa lugar, pero no es un informe.
      const id = nuevoId("inf");
      const archivo = await almacen.subir({
        clave: `informes/${plantilla.id}/v${plantilla.version}/${id}.pdf`,
        tipo: "application/pdf",
        contenido: generado.pdf,
      });
      const insertada = await db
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
        .onConflict((c) =>
          c.columns(["empresa", "plantilla", "version_plantilla", "corte", "huella_datos"]).doNothing(),
        )
        .returningAll()
        .executeTakeFirst();
      if (insertada) return { ...aInforme(insertada), nuevo: true };
      // Otra emisión idéntica ganó la carrera entre la búsqueda y el insert: vale la suya.
      return { ...aInforme((await yaEmitido(clave)) as Fila), nuevo: false };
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
