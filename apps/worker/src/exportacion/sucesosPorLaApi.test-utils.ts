// Escenario de los tests de la exportación completa (T1-469): un valor único y reconocible en cada texto libre de sucesos,
// cargado por las rutas del módulo con la credencial `crm_app`, como en producción (ADR 0006 y 0011). Ningún valor se
// escribe directo en la base. La red ferroviaria es un puerto en memoria (ADR 0009 §2): dice que toda ubicación está
// concesionada. Suma un reclamo de ambiente, con quien lo hace: lo que otro módulo marca `reservado` y también audita.
import { randomBytes, randomInt } from "node:crypto";
import { crearPluginDeAmbiente } from "@crm/ambiente/http";
import { configuracionDesdeEntorno, crearAlmacen } from "@crm/archivos";
import { sql } from "@crm/db";
import { type Cargo, crearVerificador, identidad, SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { crearEmisorDePrueba } from "@crm/identidad/pruebas";
import { aProblema, ErrorDeDominio } from "@crm/nucleo";
import { darDeAltaLinea, darDeAltaRamal, registrarEje, registrarPuntoFijo } from "@crm/red";
import { crearPluginDeSucesos } from "@crm/sucesos/http";
import Fastify from "fastify";
import { EMPRESA, type EntornoDeExportacion } from "./pruebas.test-utils.ts";

type DependenciasDeSucesos = Parameters<typeof crearPluginDeSucesos>[0];
type DependenciasDeAmbiente = Parameters<typeof crearPluginDeAmbiente>[0];

/** El día de los sucesos, y uno con el primer semestre de la concesión ya cerrado, para emitir su registro. */
const EL_DIA = "2027-07-08T12:00:00-03:00";
const CON_EL_SEMESTRE_CERRADO = "2027-09-10T12:00:00-03:00";

const USUARIO: Usuario = {
  id: "u-exportacion-sucesos",
  nombre: "Concesionario",
  empresa: EMPRESA,
  roles: ["concesionario", "datos_reservados"],
  alcance: { empresas: SIN_RESTRICCION, lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};

const red = {
  tramo: async (_: unknown, { ramal, km, fecha }: { ramal: string; km: number; fecha: string }) => ({
    ramal,
    km,
    fecha,
    dentro: true,
    tramo: {
      tramoId: `tra-${ramal}`,
      versionId: `ver-${ramal}`,
      linea: "belgrano",
      ramal,
      kmDesde: 0,
      kmHasta: 600,
      origen: { tipo: "anexo-i", linea: "belgrano", pagina: 1, fila: 1 },
      vigenteDesde: "2027-03-01",
      vigenteHasta: null,
    },
  }),
  jurisdiccion: async () => null,
  pasoANivel: async () => null,
  pasosANivelCercanos: async () => [],
} as unknown as DependenciasDeSucesos["consultasDeRed"];

/** Una palabra que no está en ningún otro lado: solo letras, así ningún formato la escapa y no parece un documento. */
export const palabra = () => `zq${Array.from({ length: 14 }, () => String.fromCharCode(97 + randomInt(26))).join("")}`;

export type TextosDeSucesos = {
  /** Por `tabla.campo`, como lo escribe `TEXTOS_LIBRES`: los valores que se cargaron en ese campo. */
  porCampo: Map<string, string[]>;
  /** Los nombres y los legajos de los formularios /02 y /05, del padrón y de las personas del suceso. */
  personal: string[];
  /** Quien hizo un reclamo de la comunidad en ambiente y su contacto: los del alta, que se editaron, y los que quedaron. */
  reclamo: { anteriores: string[]; vigentes: string[] };
  /** El fundamento del descarte de un hecho relevante: la auditoría lo referencia, sin copiarlo (REQ-SUC-006, T1-532). */
  fundamentoDelDescarte: string;
};

export async function cargarTextosDeSucesos(entorno: EntornoDeExportacion): Promise<TextosDeSucesos> {
  const { base, s3 } = entorno;
  const almacen = crearAlmacen(
    configuracionDesdeEntorno({
      ARCHIVOS_S3_ENDPOINT: s3.endpoint,
      ARCHIVOS_S3_ACCESS_KEY_ID: s3.accessKeyId,
      ARCHIVOS_S3_SECRET_ACCESS_KEY: s3.secretAccessKey,
      ARCHIVOS_S3_BUCKET: `crm-sucesos-${randomBytes(4).toString("hex")}`,
      ARCHIVOS_RETENCION_DIAS: "1",
    }),
  );
  await almacen.prepararBucket();

  let hora = EL_DIA;
  const emisor = await crearEmisorDePrueba();
  const app = Fastify();
  app.setErrorHandler((error, request, reply) => {
    // Un pedido mal armado en el escenario o un error del código: que se vea la causa.
    if (!(error instanceof ErrorDeDominio)) console.error(request.method, request.url, error);
    const problema = aProblema(error, { instance: request.url });
    reply.status(problema.status).send(problema);
  });
  await app.register(identidad, {
    verificar: crearVerificador({
      emisor: emisor.emisor,
      audiencia: emisor.audiencia,
      claves: emisor.claves,
      empresaConcesionaria: EMPRESA,
    }),
    auditarConsulta: async () => {},
  });
  const comunes = {
    almacen,
    concesion: { tomaDePosesion: new Date("2027-03-01T00:00:00-03:00"), finDeConcesion: "2077-02-28" },
    reloj: { ahora: () => new Date(hora) },
  };
  await app.register(
    crearPluginDeSucesos({
      ...comunes,
      db: base.dbApp as unknown as DependenciasDeSucesos["db"],
      consultasDeRed: red,
    }),
  );
  await app.register(crearPluginDeAmbiente({ ...comunes, db: base.dbApp as unknown as DependenciasDeAmbiente["db"] }));

  const porCampo = new Map<string, string[]>();
  const anotar = (campo: string, valor: string) => {
    porCampo.set(campo, [...(porCampo.get(campo) ?? []), valor]);
    return valor;
  };
  /** Un valor nuevo para cada campo. Las palabras de alrededor son las que piden los largos mínimos. */
  const texto = (...campos: string[]) => {
    const valor = palabra();
    for (const campo of campos) anotar(campo, valor);
    return `Detalle de ${valor} en el lugar`;
  };
  const personal: string[] = [];
  const dato = () => {
    const valor = palabra();
    personal.push(valor);
    return valor;
  };

  const pedir = async (metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: object, quien = USUARIO) => {
    const respuesta = await app.inject({
      method: metodo,
      url,
      headers: { authorization: `Bearer ${await emisor.tokenDe(quien)}` },
      ...(cuerpo ? { payload: cuerpo } : {}),
    });
    if (respuesta.statusCode >= 300) throw new Error(`${metodo} ${url}: ${respuesta.statusCode} ${respuesta.body}`);
    return respuesta.json();
  };
  const crear = (url: string, cuerpo: object, quien?: Usuario) => pedir("POST", url, cuerpo, quien);
  const editar = (url: string, cuerpo: object) => pedir("PATCH", url, cuerpo);

  const archivo = () => ({
    tipo: "application/pdf",
    contenido: Buffer.concat([Buffer.from("%PDF-1.7\n"), randomBytes(64)]).toString("base64"),
  });
  const alta = (cambios: object = {}) =>
    crear("/sucesos", {
      linea: "belgrano",
      ramal: "c3",
      km: 210.5,
      horaSuceso: "2027-07-08T06:00:00-03:00",
      horaConocimiento: "2027-07-08T06:10:00-03:00",
      clase: "accidente",
      categoria: "otros",
      subtipo: "vandalismo_hurto",
      gravedad: "accidente_leve",
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 1 },
      conTerceros: true,
      interrumpe: false,
      ...cambios,
    });

  async function delSuceso() {
    const { id } = await alta({
      afectaViaPrincipal: true,
      marcas: { incendio: false, derrame: false, danoAmbiental: false },
      conductor: { legajo: dato() },
      jefeTren: { legajo: dato() },
      origen: "Tucumán",
      destino: "Rosario",
      danosViaM: 3,
      locomotora: "GT22 9015",
      accesoVehicular: true,
      magnitud: { vagones: [], detalle: texto("sucesos.magnitud.detalle") },
      // Se edita más abajo: el valor anterior va a su tabla.
      otrosDatos: texto("textos_de_la_auditoria.texto"),
      noAplica: [
        { dato: "clima", fundamento: texto("sucesos.no_aplica[].fundamento") },
        { dato: "tren", fundamento: texto("sucesos.no_aplica[].fundamento") },
      ],
    });
    await crear(`/sucesos/${id}/personas`, { rol: "testigo", nombre: dato(), documento: dato(), contacto: dato() });

    await crear(`/sucesos/${id}/expediente`, { conOperador: false, conDanos: false, pasoANivel: null });
    const formularios: { tipo: string; firmas: Cargo[] }[] = [
      { tipo: "informe_descarrilamiento", firmas: ["jefe_via_y_obras", "jefe_mecanica"] },
      { tipo: "informe_incidente", firmas: ["referente_so"] },
    ];
    for (const { tipo, firmas } of formularios) {
      const contenido = () => ({ conductor: `Nombre ${dato()}`, legajo_conductor: dato() });
      const documento = await crear(`/sucesos/${id}/expediente/documentos`, { tipo, contenido: contenido() });
      await crear(`/sucesos/documentos/${documento.id}/versiones`, {
        contenido: contenido(),
        motivo: texto("versiones_de_documento.motivo"),
      });
      for (const cargo of firmas) {
        const quien: Usuario = { ...USUARIO, id: `u-${cargo}`, cargos: [{ cargo }] };
        await crear(`/sucesos/documentos/${documento.id}/firmas`, { firmante: cargo, version: 2 }, quien);
      }
    }

    await crear(`/sucesos/${id}/evidencias`, {
      archivo: archivo(),
      capturadaEn: "2027-07-08T06:30:00-03:00",
      autor: `testigo:${anotar("evidencias_del_suceso.autor", palabra())}`,
      nombreDeArchivo: texto("evidencias_del_suceso.nombre_de_archivo"),
      descripcion: texto("evidencias_del_suceso.descripcion"),
    });
    const dano = await crear(`/sucesos/${id}/dano`, { descripcion: texto("danos_de_terceros.descripcion") });
    await crear(`/sucesos/danos/${dano.id}/bienes`, {
      tipo: "cerco",
      descripcion: texto("bienes_afectados_del_dano.descripcion"),
      km: 210.5,
    });

    const { comunicaciones } = await pedir("GET", `/sucesos/${id}/comunicaciones`);
    await crear(`/sucesos/${id}/comunicaciones`, {
      tipo: "hecho_relevante",
      huella: comunicaciones.find((c: { tipo: string }) => c.tipo === "hecho_relevante").huella,
      canal: "correo_electronico",
      enviadaEn: "2027-07-08T11:30:00-03:00",
      envios: ["concedente", "cnrt"].map((destino) => ({
        destino,
        destinatario: texto("comunicaciones_del_suceso.destinatario"),
        constancia: texto("comunicaciones_del_suceso.constancia"),
      })),
    });
    // El asunto y el texto los arma el sistema con los datos del suceso: se buscan sus renglones.
    const { rows } = await sql<{ asunto: string; texto: string }>`
      select asunto, texto from sucesos.comunicaciones_del_suceso where suceso_id = ${id}`.execute(base.db);
    for (const fila of rows) {
      for (const campo of ["asunto", "texto"] as const) {
        const renglones = fila[campo].split("\n").filter((r) => r.length > 20 && !r.includes('"'));
        for (const renglon of renglones) anotar(`comunicaciones_del_suceso.${campo}`, renglon);
      }
    }
    await crear(`/sucesos/${id}/avisos`, {
      tipo: "derivacion",
      destino: "policia",
      destinatario: texto("avisos_del_suceso.destinatario"),
      canal: "telefono",
      enviadoEn: "2027-07-08T06:20:00-03:00",
      texto: "Pedrada al tren",
    });
    await crear(`/sucesos/${id}/validaciones-de-difusion`, { destino: "operadores_ramal", texto: "Corte de vía" });
    await crear(`/sucesos/${id}/convenio-de-pasajeros`, { convenio: "salta-2025", tren: "Tren 101" });
    const demanda = await crear(`/sucesos/${id}/demandas`, {
      tipo: "reclamo",
      referencia: texto("demandas_del_suceso.referencia"),
      recibidaEn: "2027-07-08T09:00:00-03:00",
    });
    await crear(`/sucesos/demandas/${demanda.id}/aviso`, {
      enviadoEn: "2027-07-08T10:00:00-03:00",
      medio: "carta_documento",
      destinatario: texto("demandas_del_suceso.aviso_destinatario"),
      copia: { nombre: texto("demandas_del_suceso.copia_nombre"), huella: "a".repeat(64) },
      constancia: { referencia: texto("demandas_del_suceso.constancia_referencia"), huella: "b".repeat(64) },
    });

    const informe = await crear(`/sucesos/${id}/investigacion`, {
      causas: [texto("informes_de_investigacion.causas[]"), texto("informes_de_investigacion.causas[]")],
      conclusiones: texto("informes_de_investigacion.conclusiones"),
    });
    await crear(`/sucesos/${id}/medidas`, {
      origen: "investigacion",
      descripcion: texto("medidas_del_suceso.descripcion"),
      responsable: texto("medidas_del_suceso.responsable"),
      vence: "2027-08-31",
    });
    await crear(`/sucesos/investigaciones/${informe.id}/firma`, { version: 1 });
    const medida = await crear(`/sucesos/${id}/medidas`, {
      origen: "otra_autoridad",
      autoridad: texto("medidas_del_suceso.autoridad"),
      descripcion: texto("medidas_del_suceso.descripcion"),
      responsable: texto("medidas_del_suceso.responsable"),
      vence: "2027-08-31",
    });
    await crear(`/sucesos/medidas/${medida.id}/evidencias`, {
      archivo: archivo(),
      capturadaEn: "2027-07-08T09:00:00-03:00",
    });
    await crear(`/sucesos/medidas/${medida.id}/cumplimiento`, { cumplidaEn: "2027-07-08T10:00:00-03:00", version: 1 });
    await crear(`/sucesos/medidas/${medida.id}/verificacion`, {
      verificadaEn: "2027-07-08T11:00:00-03:00",
      evaluacionDeEficacia: texto("medidas_del_suceso.evaluacion_de_eficacia"),
      version: 2,
    });

    const editado = await editar(`/sucesos/${id}`, { version: 1, otrosDatos: texto("sucesos.otros_datos") });
    const informado = await crear(`/sucesos/${id}/informar`, { version: editado.version });
    await crear(`/sucesos/${id}/normalizacion`, {
      normalizadoEn: "2027-07-08T08:00:00-03:00",
      version: informado.version,
      sinPrecaucion: { fundamento: texto("normalizaciones_del_suceso.fundamento_sin_precaucion") },
    });
    return id as string;
  }

  /** Un hecho relevante descartado, con una investigación que no necesita medidas. */
  async function delDescartado() {
    const { id, version } = await alta();
    const fundamento = texto("sucesos.descarte_de_hecho_relevante", "relojes_del_suceso.fundamento_del_descarte");
    await crear(`/sucesos/${id}/hecho-relevante/descarte`, { fundamento, version });
    await crear(`/sucesos/${id}/investigacion`, {
      causas: [texto("informes_de_investigacion.causas[]")],
      conclusiones: texto("informes_de_investigacion.conclusiones"),
      fundamentoSinMedidas: texto("informes_de_investigacion.fundamento_sin_medidas"),
    });
  }

  async function delPlan() {
    const plan = "/sucesos/plan-de-respuesta";
    const linea = "belgrano";
    const cambio = await crear(`${plan}/cambios-significativos`, {
      linea,
      tipo: "operacion",
      descripcion: texto("cambios_significativos_del_pre.descripcion"),
      ocurridoEl: "2027-05-02",
    });
    const version = await crear(`${plan}/versiones`, {
      linea,
      titulo: "Plan de respuesta",
      documento: "PRE-1",
      revisadaEl: "2027-06-01",
      motivo: texto("versiones_del_pre.motivo"),
      responsable: texto("versiones_del_pre.responsable"),
      vigenteDesde: "2027-06-10",
      cambiosAtendidos: [cambio.id],
    });
    await crear(`${plan}/versiones/${version.id}/coordinaciones`, {
      operador: "Operador Norte",
      coordinadaEl: "2027-06-05",
      constancia: texto("coordinaciones_del_pre.constancia"),
    });
    await crear("/sucesos/contactos-de-emergencia", {
      linea,
      ramal: "c3",
      tipo: "centro_de_control",
      nombre: "Centro de control",
      telefono: anotar("contactos_de_emergencia.telefono", palabra()),
      canalAlternativo: texto("contactos_de_emergencia.canal_alternativo"),
    });
    const accion = (evidencia: boolean) => ({
      descripcion: texto("simulacros_del_pre.acciones[].descripcion"),
      responsable: texto("simulacros_del_pre.acciones[].responsable"),
      vence: "2027-08-01",
      estado: evidencia ? "cumplida" : "pendiente",
      evidencia: evidencia
        ? { referencia: texto("simulacros_del_pre.acciones[].evidencia.referencia"), huella: "c".repeat(64) }
        : null,
    });
    await crear(`${plan}/simulacros`, {
      linea,
      ramal: "c3",
      km: 120.5,
      fecha: "2027-05-10",
      escenario: "Derrame",
      participantes: [{ tipo: "organismo", nombre: texto("simulacros_del_pre.participantes[].nombre") }],
      resultados: texto("simulacros_del_pre.resultados"),
      acciones: [accion(true), accion(false)],
    });
    const legajo = dato();
    await crear(`${plan}/personal`, { linea, legajo, nombre: dato(), categoria: "operativo" });
    await crear(`${plan}/capacitaciones`, {
      linea,
      fecha: "2027-05-02",
      contenido: "Roles",
      instructor: texto("capacitaciones_del_pre.instructor"),
      asistentes: [legajo],
      constancia: texto("capacitaciones_del_pre.constancia"),
    });
  }

  /** Dos exportaciones con los reservados y una lectura, que quedan en la auditoría, y los documentos para la CNRT. */
  async function delUso(id: string) {
    await crear(`/sucesos/${id}/exportacion`, {
      autoridad: texto("textos_de_la_auditoria.texto"),
      motivo: texto("textos_de_la_auditoria.texto"),
      incluirReservados: true,
      formato: "csv",
    });
    await pedir("GET", "/sucesos/exportacion?formato=csv");
    await crear(`/sucesos/${id}/datos-reservados/lecturas`, { motivo: texto("textos_de_la_auditoria.texto") });
    hora = CON_EL_SEMESTRE_CERRADO;
    const corte = "2027-09-10T11:00:00-03:00";
    const documento = { linea: "belgrano", corte };
    await crear("/sucesos/documentos-a-la-cnrt", { ...documento, tipo: "registro_semestral", periodo: "1" });
    await crear("/sucesos/documentos-a-la-cnrt", { ...documento, tipo: "parte_diario", periodo: "2027-09-09" });
  }

  const reclamo: TextosDeSucesos["reclamo"] = { anteriores: [palabra(), palabra()], vigentes: [palabra(), palabra()] };
  async function delReclamo() {
    // Ambiente comprueba el ramal en el esquema `red`, que la aplicación solo lee: lo siembra la dueña de la base.
    await base.db.transaction().execute(async (trx) => {
      await darDeAltaLinea(trx, { codigo: "belgrano", nombre: "Belgrano Cargas" });
      await darDeAltaRamal(trx, { id: "c3", linea: "belgrano", nombre: "Ramal C3" });
      const [ramal, vigenteDesde, lon] = ["c3", "2027-03-01", -65.2] as const;
      const vertices: [number, number][] = [
        [lon, -26.8],
        [lon, -26.7],
      ];
      await registrarEje(trx, { ramal, vertices, vigenteDesde });
      await registrarPuntoFijo(trx, { ramal, km: 0, ubicacion: { wgs84: { lon, lat: -26.8 } }, vigenteDesde });
      await registrarPuntoFijo(trx, { ramal, km: 11, ubicacion: { wgs84: { lon, lat: -26.7 } }, vigenteDesde });
    });
    const quien = ([reclamante, contacto]: string[]) => ({ reclamante, contacto });
    const { id, version } = await crear("/ambiente/gestion-social/reclamos", {
      recibidoEl: "2027-07-08",
      linea: "belgrano",
      ramal: "c3",
      km: 2.5,
      canal: "nota",
      descripcion: "Ruido nocturno de las cuadrillas",
      ...quien(reclamo.anteriores),
    });
    await editar(`/ambiente/gestion-social/reclamos/${id}`, { version, ...quien(reclamo.vigentes) });
  }

  try {
    await delReclamo();
    const id = await delSuceso();
    await delDescartado();
    await delPlan();
    await delUso(id);
  } finally {
    await app.close();
  }
  const [fundamentoDelDescarte = ""] = porCampo.get("sucesos.descarte_de_hecho_relevante") ?? [];
  return { porCampo, personal, reclamo, fundamentoDelDescarte };
}
