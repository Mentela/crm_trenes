// Rutas de la revisión de los sucesos registrados antes de cargar la red (T1-442; REQ-RED-001). Las monta
// `crearPluginDeSucesos`. Las dos declaran el permiso de escritura (ADR 0004): la vista previa es para quien puede corregir.
// El alcance sobre la línea y sobre cada suceso lo aplica el caso de uso (contrato 7.2.10.2).
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  type CorreccionDeUbicaciones,
  corregirUbicaciones,
  type DependenciasDeSucesos,
  revisarUbicaciones,
} from "../aplicacion/index.ts";
import {
  correccionDeUbicaciones,
  erroresDeLaCorreccion,
  erroresDeLaRevision,
  filtroDeLaRevision,
  paginaDeLaRevision,
  ubicacionesCorregidas,
} from "./esquemasDeRevisionDeUbicaciones.ts";

const REVISION = "/sucesos/revision-de-ubicaciones";
const TAGS = ["Sucesos"];

export function rutasDeRevisionDeUbicaciones(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const escribir = { accion: "escribir", recurso: "sucesos.suceso" } as const;

  app.get<{ Querystring: { linea: string; despuesDe?: string; limite?: number } }>(
    REVISION,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Qué sucesos marcados fuera de la concesión caen hoy adentro (REQ-RED-001)",
        description:
          "La vista previa para revisar los sucesos registrados antes de cargar la red de la línea. Vuelve a ubicar cada " +
          "uno a la fecha del suceso y muestra los que cambiarían, con el valor de ahora, el propuesto y en qué documentos " +
          "presentados figura, de los que el usuario puede ver y sin los estados de situación. No cambia nada: se corrige con el POST. Exige escritura sobre toda la línea.",
        tags: TAGS,
        querystring: filtroDeLaRevision,
        response: { 200: paginaDeLaRevision, ...erroresDeLaRevision },
      },
    },
    (request) => revisarUbicaciones(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: CorreccionDeUbicaciones }>(
    REVISION,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Corrige los sucesos que se vieron en la vista previa, con un motivo (REQ-RED-001)",
        description:
          "Cada suceso va con la versión y el tramo que mostró la vista previa. Se corrigen todos o ninguno: si uno " +
          "cambió, 409. Repetir el pedido es 409 y no cambia nada. No cambia ningún otro dato del suceso, no recalcula " +
          "plazos ni toca lo ya presentado. Cada corrección queda en `correcciones_de_ubicacion` con la marca y el tramo " +
          "anteriores, los nuevos, la versión y la hora: sale en el expediente también sin los datos reservados, y el " +
          "motivo, solo con ellos. Publica `sucesos.suceso-actualizado` por cada uno.",
        tags: TAGS,
        body: correccionDeUbicaciones,
        response: { 200: ubicacionesCorregidas, ...erroresDeLaCorreccion },
      },
    },
    (request) => corregirUbicaciones(dependencias, usuarioDe(request), request.body),
  );
}
