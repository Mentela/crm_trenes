// Rutas del parte diario y del registro semestral emitidos y de su envío a la CNRT (T1-72; REQ-SUC-014, REQ-SUC-015 y
// REQ-SUC-018). Las monta `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el
// caso de uso exige ver todas las empresas y la línea entera, que es lo que lleva el documento (contrato 7.2.10.2).
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  anularEnvioALaCnrt,
  archivoDelEnvioALaCnrt,
  type DependenciasDeSucesos,
  emitirDocumentoALaCnrt,
  type FiltroDeDocumentos,
  leerDocumentoALaCnrt,
  listarDocumentosALaCnrt,
  listarEnviosAnulados,
  type NuevoEnvioDelDocumento,
  type PedidoDeDocumento,
  type PeriodoRemitido,
  pdfDelDocumentoALaCnrt,
  registrarEnvioALaCnrt,
  validarEnvioALaCnrt,
  verificarDocumentoALaCnrt,
} from "../aplicacion/index.ts";
import type { DecisionSobreElEnvio } from "../dominio/validacionDeEnvio.ts";
import {
  documentoConEnvios,
  documentoEmitido,
  envioRegistrado,
  enviosAnulados,
  erroresDeAnulacion,
  erroresDeEmision,
  erroresDeEnvio,
  erroresDeLectura,
  erroresDelArchivo,
  erroresDeValidacion,
  filtroDeDocumentos,
  nuevaAnulacion,
  nuevaValidacion,
  nuevoEnvio,
  paginaDeDocumentos,
  parametroDeDocumento,
  parametroDeEnvio,
  pedidoDeDocumento,
  periodoRemitido,
  verificacion,
} from "./esquemasDeDocumentosALaCnrt.ts";

const DOCUMENTOS = "/sucesos/documentos-a-la-cnrt";
const ENVIOS = "/sucesos/envios-a-la-cnrt";
const TAGS = ["Sucesos · parte y registro"];
const SIN_ENVIO =
  "Sin ningún envío registrado, o con todos anulados por `cargado_por_error` o `documento_equivocado`, lo ve solo el " +
  "concesionario: a los demás les responde el mismo 404 que si no existiera (contrato 7.6.5.1). Uno anulado por otra causa " +
  "cuenta como enviado. Que se anuló lo dice `GET /sucesos/envios-a-la-cnrt/anulados`.";
const BINARIO = { type: "string", format: "binary" } as const;

type ConId = { Params: { id: string } };
type EnvioEnCuerpo = Omit<NuevoEnvioDelDocumento, "archivo"> & {
  archivo?: { tipo: string; contenido: string } | null;
};

export function rutasDeDocumentosALaCnrt(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.documento-a-la-cnrt" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.documento-a-la-cnrt" } as const;

  app.get<{ Querystring: FiltroDeDocumentos }>(
    DOCUMENTOS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Partes diarios y registros semestrales emitidos, con cómo está su remisión a la CNRT",
        description:
          "De las líneas que el usuario ve enteras y con todas las empresas (si no, vacío y `veTodasLasEmpresas` en `false`), " +
          "del más reciente al más viejo. A quien no es del concesionario, solo los que tienen algún envío que no se " +
          "anuló por `cargado_por_error` ni por `documento_equivocado`; los envíos anulados de los otros, en " +
          "`GET /sucesos/envios-a-la-cnrt/anulados`. Paginado con `despuesDe`.",
        tags: TAGS,
        querystring: filtroDeDocumentos,
        response: { 200: paginaDeDocumentos, ...erroresDeLectura },
      },
    },
    (request) => listarDocumentosALaCnrt(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: PedidoDeDocumento }>(
    DOCUMENTOS,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Emite el parte de un día o el registro de un semestre de una línea (REQ-SUC-014 y REQ-SUC-018)",
        description:
          "Con todos los sucesos de la línea en el período cargados hasta el corte, sea cual sea la empresa que los cargó, " +
          "sin topes. Lo emite el concesionario con todas las empresas y la línea entera en su alcance: con menos saldría " +
          "incompleto (403). Guarda los datos y el PDF con su huella: " +
          "pedirlo otra vez con el mismo corte devuelve el ya emitido (200, `nuevo: false`) aunque los sucesos hayan " +
          "cambiado; una corrección se emite con otro corte, hasta el tope de documentos del período (409). Emitir no lo envía. `textosReservados` dice qué causas o " +
          "medidas salieron «[reservado]» por llevar datos de las personas del suceso. No reconoce un error de tipeo, un legajo de uno o dos dígitos sin la palabra «legajo», un " +
          "apodo ni a quien no está cargado: hay que leer todas las causas y medidas antes de enviarlo. La que nombra a alguien que " +
          "no reconoció se marca en `reservas`, con el motivo, y sale «[reservado] a mano» (Ley 25.326). Con otro corte hay que " +
          "marcarla de nuevo, o decir con `enClaro` que vuelve a salir (409 si no), también si la reservó otra empresa. Si otra causa u " +
          "otra medida del documento dice lo mismo que una reservada, 409 con el suceso y el id de cada copia, sin el texto: se marca " +
          "o se deja con `enClaro` y su motivo. Un corte ya emitido con otras marcas: 409.",
        tags: TAGS,
        body: pedidoDeDocumento,
        response: { 200: documentoEmitido, 201: documentoEmitido, ...erroresDeEmision },
      },
    },
    async (request, reply) => {
      const emitido = await emitirDocumentoALaCnrt(dependencias, usuarioDe(request), request.body);
      if (!emitido.nuevo) return emitido;
      return reply.status(201).header("location", `${DOCUMENTOS}/${emitido.id}`).send(emitido);
    },
  );

  app.get<ConId>(
    `${DOCUMENTOS}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un documento emitido para la CNRT, con sus envíos",
        description: SIN_ENVIO,
        tags: TAGS,
        params: parametroDeDocumento,
        response: { 200: documentoConEnvios, ...erroresDeLectura },
      },
    },
    (request) => leerDocumentoALaCnrt(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<ConId>(
    `${DOCUMENTOS}/:id/pdf`,
    {
      config: { permiso: leer },
      schema: {
        summary: "El PDF emitido, tal como quedó guardado",
        description: SIN_ENVIO,
        tags: TAGS,
        params: parametroDeDocumento,
        response: { 200: BINARIO, ...erroresDelArchivo },
      },
    },
    async (request, reply) => {
      const pdf = await pdfDelDocumentoALaCnrt(dependencias, usuarioDe(request), request.params.id);
      // Las causas y las medidas pueden nombrar a una persona que el filtro no reconoce (Ley 25.326).
      return reply.header("cache-control", "no-store").type("application/pdf").send(Buffer.from(pdf));
    },
  );

  app.get<ConId>(
    `${DOCUMENTOS}/:id/verificacion`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Regenera el documento con su versión y su corte y compara las huellas (REQ-SUC-015)",
        description: SIN_ENVIO,
        tags: TAGS,
        params: parametroDeDocumento,
        response: { 200: verificacion, ...erroresDelArchivo },
      },
    },
    (request) => verificarDocumentoALaCnrt(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: EnvioEnCuerpo }>(
    `${DOCUMENTOS}/:id/envios`,
    {
      config: { permiso: escribir },
      schema: {
        summary:
          "Registra que el documento se envió a la CNRT, con hora y constancia (técnico 8.4.1; SO-PE-001 V.1.12)",
        description:
          "El sistema no lo manda: anota que una persona lo mandó. Cargado hasta 15 minutos después, cumple a la hora " +
          "declarada. Cargado más tarde, cumple a la hora del registro, salvo que traiga el archivo que lo prueba y la " +
          "hora declarada esté en plazo: queda `a_validar` por otra persona. Si el documento lleva en claro un texto que se " +
          "reservó a mano, u otro que dice lo mismo, 409 con el documento y cada suceso y campo, sin el texto: se manda uno que lo reserve o, " +
          "si ya se mandó, se registra con `confirmaEnClaro` y su motivo. Con el envío registrado lo ven la CNRT y los demás " +
          "externos (Ley 25.326; contrato 7.6.5.1).",
        tags: TAGS,
        params: parametroDeDocumento,
        body: nuevoEnvio,
        response: { 201: envioRegistrado, ...erroresDeEnvio },
      },
    },
    async (request, reply) => {
      const { archivo, ...resto } = request.body;
      const envio = await registrarEnvioALaCnrt(dependencias, usuarioDe(request), request.params.id, {
        ...resto,
        archivo: archivo
          ? { tipo: archivo.tipo, contenido: new Uint8Array(Buffer.from(archivo.contenido, "base64")) }
          : null,
      });
      return reply.status(201).header("location", `${DOCUMENTOS}/${request.params.id}`).send(envio);
    },
  );

  app.post<ConId & { Body: { decision: DecisionSobreElEnvio; fundamento: string; rechazoAnteriorId?: string | null } }>(
    `${ENVIOS}/:id/validacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Aprueba o rechaza la hora declarada de un envío cargado después del plazo",
        description:
          "Decide una sola vez un Jefe de UP de la línea que no registró el envío. Aprobado, la remisión cumple a la hora " +
          "declarada; rechazado, a la del registro. Con un rechazo en el período hay una sola validación más, sobre un envío " +
          "registrado después de anular el rechazado: el envío lo muestra en `rechazoAnterior`, con su fundamento, y hay que " +
          "mandar su id en `rechazoAnteriorId`. El fundamento lo lee la CNRT: no puede llevar datos personales reservados ni entera " +
          "una causa o una medida reservada a mano (422, sin repetirla).",
        tags: TAGS,
        params: parametroDeEnvio,
        body: nuevaValidacion,
        response: { 201: envioRegistrado, ...erroresDeValidacion },
      },
    },
    async (request, reply) => {
      const envio = await validarEnvioALaCnrt(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).send(envio);
    },
  );

  app.post<ConId & { Body: { causa?: string; motivo?: string; validacionId?: string | null } }>(
    `${ENVIOS}/:id/anulacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Anula un envío cargado por error o que rebotó, con su causa y su motivo (contrato 24)",
        description:
          "El envío no se borra: queda con quién lo anuló, cuándo y por qué, y deja de contar. Sin otro envío que valga, la " +
          "remisión vuelve a `pendiente` o `vencida` y la alerta se enciende de nuevo. Lo anula el concesionario que puede " +
          "emitir, también quien lo registró. Una sola vez y sin vuelta atrás: si estaba bien, se registra otro. Si ya " +
          "tiene una decisión, hay que mandar su id en `validacionId`. Anular uno rechazado no borra el rechazo: permite una " +
          "sola validación más, sobre un envío registrado después. La `causa` la ven también la CNRT y los demás externos; el motivo y quién lo anuló, no. " +
          "Con `cargado_por_error` o `documento_equivocado` se dice que ese documento no se mandó: si no le queda otro " +
          "envío, desde ahí lo ve solo el concesionario, y los demás ven que hubo un envío y se anuló. Si llegó a la CNRT, la causa es otra (Ley 25.326; contrato 7.6.5.1).",
        tags: TAGS,
        params: parametroDeEnvio,
        body: nuevaAnulacion,
        response: { 201: envioRegistrado, ...erroresDeAnulacion },
      },
    },
    async (request, reply) => {
      const envio = await anularEnvioALaCnrt(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).send(envio);
    },
  );

  app.get<{ Querystring: PeriodoRemitido }>(
    `${ENVIOS}/anulados`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Los envíos anulados de un período cuyo documento no ve quien pregunta (contrato 7.6.5.1 y 24)",
        description:
          "Para que la CNRT y los demás externos sepan que un período tuvo un envío y se anuló, aunque no quede ningún " +
          "documento a la vista: cuándo se registró, cuándo se anuló y la causa. No dice qué documento era, a quién se mandó, el " +
          "motivo escrito ni quién lo anuló (Ley 25.326). Solo los de un documento con todos sus envíos anulados por " +
          "`cargado_por_error` o `documento_equivocado`. Si se anuló por `rebotado` u `otra`, o hay otro envío que vale, el documento " +
          "sigue a la vista y la anulación se lee ahí. Al concesionario, que ve todos los documentos, siempre vacío. Con el mismo " +
          "alcance que el listado de documentos.",
        tags: TAGS,
        querystring: periodoRemitido,
        response: { 200: enviosAnulados, ...erroresDeLectura },
      },
    },
    (request) => listarEnviosAnulados(dependencias, usuarioDe(request), request.query),
  );

  app.get<ConId>(
    `${ENVIOS}/:id/archivo`,
    {
      config: { permiso: leer },
      schema: {
        summary: "El archivo que prueba el envío: solo el concesionario, y la descarga queda auditada (Ley 25.326)",
        tags: TAGS,
        params: parametroDeEnvio,
        response: { 200: BINARIO, ...erroresDelArchivo },
      },
    },
    async (request, reply) => {
      const archivo = await archivoDelEnvioALaCnrt(dependencias, usuarioDe(request), request.params.id);
      // Puede nombrar a una persona (Ley 25.326): que no quede en ningún caché.
      return reply.header("cache-control", "no-store").type(archivo.tipo).send(Buffer.from(archivo.contenido));
    },
  );
}
