// Ruta de la lectura auditada de los datos reservados del suceso (T1-87; REQ-SUC-007 y REQ-SUC-024; Ley 25.326). La
// monta `crearPluginDeSucesos`. Exige el rol `datos_reservados` por nombre (ADR 0004: el plugin de identidad responde
// 403 y audita el uso de la ruta) y el caso de uso lo vuelve a exigir, carga el suceso, aplica su alcance (contrato
// 7.2.10.2) y audita la lectura con su motivo. Es POST porque cada lectura deja un registro de auditoría y el motivo
// viaja en el cuerpo, no en la URL ni en los logs.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import { type DependenciasDeSucesos, leerDatosReservados } from "../aplicacion/index.ts";
import { parametroId } from "./esquemas.ts";
import { datosReservados, erroresDeLecturaReservada, pedidoDeLectura } from "./esquemasDeDatosReservados.ts";

export function rutasDeDatosReservados(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  app.post<{ Params: { id: string }; Body: { motivo: string } }>(
    "/sucesos/:id/datos-reservados/lecturas",
    {
      config: { permiso: { rol: "datos_reservados", accion: "leer", recurso: "sucesos.datos-reservados" } },
      schema: {
        summary: "Lectura auditada de testigos, víctimas, lesiones, la denuncia, el /03, los pedidos y los descargos",
        description:
          "Solo con el rol de datos reservados y dentro del alcance del suceso (REQ-SUC-007 y REQ-SUC-024; Ley " +
          "25.326). El motivo es obligatorio: queda guardado con el usuario y no se puede cambiar. La auditoría registra " +
          "quién leyó, el suceso y los nombres de los campos leídos, nunca sus valores. La respuesta va con " +
          "`cache-control: no-store`.",
        tags: ["Sucesos · datos reservados"],
        params: parametroId,
        body: pedidoDeLectura,
        response: { 200: datosReservados, ...erroresDeLecturaReservada },
      },
    },
    async (request, reply) => {
      const leidos = await leerDatosReservados(
        dependencias,
        usuarioDe(request),
        request.params.id,
        request.body.motivo,
      );
      // Datos personales: que ningún intermediario ni el navegador los guarde.
      return reply.header("cache-control", "no-store").send(leidos);
    },
  );
}
