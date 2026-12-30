// Implementación del puerto `ConsultasDeRed` (ADR 0009 §2). La interfaz está en `contratos.ts`, que nunca reexporta
// este archivo: las apps la arman con `crearConsultasDeRed()` en su punto de composición y la inyectan al registrar a
// cada consumidor. Solo lee, con el ejecutor del consumidor (su `Kysely` o su transacción) y la fecha explícita, y
// devuelve objetos planos congelados, sin tipos de Kysely ni filas de la base. Lo que nombra a una persona no sale (ADR 0009 §2).
// `leerActaConfirmada` va aparte del puerto: exige una transacción, porque además toma un candado (T1-453).
import { sql } from "@crm/db";
import { ubicacionInvalida } from "@crm/red";
import { segmentosDeCapaALaFecha } from "./aplicacion/capas.ts";
import { ubicacionDeLaFicha } from "./aplicacion/ficha.ts";
import { candadoDelActaDeTdP } from "./aplicacion/inventarioDeInicio.ts";
import { jurisdiccionesALaFecha } from "./aplicacion/jurisdicciones.ts";
import { obrasDeArteCercanas } from "./aplicacion/obrasDeArte.ts";
import { pasoANivelPorId, pasosANivelCercanos, pasosANivelCercanosDeVarias } from "./aplicacion/pasosANivel.ts";
import { prestacionesDelKm, prestacionesDelTramo } from "./aplicacion/prestaciones.ts";
import { estacionesCercanas } from "./aplicacion/puntos.ts";
import { tramosALaFecha } from "./aplicacion/redALaFecha.ts";
import { ramalesAsignados, responsablesALaFecha, responsablesDelKm } from "./aplicacion/responsables.ts";
import { situacionesALaFecha } from "./aplicacion/situacion.ts";
import { limitesDeZonaALaFecha } from "./aplicacion/zonas.ts";
import type {
  AsignacionesDeRed,
  AtributoDelKm,
  ClaseDelKm,
  Conexion,
  ConsultaDeCercania,
  ConsultaDeFicha,
  ConsultaDePasoANivel,
  ConsultaDeTramo,
  ConsultaDeUbicacion,
  ConsultasDeRed,
  FichaDeUbicacion,
  JurisdiccionDeLaUbicacion,
  LeerActaConfirmadaDeLaRed,
  SegmentoDeCapaDeLaRed,
  SoloLectura,
  UbicacionEnLaRed,
  VelocidadesDeTramo,
  VelocidadVigente,
  ZonaDelKm,
} from "./contratos.ts";
import { atributosEn, SIN_DATO, type ValorDeClase } from "./dominio/capas.ts";
import { claseMeta } from "./dominio/claseDeVia.ts";
import { jurisdiccionEn } from "./dominio/jurisdiccion.ts";
import { normalizarKm } from "./dominio/km.ts";
import { EMPRESA_CONCESIONARIA } from "./dominio/responsables.ts";
import { situacionEnLaConcesion } from "./dominio/tramos.ts";
import { esFechaCivil } from "./dominio/vigencia.ts";
import { zonaEn } from "./dominio/zonas.ts";

/** Congela el objeto y todo lo que tiene adentro: el consumidor no puede modificar lo que devuelve el puerto. */
function congelar<T>(valor: T): SoloLectura<T> {
  if (typeof valor === "object" && valor !== null) {
    for (const hijo of Object.values(valor)) congelar(hijo);
    Object.freeze(valor);
  }
  return valor as SoloLectura<T>;
}

/** La ubicación validada: el km normalizado a la milésima (`km-invalido`, 422) y la fecha AAAA-MM-DD. */
const ubicacion = (consulta: ConsultaDeUbicacion) => ({
  ramal: String(consulta?.ramal ?? ""),
  km: normalizarKm(consulta?.km),
  fecha: consulta?.fecha,
});

/** Opciones de las apps al armar el puerto. */
export type OpcionesDeConsultasDeRed = {
  /** La empresa del concesionario, responsable por defecto de cada km (`EMPRESA_CONCESIONARIA` si no se dice). */
  empresaConcesionaria?: string;
  /** La toma de posesión de la concesión, para la clase meta de la ficha (técnico 26.2.6), si se conoce. */
  tomaDePosesion?: string;
};

/** La ubicación con los tramos concesionados de su ramal que rigen ese día. */
type UbicacionConTramos = {
  ramal: string;
  km: number;
  fecha: string;
  tramos: Awaited<ReturnType<typeof tramosALaFecha>>;
};

/**
 * El tramo concesionado del km a la fecha (REQ-RED-001), con la situación (REQ-RED-005) y los responsables
 * (REQ-RED-006) que regían ese día, o la marca «fuera de la concesión». Sin las capas: las suman `tramo` y la ficha.
 */
async function tramoDelKm(conexion: Conexion, ubicacion: UbicacionConTramos, empresaConcesionaria: string) {
  const { ramal, km, fecha, tramos } = ubicacion;
  const enLaConcesion = situacionEnLaConcesion(tramos, { ramal, km, fecha });
  if (!enLaConcesion.dentro) return { dentro: false as const, situacion: enLaConcesion.situacion };
  const { cambio: _cambio, ...tramoDeLaUbicacion } = enLaConcesion.tramo;
  const [situacion] = await situacionesALaFecha(conexion, { fecha, tramoIds: [tramoDeLaUbicacion.tramoId] });
  const asignaciones = await responsablesALaFecha(conexion, { fecha, ramal });
  return {
    dentro: true as const,
    tramo: tramoDeLaUbicacion,
    situacion: situacion ?? null,
    responsables: responsablesDelKm(asignaciones, tramoDeLaUbicacion, { km, fecha }, empresaConcesionaria),
  };
}

async function tramo(
  conexion: Conexion,
  consulta: ConsultaDeUbicacion,
  empresaConcesionaria: string,
): Promise<UbicacionEnLaRed> {
  const { ramal, km, fecha } = ubicacion(consulta);
  // `tramosALaFecha` rechaza una fecha inválida (`ubicacion-invalida`, 400).
  const tramos = await tramosALaFecha(conexion, { fecha, ramal });
  const lugar = await tramoDelKm(conexion, { ramal, km, fecha, tramos }, empresaConcesionaria);
  if (!lugar.dentro) return congelar({ ramal, km, fecha, ...lugar });
  const { clase, velocidad, cargaPorEje, zona } = await capasDelKm(conexion, { ramal, km, fecha, tramos });
  return congelar({
    ramal,
    km,
    fecha,
    ...lugar,
    clase: valorDelKm<ValorDeClase>(clase),
    velocidad: valorDelKm(velocidad),
    cargaPorEje: valorDelKm(cargaPorEje),
    zona,
  });
}

/**
 * Las capas del km a la fecha: la clase, la velocidad y la carga por eje (o «sin dato»), con el menor valor de cada vía en el
 * km que comparten dos segmentos (`segmentosDelKm`; REQ-RED-010), y la zona de vía, que es una sola.
 */
async function capasDelKm(conexion: Conexion, ubicacion: UbicacionConTramos) {
  const { ramal, km, fecha } = ubicacion;
  // REQ-RED-008 y REQ-RED-009: la clase, la velocidad y la carga por eje que regían en ese km, o «sin dato».
  const atributos = atributosEn(
    await segmentosDeCapaALaFecha(conexion, { fecha, ramal, capa: ["clase", "velocidad", "carga-por-eje"] }),
    ubicacion,
  );
  // REQ-RED-021: la zona de vía en que cae el km a la fecha, para el registro de inspecciones.
  const limite = zonaEn(await limitesDeZonaALaFecha(conexion, { fecha, ramal }), { ramal, km, fecha });
  const zona: ZonaDelKm | null = limite
    ? {
        zonaId: limite.zonaId,
        linea: limite.linea,
        codigo: limite.codigo,
        nombre: limite.nombre,
        limite: { ramal: limite.ramal, kmDesde: limite.kmDesde, kmHasta: limite.kmHasta },
        vigenteDesde: limite.vigenteDesde,
        vigenteHasta: limite.vigenteHasta,
      }
    : null;
  return {
    clase: atributos.clase,
    velocidad: atributos.velocidad,
    cargaPorEje: atributos["carga-por-eje"],
    zona,
  };
}

/**
 * La ficha de una ubicación a la fecha (REQ-RED-035; técnico 9.2.1 inc. 2 y 25.3.7.10): todo lo que hay y rige en ese
 * punto, leído con la fecha explícita, así que una fecha pasada devuelve exactamente lo que regía ese día (REQ-RED-033;
 * anexo IV 5). ADR 0009 §2: nunca sale un dato personal; por eso la situación va sin su cambio (que dice quién la cargó)
 * y las OdA con su calificación sin el inspector, y no hay filtro por usuario: autorizar es del consumidor.
 */
async function ficha(
  conexion: Conexion,
  consulta: ConsultaDeFicha,
  opciones: { empresaConcesionaria: string; tomaDePosesion?: string },
): Promise<FichaDeUbicacion> {
  // Técnico 26.2.6: sin la TdP no se puede decir la meta; no se inventa.
  const tomaDePosesion = consulta?.tomaDePosesion ?? opciones.tomaDePosesion;
  if (tomaDePosesion !== undefined && !esFechaCivil(tomaDePosesion)) {
    throw ubicacionInvalida("La toma de posesión va como AAAA-MM-DD", [
      { campo: "tomaDePosesion", mensaje: "La fecha va como AAAA-MM-DD" },
    ]);
  }
  if (consulta?.obras !== undefined && !Array.isArray(consulta.obras)) {
    throw ubicacionInvalida("Las obras comprometidas van en una lista", [
      { campo: "obras", mensaje: "Indicá las obras comprometidas como una lista" },
    ]);
  }
  const { ramal, km, fecha, distanciaKm, proyeccion } = await ubicacionDeLaFicha(conexion, consulta);
  const ubicacion = { ramal, km, fecha };
  const cercania = { ...ubicacion, distanciaKm };
  const conTramos = { ...ubicacion, tramos: await tramosALaFecha(conexion, { fecha, ramal }) };
  const [lugar, provincia, capas, estaciones, pasosANivel, obrasDeArte] = await Promise.all([
    tramoDelKm(conexion, conTramos, opciones.empresaConcesionaria),
    jurisdiccion(conexion, ubicacion),
    capasDelKm(conexion, conTramos),
    estacionesCercanas(conexion, cercania),
    pasosANivelCercanos(conexion, cercania),
    obrasDeArteCercanas(conexion, cercania),
  ]);
  const segmentosDeClase = valorDelKm<ValorDeClase>(capas.clase);
  const clase: ClaseDelKm =
    segmentosDeClase === SIN_DATO
      ? SIN_DATO
      : segmentosDeClase.map((s) => ({
          ...s,
          meta:
            tomaDePosesion === undefined
              ? null
              : claseMeta(
                  { ramal, kmDesde: s.kmDesde, kmHasta: s.kmHasta, valor: s.valor },
                  { fecha, tomaDePosesion, obras: consulta.obras ?? [] },
                ),
        }));
  let situacion: FichaDeUbicacion["situacion"];
  if (!lugar.dentro) situacion = lugar.situacion;
  else if (!lugar.situacion) situacion = null;
  else {
    const { cambio: _cambio, ...sinCambio } = lugar.situacion;
    situacion = sinCambio;
  }
  const jurisdiccionDeLaFicha = provincia
    ? {
        provincia: provincia.provincia,
        departamento: provincia.departamento,
        municipio: provincia.municipio,
        segmento: provincia.segmento,
      }
    : null;
  return congelar({
    ramal,
    km,
    fecha,
    distanciaKm,
    proyeccion,
    dentro: lugar.dentro,
    tramo: lugar.dentro ? lugar.tramo : null,
    situacion,
    responsables: lugar.dentro ? lugar.responsables : null,
    clase,
    velocidad: valorDelKm(capas.velocidad),
    cargaPorEje: valorDelKm(capas.cargaPorEje),
    jurisdiccion: jurisdiccionDeLaFicha,
    zona: capas.zona,
    estaciones,
    pasosANivel,
    obrasDeArte,
  }) as FichaDeUbicacion;
}

/** Una capa en el km para el puerto: el segmento que vale, o uno por vía, con su valor, sin el cambio ni el origen, o «sin dato». */
function valorDelKm<V>(segmentos: SegmentoDeCapaDeLaRed[] | typeof SIN_DATO): AtributoDelKm<V> {
  if (segmentos === SIN_DATO) return SIN_DATO;
  return segmentos.map((s) => ({
    segmentoId: s.segmentoId,
    via: s.via,
    kmDesde: s.kmDesde,
    kmHasta: s.kmHasta,
    valor: s.valor as V,
    vigenteDesde: s.vigenteDesde,
    vigenteHasta: s.vigenteHasta,
  }));
}

async function jurisdiccion(
  conexion: Conexion,
  consulta: ConsultaDeUbicacion,
): Promise<JurisdiccionDeLaUbicacion | null> {
  const { ramal, km, fecha } = ubicacion(consulta);
  const segmento = jurisdiccionEn(await jurisdiccionesALaFecha(conexion, { fecha, ramal }), { ramal, km, fecha });
  if (!segmento) return null;
  return congelar({
    ramal,
    km,
    fecha,
    provincia: segmento.provincia,
    departamento: segmento.departamento,
    municipio: segmento.municipio,
    segmento: {
      jurisdiccionId: segmento.jurisdiccionId,
      kmDesde: segmento.kmDesde,
      kmHasta: segmento.kmHasta,
      fuente: segmento.fuente,
    },
  });
}

/** Sin su contacto, que puede ser el nombre de una persona (Ley 25.326). */
const sinContacto = <P extends { contacto: string | null }>({ contacto: _contacto, ...precaucion }: P) => precaucion;

async function velocidadVigente(conexion: Conexion, consulta: ConsultaDeUbicacion): Promise<VelocidadVigente> {
  const { precauciones, ...permanente } = await prestacionesDelKm(conexion, consulta);
  return congelar({ ...permanente, precauciones: precauciones.map(sinContacto) });
}

async function velocidadesDeTramo(conexion: Conexion, consulta: ConsultaDeTramo): Promise<VelocidadesDeTramo> {
  const { decisiones: _decisiones, precauciones, ...permanente } = await prestacionesDelTramo(conexion, consulta);
  return congelar({ ...permanente, precauciones: precauciones.map(sinContacto) });
}

/**
 * La implementación del puerto de consulta de la red contra el esquema `red_ferroviaria`, con todos sus métodos
 * (también los opcionales de la interfaz, como `estacionesCercanas`, `pasosANivelCercanos` y `obrasDeArteCercanas`).
 */
export function crearConsultasDeRed(opciones: OpcionesDeConsultasDeRed = {}): Required<ConsultasDeRed> {
  const empresaConcesionaria = opciones.empresaConcesionaria ?? EMPRESA_CONCESIONARIA;
  return Object.freeze({
    tramo: (conexion: Conexion, consulta: ConsultaDeUbicacion) => tramo(conexion, consulta, empresaConcesionaria),
    jurisdiccion,
    // REQ-RED-012: las estaciones, apeaderos, puertos y patios del ramal a menos de la distancia pedida.
    estacionesCercanas: async (conexion: Conexion, consulta: ConsultaDeCercania) =>
      congelar(await estacionesCercanas(conexion, consulta)),
    // REQ-RED-013: los pasos a nivel del ramal a menos de la distancia pedida, con sus atributos de la fecha.
    pasosANivelCercanos: async (conexion: Conexion, consulta: ConsultaDeCercania) =>
      congelar(await pasosANivelCercanos(conexion, consulta)),
    // REQ-RED-013: lo mismo para varias ubicaciones, en el mismo orden y con una sola consulta a la base.
    pasosANivelCercanosDeVarias: async (conexion: Conexion, ubicaciones: readonly ConsultaDeCercania[]) =>
      congelar(await pasosANivelCercanosDeVarias(conexion, ubicaciones)),
    // REQ-RED-013 y REQ-RED-014: un PaN por su id, con su línea, ramal y km y si regía en la fecha (o `null`).
    pasoANivel: async (conexion: Conexion, consulta: ConsultaDePasoANivel) =>
      congelar(await pasoANivelPorId(conexion, consulta)),
    // REQ-RED-017 y REQ-RED-018: las obras de arte del ramal a menos de la distancia pedida, con su calificación.
    obrasDeArteCercanas: async (conexion: Conexion, consulta: ConsultaDeCercania) =>
      congelar(await obrasDeArteCercanas(conexion, consulta)),
    // REQ-RED-035 y REQ-RED-033: la ficha de una ubicación con todo lo que regía en ese punto a la fecha.
    ficha: (conexion: Conexion, consulta: ConsultaDeFicha) =>
      ficha(conexion, consulta, { empresaConcesionaria, tomaDePosesion: opciones.tomaDePosesion }),
    // REQ-RED-010: la velocidad máxima y la carga por eje permanentes y, aparte, las precauciones de los boletines de vía.
    velocidadVigente,
    velocidadesDeTramo,
  });
}

/**
 * La consulta inversa de ADR 0009 §4 (`ramalesAsignados(conexion, { empresa, fecha })`), con la forma exacta de la
 * interfaz `AsignacionesDeRed` de `plataforma/identidad`: las apps la inyectan al registrar el plugin de identidad.
 * Devuelve una lista nueva de `{ linea, ramal }` en cada llamada (mutable, como la pide la interfaz de identidad).
 */
export function crearAsignacionesDeRed(opciones: OpcionesDeConsultasDeRed = {}): AsignacionesDeRed {
  const empresaConcesionaria = opciones.empresaConcesionaria ?? EMPRESA_CONCESIONARIA;
  return Object.freeze({
    ramalesAsignados: (conexion: Conexion, consulta: { empresa: string; fecha: string }) =>
      ramalesAsignados(conexion, consulta, empresaConcesionaria),
  });
}

/**
 * Con qué Acta de TdP se congeló la red de la línea (REQ-RED-022; PBCG 2.1.1.1; contrato 5.4.2): la fecha y la referencia
 * del acta confirmada, que la base no deja cambiar, o `null` si no hay ninguna. Es una por línea
 * (`actas_de_tdp_una_confirmada`). Si la lectura falla, falla también para quien llama.
 *
 * Toma el candado de la confirmación y lee en otra sentencia: en READ COMMITTED cada sentencia ve lo confirmado hasta que
 * empieza, así que después de esperar ve lo que dejó la otra transacción. En REPEATABLE READ o SERIALIZABLE la foto es de
 * antes de la espera y diría `null` con el acta ya confirmada: por eso se rechaza, antes de tomar el candado.
 */
export const leerActaConfirmada: LeerActaConfirmadaDeLaRed = async (trx, { linea }) => {
  if (!trx.isTransaction) {
    throw new Error(
      "leerActaConfirmada va dentro de la transacción de quien la usa: pasá su Transaction, no el Kysely",
    );
  }
  const { rows: ajustes } = await sql<{ aislamiento: string }>`
    select current_setting('transaction_isolation') as aislamiento`.execute(trx);
  const aislamiento = ajustes[0]?.aislamiento;
  if (aislamiento !== "read committed") {
    throw new Error(
      `leerActaConfirmada necesita READ COMMITTED y la transacción es ${aislamiento?.toUpperCase()}: no vería el acta confirmada mientras esperaba`,
    );
  }
  await candadoDelActaDeTdP(linea).execute(trx);
  const { rows } = await sql<{ fechaDelActa: string; referenciaDelActa: string }>`
    select fecha_del_acta::text as "fechaDelActa", referencia_del_acta as "referenciaDelActa"
      from red_ferroviaria.actas_de_tdp
     where linea = ${linea} and estado = 'confirmada'`.execute(trx);
  return rows[0] ?? null;
};
