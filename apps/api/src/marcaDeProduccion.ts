// En producción la API arranca solo sobre una base marcada como de producción (T1-385): una base con datos de prueba
// tiene accidentes ficticios en la auditoría que leen la CNRT y la AC (técnico 9.1.4, REQ-PLA-003), y sin la marca el
// comando que los carga no distingue una base de producción sin migrar de una local.
//
// La marca es la tabla que define apps/datos-de-prueba/src/base.ts. La consulta se escribe acá porque ningún proceso
// depende de ese paquete (lo prohíbe su paquete.test.ts). Se lee con la credencial de la aplicación (crm_app).
//
// A diferencia de la configuración del STC (ADR 0019), que se corrige desde la propia API y por eso no impide arrancar,
// la marca es del despliegue: sin ella no se arranca.
import type { crearPool } from "@crm/db";

const COMO_SE_CREA =
  "La crea el administrador de la base antes de la primera migración, y da a crm_app los permisos para leerla " +
  "(USAGE del esquema datos_de_prueba y SELECT de la tabla): el SQL está en apps/api/README.md.";

/** La base no está marcada como de producción, o no se pudo saber: la API de producción no arranca. */
export class BaseSinMarcaDeProduccion extends Error {
  constructor(motivo: string) {
    super(`La API no arranca en producción: ${motivo}`);
    this.name = "BaseSinMarcaDeProduccion";
  }
}

/** La base es de producción y la API no arrancó en modo producción: no arranca, y no migra. */
export class BaseDeProduccionFueraDeProduccion extends Error {
  constructor() {
    super(
      "La API no arranca: la base está marcada como entorno=produccion y NODE_ENV no es production. No se migró ni se " +
        "escribió nada. Si es el despliegue de producción, poné NODE_ENV=production; si no, revisá DATABASE_URL.",
    );
    this.name = "BaseDeProduccionFueraDeProduccion";
  }
}

/** Fuera de producción, la marca está y crm_app no la puede leer: podría ser la de producción. No arranca ni migra. */
export class MarcaIlegibleFueraDeProduccion extends Error {
  constructor() {
    super(
      "La API no arranca: crm_app no tiene permiso para leer la marca datos_de_prueba.marca, y la base podría ser la de " +
        "producción. No se migró ni se escribió nada. Revisá primero DATABASE_URL. Faltan permisos (USAGE del esquema " +
        "datos_de_prueba y SELECT de la tabla). Si es una base con datos de prueba, repetí la carga con la misma semilla " +
        "(apps/datos-de-prueba/README.md): se los da a crm_app. Si la marca es de otro dueño, los da él: " +
        "`grant usage on schema datos_de_prueba to crm_app` y `grant select on table datos_de_prueba.marca to crm_app`. " +
        "Si es el despliegue de producción, además poné NODE_ENV=production.",
    );
    this.name = "MarcaIlegibleFueraDeProduccion";
  }
}

/**
 * Fuera de producción: lanza `BaseDeProduccionFueraDeProduccion` si la marca dice `produccion`. Con NODE_ENV ausente o
 * mal escrito, la API migraría la base de producción y atendería con la configuración de desarrollo. Solo lee.
 *
 * Sin la marca, o vacía, sigue. Si está y crm_app no la puede leer, lanza `MarcaIlegibleFueraDeProduccion` (T1-403):
 * la carga de datos de prueba da los permisos (T1-402), así que una marca ilegible puede ser la de producción creada
 * sin ellos.
 */
export async function rechazarBaseDeProduccion(pool: Pick<ReturnType<typeof crearPool>, "query">): Promise<void> {
  let rows: { entorno: string }[];
  try {
    ({ rows } = await pool.query<{ entorno: string }>("select entorno from datos_de_prueba.marca"));
  } catch (error) {
    const { code } = error as { code?: string };
    // undefined_table e invalid_schema_name: no hay marca.
    if (code === "42P01" || code === "3F000") return;
    // insufficient_privilege
    if (code === "42501") throw new MarcaIlegibleFueraDeProduccion();
    throw error;
  }
  if (rows.some((f) => f.entorno === "produccion")) throw new BaseDeProduccionFueraDeProduccion();
}

/** Lanza `BaseSinMarcaDeProduccion` si la marca no está, no dice `produccion` o no se puede leer. Solo lee. */
export async function exigirMarcaDeProduccion(pool: Pick<ReturnType<typeof crearPool>, "query">): Promise<void> {
  let rows: { entorno: string }[];
  try {
    ({ rows } = await pool.query<{ entorno: string }>("select entorno from datos_de_prueba.marca"));
  } catch (error) {
    // Con try y no con `.catch`: una URL mal formada hace que `pool.query` lance antes de devolver la promesa.
    throw new BaseSinMarcaDeProduccion(motivoDeLectura(error as { code?: string; message?: string }));
  }
  const [marca, ...otras] = rows;
  if (!marca) throw new BaseSinMarcaDeProduccion(`la marca datos_de_prueba.marca está vacía. ${COMO_SE_CREA}`);
  if (marca.entorno !== "produccion" || otras.length) {
    throw new BaseSinMarcaDeProduccion(
      `la base está marcada como entorno=${rows.map((f) => f.entorno).join(", ")}, no como entorno=produccion. ` +
        "No cambies la marca de una base con datos de prueba: revisá DATABASE_URL o usá otra base.",
    );
  }
}

/** Sin el error original como `cause`: iría entero al log, con lo que traiga de la conexión. */
function motivoDeLectura({ code, message }: { code?: string; message?: string }): string {
  // undefined_table e invalid_schema_name
  if (code === "42P01" || code === "3F000") {
    return (
      "la base no tiene la marca datos_de_prueba.marca. Antes de crearla, revisá DATABASE_URL y que la base sea la de " +
      `producción: podría tener datos de prueba. ${COMO_SE_CREA}`
    );
  }
  // insufficient_privilege
  if (code === "42501") {
    // Una base cargada con datos de prueba antes de T1-402 tiene la marca sin permisos para crm_app: el caso peligroso.
    return (
      "crm_app no tiene permiso para leer la marca datos_de_prueba.marca. Puede ser una base con datos de prueba: " +
      "revisá primero DATABASE_URL y, como administrador, el valor de entorno. Si dice pruebas, no cambies la marca " +
      "ni le des permisos: usá otra base. Si dice produccion, dale a crm_app USAGE del esquema datos_de_prueba y SELECT de la tabla: " +
      "el SQL está en apps/api/README.md."
    );
  }
  return `no se pudo leer la marca datos_de_prueba.marca (${code ?? message}). Revisá la conexión a la base (DATABASE_URL).`;
}
