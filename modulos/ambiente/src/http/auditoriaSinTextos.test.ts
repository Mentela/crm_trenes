// Ningún texto que pueda nombrar a una persona queda en la auditoría ni en los eventos de ambiente (T1-498; REQ-PLA-003 y
// REQ-PLA-011; Ley 25.326, arts. 4, 9 y 10; técnico 9.2.6). Carga por la API un valor conocido en cada campo reservado,
// lo edita donde se puede y lo busca en toda la auditoría y en todo el outbox. Contra PostgreSQL y el almacén reales, con
// la API atendida como `crm_app` (ADR 0006 y 0011).
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { crearDb, exportarEsquemaCompleto, sql } from "@crm/db";
import { type Evento, quitarReservados } from "@crm/eventos";
import { SIN_RESTRICCION, type Usuario } from "@crm/identidad";
import { nuevoId, relojFijo } from "@crm/nucleo";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compruebaElCompromiso } from "../dominio/compromisoDeHuellas.ts";
import { AYUDA_RESERVADO, AYUDA_SIN_PERSONAS } from "../dominio/textosEnLaAuditoria.ts";
import { CONCESION, type Entorno, prepararEntorno } from "../entorno.test-utils.ts";
import { enBase64, jpegConExif } from "../pruebas.test-utils.ts";
import { crearSuscriptoresDeAmbiente } from "../worker.ts";

const A: Usuario = {
  id: "u-textos",
  nombre: "u-textos",
  empresa: "textos-sa",
  roles: ["concesionario"],
  alcance: { empresas: ["textos-sa"], lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION },
};
const CUIT = "20-20111222-3";

let entorno: Entorno;
let semilla = 0;

/** Cada texto cargado en un campo reservado: ninguno puede aparecer en la auditoría ni en los eventos. */
const secretos = new Set<string>();
const persona = (donde: string) => {
  const texto = `Zulma Reservada ${++semilla} de ${donde}`;
  secretos.add(texto);
  return texto;
};

const enUbicacion = { linea: "belgrano", ramal: "c3", km: 2.5 };
const pdf = () => ({
  tipo: "application/pdf",
  contenido: enBase64(new TextEncoder().encode(`%PDF-1.4\n% textos ${++semilla}\n%%EOF\n`)),
});
const foto = () => ({
  tipo: "image/jpeg",
  contenido: enBase64(
    jpegConExif({
      fechaHora: "2027:05:08 10:30:00",
      desfase: "-03:00",
      posicion: { lat: -26.75, lon: -65.2 },
      relleno: ++semilla,
    }),
  ),
});
const evidencia = (donde: string) => ({ ...foto(), descripcion: persona(donde) });

async function pedir(metodo: "GET" | "POST" | "PATCH", url: string, cuerpo?: object) {
  return entorno.app.inject({
    method: metodo,
    url: `/ambiente${url}`,
    headers: { authorization: `Bearer ${await entorno.token(A)}` },
    ...(cuerpo ? { payload: cuerpo } : {}),
  });
}

async function enviar(metodo: "POST" | "PATCH", url: string, cuerpo: object) {
  const respuesta = await pedir(metodo, url, cuerpo);
  expect([200, 201], `${metodo} ${url}: ${respuesta.body}`).toContain(respuesta.statusCode);
  return respuesta.json();
}
const versionDe = async (url: string): Promise<number> => (await pedir("GET", url)).json().version;
const crear = (url: string, cuerpo: object) => enviar("POST", url, cuerpo);
const editar = (url: string, cuerpo: object) => enviar("PATCH", url, cuerpo);

type Registro = {
  accion: string;
  recurso: string;
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> | null;
};
const auditoria = async () =>
  (
    await sql<Registro>`select accion, recurso, antes, despues from auditoria.registro order by secuencia`.execute(
      entorno.dbDuena,
    )
  ).rows;

/** Lo que dice la tabla para cada lugar que nombra `textosGuardados`. */
async function textosDe(valor: Record<string, unknown> | null | undefined) {
  const guardados = (valor?.textosGuardados ?? []) as { campo: string; id: string }[];
  const { rows } = await sql<{ id: string; texto: string }>`
    select id, texto from ambiente.textos_de_la_auditoria`.execute(entorno.dbDuena);
  return Object.fromEntries(guardados.map(({ campo, id }) => [campo, rows.find((r) => r.id === id)?.texto]));
}

async function abrirIncidente(empresa: string) {
  const db = crearDb<object>(entorno.base.pool);
  const datos = {
    sucesoId: `suc_${empresa}`,
    numero: "BEL-2027-0007",
    empresaId: empresa,
    ...enUbicacion,
    fueraDeLaConcesion: false,
    horaSuceso: "2027-04-10T10:00:00-03:00",
    marcas: { incendio: false, derrame: true, danoAmbiental: false },
  };
  const evento = {
    id: nuevoId("evt"),
    tipo: "sucesos.suceso-registrado",
    version: 1,
    ocurrido: new Date("2027-04-10T10:00:00-03:00"),
    datos,
    reservados: [],
  };
  for (const s of crearSuscriptoresDeAmbiente({ concesion: CONCESION })) {
    await db.transaction().execute((trx) => s.manejar(evento, trx));
  }
}

/** Los dos envíos a la AC, como los lee quien los puede ver: con su texto y sus huellas. */
let envios: { recurso: string; texto: string; textoHuella: string; huella: string }[];
let nombreDelSitio: string;
let inspeccionada: string;
let reclamo: { id: string };
let inicial: Record<"reclamante" | "contacto" | "descripcion", string>;
let editado: string;
let respuestaAlReclamo: string;

beforeAll(async () => {
  entorno = await prepararEntorno({ reloj: relojFijo("2027-05-10T12:00:00-03:00") });

  // Reclamos y registros sociales.
  inicial = {
    reclamante: persona("reclamante"),
    contacto: persona("contacto"),
    descripcion: persona("reclamo.descripcion"),
  };
  reclamo = await crear("/gestion-social/reclamos", {
    ...enUbicacion,
    ...inicial,
    recibidoEl: "2027-04-10",
    canal: "nota",
  });
  const unReclamo = `/gestion-social/reclamos/${reclamo.id}`;
  editado = persona("reclamante editado");
  await editar(unReclamo, { version: 1, reclamante: editado, contacto: persona("contacto editado") });
  respuestaAlReclamo = persona("respuesta");
  await crear(`${unReclamo}/respuesta`, { version: 2, respuesta: respuestaAlReclamo, respondidoEl: "2027-04-20" });
  await editar(unReclamo, { version: 3, estado: "cerrado" });
  const social = await crear("/gestion-social/registros", {
    ...enUbicacion,
    clase: "convenio",
    fecha: "2027-04-10",
    partes: [persona("partes"), persona("partes")],
    asunto: persona("asunto"),
    documento: { ...pdf(), clase: "convenio" },
  });
  await editar(`/gestion-social/registros/${social.id}`, {
    version: 1,
    partes: [persona("partes")],
    asunto: persona("asunto"),
  });

  // SGAS y legajos.
  const sgas = await crear("/sgas/versiones", {
    vigenteDesde: "2027-01-15",
    responsable: persona("sgas"),
    normasDeReferencia: ["Ley 25.675"],
    documento: pdf(),
  });
  await crear(`/sgas/versiones/${sgas.id}/presentacion`, {
    version: 1,
    presentadaEn: "2027-05-09T10:00:00-03:00",
    medio: "expediente_electronico",
    referencia: "EX-2027-1",
  });
  const legajo = await crear("/legajos", { razonSocial: persona("razonSocial"), cuit: CUIT, tipo: "contratista" });
  secretos.add(CUIT).add(CUIT.replaceAll("-", ""));
  await editar(`/legajos/${legajo.id}`, { version: 1, razonSocial: persona("razonSocial") });
  await crear(`/legajos/${legajo.id}/documentos`, {
    tipo: "seguro",
    descripcion: persona("documento del legajo"),
    venceEl: "2027-12-31",
    documento: pdf(),
  });
  await crear(`/legajos/${legajo.id}/asignaciones`, { destino: "inmueble", objeto: persona("asignacion.objeto") });

  // Licencia.
  const alcance = { tipo: "obra", linea: "belgrano", ramal: "c3" };
  const licencia = await crear("/licencias", {
    autoridad: "Secretaría de Ambiente",
    numero: "DIA-1/2027",
    alcance: { ...alcance, objeto: persona("licencia.objeto") },
    emitidaEl: "2026-06-01",
    venceEl: "2027-12-31",
    documento: pdf(),
  });
  await editar(`/licencias/${licencia.id}`, {
    version: 1,
    alcance: { ...alcance, objeto: persona("licencia.objeto") },
  });

  // Inspección con el legajo de su contratista, desvío y acción correctiva, que se muda con la inspección.
  const inspeccion = await crear("/inspecciones", {
    ...enUbicacion,
    sitio: "obra",
    sitioNombre: persona("sitioNombre"),
    realizadaEl: "2027-04-10",
    responsable: persona("inspeccion"),
    ambito: "obra",
    aspecto: "residuos",
    resultado: "no_conforme",
    observaciones: "Residuos fuera del contenedor",
    legajoId: legajo.id,
    evidencias: [evidencia("inspeccion.evidencias")],
  });
  const accion = await crear("/acciones-correctivas", {
    desvioId: inspeccion.desvioId,
    analisisDeCausa: persona("analisisDeCausa"),
    descripcion: persona("accion.descripcion"),
    responsable: persona("accion.responsable"),
    fechaImplementacion: "2027-05-20",
  });
  await editar(`/acciones-correctivas/${accion.id}`, { version: 1, responsable: persona("accion.responsable") });
  inspeccionada = inspeccion.id;
  nombreDelSitio = persona("sitioNombre");
  await editar(`/inspecciones/${inspeccion.id}`, {
    version: 1,
    ramal: "c14",
    sitioNombre: nombreDelSitio,
    responsable: persona("inspeccion.responsable"),
  });
  await crear(`/acciones-correctivas/${accion.id}/implementacion`, {
    version: 3,
    implementadaEl: "2027-05-01",
    evidencias: [evidencia("accion.evidencias")],
  });
  await crear(`/acciones-correctivas/${accion.id}/verificacion`, {
    version: 4,
    verificadaEl: "2027-05-09",
    resultado: "eficaz",
    observaciones: persona("verificacion.observaciones"),
  });

  // Pasivo a cargo, con su plan, que se muda con el pasivo.
  const detectado = {
    linea: "belgrano",
    ramal: "c3",
    kmInicio: 2.1,
    kmFin: 2.3,
    tipo: "derrame",
    descripcion: "Derrame de gasoil",
    detectadoEn: "2027-05-05T10:00:00-03:00",
  };
  const clasificar = async (clasificacion: string) => {
    const { id } = await crear("/pasivos-detectados", detectado);
    await crear(`/pasivos-detectados/${id}/clasificacion`, {
      clasificacion,
      fundamento: "Lo generó la obra",
      version: 1,
    });
    return id as string;
  };
  const pasivo = await clasificar("generado_por_obras_o_servicios");
  const plan = await crear("/remediaciones", {
    pasivoDetectadoId: pasivo,
    responsable: persona("remediacion.responsable"),
    acciones: persona("remediacion.acciones"),
    fechaComprometida: "2027-06-30",
  });
  await editar(`/remediaciones/${plan.id}`, { version: 1, responsable: persona("remediacion.responsable") });
  await editar(`/pasivos-detectados/${pasivo}`, { version: 2, ramal: "c14" });
  await crear(`/remediaciones/${plan.id}/cierre`, {
    version: 3,
    remediadoEl: "2027-05-09",
    fotos: [foto()],
    documentos: [{ ...pdf(), clase: "informe", descripcion: persona("remediacion.evidencias") }],
  });

  // Lo que se envía a la AC.
  const comunicado = await clasificar("preexistente_no_conocido");
  const envio = { enviadaEn: "2027-05-10T10:00:00-03:00", medio: "expediente_electronico", referencia: "EX-2027-2" };
  await crear(`/pasivos-detectados/${comunicado}/comunicacion`, {
    ...envio,
    texto: persona("comunicacion.texto"),
    version: 2,
  });
  await editar(`/pasivos-detectados/${comunicado}`, {
    version: await versionDe(`/pasivos-detectados/${comunicado}`),
    descripcion: "Derrame de gasoil, extendido",
  });
  const pedido = await crear("/pedidos-de-informacion", {
    recibidoEn: "2027-05-03T10:00:00-03:00",
    requirente: persona("requirente"),
    asunto: persona("pedido.asunto"),
    plazo: { cantidad: 10, unidad: "dias_habiles" },
  });
  const unPedido = `/pedidos-de-informacion/${pedido.id}`;
  await crear(`${unPedido}/documentos`, {
    origen: "subido",
    clase: "mapa",
    descripcion: persona("pedido.documentos"),
    documento: pdf(),
  });
  await editar(unPedido, {
    version: await versionDe(unPedido),
    requirente: persona("requirente"),
    asunto: persona("pedido.asunto"),
  });
  await crear(`${unPedido}/respuesta`, {
    ...envio,
    texto: persona("respuesta al pedido"),
    version: await versionDe(unPedido),
  });
  await editar(unPedido, { version: await versionDe(unPedido), requirente: persona("requirente") });

  envios = [
    {
      recurso: `ambiente.pasivo-detectado/${comunicado}`,
      ...(await pedir("GET", `/pasivos-detectados/${comunicado}`)).json().comunicacion,
    },
    { recurso: `ambiente.pedido-informacion/${pedido.id}`, ...(await pedir("GET", unPedido)).json().respuesta },
  ];

  // Incidente.
  await abrirIncidente(A.empresa);
  const [incidente] = (await pedir("GET", "/incidentes")).json().incidentes;
  const unIncidente = `/incidentes/${incidente.id}`;
  await crear(`${unIncidente}/evaluacion`, {
    version: 1,
    magnitud: "media",
    componentes: ["suelo"],
    descripcion: persona("evaluacion.descripcion"),
  });
  await crear(`${unIncidente}/medidas`, {
    version: 2,
    descripcion: persona("medida.descripcion"),
    responsable: persona("medida.responsable"),
    aplicadaEl: "2027-04-10",
    evidencias: [evidencia("medida.evidencias")],
  });
  await crear(`${unIncidente}/aviso-a-seguridad`, {
    version: 3,
    avisadoEn: "2027-04-10T10:20:00-03:00",
    destinatario: persona("destinatario"),
    medio: "telefono",
    constancia: persona("constancia"),
  });
  await crear(`${unIncidente}/cierre`, { version: 4 });

  // Retiro de residuos.
  const retiro = await crear("/residuos/retiros", {
    ...enUbicacion,
    obra: persona("retiro.obra"),
    tipo: "derivados_del_petroleo",
    cantidad: 200,
    unidad: "l",
    retiradoEl: "2027-04-10",
    transportista: persona("transportista"),
    destino: persona("destino"),
  });
  await editar(`/residuos/retiros/${retiro.id}`, {
    version: 1,
    obra: persona("retiro.obra"),
    transportista: persona("transportista"),
    destino: persona("destino"),
  });
  await crear(`/residuos/retiros/${retiro.id}/cierre`, { version: 2, dispuestoEl: "2027-04-12", certificado: pdf() });
}, 120_000);

afterAll(() => entorno?.cerrar());

describe("la auditoría y los eventos de ambiente, sin datos de personas", () => {
  it("REQ-PLA-003: quien reclama, su contacto, lo que dice y lo que se le contesta no están en la auditoría, y al editar no se pierde el valor anterior", async () => {
    const registros = (await auditoria()).filter((r) => r.recurso === `ambiente.reclamo/${reclamo.id}`);
    expect(registros.map((r) => r.accion)).toEqual(["crear", "modificar", "responder", "modificar"]);
    const [alta, edicion, respuesta] = registros;
    expect(alta?.despues).toMatchObject({
      id: reclamo.id,
      canal: "nota",
      reclamante: "[reservado]",
      contacto: "[reservado]",
      descripcion: "[reservado]",
      respuesta: null,
    });
    expect(await textosDe(alta?.despues)).toEqual(inicial);
    // El valor pisado sigue en la tabla y la edición lo nombra con el mismo id que el alta.
    expect(edicion?.antes?.textosGuardados).toEqual(alta?.despues?.textosGuardados);
    expect(await textosDe(edicion?.despues)).toMatchObject({ reclamante: editado, descripcion: inicial.descripcion });
    expect(respuesta?.despues).toMatchObject({ respuesta: "[reservado]", estado: "respondido" });
    expect(await textosDe(respuesta?.despues)).toMatchObject({ respuesta: respuestaAlReclamo });
  });

  it("REQ-PLA-003: ningún valor cargado en un campo reservado está en la auditoría ni en los eventos, y todos están en la tabla", async () => {
    const auditado = JSON.stringify(await auditoria());
    // El nombre de la obra o del obrador lo necesita el libro de obra: va en el evento declarado reservado, y nada más.
    const { rows: publicados } = await sql<{ tipo: string; reservados: string[]; datos: Evento["datos"] }>`
      select tipo, reservados, datos from eventos.outbox`.execute(entorno.dbDuena);
    const conReservados = publicados.filter((e) => e.reservados.length > 0);
    expect(conReservados.map((e) => [e.tipo, e.reservados])).toEqual([
      ["ambiente.inspeccion-ambiental-registrada", ["sitioNombre"]],
      ["ambiente.inspeccion-ambiental-actualizada", ["sitioNombre"]],
    ]);
    expect(conReservados[1]?.datos).toMatchObject({ inspeccionId: inspeccionada, sitioNombre: nombreDelSitio });
    const eventos = JSON.stringify(publicados.map((e) => quitarReservados(e.datos, e.reservados)));
    const { rows } = await sql<{ texto: string; empresa_id: string; registrado_por: string }>`
      select texto, empresa_id, registrado_por from ambiente.textos_de_la_auditoria`.execute(entorno.dbDuena);
    const guardados = new Set(rows.map((r) => r.texto));
    expect(secretos.size).toBeGreaterThan(40);
    for (const texto of secretos) {
      expect(auditado.includes(texto), `auditoría: ${texto}`).toBe(false);
      expect(eventos.includes(texto), `eventos: ${texto}`).toBe(false);
      // El CUIT se guarda sin guiones.
      if (texto !== CUIT) expect(guardados.has(texto), `tabla: ${texto}`).toBe(true);
    }
    // Cada texto una sola vez por registro, con su empresa y quién hizo el cambio.
    expect(new Set(rows.map((r) => `${r.empresa_id} ${r.registrado_por}`))).toEqual(
      new Set([`${A.empresa} usuario:${A.id}`]),
    );
  });

  // Ley 25.326, art. 4: con la huella de un texto corto se prueban nombres hasta que una da igual. La del conjunto se
  // calcula con la del texto y con datos que están a la vista, así que sirve para lo mismo.
  it("REQ-PLA-003: ni la huella de lo que se envió a la AC ni la del conjunto están en la auditoría ni en los eventos: va un compromiso, que se comprueba con la sal guardada", async () => {
    const registros = await auditoria();
    const { rows: publicados } = await sql<{ tipo: string; version: number; datos: Record<string, unknown> }>`
      select tipo, version, datos from eventos.outbox`.execute(entorno.dbDuena);
    const { rows: guardadas } = await sql<{ id: string; recurso: string; sal: string; huellas: Huellas }>`
      select id, recurso, sal, huellas from ambiente.huellas_de_la_auditoria`.execute(entorno.dbDuena);
    type Huellas = Record<string, string>;
    expect(guardadas).toHaveLength(envios.length);
    for (const { recurso, texto, textoHuella, huella } of envios) {
      expect(textoHuella).toBe(createHash("sha256").update(texto, "utf8").digest("hex"));
      for (const valor of [textoHuella, huella]) {
        expect(JSON.stringify(registros).includes(valor), `auditoría: ${recurso}`).toBe(false);
        expect(JSON.stringify(publicados).includes(valor), `eventos: ${recurso}`).toBe(false);
      }
      const fila = guardadas.find((g) => g.recurso === recurso);
      expect(fila?.huellas).toEqual({ texto: textoHuella, conjunto: huella });
      expect(JSON.stringify([registros, publicados])).not.toContain(fila?.sal);
      // El envío y las ediciones de después nombran la misma fila, con el mismo compromiso.
      const nombradas = registros
        .filter((r) => r.recurso === recurso)
        .flatMap((r) => [r.antes, r.despues])
        .map((lado) => lado?.huellasGuardadas ?? Object(lado?.comunicacion ?? lado?.respuesta).huellasGuardadas)
        .filter((h) => h !== undefined);
      expect(nombradas).toHaveLength(3);
      const [guardada] = nombradas;
      expect(new Set(nombradas.map((n) => JSON.stringify(n))).size).toBe(1);
      expect(guardada).toEqual({ id: fila?.id, compromiso: expect.stringMatching(/^[0-9a-f]{64}$/) });
      expect(compruebaElCompromiso({ sal: fila?.sal ?? "", huellas: fila?.huellas ?? {} }, guardada.compromiso)).toBe(
        true,
      );
      const [id] = recurso.split("/").slice(-1);
      const evento = publicados.filter(
        (e) => e.datos.huellasGuardadas && [e.datos.pasivoDetectadoId, e.datos.pedidoId].includes(id),
      );
      expect(evento).toEqual([
        expect.objectContaining({ version: 2, datos: expect.objectContaining({ huellasGuardadas: guardada }) }),
      ]);
    }
  });

  it("REQ-PLA-003: cada lugar tapado de la auditoría nombra una fila de la tabla", async () => {
    let tapados = 0;
    for (const { accion, recurso, antes, despues } of await auditoria()) {
      for (const valor of [antes, despues]) {
        const cantidad = JSON.stringify(valor ?? {}).split('"[reservado]"').length - 1;
        const textos = Object.values(await textosDe(valor));
        expect(textos, `${accion} ${recurso}`).toHaveLength(cantidad);
        expect(textos).not.toContain(undefined);
        tapados += cantidad;
      }
    }
    expect(tapados).toBeGreaterThan(secretos.size);
  });

  it("REQ-AMB-021: los textos y las huellas de la auditoría se conservan hasta 10 años después del fin de la concesión", async () => {
    // Contrato 24.3.3: el fin de la concesión de `entorno.test-utils.ts` es el 28/02/2077.
    const { rows } = await sql<{ tabla: string; conservar_hasta: string }>`
      select distinct 'textos' as tabla, conservar_hasta::text from ambiente.textos_de_la_auditoria
      union all
      select distinct 'huellas', conservar_hasta::text from ambiente.huellas_de_la_auditoria
      order by tabla`.execute(entorno.dbDuena);
    expect(rows).toEqual([
      { tabla: "huellas", conservar_hasta: "2087-02-28" },
      { tabla: "textos", conservar_hasta: "2087-02-28" },
    ]);
  });

  it("REQ-PLA-011: ninguno sale en la exportación del módulo ni en la final pedida sin los reservados; con ellos, todos", async () => {
    const respuesta = await pedir("GET", "/exportacion?formato=json");
    expect(respuesta.statusCode, respuesta.body).toBe(200);
    expect(respuesta.json().manifiesto).toMatchObject({ incluyeReservados: false });
    const carpeta = await mkdtemp(path.join(tmpdir(), "crm-ambiente-textos-"));
    const exportar = async (incluirReservados: boolean) => {
      const partes = await Promise.all(
        ["ambiente", "auditoria", "eventos"].map(async (esquema) => {
          const destino = path.join(carpeta, `${esquema}-${incluirReservados}`);
          await exportarEsquemaCompleto(entorno.dbDuena as never, {
            esquema,
            destino,
            incluirReservados,
            ...(esquema === "eventos"
              ? {
                  credenciales: ["suscripciones.secreto"],
                  // Como la exportación completa (`apps/worker`): lo que el evento declara reservado no sale.
                  reglas: {
                    "outbox.datos": ({ datos, reservados }) =>
                      JSON.stringify(
                        quitarReservados(
                          JSON.parse(datos ?? "{}"),
                          (reservados ?? "{}").slice(1, -1).split(",").filter(Boolean),
                        ),
                      ),
                  },
                }
              : {}),
          });
          const archivos = await readdir(destino);
          return Promise.all(archivos.map((a) => readFile(path.join(destino, a), "utf8")));
        }),
      );
      return partes.flat().join("\n");
    };
    try {
      const [sin, con] = [await exportar(false), await exportar(true)];
      const huellas = envios.flatMap((e) => [e.textoHuella, e.huella]);
      for (const texto of [...secretos, ...huellas]) {
        expect(respuesta.body.includes(texto), `módulo: ${texto}`).toBe(false);
        expect(sin.includes(texto), `sin reservados: ${texto}`).toBe(false);
        if (texto !== CUIT) expect(con.includes(texto), `con reservados: ${texto}`).toBe(true);
      }
    } finally {
      await rm(carpeta, { recursive: true, force: true });
    }
  });

  it("REQ-PLA-003: la ayuda de cada campo escrito a mano dice si se guarda reservado o que no se escriban datos de personas", async () => {
    type Esquema = { description?: string; properties?: Record<string, Esquema>; items?: Esquema; enum?: unknown[] };
    const documento = entorno.app.swagger() as unknown as {
      paths: Record<string, Record<string, { requestBody?: { content: Record<string, { schema: Esquema }> } }>>;
    };
    const campos = new Map<string, string>();
    const recorrer = (esquema: Esquema, donde: string) => {
      if (esquema.description !== undefined) campos.set(donde, esquema.description);
      for (const [nombre, hijo] of Object.entries(esquema.properties ?? {})) recorrer(hijo, `${donde}.${nombre}`);
      if (esquema.items) recorrer(esquema.items, `${donde}[]`);
    };
    for (const [ruta, metodos] of Object.entries(documento.paths)) {
      for (const [metodo, operacion] of Object.entries(metodos)) {
        const cuerpo = operacion.requestBody?.content["application/json"]?.schema;
        if (cuerpo) recorrer(cuerpo, `${metodo} ${ruta.replace("/ambiente", "").replace("{id}", ":id")}`);
      }
    }
    const con = (ayuda: string) => [...campos].filter(([, texto]) => texto.includes(ayuda)).map(([donde]) => donde);
    expect(con(AYUDA_RESERVADO).sort()).toEqual(
      [
        "patch /inspecciones/:id.sitioNombre",
        "patch /licencias/:id.alcance.objeto",
        "patch /residuos/retiros/:id.obra",
        "post /inspecciones.sitioNombre",
        "post /legajos/:id/asignaciones.objeto",
        "post /licencias.alcance.objeto",
        "post /residuos/retiros.obra",
        "patch /acciones-correctivas/:id.analisisDeCausa",
        "patch /acciones-correctivas/:id.descripcion",
        "patch /acciones-correctivas/:id.responsable",
        "patch /gestion-social/reclamos/:id.contacto",
        "patch /gestion-social/reclamos/:id.descripcion",
        "patch /gestion-social/reclamos/:id.reclamante",
        "patch /gestion-social/registros/:id.asunto",
        "patch /gestion-social/registros/:id.partes",
        "patch /inspecciones/:id.responsable",
        "patch /legajos/:id.razonSocial",
        "patch /pedidos-de-informacion/:id.asunto",
        "patch /pedidos-de-informacion/:id.requirente",
        "patch /remediaciones/:id.acciones",
        "patch /remediaciones/:id.responsable",
        "patch /residuos/retiros/:id.destino",
        "patch /residuos/retiros/:id.transportista",
        "post /acciones-correctivas.analisisDeCausa",
        "post /acciones-correctivas.descripcion",
        "post /acciones-correctivas.responsable",
        "post /acciones-correctivas/:id/implementacion.evidencias[].descripcion",
        "post /acciones-correctivas/:id/verificacion.observaciones",
        "post /gestion-social/reclamos.contacto",
        "post /gestion-social/reclamos.descripcion",
        "post /gestion-social/reclamos.reclamante",
        "post /gestion-social/reclamos/:id/respuesta.respuesta",
        "post /gestion-social/registros.asunto",
        "post /gestion-social/registros.partes",
        "post /incidentes/:id/aviso-a-seguridad.constancia",
        "post /incidentes/:id/aviso-a-seguridad.destinatario",
        "post /incidentes/:id/evaluacion.descripcion",
        "post /incidentes/:id/medidas.descripcion",
        "post /incidentes/:id/medidas.evidencias[].descripcion",
        "post /incidentes/:id/medidas.responsable",
        "post /inspecciones.evidencias[].descripcion",
        "post /inspecciones.responsable",
        "post /legajos.cuit",
        "post /legajos.razonSocial",
        "post /legajos/:id/documentos.descripcion",
        "post /pasivos-detectados/:id/comunicacion.texto",
        "post /pedidos-de-informacion.asunto",
        "post /pedidos-de-informacion.requirente",
        "post /pedidos-de-informacion/:id/documentos.descripcion",
        "post /pedidos-de-informacion/:id/respuesta.texto",
        "post /remediaciones.acciones",
        "post /remediaciones.responsable",
        "post /remediaciones/:id/cierre.documentos[].descripcion",
        "post /residuos/retiros.destino",
        "post /residuos/retiros.transportista",
        "post /sgas/versiones.responsable",
      ].sort(),
    );
    expect(con(AYUDA_SIN_PERSONAS).sort()).toEqual(
      [
        "patch /licencias/:id.autoridad",
        "patch /licencias/:id.numero",
        "patch /linea-de-base/pasivos/:id.descripcion",
        "patch /linea-de-base/puntos/:id.descripcion",
        "patch /pasivos-detectados/:id.descripcion",
        "patch /pedidos-de-informacion/:id.referencia",
        "patch /residuos/retiros/:id.manifiesto",
        "post /incidentes/:id/cierre.fundamento",
        "post /inspecciones.observaciones",
        "post /licencias.autoridad",
        "post /licencias.numero",
        "post /linea-de-base/pasivos.descripcion",
        "post /linea-de-base/puntos.descripcion",
        "post /linea-de-base/versiones/:id/acto-de-la-ac.observaciones",
        "post /linea-de-base/versiones/:id/acto-de-la-ac.referencia",
        "post /linea-de-base/versiones/:id/presentacion.referencia",
        "post /pasivos-detectados.descripcion",
        "post /pasivos-detectados/:id/clasificacion.fundamento",
        "post /pasivos-detectados/:id/comunicacion.referencia",
        "post /pedidos-de-informacion.referencia",
        "post /pedidos-de-informacion/:id/respuesta.referencia",
        "post /remediaciones/:id/cierre.observaciones",
        "post /residuos/retiros.manifiesto",
        "post /sgas/versiones.normasDeReferencia",
        "post /sgas/versiones/:id/presentacion.referencia",
      ].sort(),
    );
  });
});
