// Rutas de la fiscalización continua de los operadores (REQ-ACC-020) y de su material rodante (REQ-ACC-021). `config.permiso`
// solo mira el rol (ADR 0004); quién fiscaliza, el alcance y la separación de funciones los controla `../aplicacion/`.
import { type PermisoDeRuta, usuarioDe } from "@crm/identidad";
import type {} from "@fastify/swagger";
import type { FastifyInstance } from "fastify";
import {
  type CorreccionDeUnidad,
  corregirUnidad,
  type DependenciasDeAcceso,
  evaluarFormacion,
  exigirAcreditacion,
  type FiltroDeEvidencias,
  type FiltroDeUnidades,
  fijarDiametroMinimo,
  leerAptitud,
  leerArchivoDeLaEvidencia,
  leerEvidencia,
  leerUnidad,
  listarAcreditaciones,
  listarDiametrosMinimos,
  listarEvidencias,
  listarUnidades,
  medirRueda,
  type NuevaAcreditacion,
  type NuevaMedicion,
  type NuevaUnidad,
  type NuevoDiametroMinimo,
  presentarEvidencia,
  type ResolucionDeEvidencia,
  registrarUnidad,
  resolverEvidencia,
  retirarAcreditacion,
  revocarEvidencia,
  urlDeLaEvidencia,
} from "../aplicacion/index.ts";
import { erroresDeCarga, erroresDeEscritura, erroresDeLectura, erroresSinEntrada, parametroId } from "./esquemas.ts";
import * as esquemas from "./esquemasDeFiscalizacion.ts";

const EVIDENCIAS = "/acceso/evidencias";
const ACREDITACIONES = "/acceso/acreditaciones";
const UNIDADES = "/acceso/material-rodante";
const MINIMOS = "/acceso/diametros-minimos";

type PorId = { Params: { id: string } };
type CuerpoDeEvidencia = {
  condicion: string;
  venceEl?: string | null;
  responsable: string;
  archivo: { tipo: string; contenido: string };
};

const leer = (recurso: string) => ({
  permiso: { accion: "leer", recurso: `acceso.${recurso}` } satisfies PermisoDeRuta,
});
const escribir = (recurso: string) => ({
  permiso: { accion: "escribir", recurso: `acceso.${recurso}` } satisfies PermisoDeRuta,
});

const evidenciaDe = ({ archivo, ...resto }: CuerpoDeEvidencia) => ({
  ...resto,
  archivo: { tipo: archivo.tipo, contenido: Buffer.from(archivo.contenido, "base64") },
});

export function rutasDeFiscalizacion(app: FastifyInstance, dependencias: DependenciasDeAcceso): void {
  /** Lo común de cada ruta: el esquema con sus textos y sus errores. */
  const tags = ["Acceso abierto"];
  const lectura = (summary: string, description: string, respuesta: object) => ({
    summary,
    description,
    tags,
    response: { 200: respuesta, ...erroresDeLectura },
  });
  const escritura = (summary: string, description: string, body: object, respuesta: object, estado: 200 | 201) => ({
    summary,
    description,
    tags,
    body,
    response: { [estado]: respuesta, ...erroresDeEscritura },
  });
  // El archivo va en base64 dentro del JSON: un tercio más. Sin el tope del almacén, el de Fastify.
  const { tamanoMaximoDeArchivo: maximo } = dependencias;
  const conArchivo = maximo === undefined ? {} : { bodyLimit: Math.ceil(maximo / 3) * 4 + 64 * 1024 };

  app.get<PorId>(
    "/acceso/operadores/:id/aptitud",
    {
      config: leer("operador"),
      schema: {
        ...lectura(
          "Si un operador es apto para circular, con cada condición y lo que le falta (REQ-ACC-020)",
          "Contrato 7.2.6.1 a 7.2.6.3; técnico 5.6.3 y 5.6.4. Se calcula en el momento, con sus evidencias vigentes.",
          esquemas.aptitud,
        ),
        params: parametroId,
      },
    },
    (request) => leerAptitud(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<PorId & { Querystring: { unidades: string } }>(
    "/acceso/operadores/:id/formacion",
    {
      config: leer("operador"),
      schema: {
        ...lectura(
          "Si una formación del operador se puede declarar apta por su material rodante (REQ-ACC-021)",
          "Técnico 5.4.3.1, 5.6.3 y 27.8.2. No lo es si a alguna unidad le falta algo o no está registrada.",
          esquemas.formacion,
        ),
        params: parametroId,
        querystring: esquemas.formacionPedida,
      },
    },
    (request) =>
      evaluarFormacion(dependencias, usuarioDe(request), request.params.id, request.query.unidades.split(",")),
  );

  for (const [ruta, de] of [
    ["/acceso/operadores", "operadorId"],
    [UNIDADES, "unidadId"],
  ] as const) {
    app.post<PorId & { Body: CuerpoDeEvidencia }>(
      `${ruta}/:id/evidencias`,
      {
        ...conArchivo,
        config: escribir("evidencia"),
        schema: {
          ...escritura(
            de === "operadorId"
              ? "Presenta la evidencia de una condición del operador (REQ-ACC-020)"
              : "Presenta la evidencia de una condición de la unidad (REQ-ACC-021)",
            "La adjunta un usuario operador de esa empresa, o el concesionario. Cuenta desde que el concesionario la acepta.",
            esquemas.nuevaEvidencia,
            esquemas.evidencia,
            201,
          ),
          response: { 201: esquemas.evidencia, ...erroresDeEscritura, ...erroresDeCarga },
          params: parametroId,
        },
      },
      async (request, reply) => {
        const { id } = request.params;
        const dueno = de === "operadorId" ? { operadorId: id } : { unidadId: id };
        const creada = await presentarEvidencia(dependencias, usuarioDe(request), dueno, evidenciaDe(request.body));
        return reply.status(201).header("location", `${EVIDENCIAS}/${creada.id}`).send(creada);
      },
    );
  }

  app.get<{ Querystring: FiltroDeEvidencias }>(
    EVIDENCIAS,
    {
      config: leer("evidencia"),
      schema: {
        ...lectura(
          "Evidencias que el usuario puede ver (REQ-ACC-020 y REQ-ACC-021)",
          "El operador ve las suyas; el filtro del alcance va en la consulta.",
          esquemas.paginaDeEvidencias,
        ),
        querystring: esquemas.filtroDeEvidencias,
      },
    },
    (request) => listarEvidencias(dependencias, usuarioDe(request), request.query),
  );

  app.get<PorId>(
    `${EVIDENCIAS}/:id`,
    {
      config: leer("evidencia"),
      schema: { ...lectura("Una evidencia", "404 si es de otro operador.", esquemas.evidencia), params: parametroId },
    },
    (request) => leerEvidencia(dependencias, usuarioDe(request), request.params.id),
  );

  app.get<PorId>(
    `${EVIDENCIAS}/:id/archivo`,
    {
      config: leer("evidencia"),
      schema: {
        ...lectura(
          "URL temporal del archivo de una evidencia",
          "Para el operador, solo de lo que cargó su empresa. Puede tener datos de personas (Ley 25.326): cada pedido queda " +
            "auditado antes de responder.",
          esquemas.urlDelArchivo,
        ),
        params: parametroId,
      },
    },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      return urlDeLaEvidencia(dependencias, usuarioDe(request), request.params.id, request.log);
    },
  );

  // Es POST porque cada lectura deja un registro y el motivo viaja en el cuerpo, no en la dirección ni en los logs.
  app.post<PorId & { Body: { motivo: string } }>(
    `${EVIDENCIAS}/:id/archivo/lecturas`,
    {
      config: { permiso: { rol: "datos_reservados", accion: "leer", recurso: "acceso.evidencia" } },
      schema: {
        ...escritura(
          "URL temporal del archivo de una evidencia, para el concesionario",
          "Exige el rol de datos reservados y un motivo (Ley 25.326), que se guarda reservado: la auditoría lleva su id.",
          esquemas.lecturaDelArchivo,
          esquemas.urlDelArchivo,
          200,
        ),
        params: parametroId,
      },
    },
    async (request, reply) => {
      reply.header("cache-control", "no-store");
      const { params, body, log } = request;
      return leerArchivoDeLaEvidencia(dependencias, usuarioDe(request), params.id, body, log);
    },
  );

  app.post<PorId & { Body: ResolucionDeEvidencia }>(
    `${EVIDENCIAS}/:id/resolucion`,
    {
      config: escribir("evidencia"),
      schema: {
        ...escritura(
          "Acepta o rechaza una evidencia (REQ-ACC-020 y REQ-ACC-021)",
          "Solo el concesionario (contrato 7.2.6.1). Aceptar la última que faltaba pasa al operador a «apto».",
          esquemas.resolucion,
          esquemas.evidencia,
          200,
        ),
        params: parametroId,
      },
    },
    (request) => resolverEvidencia(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<PorId & { Body: { motivo: string } }>(
    `${EVIDENCIAS}/:id/revocacion`,
    {
      config: escribir("evidencia"),
      schema: {
        ...escritura(
          "Deja sin efecto una evidencia aceptada: la condición no se cumple (REQ-ACC-020 y REQ-ACC-021)",
          "Solo el concesionario. Pasa al operador a «no apto» en el acto; para volver hace falta evidencia nueva.",
          esquemas.revocacion,
          esquemas.evidencia,
          200,
        ),
        params: parametroId,
      },
    },
    (request) => revocarEvidencia(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.get(
    ACREDITACIONES,
    {
      config: leer("acreditacion"),
      schema: {
        summary: "Acreditaciones que se suman a las seis condiciones (REQ-ACC-020)",
        description: "Técnico 5.6.4. Las ve todo usuario: son lo que se le exige a un operador.",
        tags,
        response: { 200: esquemas.acreditaciones, ...erroresSinEntrada },
      },
    },
    () => listarAcreditaciones(dependencias),
  );

  app.post<{ Body: NuevaAcreditacion }>(
    ACREDITACIONES,
    {
      config: escribir("acreditacion"),
      schema: escritura(
        "Exige a todos los operadores una acreditación más (REQ-ACC-020)",
        "Solo el concesionario (técnico 5.6.4). Rige desde mañana o después.",
        esquemas.nuevaAcreditacion,
        esquemas.acreditacion,
        201,
      ),
    },
    async (request, reply) =>
      reply.status(201).send(await exigirAcreditacion(dependencias, usuarioDe(request), request.body)),
  );

  app.post<PorId & { Body: { motivo: string } }>(
    `${ACREDITACIONES}/:id/retiro`,
    {
      config: escribir("acreditacion"),
      schema: {
        ...escritura(
          "Deja de exigir una acreditación (REQ-ACC-020)",
          "Solo el concesionario. Su código no se vuelve a usar.",
          esquemas.retiro,
          esquemas.acreditacion,
          200,
        ),
        params: parametroId,
      },
    },
    (request) => retirarAcreditacion(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.get<{ Querystring: FiltroDeUnidades }>(
    UNIDADES,
    {
      config: leer("unidad"),
      schema: {
        ...lectura(
          "Material rodante que el usuario puede ver, con lo que le falta a cada unidad (REQ-ACC-021)",
          "El operador ve el suyo; el filtro del alcance va en la consulta.",
          esquemas.paginaDeUnidades,
        ),
        querystring: esquemas.filtroDeUnidades,
      },
    },
    (request) => listarUnidades(dependencias, usuarioDe(request), request.query),
  );

  app.post<{ Body: NuevaUnidad }>(
    UNIDADES,
    {
      config: escribir("unidad"),
      schema: escritura(
        "Registra una unidad de un operador, con su tara (REQ-ACC-021)",
        "Solo el concesionario. Queda sin habilitar hasta tener sus evidencias aceptadas y su rueda medida.",
        esquemas.nuevaUnidad,
        esquemas.unidad,
        201,
      ),
    },
    async (request, reply) => {
      const creada = await registrarUnidad(dependencias, usuarioDe(request), request.body);
      return reply.status(201).header("location", `${UNIDADES}/${creada.id}`).send(creada);
    },
  );

  app.get<PorId>(
    `${UNIDADES}/:id`,
    {
      config: leer("unidad"),
      schema: {
        ...lectura("Una unidad, con lo que le falta", "404 si es de otro operador.", esquemas.unidad),
        params: parametroId,
      },
    },
    (request) => leerUnidad(dependencias, usuarioDe(request), request.params.id),
  );

  app.post<PorId & { Body: CorreccionDeUnidad }>(
    `${UNIDADES}/:id/correccion`,
    {
      config: escribir("unidad"),
      schema: {
        ...escritura(
          "Corrige el tipo y la tara de una unidad (REQ-ACC-021)",
          "Solo el concesionario. La auditoría guarda lo que decía.",
          esquemas.correccionDeUnidad,
          esquemas.unidad,
          200,
        ),
        params: parametroId,
      },
    },
    (request) => corregirUnidad(dependencias, usuarioDe(request), request.params.id, request.body),
  );

  app.post<PorId & { Body: NuevaMedicion }>(
    `${UNIDADES}/:id/mediciones`,
    {
      config: escribir("unidad"),
      schema: {
        ...escritura(
          "Registra una medición de rueda (REQ-ACC-021)",
          "Solo el concesionario (técnico 27.8.2). Vale la de fecha más reciente.",
          esquemas.nuevaMedicion,
          esquemas.unidad,
          201,
        ),
        params: parametroId,
      },
    },
    async (request, reply) =>
      reply.status(201).send(await medirRueda(dependencias, usuarioDe(request), request.params.id, request.body)),
  );

  app.get(
    MINIMOS,
    {
      config: leer("diametro-minimo"),
      schema: {
        summary: "Diámetros mínimos de rueda configurados (REQ-ACC-021)",
        description: "Técnico 27.8.2. Los ve todo usuario: son lo que se le exige a un operador.",
        tags,
        response: { 200: esquemas.diametrosMinimos, ...erroresSinEntrada },
      },
    },
    () => listarDiametrosMinimos(dependencias),
  );

  app.post<{ Body: NuevoDiametroMinimo }>(
    MINIMOS,
    {
      config: escribir("diametro-minimo"),
      schema: escritura(
        "Fija el diámetro mínimo de rueda de un tipo de unidad (REQ-ACC-021)",
        "Solo el concesionario, con la norma de la que sale: el pliego no trae el número (técnico 27.8.2).",
        esquemas.nuevoDiametroMinimo,
        esquemas.diametroMinimo,
        201,
      ),
    },
    async (request, reply) =>
      reply.status(201).send(await fijarDiametroMinimo(dependencias, usuarioDe(request), request.body)),
  );
}
