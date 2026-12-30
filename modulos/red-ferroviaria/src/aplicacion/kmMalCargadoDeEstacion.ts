// Corregir por HTTP el km mal cargado de una estación, también desde su primer día (T1-651; REQ-RED-012 y REQ-RED-022): el
// concesionario, con alcance sobre el ramal, con motivo y hasta el Acta de TdP de la línea (contrato 5.4.2 y 9.6.7). Con un
// acta pendiente tampoco: se confirmaría otra red que la que se registró. Si la estación cambió de km un día, vale también
// después del acta y va por `corregirKmDeEstacion` o `corregirDatosDeEstacion`.
//
// El km es de `plataforma/red` (ADR 0009 §1): `corregirKmMalCargado` deja marcada la versión equivocada, sin borrarla ni
// pisarla, y pone otra con sus mismos días. Acá va lo que ese paquete no conoce: las actas, la baja por mal cargada, el
// límite de la concesión, los límites de un patio, las progresivas con que se leyó el km y el evento.
import { auditar } from "@crm/auditoria";
import type { Transaction } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { corregirKmMalCargado, type UbicacionDeLaEstacion } from "@crm/red";
import { type DatosDeEstacionCorregidos, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import { cargaInicialCerrada, exigirMismoLadoDelLimite } from "../dominio/cargaInicial.ts";
import { exigirKmCorregidoEntreLosLimites } from "../dominio/datosDeEstacion.ts";
import { tramoPedido, validarCaso } from "../dominio/datosDePaso.ts";
import { normalizarKm } from "../dominio/km.ts";
import { type FechaCivil, validarCambio } from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { candadoDeImportacion } from "./cargaInicial.ts";
import { corregir, hoyEnArgentina, ubicarEstacion } from "./correcciones.ts";
import { limitesDelRamal } from "./cruces.ts";
import { candadoDelElemento, exigirQueValga } from "./dadosDeBaja.ts";
import { atributosEnElTiempo, kmsDeLaEstacion } from "./datosDeEstacion.ts";
import {
  contextoDe,
  type DependenciasDeEscritura,
  type TablasDeEscritura,
  ubicarSinDelatar,
} from "./escrituraDelUsuario.ts";
import { candadoDelActaDeTdP, leerInventario } from "./inventarioDeInicio.ts";
import { type ConNumeracion, exigirNumeracionDelDato } from "./numeracionLeida.ts";
import { exigirSinActaPendiente } from "./tramosMalCargados.ts";

type Trx = Transaction<TablasDeEscritura>;

export type EntradaDeKmMalCargado = ConNumeracion & {
  estacionId: string;
  km: number;
  /** Un día en que regía el km equivocado; sin él, el último. */
  enFecha?: FechaCivil;
  /** No va (422): el pedido de `km-de-estaciones`, que cambia el km desde un día, no puede corregirlo desde el principio. */
  vigenteDesde?: FechaCivil;
  motivo: string;
};

export type KmMalCargadoCorregido = {
  estacionId: string;
  linea: string;
  ramal: string;
  kmAnterior: number;
  km: number;
  vigenteDesde: FechaCivil;
  vigenteHasta: FechaCivil | null;
  motivo: string;
};

/** Contrato 5.4.2 y 9.6.7: con el candado que toma el acta, la línea no la tiene confirmada ni pendiente (409). */
async function exigirSinActa(trx: Trx, { linea }: UbicacionDeLaEstacion): Promise<void> {
  await candadoDelActaDeTdP(linea).execute(trx);
  const inventario = await leerInventario(trx, linea);
  if (inventario) {
    const despues = "/red/correcciones/km-de-estaciones";
    throw cargaInicialCerrada(linea, inventario.acta, inventario.fecha_de_tdp, despues);
  }
  await exigirSinActaPendiente(trx, linea);
}

/**
 * Corrige el km que estaba mal todos los días en que regía; las demás versiones no cambian. Rechaza sin motivo
 * (`motivo-obligatorio`, 422), una estación que no está o se dio de baja (404; con alcance restringido, el mismo 403 que una
 * ajena), un día en que no regía o un pedido con `vigenteDesde` (422), con el acta confirmada (`carga-inicial-cerrada`) o pendiente
 * (`acta-de-tdp-pendiente`, 409), el mismo km (409), los km leídos con otras progresivas (`numeracion-concurrente`, 409), el
 * que pasa al otro lado de un límite de la concesión (`cambio-de-extension`, 422) y el que deja un patio con su km fuera de
 * sus límites (`punto-invalido`, 422; reglamento operativo art. 14).
 */
export const corregirKmMalCargadoDeEstacion = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeKmMalCargado,
): Promise<KmMalCargadoCorregido> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) =>
      ubicarSinDelatar(usuario, deps.empresaConcesionaria, `la estación ${entrada.estacionId}`, () =>
        ubicarEstacion(trx, entrada.estacionId),
      ),
    async (trx, { linea, ramal }, motivo) => {
      const { estacionId, enFecha, vigenteDesde: desdeUnDia } = entrada;
      const { actor } = contextoDe(usuario);
      const hoy = hoyEnArgentina(deps);
      const pedido = validarCaso({ caso: "mal-cargado", enFecha, vigenteDesde: desdeUnDia });
      const nuevo = normalizarKm(entrada.km, "km");
      // Los mismos candados que las demás correcciones de una estación y que su baja.
      await candadoDeImportacion(linea).execute(trx);
      await candadoDelElemento("estacion", estacionId).execute(trx);
      await exigirQueValga(trx, "estacion", estacionId);
      const enElTiempo = (await kmsDeLaEstacion(trx, estacionId)).map((k) => ({ ...k, valor: String(k.km) }));
      const { vigenteDesde: dia } = tramoPedido(pedido, enElTiempo, "La estación");

      const { kmAnterior, km, vigenteDesde, vigenteHasta } = await corregirKmMalCargado(
        trx,
        { estacion: estacionId, km: nuevo, dia, motivo, actor },
        { exigirSinActa, auditar: auditar<TablasDeEscritura> },
      );
      // Lo demás se mira con el km ya corregido: si algo no cumple, se deshace todo.
      const dias = { vigenteDesde, vigenteHasta };
      await exigirNumeracionDelDato(trx, ramal, entrada, { ...pedido, rige: dias }, hoy);
      const limites = (await limitesDelRamal(trx, ramal)).filter(
        (l) => vigenteHasta === null || l.vigenteDesde < vigenteHasta,
      );
      exigirMismoLadoDelLimite(limites, { ramal, kmAnterior, km, vigenteDesde });
      const atributos = await atributosEnElTiempo(trx, estacionId);
      exigirKmCorregidoEntreLosLimites(atributos ?? [], await kmsDeLaEstacion(trx, estacionId), vigenteDesde);

      const cambio = validarCambio({ vigenteDesde, fundamento: motivo }, { autor: actor, hoy });
      await insertarCambio(trx, `estacion/${estacionId}`, "km-mal-cargado-de-estacion", cambio);
      const datos: DatosDeEstacionCorregidos = {
        ...{ estacionId, linea, ramal, caso: "mal-cargado" },
        corregidos: [{ campo: "km", anterior: kmAnterior, valor: km, ...dias }],
      };
      // Sin el motivo, que es un texto libre (Ley 25.326): queda en la versión marcada, en el cambio y en la auditoría.
      await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.datosDeEstacionCorregidos, datos });
      return { estacionId, linea, ramal, kmAnterior, km, ...dias, motivo };
    },
  );
