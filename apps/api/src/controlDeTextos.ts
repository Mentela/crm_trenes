// Los textos que la base no admite (U+0000 o un surrogate sin pareja) responden 422 en todas las rutas (T1-520;
// REQ-PLA-003; contrato 24.3.3: los registros se conservan como se recibieron). La regla es de `@crm/nucleo`; acá se
// monta una sola vez, para toda ruta que se registre después, sea de un módulo o de la API.
//
// Dónde corre: al final de la `preValidation` de cada ruta. Después de la identidad (401 y 403), de los topes y de la
// lectura del cuerpo (413 y 429) y de la `preValidation` propia de la ruta, donde un módulo puede comprobar un permiso
// (el alta de tráfico); antes de validar la forma (400) y del modo degradado del STC (503).
//
// Recorre lo que declara el esquema de cada entrada. Un esquema que no sabe recorrer impide arrancar, nombrando la ruta:
// en medio de un pedido sería un 500.
import { camposNoAdmitidos, revisarEsquemaDeTextos, textoNoAdmitido } from "@crm/nucleo";
import type { FastifyInstance, FastifyRequest, RouteOptions } from "fastify";
import { exigirConsultaEnUtf8 } from "./entradasEnUtf8.ts";

/** Las tres entradas de un pedido, con el nombre que les da el esquema de la ruta. */
const ENTRADAS = [
  { esquema: "params", nombre: "la dirección" },
  { esquema: "querystring", nombre: "la consulta" },
  { esquema: "body", nombre: "el cuerpo" },
] as const;

type Esquemas = Partial<Record<(typeof ENTRADAS)[number]["esquema"], unknown>>;

/** ¿La ruta declara alguna entrada? Es la que puede responder 422 `texto-no-admitido` (openapi.ts). */
export const recibeEntradas = (esquema: unknown) =>
  ENTRADAS.some((entrada) => (esquema as Esquemas | undefined)?.[entrada.esquema] !== undefined);

/** Un archivo sin envolver en JSON (los bytes o el flujo): no es un objeto con campos y no se recorre. */
const esBinario = (cuerpo: unknown) =>
  ArrayBuffer.isView(cuerpo) || typeof (cuerpo as { pipe?: unknown } | null | undefined)?.pipe === "function";

async function exigirTextosAdmitidos(request: FastifyRequest): Promise<void> {
  const { params, query, body, routeOptions } = request;
  const esquemas = (routeOptions.schema ?? {}) as Esquemas;
  // Primero, que la consulta se haya podido leer (T1-523): si no, sus textos no son los que llegaron.
  if (esquemas.querystring !== undefined) exigirConsultaEnUtf8(request);
  const errores = [
    ...camposNoAdmitidos(params, esquemas.params),
    ...camposNoAdmitidos(query, esquemas.querystring),
    ...(esBinario(body) ? [] : camposNoAdmitidos(body, esquemas.body)),
  ];
  if (errores.length > 0) throw textoNoAdmitido(errores);
}

/** Falla si el control no puede cubrir la ruta: un esquema que no sabe recorrer, o un gancho que lo sacó. */
function revisar(ruta: RouteOptions): void {
  const nombre = `${[ruta.method].flat().join(", ")} ${ruta.url}`;
  if (![ruta.preValidation].flat().includes(exigirTextosAdmitidos)) {
    throw new Error(
      `La ruta ${nombre} se quedó sin el control de textos: un gancho onRoute reemplazó su preValidation`,
    );
  }
  for (const entrada of ENTRADAS) {
    try {
      revisarEsquemaDeTextos((ruta.schema as Esquemas | undefined)?.[entrada.esquema]);
    } catch (error) {
      throw new Error(`La ruta ${nombre} no se puede montar, por ${entrada.nombre}. ${(error as Error).message}`, {
        cause: error,
      });
    }
  }
}

/** Va antes de registrar cualquier ruta: su gancho `onRoute` solo ve las que se registran después. */
export function instalarControlDeTextos(app: FastifyInstance): void {
  const rutas: RouteOptions[] = [];
  app.addHook("onRoute", (ruta) => {
    rutas.push(ruta);
    ruta.preValidation = [...[ruta.preValidation ?? []].flat(), exigirTextosAdmitidos];
  });
  // Con todas las rutas cargadas y sus esquemas como los va a usar Fastify, y antes de atender el primer pedido.
  app.addHook("onReady", async () => {
    for (const ruta of rutas) revisar(ruta);
  });
}
