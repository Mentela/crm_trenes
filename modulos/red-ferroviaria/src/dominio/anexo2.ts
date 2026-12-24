// Lectura del listado de estaciones e inmuebles del anexo 2 de cada línea para las coordenadas de las estaciones
// (REQ-RED-012, con el informe de carga de REQ-RED-004). Reglas puras, sin base.
//
// PBCP Belgrano anexo 2, p. 97–101; PBCP San Martín anexo 2, p. 79–93; PBCP Urquiza anexo 2, p. 55–59 (hallazgos 10,
// LB-28; 12, SM-27; y 13): cada registro trae el nombre de la estación, el ramal, la provincia, el estado y la posición
// en grados, minutos y segundos (latitud sur, longitud oeste). La planilla transcripta lleva la página y la fila del
// PDF, el nombre, el código de ramal tal como lo imprime el anexo y las dos coordenadas tal como vienen. El anexo no
// trae km: la estación se busca por ramal y nombre entre las ya cargadas (eso lo hace la aplicación, con la base).

import { convertirDms } from "./coordenadas.ts";
import {
  type EntradaDelInforme,
  type EntradaSinArchivo,
  observacion,
  ordenarEntradas,
  rechazo,
  type UbicacionEnElArchivo,
} from "./informeDeCarga.ts";
import { idDeRamal, type RechazoPosterior } from "./listadoDeRamales.ts";
import { leerPlanilla } from "./planilla.ts";

export const COLUMNAS_DEL_ANEXO_2 = ["pagina", "fila", "nombre", "ramal", "latitud", "longitud"] as const;

/** Una coordenada tal como la imprime el anexo y su conversión a grados decimales (WGS 84). */
export type CoordenadaConvertida = { original: string; decimal: number };

/** Una fila del anexo 2 que se puede cargar si la estación está en la red. */
export type FilaDelAnexo2 = UbicacionEnElArchivo & {
  origen: { archivo: string; pagina: number; fila: number };
  nombre: string;
  codigoDeRamal: string;
  ramal: string;
  latitud: CoordenadaConvertida;
  longitud: CoordenadaConvertida;
};

export type Anexo2Analizado = {
  archivo: string;
  linea: string;
  leidas: number;
  filas: FilaDelAnexo2[];
  entradas: EntradaSinArchivo[];
};

/** El informe de la carga de las coordenadas del anexo 2 de una línea. Importar dos veces el mismo archivo da el mismo. */
export type InformeDelAnexo2 = {
  archivo: string;
  linea: string;
  filas: { leidas: number; cargadas: number; observadas: number; rechazadas: number };
  entradas: EntradaDelInforme[];
};

/**
 * Nombre comparable de una estación: sin tildes, mayúsculas, puntos ni espacios de más («Concepción del Uruguay» y
 * «CONCEPCION DEL URUGUAY» son la misma). El anexo 2 imprime los nombres en mayúsculas y sin tildes.
 */
export function nombreComparable(nombre: string): string {
  return nombre
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[.\s]+/g, " ")
    .trim();
}

/**
 * Lee la planilla del anexo 2 (`COLUMNAS_DEL_ANEXO_2`) y decide qué filas se pueden cargar. Rechaza la fila sin nombre
 * (`celda-vacia`), sin ramal (`sin-ramal`), con una coordenada que no se puede convertir (`coordenada-invalida`, con
 * el motivo de cada una) y la estación que ya vino antes en el mismo archivo (`duplicado`): ninguna se corrige.
 */
export function analizarAnexo2(entrada: { linea: string; archivo: string; contenido: string }): Anexo2Analizado {
  const { filas: leidas, rechazos } = leerPlanilla(entrada.contenido, COLUMNAS_DEL_ANEXO_2);
  const entradas: EntradaSinArchivo[] = [...rechazos];
  const filas: FilaDelAnexo2[] = [];
  const vistas = new Map<string, FilaDelAnexo2>();

  for (const f of leidas) {
    const ubicacion = { lineaDelArchivo: f.lineaDelArchivo, pagina: f.pagina, fila: f.fila, texto: f.texto };
    const c = f.celdas;
    if (c.nombre === "") {
      entradas.push(rechazo(ubicacion, "celda-vacia", "La fila no trae el nombre de la estación"));
      continue;
    }
    const ramal = c.ramal === "" ? null : idDeRamal(c.ramal);
    if (ramal === null) {
      entradas.push(rechazo(ubicacion, "sin-ramal", "La fila no trae el código del ramal"));
      continue;
    }
    // Anexo 2: latitud sur y longitud oeste en grados, minutos y segundos; se guardan junto a las decimales.
    const latitud = convertirDms(c.latitud, "latitud");
    const longitud = convertirDms(c.longitud, "longitud");
    if (!latitud.valida || !longitud.valida) {
      const motivos = [latitud, longitud].flatMap((r) => (r.valida ? [] : [r.motivo]));
      entradas.push(rechazo(ubicacion, "coordenada-invalida", motivos.join("; ")));
      continue;
    }
    const clave = `${ramal}/${nombreComparable(c.nombre)}`;
    const anterior = vistas.get(clave);
    if (anterior) {
      entradas.push(
        rechazo(
          ubicacion,
          "duplicado",
          `La estación ${c.nombre} del ramal ${c.ramal} ya viene en la fila ${anterior.origen.fila} de la página ` +
            `${anterior.origen.pagina}`,
        ),
      );
      continue;
    }
    const fila: FilaDelAnexo2 = {
      ...ubicacion,
      origen: { archivo: entrada.archivo, pagina: f.pagina, fila: f.fila },
      nombre: c.nombre,
      codigoDeRamal: c.ramal,
      ramal,
      latitud: { original: c.latitud, decimal: latitud.decimal },
      longitud: { original: c.longitud, decimal: longitud.decimal },
    };
    vistas.set(clave, fila);
    filas.push(fila);
  }
  return { archivo: entrada.archivo, linea: entrada.linea, leidas: leidas.length + rechazos.length, filas, entradas };
}

/**
 * Cierra el informe: saca las filas que la aplicación rechazó con datos de la base, observa las que cargó por un nombre
 * anterior a una corrección (`nombresAnteriores`: el detalle, por línea del archivo) y cuenta las filas.
 */
export function cerrarInformeDelAnexo2(
  analizado: Anexo2Analizado,
  posteriores: readonly RechazoPosterior[],
  nombresAnteriores: ReadonlyMap<number, string> = new Map(),
): { filas: FilaDelAnexo2[]; informe: InformeDelAnexo2 } {
  const porLinea = new Map(posteriores.map((r) => [r.lineaDelArchivo, r]));
  const filas = analizado.filas.filter((f) => !porLinea.has(f.lineaDelArchivo));
  const entradas = [...analizado.entradas];
  for (const f of analizado.filas) {
    const posterior = porLinea.get(f.lineaDelArchivo);
    if (posterior) entradas.push(rechazo(f, posterior.motivo, posterior.detalle));
  }
  const observadas = filas.filter((f) => nombresAnteriores.has(f.lineaDelArchivo));
  for (const f of observadas) {
    entradas.push(observacion(f, "nombre-anterior", nombresAnteriores.get(f.lineaDelArchivo) as string));
  }
  const ordenadas = ordenarEntradas(entradas).map((e) => ({ archivo: analizado.archivo, ...e }));
  return {
    filas,
    informe: {
      archivo: analizado.archivo,
      linea: analizado.linea,
      filas: {
        leidas: analizado.leidas,
        cargadas: filas.length,
        observadas: observadas.length,
        rechazadas: new Set(ordenadas.filter((e) => e.estado === "rechazada").map((e) => e.lineaDelArchivo)).size,
      },
      entradas: ordenadas,
    },
  };
}
