// Ambiente (contrato 19): el SGAS, los pedidos de información de la AC, la línea de base y los pasivos detectados. Los
// dos primeros no dependen de la red; el resto va por ramal y km, así que espera a que esté cargada.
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
  pdf,
  tramosConEje,
} from "./contexto.ts";
import { claveDelTexto, texto, textoConClave } from "./ficticios.ts";
import { crearFoto } from "./foto.ts";
import type { Cliente } from "./sucesos.ts";

const mesaDeEntradas = (enviadaEn: Date) => ({
  enviadaEn: enviadaEn.toISOString(),
  medio: "mesa_de_entradas",
  referencia: texto("cargo inventado de mesa de entradas"),
});

type VersionDelSgas = { id: string; responsable: string; presentadaEn: string | null; version: number };
const SGAS = "/ambiente/sgas/versiones";

/** Contrato 19.1: la primera versión presentada a la AC; la segunda, todavía no. */
async function cargarSgas(cliente: Cliente, { referencia }: Contexto, pendientes: string[]) {
  const existentes = await listar<VersionDelSgas>(cliente, SGAS, "versiones");
  // Una versión no rige antes que la anterior: donde ya hay de una persona, estas no entran.
  if (existentes.some((v) => claveDelTexto(v.responsable) === null)) {
    pendientes.push("Ambiente, SGAS: ya tiene versiones que cargó una persona");
    return;
  }
  for (const { clave, hace, presentada } of [
    { clave: "SGAS-PRESENTADO", hace: 200, presentada: 190 },
    { clave: "SGAS-SIN-PRESENTAR", hace: 20, presentada: null },
  ]) {
    const version =
      conLaClave(existentes, clave, (v) => [v.responsable]) ??
      (await cliente.hacer<VersionDelSgas>("concesionario", SGAS, {
        vigenteDesde: diaDeHace(referencia, hace),
        responsable: textoConClave(clave, "área ambiental inventada"),
        normasDeReferencia: ["Ley 25.675", "Normas de desempeño de la IFC"],
        documento: pdf(`Sistema de gestión ambiental y social ${clave}`),
      }));
    if (presentada === null || version.presentadaEn) continue;
    const { enviadaEn, ...envio } = mesaDeEntradas(haceDias(referencia, presentada));
    await cliente.hacer("concesionario", `${SGAS}/${version.id}/presentacion`, {
      presentadaEn: enviadaEn,
      ...envio,
      version: version.version,
    });
  }
}

type Pedido = {
  id: string;
  asunto: string;
  requirente: string;
  documentos: { descripcion: string; vinculadoPor: string }[];
  respuesta: object | null;
  reloj: { estado: string };
  registradoPor: string;
  version: number;
};
const PEDIDOS = "/ambiente/pedidos-de-informacion";
const DOCUMENTO_DEL_PEDIDO = texto("mapa inventado");
const CASOS_DE_PEDIDO = [
  { clave: "PEDIDO-RESPONDIDO", hace: 30, dias: 20, respondido: 12 },
  { clave: "PEDIDO-EN-CURSO", hace: 2, dias: 60, respondido: null },
  { clave: "PEDIDO-VENCIDO", hace: 40, dias: 10, respondido: null },
];

async function cargarPedidos(cliente: Cliente, { referencia }: Contexto, pendientes: string[]) {
  const existentes = await listar<Pedido>(cliente, PEDIDOS, "pedidos");
  for (const { clave, hace, dias, respondido } of CASOS_DE_PEDIDO) {
    let pedido =
      conLaClave(existentes, clave, (p) => [p.asunto, p.requirente]) ??
      (await cliente.hacer<Pedido>("concesionario", PEDIDOS, {
        recibidoEn: haceDias(referencia, hace).toISOString(),
        requirente: textoConClave(clave, "área inventada de la AC"),
        referencia: texto("nota inventada de la AC"),
        asunto: textoConClave(clave, "información ambiental inventada"),
        plazo: { cantidad: dias, unidad: "dias_corridos" },
      }));
    if (respondido === null || pedido.respuesta) continue;
    // La respuesta sale a la AC: si una persona cambió el pedido o le sumó un documento, contesta ella.
    const documentosPropios = pedido.documentos.every(
      (d) => deEstaCarga(d.vinculadoPor) && d.descripcion === DOCUMENTO_DEL_PEDIDO,
    );
    if (pedido.version > 1 || !deEstaCarga(pedido.registradoPor) || !documentosPropios) {
      pendientes.push(`Ambiente, respuesta de ${clave}: lo cambió una persona`);
      continue;
    }
    if (!pedido.documentos.length) {
      await cliente.hacer("concesionario", `${PEDIDOS}/${pedido.id}/documentos`, {
        origen: "subido",
        clase: "mapa",
        descripcion: DOCUMENTO_DEL_PEDIDO,
        documento: pdf(`Mapa del pedido ${clave}`),
      });
      pedido = await cliente.leer<Pedido>("concesionario", `${PEDIDOS}/${pedido.id}`);
    }
    await cliente.hacer("concesionario", `${PEDIDOS}/${pedido.id}/respuesta`, {
      texto: texto("respuesta inventada a la AC"),
      ...mesaDeEntradas(haceDias(referencia, respondido)),
      version: pedido.version,
    });
  }
}

type DeLaLineaDeBase = { descripcion: string | null; version: number };
type VersionDeLineaDeBase = {
  id: string;
  numero: number;
  congeladaPor: string;
  presentadaEn: string | null;
  estado: string;
  version: number;
};
const LINEA_DE_BASE = "/ambiente/linea-de-base";

/** Contrato 19.4: la línea de base de Belgrano, relevada antes de la toma de posesión, congelada y presentada. */
async function cargarLineaDeBase(cliente: Cliente, { ancla, reloj }: Contexto, pendientes: string[]) {
  const leer = <T>(lista: string) => listar<T>(cliente, `${LINEA_DE_BASE}/${lista}?linea=belgrano`, lista);
  const versiones = await leer<VersionDeLineaDeBase>("versiones");
  // Esta carga presenta una sola, la primera: una posterior la congeló una persona.
  if (versiones.some((v) => v.presentadaEn || v.numero > 1)) return;
  let [version] = versiones;
  const puntos = await leer<DeLaLineaDeBase>("puntos");
  const pasivos = await leer<DeLaLineaDeBase>("pasivos");
  // La versión congela todo lo de la línea, y presentarla no se deshace: con algo de una persona, no se toca.
  if ([...puntos, ...pasivos].some((r) => claveDelTexto(r.descripcion) === null || r.version > 1)) {
    pendientes.push(
      "Ambiente, línea de base: la de Belgrano ya tiene registros que cargó una persona o que alguien cambió",
    );
    return;
  }
  // Esta carga congela con su usuario y recién cuando están los dos registros.
  if (version && !(deEstaCarga(version.congeladaPor) && puntos.length && pasivos.length)) {
    pendientes.push("Ambiente, línea de base: la versión de Belgrano sin presentar la congeló una persona");
    return;
  }
  const relevado = diaDeHace(ancla, 10);
  const [tramo] = await tramosConEje(cliente, "belgrano", relevado);
  if (!tramo) {
    pendientes.push(`Ambiente, línea de base: Belgrano no tenía en la red ningún eje calibrado el ${relevado}`);
    return;
  }
  const { ramal, kmDesde, punto } = tramo;
  const comun = (clave: string) => ({
    linea: "belgrano",
    ramal,
    descripcion: textoConClave(clave, "relevamiento inventado"),
    relevadoEl: relevado,
    fotos: [
      {
        tipo: "image/png",
        contenido: crearFoto(clave).toString("base64"),
        dispositivo: { tomadaEn: `${relevado}T12:00:00-03:00`, posicion: punto },
      },
    ],
  });
  if (!version) {
    if (!conLaClave(puntos, "BASE-PUNTO", (p) => [p.descripcion])) {
      await cliente.hacer("concesionario", `${LINEA_DE_BASE}/puntos`, { ...comun("BASE-PUNTO"), km: kmDesde });
    }
    if (!conLaClave(pasivos, "BASE-PASIVO", (p) => [p.descripcion])) {
      await cliente.hacer("concesionario", `${LINEA_DE_BASE}/pasivos`, {
        ...comun("BASE-PASIVO"),
        kmInicio: kmDesde,
        kmFin: kmDesde,
        tipo: "basural",
        extensionEstimadaM: 20,
      });
    }
    version = await cliente.hacer<VersionDeLineaDeBase>("concesionario", `${LINEA_DE_BASE}/versiones`, {
      linea: "belgrano",
    });
  }
  // No se presenta lo que todavía no existía: la versión se congela el día de la carga.
  const { enviadaEn, ...envio } = mesaDeEntradas(reloj.ahora());
  await cliente.hacer("concesionario", `${LINEA_DE_BASE}/versiones/${version.id}/presentacion`, {
    presentadaEn: enviadaEn,
    ...envio,
    version: version.version,
  });
}

type PasivoDetectado = {
  id: string;
  descripcion: string;
  detectadoEn: string;
  clasificacion: string | null;
  fundamento: string | null;
  clasificadoPor: string | null;
  comunicacion: object | null;
  registradoPor: string;
  version: number;
};
const DETECTADOS = "/ambiente/pasivos-detectados";
const FUNDAMENTO_DEL_PASIVO = texto("fundamento inventado");

/** El pasivo tal como lo deja la carga: registrado y, a lo sumo, clasificado por ella. */
const sinCambiosDeOtro = (p: PasivoDetectado) =>
  deEstaCarga(p.registradoPor) &&
  (p.clasificacion === null
    ? p.version === 1
    : p.version === 2 &&
      deEstaCarga(p.clasificadoPor) &&
      p.clasificacion === "preexistente_no_conocido" &&
      p.fundamento === FUNDAMENTO_DEL_PASIVO);

/** Contrato 19.5.1: el preexistente que no se conocía se detecta después de la toma de posesión y se avisa a la AC. */
async function cargarPasivoDetectado(cliente: Cliente, contexto: Contexto, pendientes: string[]) {
  const { referencia, tomaDePosesion } = contexto;
  const existentes = await listar<PasivoDetectado>(cliente, DETECTADOS, "pasivos");
  const detectado = haceDias(referencia, 10);
  if (detectado < tomaDePosesion) {
    pendientes.push(
      "Ambiente, pasivo preexistente: solo se detecta después de la toma de posesión, que no pasó 10 días antes de la referencia de la base",
    );
    return;
  }
  const [tramo] = await tramosConEje(cliente, "belgrano", fechaCivil(detectado));
  if (!tramo) {
    pendientes.push("Ambiente, pasivo preexistente: Belgrano no tenía en la red ningún eje calibrado ese día");
    return;
  }
  const clave = "PASIVO-PREEXISTENTE";
  let pasivo =
    conLaClave(existentes, clave, (p) => [p.descripcion]) ??
    // Alguien le cambió la descripción: se lo reconoce por el instante en que se detectó.
    existentes.find((p) => Date.parse(p.detectadoEn) === detectado.getTime()) ??
    (await cliente.hacer<PasivoDetectado>("concesionario", DETECTADOS, {
      linea: "belgrano",
      ramal: tramo.ramal,
      kmInicio: tramo.kmDesde,
      kmFin: tramo.kmDesde,
      tipo: "derrame",
      descripcion: textoConClave(clave, "derrame inventado"),
      detectadoEn: detectado.toISOString(),
    }));
  if (pasivo.comunicacion) return;
  // El aviso sale a la AC: si una persona lo cambió o lo clasificó, avisa ella.
  if (!sinCambiosDeOtro(pasivo)) {
    pendientes.push("Ambiente, aviso del pasivo preexistente: lo cambió o lo clasificó una persona");
    return;
  }
  if (!pasivo.clasificacion) {
    pasivo = await cliente.hacer<PasivoDetectado>("concesionario", `${DETECTADOS}/${pasivo.id}/clasificacion`, {
      clasificacion: "preexistente_no_conocido",
      fundamento: FUNDAMENTO_DEL_PASIVO,
      version: pasivo.version,
    });
  }
  await cliente.hacer("concesionario", `${DETECTADOS}/${pasivo.id}/comunicacion`, {
    texto: texto("aviso inventado a la AC"),
    ...mesaDeEntradas(haceDias(referencia, 5)),
    version: pasivo.version,
  });
}

export async function cargarAmbiente(cliente: Cliente, contexto: Contexto): Promise<CargaDeModulo> {
  const pendientes: string[] = [];
  await cargarSgas(cliente, contexto, pendientes);
  await cargarPedidos(cliente, contexto, pendientes);
  await cargarLineaDeBase(cliente, contexto, pendientes);
  await cargarPasivoDetectado(cliente, contexto, pendientes);

  const sgas = await listar<VersionDelSgas>(cliente, SGAS, "versiones");
  const pedidos = await listar<Pedido>(cliente, PEDIDOS, "pedidos");
  const base = await listar<VersionDeLineaDeBase>(cliente, `${LINEA_DE_BASE}/versiones`, "versiones");
  const detectados = await listar<PasivoDetectado>(cliente, DETECTADOS, "pasivos");
  return {
    cuenta: {
      ...contar(sgas, (v) => `SGAS ${v.presentadaEn ? "presentado" : "sin presentar"}`),
      ...contar(pedidos, (p) => `pedido ${p.reloj.estado}`),
      ...contar(base, (v) => `línea de base ${v.estado}`),
      // Los que generaron las obras no se comunican por el 19.5.1: se remedian, y los cuenta la gestión ambiental.
      ...contar(detectados, (p) =>
        p.clasificacion === "generado_por_obras_o_servicios"
          ? null
          : `pasivo ${p.comunicacion ? "comunicado" : "detectado"}`,
      ),
    },
    pendientes,
  };
}
