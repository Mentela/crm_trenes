// Ayudas de los tests de la API: base efímera migrada como en el arranque y verificador del emisor de prueba
// (tokens firmados en memoria, sin Keycloak). Nunca mocks de la base.
import { readFile } from "node:fs/promises";
import { migrarMonorepo } from "@crm/db";
import { type BaseDePrueba, crearBaseDePrueba } from "@crm/db/pruebas";
import { crearVerificador, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import type { LightMyRequestResponse } from "fastify";
import { expect } from "vitest";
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

/** El pedido de congelar el inventario inicial de bienes y su confirmación (T1-476). */
export const PEDIDOS_DE_CONGELAMIENTO = "/bienes/pedidos-de-congelamiento";

export type ActaDeUnaLinea = { linea: string; fechaDelActa: string; referenciaDelActa: string };

/**
 * Congela el inventario inicial de bienes de una línea por sus rutas, como en la toma de posesión: una persona lo pide y
 * otra lo confirma (contrato 5.4.2 y 9.6.7; T1-481). Exige que el pedido solo no congele y que los dos pasos anden;
 * devuelve el id del inventario congelado. La línea tiene que tener su informe conjunto cerrado.
 */
export async function congelarBienesEntreDos(
  publicar: (quien: Usuario, url: string, cuerpo?: object) => Promise<LightMyRequestResponse>,
  { linea, fechaDelActa, referenciaDelActa }: ActaDeUnaLinea,
  [pide, confirma]: readonly [Usuario, Usuario],
): Promise<string> {
  const acta = { linea, fechaDelActa, referenciaDelActa };
  const pedido = await publicar(pide, PEDIDOS_DE_CONGELAMIENTO, acta);
  expect(pedido.statusCode, `pedir congelar ${linea}: ${pedido.body}`).toBe(201);
  expect(pedido.json()).toMatchObject({ ...acta, estado: "abierto", inventarioId: null });

  const confirmacion = await publicar(confirma, `${PEDIDOS_DE_CONGELAMIENTO}/${pedido.json().id}/confirmacion`);
  expect(confirmacion.statusCode, `confirmar el congelamiento de ${linea}: ${confirmacion.body}`).toBe(200);
  expect(confirmacion.json()).toMatchObject({ ...acta, estado: "confirmado", inventarioId: expect.any(String) });
  return confirmacion.json().inventarioId;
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
