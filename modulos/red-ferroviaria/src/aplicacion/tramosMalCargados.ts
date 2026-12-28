// Sacar un tramo mal incorporado, incorporar una fila que quedó sin tramo y corregir una fila mal cargada del listado de
// ramales, por HTTP (T1-497; REQ-RED-004 y REQ-RED-007; circular 5, C62): el concesionario, con alcance sobre el ramal,
// con motivo y hasta el Acta de TdP de la línea. Después es un cambio de extensión, con el acto del Concedente (contrato
// 5.4.2 y 6.2.1). Con un acta pendiente tampoco: se confirmaría otra red que la que se registró (contrato 9.6.7).
//
// Nada se borra ni se pisa (`0027-baja-de-tramos-y-correccion-de-filas.sql`): el tramo queda marcado con el cambio que lo
// dio de baja y no cuenta a ninguna fecha, y la fila conserva lo que decía. Todo en una transacción, con los mismos
// candados que la carga inicial, y sin dejar sin tramo nada de lo que tenía encima (`elementosEncima.ts`).
import { auditar } from "@crm/auditoria";
import { sql, type Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { conflicto, noEncontrado } from "@crm/nucleo";
import {
  type DatosFilaDelListadoCorregida,
  type DatosFilaDelListadoIncorporada,
  type DatosTramoDadoDeBaja,
  EVENTOS_DE_RED_FERROVIARIA,
  type LimiteDeLaConcesion,
} from "../contratos.ts";
import { actaPendienteQueFrena } from "../dominio/actaDeTdP.ts";
import { exigirTramosDeEsteLado } from "../dominio/bajaDeLimite.ts";
import { exigirVigenciaHastaHoy } from "../dominio/cargaInicial.ts";
import {
  corregirFila,
  exigirDentroDeLaConcesion,
  exigirDescarteDeCambios,
  exigirLosQueSeSuperponen,
  exigirQueNoCruce,
  mismoTramo,
  tramoConActoDelConcedente,
  tramoYaDadoDeBaja,
} from "../dominio/filasDelListado.ts";
import type { DatosDeLimite } from "../dominio/limites.ts";
import { type DatosDeFila, superpuestoConLaFila } from "../dominio/listadoDeRamales.ts";
import type { ExtensionDeTramo } from "../dominio/tramos.ts";
import { type FechaCivil, fechaCivilEnArgentina, validarCambio } from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { cargar, ubicarRamal, ubicarTramo } from "./cargaInicial.ts";
import { rechazarSiQuedaAlgoSinTramo } from "./elementosEncima.ts";
import {
  type DependenciasDeEscritura,
  exigirEscrituraDeLaRed,
  exigirMotivo,
  type TablasDeEscritura,
} from "./escrituraDelUsuario.ts";
import { type FilaDelListado, leerFila, type OrigenDeFila } from "./filasDelListado.ts";
import { registrarLimite } from "./limites.ts";
import { limitesVigentes, registrarTramoDelListado } from "./listados.ts";
import { versionesDelTramo } from "./redALaFecha.ts";
import { situacionesDelTramo } from "./situacion.ts";
import { type ContextoDeEscritura, tramosDelRamal } from "./tramos.ts";

type Trx = Transaction<TablasDeEscritura>;

/** El límite que se carga en el mismo pedido, en el ramal del tramo que sale (ver `cargarElLimite`). */
type LimiteDelPedido = Omit<DatosDeLimite, "ramal"> & { volverACargar?: boolean };

export type EntradaDeBajaDeTramo = {
  tramoId: string;
  motivo: string;
  limite?: LimiteDelPedido;
  descartarCambios?: boolean;
};
export type EntradaDeIncorporacion = OrigenDeFila & {
  motivo: string;
  enLugarDe?: string[];
  descartarCambios?: boolean;
};
export type EntradaDeCorreccionDeFila = OrigenDeFila & {
  corregida: Partial<DatosDeFila>;
  motivo: string;
  limite?: LimiteDelPedido;
  descartarCambios?: boolean;
};

export type TramoSacado = DatosTramoDadoDeBaja & { motivo: string; limite: LimiteDeLaConcesion | null };
export type FilaIncorporada = Omit<DatosFilaDelListadoIncorporada, "enLugarDe"> & {
  motivo: string;
  tramosDadosDeBaja: string[];
};
export type FilaCorregida = DatosFilaDelListadoCorregida & { motivo: string; limite: LimiteDeLaConcesion | null };

/** El acta de la línea no puede estar registrada y sin confirmar. Se llama con el candado del acta, que toma `cargar`. */
export async function exigirSinActaPendiente(trx: Trx, linea: string): Promise<void> {
  const { rows } = await sql`
    select 1 from red_ferroviaria.actas_de_tdp where linea = ${linea} and estado = 'pendiente'`.execute(trx);
  if (rows.length > 0) throw actaPendienteQueFrena(linea);
}

const describirFila = (o: OrigenDeFila) => `${o.linea}, página ${o.pagina}, fila ${o.fila}`;

async function filaCargada(trx: Trx, origen: OrigenDeFila): Promise<FilaDelListado> {
  const fila = await leerFila(trx, origen);
  if (!fila) throw noEncontrado("Fila cargada del listado de ramales", describirFila(origen));
  return fila;
}

const ubicarFila = async (trx: Trx, origen: OrigenDeFila) => {
  const { linea, vigente } = await filaCargada(trx, origen);
  return { linea, ramal: vigente.ramal };
};

type QueSale = {
  tramo: Omit<DatosTramoDadoDeBaja, "reemplazadoPor">;
  versiones: ExtensionDeTramo[];
  antes: { versiones: unknown[]; situaciones: unknown[] };
};

/** Marca un tramo como dado de baja con su cambio, después de ver que es un error de carga y no un acto. */
async function sacarTramo(
  trx: Trx,
  tramoId: string,
  c: { motivo: string; actor: string; hoy: FechaCivil; descartarCambios: boolean },
): Promise<QueSale> {
  const versiones = await versionesDelTramo(trx, { tramoId });
  const primera = versiones[0];
  // El tramo existe (`ubicarTramo`, o lo dio la lectura del ramal): si no tiene versiones que cuenten, ya se dio de baja.
  if (!primera) throw tramoYaDadoDeBaja(tramoId);
  const { origen } = primera;
  const pedidos = await sql`
    select 1 from red_ferroviaria.tramos_de_pedidos_de_desafectacion where tramo_id = ${tramoId}::bigint limit 1`.execute(
    trx,
  );
  if (origen.tipo !== "anexo-i" || pedidos.rows.length > 0 || !versiones.some((v) => v.vigenteHasta === null)) {
    throw tramoConActoDelConcedente(tramoId);
  }
  const situaciones = await situacionesDelTramo(trx, { tramoId });
  exigirDescarteDeCambios(
    tramoId,
    { versiones: versiones.length, situaciones: situaciones.length },
    c.descartarCambios,
  );
  // Mal cargado: no vale desde su propio principio (REQ-RED-033).
  const vigenteDesde = versiones.map((v) => v.vigenteDesde).sort()[0] as FechaCivil;
  const cambio = validarCambio({ vigenteDesde, fundamento: c.motivo }, { autor: c.actor, hoy: c.hoy });
  const cambioId = await insertarCambio(trx, `tramo/${tramoId}`, "baja-de-tramo", cambio);
  await sql`update red_ferroviaria.tramos set baja_cambio_id = ${cambioId}::bigint
             where tramo_id = ${tramoId}::bigint`.execute(trx);
  const vigente = versiones.find((v) => v.vigenteHasta === null) ?? primera;
  const { linea, ramal, kmDesde, kmHasta } = vigente;
  return {
    tramo: { tramoId, linea, ramal, kmDesde, kmHasta, vigenteDesde, pagina: origen.pagina, fila: origen.fila },
    versiones,
    antes: { versiones, situaciones },
  };
}

/** Deja la baja en la auditoría, con lo que valía y el motivo, y la publica sin el motivo, que es texto libre. */
async function asentarBaja(
  trx: Trx,
  { tramo, antes }: QueSale,
  motivo: string,
  reemplazadoPor: string | null,
  contexto: ContextoDeEscritura,
): Promise<DatosTramoDadoDeBaja> {
  const datos: DatosTramoDadoDeBaja = { ...tramo, reemplazadoPor };
  await auditar<TablasDeEscritura>(trx, {
    actor: contexto.actor,
    accion: "dar-de-baja-tramo",
    recurso: `red-ferroviaria.tramo/${tramo.tramoId}`,
    antes,
    despues: { ...datos, motivo },
  });
  await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.tramoDadoDeBaja, datos });
  return datos;
}

/**
 * Carga el límite que viene en el mismo pedido, con las reglas del alta (T1-433), ya sin el tramo que lo cruzaba. Hace falta
 * junto y no después: sin el límite, las estaciones y las obras que van a quedar más allá frenan la baja del tramo, y con el
 * tramo el límite no se puede cargar.
 */
async function cargarElLimite(
  trx: Trx,
  ramal: string,
  limite: LimiteDelPedido | undefined,
  hoy: FechaCivil,
  contexto: ContextoDeEscritura,
): Promise<LimiteDeLaConcesion | null> {
  if (!limite) return null;
  const { volverACargar, ...datos } = limite;
  exigirVigenciaHastaHoy(datos.vigenteDesde, hoy, { campo: "limite/vigenteDesde", que: "Un límite" });
  const cargado = await registrarLimite(trx, { ...datos, ramal }, contexto, { volverACargar: volverACargar === true });
  exigirTramosDeEsteLado(await tramosDelRamal(trx, ramal), null, cargado, "limite/km");
  return cargado;
}

/**
 * Saca de la concesión un tramo que se incorporó por error: no cuenta a ninguna fecha y sus km quedan libres. Repetir la
 * importación no lo trae de vuelta; `incorporarFila`, sí. Rechaza un tramo que no está (404) o ya dado de baja (409), uno con
 * un acto del Concedente (`tramo-con-acto-del-concedente`, 409), uno con cambios posteriores a la carga sin
 * `descartarCambios` (`tramo-con-cambios-posteriores`, 409) y el que deja algo sin tramo (`tramo-con-elementos-encima`, 409).
 */
export const darDeBajaTramo = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeBajaDeTramo,
): Promise<TramoSacado> =>
  cargar(
    deps,
    usuario,
    entrada,
    (trx) => ubicarTramo(trx, entrada.tramoId),
    async (trx, contexto, reloj) => {
      const motivo = exigirMotivo(entrada.motivo);
      const hoy = fechaCivilEnArgentina(reloj.ahora());
      const { linea } = await ubicarTramo(trx, entrada.tramoId);
      await exigirSinActaPendiente(trx, linea);
      const descartarCambios = entrada.descartarCambios === true;
      const sale = await sacarTramo(trx, entrada.tramoId, { motivo, actor: contexto.actor, hoy, descartarCambios });
      const limite = await cargarElLimite(trx, sale.tramo.ramal, entrada.limite, hoy, contexto);
      await rechazarSiQuedaAlgoSinTramo(trx, sale.versiones);
      return { ...(await asentarBaja(trx, sale, motivo, null, contexto)), motivo, limite };
    },
  );

/** Da de alta el tramo de la fila con los datos que valen, si no cruza un límite ni queda más allá de uno. */
async function darleTramo(
  trx: Trx,
  fila: FilaDelListado,
  datos: DatosDeFila,
  hoy: FechaCivil,
  contexto: ContextoDeEscritura,
): Promise<string> {
  const limites = await limitesVigentes(trx, fila.vigenteDesde);
  exigirDentroDeLaConcesion(limites, datos);
  exigirQueNoCruce(limites, datos);
  const { linea, origen, vigenteDesde } = fila;
  const { ramal, kmDesde, kmHasta, situacion } = datos;
  return registrarTramoDelListado(
    trx,
    { linea, ramal, kmDesde, kmHasta, situacion, origen, vigenteDesde, hoy },
    contexto,
  );
}

/**
 * Incorpora a la concesión una fila cargada que no tiene tramo: porque se le dio de baja o porque, al dar de baja un límite,
 * se superponía con otra que se cargó primero (REQ-RED-002). Para elegirla a ella se nombran en `enLugarDe` los tramos con
 * que se superpone, que salen en la misma transacción. Rechaza la fila que no está (404) o ya tiene tramo (409), la que
 * cruza un límite o queda más allá (409) y lo mismo que `darDeBajaTramo` por cada tramo que sale.
 */
export const incorporarFila = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeIncorporacion,
): Promise<FilaIncorporada> =>
  cargar(
    deps,
    usuario,
    entrada,
    (trx) => ubicarFila(trx, entrada),
    async (trx, contexto, reloj) => {
      const motivo = exigirMotivo(entrada.motivo);
      const hoy = fechaCivilEnArgentina(reloj.ahora());
      await exigirSinActaPendiente(trx, entrada.linea);
      const fila = await filaCargada(trx, entrada);
      if (fila.tramoId !== null) throw conflicto(`La fila ya tiene su tramo: es el ${fila.tramoId}`);
      // Otra corrección pudo cambiarla de ramal mientras este pedido esperaba el candado.
      const { linea, vigente, vigenteDesde } = fila;
      exigirEscrituraDeLaRed(usuario, deps.empresaConcesionaria, { linea, ramal: vigente.ramal });

      const enLugarDe = [...new Set(entrada.enLugarDe ?? [])];
      const superpuestos = (await tramosDelRamal(trx, vigente.ramal)).filter(
        (t) => superpuestoConLaFila([t], { ...vigente, vigenteDesde }) !== undefined,
      );
      exigirLosQueSeSuperponen([...new Map(superpuestos.map((t) => [t.tramoId, t])).values()], enLugarDe);

      const cambio = validarCambio({ vigenteDesde, fundamento: motivo }, { autor: contexto.actor, hoy });
      await insertarCambio(trx, `fila-del-listado/${fila.filaId}`, "incorporacion-de-fila", cambio);
      const descartarCambios = entrada.descartarCambios === true;
      const salen: QueSale[] = [];
      for (const tramoId of enLugarDe) {
        salen.push(await sacarTramo(trx, tramoId, { motivo, actor: contexto.actor, hoy, descartarCambios }));
      }
      const tramoId = await darleTramo(trx, fila, vigente, hoy, contexto);
      await rechazarSiQuedaAlgoSinTramo(
        trx,
        salen.flatMap((s) => s.versiones),
      );
      for (const sale of salen) await asentarBaja(trx, sale, motivo, tramoId, contexto);

      const { ramal, kmDesde, kmHasta } = vigente;
      const { pagina, fila: numero } = fila.origen;
      const donde = { linea, pagina, fila: numero, ramal, kmDesde, kmHasta };
      const datos: DatosFilaDelListadoIncorporada = { ...donde, tramoId, enLugarDe };
      await auditar<TablasDeEscritura>(trx, {
        actor: contexto.actor,
        accion: "incorporar-fila-del-listado",
        recurso: `red-ferroviaria.fila-del-listado/${fila.filaId}`,
        despues: { ...datos, motivo },
      });
      await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.filaDelListadoIncorporada, datos });
      const { enLugarDe: tramosDadosDeBaja, ...resto } = datos;
      return { ...resto, motivo, tramosDadosDeBaja };
    },
  );

/**
 * Corrige una fila mal cargada del listado de ramales. Lo que decía queda, y la corrección vale también al repetir la
 * importación. Si la fila tiene tramo y cambia su ramal, sus km o su situación, ese tramo se da de baja y entra otro con lo
 * corregido; si no tiene, sigue sin tramo. Rechaza la fila que no está (404) o que ya dice eso (409), la que cruza un límite
 * (`fila-cruza-limite`, 409), la que con tramo queda más allá de uno (`fila-fuera-de-la-concesion`, 409) o se superpone con
 * otro tramo (`tramo-superpuesto`, 409) y lo mismo que `darDeBajaTramo` por el que sale.
 */
export const corregirFilaDelListado = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeCorreccionDeFila,
): Promise<FilaCorregida> =>
  cargar(
    deps,
    usuario,
    entrada,
    (trx) => ubicarFila(trx, entrada),
    async (trx, contexto, reloj) => {
      const motivo = exigirMotivo(entrada.motivo);
      const hoy = fechaCivilEnArgentina(reloj.ahora());
      await exigirSinActaPendiente(trx, entrada.linea);
      const fila = await filaCargada(trx, entrada);
      const { linea, vigente: antes, vigenteDesde, filaId } = fila;
      const ahora = corregirFila(antes, entrada.corregida);
      // El ramal de hoy (pudo cambiar mientras este pedido esperaba el candado) y el nuevo, que tiene que ser de la línea.
      for (const ramal of new Set([antes.ramal, ahora.ramal])) {
        exigirEscrituraDeLaRed(usuario, deps.empresaConcesionaria, { linea, ramal });
      }
      const nuevo = await ubicarRamal(trx, ahora.ramal);
      if (nuevo.linea !== linea)
        throw conflicto(`El ramal ${ahora.ramal} es de la línea ${nuevo.linea}, no de ${linea}`);

      const cambio = validarCambio({ vigenteDesde, fundamento: motivo }, { autor: contexto.actor, hoy });
      const cambioId = await insertarCambio(trx, `fila-del-listado/${filaId}`, "correccion-de-fila", cambio);
      await sql`
        insert into red_ferroviaria.correcciones_de_filas_del_listado (fila_id, ramal, entre, km_desde, km_hasta,
          longitud_impresa, vias, km_via_impreso, situacion, cambio_id)
        values (${filaId}::bigint, ${ahora.ramal}, ${ahora.entre}, ${ahora.kmDesde.toFixed(3)},
          ${ahora.kmHasta.toFixed(3)}, ${ahora.longitudImpresa.toFixed(3)}, ${ahora.vias},
          ${ahora.kmViaImpreso === null ? null : ahora.kmViaImpreso.toFixed(3)}, ${ahora.situacion},
          ${cambioId}::bigint)`.execute(trx);

      const cambiaElTramo = fila.tramoId !== null && !mismoTramo(antes, ahora);
      const comoSale = { motivo, actor: contexto.actor, hoy, descartarCambios: entrada.descartarCambios === true };
      const sale = cambiaElTramo ? await sacarTramo(trx, fila.tramoId as string, comoSale) : null;
      const limite = await cargarElLimite(trx, antes.ramal, entrada.limite, hoy, contexto);
      // Sin tramo que cambiar, la fila igual no puede quedar cruzando un límite: después no podría entrar.
      if (!mismoTramo(antes, ahora)) exigirQueNoCruce(await limitesVigentes(trx, vigenteDesde), ahora);
      const tramoId = sale ? await darleTramo(trx, fila, ahora, hoy, contexto) : fila.tramoId;
      if (sale) {
        await rechazarSiQuedaAlgoSinTramo(trx, sale.versiones);
        await asentarBaja(trx, sale, motivo, tramoId, contexto);
      }

      const { pagina, fila: numero } = fila.origen;
      const tramoDadoDeBaja = sale?.tramo.tramoId ?? null;
      const datos: DatosFilaDelListadoCorregida = {
        linea,
        pagina,
        fila: numero,
        antes,
        ahora,
        tramoId,
        tramoDadoDeBaja,
      };
      await auditar<TablasDeEscritura>(trx, {
        actor: contexto.actor,
        accion: "corregir-fila-del-listado",
        recurso: `red-ferroviaria.fila-del-listado/${filaId}`,
        antes,
        despues: { ...ahora, tramoId, tramoDadoDeBaja, motivo },
      });
      await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.filaDelListadoCorregida, datos });
      return { ...datos, motivo, limite };
    },
  );
