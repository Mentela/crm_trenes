// Rutas HTTP del módulo de bienes. `apps/api` monta el plugin una sola vez, con sus dependencias armadas en el punto
// de composición (`crearPluginDeBienes({ db, consultasDeRed })`, ADR 0009 §2), y las tareas siguientes solo suman
// rutas acá. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y pasa por `../aplicacion/`, que aplica el
// alcance sobre el recurso (empresa, línea y ramal; contrato 7.2.10.2) y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta, que el OpenAPI de `apps/api` publica.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import {
  type CambiosDeBien,
  type CambiosDeOcupacion,
  type CambiosDeRelevamiento,
  capaDeBienes,
  type DatosDeImportacionDeAnexo,
  type DependenciasDeBienes,
  type EntradaDeBien,
  editarBien,
  editarOcupacion,
  editarRelevamiento,
  type FiltroDeBienes,
  type FiltroDeLaCapa,
  type FiltroDeOcupaciones,
  type FiltroDeRelevamientos,
  importarAnexo,
  leerBien,
  leerOcupacion,
  leerOcupante,
  leerRelevamiento,
  listarBienes,
  listarOcupaciones,
  listarRelevamientos,
  type NuevaOcupacion,
  type NuevoRelevamiento,
  ocupacionDelInmueble,
  registrarBien,
  registrarOcupacion,
  registrarRelevamiento,
  versionesDeBien,
} from "../aplicacion/index.ts";
import {
  bien,
  cambiosDeBien,
  consultaALaFecha,
  erroresDeEscritura,
  erroresDeImportacion,
  erroresDeLectura,
  versionesDeBien as esquemaDeVersiones,
  filtroDeBienes,
  filtroDeLaCapa,
  informeDeImportacion,
  nuevaImportacion,
  nuevoBien,
  paginaDeBienes,
  paginaDeLaCapa,
  parametroId,
} from "./esquemas.ts";
import {
  cambiosDeOcupacion,
  cambiosDeRelevamiento,
  erroresDeEscrituraDelRelevamiento,
  erroresDeLecturaDelOcupante,
  erroresDeLecturaDelRelevamiento,
  ocupacionDelInmueble as esquemaDeOcupacionDelInmueble,
  filtroDeOcupaciones,
  filtroDeRelevamientos,
  identidadDelOcupante,
  nuevaOcupacion,
  nuevoRelevamiento,
  ocupacion,
  paginaDeOcupaciones,
  paginaDeRelevamientos,
  pedidoDeLecturaDelOcupante,
  relevamiento,
} from "./esquemasDeRelevamiento.ts";

/** Puertos que el módulo recibe de las apps: la base, las consultas de la red y, en los tests, el reloj. */
export type DependenciasDelModuloDeBienes = DependenciasDeBienes;

const INVENTARIO = "/bienes/inventario";
const CAPA = "/bienes/capa";
const TAGS_DE_LA_CAPA = ["Bienes · capa geográfica"];
const TAGS = ["Bienes · maestro"];
const IMPORTACIONES = "/bienes/importaciones";
const TAGS_DE_IMPORTACION = ["Bienes · anexos del PBCP"];
const RELEVAMIENTOS = "/bienes/relevamientos";
const TAGS_DE_RELEVAMIENTO = ["Bienes · informe conjunto"];
const OCUPACIONES = "/bienes/ocupaciones";
const TAGS_DE_OCUPACION = ["Bienes · ocupación de los inmuebles"];

export function crearPluginDeBienes(dependencias: DependenciasDelModuloDeBienes): FastifyPluginAsync {
  return async function bienes(app) {
    const leer = { accion: "leer", recurso: "bienes.bien" } as const;
    const escribir = { accion: "escribir", recurso: "bienes.bien" } as const;

    app.get<{ Querystring: FiltroDeBienes }>(
      INVENTARIO,
      {
        config: { permiso: leer },
        schema: {
          summary: "Inventario de bienes que el usuario puede ver, vigente o a una fecha (REQ-BIE-001)",
          description:
            "Con `fecha`, el inventario reconstruido tal como estaba al terminar ese día (hora argentina): la versión " +
            "de cada bien que regía entonces. Filtra por el alcance del usuario en la consulta; paginado por id.",
          tags: TAGS,
          querystring: filtroDeBienes,
          response: { 200: paginaDeBienes, ...erroresDeLectura },
        },
      },
      (request) => listarBienes(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: EntradaDeBien }>(
      INVENTARIO,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Alta de un bien en el maestro (REQ-BIE-001 y REQ-BIE-008)",
          description:
            "Clase (una de las cinco), línea, tipo, descripción y ubicación: ramal y km; un inmueble, ramal y km o " +
            "coordenadas; un vehículo o una máquina vial, solo la línea. La empresa es la del usuario autenticado. Un " +
            "km fuera de los tramos del anexo I se rechaza salvo con el acto de afectación del Concedente.",
          tags: TAGS,
          body: nuevoBien,
          response: { 201: bien, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creado = await registrarBien(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${INVENTARIO}/${creado.id}`).send(creado);
      },
    );

    app.get<{ Params: { id: string }; Querystring: { fecha?: string } }>(
      `${INVENTARIO}/:id`,
      {
        config: { permiso: leer },
        schema: {
          summary: "Un bien: su versión vigente o, con `fecha`, la que regía al terminar ese día",
          tags: TAGS,
          params: parametroId,
          querystring: consultaALaFecha,
          response: { 200: bien, ...erroresDeLectura },
        },
      },
      (request) => leerBien(dependencias, usuarioDe(request), request.params.id, request.query),
    );

    app.get<{ Params: { id: string } }>(
      `${INVENTARIO}/:id/versiones`,
      {
        config: { permiso: leer },
        schema: {
          summary: "Las versiones de un bien, de la primera a la vigente, con su autor y su fecha (REQ-BIE-001)",
          tags: TAGS,
          params: parametroId,
          response: { 200: esquemaDeVersiones, ...erroresDeLectura },
        },
      },
      async (request) => ({ versiones: await versionesDeBien(dependencias, usuarioDe(request), request.params.id) }),
    );

    app.patch<{ Params: { id: string }; Body: CambiosDeBien }>(
      `${INVENTARIO}/:id`,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Cambio de un bien: crea una versión nueva y conserva la anterior (REQ-BIE-001)",
          description:
            "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance, y una ubicación " +
            "nueva vuelve a pasar por el anexo I (REQ-BIE-008). Con una `version` vieja, 409.",
          tags: TAGS,
          params: parametroId,
          body: cambiosDeBien,
          response: { 200: bien, ...erroresDeEscritura },
        },
      },
      (request) => editarBien(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    app.get<{ Querystring: FiltroDeLaCapa }>(
      CAPA,
      {
        config: { permiso: leer },
        schema: {
          summary: "Capa geográfica de bienes: cada bien por ramal y km con el estado de su tramo (REQ-BIE-008)",
          description:
            "Circular 5, consulta 62: el tramo del anexo I en que cae cada bien y su estado según RED a la fecha (en " +
            "operación, sin operación, en traspaso, fuera de la concesión o sin situación registrada). Los bienes sin " +
            "km (por línea o solo por coordenadas) no entran. Filtra por el alcance en la consulta; paginado por id.",
          tags: TAGS_DE_LA_CAPA,
          querystring: filtroDeLaCapa,
          response: { 200: paginaDeLaCapa, ...erroresDeLectura },
        },
      },
      (request) => capaDeBienes(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: DatosDeImportacionDeAnexo }>(
      IMPORTACIONES,
      {
        config: { permiso: escribir },
        schema: {
          summary: "Importación de un anexo 1, 2 o 3 del PBCP como bienes transferidos (REQ-BIE-002)",
          description:
            "Cada fila queda como un bien transferido de la empresa del usuario y de la línea, con su origen (línea, " +
            "anexo, página y fila). Las filas que no se pueden ubicar y las que repiten otra (la misma patente, o el " +
            "mismo nombre y coordenadas) entran marcadas; en Belgrano, las del anexo 3 que nombran un equipo que la " +
            "circular 5, consulta 111, no confirma también (se cargan: rige el anexo III). Importar dos veces el " +
            "mismo archivo no duplica bienes.",
          tags: TAGS_DE_IMPORTACION,
          body: nuevaImportacion,
          response: { 201: informeDeImportacion, ...erroresDeImportacion },
        },
      },
      async (request, reply) =>
        reply.status(201).send(await importarAnexo(dependencias, usuarioDe(request), request.body)),
    );

    // Relevamiento de los bienes transferidos para el informe conjunto (REQ-BIE-003).
    const leerRelevamientos = { accion: "leer", recurso: "bienes.relevamiento" } as const;
    const escribirRelevamientos = { accion: "escribir", recurso: "bienes.relevamiento" } as const;

    app.get<{ Querystring: FiltroDeRelevamientos }>(
      RELEVAMIENTOS,
      {
        config: { permiso: leerRelevamientos },
        schema: {
          summary: "Bienes transferidos con su relevamiento o «no relevada» (REQ-BIE-003)",
          description:
            "El borrador del informe conjunto de la transición (contrato 6.1.1): cada bien transferido vigente que el " +
            "usuario puede ver, con su existencia, estados, contratos y gravámenes, fecha y responsable. Filtra por el " +
            "alcance en la consulta; paginado por id del bien.",
          tags: TAGS_DE_RELEVAMIENTO,
          querystring: filtroDeRelevamientos,
          response: { 200: paginaDeRelevamientos, ...erroresDeLecturaDelRelevamiento },
        },
      },
      (request) => listarRelevamientos(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: NuevoRelevamiento }>(
      RELEVAMIENTOS,
      {
        config: { permiso: escribirRelevamientos },
        schema: {
          summary: "Alta del relevamiento de un bien transferido (REQ-BIE-003)",
          description:
            "Existencia (verificada, faltante o no relevada), estado físico y jurídico, contratos y gravámenes, fecha " +
            "y responsable (contrato 6.1.1, 6.1.4 a 6.1.6). Uno por bien: el segundo es un 409.",
          tags: TAGS_DE_RELEVAMIENTO,
          body: nuevoRelevamiento,
          response: { 201: relevamiento, ...erroresDeEscrituraDelRelevamiento },
        },
      },
      async (request, reply) => {
        const creado = await registrarRelevamiento(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${RELEVAMIENTOS}/${creado.id}`).send(creado);
      },
    );

    app.get<{ Params: { id: string } }>(
      `${RELEVAMIENTOS}/:id`,
      {
        config: { permiso: leerRelevamientos },
        schema: {
          summary: "Un relevamiento (REQ-BIE-003)",
          tags: TAGS_DE_RELEVAMIENTO,
          params: parametroId,
          response: { 200: relevamiento, ...erroresDeLecturaDelRelevamiento },
        },
      },
      (request) => leerRelevamiento(dependencias, usuarioDe(request), request.params.id),
    );

    app.patch<{ Params: { id: string }; Body: CambiosDeRelevamiento }>(
      `${RELEVAMIENTOS}/:id`,
      {
        config: { permiso: escribirRelevamientos },
        schema: {
          summary: "Cambio de un relevamiento (REQ-BIE-003)",
          description: "Con una `version` vieja, 409. La empresa y el bien no cambian.",
          tags: TAGS_DE_RELEVAMIENTO,
          params: parametroId,
          body: cambiosDeRelevamiento,
          response: { 200: relevamiento, ...erroresDeEscrituraDelRelevamiento },
        },
      },
      (request) => editarRelevamiento(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    // Ocupación de los inmuebles (REQ-BIE-004). Ninguna de estas rutas devuelve la identidad del ocupante.
    const leerOcupaciones = { accion: "leer", recurso: "bienes.ocupacion" } as const;
    const escribirOcupaciones = { accion: "escribir", recurso: "bienes.ocupacion" } as const;

    app.get<{ Querystring: FiltroDeOcupaciones }>(
      OCUPACIONES,
      {
        config: { permiso: leerOcupaciones },
        schema: {
          summary: "Ocupaciones de los inmuebles que el usuario puede ver (REQ-BIE-004)",
          description:
            "Filtra por el alcance en la consulta, sobre la ocupación y sobre su inmueble; paginado por id. Sin la " +
            "identidad de los ocupantes.",
          tags: TAGS_DE_OCUPACION,
          querystring: filtroDeOcupaciones,
          response: { 200: paginaDeOcupaciones, ...erroresDeLecturaDelRelevamiento },
        },
      },
      (request) => listarOcupaciones(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: NuevaOcupacion }>(
      OCUPACIONES,
      {
        config: { permiso: escribirOcupaciones },
        schema: {
          summary: "Alta de una ocupación de un inmueble (REQ-BIE-004)",
          description:
            "Contrato 6.1.2: zona (polígono o tramo de ramal y km) y carácter, obligatorios; la identidad del ocupante " +
            "es opcional, se guarda reservada y la respuesta no la incluye.",
          tags: TAGS_DE_OCUPACION,
          body: nuevaOcupacion,
          response: { 201: ocupacion, ...erroresDeEscrituraDelRelevamiento },
        },
      },
      async (request, reply) => {
        const creada = await registrarOcupacion(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${OCUPACIONES}/${creada.id}`).send(creada);
      },
    );

    app.get<{ Params: { id: string } }>(
      `${OCUPACIONES}/:id`,
      {
        config: { permiso: leerOcupaciones },
        schema: {
          summary: "Una ocupación, sin la identidad del ocupante (REQ-BIE-004)",
          tags: TAGS_DE_OCUPACION,
          params: parametroId,
          response: { 200: ocupacion, ...erroresDeLecturaDelRelevamiento },
        },
      },
      (request) => leerOcupacion(dependencias, usuarioDe(request), request.params.id),
    );

    app.patch<{ Params: { id: string }; Body: CambiosDeOcupacion }>(
      `${OCUPACIONES}/:id`,
      {
        config: { permiso: escribirOcupaciones },
        schema: {
          summary: "Cambio de una ocupación (REQ-BIE-004)",
          description:
            "La empresa no cambia nunca; un ramal nuevo en la zona tiene que estar en el alcance. Con una `version` " +
            "vieja, 409. `ocupante` reemplaza la identidad reservada (o la borra con `null`) sin devolverla.",
          tags: TAGS_DE_OCUPACION,
          params: parametroId,
          body: cambiosDeOcupacion,
          response: { 200: ocupacion, ...erroresDeEscrituraDelRelevamiento },
        },
      },
      (request) => editarOcupacion(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    app.get<{ Params: { id: string } }>(
      `${INVENTARIO}/:id/ocupacion`,
      {
        config: { permiso: leerOcupaciones },
        schema: {
          summary: "Estado de ocupación de un inmueble: libre, ocupado o sin relevar (REQ-BIE-004)",
          tags: TAGS_DE_OCUPACION,
          params: parametroId,
          response: { 200: esquemaDeOcupacionDelInmueble, ...erroresDeLecturaDelRelevamiento },
        },
      },
      (request) => ocupacionDelInmueble(dependencias, usuarioDe(request), request.params.id),
    );

    // Lectura auditada de la identidad del ocupante (T1-88; contrato 6.1.2 iii; Ley 25.326): exige el rol
    // `datos_reservados` por nombre (el plugin de identidad responde 403 y audita el uso de la ruta) y el caso de uso
    // vuelve a exigirlo, autoriza la ocupación a través de su bien y audita la lectura con su motivo. Es POST porque
    // cada lectura deja un registro de auditoría y el motivo viaja en el cuerpo, no en la URL ni en los logs.
    app.post<{ Params: { id: string }; Body: { motivo: string } }>(
      `${OCUPACIONES}/:id/ocupante/lecturas`,
      {
        config: { permiso: { rol: "datos_reservados", accion: "leer", recurso: "bienes.ocupante" } },
        schema: {
          summary: "Lectura auditada de la identidad del ocupante (REQ-BIE-004; Ley 25.326)",
          description:
            "Solo con el rol de datos reservados y dentro del alcance de la ocupación (a través de su inmueble). El " +
            "motivo es obligatorio y queda en la auditoría con el usuario y la ocupación, nunca con el valor leído.",
          tags: TAGS_DE_OCUPACION,
          params: parametroId,
          body: pedidoDeLecturaDelOcupante,
          response: { 200: identidadDelOcupante, ...erroresDeLecturaDelOcupante },
        },
      },
      async (request, reply) => {
        const leida = await leerOcupante(dependencias, usuarioDe(request), request.params.id, request.body.motivo);
        // Un dato personal: que ningún intermediario ni el navegador lo guarde.
        return reply.header("cache-control", "no-store").send(leida);
      },
    );
  };
}
