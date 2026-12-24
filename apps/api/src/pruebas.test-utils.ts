// Ayudas de los tests de la API: base efímera migrada como en el arranque y verificador del emisor de prueba
// (tokens firmados en memoria, sin Keycloak). Nunca mocks de la base.
import { readFile } from "node:fs/promises";
import { migrarMonorepo } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearVerificador } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { RAIZ_DEL_MONOREPO } from "./arranque.ts";

export async function baseMigrada(): Promise<BaseDePrueba> {
  const base = await crearBaseDePrueba();
  try {
    await migrarMonorepo(base.pool, RAIZ_DEL_MONOREPO);
  } catch (error) {
    await base.cerrar();
    throw error;
  }
  return base;
}

/** `empresaConcesionaria` como `CONCESION_EMPRESA` en el arranque: sin ella, todo rol reservado se rechaza. */
export async function identidadDePrueba(opciones: { empresaConcesionaria?: string } = {}) {
  const emisor = await crearEmisorDePrueba();
  const verificar = crearVerificador({
    emisor: emisor.emisor,
    audiencia: emisor.audiencia,
    claves: emisor.claves,
    empresaConcesionaria: opciones.empresaConcesionaria,
  });
  return { emisor, verificar };
}

/**
 * Crea la marca de la base (T1-385) como lo hace el despliegue: con el administrador y el SQL de apps/api/README.md,
 * así lo documentado es lo probado. Con `pruebas`, la marca de una base con datos de prueba, legible por crm_app.
 */
export async function marcarBase(base: BaseDePrueba, entorno: "produccion" | "pruebas" = "produccion"): Promise<void> {
  const readme = await readFile(new URL("../README.md", import.meta.url), "utf8");
  const sql = /```sql\r?\n([\s\S]*?)```/.exec(readme)?.[1];
  if (!sql) throw new Error("apps/api/README.md no tiene el SQL de la marca");
  await base.pool.query(sql);
  if (entorno !== "produccion") await base.pool.query("update datos_de_prueba.marca set entorno = $1", [entorno]);
}
