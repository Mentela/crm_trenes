// Inventario de inicio de la red (REQ-RED-022) y discrepancias del informe inicial (REQ-RED-023).
//
// - `registrarActaDeTdP`: al labrar el acta de TdP congela la red de la línea que rige ese día (tramos con su situación,
//   capas de clase, velocidad, carga por eje y superestructura, PaN y OdA con su calificación) con su huella SHA-256
//   (contrato 6.1.4 a 6.1.6 y 9.6.7), y lo que la describe y la respalda: nombres, estaciones, límites, responsables, causas
//   y lo corregido antes del acta (`redRecibida.ts`; T1-611). La base rechaza editarlo o borrarlo.
// - `compararConElInventarioDeInicio`: por elemento, qué atributo empeoró respecto del inventario y desde cuándo
//   (contrato 9.6.7; circular 5, C125 (a) y (b): en los 2 primeros años solo se sanciona el deterioro).
// - `registrarDiscrepancia`: una corrección de un dato del pliego (el valor que regía el día del relevamiento y el
//   relevado) o una observación de estado, con la fuente del relevamiento y quién la cargó (contrato 6.1.1, 6.1.3 y
//   6.1.5; circular 2, C63; circular 5, C112). Después del cierre del informe inicial, fuera de término (6.3.5).
// - `cerrarInformeInicial` y `discrepanciasDelInformeInicial`: el cierre y el listado por línea para el informe.
// Cada escritura va en una transacción que audita (con la huella, encadenada en la auditoría: ADR 0017, D) y publica.
import { auditar } from "@crm/auditoria";
import { enTransaccion, type Kysely, sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import { ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type { TablasDeRed } from "@crm/red";
import {
  type AtributoEmpeorado,
  type CantidadesDelInventario,
  type CierreDelInformeInicial,
  type ComparacionConElInventarioDeInicio,
  type Conexion,
  type ContenidoDelInventarioDeInicio,
  type ContenidoRecibido,
  type CorreccionEnLaLineaDeBase,
  type CorreccionNoAplicadaEnLaLineaDeBase,
  type DatosDiscrepanciaRegistrada,
  type DiscrepanciaDelInformeInicial,
  type DiscrepanciasDelInformeInicial,
  EVENTOS_DE_RED_FERROVIARIA,
  type InventarioDeInicio,
  type InventarioDeInicioCompleto,
  type ObraDeArteDeLaRed,
  type PasoANivelDeLaRed,
  type SegmentoDeCapaDeLaRed,
  type SituacionDelTramo,
  type UbicacionDelElemento,
  type VersionDeCondicionLegal,
  type VersionDeTramo,
} from "../contratos.ts";
import type { TablasDeRedFerroviaria } from "../db/esquema.ts";
import { redCambiada } from "../dominio/actaDeTdP.ts";
import { huellaDeContenido, jsonCanonico, nuevaSal } from "../dominio/huella.ts";
import {
  CAPAS_DEL_INVENTARIO,
  type CorreccionDelInforme,
  claveDeElemento,
  discrepanciaInvalida,
  type ElementoDeLaRed,
  empeoramientos,
  erroresDelValorCorregido,
  esPeor,
  type FuenteDelRelevamiento,
  finDelInformeInicial,
  fueraDeTermino,
  informeInicialInvalido,
  informeInicialYaCerrado,
  inicioDelEmpeoramiento,
  inventarioDeInicioRegistrado,
  inventarioDeInicioVacio,
  lineaDeBase,
  sinInventarioDeInicio,
  TIPOS_DE_ELEMENTO,
  type TipoDeDiscrepancia,
  type TipoDeElemento,
  validarActaDeTdP,
  validarCierreDelInformeInicial,
  validarDiscrepancia,
  valorCorregidoVigente,
} from "../dominio/inventarioDeInicio.ts";
import {
  FORMATO_DEL_INVENTARIO,
  type Omision,
  type OmisionPedida,
  omitirTextos,
  type RedRecibida,
  validarOmisiones,
} from "../dominio/redRecibida.ts";
import { esFechaCivil, type FechaCivil, fechaCivilEnArgentina } from "../dominio/vigencia.ts";
import { segmentosDeCapaALaFecha, versionesDelSegmento } from "./capas.ts";
import { condicionesALaFecha } from "./condicionLegal.ts";
import { sinCitarLaFila } from "./errorSinLaFila.ts";
import { calificacionesDeObraDeArte, obrasDeArteALaFecha, obrasDeArteRecibidas } from "./obrasDeArte.ts";
import { pasosANivelALaFecha, versionesDelPasoANivel } from "./pasosANivel.ts";
import { tramosALaFecha } from "./redALaFecha.ts";
import { completarLaRed, type RedLeida } from "./redRecibida.ts";
import { situacionesALaFecha, situacionesDelTramo } from "./situacion.ts";
import { auditarSinTextos } from "./textosDeLaAuditoria.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Tablas = TablasDeRedFerroviaria & Pick<TablasDeRed, "red.lineas" | "red.ramales">;

const fechaInvalida = (campo: string) =>
  new ErrorDeDominio({
    codigo: "ubicacion-invalida",
    titulo: "Ubicación inválida",
    estado: 400,
    detalle: `${campo}: la fecha va como AAAA-MM-DD`,
    errores: [{ campo, mensaje: "La fecha va como AAAA-MM-DD" }],
  });

/** El día siguiente de una fecha civil. */
const diaSiguiente = (fecha: FechaCivil): FechaCivil =>
  new Date(Date.parse(`${fecha}T12:00:00Z`) + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const ORDEN_DE_TIPO = new Map(TIPOS_DE_ELEMENTO.map((t, i) => [t, i]));

function ordenar(elementos: ElementoDeLaRed[]): ElementoDeLaRed[] {
  return elementos.sort(
    (a, b) =>
      (ORDEN_DE_TIPO.get(a.tipo) as number) - (ORDEN_DE_TIPO.get(b.tipo) as number) ||
      (a.ramal < b.ramal ? -1 : a.ramal > b.ramal ? 1 : 0) ||
      Math.min(a.kmDesde, a.kmHasta) - Math.min(b.kmDesde, b.kmHasta) ||
      Number(a.id) - Number(b.id),
  );
}

/**
 * De qué fila del pliego sale, sin el nombre del archivo que se importó (T1-500; Ley 25.326): lo escribe quien importa y
 * puede nombrar a una persona, y lo congelado no se corrige. La línea, la página y la fila ya dicen cuál es.
 */
function filaDeOrigen<O extends { archivo: string }>(origen: O): Omit<O, "archivo">;
function filaDeOrigen<O extends { archivo: string }>(origen: O | null): Omit<O, "archivo"> | null;
function filaDeOrigen<O extends { archivo: string }>(origen: O | null) {
  if (origen === null) return null;
  const { archivo: _archivo, ...fila } = origen;
  return fila;
}

const deTramo = (t: VersionDeTramo, situacion: string | null): ElementoDeLaRed => ({
  clave: claveDeElemento("tramo", t.tramoId),
  tipo: "tramo",
  id: t.tramoId,
  linea: t.linea,
  ramal: t.ramal,
  kmDesde: t.kmDesde,
  kmHasta: t.kmHasta,
  atributos: { kmDesde: t.kmDesde, kmHasta: t.kmHasta, origen: t.origen, situacion },
});

const deSegmento = (s: SegmentoDeCapaDeLaRed): ElementoDeLaRed => ({
  clave: claveDeElemento("segmento-de-capa", s.segmentoId),
  tipo: "segmento-de-capa",
  id: s.segmentoId,
  linea: s.linea,
  ramal: s.ramal,
  kmDesde: s.kmDesde,
  kmHasta: s.kmHasta,
  atributos: {
    capa: s.capa,
    via: s.via,
    kmDesde: s.kmDesde,
    kmHasta: s.kmHasta,
    [s.capa]: s.valor,
    origen: filaDeOrigen(s.origen),
  },
  // Contrato 9.6.7: la clase exigida se congela con el acto que la fijó, y la recibida, con su fundamento.
  respaldos: s.respaldos,
});

function dePaso(p: PasoANivelDeLaRed, legal: VersionDeCondicionLegal | undefined): ElementoDeLaRed {
  const { pasoANivelId, linea, ramal, km, origen, atributos, ...fijos } = p;
  return {
    clave: claveDeElemento("paso-a-nivel", pasoANivelId),
    tipo: "paso-a-nivel",
    id: pasoANivelId,
    linea,
    ramal,
    kmDesde: km,
    kmHasta: km,
    atributos: {
      km,
      ...fijos,
      proteccion: atributos.proteccion,
      zonaUrbana: atributos.zonaUrbana,
      senalP1: atributos.senalP1,
      senalP3: atributos.senalP3,
      // Anexo IV 5.3, que sanciona «en los términos de la cláusula 9.6.7»: queda la condición que rige el día del acta
      // según todo lo registrado hasta congelar, incluidas las correcciones cargadas después de esa fecha. No es un
      // atributo que se compare, y estar en el inventario no saca al paso del listado de exposición (5.3.3), que no lo lee.
      condicionLegal: legal
        ? { condicion: legal.condicion, antecedente: legal.antecedente }
        : { sinDato: true, texto: "" },
      origen: filaDeOrigen(origen),
    },
  };
}

function deObra(o: ObraDeArteDeLaRed): ElementoDeLaRed {
  const { obraDeArteId, linea, ramal, km, alcance: _, vigenteDesde: __, origen, calificacion, ...datos } = o;
  return {
    clave: claveDeElemento("obra-de-arte", obraDeArteId),
    tipo: "obra-de-arte",
    id: obraDeArteId,
    linea,
    ramal,
    kmDesde: km,
    kmHasta: km,
    atributos: { km, ...datos, calificacion: calificacion?.calificacion ?? null, origen: filaDeOrigen(origen) },
  };
}

type ConsultaDeElementos = {
  linea: string;
  fecha: FechaCivil;
  tipos?: readonly TipoDeElemento[];
  comoSeRecibe?: boolean;
};

/**
 * La red de una línea que rige en `fecha`, elemento por elemento (de los tipos pedidos; por omisión, todos): los tramos
 * con su situación, los segmentos de las capas del inventario, los PaN con sus atributos y su condición legal y las OdA
 * dentro de la concesión con su calificación vigente. Ordenada por tipo, ramal, km e id: el mismo estado da el mismo
 * contenido. Con `comoSeRecibe`, la calificación es la que congela el acta (`calificacionRecibidaEn`).
 */
export async function elementosDeLaRedALaFecha(
  conexion: Conexion,
  consulta: ConsultaDeElementos,
): Promise<ElementoDeLaRed[]> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida("fecha");
  return (await leerLaRed(conexion, consulta)).elementos;
}

async function leerLaRed(conexion: Conexion, consulta: ConsultaDeElementos): Promise<RedLeida> {
  const { linea, fecha } = consulta;
  const tipos = new Set(consulta.tipos ?? TIPOS_DE_ELEMENTO);
  const elementos: ElementoDeLaRed[] = [];
  let tramos: VersionDeTramo[] = [];
  let situaciones: SituacionDelTramo[] = [];
  let obras: ObraDeArteDeLaRed[] = [];
  if (tipos.has("tramo")) {
    tramos = (await tramosALaFecha(conexion, { fecha })).filter((t) => t.linea === linea);
    situaciones =
      tramos.length === 0 ? [] : await situacionesALaFecha(conexion, { fecha, tramoIds: tramos.map((t) => t.tramoId) });
    const porTramo = new Map(situaciones.map((s) => [s.tramoId, s.situacion]));
    elementos.push(...tramos.map((t) => deTramo(t, porTramo.get(t.tramoId) ?? null)));
  }
  if (tipos.has("segmento-de-capa")) {
    const segmentos = await segmentosDeCapaALaFecha(conexion, { fecha, linea, capa: CAPAS_DEL_INVENTARIO });
    elementos.push(...segmentos.map(deSegmento));
  }
  if (tipos.has("paso-a-nivel")) {
    const pasos = await pasosANivelALaFecha(conexion, { fecha, linea });
    const ids = pasos.map((p) => p.pasoANivelId);
    const condiciones = await condicionesALaFecha(conexion, ids, fecha);
    elementos.push(...pasos.map((p) => dePaso(p, condiciones.get(p.pasoANivelId))));
  }
  if (tipos.has("obra-de-arte")) {
    // REQ-RED-007: lo que queda más allá de un límite no es de la concesión.
    const leer = consulta.comoSeRecibe ? obrasDeArteRecibidas : obrasDeArteALaFecha;
    obras = (await leer(conexion, { fecha, linea })).filter((o) => o.alcance === "concesion");
    elementos.push(...obras.map(deObra));
  }
  return { elementos: ordenar(elementos), tramos, situaciones, obras };
}

/** La red de la línea como se recibe ese día, con lo que la describe y la respalda y sin omitir nada (T1-611). */
export async function redRecibidaALaFecha(
  conexion: Conexion,
  consulta: { linea: string; fecha: FechaCivil },
): Promise<RedRecibida> {
  return completarLaRed(conexion, consulta, await leerLaRed(conexion, { ...consulta, comoSeRecibe: true }));
}

/**
 * Lo que congela el acta: la red recibida, los textos omitidos y el valor al azar de su huella (T1-611). Lo arman igual quien
 * registra el acta, quien la mira y quien la confirma, con el valor guardado: la huella es la misma si nada cambió.
 */
export async function contenidoDelActa(
  conexion: Conexion,
  acta: { linea: string; fechaDeTdP: FechaCivil; acta: string },
  { omisiones, sal, registrada }: { omisiones: readonly Omision[]; sal: string; registrada: boolean },
): Promise<ContenidoRecibido> {
  const red = await redRecibidaALaFecha(conexion, { linea: acta.linea, fecha: acta.fechaDeTdP });
  return {
    formato: FORMATO_DEL_INVENTARIO,
    ...acta,
    ...omitirTextos(red, omisiones, { registrada }),
    textosOmitidos: [...omisiones],
    sal,
  };
}

/** Candado por línea y recurso: ordena las escrituras del inventario de inicio y del informe inicial de una línea. */
export const candadoDe = (recurso: string, linea: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`red_ferroviaria.${recurso}/${linea}`}, 0))`;

/**
 * El candado que toma la confirmación del Acta de TdP de una línea (contrato 5.4.2). Lo toma también todo lo que no puede
 * cruzarse con ella: la carga inicial, las correcciones y la lectura del acta desde otro módulo (`leerActaConfirmada`).
 */
export const candadoDelActaDeTdP = (linea: string) => candadoDe("inventario-de-inicio", linea);

export async function exigirLinea(trx: Kysely<Tablas>, linea: string) {
  const existe = await trx.selectFrom("red.lineas").select("codigo").where("codigo", "=", linea).executeTakeFirst();
  if (!existe) throw noEncontrado("Línea", linea);
}

export function contar(elementos: readonly ElementoDeLaRed[]): CantidadesDelInventario {
  const cantidades = Object.fromEntries(TIPOS_DE_ELEMENTO.map((t) => [t, 0])) as CantidadesDelInventario;
  for (const e of elementos) cantidades[e.tipo] += 1;
  return cantidades;
}

export type FilaDeInventario = {
  id: string;
  linea: string;
  fecha_de_tdp: string;
  acta: string;
  contenido: ContenidoDelInventarioDeInicio;
  huella: string;
  autor: string;
  registrado_en: Date;
};

export async function leerInventario(conexion: Conexion, linea: string): Promise<FilaDeInventario | undefined> {
  const { rows } = await sql<FilaDeInventario>`
    select id::text as id, linea, fecha_de_tdp::text as fecha_de_tdp, acta, contenido, huella, autor, registrado_en
      from red_ferroviaria.inventarios_de_inicio
     where linea = ${linea}`.execute(conexion);
  return rows[0];
}

const aInventario = (f: FilaDeInventario): InventarioDeInicio => ({
  inventarioId: f.id,
  linea: f.linea,
  fechaDeTdP: f.fecha_de_tdp,
  acta: f.acta,
  huella: f.huella,
  cantidades: contar(f.contenido.elementos),
  autor: f.autor,
  registradoEn: new Date(f.registrado_en).toISOString(),
});

/**
 * Registra el acta de TdP de una línea y congela la red que rige ese día con su huella (REQ-RED-022; contrato 6.1.4 a
 * 6.1.6 y 9.6.7). Uno por línea. Rechaza una entrada inválida o una TdP posterior a hoy (`inventario-de-inicio-invalido`,
 * 422), una línea que no existe (404), una línea que ya tiene su inventario (`inventario-de-inicio-registrado`, 409) y
 * una línea sin red ese día (`inventario-de-inicio-vacio`, 422). La huella queda en la auditoría y en el evento.
 * `omisiones` son los textos anteriores a una corrección que no se congelan (`omision-invalida`, 422; T1-611).
 * `sal` es el valor al azar del acta registrada; sin él se genera uno: no se congela nada con una huella que deje probar textos.
 * Con `huellaEsperada` congela solo esa red: si la que lee para congelar es otra, 409 `red-cambiada` sin insertar nada.
 * Por HTTP solo se llega confirmando un acta que registró otra persona (`actaDeTdP.ts`, T1-421).
 */
export async function registrarActaDeTdP<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: {
    linea: string;
    fechaDeTdP: FechaCivil;
    acta: string;
    omisiones?: readonly OmisionPedida[];
    sal?: string;
    huellaEsperada?: string;
  },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<InventarioDeInicio> {
  const datos = validarActaDeTdP(entrada, fechaCivilEnArgentina(reloj.ahora()));
  const omisiones = validarOmisiones(entrada.omisiones);
  const congelar = async (trx: Transaction<Tablas>) => {
    await candadoDelActaDeTdP(datos.linea).execute(trx);
    await exigirLinea(trx, datos.linea);
    const previo = await leerInventario(trx, datos.linea);
    if (previo) {
      throw inventarioDeInicioRegistrado(
        `${datos.linea} ya tiene su inventario de inicio (${previo.acta}, TdP del ${previo.fecha_de_tdp}): no se cambia`,
      );
    }
    const contenido = await contenidoDelActa(trx, datos, {
      omisiones,
      sal: entrada.sal ?? nuevaSal(),
      registrada: entrada.huellaEsperada !== undefined,
    });
    const huella = huellaDeContenido(contenido);
    // Antes de insertar: con la credencial de la aplicación, la base rechaza otra huella con un 42501 (0020).
    if (entrada.huellaEsperada !== undefined && huella !== entrada.huellaEsperada) throw redCambiada(datos.linea);
    if (contenido.elementos.length === 0) {
      throw inventarioDeInicioVacio(`${datos.linea} no tiene red que rija el ${datos.fechaDeTdP}`);
    }
    const { rows } = await sql<{ id: string; registrado_en: Date }>`
      insert into red_ferroviaria.inventarios_de_inicio (linea, fecha_de_tdp, acta, contenido, huella, autor)
      values (${datos.linea}, ${datos.fechaDeTdP}::date, ${datos.acta}, ${jsonCanonico(contenido)}::jsonb, ${huella},
              ${contexto.actor})
      returning id::text as id, registrado_en`.execute(trx);
    const fila = rows[0] as { id: string; registrado_en: Date };
    const inventario = aInventario({
      ...fila,
      linea: datos.linea,
      fecha_de_tdp: datos.fechaDeTdP,
      acta: datos.acta,
      contenido,
      huella,
      autor: contexto.actor,
    });
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "congelar-inventario-de-inicio",
      recurso: `red-ferroviaria.inventario-de-inicio/${inventario.inventarioId}`,
      despues: inventario,
    });
    const { autor: _autor, ...datosDelEvento } = inventario;
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.inventarioDeInicioCongelado, datos: datosDelEvento });
    return inventario;
  };
  return sinCitarLaFila(enTransaccion(db as unknown as Kysely<Tablas>, congelar));
}

/**
 * El inventario de inicio de una línea con su contenido y la huella recalculada sobre lo guardado (`coincide` si no
 * cambió), o `null` si la línea todavía no lo tiene.
 */
export async function inventarioDeInicio(
  conexion: Conexion,
  consulta: { linea: string },
): Promise<InventarioDeInicioCompleto | null> {
  const fila = await leerInventario(conexion, String(consulta?.linea ?? ""));
  if (!fila) return null;
  const huellaRecalculada = huellaDeContenido(fila.contenido);
  return {
    ...aInventario(fila),
    contenido: fila.contenido,
    verificacion: { huellaRecalculada, coincide: huellaRecalculada === fila.huella },
  };
}

/**
 * Si se compara con la calificación como se recibió. Un inventario del formato 1 la congeló «sin dato» cuando era del mismo
 * día del acta, y se sigue comparando igual.
 */
const comoSeRecibe = ({ contenido }: Pick<FilaDeInventario, "contenido">) => contenido.formato !== undefined;

/** Los valores de un atributo de un elemento a lo largo del tiempo, con el día desde el que rige cada uno. */
async function historiaDelAtributo(
  conexion: Conexion,
  elemento: ElementoDeLaRed,
  atributo: string,
  inventario: Pick<FilaDeInventario, "contenido" | "fecha_de_tdp">,
): Promise<{ desde: FechaCivil; valor: unknown }[]> {
  switch (elemento.tipo) {
    case "tramo":
      return (await situacionesDelTramo(conexion, { tramoId: elemento.id })).map((s) => ({
        desde: s.vigenteDesde,
        valor: s.situacion,
      }));
    case "segmento-de-capa":
      return (await versionesDelSegmento(conexion, { segmentoId: elemento.id })).map((v) => ({
        desde: v.vigenteDesde,
        valor: v.valor,
      }));
    case "paso-a-nivel":
      return (await versionesDelPasoANivel(conexion, { pasoANivelId: elemento.id })).map((v) => ({
        desde: v.vigenteDesde,
        valor: (v as unknown as Record<string, unknown>)[atributo],
      }));
    case "obra-de-arte":
      // REQ-RED-018: una calificación rige desde el día siguiente al de la inspección. La del inventario inicial con la fecha
      // del acta, desde ese día: es como se recibió (`calificacionRecibidaEn`).
      return (await calificacionesDeObraDeArte(conexion, { obraDeArteId: elemento.id })).map((c) => ({
        desde:
          comoSeRecibe(inventario) && c.origen === "inventario-inicial" && c.fecha === inventario.fecha_de_tdp
            ? c.fecha
            : diaSiguiente(c.fecha),
        valor: c.calificacion,
      }));
  }
}

const ubicacionDe = (e: ElementoDeLaRed): UbicacionDelElemento => ({
  clave: e.clave,
  tipo: e.tipo,
  id: e.id,
  ramal: e.ramal,
  kmDesde: e.kmDesde,
  kmHasta: e.kmHasta,
});

/**
 * Las correcciones asentadas en el informe inicial de la línea, para la línea de base de la comparación, cada una con
 * su estado: `conforme` si tiene registrada la conformidad de BCyL o de la CNRT (ADR 0017, A + D; T1-210), si no
 * `propuesta`.
 */
export async function correccionesDelInforme(conexion: Conexion, linea: string): Promise<CorreccionDelInforme[]> {
  const { rows } = await sql<{
    id: string;
    elemento_tipo: TipoDeElemento;
    elemento_id: string;
    atributo: string;
    valor_original: unknown;
    valor_nuevo: unknown;
    relevado_el: string;
    conforme: boolean;
  }>`
    select d.id::text as id, d.elemento_tipo, d.elemento_id::text as elemento_id, d.atributo, d.valor_original,
           d.valor_nuevo, d.relevado_el::text as relevado_el, (c.discrepancia_id is not null) as conforme
      from red_ferroviaria.discrepancias_del_informe_inicial d
      left join red_ferroviaria.correcciones_conformes c on c.discrepancia_id = d.id
     where d.linea = ${linea} and d.tipo = 'correccion'
     order by d.relevado_el, d.id`.execute(conexion);
  return rows.map((f) => ({
    discrepanciaId: f.id,
    clave: claveDeElemento(f.elemento_tipo, f.elemento_id),
    atributo: f.atributo,
    valorNuevo: f.valor_nuevo,
    relevadoEl: f.relevado_el,
    valorOriginal: f.valor_original,
    // ADR 0017 (A + D), por decisión de la revisión de la PR #215: la corrección que carga el concesionario queda
    // «propuesta» hasta que se registra la conformidad de BCyL o de la CNRT (acta o nota de conformidad con su huella
    // y la comunicación fehaciente, contrato 34.3; `registrarConformidadDeCorrecciones`). Sin ella no mueve la línea
    // de base y sale en `correccionesNoAplicadas` («sin-conformidad»).
    conforme: f.conforme,
  }));
}

/**
 * Compara el inventario de inicio de la línea con la red que rige en `fecha` (REQ-RED-022; contrato 9.6.7; circular 5,
 * C125 (b): en los 2 primeros años solo se sanciona el deterioro de lo relevado). La línea de base es el acta de TdP
 * con las correcciones del informe inicial encima (contrato 6.1.4 a 6.1.6), que salen en `correcciones`; las que no
 * entran (relevadas pasados 120 días de la TdP, sobre otro valor que el del acta o con un valor que no se puede
 * comparar) salen en `correccionesNoAplicadas` con su motivo. Por elemento, qué atributo empeoró, el valor inicial y
 * el de la fecha, y desde cuándo rige peor; y qué elementos del inventario ya no rigen. Rechaza una
 * fecha inválida (`ubicacion-invalida`, 400), una línea sin inventario de inicio (404) y una fecha anterior a la TdP
 * (`comparacion-invalida`, 422).
 */
export async function compararConElInventarioDeInicio(
  conexion: Conexion,
  consulta: { linea: string; fecha: FechaCivil },
): Promise<ComparacionConElInventarioDeInicio> {
  if (!esFechaCivil(consulta?.fecha)) throw fechaInvalida("fecha");
  const fila = await leerInventario(conexion, String(consulta.linea ?? ""));
  if (!fila) throw noEncontrado("Inventario de inicio", String(consulta.linea));
  if (consulta.fecha < fila.fecha_de_tdp) {
    throw new ErrorDeDominio({
      codigo: "comparacion-invalida",
      titulo: "La comparación no se puede hacer",
      estado: 422,
      detalle: `fecha: el inventario de inicio rige desde la TdP (${fila.fecha_de_tdp})`,
      errores: [{ campo: "fecha", mensaje: `Desde la TdP (${fila.fecha_de_tdp})` }],
    });
  }
  // Contrato 6.1.4 a 6.1.6: el inventario inicial es el acta de TdP más el informe inicial; circular 5, C125 (b): lo
  // relevado no es un deterioro. La huella sigue siendo la del acta: las correcciones se suman al comparar. Contrato
  // 6.1.1 y 6.3.5: solo las relevadas dentro del plazo del informe inicial, sobre el valor que congeló el acta y con un
  // valor comparable; las demás salen aparte (Interpretación: validar con el asesor).
  const {
    elementos: inicial,
    aplicadas,
    noAplicadas,
  } = lineaDeBase(fila.contenido.elementos, await correccionesDelInforme(conexion, fila.linea), {
    relevadasHasta: finDelInformeInicial(fila.fecha_de_tdp),
  });
  const actual = await elementosDeLaRedALaFecha(conexion, {
    ...{ linea: fila.linea, fecha: consulta.fecha, comoSeRecibe: comoSeRecibe(fila) },
  });
  const { empeorados, sinVigencia } = empeoramientos(inicial, actual);
  const porClave = new Map(inicial.map((e) => [e.clave, e]));
  const resultado: AtributoEmpeorado[] = [];
  for (const e of empeorados) {
    const elemento = porClave.get(e.clave) as ElementoDeLaRed;
    const historia = await historiaDelAtributo(conexion, elemento, e.atributo, fila);
    const desde = inicioDelEmpeoramiento(
      historia,
      (valor) => esPeor(elemento.tipo, e.atributo, e.inicial, valor),
      consulta.fecha,
    );
    resultado.push({ ...ubicacionDe(elemento), atributo: e.atributo, inicial: e.inicial, actual: e.actual, desde });
  }
  return {
    linea: fila.linea,
    fecha: consulta.fecha,
    inventario: { inventarioId: fila.id, fechaDeTdP: fila.fecha_de_tdp, acta: fila.acta, huella: fila.huella },
    empeorados: resultado,
    correcciones: aplicadas.map(
      ({ clave, ...c }): CorreccionEnLaLineaDeBase => ({
        ...ubicacionDe(porClave.get(clave) as ElementoDeLaRed),
        atributo: c.atributo,
        discrepanciaId: c.discrepanciaId,
        valorDelActa: c.valorDelActa,
        valorRelevado: c.valorRelevado,
        relevadoEl: c.relevadoEl,
      }),
    ),
    correccionesNoAplicadas: noAplicadas.map(
      ({ clave, ...c }): CorreccionNoAplicadaEnLaLineaDeBase => ({
        ...ubicacionDe(porClave.get(clave) as ElementoDeLaRed),
        atributo: c.atributo,
        discrepanciaId: c.discrepanciaId,
        valorDelActa: c.valorDelActa,
        valorRelevado: c.valorRelevado,
        relevadoEl: c.relevadoEl,
        motivo: c.motivo,
      }),
    ),
    sinVigencia: sinVigencia.map((clave) => ubicacionDe(porClave.get(clave) as ElementoDeLaRed)),
  };
}

type FilaDeCierre = { id: string; linea: string; cerrado_el: string; acta: string; autor: string; registrado_en: Date };

export async function leerCierre(conexion: Conexion, linea: string): Promise<CierreDelInformeInicial | null> {
  const { rows } = await sql<FilaDeCierre>`
    select id::text as id, linea, cerrado_el::text as cerrado_el, acta, autor, registrado_en
      from red_ferroviaria.cierres_del_informe_inicial
     where linea = ${linea}`.execute(conexion);
  const f = rows[0];
  return f
    ? {
        cierreId: f.id,
        linea: f.linea,
        cerradoEl: f.cerrado_el,
        acta: f.acta,
        autor: f.autor,
        registradoEn: new Date(f.registrado_en).toISOString(),
      }
    : null;
}

type FilaDeDiscrepancia = {
  id: string;
  linea: string;
  elemento_tipo: TipoDeElemento;
  elemento_id: string;
  ramal: string;
  km_desde: string;
  km_hasta: string;
  tipo: TipoDeDiscrepancia;
  atributo: string | null;
  valor_original: unknown;
  valor_nuevo: unknown;
  observacion: string | null;
  relevado_el: string;
  acta: string;
  fotos: FuenteDelRelevamiento["fotos"];
  autor: string;
  registrado_en: Date;
  conforme: boolean;
};

const columnasDeDiscrepancia = sql`
  id::text as id, linea, elemento_tipo, elemento_id::text as elemento_id, ramal, km_desde::text as km_desde,
  km_hasta::text as km_hasta, tipo, atributo, valor_original, valor_nuevo, observacion,
  relevado_el::text as relevado_el, acta, fotos, autor, registrado_en,
  exists (select 1 from red_ferroviaria.correcciones_conformes c
           where c.discrepancia_id = discrepancias_del_informe_inicial.id) as conforme`;

const aDiscrepancia = (f: FilaDeDiscrepancia): DiscrepanciaDelInformeInicial => ({
  discrepanciaId: f.id,
  linea: f.linea,
  clave: claveDeElemento(f.elemento_tipo, f.elemento_id),
  tipo: f.elemento_tipo,
  id: f.elemento_id,
  ramal: f.ramal,
  kmDesde: Number(f.km_desde),
  kmHasta: Number(f.km_hasta),
  tipoDeDiscrepancia: f.tipo,
  atributo: f.atributo,
  valorOriginal: f.tipo === "correccion" ? f.valor_original : null,
  valorNuevo: f.tipo === "correccion" ? f.valor_nuevo : null,
  // ADR 0017 (A + D): sin la conformidad de BCyL o de la CNRT, la corrección es una propuesta (ver `correccionesDelInforme`).
  estadoDeLaCorreccion: f.tipo === "correccion" ? (f.conforme ? "conforme" : "propuesta") : null,
  observacion: f.observacion,
  relevadoEl: f.relevado_el,
  fuente: { acta: f.acta, fotos: f.fotos },
  autor: f.autor,
  registradoEn: new Date(f.registrado_en).toISOString(),
});

export const describirCierre = (c: CierreDelInformeInicial) =>
  `El informe inicial de ${c.linea} se cerró el ${c.cerradoEl} (${c.acta}): pasada esa oportunidad no se observa el ` +
  "estado de los bienes ni se asientan discrepancias (contrato 6.1.3 y 6.3.5)";

/**
 * Asienta una discrepancia para el informe inicial de la línea (REQ-RED-023; contrato 6.1.1, 6.1.3 y 6.1.5): una
 * corrección de un dato del pliego, con el valor vigente el día del relevamiento (lo lee el sistema, no quien carga: el
 * de la última corrección conforme de ese atributo si la hay, si no el de la red) y el relevado, o una observación de
 * estado; con la fuente del relevamiento (acta y fotos con su fecha y ubicación) y quién la cargó. Rechaza una entrada
 * inválida (`discrepancia-invalida`, 422: también un atributo que el elemento no tiene, un valor igual al vigente, un
 * valor de un atributo comparable que no es de su dominio o no tiene la forma del que corrige, aunque el original no
 * tenga dato, un día de relevamiento anterior a la TdP, un texto con U+0000 o con un surrogate UTF-16 sin pareja, una
 * entrada anidada a más de 32 niveles o una foto en un ramal de otra línea), una línea sin inventario de inicio
 * (`sin-inventario-de-inicio`, 422), un elemento que no rige en la línea el día del relevamiento (404) y, cerrado el
 * informe inicial de la línea o pasados 120 días de su TdP, cualquier discrepancia nueva (`fuera-de-termino`, 422;
 * contrato 6.1.1 y 6.3.5). Una corrección queda `propuesta` (`estadoDeLaCorreccion`) hasta la conformidad de BCyL o de
 * la CNRT (ADR 0017, A + D). Toma el mismo candado por línea que el cierre: ninguna entra a medio cerrar.
 */
export async function registrarDiscrepancia<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: unknown,
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<DiscrepanciaDelInformeInicial> {
  const hoy = fechaCivilEnArgentina(reloj.ahora());
  const datos = validarDiscrepancia(entrada, hoy);
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    await candadoDe("informe-inicial", datos.linea).execute(trx);
    await exigirLinea(trx, datos.linea);
    const cierre = await leerCierre(trx, datos.linea);
    if (cierre) throw fueraDeTermino(describirCierre(cierre));
    // Contrato 6.1.1 y 6.3.5 (REQ-RED-023, transición de 120 días): sin cierre registrado, la oportunidad termina sola a
    // los 120 días de la TdP. Interpretación: validar con el asesor.
    const inventario = await leerInventario(trx, datos.linea);
    // Contrato 6.1.1 y 6.3.5: el informe inicial es el relevamiento que sigue a la TdP; sin el acta que congela la red
    // no hay inventario que corregir ni sobre el cual observar (revisión de la PR #215).
    if (!inventario) {
      throw sinInventarioDeInicio(
        `${datos.linea} no tiene su inventario de inicio: primero el acta de TdP (contrato 6.1.1 y 6.3.5)`,
      );
    }
    const fechaDeTdP = inventario.fecha_de_tdp;
    // Contrato 6.1.1 y 6.3.5: lo relevado antes de la TdP no es del informe inicial. Criterio conservador de la
    // revisión de la PR #215, pendiente del asesor.
    if (datos.relevadoEl < fechaDeTdP) {
      throw discrepanciaInvalida([
        {
          campo: "relevadoEl",
          mensaje: `El informe inicial se releva desde la TdP (${fechaDeTdP}): no puede ser anterior`,
        },
      ]);
    }
    if (hoy > finDelInformeInicial(fechaDeTdP)) {
      throw fueraDeTermino(
        `El informe inicial de ${datos.linea} venció el ${finDelInformeInicial(fechaDeTdP)}, a los 120 días de la TdP ` +
          `(${fechaDeTdP}): pasada esa oportunidad no se asientan discrepancias (contrato 6.1.1 y 6.3.5)`,
      );
    }
    const clave = claveDeElemento(datos.elemento.tipo, datos.elemento.id);
    const elemento = (
      await elementosDeLaRedALaFecha(trx, {
        ...{ linea: datos.linea, fecha: datos.relevadoEl, tipos: [datos.elemento.tipo] },
        comoSeRecibe: comoSeRecibe(inventario),
      })
    ).find((e) => e.clave === clave);
    if (!elemento) throw noEncontrado(`Elemento de la red de ${datos.linea} el ${datos.relevadoEl}`, clave);

    let valorOriginal: unknown = null;
    if (datos.tipo === "correccion") {
      const atributo = datos.atributo as string;
      if (!Object.hasOwn(elemento.atributos, atributo)) {
        throw discrepanciaInvalida([
          {
            campo: "atributo",
            mensaje: `${clave} no tiene «${atributo}»; tiene: ${Object.keys(elemento.atributos).join(", ")}`,
          },
        ]);
      }
      // Contrato 6.1.4 a 6.1.6: el valor original es el vigente en la línea de base ese día (revisión de la PR #215).
      // Si una corrección conforme relevada hasta ese día ya cambió el atributo, rige la corregida: medida contra el
      // valor del acta, una segunda corrección no entraría nunca en la línea de base (`otro-valor-del-acta`). Si no,
      // el de la red ese día. Solo cuenta una corrección con su conformidad registrada (ADR 0017, A + D; T1-210): con
      // todas propuestas, el vigente es el de la red, que en el plazo del informe inicial es el del acta salvo que la
      // red haya cambiado después de la TdP.
      const corregido = valorCorregidoVigente(
        inventario.contenido.elementos,
        await correccionesDelInforme(trx, datos.linea),
        clave,
        atributo,
        datos.relevadoEl,
      );
      valorOriginal = corregido ? (corregido.valor ?? null) : (elemento.atributos[atributo] ?? null);
      if (jsonCanonico(valorOriginal) === jsonCanonico(datos.valorNuevo)) {
        throw discrepanciaInvalida([
          { campo: "valorNuevo", mensaje: "Es el mismo valor que regía el día del relevamiento: no hay discrepancia" },
        ]);
      }
      // REQ-RED-022: la corrección pasa a ser la línea de base del escudo de los 2 primeros años (circular 5, C125 (b));
      // un valor que no se puede ordenar apagaría ese control sin aviso.
      const errores = erroresDelValorCorregido(elemento.tipo, atributo, valorOriginal, datos.valorNuevo);
      if (errores.length > 0) throw discrepanciaInvalida(errores);
    }
    const ramales = new Set(
      (await trx.selectFrom("red.ramales").select("id").where("linea", "=", datos.linea).execute()).map((r) => r.id),
    );
    const fuera = datos.fuente.fotos.findIndex((f) => !ramales.has(f.ramal));
    if (fuera >= 0) {
      throw discrepanciaInvalida([
        { campo: `fuente/fotos/${fuera}/ramal`, mensaje: `El ramal no es de ${datos.linea}` },
      ]);
    }

    const { rows } = await sql<FilaDeDiscrepancia>`
      insert into red_ferroviaria.discrepancias_del_informe_inicial
             (linea, elemento_tipo, elemento_id, ramal, km_desde, km_hasta, tipo, atributo, valor_original,
              valor_nuevo, observacion, relevado_el, acta, fotos, autor)
      values (${datos.linea}, ${elemento.tipo}, ${elemento.id}::bigint, ${elemento.ramal}, ${elemento.kmDesde},
              ${elemento.kmHasta}, ${datos.tipo}, ${datos.atributo},
              ${datos.tipo === "correccion" ? jsonCanonico(valorOriginal) : null}::jsonb,
              ${datos.tipo === "correccion" ? jsonCanonico(datos.valorNuevo) : null}::jsonb,
              ${datos.observacion}, ${datos.relevadoEl}::date, ${datos.fuente.acta},
              ${JSON.stringify(datos.fuente.fotos)}::jsonb, ${contexto.actor})
      returning ${columnasDeDiscrepancia}`.execute(trx);
    const discrepancia = aDiscrepancia(rows[0] as FilaDeDiscrepancia);
    await auditarSinTextos(trx, {
      de: "discrepancia",
      linea: datos.linea,
      actor: contexto.actor,
      accion: "registrar-discrepancia-del-informe-inicial",
      recurso: `red-ferroviaria.discrepancia/${discrepancia.discrepanciaId}`,
      despues: discrepancia,
    });
    // Ley 25.326: el nombre del archivo de cada foto queda en el módulo; el evento lleva su huella.
    const { acta, fotos } = discrepancia.fuente;
    const delEvento: DatosDiscrepanciaRegistrada = {
      ...discrepancia,
      fuente: { acta, fotos: fotos.map(({ nombre: _nombre, ...foto }) => foto) },
    };
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.discrepanciaRegistrada, datos: delEvento });
    return discrepancia;
  });
}

/**
 * Registra el cierre del informe inicial de una línea (contrato 6.1.1 y 6.1.4 a 6.1.6): desde entonces una
 * discrepancia nueva está fuera de término (6.3.5). Uno por línea. Rechaza una entrada inválida, un cierre posterior a
 * hoy, una línea sin inventario de inicio, un cierre anterior a la TdP o a la última discrepancia relevada
 * (`informe-inicial-invalido`, 422), una línea que no existe (404) y un segundo cierre (`informe-inicial-cerrado`, 409).
 */
export async function cerrarInformeInicial<E>(
  db: Kysely<E> | Transaction<E>,
  entrada: { linea: string; cerradoEl: FechaCivil; acta: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj = relojDelSistema,
): Promise<CierreDelInformeInicial> {
  const datos = validarCierreDelInformeInicial(entrada, fechaCivilEnArgentina(reloj.ahora()));
  return enTransaccion(db as unknown as Kysely<Tablas>, async (trx) => {
    await candadoDe("informe-inicial", datos.linea).execute(trx);
    await exigirLinea(trx, datos.linea);
    const previo = await leerCierre(trx, datos.linea);
    if (previo) throw informeInicialYaCerrado(describirCierre(previo));
    // Contrato 6.1.1 y 6.3.5: el informe inicial es el relevamiento que sigue a la TdP; sin el acta no hay qué cerrar.
    const inventario = await leerInventario(trx, datos.linea);
    if (!inventario) {
      throw informeInicialInvalido([
        { campo: "linea", mensaje: `${datos.linea} no tiene su inventario de inicio: primero el acta de TdP` },
      ]);
    }
    // Contrato 6.1.1 y 6.3.5: el informe inicial sigue a la TdP; no se cierra antes de que empiece. Criterio
    // conservador de la revisión de la PR #215, pendiente del asesor.
    if (datos.cerradoEl < inventario.fecha_de_tdp) {
      throw informeInicialInvalido([
        {
          campo: "cerradoEl",
          mensaje: `El informe inicial empieza con la TdP (${inventario.fecha_de_tdp}): el cierre no puede ser anterior`,
        },
      ]);
    }
    // Contrato 6.1.3 y 6.3.5: un cierre retroactivo dejaría fuera de término lo ya relevado dentro de la oportunidad.
    const { rows: ultimas } = await sql<{ relevado_el: string | null }>`
      select max(relevado_el)::text as relevado_el from red_ferroviaria.discrepancias_del_informe_inicial
       where linea = ${datos.linea}`.execute(trx);
    const ultimaRelevada = ultimas[0]?.relevado_el ?? null;
    if (ultimaRelevada !== null && datos.cerradoEl < ultimaRelevada) {
      throw informeInicialInvalido([
        {
          campo: "cerradoEl",
          mensaje: `Hay discrepancias relevadas hasta el ${ultimaRelevada}: el cierre no puede ser anterior`,
        },
      ]);
    }
    // Contrato 6.1.1 y 6.3.5: la conformidad de BCyL o de la CNRT es parte del informe inicial; un cierre anterior a la
    // última la dejaría fuera de la oportunidad en que se dio (T1-210).
    const { rows: conformidades } = await sql<{ fecha: string | null }>`
      select max(fecha_de_la_conformidad)::text as fecha from red_ferroviaria.conformidades_de_correcciones
       where linea = ${datos.linea}`.execute(trx);
    const ultimaConformidad = conformidades[0]?.fecha ?? null;
    if (ultimaConformidad !== null && datos.cerradoEl < ultimaConformidad) {
      throw informeInicialInvalido([
        {
          campo: "cerradoEl",
          mensaje: `Hay conformidades de correcciones del ${ultimaConformidad}: el cierre no puede ser anterior`,
        },
      ]);
    }
    await sql`
      insert into red_ferroviaria.cierres_del_informe_inicial (linea, cerrado_el, acta, autor)
      values (${datos.linea}, ${datos.cerradoEl}::date, ${datos.acta}, ${contexto.actor})`.execute(trx);
    const cierre = (await leerCierre(trx, datos.linea)) as CierreDelInformeInicial;
    const { rows } = await sql<{ n: number }>`
      select count(*)::int as n from red_ferroviaria.discrepancias_del_informe_inicial
       where linea = ${datos.linea}`.execute(trx);
    const datosDelEvento = { ...cierre, discrepancias: rows[0]?.n ?? 0 };
    await auditar<Tablas>(trx, {
      actor: contexto.actor,
      accion: "cerrar-informe-inicial",
      recurso: `red-ferroviaria.informe-inicial/${cierre.cierreId}`,
      despues: datosDelEvento,
    });
    await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.informeInicialCerrado, datos: datosDelEvento });
    return cierre;
  });
}

/**
 * El listado de discrepancias de una línea para el informe inicial (REQ-RED-023; contrato 6.1.5: se asientan
 * expresamente), por ramal, km y orden de carga, con el cierre si ya se registró.
 */
export async function discrepanciasDelInformeInicial(
  conexion: Conexion,
  consulta: { linea: string },
): Promise<DiscrepanciasDelInformeInicial> {
  const linea = String(consulta?.linea ?? "");
  const { rows } = await sql<FilaDeDiscrepancia>`
    select ${columnasDeDiscrepancia}
      from red_ferroviaria.discrepancias_del_informe_inicial
     where linea = ${linea}
     order by ramal, least(km_desde, km_hasta), id`.execute(conexion);
  return { linea, cierre: await leerCierre(conexion, linea), discrepancias: rows.map(aDiscrepancia) };
}
