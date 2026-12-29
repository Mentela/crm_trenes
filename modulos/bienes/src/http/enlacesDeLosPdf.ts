// Los PDF del inventario inicial y del reclamo hacia afuera (T1-381; REQ-BIE-006 y REQ-BIE-007; contrato 5.4.2 y 9.6.7):
// las respuestas llevan la huella y el tamaño de cada uno, sin dónde está guardado (Ley 25.326, art. 9), y el documento se
// baja con un enlace firmado de corta duración. Ninguna pantalla usa la clave ni la versión, así que no las ve ningún rol.
import { usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import {
  type ActaDelInventario,
  type ArchivoGuardadoDelActa,
  type DependenciasDeBienes,
  enlaceAlPdfDelInventario,
  enlaceAlPdfDelReclamo,
  type InventarioInicial,
  type Reclamo,
  SEGUNDOS_DEL_ENLACE,
} from "../aplicacion/index.ts";
import { parametroId } from "./esquemas.ts";
import {
  enlaceAlPdf,
  erroresDeLecturaDelInventario,
  erroresDeLecturaDeReclamos,
  erroresDelEnlace,
  parametrosDeLaComunicacion,
} from "./esquemasDeLineaDeBase.ts";

// ---------------------------------------------------------------------------------------------------------------------
// Lo que se responde: cada PDF sin su lugar en el almacén

const publico = ({ huella, tamano }: ArchivoGuardadoDelActa) => ({ huella, tamano });

export const actaPublica = (acta: ActaDelInventario) => ({ ...acta, archivo: publico(acta.archivo) });

export const comunicacionPublica = <C extends { constanciaDeEnvio: ArchivoGuardadoDelActa }>(comunicacion: C) => ({
  ...comunicacion,
  constanciaDeEnvio: publico(comunicacion.constanciaDeEnvio),
});

export const inventarioPublico = (inventario: InventarioInicial) => ({
  ...inventario,
  acta: inventario.acta && actaPublica(inventario.acta),
  comunicaciones: inventario.comunicaciones.map(comunicacionPublica),
});

export const reclamoPublico = (reclamo: Reclamo) => ({
  ...reclamo,
  constatacion: reclamo.constatacion && {
    ...reclamo.constatacion,
    archivo: publico(reclamo.constatacion.archivo),
    comunicaciones: reclamo.constatacion.comunicaciones.map(comunicacionPublica),
  },
});

// ---------------------------------------------------------------------------------------------------------------------
// Las rutas de los enlaces

const DESCRIPCION =
  `Un enlace firmado que vale ${SEGUNDOS_DEL_ENLACE / 60} minutos, solo para el concesionario dueño del registro y la ` +
  "CNRT: el PDF nombra a quienes firmaron y puede mostrar su documento (Ley 25.326). Cada pedido queda en la auditoría, con quién lo hizo y qué documento. La URL es la del almacén y nombra el " +
  "objeto que abre: no se guarda ni se comparte.";

export function registrarRutasDeLosEnlaces(
  app: FastifyInstance,
  deps: DependenciasDeBienes,
  { inventarios, reclamos, tags }: { inventarios: string; reclamos: string; tags: string[] },
): void {
  const registros = [
    {
      permiso: { accion: "leer", recurso: "bienes.inventario-inicial" },
      enlace: enlaceAlPdfDelInventario,
      errores: { ...erroresDeLecturaDelInventario, ...erroresDelEnlace },
      delActa: `${inventarios}/:id/acta/pdf`,
      queActa: "Enlace al PDF del acta firmada del inventario inicial (REQ-BIE-006)",
      deLaComunicacion: `${inventarios}/:id/comunicaciones/:comunicacionId/pdf`,
      queComunicacion: "Enlace a la constancia de envío de la huella del inventario (REQ-BIE-006)",
    },
    {
      permiso: { accion: "leer", recurso: "bienes.reclamo" },
      enlace: enlaceAlPdfDelReclamo,
      errores: { ...erroresDeLecturaDeReclamos, ...erroresDelEnlace },
      delActa: `${reclamos}/:id/constatacion/pdf`,
      queActa: "Enlace al PDF del acta de constatación del reclamo (REQ-BIE-007)",
      deLaComunicacion: `${reclamos}/:id/constatacion/comunicaciones/:comunicacionId/pdf`,
      queComunicacion: "Enlace a la constancia de envío de la huella del acta de constatación (REQ-BIE-007)",
    },
  ] as const;
  for (const { permiso, enlace, errores, delActa, queActa, deLaComunicacion, queComunicacion } of registros) {
    const comun = { description: DESCRIPCION, tags, response: { 200: enlaceAlPdf, ...errores } };
    app.get<{ Params: { id: string } }>(
      delActa,
      { config: { permiso }, schema: { summary: queActa, params: parametroId, ...comun } },
      async (request, reply) => {
        // El enlace abre el PDF a quien lo tenga: que no lo guarde ningún intermediario ni el navegador.
        reply.header("cache-control", "no-store");
        return enlace(deps, usuarioDe(request), request.params.id);
      },
    );
    app.get<{ Params: { id: string; comunicacionId: string } }>(
      deLaComunicacion,
      { config: { permiso }, schema: { summary: queComunicacion, params: parametrosDeLaComunicacion, ...comun } },
      async (request, reply) => {
        reply.header("cache-control", "no-store");
        return enlace(deps, usuarioDe(request), request.params.id, request.params.comunicacionId);
      },
    );
  }
}
