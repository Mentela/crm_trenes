// Los bienes de la concesión (contrato 6 y 9.6.7): el inventario, su relevamiento, las observaciones con foto, las
// ocupaciones y los reclamos de la AC. Todo bien se ubica en la red, y el módulo rechaza el que no cae en un tramo: sin
// la red de su línea no se carga ninguno.
import {
  type CargaDeModulo,
  type Contexto,
  conLaClave,
  contar,
  deEstaCarga,
  diaDeHace,
  haceDias,
  LINEAS,
  listar,
  pdf,
  type Tramo,
} from "./contexto.ts";
import { claveDelTexto, NOMBRES, texto, textoConClave } from "./ficticios.ts";
import { crearFoto } from "./foto.ts";
import { USUARIOS } from "./montaje.ts";
import type { Cliente } from "./sucesos.ts";
import type { Linea } from "./ubicaciones.ts";

type Bien = {
  id: string;
  clase: string;
  linea: string;
  tipo: string;
  descripcion: string;
  ramal: string | null;
  km: number | null;
  estado?: string;
  version: number;
};

const INVENTARIO = "/bienes/inventario";
export const BIENES_POR_LINEA = 22;
const TIPOS = [
  { tipo: "via", nombre: "vía" },
  { tipo: "inmueble", nombre: "inmueble" },
  { tipo: "obra_de_arte", nombre: "obra de arte" },
  { tipo: "inmueble", nombre: "inmueble" },
  { tipo: "estacion", nombre: "estación" },
  { tipo: "instalacion", nombre: "instalación" },
  { tipo: "vehiculo", nombre: "vehículo" },
  { tipo: "maquina_vial", nombre: "máquina vial" },
  { tipo: "instrumental", nombre: "instrumental" },
  { tipo: "material", nombre: "material" },
  { tipo: "otro", nombre: "otro bien" },
] as const;
const ESTADOS = ["bueno", "regular", "malo", "fuera_de_servicio"] as const;
/** Anexo 3 del PBCP: van por línea, sin ramal ni km. */
const POR_LINEA: readonly string[] = ["vehiculo", "maquina_vial"];

const claveDelBien = (linea: Linea, i: number) => `BIEN-${linea}-${String(i + 1).padStart(2, "0")}`;

/** La segunda vuelta de los tipos: algunos son incorporados o resultan de una obra (contrato 1.1.1.20). */
function claseDe(tipo: string, i: number): string {
  if (tipo === "instrumental" || tipo === "material") return tipo;
  if (i < TIPOS.length) return "transferido";
  return i % 3 === 0 ? "incorporado" : i % 3 === 1 ? "resultante_de_obra" : "transferido";
}

/** Repartidos en los tramos de la línea, a metros enteros y sin llegar al final, que ya es de otro tramo. */
function ubicar(tramos: readonly Tramo[], i: number): { ramal: string; km: number } {
  const tramo = tramos[i % tramos.length] as Tramo;
  const km = tramo.kmDesde + ((tramo.kmHasta - tramo.kmDesde) * (i + 1)) / (BIENES_POR_LINEA + 2);
  return { ramal: tramo.ramal, km: Math.floor(km * 1000) / 1000 };
}

/** Los bienes de la línea en el orden de sus claves. */
async function cargarInventario(cliente: Cliente, { referencia, tramos }: Contexto, linea: Linea): Promise<Bien[]> {
  const existentes = await listar<Bien>(cliente, INVENTARIO, "bienes");
  const porClave = new Map<string | null, Bien>();
  for (const bien of existentes) {
    let clave = claveDelTexto(bien.descripcion);
    if (clave === null) {
      // Alguien cambió la descripción: la de la primera versión no se edita.
      const { versiones } = await cliente.leer<{ versiones: Bien[] }>(
        "concesionario",
        `${INVENTARIO}/${bien.id}/versiones`,
      );
      clave = versiones.map((v) => claveDelTexto(v.descripcion)).find((c) => c !== null) ?? null;
    }
    porClave.set(clave, bien);
  }
  const bienes: Bien[] = [];
  for (let i = 0; i < BIENES_POR_LINEA; i++) {
    const clave = claveDelBien(linea, i);
    const { tipo, nombre } = TIPOS[i % TIPOS.length] as (typeof TIPOS)[number];
    const clase = claseDe(tipo, i);
    bienes.push(
      porClave.get(clave) ??
        (await cliente.hacer<Bien>("concesionario", INVENTARIO, {
          clase,
          linea,
          tipo,
          descripcion: textoConClave(clave, `${nombre} de ejemplo`),
          ...(POR_LINEA.includes(tipo) ? {} : ubicar(tramos[linea], i)),
          estado: ESTADOS[i % ESTADOS.length],
          ...(clase === "transferido"
            ? {}
            : { actoDeAfectacion: { referencia: texto("acto inventado"), fecha: diaDeHace(referencia, 120) } }),
        })),
    );
  }
  return bienes;
}

type Relevado = { bienId: string; existencia: string; relevamiento: { registradoPor: string; version: number } | null };
const RELEVAMIENTOS = "/bienes/relevamientos";

/** Contrato 6.1.1: Belgrano queda relevada entera; de las otras líneas falta uno de cada tres. */
async function relevar(cliente: Cliente, { referencia }: Contexto, linea: Linea, bienes: readonly Bien[]) {
  const lista = await listar<Relevado>(cliente, RELEVAMIENTOS, "bienes");
  const relevados = new Set(lista.filter((r) => r.relevamiento).map((r) => r.bienId));
  for (const [i, { id, clase }] of bienes.entries()) {
    if (clase !== "transferido" || relevados.has(id) || (linea !== "belgrano" && i % 3 === 0)) continue;
    const comun = { bienId: id, fecha: diaDeHace(referencia, 30), responsable: texto("comisión inventada") };
    await cliente.hacer(
      "concesionario",
      RELEVAMIENTOS,
      i % 7 === 6
        ? { ...comun, existencia: "faltante" }
        : {
            ...comun,
            existencia: "verificada",
            estadoFisico: texto("estado físico inventado"),
            estadoJuridico: texto("estado jurídico inventado"),
            contratosYGravamenes:
              i % 5 === 1
                ? [
                    {
                      tipo: i % 2 ? "contrato" : "gravamen",
                      descripcion: texto("contrato o gravamen inventado"),
                      referencia: texto("expediente inventado"),
                    },
                  ]
                : [],
          },
    );
  }
}

type Observacion = {
  id: string;
  bienId: string;
  texto: string;
  fotos: { registradaPor: string }[];
  registradaPor: string;
};
const OBSERVACIONES = "/bienes/observaciones";

/** Contrato 6.1.3: tres observaciones por línea sobre bienes transferidos, cada una con su foto. */
async function observar(cliente: Cliente, { referencia }: Contexto, linea: Linea, bienes: readonly Bien[]) {
  const existentes = await listar<Observacion>(cliente, OBSERVACIONES, "observaciones");
  for (const i of [0, 2, 4]) {
    const bien = bienes[i];
    if (bien?.clase !== "transferido") continue;
    const clave = `OBSERVACION-${linea}-${i + 1}`;
    const observacion =
      conLaClave(existentes, clave, (o) => [o.texto]) ??
      (await cliente.hacer<Observacion>("concesionario", OBSERVACIONES, {
        bienId: bien.id,
        texto: textoConClave(clave, "deterioro inventado"),
        datoDelAnexo: { campo: "estado", valor: texto("dato inventado del anexo") },
        pideDesafectacion: i === 2,
      }));
    if (observacion.fotos.length) continue;
    await cliente.hacer("concesionario", `${OBSERVACIONES}/${observacion.id}/fotos`, {
      fotos: [
        {
          contenido: crearFoto(clave).toString("base64"),
          tipo: "image/png",
          nombre: `DATO DE PRUEBA ${clave}.png`,
          autor: NOMBRES[i],
          capturadaEn: haceDias(referencia, 30).toISOString(),
        },
      ],
    });
  }
}

type Ocupacion = {
  bienId: string;
  caracter: string;
  liberadaEl: string | null;
  registradaPor: string;
  version: number;
};
const OCUPACIONES = "/bienes/ocupaciones";
/** Contrato 6.1.2: un carácter por inmueble; la última zona ya se liberó. */
const CARACTERES: Record<Linea, readonly { caracter: string; liberada?: true }[]> = {
  belgrano: [{ caracter: "usurpacion" }, { caracter: "ocupacion_con_titulo" }, { caracter: "intrusion" }],
  "san-martin": [{ caracter: "uso_operador_pasajeros" }, { caracter: "instalacion_municipal" }],
  urquiza: [{ caracter: "otra" }, { caracter: "usurpacion", liberada: true }],
};

async function ocupar(cliente: Cliente, { referencia }: Contexto, linea: Linea, bienes: readonly Bien[]) {
  const existentes = await listar<Ocupacion>(cliente, OCUPACIONES, "ocupaciones");
  // Por el tipo con que se cargó cada uno: si una persona lo cambió, los demás no se corren de lugar.
  const inmuebles = bienes.filter((_, i) => TIPOS[i % TIPOS.length]?.tipo === "inmueble");
  for (const [i, { caracter, liberada }] of CARACTERES[linea].entries()) {
    const inmueble = inmuebles[i];
    if (inmueble?.tipo !== "inmueble" || inmueble.ramal === null) continue;
    if (existentes.some((o) => o.bienId === inmueble.id)) continue;
    await cliente.hacer("concesionario", OCUPACIONES, {
      bienId: inmueble.id,
      zona: { tramo: { ramal: inmueble.ramal, kmDesde: inmueble.km, kmHasta: inmueble.km } },
      caracter,
      detalle: texto("ocupación inventada"),
      desde: diaDeHace(referencia, 200),
      liberadaEl: liberada ? diaDeHace(referencia, 15) : null,
      ocupante: NOMBRES[i],
    });
  }
}

/** Quien tiene el rol `datos_reservados`: el informe lleva a los ocupantes (Ley 25.326). */
const QUIEN_CIERRA = "lector-datos-reservados";
const INFORMES = "/bienes/informes-conjuntos";
const INICIALES = "/bienes/inventarios-iniciales";
const PEDIDOS = "/bienes/pedidos-de-congelamiento";
/** Quien confirma el pedido de congelar: otro usuario del concesionario, con la línea entera (T1-476). */
const QUIEN_CONFIRMA = "jefe-via-belgrano";
type DatosDelActa = { fechaDelActa: string; referenciaDelActa: string };
type PedidoDeCongelar = DatosDelActa & { id: string; estado: string; pedidoPor: string };
/** `pedidoPor` es nulo si se congeló en un solo paso, como lo hacía esta carga antes de T1-477. */
type Inicial = DatosDelActa & { id: string; congeladoPor: string; pedidoPor: string | null; huella: string };
type InicialCompleto = Inicial & {
  acta: { cargadaPor: string; constancias: { cargo: string }[] } | null;
  comunicaciones: unknown[];
};
const CARGO_EN_EL_ACTA = texto("cargo inventado");

const loCongeloEstaCarga = ({ congeladoPor, pedidoPor }: Inicial) =>
  pedidoPor === null
    ? deEstaCarga(congeladoPor)
    : deEstaCarga(pedidoPor) && congeladoPor === `usuario:${USUARIOS[QUIEN_CONFIRMA].id}`;

/** Lo que el informe y el inventario inicial se llevarían y no es de esta carga. */
export async function hayAlgoDeUnaPersona(cliente: Cliente): Promise<boolean> {
  const deLaLinea = <T>(ruta: string, lista: string) => listar<T>(cliente, `${ruta}?linea=belgrano`, lista);
  const bienes = await deLaLinea<Bien>(INVENTARIO, "bienes");
  const relevados = await deLaLinea<Relevado>(RELEVAMIENTOS, "bienes");
  const observaciones = await deLaLinea<Observacion>(OBSERVACIONES, "observaciones");
  const ocupaciones = await deLaLinea<Ocupacion>(OCUPACIONES, "ocupaciones");
  return (
    bienes.some((b) => claveDelTexto(b.descripcion) === null || b.version > 1) ||
    relevados.some(
      (r) => r.relevamiento && (!deEstaCarga(r.relevamiento.registradoPor) || r.relevamiento.version > 1),
    ) ||
    observaciones.some(
      (o) =>
        claveDelTexto(o.texto) === null ||
        !deEstaCarga(o.registradaPor) ||
        o.fotos.some((f) => !deEstaCarga(f.registradaPor)),
    ) ||
    ocupaciones.some((o) => !deEstaCarga(o.registradaPor) || o.version > 1)
  );
}

/**
 * Contrato 5.4.2 y 6.1: el informe conjunto de Belgrano cerrado y el inventario inicial congelado con su acta. Lo pide un
 * usuario y lo confirma otro (T1-476). Ninguno de los dos pasos se deshace: con algo de una persona en el medio, sigue
 * ella.
 */
export async function congelar(cliente: Cliente, { referencia }: Contexto, pendientes: string[]): Promise<void> {
  // Después del relevamiento y antes de los reclamos: rige la línea de base de los 2 años (contrato 9.6.7).
  const delActa: DatosDelActa = { fechaDelActa: diaDeHace(referencia, 25), referenciaDelActa: texto("acta inventada") };
  // Una persona puede pedir y confirmar con los mismos usuarios que la carga: si el acta no es la inventada, es de ella.
  const conElActaDeLaCarga = (otra: DatosDelActa) =>
    otra.fechaDelActa === delActa.fechaDelActa && otra.referenciaDelActa === delActa.referenciaDelActa;

  const [informe] = await listar<{ cerradoPor: string }>(cliente, `${INFORMES}?linea=belgrano`, "informes");
  if (informe && informe.cerradoPor !== `usuario:${USUARIOS[QUIEN_CIERRA].id}`) {
    pendientes.push("Bienes, inventario inicial: el informe conjunto de Belgrano lo cerró una persona");
    return;
  }
  let [inventario] = await listar<Inicial>(cliente, `${INICIALES}?linea=belgrano`, "inventarios");
  if (!inventario) {
    const pedidos = await listar<PedidoDeCongelar>(cliente, `${PEDIDOS}?linea=belgrano`, "pedidos");
    // El que dejó una carga cortada entre el pedido y la confirmación.
    const propio = pedidos.find((p) => p.estado === "abierto" && deEstaCarga(p.pedidoPor) && conElActaDeLaCarga(p));
    const dejar = (motivo: string) => {
      const abierto = propio ? "; el pedido de la carga quedó abierto: hay que rechazarlo o retirarlo" : "";
      pendientes.push(`Bienes, ${motivo}${abierto}`);
    };
    // También con el informe ya cerrado: una persona lo puede haber cerrado con el mismo usuario, el único que puede.
    if (await hayAlgoDeUnaPersona(cliente)) {
      const paso = informe ? "inventario inicial" : "cierre del informe conjunto";
      return dejar(`${paso}: Belgrano tiene bienes o relevamientos de una persona`);
    }
    // Contrato 5.4.2: bienes se congela solo con el acta de la red. Esta carga nunca la registra: si la hay, es de una
    // persona. Con la inventada, pedirlo daría 409 si ya se confirmó, y si está pendiente no se podría confirmar nunca.
    const actas = await listar<{ estado: string }>(cliente, "/red/actas-de-tdp?linea=belgrano", "actas");
    const vigente = actas.find((a) => a.estado === "confirmada") ?? actas.find((a) => a.estado !== "descartada");
    if (vigente) {
      const pasos = informe ? "inventario inicial" : "cierre del informe conjunto e inventario inicial";
      const como =
        vigente.estado === "confirmada" ? "confirmada por una persona" : "registrada por una persona, sin confirmar";
      return dejar(`${pasos}: la red de Belgrano ya tiene su acta ${como}`);
    }
    // Esta carga nunca rechaza ni retira: un pedido que no es el suyo abierto lo hizo o lo respondió una persona.
    if (pedidos.some((p) => p !== propio)) {
      return dejar("inventario inicial: el pedido de congelar Belgrano lo hizo o lo respondió una persona");
    }
    if (!informe) {
      await cliente.hacer(QUIEN_CIERRA, INFORMES, { linea: "belgrano", motivo: texto("cierre inventado del informe") });
    }
    const { id } =
      propio ?? (await cliente.hacer<{ id: string }>("concesionario", PEDIDOS, { linea: "belgrano", ...delActa }));
    const url = `${PEDIDOS}/${id}/confirmacion`;
    const { inventarioId } = await cliente.hacer<{ inventarioId: string }>(QUIEN_CONFIRMA, url, {});
    inventario = await cliente.leer<Inicial>("concesionario", `${INICIALES}/${inventarioId}`);
  }

  const url = `${INICIALES}/${inventario.id}`;
  const { acta, comunicaciones } = await cliente.leer<InicialCompleto>("concesionario", url);
  if (comunicaciones.length) return;
  // El acta firmada se reconoce también por el cargo inventado: la puede haber cargado una persona con el mismo usuario.
  const actaDeUnaPersona =
    acta && !(deEstaCarga(acta.cargadaPor) && acta.constancias.every((c) => c.cargo === CARGO_EN_EL_ACTA));
  if (!conElActaDeLaCarga(inventario) || !loCongeloEstaCarga(inventario) || actaDeUnaPersona) {
    pendientes.push("Bienes, acta del inventario inicial: el inventario o su acta los cargó una persona");
    return;
  }
  if (!acta) {
    await cliente.hacer("concesionario", `${url}/acta`, {
      // ADR 0017: el acta lleva impresa la huella de lo congelado.
      archivo: pdf(`Acta del inventario inicial, huella ${inventario.huella}`),
      constancias: ["concesionario", "concedente", "bcyl"].map((parte, i) => ({
        parte,
        representante: NOMBRES[i],
        cargo: CARGO_EN_EL_ACTA,
        fecha: delActa.fechaDelActa,
      })),
    });
  }
  await cliente.hacer("concesionario", `${url}/comunicaciones`, {
    medio: "nota_con_cargo",
    destinatarios: ["cnrt", "concedente", "bcyl"],
    fechaDeEnvio: diaDeHace(referencia, 0),
    constanciaDeEnvio: pdf("Constancia de envío del inventario inicial"),
  });
}

type Reclamo = {
  id: string;
  referencia: string;
  descripcion: string;
  registradoPor: string;
  version: number;
  constatacion: {
    constatadaPor: { cargo: string };
    cargadaPor: string;
    confirmacion: { confirmadaPor: string } | null;
    comunicaciones: unknown[];
  } | null;
  evaluacion: { calificacion: string; constatacion: { apoyo: string } };
};
const RECLAMOS = "/bienes/reclamos";
const CARGO_EN_LA_AC = texto("cargo inventado en la AC");
/** El reclamo tal como lo deja la carga: con su acta o sin ella, y confirmada solo por el usuario que usa la carga. */
const sinCambiosDeOtro = ({ registradoPor, version, constatacion }: Reclamo) =>
  deEstaCarga(registradoPor) &&
  version === 1 &&
  (!constatacion ||
    (deEstaCarga(constatacion.cargadaPor) &&
      constatacion.constatadaPor.cargo === CARGO_EN_LA_AC &&
      (!constatacion.confirmacion ||
        constatacion.confirmacion.confirmadaPor === `usuario:${USUARIOS["jefe-via-belgrano"].id}`)));
type CasoDeReclamo = { clave: string; estado?: string; acta?: true; confirmar?: true };
const CASOS_DE_RECLAMO: readonly CasoDeReclamo[] = [
  { clave: "RECLAMO-SIN-ESTADO" },
  { clave: "RECLAMO-SIN-ACTA", estado: "malo" },
  { clave: "RECLAMO-ACTA-SIN-CONFIRMAR", acta: true },
  { clave: "RECLAMO-ACTA-CONFIRMADA", acta: true, confirmar: true },
];

/** Contrato 9.6.7: en Belgrano, la única línea con un segundo usuario que confirme el acta de constatación. */
async function reclamar(cliente: Cliente, { referencia }: Contexto, bienes: readonly Bien[], pendientes: string[]) {
  const existentes = await listar<Reclamo>(cliente, RECLAMOS, "reclamos");
  for (const [i, { clave, estado, acta, confirmar }] of CASOS_DE_RECLAMO.entries()) {
    const bien = bienes[i];
    if (!bien) continue;
    let reclamo =
      conLaClave(existentes, clave, (r) => [r.referencia, r.descripcion]) ??
      (await cliente.hacer<Reclamo>("concesionario", RECLAMOS, {
        bienId: bien.id,
        fecha: diaDeHace(referencia, 20),
        referencia: textoConClave(clave, "nota inventada de la AC"),
        descripcion: textoConClave(clave, "reclamo inventado"),
        ...(estado ? { estadoConstatado: estado } : {}),
      }));
    const completo = confirmar ? reclamo.constatacion?.comunicaciones.length : reclamo.constatacion;
    if (!acta || completo) continue;
    // El acta da el escudo del 9.6.7 y sale a la CNRT y al concedente: con algo de una persona, sigue ella.
    if (!sinCambiosDeOtro(reclamo)) {
      pendientes.push(`Bienes, acta de ${clave}: el reclamo o su acta los cargó, cambió o confirmó una persona`);
      continue;
    }
    const url = `${RECLAMOS}/${reclamo.id}/constatacion`;
    if (!reclamo.constatacion) {
      await cliente.hacer("concesionario", url, {
        estadoConstatado: "regular",
        constatadaPor: { nombre: NOMBRES[i], cargo: CARGO_EN_LA_AC },
        fechaDeConstatacion: diaDeHace(referencia, 15),
        archivo: pdf(`Acta de constatación ${clave}`),
      });
      reclamo = await cliente.leer<Reclamo>("concesionario", `${RECLAMOS}/${reclamo.id}`);
    }
    if (!confirmar) continue;
    // La confirma una persona distinta de la que cargó el acta.
    if (!reclamo.constatacion?.confirmacion) await cliente.hacer("jefe-via-belgrano", `${url}/confirmacion`, {});
    await cliente.hacer("concesionario", `${url}/comunicaciones`, {
      medio: "nota_con_cargo",
      destinatarios: ["cnrt", "concedente"],
      fechaDeEnvio: diaDeHace(referencia, 0),
      constanciaDeEnvio: pdf(`Constancia de envío ${clave}`),
    });
  }
}

export async function cargarBienes(cliente: Cliente, contexto: Contexto): Promise<CargaDeModulo> {
  const pendientes: string[] = [];
  for (const linea of LINEAS) {
    if (!contexto.tramos[linea].length) {
      pendientes.push(`Bienes de ${linea}: la red de la línea no está cargada`);
      continue;
    }
    const bienes = await cargarInventario(cliente, contexto, linea);
    await relevar(cliente, contexto, linea, bienes);
    await observar(cliente, contexto, linea, bienes);
    await ocupar(cliente, contexto, linea, bienes);
    if (linea !== "belgrano") continue;
    await congelar(cliente, contexto, pendientes);
    await reclamar(cliente, contexto, bienes, pendientes);
  }

  const bienes = await listar<Bien>(cliente, INVENTARIO, "bienes");
  const relevados = await listar<Relevado>(cliente, RELEVAMIENTOS, "bienes");
  const observaciones = await listar<Observacion>(cliente, OBSERVACIONES, "observaciones");
  const ocupaciones = await listar<Ocupacion>(cliente, OCUPACIONES, "ocupaciones");
  const informes = await listar<object>(cliente, INFORMES, "informes");
  const iniciales = await listar<object>(cliente, INICIALES, "inventarios");
  const reclamos = await listar<Reclamo>(cliente, RECLAMOS, "reclamos");
  return {
    cuenta: {
      ...contar(bienes, (b) => `bien ${b.clase}`),
      ...contar(relevados, (r) => `existencia ${r.existencia}`),
      ...contar(observaciones, (o) => (o.fotos.length ? "observación con foto" : "observación sin foto")),
      ...contar(ocupaciones, (o) => (o.liberadaEl ? "ocupación liberada" : "ocupación en curso")),
      ...contar(informes, () => "informe conjunto cerrado"),
      ...contar(iniciales, () => "inventario inicial congelado"),
      ...contar(reclamos, (r) => `reclamo ${r.evaluacion.constatacion.apoyo}`),
    },
    pendientes,
  };
}
