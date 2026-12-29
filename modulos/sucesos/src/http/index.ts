// Rutas HTTP del módulo de sucesos. `apps/api` monta el plugin una sola vez, con sus dependencias armadas en el punto
// de composición (`crearPluginDeSucesos({ db, concesion, consultasDeRed, almacen })`, con el puerto de red ferroviaria
// de ADR 0009 §2 y el almacén de evidencias de @crm/archivos), y las tareas siguientes solo suman rutas acá. Toda ruta declara `config.permiso`
// (ADR 0004: solo mira el rol) y pasa por `../aplicacion/`, que aplica el alcance sobre el recurso (empresa, línea y
// ramal; contrato 7.2.10.2) y es la única que escribe.
import { usuarioDe } from "@crm/identidad";
// Solo tipos: suma `summary`, `description` y `tags` al esquema de la ruta, que el OpenAPI de `apps/api` publica.
import type {} from "@fastify/swagger";
import type { FastifyPluginAsync } from "fastify";
import {
  type AltaPorVerificar,
  buscarAltaPropia,
  type CambiosDeCapacitacion,
  type CambiosDePersonal,
  type CambiosDeSimulacro,
  type CambiosDeSuceso,
  comunicarVersion,
  type DatosDeSuceso,
  type DependenciasDeSucesos,
  editarCapacitacion,
  editarPersonal,
  editarSimulacro,
  editarSuceso,
  exportarCapacitaciones,
  type FiltroDeCambios,
  type FiltroDeCapacitaciones,
  type FiltroDePersonal,
  type FiltroDeSimulacros,
  type FiltroDeSucesos,
  type FiltroDeVersiones,
  informarSuceso,
  leerCapacitacion,
  leerSimulacro,
  leerSuceso,
  leerVersion,
  listarCambiosSignificativos,
  listarCapacitaciones,
  listarPersonal,
  listarSimulacros,
  listarSinCapacitacion,
  listarSucesos,
  listarVersiones,
  type NuevaVersion,
  registrarCambioSignificativo,
  registrarCapacitacion,
  registrarCoordinacion,
  registrarPersonal,
  registrarSimulacro,
  registrarSuceso,
  registrarVersion,
  situacionDelPlan,
  subidaFallida,
} from "../aplicacion/index.ts";
import {
  type Comunicacion,
  type Coordinacion,
  capacitacionesEnCsv,
  type DatosDeCambio,
  type DatosDeCapacitacion,
  type DatosDePersonal,
  type DatosDeSimulacro,
} from "../dominio/planDeRespuesta.ts";
import { rutasDeAvisos, rutasDeEmergencias } from "./avisos.ts";
import { rutasDeComunicaciones } from "./comunicaciones.ts";
import { rutasDeConvenios, rutasDeDemandas } from "./convenios.ts";
import { rutasDeArrollamientos, rutasDeDanos } from "./danos.ts";
import { rutasDeDatosReservados } from "./datosReservados.ts";
import { rutasDeDocumentosALaCnrt } from "./documentosALaCnrt.ts";
import {
  cambioSignificativo,
  cambiosDeCapacitacion,
  cambiosDePersonal,
  cambiosDeSimulacro,
  capacitacion,
  comunicacion,
  consultaAnual,
  consultaDeExportacion,
  consultaDeSituacion,
  coordinacion,
  erroresDeEscritura,
  erroresDeLectura,
  erroresDeListadoPorFecha,
  exportacionDeCapacitaciones,
  filtroDeCambios,
  filtroDeCapacitaciones,
  filtroDePersonal,
  filtroDeSimulacros,
  filtroDeVersiones,
  nuevaCapacitacion,
  nuevaVersion,
  nuevoCambio,
  nuevoPersonal,
  nuevoSimulacro,
  paginaDeCambios,
  paginaDeCapacitaciones,
  paginaDePersonal,
  paginaDeSimulacros,
  paginaDeVersiones,
  parametroId,
  personal,
  simulacro,
  sinCapacitacion,
  situacion,
  versionDelPre,
} from "./esquemas.ts";
import {
  altaPorVerificar,
  altasPropias,
  cambiosDeSuceso,
  DATOS_DE_LA_PERSONA_EN_LA_EDICION,
  erroresDeEscrituraDeSucesos,
  erroresDeLaVerificacion,
  erroresDeLecturaDeSucesos,
  filtroDeSucesos,
  nuevoSuceso,
  PERSONAS_VACIAS,
  paginaDeSucesos,
  pedidoDeInforme,
  suceso,
  sucesoConRelojes,
} from "./esquemasDeSucesos.ts";
import { rutasDeEvidencias, rutasDePersonas } from "./evidencias.ts";
import { rutasDelExpediente } from "./expediente.ts";
import { rutasDeExportacion } from "./exportacion.ts";
import { rutasDeIndicadores } from "./indicadores.ts";
import { rutasDeInvestigacion, rutasDeMedidas } from "./investigacion.ts";
import { rutasDeNormalizacion } from "./normalizacion.ts";
import { rutasDelParteYElRegistro } from "./parteYRegistro.ts";
import { rutasDelPasoANivel, rutasDePedidosDeInforme } from "./pedidosYPaso.ts";
import { rutasDeRevisionDeUbicaciones } from "./revisionDeUbicaciones.ts";
import { rutasDelTablero } from "./tablero.ts";

/** Puertos que el módulo recibe de las apps: la base, las fechas de la concesión y la red ferroviaria (ADR 0009 §2). */
export type { DependenciasDeSucesos } from "../aplicacion/index.ts";

const SUCESOS = "/sucesos";
const TAGS_DEL_SUCESO = ["Sucesos"];

const PLAN = "/sucesos/plan-de-respuesta";
const VERSIONES = `${PLAN}/versiones`;
const CAMBIOS = `${PLAN}/cambios-significativos`;
const SIMULACROS = `${PLAN}/simulacros`;
const PERSONAL = `${PLAN}/personal`;
const CAPACITACIONES = `${PLAN}/capacitaciones`;
const TAGS = ["Sucesos · plan de respuesta"];

type ConId = { Params: { id: string } };
type Anual = { anio: number; linea?: string; empresa?: string };

/** Solo los filtros que vinieron, sin `undefined` (exactOptionalPropertyTypes). */
const consultaAnualDe = ({ anio, linea, empresa }: Anual) => ({
  anio,
  ...(linea ? { linea } : {}),
  ...(empresa ? { empresa } : {}),
});

export function crearPluginDeSucesos(dependencias: DependenciasDeSucesos): FastifyPluginAsync {
  return async function sucesos(app) {
    const leerPlan = { accion: "leer", recurso: "sucesos.plan-de-respuesta" } as const;
    const escribirPlan = { accion: "escribir", recurso: "sucesos.plan-de-respuesta" } as const;
    const leerSimulacros = { accion: "leer", recurso: "sucesos.simulacro" } as const;
    const escribirSimulacros = { accion: "escribir", recurso: "sucesos.simulacro" } as const;
    const leerPersonal = { accion: "leer", recurso: "sucesos.personal-del-pre" } as const;
    const escribirPersonal = { accion: "escribir", recurso: "sucesos.personal-del-pre" } as const;
    const leerCapacitaciones = { accion: "leer", recurso: "sucesos.capacitacion" } as const;
    const escribirCapacitaciones = { accion: "escribir", recurso: "sucesos.capacitacion" } as const;
    const leerSucesos = { accion: "leer", recurso: "sucesos.suceso" } as const;
    const escribirSucesos = { accion: "escribir", recurso: "sucesos.suceso" } as const;

    // Una subida que falla deja su aviso con la clave que puso el módulo y, de la causa, el código, el estado HTTP y el id
    // del pedido (T1-558; REQ-PLA-003; Ley 25.326, arts. 4 y 9). Vale para toda ruta de acá abajo, y no cambia la respuesta.
    app.addHook("onError", async (request, _reply, error) => {
      const fallida = subidaFallida(error);
      if (fallida) request.log.warn(fallida, "No se pudo subir el archivo al almacén");
    });

    // --- El suceso: alta, edición, informe, consulta y listado (REQ-SUC-001 y REQ-SUC-002) ----------------------

    app.get<{ Querystring: FiltroDeSucesos }>(
      SUCESOS,
      {
        config: { permiso: leerSucesos },
        schema: {
          summary: "Sucesos que el usuario puede ver (su empresa, línea y ramal)",
          description:
            "Cada suceso trae su `estado` (la operación) y, aparte, su `investigacion`: sin abrir, en curso o concluida " +
            "(REQ-SUC-009 y REQ-SUC-012). Los dos sirven de filtro. Paginado con `despuesDe`.",
          tags: TAGS_DEL_SUCESO,
          querystring: filtroDeSucesos,
          response: { 200: paginaDeSucesos, ...erroresDeLecturaDeSucesos },
        },
      },
      (request) => listarSucesos(dependencias, usuarioDe(request), request.query),
    );

    // Una consulta que no cambia datos pero se pide con POST: lleva el cuerpo entero del alta que se envió.
    app.post<{ Body: AltaPorVerificar }>(
      `${SUCESOS}/altas-propias/verificacion`,
      {
        config: { permiso: escribirSucesos },
        schema: {
          summary: "Verifica si un alta propia que no se pudo confirmar quedó registrada (T1-327)",
          description:
            "Para la pantalla del aviso nuevo, cuando el alta falló sin respuesta (5xx o sin red): antes de reenviarla, " +
            "busca los sucesos que registró el mismo usuario, en su empresa y su alcance de alta, con todo el " +
            "contenido que guarda el alta (normalizado como al guardarlo: el km a la milésima) y registrados desde el " +
            "primer envío (`transcurridoMs`, hasta 24 h, más un margen de 2 minutos, con el reloj de la base); el más " +
            "reciente primero. No cambia datos. Nunca devuelve el alta de otro usuario, de otra empresa ni de un " +
            "ramal fuera del alcance.",
          tags: TAGS_DEL_SUCESO,
          body: altaPorVerificar,
          response: { 200: altasPropias, ...erroresDeLaVerificacion },
        },
      },
      (request) => buscarAltaPropia(dependencias, usuarioDe(request), request.body),
    );

    app.post<{ Body: DatosDeSuceso }>(
      SUCESOS,
      {
        config: { permiso: escribirSucesos },
        schema: {
          summary: "Alta de un suceso con su clasificación y los once datos del aviso inicial (REQ-SUC-001 y 002)",
          description:
            "Exige la hora del suceso, la hora de conocimiento, el ramal y el km; los otros datos de los once que " +
            "falten quedan listados en el suceso. La empresa es la del usuario. Una ubicación fuera de la concesión " +
            "se registra marcada. Abre los relojes del suceso y publica `sucesos.suceso-registrado`. " +
            PERSONAS_VACIAS,
          tags: TAGS_DEL_SUCESO,
          body: nuevoSuceso,
          response: { 201: suceso, ...erroresDeEscrituraDeSucesos },
        },
      },
      async (request, reply) => {
        const creado = await registrarSuceso(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${SUCESOS}/${creado.id}`).send(creado);
      },
    );

    app.get<ConId>(
      `${SUCESOS}/:id`,
      {
        config: { permiso: leerSucesos },
        schema: {
          summary: "Un suceso, con sus relojes",
          description:
            "Cada reloj con su vencimiento, su cumplimiento comprobado y su descarte. El del hecho relevante trae " +
            "`aValidarEn` cuando un envío retroactivo con constancia declara una hora en plazo y el registro llegó " +
            "vencido: queda a validar por otro usuario, ni cumplido ni vencido (contrato 24.3.1).",
          tags: TAGS_DEL_SUCESO,
          params: parametroId,
          response: { 200: sucesoConRelojes, ...erroresDeLecturaDeSucesos },
        },
      },
      (request) => leerSuceso(dependencias, usuarioDe(request), request.params.id),
    );

    app.patch<ConId & { Body: CambiosDeSuceso }>(
      `${SUCESOS}/:id`,
      {
        config: { permiso: escribirSucesos },
        schema: {
          summary: "Edición de un suceso: completar los once datos, reclasificar o corregir la ubicación",
          description:
            "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance. Un suceso " +
            "informado no puede quedar con datos faltantes. Con el arrollamiento registrado no se reclasifica a algo " +
            "que deja de serlo (409 `arrollamiento-registrado`; CCT LF art. 34). Con bienes afectados cargados no cambia " +
            "la línea ni la fecha civil del suceso (409 `suceso-con-bienes-afectados`; REQ-SUC-027): se corrigen antes " +
            "de cargar los bienes. Cada dato que cambia desde el alta queda en `cambios_del_suceso` y sale en " +
            "su expediente (contrato 7.6.4.2). Publica `sucesos.suceso-actualizado`. " +
            `${PERSONAS_VACIAS} ${DATOS_DE_LA_PERSONA_EN_LA_EDICION}`,
          tags: TAGS_DEL_SUCESO,
          params: parametroId,
          body: cambiosDeSuceso,
          response: { 200: suceso, ...erroresDeEscrituraDeSucesos },
        },
      },
      (request) => editarSuceso(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    app.post<ConId & { Body: { version: number } }>(
      `${SUCESOS}/:id/informar`,
      {
        config: { permiso: escribirSucesos },
        schema: {
          summary: "Pasa el suceso a «informado» (REQ-SUC-001)",
          description: "Solo sin datos faltantes de los once, o con cada uno marcado «no aplica» con su fundamento.",
          tags: TAGS_DEL_SUCESO,
          params: parametroId,
          body: pedidoDeInforme,
          response: { 200: suceso, ...erroresDeEscrituraDeSucesos },
        },
      },
      (request) => informarSuceso(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    // --- Revisión de los sucesos registrados antes de cargar la red (REQ-RED-001) ---------------------------------

    rutasDeRevisionDeUbicaciones(app, dependencias);

    // --- Inicio de los trabajos y normalización con precaución de velocidad (REQ-SUC-004, 005 y 033) ---------------

    rutasDeNormalizacion(app, dependencias);

    // --- Tablero de seguimiento y estado de situación de una línea (REQ-SUC-034) ----------------------------------

    rutasDelTablero(app, dependencias);

    // --- Indicadores, recurrencia y escenarios de la exposición de referencia (REQ-SUC-035 y REQ-SUC-036) -------

    rutasDeIndicadores(app, dependencias);

    // --- Contenido del parte diario (REQ-SUC-018) y del registro semestral (REQ-SUC-014) -------------------------

    rutasDelParteYElRegistro(app, dependencias);

    // --- El parte y el registro emitidos y su envío a la CNRT (REQ-SUC-014, REQ-SUC-015 y REQ-SUC-018) --------------

    rutasDeDocumentosALaCnrt(app, dependencias);

    // --- El expediente: documentos, versiones, firmas y presentación (REQ-SUC-008 y REQ-SUC-011) -------------------

    rutasDelExpediente(app, dependencias);

    // --- Evidencias y verificación del expediente (REQ-SUC-010); personas del suceso, reservadas (REQ-SUC-024) -----

    rutasDeEvidencias(app, dependencias);
    rutasDePersonas(app, dependencias);

    // --- Lectura auditada de los datos reservados con el rol `datos_reservados` (REQ-SUC-007 y REQ-SUC-024) --------

    rutasDeDatosReservados(app, dependencias);

    // --- Informe de investigación, medidas correctivas y cierre del suceso (REQ-SUC-009 y REQ-SUC-013) -------------

    rutasDeInvestigacion(app, dependencias);
    rutasDeMedidas(app, dependencias);

    // --- Daños de terceros con la planilla /04 y la reconstrucción (REQ-SUC-027); arrollamientos (REQ-SUC-026) ------

    rutasDeDanos(app, dependencias);
    rutasDeArrollamientos(app, dependencias);

    // --- Convenios con el operador de pasajeros (REQ-SUC-028) y demandas con su aviso (REQ-SUC-029) ---------------

    rutasDeConvenios(app, dependencias);
    rutasDeDemandas(app, dependencias);

    // --- Pedidos de informe y descargos (REQ-SUC-007); paso a nivel y cruce irregular (REQ-SUC-032) ---------------

    rutasDePedidosDeInforme(app, dependencias);
    rutasDelPasoANivel(app, dependencias);

    // --- Avisos, difusión validada y hecho relevante (REQ-SUC-003, 006 y 025); contactos y recursos (REQ-SUC-023) --

    rutasDeAvisos(app, dependencias);
    rutasDeEmergencias(app, dependencias);

    // --- Comunicaciones con constancia: hecho relevante, arrollamiento e informe a pasajeros (REQ-SUC-006, 026 y 028)

    rutasDeComunicaciones(app, dependencias);

    // --- Exportación del expediente para una autoridad y del módulo completo con huellas (REQ-SUC-016 y 017) -----

    rutasDeExportacion(app, dependencias);

    // --- Plan vigente y versiones (REQ-SUC-019 y REQ-SUC-020) ---------------------------------------------------

    app.get<{ Querystring: { linea: string; empresa?: string } }>(
      `${PLAN}/situacion`,
      {
        config: { permiso: leerPlan },
        schema: {
          summary: "Qué PRE rige en una línea, con los relojes de revisión y de simulacro (REQ-SUC-019 a 021)",
          description:
            "Sin versión propia comunicada a la CNRT rige el PRE del anexo 1 (SO-001 y SO-PE-001). La revisión y el " +
            "simulacro vencen a los 12 meses del último (o de la toma de posesión) y avisan antes.",
          tags: TAGS,
          querystring: consultaDeSituacion,
          response: { 200: situacion, ...erroresDeLectura },
        },
      },
      (request) => {
        const { linea, empresa } = request.query;
        return situacionDelPlan(dependencias, usuarioDe(request), { linea, ...(empresa ? { empresa } : {}) });
      },
    );

    app.get<{ Querystring: FiltroDeVersiones }>(
      VERSIONES,
      {
        config: { permiso: leerPlan },
        schema: {
          summary: "Versiones del PRE que el usuario puede ver",
          description:
            "Por `vigenteDesde` descendente (la que rige desde más tarde primero) y, a igual fecha, por `id` descendente. Pagina con `limite` " +
            "(50 por omisión, hasta 200) y `despuesDe`, el `siguiente` de la página anterior.",
          tags: TAGS,
          querystring: filtroDeVersiones,
          response: { 200: paginaDeVersiones, ...erroresDeListadoPorFecha },
        },
      },
      (request) => listarVersiones(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: NuevaVersion }>(
      VERSIONES,
      {
        config: { permiso: escribirPlan },
        schema: {
          summary: "Alta de una versión del PRE: cada revisión, con fecha, motivo y responsable (REQ-SUC-020)",
          description: "La empresa es la del usuario autenticado. Se numera 1, 2, 3… por empresa y línea.",
          tags: TAGS,
          body: nuevaVersion,
          response: { 201: versionDelPre, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creada = await registrarVersion(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${VERSIONES}/${creada.id}`).send(creada);
      },
    );

    app.get<ConId>(
      `${VERSIONES}/:id`,
      {
        config: { permiso: leerPlan },
        schema: {
          summary: "Una versión del PRE con su comunicación y sus coordinaciones",
          tags: TAGS,
          params: parametroId,
          response: { 200: versionDelPre, ...erroresDeLectura },
        },
      },
      (request) => leerVersion(dependencias, usuarioDe(request), request.params.id),
    );

    app.post<ConId & { Body: Comunicacion & { version: number } }>(
      `${VERSIONES}/:id/comunicacion`,
      {
        config: { permiso: escribirPlan },
        schema: {
          summary: "Comunicación de la versión a la CNRT, con su constancia (REQ-SUC-019; contrato 7.6.2.1)",
          description: "Se registra una sola vez; desde entonces la versión puede regir.",
          tags: TAGS,
          params: parametroId,
          body: comunicacion,
          response: { 200: versionDelPre, ...erroresDeEscritura },
        },
      },
      (request) => comunicarVersion(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    app.post<ConId & { Body: Coordinacion }>(
      `${VERSIONES}/:id/coordinaciones`,
      {
        config: { permiso: escribirPlan },
        schema: {
          summary: "Coordinación de la versión con un operador, con su constancia (REQ-SUC-019; contrato 7.6.2.2)",
          tags: TAGS,
          params: parametroId,
          body: coordinacion,
          response: { 201: versionDelPre, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const version = await registrarCoordinacion(dependencias, usuarioDe(request), request.params.id, request.body);
        return reply.status(201).send(version);
      },
    );

    app.get<{ Querystring: FiltroDeCambios }>(
      CAMBIOS,
      {
        config: { permiso: leerPlan },
        schema: {
          summary: "Cambios significativos y si su revisión sigue pendiente",
          tags: TAGS,
          querystring: filtroDeCambios,
          response: { 200: paginaDeCambios, ...erroresDeLectura },
        },
      },
      (request) => listarCambiosSignificativos(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: DatosDeCambio & { linea: string } }>(
      CAMBIOS,
      {
        config: { permiso: escribirPlan },
        schema: {
          summary: "Registro de un cambio significativo: abre una revisión pendiente del PRE (REQ-SUC-020)",
          tags: TAGS,
          body: nuevoCambio,
          response: { 201: cambioSignificativo, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const cambio = await registrarCambioSignificativo(dependencias, usuarioDe(request), request.body);
        return reply.status(201).send(cambio);
      },
    );

    // --- Simulacros (REQ-SUC-021) ----------------------------------------------------------------------------

    app.get<{ Querystring: FiltroDeSimulacros }>(
      SIMULACROS,
      {
        config: { permiso: leerSimulacros },
        schema: {
          summary: "Simulacros del PRE que el usuario puede ver",
          description:
            "Por `fecha` descendente (el más reciente primero) y, a igual fecha, por `id` descendente. Pagina con `limite` " +
            "(50 por omisión, hasta 200) y `despuesDe`, el `siguiente` de la página anterior.",
          tags: TAGS,
          querystring: filtroDeSimulacros,
          response: { 200: paginaDeSimulacros, ...erroresDeListadoPorFecha },
        },
      },
      (request) => listarSimulacros(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: DatosDeSimulacro }>(
      SIMULACROS,
      {
        config: { permiso: escribirSimulacros },
        schema: {
          summary: "Alta de un simulacro con participantes, resultados y acciones derivadas (REQ-SUC-021)",
          description: "Al menos un operador u organismo público; una acción cumplida lleva su evidencia.",
          tags: TAGS,
          body: nuevoSimulacro,
          response: { 201: simulacro, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creado = await registrarSimulacro(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${SIMULACROS}/${creado.id}`).send(creado);
      },
    );

    app.get<ConId>(
      `${SIMULACROS}/:id`,
      {
        config: { permiso: leerSimulacros },
        schema: {
          summary: "Un simulacro",
          tags: TAGS,
          params: parametroId,
          response: { 200: simulacro, ...erroresDeLectura },
        },
      },
      (request) => leerSimulacro(dependencias, usuarioDe(request), request.params.id),
    );

    app.patch<ConId & { Body: CambiosDeSimulacro }>(
      `${SIMULACROS}/:id`,
      {
        config: { permiso: escribirSimulacros },
        schema: {
          summary: "Edición de un simulacro (resultados, acciones y su evidencia, ubicación)",
          description: "La empresa no cambia nunca; una línea o un ramal nuevos tienen que estar en el alcance.",
          tags: TAGS,
          params: parametroId,
          body: cambiosDeSimulacro,
          response: { 200: simulacro, ...erroresDeEscritura },
        },
      },
      (request) => editarSimulacro(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    // --- Personal alcanzado y capacitaciones (REQ-SUC-022) ---------------------------------------------------

    app.get<{ Querystring: FiltroDePersonal }>(
      PERSONAL,
      {
        config: { permiso: leerPersonal },
        schema: {
          summary: "Padrón del personal operativo y jerárquico alcanzado por la capacitación en el PRE",
          tags: TAGS,
          querystring: filtroDePersonal,
          response: { 200: paginaDePersonal, ...erroresDeLectura },
        },
      },
      (request) => listarPersonal(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: DatosDePersonal }>(
      PERSONAL,
      {
        config: { permiso: escribirPersonal },
        schema: {
          summary: "Alta de una persona en el padrón (un legajo, una vez por empresa)",
          tags: TAGS,
          body: nuevoPersonal,
          response: { 201: personal, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creada = await registrarPersonal(dependencias, usuarioDe(request), request.body);
        return reply.status(201).send(creada);
      },
    );

    app.patch<ConId & { Body: CambiosDePersonal }>(
      `${PERSONAL}/:id`,
      {
        config: { permiso: escribirPersonal },
        schema: {
          summary: "Edición o baja de una persona del padrón (el legajo y la empresa no cambian)",
          tags: TAGS,
          params: parametroId,
          body: cambiosDePersonal,
          response: { 200: personal, ...erroresDeEscritura },
        },
      },
      (request) => editarPersonal(dependencias, usuarioDe(request), request.params.id, request.body),
    );

    app.get<{ Querystring: FiltroDeCapacitaciones }>(
      CAPACITACIONES,
      {
        config: { permiso: leerCapacitaciones },
        schema: {
          summary: "Capacitaciones en el PRE que el usuario puede ver",
          description:
            "Por `fecha` descendente (la más reciente primero) y, a igual fecha, por `id` descendente. Pagina con `limite` " +
            "(50 por omisión, hasta 200) y `despuesDe`, el `siguiente` de la página anterior.",
          tags: TAGS,
          querystring: filtroDeCapacitaciones,
          response: { 200: paginaDeCapacitaciones, ...erroresDeListadoPorFecha },
        },
      },
      (request) => listarCapacitaciones(dependencias, usuarioDe(request), request.query),
    );

    app.post<{ Body: DatosDeCapacitacion }>(
      CAPACITACIONES,
      {
        config: { permiso: escribirCapacitaciones },
        schema: {
          summary: "Alta de una capacitación con fecha, contenido, instructor, asistentes y constancia (REQ-SUC-022)",
          tags: TAGS,
          body: nuevaCapacitacion,
          response: { 201: capacitacion, ...erroresDeEscritura },
        },
      },
      async (request, reply) => {
        const creada = await registrarCapacitacion(dependencias, usuarioDe(request), request.body);
        return reply.status(201).header("location", `${CAPACITACIONES}/${creada.id}`).send(creada);
      },
    );

    app.get<{ Querystring: Anual }>(
      `${CAPACITACIONES}/faltantes`,
      {
        config: { permiso: leerCapacitaciones },
        schema: {
          summary: "Personal operativo y jerárquico activo sin capacitación en el PRE en un año (REQ-SUC-022)",
          tags: TAGS,
          querystring: consultaAnual,
          response: { 200: sinCapacitacion, ...erroresDeLectura },
        },
      },
      (request) => listarSinCapacitacion(dependencias, usuarioDe(request), consultaAnualDe(request.query)),
    );

    app.get<{ Querystring: Anual & { formato?: "json" | "csv" } }>(
      `${CAPACITACIONES}/exportacion`,
      {
        config: { permiso: leerCapacitaciones },
        schema: {
          summary: "Registro de las capacitaciones de un año, para la CNRT (REQ-SUC-022)",
          description:
            "Con nombre y categoría de cada asistente. `formato=csv` devuelve un CSV con una fila por asistente. " +
            "Lleva datos personales: cada exportación queda en la auditoría.",
          tags: TAGS,
          querystring: consultaDeExportacion,
          response: { 200: exportacionDeCapacitaciones, ...erroresDeLectura },
        },
      },
      async (request, reply) => {
        const registro = await exportarCapacitaciones(dependencias, usuarioDe(request), consultaAnualDe(request.query));
        if (request.query.formato === "csv") {
          return reply
            .type("text/csv; charset=utf-8")
            .header("content-disposition", `attachment; filename="capacitaciones-pre-${registro.anio}.csv"`)
            .send(capacitacionesEnCsv(registro.capacitaciones));
        }
        return registro;
      },
    );

    app.get<ConId>(
      `${CAPACITACIONES}/:id`,
      {
        config: { permiso: leerCapacitaciones },
        schema: {
          summary: "Una capacitación en el PRE",
          tags: TAGS,
          params: parametroId,
          response: { 200: capacitacion, ...erroresDeLectura },
        },
      },
      (request) => leerCapacitacion(dependencias, usuarioDe(request), request.params.id),
    );

    app.patch<ConId & { Body: CambiosDeCapacitacion }>(
      `${CAPACITACIONES}/:id`,
      {
        config: { permiso: escribirCapacitaciones },
        schema: {
          summary: "Edición de una capacitación",
          description: "La empresa no cambia nunca; una línea nueva tiene que estar en el alcance.",
          tags: TAGS,
          params: parametroId,
          body: cambiosDeCapacitacion,
          response: { 200: capacitacion, ...erroresDeEscritura },
        },
      },
      (request) => editarCapacitacion(dependencias, usuarioDe(request), request.params.id, request.body),
    );
  };
}
