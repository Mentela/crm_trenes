// Lee lo que el Acta de Toma de Posesión congela además de los atributos de cada elemento (T1-611; REQ-RED-022; contrato 6.1.4
// a 6.1.6 y 9.6.7): lo que describe y respalda los tramos y las obras de arte, las estaciones, los límites, los responsables
// y los nombres, con lo que se corrigió antes del acta. Las reglas están en `../dominio/redRecibida.ts`.
//
// Nada de lo que se arma acá puede cambiar por algo que rige desde después de la fecha del acta: por eso no va hasta cuándo
// rige cada dato, y de las correcciones entran las que valen desde ese día o antes. Los nombres y las filas del listado no
// tienen vigencia: entran todas sus correcciones.
import { sql } from "@crm/db";
import type { Conexion, ObraDeArteDeLaRed, SituacionDelTramo, VersionDeTramo } from "../contratos.ts";
import { calificacionDelEstadoCorregido } from "../dominio/datosDeObraDeArte.ts";
import type { CasoDeCorreccion } from "../dominio/datosDePaso.ts";
import { datosDeFila } from "../dominio/filasDelListado.ts";
import type { ElementoDeLaRed } from "../dominio/inventarioDeInicio.ts";
import { limiteSuperado } from "../dominio/limites.ts";
import type { DatosDeFila } from "../dominio/listadoDeRamales.ts";
import type { TipoDePunto } from "../dominio/puntos.ts";
import {
  type AtributosRecibidos,
  type CorreccionAnterior,
  type CorreccionDeEstacionRecibida,
  type CorreccionDeNombre,
  type CorreccionDeProgresivas,
  dondeQueda,
  type EstacionMasAllaDelLimite,
  type EstacionRecibida,
  type EstacionSinUbicar,
  type FilaRecibida,
  limitesQueToca,
  type MotivoSinUbicar,
  NO_SE_SABE,
  type ObraRecibida,
  oSinDato,
  type RedRecibida,
  responsablesPorDefecto,
  type TramoRecibido,
} from "../dominio/redRecibida.ts";
import type { FechaCivil } from "../dominio/vigencia.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";
import { type FilaDelListado, filasDeLaLinea } from "./filasDelListado.ts";
import { limitesALaFecha } from "./limites.ts";
import { leerPuntos } from "./puntos.ts";
import { leerVersiones } from "./redALaFecha.ts";
import { responsablesALaFecha } from "./responsables.ts";

/** Los elementos de la red de una línea en una fecha y las lecturas de las que salieron. */
export type RedLeida = {
  elementos: ElementoDeLaRed[];
  tramos: VersionDeTramo[];
  situaciones: SituacionDelTramo[];
  obras: ObraDeArteDeLaRed[];
};
type Consulta = { linea: string; fecha: FechaCivil };

/** Las filas de cada clave, en el orden en que vienen. */
function agrupar<F>(filas: readonly F[], claveDe: (fila: F) => string): Map<string, F[]> {
  const grupos = new Map<string, F[]>();
  for (const fila of filas) {
    const clave = claveDe(fila);
    const grupo = grupos.get(clave);
    if (grupo) grupo.push(fila);
    else grupos.set(clave, [fila]);
  }
  return grupos;
}

const deLosRamales = (linea: string) => sql`(select id from red.ramales where linea = ${linea})`;
const numero = (valor: string | null) => (valor === null ? null : Number(valor));

async function leerNombres(conexion: Conexion, linea: string) {
  const { rows } = await sql<{ de: string; id: string; nombre: string }>`
    select 'linea' as de, codigo as id, nombre from red.lineas where codigo = ${linea}
    union all
    select 'ramal', id, nombre from red.ramales where linea = ${linea}`.execute(conexion);
  const { rows: corregidos } = await sql<{
    id: string;
    de: string;
    elemento: string;
    anterior: string;
    nombre: string;
  }>`
    select id::text as id, de, elemento_id as elemento, anterior, nombre
      from red_ferroviaria.correcciones_de_nombres
     where (de = 'linea' and elemento_id = ${linea})
        or (de = 'ramal' and elemento_id in ${deLosRamales(linea)})
        or (de = 'estacion' and elemento_id in (select e.id::text from red.estaciones e where e.ramal in ${deLosRamales(linea)}))
     order by correcciones_de_nombres.id`.execute(conexion);
  const deCadaUno = agrupar(corregidos, (c) => `${c.de}/${c.elemento}`);
  const correcciones = (de: string, id: string): CorreccionDeNombre[] =>
    (deCadaUno.get(`${de}/${id}`) ?? []).map((c) => ({
      correccionId: `nombre/${c.id}`,
      campo: "nombre",
      caso: "mal-cargado",
      desde: null,
      anterior: c.anterior,
      corregido: c.nombre,
    }));
  const deLaLinea = rows.find((f) => f.de === "linea");
  const ramales = rows
    .filter((f) => f.de === "ramal")
    .map(({ id, nombre }) => ({ ramal: id, nombre, correcciones: correcciones("ramal", id) }))
    .sort((a, b) => (a.ramal < b.ramal ? -1 : 1));
  return {
    correcciones,
    nombres: {
      linea: { codigo: linea, nombre: deLaLinea?.nombre ?? linea, correcciones: correcciones("linea", linea) },
      ramales,
    },
  };
}

const aFila = (d: DatosDeFila): FilaRecibida => ({
  ramal: d.ramal,
  entre: oSinDato(d.entre),
  kmDesde: d.kmDesde,
  kmHasta: d.kmHasta,
  longitudDeLaPlanilla: d.longitudImpresa,
  vias: oSinDato(d.vias),
  kmDeVia: oSinDato(d.kmViaImpreso),
  situacion: d.situacion,
});

/** Lo cargado de la planilla para cada tramo que sale del listado, con las correcciones de su fila. */
async function leerFilas(conexion: Conexion, linea: string) {
  const filas = (await filasDeLaLinea(conexion, linea)).filter((f) => f.tramoId !== null);
  const { rows: observadas } = await sql<{ id: string; observaciones: string[] }>`
    select id::text as id, observaciones from red_ferroviaria.tramos_del_listado where linea = ${linea}`.execute(
    conexion,
  );
  const { rows } = await sql<{
    id: string;
    fila_id: string;
    ramal: string;
    entre: string | null;
    km_desde: string;
    km_hasta: string;
    longitud_impresa: string;
    vias: number | null;
    km_via_impreso: string | null;
    situacion: DatosDeFila["situacion"];
  }>`
    select id::text as id, fila_id::text as fila_id, ramal, entre, km_desde::text as km_desde, km_hasta::text as km_hasta,
           longitud_impresa::text as longitud_impresa, vias, km_via_impreso::text as km_via_impreso, situacion
      from red_ferroviaria.correcciones_de_filas_del_listado c
     where c.fila_id in (select id from red_ferroviaria.tramos_del_listado where linea = ${linea})
     order by c.id`.execute(conexion);
  const observaciones = new Map(observadas.map((o) => [o.id, o.observaciones]));
  const correcciones = agrupar(rows, (c) => c.fila_id);
  const recibida = (f: FilaDelListado): TramoRecibido["fila"] => {
    let anterior = aFila(f.original);
    return {
      filaId: f.filaId,
      pagina: f.origen.pagina,
      fila: f.origen.fila,
      loCargadoDeLaPlanilla: {
        ...anterior,
        codigoDeRamal: f.codigoDeRamal,
        observaciones: observaciones.get(f.filaId) ?? [],
      },
      correcciones: (correcciones.get(f.filaId) ?? []).map((c) => {
        const corregido = aFila({
          ramal: c.ramal,
          entre: c.entre,
          kmDesde: Number(c.km_desde),
          kmHasta: Number(c.km_hasta),
          longitudImpresa: Number(c.longitud_impresa),
          vias: c.vias,
          kmViaImpreso: numero(c.km_via_impreso),
          situacion: c.situacion,
        });
        const correccion: CorreccionAnterior<"fila", FilaRecibida> = {
          correccionId: `fila-del-listado/${c.id}`,
          campo: "fila",
          caso: "mal-cargado",
          desde: null,
          anterior,
          corregido,
        };
        anterior = corregido;
        return correccion;
      }),
    };
  };
  return new Map(
    filas.map((f) => [f.tramoId as string, { fila: recibida(f), vigente: aFila(datosDeFila(f.vigente)) }]),
  );
}

const deLaSituacion = (s: SituacionDelTramo): TramoRecibido["situacion"] => ({
  situacionId: s.situacionId,
  causa: s.causa,
  acto: oSinDato(s.cambio.acto),
  actoFecha: oSinDato(s.cambio.actoFecha),
  // Sin su autor (Ley 25.326, art. 4).
  fundamento: oSinDato(s.cambio.fundamento),
  habilitacion: s.habilitacion,
  desde: s.vigenteDesde,
});

/**
 * Los cambios de progresivas de cada tramo que rigen hasta ese día (REQ-RED-003): sin ellos, los km de los atributos no serían
 * los de la planilla y nada diría por qué. El acto va en claro, como el de la situación; el motivo no, como en las demás
 * correcciones.
 */
async function leerCorreccionesDeProgresivas(conexion: Conexion, { linea, fecha }: Consulta) {
  const versiones = await leerVersiones(
    conexion,
    sql<boolean>`t.linea = ${linea} and t.vigente_desde <= ${fecha}::date`,
  );
  const correcciones = new Map<string, CorreccionDeProgresivas[]>();
  for (const [tramoId, suyas] of agrupar(versiones, (v) => v.tramoId)) {
    const enOrden = suyas.sort((a, b) => (a.vigenteDesde < b.vigenteDesde ? -1 : 1));
    const cambios = enOrden.slice(1).map((v, i): CorreccionDeProgresivas => {
      const { kmDesde, kmHasta } = enOrden[i] as VersionDeTramo;
      return {
        correccionId: `progresivas-de-tramo/${v.versionId}`,
        campo: "progresivas",
        caso: "cambio",
        desde: v.vigenteDesde,
        anterior: { kmDesde, kmHasta },
        corregido: { kmDesde: v.kmDesde, kmHasta: v.kmHasta },
        acto: oSinDato(v.cambio?.acto),
        actoFecha: oSinDato(v.cambio?.actoFecha),
      };
    });
    correcciones.set(tramoId, cambios);
  }
  return correcciones;
}

/** Lo que daba un estado general: su calificación, o sus códigos si no tiene ninguna («CR»). */
const delEstado = (codigos: string | null) =>
  calificacionDelEstadoCorregido(codigos) ??
  (codigos === null ? NO_SE_SABE : { sinDato: true as const, texto: codigos });

/** La calificación de cada obra con lo que la respalda y lo que cambió de su estado general hasta ese día (REQ-RED-018). */
async function leerObrasRecibidas(conexion: Conexion, { linea, fecha }: Consulta, obras: readonly ObraDeArteDeLaRed[]) {
  // La del inventario inicial sale del estado general del primer día de la obra: una corrección de ese estado la corrige. La
  // de un cambio posterior no la toca, y va para que se entienda por qué el estado dice otra cosa que la calificación.
  const { rows } = await sql<{
    id: string;
    obra: string;
    caso: CasoDeCorreccion;
    desde: FechaCivil;
    del_primer_dia: boolean;
    anterior: string | null;
    valor: string | null;
  }>`
    select c.id::text as id, c.obra_de_arte_id::text as obra, c.caso, c.vigente_desde::text as desde,
           c.vigente_desde = o.vigente_desde as del_primer_dia, c.anterior, c.valor
      from red_ferroviaria.correcciones_de_obras_de_arte c
      join red_ferroviaria.obras_de_arte o on o.id = c.obra_de_arte_id
     where o.linea = ${linea} and c.campo = 'estado.general' and c.vigente_desde <= ${fecha}::date
     order by c.id`.execute(conexion);
  const correcciones = agrupar(rows, (c) => c.obra);
  const recibida = ({ obraDeArteId, calificacion: c }: ObraDeArteDeLaRed): ObraRecibida => ({
    calificacion: c
      ? {
          calificacionId: c.calificacionId,
          calificacion: c.calificacion,
          valorOriginal: c.valorOriginal,
          fecha: c.fecha,
          origen: c.origen,
          observaciones: oSinDato(c.observaciones),
          inspector: c.inspector === null ? NO_SE_SABE : { calificacionId: c.calificacionId },
        }
      : NO_SE_SABE,
    correcciones: (correcciones.get(obraDeArteId) ?? []).map((x) => ({
      correccionId: `estado-de-obra/${x.id}`,
      campo: x.del_primer_dia ? "calificacion" : "estado-general",
      caso: x.caso,
      desde: x.desde,
      anterior: delEstado(x.anterior),
      corregido: delEstado(x.valor),
    })),
  });
  return new Map(obras.map((o) => [o.obraDeArteId, recibida(o)]));
}

const patio = (inicio: string | null, fin: string | null) =>
  inicio === null || fin === null ? null : { kmInicio: Number(inicio), kmFin: Number(fin) };
const atributos = (tipo: TipoDePunto, inicio: string | null, fin: string | null): AtributosRecibidos => ({
  tipo,
  limitesDePatio: patio(inicio, fin),
});
const posicion = (latitud: string | null, longitud: string | null) =>
  latitud === null || longitud === null ? NO_SE_SABE : { latitud: Number(latitud), longitud: Number(longitud) };

/**
 * El km, el tipo con los límites de patio y la posición que tenía cada estación antes de corregirse. Una versión del km que
 * reemplaza a otra es lo que estaba mal cargado (T1-651); una que empieza el día en que terminó otra que valía, un cambio.
 */
async function leerCorreccionesDeEstaciones(conexion: Conexion, { linea, fecha }: Consulta) {
  const delRamal = (estacion: ReturnType<typeof sql>) =>
    sql`${estacion} in (select id from red.estaciones where ramal in ${deLosRamales(linea)})`;
  const { rows: km } = await sql<{
    id: string;
    estacion: string;
    caso: CasoDeCorreccion;
    desde: FechaCivil;
    anterior: string;
    km: string;
  }>`
    select n.id::text as id, n.estacion::text as estacion, n.vigente_desde::text as desde, n.km::text as km,
           case when n.reemplaza_a is null then 'cambio' else 'mal-cargado' end as caso, a.km::text as anterior
      from red.versiones_de_km_de_estaciones n
      join red.versiones_de_km_de_estaciones a
        on a.id = n.reemplaza_a
        or (n.reemplaza_a is null and a.estacion = n.estacion and a.vigente_hasta = n.vigente_desde
            and a.mal_cargado_motivo is null)
     where ${delRamal(sql`n.estacion`)} and n.vigente_desde <= ${fecha}::date
     order by n.id`.execute(conexion);
  const { rows: puntos } = await sql<{
    id: string;
    estacion: string;
    caso: CasoDeCorreccion;
    desde: FechaCivil;
    tipo_anterior: TipoDePunto;
    inicio_anterior: string | null;
    fin_anterior: string | null;
    tipo: TipoDePunto;
    inicio: string | null;
    fin: string | null;
  }>`
    select id::text as id, estacion_id::text as estacion, caso, vigente_desde::text as desde, tipo_anterior,
           patio_km_inicio_anterior::text as inicio_anterior, patio_km_fin_anterior::text as fin_anterior, tipo,
           patio_km_inicio::text as inicio, patio_km_fin::text as fin
      from red_ferroviaria.correcciones_de_puntos c
     where ${delRamal(sql`c.estacion_id`)} and vigente_desde <= ${fecha}::date
     order by c.id`.execute(conexion);
  const { rows: posiciones } = await sql<{
    id: string;
    estacion: string;
    caso: CasoDeCorreccion;
    desde: FechaCivil;
    latitud_anterior: string | null;
    longitud_anterior: string | null;
    latitud: string | null;
    longitud: string | null;
  }>`
    select id::text as id, estacion_id::text as estacion, caso, vigente_desde::text as desde,
           latitud_anterior::text as latitud_anterior, longitud_anterior::text as longitud_anterior,
           latitud::text as latitud, longitud::text as longitud
      from red_ferroviaria.correcciones_de_posiciones c
     where ${delRamal(sql`c.estacion_id`)} and vigente_desde <= ${fecha}::date
     order by c.id`.execute(conexion);
  const todas: { estacion: string; correccion: CorreccionDeEstacionRecibida }[] = [
    ...km.map(({ estacion, id, caso, desde, anterior, km: corregido }) => ({
      estacion,
      correccion: {
        correccionId: `km-de-estacion/${id}`,
        campo: "km" as const,
        caso,
        desde,
        anterior: Number(anterior),
        corregido: Number(corregido),
      },
    })),
    ...puntos.map(({ estacion, id, caso, desde, ...c }) => ({
      estacion,
      correccion: {
        correccionId: `tipo-de-estacion/${id}`,
        campo: "tipo" as const,
        caso,
        desde,
        anterior: atributos(c.tipo_anterior, c.inicio_anterior, c.fin_anterior),
        corregido: atributos(c.tipo, c.inicio, c.fin),
      },
    })),
    ...posiciones.map(({ estacion, id, caso, desde, ...c }) => ({
      estacion,
      correccion: {
        correccionId: `posicion-de-estacion/${id}`,
        campo: "posicion" as const,
        caso,
        desde,
        anterior: posicion(c.latitud_anterior, c.longitud_anterior),
        corregido: posicion(c.latitud, c.longitud),
      },
    })),
  ];
  return agrupar(todas, (c) => c.estacion);
}

/** Las estaciones que ese día no tienen km, con el motivo: no entran por `leerPuntos` y tampoco se pueden callar. */
async function estacionesSinKm(conexion: Conexion, { linea, fecha }: Consulta) {
  const { rows } = await sql<{ id: string; nombre: string; ramal: string; motivo: MotivoSinUbicar }>`
    select e.id::text as id, e.nombre, e.ramal,
           case when exists (select 1 from red.km_de_estaciones k where k.estacion = e.id and k.vigente_desde > ${fecha}::date)
                then 'todavia-no-rige'
                when exists (select 1 from red.km_de_estaciones k where k.estacion = e.id) then 'ya-no-rige'
                else 'sin-km' end as motivo
      from red.estaciones e
     where e.ramal in ${deLosRamales(linea)} and ${noDadoDeBaja("estacion", sql`e.id`)}
       and not exists (select 1 from red.km_de_estaciones k
                        where k.estacion = e.id and daterange(k.vigente_desde, k.vigente_hasta) @> ${fecha}::date)
     order by e.ramal, e.id`.execute(conexion);
  return rows;
}

/** La red recibida de una línea en `fecha`: los elementos ya leídos con lo que los describe, y lo que va aparte. */
export async function completarLaRed(conexion: Conexion, consulta: Consulta, leida: RedLeida): Promise<RedRecibida> {
  const { linea, fecha } = consulta;
  const { nombres, correcciones: deNombre } = await leerNombres(conexion, linea);
  const filas = await leerFilas(conexion, linea);
  const progresivas = await leerCorreccionesDeProgresivas(conexion, consulta);
  const obras = await leerObrasRecibidas(conexion, consulta, leida.obras);
  const situaciones = new Map(leida.situaciones.map((s) => [s.tramoId, s]));
  const nombreDelRamal = new Map(nombres.ramales.map((r) => [r.ramal, r.nombre]));
  const tramoRecibido = (id: string, ramal: string): TramoRecibido => {
    const delListado = filas.get(id);
    const situacion = situaciones.get(id);
    return {
      nombreDeLaLinea: nombres.linea.nombre,
      nombreDelRamal: nombreDelRamal.get(ramal) ?? ramal,
      // Lo que vale hoy va en claro: solo se omite un texto anterior a una corrección.
      entre: (delListado?.vigente.entre as TramoRecibido["entre"] | undefined) ?? NO_SE_SABE,
      vias: delListado?.vigente.vias ?? NO_SE_SABE,
      kmDeVia: delListado?.vigente.kmDeVia ?? NO_SE_SABE,
      fila: delListado?.fila ?? NO_SE_SABE,
      situacion: situacion ? deLaSituacion(situacion) : NO_SE_SABE,
      correcciones: progresivas.get(id) ?? [],
    };
  };

  const limites = (await limitesALaFecha(conexion, { fecha })).filter((l) => l.linea === linea);
  const responsables = (await responsablesALaFecha(conexion, { fecha })).filter((r) => r.linea === linea);
  const corregidas = await leerCorreccionesDeEstaciones(conexion, consulta);
  const correccionesDe = (id: string): CorreccionDeEstacionRecibida[] => [
    ...deNombre("estacion", id),
    ...(corregidas.get(id) ?? []).map((c) => c.correccion),
  ];
  const estaciones: EstacionRecibida[] = [];
  const estacionesSinUbicar: EstacionSinUbicar[] = [];
  const estacionesMasAllaDelLimite: EstacionMasAllaDelLimite[] = [];
  for (const p of await leerPuntos(conexion, fecha, sql<boolean>`k.ramal in ${deLosRamales(linea)}`, false)) {
    const comun = { estacionId: p.estacion_id, nombre: p.nombre, ramal: p.ramal, km: Number(p.km) };
    const lugar = { ...comun, limitesDePatio: patio(p.patio_km_inicio, p.patio_km_fin) };
    const correcciones = correccionesDe(p.estacion_id);
    const donde = dondeQueda(lugar, leida.tramos, limites);
    if (donde === "fuera-de-tramo") estacionesSinUbicar.push({ ...comun, motivo: donde, correcciones });
    const pasado = donde === "mas-alla-del-limite" && limiteSuperado(limites, comun);
    if (pasado) estacionesMasAllaDelLimite.push({ ...comun, limiteId: pasado.limiteId });
    if (donde !== "en-la-concesion") continue;
    const enElMapa = posicion(p.latitud, p.longitud);
    estaciones.push({
      ...comun,
      desde: p.vigente_desde,
      tipo: oSinDato(p.tipo),
      limitesDePatio: lugar.limitesDePatio ?? (p.tipo === "patio" || p.tipo === null ? NO_SE_SABE : null),
      posicion:
        "sinDato" in enElMapa
          ? enElMapa
          : {
              ...enElMapa,
              latitudOriginal: p.latitud_original as string,
              longitudOriginal: p.longitud_original as string,
            },
      fuente: oSinDato(p.fuente),
      limitesQueToca: limitesQueToca(lugar, limites),
      correcciones,
    });
  }
  for (const { id, nombre, ramal, motivo } of await estacionesSinKm(conexion, consulta)) {
    const correcciones = correccionesDe(id);
    estacionesSinUbicar.push({ estacionId: id, nombre, ramal, km: NO_SE_SABE, motivo, correcciones });
  }

  return {
    elementos: leida.elementos.map((e) => {
      if (e.tipo === "tramo") return { ...e, recibido: tramoRecibido(e.id, e.ramal) };
      const obra = e.tipo === "obra-de-arte" ? obras.get(e.id) : undefined;
      return obra ? { ...e, recibido: obra } : e;
    }),
    nombres,
    estaciones,
    estacionesSinUbicar,
    estacionesMasAllaDelLimite,
    limites: limites.map((l) => ({
      limiteId: l.limiteId,
      ramal: l.ramal,
      km: l.km,
      tipo: l.tipo,
      fuente: l.fuente,
      descripcion: oSinDato(l.descripcion),
      desde: l.vigenteDesde,
    })),
    responsables: [
      ...responsables.map((r) => ({
        responsableId: r.responsableId,
        ramal: r.ramal,
        kmDesde: r.kmDesde,
        kmHasta: r.kmHasta,
        funcion: r.funcion,
        responsable: r.empresa,
        tipo: r.tipo,
        autorizacion: r.autorizacion,
        instrumento: { acto: r.instrumento.acto, fecha: oSinDato(r.instrumento.fecha) },
        fundamento: oSinDato(r.cambio.fundamento),
        desde: r.vigenteDesde,
      })),
      ...responsablesPorDefecto(leida.tramos, responsables, fecha),
    ],
  };
}
