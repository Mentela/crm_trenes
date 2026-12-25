// Rutas HTTP del módulo de bienes. `apps/api` monta el plugin una sola vez, con sus dependencias armadas en el punto
// de composición (`crearPluginDeBienes({ db, consultasDeRed })`, ADR 0009 §2), y las tareas siguientes solo suman
// rutas acá. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y pasa por `../aplicacion/`, que aplica el
// alcance sobre el recurso (empresa, línea y ramal; contrato 7.2.10.2) y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta, que el OpenAPI de `apps/api` publica.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import {
  adjuntarActaDeConstatacion,
  agregarFotos,
  type CambiosDeBien,
  type CambiosDeOcupacion,
  type CambiosDeReclamo,
  type CambiosDeRelevamiento,
  CargaDeFotosIncompleta,
  capaDeBienes,
  cargarActaDelInventarioInicial,
  cerrarInformeConjunto,
  comunicarHuellaDeLaConstatacion,
  confirmarConstatacion,
  congelarInventarioInicial,
  type DatosDeImportacionDeAnexo,
  type DependenciasDeBienes,
  documentoDelInformeConjunto,
  type EntradaDeBien,
  editarBien,
  editarOcupacion,
  editarReclamo,
  editarRelevamiento,
  type FiltroDeBienes,
  type FiltroDeInformes,
  type FiltroDeInventariosIniciales,
  type FiltroDeLaCapa,
  type FiltroDeObservaciones,
  type FiltroDeOcupaciones,
  type FiltroDeReclamos,
  type FiltroDeRelevamientos,
  importarAnexo,
  leerBien,
  leerInformeConjunto,
  leerInventarioInicial,
  leerObservacion,
  leerOcupacion,
  leerOcupante,
  leerReclamo,
  leerRelevamiento,
  lineaDeBaseDelBien,
  listarBienes,
  listarInformesConjuntos,
  listarInventariosIniciales,
  listarObservaciones,
  listarOcupaciones,
  listarReclamos,
  listarRelevamientos,
  type NuevaOcupacion,
  type NuevoReclamo,
  type NuevoRelevamiento,
  ocupacionDelInmueble,
  type PedidoDeActa,
  type PedidoDeCierre,
  type PedidoDeComunicacion,
  type PedidoDeComunicacionDeLaConstatacion,
  type PedidoDeCongelamiento,
  type PedidoDeConstatacion,
  rechazarCambioDeLaConstatacion,
  registrarBien,
  registrarComunicacionDeLaHuella,
  registrarObservacion,
  registrarOcupacion,
  registrarReclamo,
  registrarRelevamiento,
  tamanoMaximoDe,
  verificarConstatacion,
  verificarInventarioInicial,
  versionesDeBien,
} from "../aplicacion/index.ts";
import { registrarRutasDelCierreDeFotos } from "./cierreDeFotos.ts";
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
  cambiosDeReclamo,
  consultaDeLineaDeBase,
  erroresDeEscrituraDeReclamos,
  erroresDeLaCargaDelActa,
  erroresDeLaComunicacion,
  erroresDeLaComunicacionDeLaConstatacion,
  erroresDeLaConfirmacion,
  erroresDeLaConstatacion,
  erroresDeLecturaDelInventario,
  erroresDeLecturaDeReclamos,
  erroresDelCambioDeLaConstatacion,
  erroresDelCongelamiento,
  actaDelInventario as esquemaDeActa,
  comunicacionDeLaHuella as esquemaDeComunicacion,
  comunicacionDeLaConstatacion as esquemaDeComunicacionDeLaConstatacion,
  lineaDeBaseDelBien as esquemaDeLineaDeBase,
  filtroDeInventarios,
  filtroDeReclamos,
  inventarioInicial,
  nuevoReclamo,
  paginaDeInventarios,
  paginaDeReclamos,
  pedidoDeActa,
  pedidoDeComunicacion,
  pedidoDeCongelamiento,
  pedidoDeConstatacion,
  reclamo,
  verificacionDeLaConstatacion,
  verificacionDelInventario,
} from "./esquemasDeLineaDeBase.ts";
import {
  documentoDelInforme,
  erroresDeEscrituraDeObservaciones,
  erroresDeLecturaDelInforme,
  erroresDeLecturaDeObservaciones,
  erroresDelCierre,
  erroresDelDocumento,
  filtroDeInformes,
  filtroDeObservaciones,
  fotosNuevas,
  informeConjunto,
  nuevaObservacion,
  observacion,
  paginaDeInformes,
  paginaDeObservaciones,
  pedidoDeCierre,
  pedidoDeDocumento,
} from "./esquemasDelInforme.ts";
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
import {
  conReintento,
  erroresDeCargaDeFotos,
  type FotoEnCuerpo,
  fotoDesdeElCuerpo,
  limiteDelCuerpoConFotos,
  type ObservacionEnCuerpo,
  type PdfsEnCuerpo,
  pdfDesdeElCuerpo,
} from "./fotos.ts";
import { registrarRutasDelCongelamiento } from "./pedidosDeCongelamiento.ts";

/**
 * Puertos que el módulo recibe de las apps: la base, las consultas de la red, el almacén de las fotos con su tamaño
 * máximo (T1-135) y, en los tests, el reloj.
 */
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
const OBSERVACIONES = "/bienes/observaciones";
const TAGS_DE_OBSERVACION = ["Bienes · observaciones y discrepancias"];
const INFORMES = "/bienes/informes-conjuntos";
const INVENTARIOS_INICIALES = "/bienes/inventarios-iniciales";
const RECLAMOS = "/bienes/reclamos";
const TAGS_DE_LINEA_DE_BASE = ["Bienes · inventario inicial y línea de base"];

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

    // Observaciones y discrepancias (REQ-BIE-005; contrato 6.1.3, 6.1.5 y 6.3.5): hasta el cierre del informe inicial.
    const leerObservaciones = { accion: "leer", recurso: "bienes.observacion" } as const;
    const escribirObservaciones = { accion: "escribir", recurso: "bienes.observacion" } as const;

    app.get<{ Querystring: FiltroDeObservaciones }>(
      OBSERVACIONES,
      {
        config: { permiso: leerObservaciones },
        schema: {
          summary: "Observaciones del estado de los bienes que el usuario puede ver (REQ-BIE-005)",
          description: "Filtradas por el alcance en la consulta (a través del bien) y por `bienId`, `linea` y `ramal`.",
          tags: TAGS_DE_OBSERVACION,
          querystring: filtroDeObservaciones,
          response: { 200: paginaDeObservaciones, ...erroresDeLecturaDeObservaciones },
        },
      },
      (request) => listarObservaciones(dependencias, usuarioDe(request), request.query),
    );

    // T1-135: las fotos viajan en base64 dentro del JSON; el cuerpo admite un archivo del tamaño máximo.
    const limiteDeLasFotos = limiteDelCuerpoConFotos(tamanoMaximoDe(dependencias));

    app.post<{ Body: ObservacionEnCuerpo }>(
      OBSERVACIONES,
      {
        bodyLimit: limiteDeLasFotos,
        config: { permiso: escribirObservaciones },
        schema: {
          summary: "Observación del estado de un bien transferido (REQ-BIE-005)",
          description:
            "Texto, el dato del anexo que contradice, si pide la desafectación y fotos con su archivo (JPEG o PNG en " +
            "base64), autor y hora de captura (contrato 6.1.3 y 6.1.5). Cada foto se guarda en el almacén con bloqueo " +
            "de objetos y su huella SHA-256 la calcula el servidor (T1-135). El bien queda «en discrepancia». Cerrado " +
            "el informe inicial de la línea, 422 (contrato 6.3.5). Hay un tope de observaciones por bien (T1-204).",
          tags: TAGS_DE_OBSERVACION,
          body: nuevaObservacion,
          response: { 201: observacion, ...erroresDeEscrituraDeObservaciones, ...erroresDeCargaDeFotos },
        },
      },
      async (request, reply) => {
        const { fotos, ...resto } = request.body;
        let creada: Awaited<ReturnType<typeof registrarObservacion>>;
        try {
          creada = await registrarObservacion(dependencias, usuarioDe(request), {
            ...resto,
            ...(fotos ? { fotos: fotos.map(fotoDesdeElCuerpo) } : {}),
          });
        } catch (error) {
          // La observación quedó registrada aunque sus fotos no: el error lleva dónde está, para sumarlas ahí.
          if (error instanceof CargaDeFotosIncompleta)
            reply.header("location", `${OBSERVACIONES}/${error.observacionId}`);
          conReintento(reply, error);
          throw error;
        }
        return reply.status(201).header("location", `${OBSERVACIONES}/${creada.id}`).send(creada);
      },
    );

    app.get<{ Params: { id: string } }>(
      `${OBSERVACIONES}/:id`,
      {
        config: { permiso: leerObservaciones },
        schema: {
          summary: "Una observación (REQ-BIE-005)",
          tags: TAGS_DE_OBSERVACION,
          params: parametroId,
          response: { 200: observacion, ...erroresDeLecturaDeObservaciones },
        },
      },
      (request) => leerObservacion(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<{ Params: { id: string }; Body: { fotos: FotoEnCuerpo[] } }>(
      `${OBSERVACIONES}/:id/fotos`,
      {
        bodyLimit: limiteDeLasFotos,
        config: { permiso: escribirObservaciones },
        schema: {
          summary: "Suma fotos a una observación (REQ-BIE-005)",
          description:
            "La observación no se edita: solo se le suman fotos, sin repetir una foto, hasta el cierre del informe " +
            "inicial de la línea (contrato 6.3.5). Cada foto se guarda en el almacén con bloqueo de objetos y su " +
            "huella SHA-256 la calcula el servidor (T1-135). Reenviar una foto cuya carga quedó pendiente reusa su " +
            "intención y vuelve a subirla a la misma clave (T1-204).",
          tags: TAGS_DE_OBSERVACION,
          params: parametroId,
          body: fotosNuevas,
          response: { 200: observacion, ...erroresDeEscrituraDeObservaciones, ...erroresDeCargaDeFotos },
        },
      },
      async (request, reply) => {
        try {
          return await agregarFotos(dependencias, usuarioDe(request), request.params.id, {
            fotos: request.body.fotos.map(fotoDesdeElCuerpo),
          });
        } catch (error) {
          conReintento(reply, error);
          throw error;
        }
      },
    );

    // T1-398: el cierre manual de las fotos perdidas, que pide una persona y confirma otra (REQ-BIE-005).
    registrarRutasDelCierreDeFotos(app, dependencias);

    // Cierre del informe conjunto (REQ-BIE-003; contrato 6.1). Cerrarlo y generar su documento leen la identidad de
    // los ocupantes por T1-88: exigen el rol `datos_reservados` por nombre (el plugin de identidad responde 403 y
    // audita el uso) y el caso de uso lo vuelve a exigir. Los dos son POST: dejan registros de auditoría y el motivo
    // viaja en el cuerpo.
    const leerInformes = { accion: "leer", recurso: "bienes.informe-conjunto" } as const;

    app.get<{ Querystring: FiltroDeInformes }>(
      INFORMES,
      {
        config: { permiso: leerInformes },
        schema: {
          summary: "Informes conjuntos cerrados que el usuario puede ver (REQ-BIE-003)",
          description: "Sin su contenido; filtrados por el alcance (empresa y línea) en la consulta.",
          tags: TAGS_DE_RELEVAMIENTO,
          querystring: filtroDeInformes,
          response: { 200: paginaDeInformes, ...erroresDeLecturaDelInforme },
        },
      },
      (request) => listarInformesConjuntos(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: PedidoDeCierre }>(
      INFORMES,
      {
        config: { permiso: { rol: "datos_reservados", accion: "escribir", recurso: "bienes.informe-conjunto" } },
        schema: {
          summary: "Cierra el informe conjunto de una línea ante el Concedente (REQ-BIE-003)",
          description:
            "Cada bien transferido de la línea con su existencia, estados, contratos y gravámenes, sus observaciones " +
            "(«en discrepancia», contrato 6.1.5) y sus ocupaciones con la identidad de los ocupantes, leída y " +
            "auditada por T1-88. No se cierra con bienes «no relevados». Uno por línea. Cerrado, se acaba la " +
            "oportunidad de observar el estado de los bienes (contrato 6.3.5).",
          tags: TAGS_DE_RELEVAMIENTO,
          body: pedidoDeCierre,
          response: { 201: documentoDelInforme, ...erroresDelCierre },
        },
      },
      async (request, reply) => {
        const cerrado = await cerrarInformeConjunto(dependencias, usuarioDe(request), request.body);
        // Lleva datos personales: que ningún intermediario ni el navegador lo guarde.
        return reply
          .status(201)
          .header("location", `${INFORMES}/${cerrado.id}`)
          .header("cache-control", "no-store")
          .send(cerrado);
      },
    );

    app.get<{ Params: { id: string } }>(
      `${INFORMES}/:id`,
      {
        config: { permiso: leerInformes },
        schema: {
          summary: "Un informe conjunto cerrado, sin la identidad de los ocupantes (REQ-BIE-003)",
          tags: TAGS_DE_RELEVAMIENTO,
          params: parametroId,
          response: { 200: informeConjunto, ...erroresDeLecturaDelInforme },
        },
      },
      (request) => leerInformeConjunto(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<{ Params: { id: string }; Body: { motivo: string } }>(
      `${INFORMES}/:id/documento`,
      {
        config: { permiso: { rol: "datos_reservados", accion: "leer", recurso: "bienes.informe-conjunto" } },
        schema: {
          summary: "Documento del informe cerrado para el Concedente, con la identidad de los ocupantes (REQ-BIE-003)",
          description:
            "Vuelve a leer la identidad de los ocupantes por T1-88: rol de datos reservados, motivo y auditoría por " +
            "ocupación.",
          tags: TAGS_DE_RELEVAMIENTO,
          params: parametroId,
          body: pedidoDeDocumento,
          response: { 200: documentoDelInforme, ...erroresDelDocumento },
        },
      },
      async (request, reply) => {
        const documento = await documentoDelInformeConjunto(
          dependencias,
          usuarioDe(request),
          request.params.id,
          request.body.motivo,
        );
        return reply.header("cache-control", "no-store").send(documento);
      },
    );
    // Inventario inicial del Acta de TdP (REQ-BIE-006; contrato 5.4.2) y línea de base de los dos primeros
    // años con los reclamos de la AC (REQ-BIE-007; contrato 9.6.7). La verificación es POST: deja su resultado en la
    // auditoría.
    const leerInventarios = { accion: "leer", recurso: "bienes.inventario-inicial" } as const;
    const escribirInventarios = { accion: "escribir", recurso: "bienes.inventario-inicial" } as const;

    app.get<{ Querystring: FiltroDeInventariosIniciales }>(
      INVENTARIOS_INICIALES,
      {
        config: { permiso: leerInventarios },
        schema: {
          summary: "Inventarios iniciales congelados que el usuario puede ver (REQ-BIE-006)",
          description: "Sin su contenido; filtrados por el alcance (empresa y línea) en la consulta.",
          tags: TAGS_DE_LINEA_DE_BASE,
          querystring: filtroDeInventarios,
          response: { 200: paginaDeInventarios, ...erroresDeLecturaDelInventario },
        },
      },
      (request) => listarInventariosIniciales(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: PedidoDeCongelamiento }>(
      INVENTARIOS_INICIALES,
      {
        config: { permiso: escribirInventarios },
        schema: {
          summary: "Congela el inventario inicial de una línea para el Acta de TdP (REQ-BIE-006)",
          description:
            "Cada bien transferido de la línea con su versión del maestro y su estado, su relevamiento, sus " +
            "observaciones («en discrepancia») y sus ocupaciones, con la huella SHA-256 del contenido: la respuesta " +
            "la da para imprimirla en el acta antes de que las partes la firmen fuera del sistema (ADR 0017; contrato " +
            "5.4.2). Se encadena en la auditoría. Sale del informe conjunto cerrado. Uno por línea; no cambia: los " +
            "cambios posteriores son versiones nuevas del inventario vivo. En un solo paso, sin otra persona: sigue " +
            "hasta T1-478. Para la toma de posesión, `/bienes/pedidos-de-congelamiento`. Si la línea tenía un pedido " +
            "abierto, queda sin efecto.",
          tags: TAGS_DE_LINEA_DE_BASE,
          body: pedidoDeCongelamiento,
          response: { 201: inventarioInicial, ...erroresDelCongelamiento },
        },
      },
      async (request, reply) => {
        const congelado = await congelarInventarioInicial(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${INVENTARIOS_INICIALES}/${congelado.id}`).send(congelado);
      },
    );

    app.get<{ Params: { id: string } }>(
      `${INVENTARIOS_INICIALES}/:id`,
      {
        config: { permiso: leerInventarios },
        schema: {
          summary:
            "Un inventario inicial congelado, con su contenido, su acta y la comunicación de su huella (REQ-BIE-006)",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          response: { 200: inventarioInicial, ...erroresDeLecturaDelInventario },
        },
      },
      (request) => leerInventarioInicial(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<{ Params: { id: string } }>(
      `${INVENTARIOS_INICIALES}/:id/verificacion`,
      {
        config: { permiso: leerInventarios },
        schema: {
          summary: "Verifica el inventario inicial contra su huella, el almacén y la auditoría (REQ-BIE-006)",
          description:
            "Recalcula la huella del contenido, lee el PDF del acta y las constancias de envío del almacén (que " +
            "verifica su SHA-256), mira que cada uno tenga una sola versión, la registrada (si se borró y se volvió a " +
            "subir, no coincide; si el almacén no deja ver el historial, queda `sinVerificar`), y los compara con los registros encadenados en la auditoría (ADR 0017, D). Dice qué " +
            "comprobó y contra qué, sin la clave ni la versión del almacén (van en la auditoría); quién firmó lo verifica una persona mirando el PDF.",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          response: { 200: verificacionDelInventario, ...erroresDeLecturaDelInventario },
        },
      },
      (request) => verificarInventarioInicial(dependencias, usuarioDe(request), request.params.id, request.log),
    );

    // T1-167 (ADR 0017, A + D): el acta firmada fuera del sistema y la comunicación fehaciente de la huella. Los PDF
    // viajan en base64 dentro del JSON, como las fotos: el cuerpo admite un archivo del tamaño máximo.
    const limiteDelPdf = limiteDelCuerpoConFotos(tamanoMaximoDe(dependencias));

    app.post<{ Params: { id: string }; Body: PdfsEnCuerpo<PedidoDeActa, "archivo"> }>(
      `${INVENTARIOS_INICIALES}/:id/acta`,
      {
        config: { permiso: escribirInventarios },
        bodyLimit: limiteDelPdf,
        schema: {
          summary: "Carga el PDF del acta firmada fuera del sistema y quién firmó según el acta (REQ-BIE-006)",
          description:
            "ADR 0017 (A): el PDF del acta firmada (con la huella del contenido impresa) va al almacén con su SHA-256, " +
            "y se registra la constancia de quién firmó según el acta de cada parte (concesionario, Concedente y " +
            "BCyL), con quién la cargó y cuándo. El sistema no afirma que alguien firmó: lo verifica una persona " +
            "mirando el PDF. La carga se encadena en la auditoría (D). Una sola por inventario; no se edita ni se borra.",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          body: pedidoDeActa,
          response: { 201: esquemaDeActa, ...erroresDeLaCargaDelActa },
        },
      },
      async (request, reply) => {
        const { archivo, ...resto } = request.body;
        const acta = await cargarActaDelInventarioInicial(dependencias, usuarioDe(request), request.params.id, {
          ...resto,
          archivo: pdfDesdeElCuerpo(archivo),
        });
        return reply.status(201).header("location", `${INVENTARIOS_INICIALES}/${request.params.id}`).send(acta);
      },
    );

    app.post<{ Params: { id: string }; Body: PdfsEnCuerpo<PedidoDeComunicacion, "constanciaDeEnvio"> }>(
      `${INVENTARIOS_INICIALES}/:id/comunicaciones`,
      {
        config: { permiso: escribirInventarios },
        bodyLimit: limiteDelPdf,
        schema: {
          summary: "Registra la comunicación fehaciente de la huella del inventario y la del acta (REQ-BIE-006)",
          description:
            "Contrato 34.3 y ADR 0017 (D): medio (carta documento, nota con cargo o correo electrónico), destinatarios " +
            "(CNRT, Concedente, BCyL), fecha de envío y la constancia de envío o recepción en PDF, que va al almacén " +
            "con su huella. Se encadena en la auditoría con la huella del contenido y la del PDF del acta.",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          body: pedidoDeComunicacion,
          response: { 201: esquemaDeComunicacion, ...erroresDeLaComunicacion },
        },
      },
      async (request, reply) => {
        const { constanciaDeEnvio, ...resto } = request.body;
        const comunicacion = await registrarComunicacionDeLaHuella(
          dependencias,
          usuarioDe(request),
          request.params.id,
          { ...resto, constanciaDeEnvio: pdfDesdeElCuerpo(constanciaDeEnvio) },
        );
        return reply.status(201).header("location", `${INVENTARIOS_INICIALES}/${request.params.id}`).send(comunicacion);
      },
    );

    // T1-476: lo pide congelar una persona y lo confirma otra. La ruta de un solo paso, arriba, sigue hasta T1-478.
    registrarRutasDelCongelamiento(app, dependencias);

    app.get<{ Params: { id: string }; Querystring: { fecha?: string } }>(
      `${INVENTARIO}/:id/linea-de-base`,
      {
        config: { permiso: leer },
        schema: {
          summary: "Estado inicial y estado a una fecha de un bien, con el deterioro respecto del inicio (REQ-BIE-007)",
          description:
            "El estado del bien en el inventario inicial congelado y el de la versión que regía al terminar la fecha " +
            "(por omisión, hoy). Solo un estado peor es «deterioro respecto del inicio» (contrato 9.6.7).",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          querystring: consultaDeLineaDeBase,
          response: { 200: esquemaDeLineaDeBase, ...erroresDeLectura },
        },
      },
      (request) => lineaDeBaseDelBien(dependencias, usuarioDe(request), request.params.id, request.query),
    );

    const leerReclamos = { accion: "leer", recurso: "bienes.reclamo" } as const;
    const escribirReclamos = { accion: "escribir", recurso: "bienes.reclamo" } as const;

    app.get<{ Querystring: FiltroDeReclamos }>(
      RECLAMOS,
      {
        config: { permiso: leerReclamos },
        schema: {
          summary: "Reclamos de la AC que el usuario puede ver, con su calificación (REQ-BIE-007)",
          description: "Filtrados por el alcance en la consulta y por `bienId`, `linea` y `ramal`; paginados por id.",
          tags: TAGS_DE_LINEA_DE_BASE,
          querystring: filtroDeReclamos,
          response: { 200: paginaDeReclamos, ...erroresDeLecturaDeReclamos },
        },
      },
      (request) => listarReclamos(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: NuevoReclamo }>(
      RECLAMOS,
      {
        config: { permiso: escribirReclamos },
        schema: {
          summary: "Alta de un reclamo de la AC sobre un bien (REQ-BIE-007)",
          description:
            "Dentro de los 2 años desde la TdP, sobre un bien sin deterioro respecto del inventario inicial, queda " +
            "«no sancionable» con la cita del contrato 9.6.7 solo con el acta de constatación de la AC adjunta con su " +
            "huella y confirmada por otra persona (`…/constatacion` y `…/constatacion/confirmacion`); hasta entonces " +
            "queda «pendiente de constatación» (`pendiente_de_constatacion`), aunque traiga `estadoConstatado`.",
          tags: TAGS_DE_LINEA_DE_BASE,
          body: nuevoReclamo,
          response: { 201: reclamo, ...erroresDeEscrituraDeReclamos },
        },
      },
      async (request, reply) => {
        const creado = await registrarReclamo(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${RECLAMOS}/${creado.id}`).send(creado);
      },
    );

    app.get<{ Params: { id: string } }>(
      `${RECLAMOS}/:id`,
      {
        config: { permiso: leerReclamos },
        schema: {
          summary: "Un reclamo de la AC con su calificación (REQ-BIE-007)",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          response: { 200: reclamo, ...erroresDeLecturaDeReclamos },
        },
      },
      (request) => leerReclamo(dependencias, usuarioDe(request), request.params.id),
    );

    app.patch<{ Params: { id: string }; Body: CambiosDeReclamo }>(
      `${RECLAMOS}/:id`,
      {
        config: { permiso: escribirReclamos },
        schema: {
          summary: "Cambio de un reclamo de la AC (REQ-BIE-007)",
          description:
            "La empresa no cambia nunca; otro bien mueve el reclamo a su línea y su ramal, que tienen que estar en el " +
            "alcance. Con una `version` vieja, 409.",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          body: cambiosDeReclamo,
          response: { 200: reclamo, ...erroresDeEscrituraDeReclamos },
        },
      },
      (request) => editarReclamo(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    // T1-175 (ADR 0017, A + D): el acta de constatación de la AC en el reclamo, la confirmación de otra persona, la
    // comunicación fehaciente de su huella y la verificación. Los PDF viajan en base64 dentro del JSON, como el acta del
    // inventario: el cuerpo admite un archivo del tamaño máximo.
    const CONSTATACION = `${RECLAMOS}/:id/constatacion`;

    app.post<{ Params: { id: string }; Body: PdfsEnCuerpo<PedidoDeConstatacion, "archivo"> }>(
      CONSTATACION,
      {
        config: { permiso: escribirReclamos },
        bodyLimit: limiteDelPdf,
        schema: {
          summary:
            "Adjunta el acta de constatación de la AC al reclamo, con el estado que figura en ella (REQ-BIE-007)",
          description:
            "ADR 0017 (A): el PDF del acta (o el acuse) de constatación va al almacén con su SHA-256, en el mismo paso " +
            "que el estado constatado que figura en ella y la constancia de quién constató según el acta (nombre, " +
            "cargo y fecha), con quién la cargó y cuándo. La huella no se repite entre reclamos (409). Se encadena en " +
            "la auditoría (D). Una sola por reclamo; no se edita ni se borra. El reclamo sigue «pendiente de " +
            "constatación» hasta que lo confirme otra persona.",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          body: pedidoDeConstatacion,
          response: { 201: reclamo, ...erroresDeLaConstatacion },
        },
      },
      async (request, reply) => {
        const { archivo, ...resto } = request.body;
        try {
          const adjunta = await adjuntarActaDeConstatacion(dependencias, usuarioDe(request), request.params.id, {
            ...resto,
            archivo: pdfDesdeElCuerpo(archivo),
          });
          return reply.status(201).header("location", `${RECLAMOS}/${request.params.id}`).send(adjunta);
        } catch (error) {
          conReintento(reply, error);
          throw error;
        }
      },
    );

    for (const metodo of ["PATCH", "DELETE"] as const) {
      app.route<{ Params: { id: string } }>({
        method: metodo,
        url: CONSTATACION,
        config: { permiso: escribirReclamos },
        schema: {
          summary: "El acta de constatación no se cambia ni se borra (REQ-BIE-007)",
          description: "Contrato 9.6.7: siempre 422 `reclamo-inmutable`; para corregirla se carga otro reclamo.",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          response: { ...erroresDelCambioDeLaConstatacion },
        },
        handler: (request) => rechazarCambioDeLaConstatacion(dependencias, usuarioDe(request), request.params.id),
      });
    }

    app.post<{ Params: { id: string } }>(
      `${CONSTATACION}/confirmacion`,
      {
        config: { permiso: escribirReclamos },
        schema: {
          summary: "Confirma el escudo del 9.6.7 una persona distinta de quien cargó el acta (REQ-BIE-007)",
          description:
            "Separación de funciones: si confirma quien cargó el acta de constatación, 403 y no cambia nada. Con la " +
            "confirmación, el reclamo dentro de los 2 años sin deterioro queda «no sancionable» con la cita del 9.6.7. " +
            "Se encadena en la auditoría.",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          response: { 201: reclamo, ...erroresDeLaConfirmacion },
        },
      },
      async (request, reply) => {
        const confirmado = await confirmarConstatacion(dependencias, usuarioDe(request), request.params.id);
        return reply.status(201).header("location", `${RECLAMOS}/${request.params.id}`).send(confirmado);
      },
    );

    app.post<{
      Params: { id: string };
      Body: PdfsEnCuerpo<PedidoDeComunicacionDeLaConstatacion, "constanciaDeEnvio">;
    }>(
      `${CONSTATACION}/comunicaciones`,
      {
        config: { permiso: escribirReclamos },
        bodyLimit: limiteDelPdf,
        schema: {
          summary: "Registra la comunicación fehaciente de la huella del acta de constatación (REQ-BIE-007)",
          description:
            "Contrato 34.3 y ADR 0017 (D): medio, destinatarios (CNRT, Concedente, BCyL), fecha de envío y la " +
            "constancia de envío o recepción en PDF, que va al almacén con su huella. Se encadena en la auditoría con " +
            "la huella del acta.",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          body: pedidoDeComunicacion,
          response: { 201: esquemaDeComunicacionDeLaConstatacion, ...erroresDeLaComunicacionDeLaConstatacion },
        },
      },
      async (request, reply) => {
        const { constanciaDeEnvio, ...resto } = request.body;
        try {
          const comunicacion = await comunicarHuellaDeLaConstatacion(
            dependencias,
            usuarioDe(request),
            request.params.id,
            { ...resto, constanciaDeEnvio: pdfDesdeElCuerpo(constanciaDeEnvio) },
          );
          return reply.status(201).header("location", `${RECLAMOS}/${request.params.id}`).send(comunicacion);
        } catch (error) {
          conReintento(reply, error);
          throw error;
        }
      },
    );

    app.post<{ Params: { id: string } }>(
      `${RECLAMOS}/:id/verificacion`,
      {
        config: { permiso: leerReclamos },
        schema: {
          summary: "Verifica el acta de constatación del reclamo contra el almacén y la auditoría (REQ-BIE-007)",
          description:
            "Lee el PDF del acta y las constancias de envío del almacén (que verifica su SHA-256) y compara el acta, la " +
            "confirmación y cada comunicación con los registros encadenados en la auditoría (ADR 0017, D). Dice qué " +
            "comprobó y contra qué, sin la clave ni la versión del almacén (van en la auditoría); quién constató lo verifica una persona mirando el PDF.",
          tags: TAGS_DE_LINEA_DE_BASE,
          params: parametroId,
          response: { 200: verificacionDeLaConstatacion, ...erroresDeLecturaDeReclamos },
        },
      },
      (request) => verificarConstatacion(dependencias, usuarioDe(request), request.params.id),
    );
  };
}
