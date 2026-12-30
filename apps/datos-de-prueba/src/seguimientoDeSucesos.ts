// Lo que sigue a un suceso (T1-441): los avisos de la derivación, los pedidos de informe al agente, los daños de
// terceros con su planilla de costos, los convenios de pasajeros con sus demandas y el parte diario emitido para la CNRT.
//
// Cada cosa va sobre un suceso de la carga. Si una persona lo cambió, no se le agrega nada: lo que falte lo hace ella.
import { createHash } from "node:crypto";
import type { NombreDeUsuario } from "./casos.ts";
import {
  type CargaDeModulo,
  type Contexto,
  conLaClave,
  contar,
  deEstaCarga,
  diaDeHace,
  fechaCivil,
  haceDias,
  listar,
} from "./contexto.ts";
import { legajo, NOMBRES, PREFIJO, texto, textoConClave } from "./ficticios.ts";
import { USUARIOS } from "./montaje.ts";
import type { Cliente, SucesoDeLaCarga } from "./sucesos.ts";

const QUIEN = "concesionario";
const HORA = 3_600_000;
const huella = (contenido: string) => createHash("sha256").update(contenido, "utf8").digest("hex");
const despuesDe = (instante: string, horas: number) => new Date(Date.parse(instante) + horas * HORA).toISOString();

/** El suceso del caso, o `null` si no se le puede agregar nada; en ese caso queda dicho por qué. */
function sucesoDe({ sucesos }: Contexto, clave: string, que: string, faltan: string[]): SucesoDeLaCarga | null {
  const suceso = sucesos.get(clave);
  if (suceso?.sinCambios) return suceso;
  faltan.push(`Seguimiento, ${que} de ${clave}: el suceso lo cambió una persona`);
  return null;
}

type Aviso = { sucesoId: string; tipo: string; destino: string; validacionId: string | null };
const AVISOS: readonly { clave: string; tipo: string; destino: string; canal: string }[] = [
  { clave: "HR-A-TIEMPO", tipo: "derivacion", destino: "jefe_up", canal: "telefono" },
  { clave: "HR-A-TIEMPO", tipo: "derivacion", destino: "policia", canal: "telefono" },
  { clave: "HR-A-TIEMPO", tipo: "seguro", destino: "seguros", canal: "correo_electronico" },
  { clave: "HR-TARDE", tipo: "interrupcion", destino: "cnrt", canal: "correo_electronico" },
  { clave: "HR-TARDE", tipo: "interrupcion", destino: "operadores_ramal", canal: "correo_electronico" },
];

/** SO-PE-001 V.1.2 y V.1.3. Los que salen de la empresa y no van a una autoridad se validan antes (SO-001 IV.3.1.3). */
async function cargarAvisos(cliente: Cliente, contexto: Contexto, faltan: string[]) {
  const existentes = await listar<Aviso>(cliente, "/sucesos/avisos", "avisos");
  for (const { clave, tipo, destino, canal } of AVISOS) {
    const id = contexto.sucesos.get(clave)?.id;
    if (existentes.some((a) => a.sucesoId === id && a.tipo === tipo && a.destino === destino)) continue;
    const suceso = sucesoDe(contexto, clave, `aviso a ${destino}`, faltan);
    if (!suceso) continue;
    const url = `/sucesos/${suceso.id}`;
    const { avisos } = await cliente.leer<{ avisos: { tipo: string; destino: string; exigeValidacion: boolean }[] }>(
      QUIEN,
      `${url}/avisos`,
    );
    const derivado = avisos.find((a) => a.tipo === tipo && a.destino === destino);
    if (!derivado) {
      faltan.push(`Seguimiento, aviso a ${destino} de ${clave}: el suceso no lo deriva`);
      continue;
    }
    const contenido = texto(`aviso inventado a ${destino} por ${clave}`);
    const validacion = derivado.exigeValidacion
      ? await cliente.hacer<{ id: string }>(QUIEN, `${url}/validaciones-de-difusion`, { destino, texto: contenido })
      : null;
    await cliente.hacer(QUIEN, `${url}/avisos`, {
      tipo,
      destino,
      destinatario: texto("casilla o guardia inventada"),
      canal,
      enviadoEn: despuesDe(suceso.horaConocimiento, 0.5),
      texto: contenido,
      ...(validacion ? { validacionId: validacion.id } : {}),
    });
  }
}

type PedidoDeInforme = { id: string; sucesoId: string; notificadoEn: string; descargo: object | null; estado: string };
/** El agente tiene 48 h: uno contestó, a otro se le venció y al tercero le corre (SO-PE-001/06 y /07). */
const PEDIDOS_DE_INFORME = [
  { clave: "EXPEDIENTE-DESCARRILAMIENTO", agente: 1, responde: true },
  { clave: "INVESTIGACION-ABIERTA", agente: 2, responde: false },
  { clave: "HR-A-TIEMPO", agente: 3, responde: false },
];

async function cargarPedidosDeInforme(cliente: Cliente, contexto: Contexto, faltan: string[]) {
  const existentes = await listar<PedidoDeInforme>(cliente, "/sucesos/pedidos-de-informe", "pedidos");
  for (const { clave, agente, responde } of PEDIDOS_DE_INFORME) {
    const suceso = contexto.sucesos.get(clave);
    // La lista no trae al agente ni el contenido, que son reservados: el de la carga se reconoce por su hora exacta.
    const notificadoEn = suceso && despuesDe(suceso.horaConocimiento, 1);
    let pedido = existentes.find((p) => p.sucesoId === suceso?.id && p.notificadoEn === notificadoEn);
    if (pedido && (!responde || pedido.descargo)) continue;
    const libre = sucesoDe(contexto, clave, "pedido de informe", faltan);
    if (!libre) continue;
    pedido ??= await cliente.hacer<PedidoDeInforme>(QUIEN, `/sucesos/${libre.id}/pedidos-de-informe`, {
      agente: { nombre: NOMBRES[agente], legajo: legajo(9100 + agente) },
      contenido: { pregunta: texto("qué vio antes del suceso inventado") },
      notificadoEn,
    });
    if (!responde || pedido.descargo) continue;
    await cliente.hacer(QUIEN, `/sucesos/pedidos-de-informe/${pedido.id}/descargo`, {
      contenido: { respuesta: texto("respuesta inventada: ninguna persona la firmó") },
      firmadoEn: despuesDe(pedido.notificadoEn, 20),
      recibidoEn: despuesDe(pedido.notificadoEn, 24),
    });
  }
}

type Costo = { area: string; rubro: string; cantidad: number; unidad: string; precioUnitario: string };
type Dano = {
  id: string;
  sucesoId: string;
  descripcion: string;
  bienes: { descripcion: string }[];
  costos: Costo[];
  planilla: { firmadoPor: string | null; inicio: string | null; fin: string | null };
  reconstruccion: { estado: string; iniciadaEn: string | null };
  registradoPor: string;
  version: number;
};
const COSTOS: readonly Costo[] = [
  { area: "infraestructura", rubro: texto("fijaciones"), cantidad: 40, unidad: "unidades", precioUnitario: "1000.00" },
  { area: "personal", rubro: texto("cuadrilla"), cantidad: 12, unidad: "HH", precioUnitario: "500.50" },
];
/** `firma` es quien ocupa el cargo de Jefe de UP del ramal (SO-PE-001/04): solo Belgrano tiene uno en el realm. */
const DANOS: readonly { clave: string; bien: string; costos: readonly Costo[]; firma: NombreDeUsuario | null }[] = [
  { clave: "S16", bien: "via", costos: COSTOS, firma: "jefe-up-belgrano" },
  { clave: "S08", bien: "via", costos: COSTOS.slice(0, 1), firma: null },
];
const mismoCosto = (a: Costo) => (b: Costo) =>
  a.area === b.area &&
  a.rubro === b.rubro &&
  a.cantidad === b.cantidad &&
  a.unidad === b.unidad &&
  a.precioUnitario === b.precioUnitario;

/** Contrato 9.3.3: el daño, sus bienes por ramal y km, la planilla de costos y la reconstrucción. */
async function cargarDanos(cliente: Cliente, contexto: Contexto, faltan: string[]) {
  const existentes = await listar<Dano>(cliente, "/sucesos/danos", "danos");
  for (const { clave, bien, costos, firma } of DANOS) {
    const suceso = contexto.sucesos.get(clave);
    let dano = existentes.find((d) => d.sucesoId === suceso?.id);
    const completo = firma ? dano?.reconstruccion.estado === "cerrada" : dano?.costos.length;
    if (!suceso || completo) continue;
    if (!sucesoDe(contexto, clave, "daño de terceros", faltan)) continue;
    const descripcion = textoConClave(`DANO-${clave}`, "daño inventado de terceros");
    const delBien = texto("tramo de vía inventado");
    const inicio = despuesDe(suceso.horaConocimiento, 24);
    const fin = despuesDe(suceso.horaConocimiento, 72);
    dano ??= await cliente.hacer<Dano>(QUIEN, `/sucesos/${suceso.id}/dano`, { descripcion });
    // Firmar y cerrar no se deshacen: con algo de una persona, sigue ella.
    const propio =
      deEstaCarga(dano.registradoPor) &&
      dano.descripcion === descripcion &&
      dano.bienes.length <= 1 &&
      dano.bienes.every((b) => b.descripcion === delBien) &&
      dano.costos.length <= costos.length &&
      dano.costos.every((c) => costos.some(mismoCosto(c))) &&
      (dano.planilla.firmadoPor
        ? firma &&
          dano.planilla.firmadoPor === `usuario:${USUARIOS[firma].id}` &&
          dano.planilla.inicio === inicio &&
          dano.planilla.fin === fin
        : dano.reconstruccion.estado === "pendiente");
    if (!propio) {
      faltan.push(`Seguimiento, daño de ${clave}: lo cargó, lo completó o lo firmó una persona`);
      continue;
    }
    // SO-PE-001/04: lo firmado no cambia, y la ruta lo rechaza. La carga firma recién con todo: a esta la firmó otro.
    const { costos: cargados } = dano;
    if (dano.planilla.firmadoPor && !(dano.bienes.length && costos.every((c) => cargados.some(mismoCosto(c))))) {
      faltan.push(`Seguimiento, daño de ${clave}: la planilla se firmó antes de que estuviera completa`);
      continue;
    }
    const url = `/sucesos/danos/${dano.id}`;
    if (!dano.bienes.length) {
      dano = await cliente.hacer<Dano>(QUIEN, `${url}/bienes`, { tipo: bien, descripcion: delBien, km: suceso.km });
    }
    for (const costo of costos) {
      if (!dano.costos.some(mismoCosto(costo))) dano = await cliente.hacer<Dano>(QUIEN, `${url}/costos`, costo);
    }
    if (!firma) continue;
    if (!dano.planilla.firmadoPor) {
      dano = await cliente.hacer<Dano>(firma, `${url}/planilla/firma`, { inicio, fin, version: dano.version });
    }
    if (dano.reconstruccion.estado === "pendiente") {
      dano = await cliente.hacer<Dano>(QUIEN, `${url}/reconstruccion`, {
        estado: "en_curso",
        en: inicio,
        version: dano.version,
      });
    }
    if (dano.reconstruccion.iniciadaEn !== inicio) {
      faltan.push(`Seguimiento, daño de ${clave}: la reconstrucción la lleva una persona`);
      continue;
    }
    await cliente.hacer(QUIEN, `${url}/reconstruccion`, { estado: "cerrada", en: fin, version: dano.version });
  }
}

type Vinculo = { sucesoId: string; convenio: { id: string }; tren: string; registradoPor: string };
type Demanda = {
  id: string;
  referencia: string;
  recibidaEn: string;
  estado: string;
  aviso: object | null;
  registradoPor: string;
};
const TREN = texto("tren de pasajeros inventado");
const CONVENIOS: readonly {
  clave: string;
  convenio: string;
  demandas: readonly { clave: string; tipo: string; hace: number; avisada: boolean }[];
}[] = [
  {
    clave: "S11",
    convenio: "retiro-rufino",
    demandas: [
      { clave: "DEMANDA-AVISADA", tipo: "demanda", hace: 30, avisada: true },
      { clave: "DEMANDA-EN-CURSO", tipo: "demanda", hace: 0.1, avisada: false },
    ],
  },
  {
    clave: "S27",
    convenio: "garupa-encarnacion",
    demandas: [{ clave: "RECLAMO-VENCIDO", tipo: "reclamo", hace: 20, avisada: false }],
  },
];

/** Anexo 4 de los PBCP: el suceso con un tren de pasajeros, y el aviso al operador de lo que se recibe por él. */
async function cargarConvenios(cliente: Cliente, contexto: Contexto, faltan: string[]) {
  const vinculos = await listar<Vinculo>(cliente, "/sucesos/convenios-de-pasajeros/vinculos", "vinculos");
  const existentes = await listar<Demanda>(cliente, "/sucesos/demandas", "demandas");
  for (const { clave, convenio, demandas } of CONVENIOS) {
    const suceso = contexto.sucesos.get(clave);
    if (!suceso) continue;
    const vinculo = vinculos.find((v) => v.sucesoId === suceso.id);
    const registrada = (deLaDemanda: string) => conLaClave(existentes, deLaDemanda, (d) => [d.referencia]);
    const completo = demandas.every((d) => {
      const demanda = registrada(d.clave);
      return demanda && (!d.avisada || demanda.aviso);
    });
    if (vinculo && completo) continue;
    if (!sucesoDe(contexto, clave, "convenio de pasajeros y sus demandas", faltan)) continue;
    if (!vinculo) {
      await cliente.hacer(QUIEN, `/sucesos/${suceso.id}/convenio-de-pasajeros`, { convenio, tren: TREN });
    } else if (vinculo.convenio.id !== convenio || vinculo.tren !== TREN || !deEstaCarga(vinculo.registradoPor)) {
      faltan.push(`Seguimiento, demandas de ${clave}: el convenio lo vinculó una persona`);
      continue;
    }
    for (const { clave: deLaDemanda, tipo, hace, avisada } of demandas) {
      const recibida = haceDias(contexto.referencia, hace);
      const demanda =
        registrada(deLaDemanda) ??
        (await cliente.hacer<Demanda>(QUIEN, `/sucesos/${suceso.id}/demandas`, {
          tipo,
          referencia: textoConClave(deLaDemanda, "expediente inventado"),
          recibidaEn: recibida.toISOString(),
        }));
      if (!avisada || demanda.aviso) continue;
      if (!deEstaCarga(demanda.registradoPor) || Date.parse(demanda.recibidaEn) !== recibida.getTime()) {
        faltan.push(`Seguimiento, aviso de ${deLaDemanda} al operador: la registró una persona`);
        continue;
      }
      await cliente.hacer(QUIEN, `/sucesos/demandas/${demanda.id}/aviso`, {
        enviadoEn: despuesDe(demanda.recibidaEn, 24),
        medio: "nota_con_acuse",
        destinatario: texto("mesa de entradas inventada del operador"),
        copia: { nombre: `${PREFIJO} ${deLaDemanda}.pdf`, huella: huella(texto("copia inventada")) },
        constancia: { referencia: texto("acuse inventado"), huella: huella(texto("acuse inventado")) },
      });
    }
  }
}

type DocumentoEmitido = {
  id: string;
  periodo: string;
  huella: string;
  remision: { estado: string };
};
const DOCUMENTOS = "/sucesos/documentos-a-la-cnrt";
const PARTES = `${DOCUMENTOS}?tipo=parte_diario&linea=belgrano`;

/** SO-PE-001 V.1.12: el parte de un día vence al terminar el siguiente. El de la víspera se envía; el anterior, no. */
async function cargarPartes(cliente: Cliente, { referencia, reloj, tomaDePosesion }: Contexto, faltan: string[]) {
  const dias = [1, 2].map((hace) => diaDeHace(referencia, hace));
  if (dias.some((dia) => dia < fechaCivil(tomaDePosesion))) {
    faltan.push("Seguimiento, partes diarios emitidos: no hay parte de un día anterior a la toma de posesión");
    return;
  }
  const existentes = await listar<DocumentoEmitido>(cliente, PARTES, "documentos");
  for (const [i, periodo] of dias.entries()) {
    const delDia = existentes.filter((d) => d.periodo === periodo);
    if (delDia.length) {
      // El único usuario del realm que puede emitir un parte es el de la carga: de uno que ya estaba no se sabe si lo
      // emitió una persona, y enviarlo es cosa de ella.
      if (i === 0 && delDia.every((d) => ["pendiente", "vencida"].includes(d.remision.estado))) {
        faltan.push("Seguimiento, envío del parte diario a la CNRT: ya estaba emitido, y pudo ser una persona");
      }
      continue;
    }
    const documento = await cliente.hacer<DocumentoEmitido>(QUIEN, DOCUMENTOS, {
      tipo: "parte_diario",
      linea: "belgrano",
      periodo,
      corte: reloj.ahora().toISOString(),
    });
    if (i > 0) continue;
    await cliente.hacer(QUIEN, `${DOCUMENTOS}/${documento.id}/envios`, {
      huella: documento.huella,
      enviadoEn: reloj.ahora().toISOString(),
      canal: "correo_electronico",
      destinatario: texto("casilla inventada: no se envió a nadie"),
      constancia: texto("acuse inventado"),
    });
  }
}

export async function cargarSeguimiento(cliente: Cliente, contexto: Contexto): Promise<CargaDeModulo> {
  const pendientes: string[] = [];
  await cargarAvisos(cliente, contexto, pendientes);
  await cargarPedidosDeInforme(cliente, contexto, pendientes);
  await cargarDanos(cliente, contexto, pendientes);
  await cargarConvenios(cliente, contexto, pendientes);
  await cargarPartes(cliente, contexto, pendientes);

  const contarDe = async <T>(ruta: string, lista: string, clave: (cosa: T) => string) =>
    contar(await listar<T>(cliente, ruta, lista), clave);
  return {
    cuenta: {
      ...(await contarDe<Aviso>("/sucesos/avisos", "avisos", (a) => `aviso${a.validacionId ? " validado" : ""}`)),
      ...(await contarDe<PedidoDeInforme>(
        "/sucesos/pedidos-de-informe",
        "pedidos",
        (p) => `pedido de informe ${p.estado}`,
      )),
      ...(await contarDe<Dano>("/sucesos/danos", "danos", (d) => `reconstrucción ${d.reconstruccion.estado}`)),
      ...(await contarDe<Demanda>("/sucesos/demandas", "demandas", (d) => `demanda ${d.estado}`)),
      ...(await contarDe<DocumentoEmitido>(PARTES, "documentos", (d) => `parte diario ${d.remision.estado}`)),
    },
    pendientes,
  };
}
