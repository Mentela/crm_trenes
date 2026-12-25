// La gestión ambiental de todos los días (T1-441; contrato 19): licencias, inspecciones con sus desvíos y acciones,
// residuos, relación con la comunidad y remediación de pasivos. Todo en Belgrano, en el primer tramo del CC.
//
// Lo que no se deshace (cerrar una acción, un retiro o una remediación) y lo que se le contesta a alguien solo se hace
// sobre un registro que sigue como lo dejó la carga: con otra versión, lo cambió una persona y sigue ella.
import {
  type CargaDeModulo,
  type Contexto,
  conLaClave,
  contar,
  deEstaCarga,
  diaDeHace,
  haceDias,
  listar,
  pdf,
  type Tramo,
  tramosConEje,
} from "./contexto.ts";
import { NOMBRES, telefono, texto, textoConClave } from "./ficticios.ts";
import { crearFoto } from "./foto.ts";
import type { Cliente } from "./sucesos.ts";

const QUIEN = "concesionario";
/** Quien verifica o cierra es otra persona que quien registró, aunque la ruta no lo pida. */
const OTRA_PERSONA = "jefe-via-belgrano";
const LINEA = "belgrano";

const LICENCIAS = "/ambiente/licencias";
const INSPECCIONES = "/ambiente/inspecciones";
const DESVIOS = "/ambiente/desvios";
const ACCIONES = "/ambiente/acciones-correctivas";
const RETIROS = "/ambiente/residuos/retiros";
const REGISTROS = "/ambiente/gestion-social/registros";
const RECLAMOS = "/ambiente/gestion-social/reclamos";
const DETECTADOS = "/ambiente/pasivos-detectados";
const REMEDIACIONES = "/ambiente/remediaciones";

type Lugar = Pick<Tramo, "ramal"> & { linea: string; km: number };
type Registro = { id: string; registradoPor: string; version: number };
const intacto = (r: Registro, version = 1) => deEstaCarga(r.registradoPor) && r.version === version;

/** Contrato 19.1.2 y 19.3.2: una vigente, una por vencer y una vencida. */
async function cargarLicencias(cliente: Cliente, { referencia }: Contexto, { ramal }: Lugar) {
  type Licencia = { numero: string; alcance: { objeto: string } };
  const existentes = await listar<Licencia>(cliente, LICENCIAS, "licencias");
  for (const [clave, vence] of [
    ["LICENCIA-VIGENTE", 300],
    ["LICENCIA-POR-VENCER", 15],
    ["LICENCIA-VENCIDA", -10],
  ] as const) {
    if (conLaClave(existentes, clave, (l) => [l.numero, l.alcance.objeto])) continue;
    await cliente.hacer(QUIEN, LICENCIAS, {
      autoridad: texto("autoridad ambiental inventada"),
      numero: textoConClave(clave, "número inventado"),
      alcance: { tipo: "obra", linea: LINEA, ramal, objeto: textoConClave(clave, "obra inventada") },
      emitidaEl: diaDeHace(referencia, 350),
      venceEl: diaDeHace(referencia, -vence),
      documento: pdf(`Licencia ${clave}`),
    });
  }
}

type Inspeccion = Registro & { observaciones: string | null; desvioId: string | null };
type Accion = Registro & {
  desvioId: string;
  descripcion: string;
  estado: string;
  implementadaEl: string | null;
  implementadaPor: string | null;
};
const CASOS_DE_INSPECCION = [
  { clave: "INSPECCION-CONFORME", hace: 70, aspecto: "ruido", accion: null },
  { clave: "INSPECCION-CORREGIDA", hace: 60, aspecto: "residuos", accion: { vence: 40, implementada: 45 } },
  { clave: "INSPECCION-CON-DESVIO", hace: 30, aspecto: "derrames", accion: { vence: 5, implementada: null } },
];

/** Contrato 19.6.3 y 19.6.4: un «no conforme» abre un desvío, y su acción se implementa y se verifica. */
async function cargarInspecciones(cliente: Cliente, { referencia }: Contexto, lugar: Lugar, faltan: string[]) {
  const existentes = await listar<Inspeccion>(cliente, INSPECCIONES, "inspecciones");
  const acciones = await listar<Accion>(cliente, ACCIONES, "acciones");
  for (const { clave, hace, aspecto, accion: plan } of CASOS_DE_INSPECCION) {
    const inspeccion =
      conLaClave(existentes, clave, (i) => [i.observaciones]) ??
      (await cliente.hacer<Inspeccion>(QUIEN, INSPECCIONES, {
        ...lugar,
        sitio: "traza",
        realizadaEl: diaDeHace(referencia, hace),
        responsable: texto("inspector inventado"),
        ambito: "mantenimiento",
        aspecto,
        resultado: plan ? "no_conforme" : "conforme",
        observaciones: textoConClave(clave, "inspección inventada"),
        evidencias: [{ ...pdf(`Acta de ${clave}`), descripcion: texto("acta inventada") }],
      }));
    if (!plan || !inspeccion.desvioId) continue;
    const delDesvio = acciones.filter((a) => a.desvioId === inspeccion.desvioId);
    const descripcion = textoConClave(clave, "acción correctiva inventada");
    let accion = delDesvio.find((a) => a.descripcion === descripcion);
    if (accion && (accion.estado === "cerrada" || plan.implementada === null)) continue;
    const implementadaEl = plan.implementada === null ? null : diaDeHace(referencia, plan.implementada);
    // Cerrar todas las acciones cierra el desvío: con algo de una persona en el medio, sigue ella.
    const propio =
      intacto(inspeccion) &&
      delDesvio.length === (accion ? 1 : 0) &&
      (!accion ||
        intacto(accion) ||
        (intacto(accion, 2) && deEstaCarga(accion.implementadaPor) && accion.implementadaEl === implementadaEl));
    if (!propio) {
      faltan.push(`Gestión ambiental, acción correctiva de ${clave}: el desvío lo trabaja una persona`);
      continue;
    }
    accion ??= await cliente.hacer<Accion>(QUIEN, ACCIONES, {
      desvioId: inspeccion.desvioId,
      analisisDeCausa: texto("causa inventada"),
      descripcion,
      responsable: texto("área inventada"),
      fechaImplementacion: diaDeHace(referencia, plan.vence),
    });
    if (!implementadaEl) continue;
    if (accion.estado === "abierta") {
      accion = await cliente.hacer<Accion>(QUIEN, `${ACCIONES}/${accion.id}/implementacion`, {
        version: accion.version,
        implementadaEl,
        evidencias: [{ ...pdf(`Implementación de ${clave}`), descripcion: texto("constancia inventada") }],
      });
    }
    await cliente.hacer(OTRA_PERSONA, `${ACCIONES}/${accion.id}/verificacion`, {
      version: accion.version,
      verificadaEl: diaDeHace(referencia, plan.vence),
      resultado: "eficaz",
      observaciones: texto("verificación inventada"),
    });
  }
}

type Retiro = Registro & { obra: string; destino: string; estado: string };

/** Contrato 19.6.7: un retiro abierto y uno peligroso con su certificado de disposición final. */
async function cargarRetiros(cliente: Cliente, { referencia }: Contexto, lugar: Lugar, faltan: string[]) {
  const existentes = await listar<Retiro>(cliente, RETIROS, "retiros");
  for (const { clave, tipo, cantidad, unidad, hace, dispuesto } of [
    { clave: "RETIRO-ABIERTO", tipo: "chatarra", cantidad: 12.5, unidad: "t", hace: 8, dispuesto: null },
    {
      clave: "RETIRO-DISPUESTO",
      tipo: "durmientes_de_madera_tratada",
      cantidad: 80,
      unidad: "unidad",
      hace: 50,
      dispuesto: 45,
    },
  ]) {
    const retiro =
      conLaClave(existentes, clave, (r) => [r.obra, r.destino]) ??
      (await cliente.hacer<Retiro>(QUIEN, RETIROS, {
        ...lugar,
        obra: textoConClave(clave, "obra inventada"),
        tipo,
        cantidad,
        unidad,
        retiradoEl: diaDeHace(referencia, hace),
        transportista: texto("transportista inventado"),
        destino: textoConClave(clave, "planta inexistente"),
        manifiesto: texto("manifiesto inventado"),
      }));
    if (dispuesto === null || retiro.estado === "cerrado") continue;
    if (!intacto(retiro)) {
      faltan.push(`Gestión ambiental, cierre de ${clave}: lo cambió una persona`);
      continue;
    }
    await cliente.hacer(OTRA_PERSONA, `${RETIROS}/${retiro.id}/cierre`, {
      version: retiro.version,
      dispuestoEl: diaDeHace(referencia, dispuesto),
      certificado: pdf(`Certificado de disposición de ${clave}`),
    });
  }
}

type ReclamoDeLaComunidad = Registro & { descripcion: string; recibidoEl: string; estado: string; vencido: boolean };

/** Contrato 19.6.8: una reunión, un convenio y un permiso de paso, y dos reclamos, uno respondido y otro vencido. */
async function cargarGestionSocial(cliente: Cliente, { referencia }: Contexto, lugar: Lugar, faltan: string[]) {
  type RegistroSocial = { asunto: string; partes: string[] };
  const registros = await listar<RegistroSocial>(cliente, REGISTROS, "registros");
  for (const { clave, clase, documento, vence } of [
    { clave: "REUNION-VECINAL", clase: "reunion", documento: "acta", vence: null },
    { clave: "CONVENIO-MUNICIPAL", clase: "convenio", documento: "convenio", vence: 200 },
    { clave: "PERMISO-DE-PASO", clase: "permiso_de_paso", documento: "permiso", vence: 20 },
  ]) {
    if (conLaClave(registros, clave, (r) => [r.asunto, ...r.partes])) continue;
    await cliente.hacer(QUIEN, REGISTROS, {
      ...lugar,
      clase,
      fecha: diaDeHace(referencia, 90),
      partes: [textoConClave(clave, "vecinos inventados")],
      asunto: textoConClave(clave, "asunto inventado"),
      ...(vence === null ? {} : { venceEl: diaDeHace(referencia, -vence) }),
      documento: { clase: documento, ...pdf(`${clave}, sin firmas ni valor`) },
    });
  }
  const reclamos = await listar<ReclamoDeLaComunidad>(cliente, RECLAMOS, "reclamos");
  for (const { clave, n, hace, respondido } of [
    { clave: "COMUNIDAD-RESPONDIDO", n: 1, hace: 40, respondido: 33 },
    { clave: "COMUNIDAD-VENCIDO", n: 2, hace: 25, respondido: null },
  ]) {
    const recibidoEl = diaDeHace(referencia, hace);
    const descripcion = textoConClave(clave, "ruido inventado de noche");
    const reclamo =
      conLaClave(reclamos, clave, (r) => [r.descripcion]) ??
      // Alguien le cambió la descripción: se lo reconoce por el día en que se recibió, que no se edita.
      reclamos.find((r) => r.recibidoEl === recibidoEl && deEstaCarga(r.registradoPor)) ??
      (await cliente.hacer<ReclamoDeLaComunidad>(QUIEN, RECLAMOS, {
        ...lugar,
        recibidoEl,
        reclamante: NOMBRES[n],
        contacto: telefono(950 + n),
        canal: "telefono",
        descripcion,
      }));
    if (respondido === null || ["respondido", "cerrado"].includes(reclamo.estado)) continue;
    if (!intacto(reclamo) || reclamo.descripcion !== descripcion) {
      faltan.push(`Gestión ambiental, respuesta a ${clave}: lo cambió una persona`);
      continue;
    }
    await cliente.hacer(QUIEN, `${RECLAMOS}/${reclamo.id}/respuesta`, {
      version: reclamo.version,
      respuesta: texto("respuesta inventada"),
      respondidoEl: diaDeHace(referencia, respondido),
    });
  }
}

type Pasivo = Registro & {
  descripcion: string;
  detectadoEn: string;
  clasificacion: string | null;
  fundamento: string | null;
  clasificadoPor: string | null;
};
type Remediacion = Registro & { pasivoDetectadoId: string; acciones: string; estado: string };
const GENERADO = "generado_por_obras_o_servicios";
const FUNDAMENTO = texto("fundamento inventado");

/** Contrato 19.5.2: el pasivo que generaron las obras lo remedia el concesionario, con su plan y su evidencia. */
async function cargarRemediaciones(cliente: Cliente, contexto: Contexto, lugar: Lugar, faltan: string[]) {
  const { referencia, tomaDePosesion } = contexto;
  const CASOS = [
    { clave: "PASIVO-REMEDIADO", hace: 20, remediado: 6 },
    { clave: "PASIVO-A-REMEDIAR", hace: 15, remediado: null },
  ];
  if (CASOS.some(({ hace }) => haceDias(referencia, hace) < tomaDePosesion)) {
    faltan.push(
      "Gestión ambiental, remediaciones: un pasivo se detecta después de la toma de posesión, que no pasó 20 días antes de la referencia de la base",
    );
    return;
  }
  const pasivos = await listar<Pasivo>(cliente, DETECTADOS, "pasivos");
  const remediaciones = await listar<Remediacion>(cliente, REMEDIACIONES, "remediaciones");
  for (const { clave, hace, remediado } of CASOS) {
    const detectadoEn = haceDias(referencia, hace).toISOString();
    const descripcion = textoConClave(clave, "derrame inventado de una obra");
    let pasivo =
      conLaClave(pasivos, clave, (p) => [p.descripcion]) ??
      // Alguien le cambió la descripción: se lo reconoce por el instante en que se detectó.
      pasivos.find((p) => p.detectadoEn === detectadoEn) ??
      (await cliente.hacer<Pasivo>(QUIEN, DETECTADOS, {
        linea: lugar.linea,
        ramal: lugar.ramal,
        kmInicio: lugar.km,
        kmFin: lugar.km,
        tipo: "derrame",
        descripcion,
        detectadoEn,
      }));
    let remediacion = remediaciones.find((r) => r.pasivoDetectadoId === pasivo.id);
    if (remediacion && (remediado === null || remediacion.estado === "remediada")) continue;
    const propio =
      pasivo.descripcion === descripcion &&
      (pasivo.clasificacion === null
        ? intacto(pasivo)
        : intacto(pasivo, 2) &&
          deEstaCarga(pasivo.clasificadoPor) &&
          pasivo.clasificacion === GENERADO &&
          pasivo.fundamento === FUNDAMENTO) &&
      (!remediacion || intacto(remediacion));
    if (!propio) {
      faltan.push(`Gestión ambiental, remediación de ${clave}: el pasivo o su plan los trabaja una persona`);
      continue;
    }
    if (!pasivo.clasificacion) {
      pasivo = await cliente.hacer<Pasivo>(QUIEN, `${DETECTADOS}/${pasivo.id}/clasificacion`, {
        clasificacion: GENERADO,
        fundamento: FUNDAMENTO,
        version: pasivo.version,
      });
    }
    remediacion ??= await cliente.hacer<Remediacion>(QUIEN, REMEDIACIONES, {
      pasivoDetectadoId: pasivo.id,
      responsable: texto("área inventada"),
      acciones: textoConClave(clave, "retirar el suelo inventado"),
      fechaComprometida: diaDeHace(referencia, remediado ?? -30),
      requiereInforme: false,
    });
    if (remediado === null) continue;
    const dia = diaDeHace(referencia, remediado);
    // La foto, en el lugar del pasivo.
    const tramo = (await tramosConEje(cliente, LINEA, dia)).find(
      (t) => t.ramal === lugar.ramal && t.kmDesde === lugar.km,
    );
    if (!tramo) {
      faltan.push(`Gestión ambiental, cierre de ${clave}: el tramo del pasivo no tenía su eje calibrado ese día`);
      continue;
    }
    await cliente.hacer(OTRA_PERSONA, `${REMEDIACIONES}/${remediacion.id}/cierre`, {
      version: remediacion.version,
      remediadoEl: dia,
      observaciones: texto("cierre inventado"),
      fotos: [
        {
          tipo: "image/png",
          contenido: crearFoto(clave).toString("base64"),
          dispositivo: { tomadaEn: `${dia}T12:00:00-03:00`, posicion: tramo.punto },
        },
      ],
    });
  }
}

export async function cargarGestionAmbiental(cliente: Cliente, contexto: Contexto): Promise<CargaDeModulo> {
  const pendientes: string[] = [];
  const tramo = contexto.tramos[LINEA].find((t) => t.ramal === "cc");
  if (tramo) {
    const lugar: Lugar = { linea: LINEA, ramal: tramo.ramal, km: tramo.kmDesde };
    await cargarLicencias(cliente, contexto, lugar);
    await cargarInspecciones(cliente, contexto, lugar, pendientes);
    await cargarRetiros(cliente, contexto, lugar, pendientes);
    await cargarGestionSocial(cliente, contexto, lugar, pendientes);
    await cargarRemediaciones(cliente, contexto, lugar, pendientes);
  } else pendientes.push("Gestión ambiental: la red de Belgrano no está cargada");

  const contarDe = async <T>(ruta: string, lista: string, clave: (cosa: T) => string) =>
    contar(await listar<T>(cliente, ruta, lista), clave);
  return {
    cuenta: {
      ...(await contarDe<{ estado: string }>(LICENCIAS, "licencias", (l) => `licencia ${l.estado}`)),
      ...(await contarDe<{ resultado: string }>(INSPECCIONES, "inspecciones", (i) => `inspección ${i.resultado}`)),
      ...(await contarDe<{ estado: string }>(DESVIOS, "desvios", (d) => `desvío ${d.estado}`)),
      ...(await contarDe<{ estado: string }>(ACCIONES, "acciones", (a) => `acción correctiva ${a.estado}`)),
      ...(await contarDe<Retiro>(RETIROS, "retiros", (r) => `retiro ${r.estado}`)),
      ...(await contarDe<{ clase: string }>(REGISTROS, "registros", (r) => `registro social ${r.clase}`)),
      ...(await contarDe<ReclamoDeLaComunidad>(
        RECLAMOS,
        "reclamos",
        (r) => `reclamo de la comunidad ${r.vencido ? "vencido" : r.estado}`,
      )),
      ...(await contarDe<Remediacion>(REMEDIACIONES, "remediaciones", (r) => `remediación ${r.estado}`)),
    },
    pendientes,
  };
}
