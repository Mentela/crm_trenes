// Ayudas de los tests de la API: base efímera migrada como en el arranque y verificador del emisor de prueba
// (tokens firmados en memoria, sin Keycloak). Nunca mocks de la base.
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
