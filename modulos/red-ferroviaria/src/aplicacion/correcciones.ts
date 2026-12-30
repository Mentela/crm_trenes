// Corrección de atributos de la red por HTTP, sin cambiar la extensión de la concesión (T1-379; plan/decisiones.md,
// 2026-12-22, «Quién carga y quién cambia la red»): el concesionario, con su alcance y siempre con motivo (422 si falta).
//
// Nada se pisa salvo el nombre: lo que tiene vigencia (el km de una estación, las progresivas de un tramo, los atributos
// de un paso a nivel) cierra la versión anterior y crea otra desde la fecha de la corrección (REQ-RED-033), con el motivo
// como fundamento. El nombre no guarda versiones: el anterior y el motivo quedan en la auditoría (`corregirNombre` de
// `@crm/red`, T1-401). Se puede corregir también después del Acta de TdP: el inventario congelado no cambia, porque
// guarda su propia copia de la red (REQ-RED-022; contrato 5.4.2).
import { auditar } from "@crm/auditoria";
import { sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { conflicto, noEncontrado, relojDelSistema } from "@crm/nucleo";
import { cambiarKmDeEstacion, corregirNombre } from "@crm/red";
import {
  type DatosFijosDePasoANivelCompletados,
  type DatosKmDeEstacionCorregido,
  type DatosNombreCorregido,
  EVENTOS_DE_RED_FERROVIARIA,
  type VersionDeAtributosDePaso,
} from "../contratos.ts";
import {
  exigirMismoLadoDelLimite,
  exigirMismoLargo,
  exigirTramoDelMismoLado,
  exigirVigenciaHastaHoy,
} from "../dominio/cargaInicial.ts";
import { enMetros, normalizarKm } from "../dominio/km.ts";
import {
  type CambioDeAtributos,
  type EntradaDeDatosFijos,
  validarCambioDeAtributos,
  validarCompletadoDeDatosFijos,
} from "../dominio/pasosANivel.ts";
import type { DatosDeCambioDeProgresivas } from "../dominio/progresivas.ts";
import { cambioSinFundamento } from "../dominio/textosEnLaAuditoria.ts";
import { cambioInvalido, type FechaCivil, fechaCivilEnArgentina, validarCambio } from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { candadoDeImportacion, ubicarRamal, ubicarTramo } from "./cargaInicial.ts";
import { limitesDelRamal } from "./cruces.ts";
import { exigirQueValga, noDadoDeBaja } from "./dadosDeBaja.ts";
import { exigirPatioConSuKm } from "./datosDeEstacion.ts";
import { completarDatosFijosDePasoANivel, datosFijosCompletadosDelPasoANivel } from "./datosFijosDePaso.ts";
import {
  ahoraEn,
  contextoDe,
  type DependenciasDeEscritura,
  EL_CONCESIONARIO,
  exigirMotivo,
  exigirTextosAdmitidos,
  type LugarDeLaEscritura,
  type QuienEscribe,
  type TablasDeEscritura,
  ubicarParaEscribir,
} from "./escrituraDelUsuario.ts";
import { candadoDelActaDeTdP } from "./inventarioDeInicio.ts";
import type { TramoPublico } from "./lecturas.ts";
import { type ConNumeracion, diaDeLosKm, exigirNumeracionLeida } from "./numeracionLeida.ts";
import { CAMPOS_VERSIONADOS, cambiarAtributosDePasoANivel, versionesDelPasoANivel } from "./pasosANivel.ts";
import { cambiarProgresivas } from "./progresivas.ts";
import { leerVersiones } from "./redALaFecha.ts";

export type TrxDeCorreccion = Transaction<TablasDeEscritura>;
type Trx = TrxDeCorreccion;
type Donde = LugarDeLaEscritura;
type ConMotivo = { motivo: string };

export const hoyEnArgentina = (deps: DependenciasDeEscritura) =>
  fechaCivilEnArgentina((deps.reloj ?? relojDelSistema).ahora());

/**
 * Corre `trabajo` si el usuario puede escribir donde dice `ubicar`, antes o después del Acta de TdP, con el candado de la
 * línea tomado.
 */
export async function escribirEnLaRed<T, D extends Donde>(
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: unknown,
  ubicar: (trx: Trx) => Promise<D>,
  trabajo: (trx: Trx, donde: D) => Promise<T>,
  quien: QuienEscribe = EL_CONCESIONARIO,
): Promise<T> {
  quien.antes(usuario, deps.empresaConcesionaria);
  exigirTextosAdmitidos(entrada);
  return deps.db.transaction().execute(async (trx) => {
    const donde = await ubicarParaEscribir(usuario, () => ubicar(trx));
    // El mismo candado que la carga inicial y el Acta de TdP: una corrección a la vez que la confirmación entra antes (y
    // la confirmación responde 409) o espera a que la red quede congelada (T1-421; contrato 5.4.2).
    await candadoDelActaDeTdP(donde.linea).execute(trx);
    await quien.ahi(usuario, deps.empresaConcesionaria, donde, ahoraEn(trx, deps));
    return trabajo(trx, donde);
  });
}

/** Como `escribirEnLaRed`, con el motivo, y si la corrección no es a futuro. */
export async function corregir<T, D extends Donde>(
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: { motivo?: string; vigenteDesde?: FechaCivil },
  ubicar: (trx: Trx) => Promise<D>,
  trabajo: (trx: Trx, donde: D, motivo: string) => Promise<T>,
  quien?: QuienEscribe,
): Promise<T> {
  const conMotivo = async (trx: Trx, donde: D) => {
    const motivo = exigirMotivo(entrada.motivo);
    exigirVigenciaHastaHoy(entrada.vigenteDesde, hoyEnArgentina(deps));
    return trabajo(trx, donde, motivo);
  };
  return escribirEnLaRed(deps, usuario, entrada, ubicar, conMotivo, quien);
}

export async function ubicarEstacion(trx: Trx, estacionId: string): Promise<{ linea: string; ramal: string }> {
  const { rows } = await sql<{ linea: string; ramal: string }>`
    select r.linea, e.ramal from red.estaciones e join red.ramales r on r.id = e.ramal
     where e.id = ${estacionId}::bigint and ${noDadoDeBaja("estacion", sql`e.id`)}`.execute(trx);
  if (!rows[0]) throw noEncontrado("Estación", estacionId);
  return rows[0];
}

export async function ubicarPaso(trx: Trx, pasoANivelId: string): Promise<{ linea: string; ramal: string }> {
  const { rows } = await sql<{ linea: string; ramal: string }>`
    select linea, ramal from red_ferroviaria.pasos_a_nivel p
     where p.id = ${pasoANivelId}::bigint and ${noDadoDeBaja("paso-a-nivel", sql`p.id`)}`.execute(trx);
  if (!rows[0]) throw noEncontrado("Paso a nivel", pasoANivelId);
  return rows[0];
}

const RE_ID = /^\d{1,18}$/;

/** Dónde está lo que se renombra; el nombre de una línea pide alcance sobre la línea entera (sin `ramal`). */
async function ubicarNombre(trx: Trx, de: DatosNombreCorregido["de"], id: string): Promise<Donde> {
  if (de === "linea") return { linea: id };
  if (de === "ramal") return ubicarRamal(trx, id);
  if (!RE_ID.test(id)) throw noEncontrado("Estación", id);
  return ubicarEstacion(trx, id);
}

export type EntradaDeNombre = { de: DatosNombreCorregido["de"]; id: string; nombre: string } & ConMotivo;

/**
 * Corrige el nombre mal escrito de una línea, un ramal o una estación. No es para un cambio de nombre real con acto y
 * fecha. Toma el candado de las importaciones de la línea: el anexo 2 busca las estaciones por su nombre.
 */
export const corregirNombreDeLaRed = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeNombre,
): Promise<DatosNombreCorregido> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) => ubicarNombre(trx, entrada.de, entrada.id),
    async (trx, { linea, ramal }, motivo) => {
      await candadoDeImportacion(linea).execute(trx);
      const { actor } = contextoDe(usuario);
      const { de } = entrada;
      // «007» encuentra la estación 7: se guarda y se publica el id como está en la red.
      const id = de === "estacion" ? BigInt(entrada.id).toString() : entrada.id;
      if (de === "estacion") await exigirQueValga(trx, "estacion", id);
      const { anterior, nombre } = await corregirNombre(
        trx,
        { de, id, nombre: entrada.nombre, motivo, actor },
        auditar<TablasDeEscritura>,
      );
      await trx
        .insertInto("red_ferroviaria.correcciones_de_nombres")
        .values({ de, elemento_id: id, anterior, nombre, motivo, actor })
        .execute();
      const datos: DatosNombreCorregido = { de, id, linea, ramal: ramal ?? null, anterior, nombre, motivo };
      await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.nombreCorregido, datos });
      return datos;
    },
  );

export type EntradaDeKmDeEstacion = {
  estacionId: string;
  km: number | string;
  vigenteDesde: FechaCivil;
} & ConMotivo &
  ConNumeracion;

/**
 * El km que rige de una estación que sigue en la red, bloqueado hasta el fin: dos correcciones de la misma estación se
 * ordenan y la segunda ve lo que dejó la primera. Rechaza una dada de baja: con fecha, 422 (volver a ponerla en la red es un
 * cambio de extensión); por mal cargada, 404. `primerDia` es el primero desde el que se puede poner otro km.
 */
export async function bloquearKmDeEstacion(
  trx: Trx,
  estacionId: string,
): Promise<{ id: string; km: number; primerDia: FechaCivil }> {
  // Pudo darse de baja mientras este pedido esperaba el candado del acta, que la baja también toma.
  await exigirQueValga(trx, "estacion", estacionId);
  const { rows } = await sql<{ id: string; km: string; primerDia: FechaCivil }>`
    select estacion::text as id, km::text as km, (greatest(vigente_desde, '0001-01-01') + 1)::text as "primerDia"
      from red.km_de_estaciones
     where estacion = ${estacionId}::bigint and vigente_hasta is null
       for update`.execute(trx);
  const vigente = rows[0];
  if (!vigente) {
    throw cambioInvalido([{ campo: "estacionId", mensaje: `La estación ${estacionId} está dada de baja` }]);
  }
  return { ...vigente, km: Number(vigente.km) };
}

/**
 * Le pone a la estación un km nuevo desde un día, con su cambio, su registro en la auditoría y su evento. Rechaza el que
 * pasa al otro lado de un límite de la concesión (`cambio-de-extension`, 422) y una fecha que no es posterior al inicio del
 * que rige (409, de `plataforma/red`). Que un patio quede con el km entre sus límites se controla después
 * (`exigirPatioConSuKm`), con todo escrito.
 */
export async function moverKmDeEstacion(
  trx: Trx,
  corregido: Omit<DatosKmDeEstacionCorregido, "cambio">,
  {
    motivo,
    actor,
    hoy,
    motivoEnElEvento,
  }: { motivo: string; actor: string; hoy: FechaCivil; motivoEnElEvento: boolean },
): Promise<void> {
  const { estacionId, ramal, kmAnterior, km, vigenteDesde } = corregido;
  const cambio = validarCambio({ vigenteDesde, fundamento: motivo }, { autor: actor, hoy });
  exigirMismoLadoDelLimite(await limitesDelRamal(trx, ramal), { ramal, kmAnterior, km, vigenteDesde });
  await cambiarKmDeEstacion(trx, { estacion: estacionId, km, vigenteDesde });
  await insertarCambio(trx, `estacion/${estacionId}`, "km-de-estacion", cambio);
  await auditar<TablasDeEscritura>(trx, {
    actor,
    accion: "corregir-km",
    recurso: `red.estacion/${estacionId}`,
    antes: { km: kmAnterior },
    despues: { km, vigenteDesde, motivo, retroactivo: cambio.retroactivo },
  });
  await publicar(trx, {
    ...EVENTOS_DE_RED_FERROVIARIA.kmDeEstacionCorregido,
    datos: {
      ...corregido,
      cambio: motivoEnElEvento ? cambio : cambioSinFundamento(cambio),
    } satisfies DatosKmDeEstacionCorregido,
  });
}

/**
 * Corrige el km de una estación, apeadero, puerto o patio desde una fecha; el km anterior sigue valiendo para antes.
 * Rechaza una estación dada de baja (422), el mismo km (409), el que pasa al otro lado de un límite de la concesión
 * (`cambio-de-extension`, 422) y el que deja un patio fuera de sus límites algún día (`punto-invalido`, 422; reglamento
 * operativo art. 14): con los dos a la vez va `corregirDatosDeEstacion`.
 */
export const corregirKmDeEstacion = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeKmDeEstacion,
): Promise<Omit<DatosKmDeEstacionCorregido, "cambio">> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) => ubicarEstacion(trx, entrada.estacionId),
    async (trx, { linea, ramal }, motivo) => {
      await exigirNumeracionLeida(trx, ramal, entrada, entrada.vigenteDesde);
      const km = normalizarKm(entrada.km, "km");
      const { vigenteDesde } = entrada;
      const { actor } = contextoDe(usuario);
      const hoy = hoyEnArgentina(deps);
      validarCambio({ vigenteDesde, fundamento: motivo }, { autor: actor, hoy });
      const { id: estacionId, km: kmAnterior, primerDia } = await bloquearKmDeEstacion(trx, entrada.estacionId);
      if (enMetros(kmAnterior) === enMetros(km)) {
        throw conflicto(`La estación ${estacionId} ya está en el km ${km}`);
      }
      const corregido = { estacionId, linea, ramal, kmAnterior, km, vigenteDesde };
      await moverKmDeEstacion(trx, corregido, { motivo, actor, hoy, motivoEnElEvento: true });
      await exigirPatioConSuKm(trx, estacionId, vigenteDesde, { primerDia, hoy, km });
      return corregido;
    },
  );

export type EntradaDeProgresivas = Omit<DatosDeCambioDeProgresivas, "fundamento"> & { tramoId: string } & ConMotivo &
  ConNumeracion;

/**
 * Corrige las progresivas de un tramo sin cambiarle el largo, con el acto de la AC que las fija y su fecha (técnico
 * 24.1.3; REQ-RED-003), además del motivo. Otro largo, o pasar al otro lado de un límite de la concesión, es un cambio
 * de extensión (`cambio-de-extension`, 422). Las capas de la vía se corren con el tramo (T1-507). Si deja en los km viejos a
 * un responsable, una estación, un paso a nivel o una obra de arte, o una capa no se puede correr, 409 con la lista
 * (`tramo-con-elementos-encima`; T1-434).
 */
export const corregirProgresivas = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeProgresivas,
): Promise<TramoPublico> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) => ubicarTramo(trx, entrada.tramoId),
    async (trx, { ramal }, motivo) => {
      const { motivo: _motivo, numeracion, ...datos } = entrada;
      const [vigente] = await leerVersiones(trx, sql<boolean>`t.tramo_id = ${entrada.tramoId}::bigint`, {
        ultima: true,
        bloquear: true,
      });
      if (!vigente) throw noEncontrado("Tramo", entrada.tramoId);
      await exigirNumeracionLeida(
        trx,
        ramal,
        { numeracion },
        await diaDeLosKm(trx, ramal, vigente, hoyEnArgentina(deps)),
      );
      const corregidas = {
        kmDesde: normalizarKm(entrada.kmDesde, "kmDesde"),
        kmHasta: normalizarKm(entrada.kmHasta, "kmHasta"),
      };
      if (vigente.kmDesde === corregidas.kmDesde && vigente.kmHasta === corregidas.kmHasta) {
        throw conflicto(`El tramo ${entrada.tramoId} ya va del km ${vigente.kmDesde} al ${vigente.kmHasta}`);
      }
      exigirMismoLargo(vigente, corregidas);
      exigirTramoDelMismoLado(await limitesDelRamal(trx, vigente.ramal), vigente, {
        ...corregidas,
        vigenteDesde: entrada.vigenteDesde ?? entrada.actoFecha,
      });
      const nueva = await cambiarProgresivas(
        trx,
        { ...datos, fundamento: motivo },
        contextoDe(usuario),
        deps.reloj ?? relojDelSistema,
      );
      return { ...nueva, cambio: sinAutor(nueva.cambio) };
    },
  );

function sinAutor<C extends { autor: string } | null>(cambio: C) {
  if (cambio === null) return null;
  const { autor: _autor, ...publico } = cambio;
  return publico;
}

export type EntradaDeAtributosDePaso = CambioDeAtributos & {
  pasoANivelId: string;
  vigenteDesde: FechaCivil;
} & ConMotivo;

export type AtributosDePasoCorregidos = Omit<VersionDeAtributosDePaso, "cambio"> & { pasoANivelId: string };

/** Corrige la protección, la zona urbana o las señales P.1 y P.3 de un paso a nivel desde una fecha (REQ-RED-013). */
export const corregirAtributosDePaso = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeAtributosDePaso,
): Promise<AtributosDePasoCorregidos> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) => ubicarPaso(trx, entrada.pasoANivelId),
    async (trx, _donde, motivo) => {
      const { motivo: _motivo, ...datos } = entrada;
      const atributos = validarCambioDeAtributos(datos);
      const corregidos = CAMPOS_VERSIONADOS.filter((c) => atributos[c] !== undefined);
      const vigente = (await versionesDelPasoANivel(trx, entrada)).find((v) => v.vigenteHasta === null);
      if (vigente && corregidos.every((c) => atributos[c] === vigente[c])) {
        throw conflicto(`El paso a nivel ${entrada.pasoANivelId} ya tiene esos atributos`);
      }
      const { cambio: _cambio, ...version } = await cambiarAtributosDePasoANivel(
        trx,
        { ...datos, fundamento: motivo },
        contextoDe(usuario),
        deps.reloj ?? relojDelSistema,
      );
      return { pasoANivelId: entrada.pasoANivelId, ...version };
    },
  );

export type EntradaDeCompletado = Omit<EntradaDeDatosFijos, "fundamento"> & { pasoANivelId: string } & ConMotivo;

/**
 * Completa la denominación, la provincia, el tipo o el carácter que el anexo dejó sin dato (REQ-RED-013; T1-100). Un
 * valor ya cargado no se cambia por acá: se corrige con `corregirDatosDePaso` (`correccionesDePaso.ts`). Como ahí, 409 si
 * la denominación lo deja igual a otro algún día.
 */
export const completarDatosDePaso = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeCompletado,
): Promise<DatosFijosDePasoANivelCompletados> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) => ubicarPaso(trx, entrada.pasoANivelId),
    async (trx, { linea }, motivo) => {
      // El de las importaciones y de `corregirDatosDePaso`, antes que el del paso: dos pasos que se completan con la misma
      // denominación se ordenan, y el segundo ve al primero (REQ-RED-004).
      await candadoDeImportacion(linea).execute(trx);
      const { motivo: _motivo, ...resto } = entrada;
      const datos = { ...resto, fundamento: motivo };
      const campos = Object.entries(validarCompletadoDeDatosFijos(datos).campos);
      const completados = await datosFijosCompletadosDelPasoANivel(trx, entrada);
      if (campos.every(([campo, valor]) => completados.some((c) => c.campo === campo && c.valor === valor))) {
        throw conflicto(`El paso a nivel ${entrada.pasoANivelId} ya tiene completados esos datos`);
      }
      return completarDatosFijosDePasoANivel(trx, datos, contextoDe(usuario));
    },
  );
