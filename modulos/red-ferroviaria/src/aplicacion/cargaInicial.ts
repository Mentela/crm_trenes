// La carga inicial de la red por HTTP (T1-379; contrato 5.4.2; PBCG 3.2.2.1 inc. 1 ap. a; circular 5, C62): los casos de
// uso que ya cargan la red, con quién puede llamarlos (el concesionario, con su alcance) y hasta cuándo (hasta el Acta de
// TdP de la línea). Todo pasa en una sola transacción: el control del acta toma el mismo candado que
// `registrarActaDeTdP`, así una carga y el acta de la misma línea se ordenan y nada entra después del congelado.
//
// Repetir una importación no responde 409: REQ-RED-004 pide que el mismo archivo dé el mismo informe sin duplicar nada.
// Las demás altas repetidas sí (409).
import { type Kysely, sql, type Transaction } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { conflicto, ErrorDeDominio, noEncontrado, type Reloj, relojDelSistema } from "@crm/nucleo";
import type {
  DatosLineaRegistrada,
  DatosPuntoRegistrado,
  DatosRamalRegistrado,
  EjeDelRamal,
  LimiteDeLaConcesion,
  ResponsableDeLaRed,
  SituacionDelTramo,
} from "../contratos.ts";
import { cargaInicialCerrada, exigirVigenciaHastaHoy } from "../dominio/cargaInicial.ts";
import type { DatosDeEje } from "../dominio/eje.ts";
import type { AvisoDeCarga } from "../dominio/fueraDeTramo.ts";
import type { DatosDeLimite } from "../dominio/limites.ts";
import { type DatosDePunto, puntoInvalido } from "../dominio/puntos.ts";
import type { DatosDeResponsable } from "../dominio/responsables.ts";
import type { DatosDeCambioDeSituacion } from "../dominio/situacion.ts";
import { type DatosDelCambio, type FechaCivil, fechaCivilEnArgentina } from "../dominio/vigencia.ts";
import { importarActivosLineales } from "./activosLineales.ts";
import { importarCoordenadasDelAnexo2 } from "./anexo2.ts";
import { importarAnexoIII } from "./anexoIII.ts";
import { registrarEjeDeRamal } from "./eje.ts";
import {
  ahoraEn,
  contextoDe,
  type DependenciasDeEscritura,
  EL_CONCESIONARIO,
  exigirEscrituraDeLaRed,
  exigirTextosAdmitidos,
  type LugarDeLaEscritura,
  type QuienEscribe,
  type TablasDeEscritura,
  ubicarParaEscribir,
} from "./escrituraDelUsuario.ts";
import { avisoDeCarga, avisoDeImportacion } from "./fueraDeTramo.ts";
import { candadoDe, candadoDelActaDeTdP, leerInventario } from "./inventarioDeInicio.ts";
import { registrarLimite } from "./limites.ts";
import { registrarLinea, registrarRamal } from "./lineasYRamales.ts";
import { type DatosDeImportacion, importarListadoDeRamales } from "./listados.ts";
import type { ConNumeracion } from "./numeracionLeida.ts";
import { importarObrasDeArte } from "./obrasDeArte.ts";
import { importarPasosANivel } from "./pasosANivel.ts";
import { registrarPunto } from "./puntos.ts";
import { asignarResponsable } from "./responsables.ts";
import { cambiarSituacion, situacionesDelTramo } from "./situacion.ts";
import type { ContextoDeEscritura } from "./tramos.ts";

type Trx = Transaction<TablasDeEscritura>;
type Donde = LugarDeLaEscritura;

/** El candado de las importaciones de una línea, el que toman los importadores: ordena lo que mira nombres. */
export const candadoDeImportacion = (linea: string) => candadoDe("importacion", linea);

/**
 * Corre `trabajo` si el usuario puede escribir donde dice `ubicar` y la línea no tiene su Acta de TdP
 * (`carga-inicial-cerrada`, 409). `despuesDelActa` es la ruta que registra lo mismo cuando ya la tiene, si hay: el error la
 * nombra.
 */
export async function cargar<T>(
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: unknown,
  ubicar: (trx: Trx) => Donde | Promise<Donde>,
  trabajo: (trx: Trx, contexto: ContextoDeEscritura, reloj: Reloj) => Promise<T>,
  { despuesDelActa, quien = EL_CONCESIONARIO }: { despuesDelActa?: string; quien?: QuienEscribe } = {},
): Promise<T> {
  quien.antes(usuario, deps.empresaConcesionaria);
  exigirTextosAdmitidos(entrada);
  return deps.db.transaction().execute(async (trx) => {
    const donde = await ubicarParaEscribir(usuario, () => ubicar(trx));
    await candadoDelActaDeTdP(donde.linea).execute(trx);
    await quien.ahi(usuario, deps.empresaConcesionaria, donde, ahoraEn(trx, deps));
    const inventario = await leerInventario(trx, donde.linea);
    if (inventario) {
      throw cargaInicialCerrada(donde.linea, inventario.acta, inventario.fecha_de_tdp, despuesDelActa);
    }
    await candadoDeImportacion(donde.linea).execute(trx);
    return trabajo(trx, contextoDe(usuario), deps.reloj ?? relojDelSistema);
  });
}

/** La línea de un ramal que está en la red; si no, 404. */
export async function ubicarRamal(trx: Trx, ramal: string): Promise<{ linea: string; ramal: string }> {
  const fila = await trx.selectFrom("red.ramales").select("linea").where("id", "=", ramal).executeTakeFirst();
  if (!fila) throw noEncontrado("Ramal", ramal);
  return { linea: fila.linea, ramal };
}

/** La línea y el ramal de un tramo; si no existe, 404. */
export async function ubicarTramo(trx: Trx, tramoId: string): Promise<{ linea: string; ramal: string }> {
  const { rows } = await sql<{ linea: string; ramal: string }>`
    select linea, ramal from red_ferroviaria.tramos where tramo_id = ${tramoId}::bigint limit 1`.execute(trx);
  if (!rows[0]) throw noEncontrado("Tramo", tramoId);
  return rows[0];
}

export const cargarLinea = (deps: DependenciasDeEscritura, usuario: Usuario, entrada: DatosLineaRegistrada) =>
  cargar(
    deps,
    usuario,
    entrada,
    () => ({ linea: entrada.codigo }),
    (trx, contexto) => registrarLinea(trx, entrada, contexto),
  );

/** Un ramal nuevo se agrega a la línea: pide alcance sobre la línea entera. */
export const cargarRamal = (deps: DependenciasDeEscritura, usuario: Usuario, entrada: DatosRamalRegistrado) =>
  cargar(
    deps,
    usuario,
    entrada,
    () => ({ linea: entrada.linea }),
    (trx, contexto) => registrarRamal(trx, entrada, contexto),
  );

/** Una importación como sale por HTTP: su informe, cuántos elementos cargó esta vez y, si son puntos, el aviso. */
export type ImportacionCargada = {
  importacionId: string;
  huella: string;
  informe: unknown;
  nuevos: number;
  /**
   * Los pasos a nivel o las obras de arte del archivo que quedaron en un km sin tramo (T1-508). No va en el informe, que se
   * compara al confirmar el Acta de TdP y tiene que ser el mismo si se repite el archivo.
   */
  fueraDeTramo?: AvisoDeCarga[];
};

type Importador = (
  trx: Trx,
  entrada: DatosDeImportacion,
  contexto: ContextoDeEscritura,
  reloj: Reloj,
) => Promise<ImportacionCargada>;

/** Un listado es de una línea entera: pide alcance sobre la línea entera. */
const importar =
  (importador: Importador) => (deps: DependenciasDeEscritura, usuario: Usuario, entrada: DatosDeImportacion) =>
    cargar(
      deps,
      usuario,
      entrada,
      () => ({ linea: entrada.linea }),
      (trx, contexto, reloj) => importador(trx, entrada, contexto, reloj),
    );

export const cargarListadoDeRamales = importar(async (trx, entrada, contexto, reloj) => {
  const { tramosNuevos: nuevos, ...resto } = await importarListadoDeRamales(trx, entrada, contexto, reloj);
  return { ...resto, nuevos };
});

export const cargarCoordenadasDeEstaciones = importar(async (trx, entrada, contexto) => {
  const { coordenadasNuevas: nuevos, ...resto } = await importarCoordenadasDelAnexo2(trx, entrada, contexto);
  return { ...resto, nuevos };
});

export const cargarPasosANivel = importar(async (trx, entrada, contexto, reloj) => {
  const {
    pasosNuevos: nuevos,
    filasCargadas: filas,
    ...resto
  } = await importarPasosANivel(trx, entrada, contexto, reloj);
  const fueraDeTramo = await avisoDeImportacion(trx, "paso-a-nivel", { linea: entrada.linea, filas });
  return { ...resto, nuevos, fueraDeTramo };
});

export const cargarObrasDeArte = importar(async (trx, entrada, contexto) => {
  const { obrasNuevas: nuevos, filasCargadas: filas, ...resto } = await importarObrasDeArte(trx, entrada, contexto);
  const fueraDeTramo = await avisoDeImportacion(trx, "obra-de-arte", { linea: entrada.linea, filas });
  return { ...resto, nuevos, fueraDeTramo };
});

/** Un listado de las capas de la vía no rige desde después de hoy (422): el acta lo congelaría sin dato. */
function exigirListadoHastaHoy(entrada: DatosDeImportacion, reloj: Reloj): void {
  exigirVigenciaHastaHoy(entrada.vigenteDesde, fechaCivilEnArgentina(reloj.ahora()), { que: "Un listado de la vía" });
}

/** El anexo III: clase actual y exigida, velocidad y carga por eje. La clase recibida va aparte (T1-444). */
export const cargarAnexoIII = importar(async (trx, entrada, contexto, reloj) => {
  exigirListadoHastaHoy(entrada, reloj);
  const { segmentosNuevos: nuevos, ...resto } = await importarAnexoIII(trx, entrada, contexto, reloj, {
    dentroDelRamal: true,
  });
  return { ...resto, nuevos };
});

export const cargarActivosLineales = importar(async (trx, entrada, contexto, reloj) => {
  exigirListadoHastaHoy(entrada, reloj);
  const { segmentosNuevos: nuevos, ...resto } = await importarActivosLineales(trx, entrada, contexto, reloj, {
    dentroDelRamal: true,
  });
  return { ...resto, nuevos };
});

/** Lanza el mismo error diciendo cuál de la lista es (`estaciones/3/km`, desde 0). */
function enSuLugar(error: unknown, lugar: number): unknown {
  if (!(error instanceof ErrorDeDominio)) return error;
  const prefijo = `estaciones/${lugar}`;
  return new ErrorDeDominio({
    codigo: error.codigo,
    titulo: error.titulo,
    estado: error.estado,
    detalle: `${prefijo}: ${error.message}`,
    errores: error.errores?.map((e) => ({ ...e, campo: `${prefijo}/${e.campo}` })) ?? [
      { campo: prefijo, mensaje: error.message },
    ],
  });
}

/**
 * Un lote de estaciones, apeaderos, puertos y patios de una línea (REQ-RED-012): entran todas o ninguna, y el error
 * dice cuál falló. Cada ramal tiene que ser de la línea y estar en el alcance del usuario. La que queda en un km sin tramo
 * se carga igual y sale en `fueraDeTramo` (T1-508).
 */
export const cargarEstaciones = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: { linea: string; estaciones: DatosDePunto[] },
): Promise<{ estaciones: DatosPuntoRegistrado[]; fueraDeTramo: AvisoDeCarga[] }> =>
  cargar(
    deps,
    usuario,
    entrada,
    async (trx) => {
      const lineas = await lineasDeRamales(trx, [...new Set(entrada.estaciones.map((e) => e.ramal))]);
      const ajena = entrada.estaciones.findIndex((e) => lineas.get(e.ramal) !== entrada.linea);
      // El alcance de cada ramal va antes que decir si está en la red y es de la línea.
      for (const { ramal } of entrada.estaciones) {
        exigirEscrituraDeLaRed(usuario, deps.empresaConcesionaria, { linea: entrada.linea, ramal });
      }
      const inexistente = entrada.estaciones.find((e) => !lineas.has(e.ramal));
      if (inexistente) throw noEncontrado("Ramal", inexistente.ramal);
      if (ajena >= 0) {
        const mensaje = `El ramal ${entrada.estaciones[ajena]?.ramal} no es de la línea ${entrada.linea}`;
        throw puntoInvalido([{ campo: `estaciones/${ajena}/ramal`, mensaje }]);
      }
      return { linea: entrada.linea, ramal: entrada.estaciones[0]?.ramal as string };
    },
    async (trx, contexto) => {
      const estaciones: DatosPuntoRegistrado[] = [];
      for (const [i, estacion] of entrada.estaciones.entries()) {
        try {
          const { vigenteHasta: _h, coordenadas: _c, ...cargada } = await registrarPunto(trx, estacion, contexto);
          estaciones.push(cargada);
        } catch (error) {
          throw enSuLugar(error, i);
        }
      }
      const fueraDeTramo = await avisoDeCarga(trx, "estacion", {
        linea: entrada.linea,
        desde: estaciones.map((x) => x.vigenteDesde).sort()[0] as FechaCivil,
        elementos: estaciones.map((x) => ({ id: x.estacionId, ramal: x.ramal })),
      });
      return { estaciones, fueraDeTramo };
    },
  );

async function lineasDeRamales(trx: Kysely<TablasDeEscritura>, ramales: string[]): Promise<Map<string, string>> {
  const filas = await trx.selectFrom("red.ramales").select(["id", "linea"]).where("id", "in", ramales).execute();
  return new Map(filas.map((f) => [f.id, f.linea]));
}

export const cargarLimite = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  { volverACargar, ...entrada }: DatosDeLimite & { volverACargar?: boolean },
): Promise<LimiteDeLaConcesion> =>
  cargar(
    deps,
    usuario,
    entrada,
    (trx) => ubicarRamal(trx, entrada.ramal),
    async (trx, contexto, reloj) => {
      exigirVigenciaHastaHoy(entrada.vigenteDesde, fechaCivilEnArgentina(reloj.ahora()), { que: "Un límite" });
      return registrarLimite(trx, entrada, contexto, { volverACargar });
    },
  );

// Las tres que siguen devuelven el cambio que las respalda sin el autor: es un dato personal, como en las lecturas.

export const cargarEje = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: DatosDeEje & DatosDelCambio,
): Promise<Omit<EjeDelRamal, "cambio">> =>
  cargar(
    deps,
    usuario,
    entrada,
    (trx) => ubicarRamal(trx, entrada.ramal),
    async (trx, contexto, reloj) => {
      const { cambio: _cambio, ...eje } = await registrarEjeDeRamal(trx, entrada, contexto, reloj);
      return eje;
    },
    { despuesDelActa: "/red/cambios/ejes" },
  );

export const cargarSituacion = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: DatosDeCambioDeSituacion & { tramoId: string },
): Promise<Omit<SituacionDelTramo, "cambio">> =>
  cargar(
    deps,
    usuario,
    entrada,
    (trx) => ubicarTramo(trx, entrada.tramoId),
    (trx, contexto, reloj) => situacionPedida(trx, entrada, contexto, reloj),
    { despuesDelActa: "/red/cambios/situaciones" },
  );

/** Cambia la situación; la misma, desde el mismo día y con la misma causa, es un pedido repetido (409). */
export async function situacionPedida(
  trx: Trx,
  entrada: DatosDeCambioDeSituacion & { tramoId: string },
  contexto: ContextoDeEscritura,
  reloj: Reloj,
): Promise<Omit<SituacionDelTramo, "cambio">> {
  const vigente = (await situacionesDelTramo(trx, entrada)).find((s) => s.vigenteHasta === null);
  if (
    vigente?.situacion === entrada.situacion &&
    vigente.causa === entrada.causa.trim() &&
    vigente.vigenteDesde === (entrada.vigenteDesde ?? entrada.actoFecha)
  ) {
    throw conflicto(`El tramo ${entrada.tramoId} ya tiene esa situación desde el ${vigente.vigenteDesde}`);
  }
  const { cambio: _cambio, ...situacion } = await cambiarSituacion(trx, entrada, contexto, reloj);
  return situacion;
}

export const cargarResponsable = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  { numeracion, ...entrada }: DatosDeResponsable & ConNumeracion,
): Promise<Omit<ResponsableDeLaRed, "cambio">> =>
  cargar(
    deps,
    usuario,
    entrada,
    (trx) => ubicarRamal(trx, entrada.ramal),
    async (trx, contexto, reloj) => {
      const leida = { numeracion };
      const { cambio: _cambio, ...responsable } = await asignarResponsable(trx, entrada, contexto, reloj, leida);
      return responsable;
    },
    { despuesDelActa: "/red/cambios/responsables" },
  );
