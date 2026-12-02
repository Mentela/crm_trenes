// Rutas del informe de investigación, las medidas correctivas y el cierre del suceso (T1-30; REQ-SUC-009 y
// REQ-SUC-013). Las monta `crearPluginDeSucesos`. Toda ruta declara `config.permiso` (ADR 0004: solo mira el rol) y el
// caso de uso carga el suceso del que cuelga (por su id, o por el del informe o la medida) y aplica el alcance
// (contrato 7.2.10.2); los listados filtran el alcance en la consulta.
import { usuarioDe } from "@crm/identidad";
import type { FastifyInstance } from "fastify";
import {
  type CambiosDelInforme,
  cerrarSuceso,
  cumplirMedida,
  type DatosDelInforme,
  type DependenciasDeSucesos,
  editarInforme,
  type FiltroDeInformes,
  type FiltroDeMedidas,
  firmarInforme,
  informeDelSuceso,
  leerInforme,
  leerMedida,
  listarInformes,
  listarMedidas,
  medidasDelSuceso,
  type PedidoDeCumplimiento,
  type PedidoDeMedida,
  type PedidoDeVerificacion,
  registrarEvidenciaDeMedida,
  registrarInforme,
  registrarMedida,
  verificarMedida,
} from "../aplicacion/index.ts";
import type { OrigenDeCaptura } from "../dominio/evidencias.ts";
import { parametroId } from "./esquemas.ts";
import { erroresDeCarga, evidencia, nuevaEvidencia } from "./esquemasDeEvidencias.ts";
import {
  cambiosDelInforme,
  cumplimientoDeMedida,
  erroresDeEscrituraDeInvestigacion,
  erroresDeLecturaDeInvestigacion,
  medidasDelSuceso as esquemaDeMedidasDelSuceso,
  filtroDeInformes,
  filtroDeMedidas,
  firmaDelInforme,
  informe,
  medida,
  nuevaMedida,
  nuevoInforme,
  paginaDeInformes,
  paginaDeMedidas,
  parametroDeInforme,
  parametroDeMedida,
  pedidoDeCierre,
  sucesoCerrado,
  verificacionDeMedida,
} from "./esquemasDeInvestigacion.ts";

const SUCESOS = "/sucesos";
const INFORMES = "/sucesos/investigaciones";
const MEDIDAS = "/sucesos/medidas";
const EVIDENCIAS = "/sucesos/evidencias";
const TAGS_DEL_INFORME = ["Sucesos · investigación"];
const TAGS_DE_MEDIDAS = ["Sucesos · medidas correctivas"];

/** Un archivo en base64 ocupa un tercio más que sus bytes; el almacén aplica su propio tope. */
const LIMITE_DEL_CUERPO = 64 * 1024 * 1024;

type ConId = { Params: { id: string } };
type EvidenciaEnCuerpo = {
  archivo: { tipo: string; contenido: string };
  capturadaEn: string;
  origenDeCaptura?: OrigenDeCaptura | null;
  autor?: string | null;
  nombreDeArchivo?: string | null;
  descripcion?: string | null;
};

export function rutasDeInvestigacion(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.investigacion" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.investigacion" } as const;

  app.get<{ Querystring: FiltroDeInformes }>(
    INFORMES,
    {
      config: { permiso: leer },
      schema: {
        summary: "Informes de investigación que el usuario puede ver (su empresa, línea y ramal)",
        tags: TAGS_DEL_INFORME,
        querystring: filtroDeInformes,
        response: { 200: paginaDeInformes, ...erroresDeLecturaDeInvestigacion },
      },
    },
    (request) => listarInformes(dependencias, usuarioDe(request), request.query),
  );

  app.post<ConId & { Body: DatosDelInforme }>(
    `${SUCESOS}/:id/investigacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Registra el informe de la investigación interna del suceso, sin firmar (técnico 8.3.3)",
        description:
          "Uno por suceso (409 si ya existe). Las causas, las conclusiones y el fundamento se completan hasta firmarlo.",
        tags: TAGS_DEL_INFORME,
        params: parametroId,
        body: nuevoInforme,
        response: { 201: informe, ...erroresDeEscrituraDeInvestigacion },
      },
    },
    async (request, reply) => {
      const creado = await registrarInforme(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${INFORMES}/${creado.id}`).send(creado);
    },
  );

  app.get<ConId>(
    `${SUCESOS}/:id/investigacion`,
    {
      config: { permiso: leer },
      schema: {
        summary: "El informe de investigación del suceso, con su cronograma de medidas",
        tags: TAGS_DEL_INFORME,
        params: parametroId,
        response: { 200: informe, ...erroresDeLecturaDeInvestigacion },
      },
    },
    (request) => informeDelSuceso(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<ConId>(
    `${INFORMES}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Un informe de investigación por su id",
        tags: TAGS_DEL_INFORME,
        params: parametroDeInforme,
        response: { 200: informe, ...erroresDeLecturaDeInvestigacion },
      },
    },
    (request) => leerInforme(dependencias, usuarioDe(request), request.params.id),
  );

  app.patch<ConId & { Body: CambiosDelInforme }>(
    `${INFORMES}/:id`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Completa o corrige el informe mientras no está firmado",
        tags: TAGS_DEL_INFORME,
        params: parametroDeInforme,
        body: cambiosDelInforme,
        response: { 200: informe, ...erroresDeEscrituraDeInvestigacion },
      },
    },
    (request) => editarInforme(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<ConId & { Body: { version: number } }>(
    `${INFORMES}/:id/firma`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Firma el informe de investigación (REQ-SUC-009; técnico 8.3.4, contrato 7.6.4.3)",
        description:
          "Con al menos una causa y su cronograma de medidas con responsable y fecha, o el fundamento de por qué no " +
          "hacen falta (422 con lo que falta). Lo firma un usuario `concesionario` de la empresa del suceso (403). " +
          "Guarda la huella SHA-256 de lo firmado; después no cambia. Publica `sucesos.informe-de-investigacion-firmado`.",
        tags: TAGS_DEL_INFORME,
        params: parametroDeInforme,
        body: firmaDelInforme,
        response: { 200: informe, ...erroresDeEscrituraDeInvestigacion },
      },
    },
    (request) => firmarInforme(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<ConId & { Body: { version: number } }>(
    `${SUCESOS}/:id/cierre`,
    {
      config: { permiso: { accion: "escribir", recurso: "sucesos.suceso" } },
      schema: {
        summary: "Cierra el suceso (REQ-SUC-009; técnico 8.3)",
        description:
          "Solo un suceso normalizado (409), con el informe de investigación firmado y el expediente presentado y " +
          "completo para el cierre (422 con todo lo que falta). Cerrado no cambia más. Publica `sucesos.suceso-cerrado` " +
          "y `sucesos.suceso-actualizado`.",
        tags: TAGS_DEL_INFORME,
        params: parametroId,
        body: pedidoDeCierre,
        response: { 200: sucesoCerrado, ...erroresDeEscrituraDeInvestigacion },
      },
    },
    (request) => cerrarSuceso(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}

export function rutasDeMedidas(app: FastifyInstance, dependencias: DependenciasDeSucesos) {
  const leer = { accion: "leer", recurso: "sucesos.medida" } as const;
  const escribir = { accion: "escribir", recurso: "sucesos.medida" } as const;

  app.get<{ Querystring: FiltroDeMedidas }>(
    MEDIDAS,
    {
      config: { permiso: leer },
      schema: {
        summary: "Medidas correctivas que el usuario puede ver, de todos sus sucesos",
        tags: TAGS_DE_MEDIDAS,
        querystring: filtroDeMedidas,
        response: { 200: paginaDeMedidas, ...erroresDeLecturaDeInvestigacion },
      },
    },
    (request) => listarMedidas(dependencias, usuarioDe(request), request.query),
  );

  app.get<ConId>(
    `${SUCESOS}/:id/medidas`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Las medidas del suceso, por vencimiento",
        tags: TAGS_DE_MEDIDAS,
        params: parametroId,
        response: { 200: esquemaDeMedidasDelSuceso, ...erroresDeLecturaDeInvestigacion },
      },
    },
    (request) => medidasDelSuceso(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: PedidoDeMedida }>(
    `${SUCESOS}/:id/medidas`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "Registra una medida preventiva o correctiva (REQ-SUC-013; técnico 8.2.1, contrato 7.6.3.1)",
        description:
          "Con origen (investigación propia, CNRT, JST u otra autoridad), responsable y vencimiento. La de la " +
          "investigación entra al cronograma del informe, que tiene que existir y no estar firmado (409). Publica " +
          "`sucesos.medida-registrada`.",
        tags: TAGS_DE_MEDIDAS,
        params: parametroId,
        body: nuevaMedida,
        response: { 201: medida, ...erroresDeEscrituraDeInvestigacion },
      },
    },
    async (request, reply) => {
      const creada = await registrarMedida(dependencias, usuarioDe(request), request.params.id, request.body);
      return reply.status(201).header("location", `${MEDIDAS}/${creada.id}`).send(creada);
    },
  );

  app.get<ConId>(
    `${MEDIDAS}/:id`,
    {
      config: { permiso: leer },
      schema: {
        summary: "Una medida por su id, con sus evidencias y su estado",
        tags: TAGS_DE_MEDIDAS,
        params: parametroDeMedida,
        response: { 200: medida, ...erroresDeLecturaDeInvestigacion },
      },
    },
    (request) => leerMedida(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<ConId & { Body: EvidenciaEnCuerpo }>(
    `${MEDIDAS}/:id/evidencias`,
    {
      bodyLimit: LIMITE_DEL_CUERPO,
      config: { permiso: escribir },
      schema: {
        summary: "Adjunta a la medida la evidencia documental de que se aplicó o de su eficacia (técnico 8.3.5)",
        description:
          "Se preserva como toda evidencia del suceso: almacén con bloqueo de objetos, huella SHA-256, autor y horas. " +
          "Publica `sucesos.evidencia-registrada`.",
        tags: TAGS_DE_MEDIDAS,
        params: parametroDeMedida,
        body: nuevaEvidencia,
        response: { 201: evidencia, ...erroresDeCarga },
      },
    },
    async (request, reply) => {
      const { archivo, ...resto } = request.body;
      const guardada = await registrarEvidenciaDeMedida(dependencias, usuarioDe(request), request.params.id, {
        ...resto,
        archivo: { tipo: archivo.tipo, contenido: new Uint8Array(Buffer.from(archivo.contenido, "base64")) },
      });
      return reply.status(201).header("location", `${EVIDENCIAS}/${guardada.id}`).send(guardada);
    },
  );

  app.post<ConId & { Body: PedidoDeCumplimiento }>(
    `${MEDIDAS}/:id/cumplimiento`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "La medida pasa a cumplida, solo con evidencia adjunta (REQ-SUC-013)",
        description:
          "422 sin evidencia o con una hora a futuro o anterior al suceso. Publica `sucesos.medida-actualizada`.",
        tags: TAGS_DE_MEDIDAS,
        params: parametroDeMedida,
        body: cumplimientoDeMedida,
        response: { 200: medida, ...erroresDeEscrituraDeInvestigacion },
      },
    },
    (request) => cumplirMedida(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<ConId & { Body: PedidoDeVerificacion }>(
    `${MEDIDAS}/:id/verificacion`,
    {
      config: { permiso: escribir },
      schema: {
        summary: "La medida cumplida pasa a verificada con la evaluación de su eficacia (REQ-SUC-013)",
        description:
          "409 si no está cumplida; 422 sin la evaluación de eficacia. Una medida que no resultó eficaz no se " +
          "verifica: se registra otra. Publica `sucesos.medida-actualizada`.",
        tags: TAGS_DE_MEDIDAS,
        params: parametroDeMedida,
        body: verificacionDeMedida,
        response: { 200: medida, ...erroresDeEscrituraDeInvestigacion },
      },
    },
    (request) => verificarMedida(dependencias, usuarioDe(request), request.params.id, request.body),
  );
}
