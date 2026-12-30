// Corrección del tipo, los límites de patio, la posición y el km de una estación por HTTP (T1-420; REQ-RED-012 y
// REQ-RED-033). Sigue a `correccionesDeObra.ts`: el concesionario, con su alcance, con motivo, con los mismos candados y sin
// tocar lo cargado. Vale también después del Acta de TdP (REQ-RED-022; contrato 5.4.2). El inventario congelado no lleva las
// estaciones (`TIPOS_DE_ELEMENTO`): lo que decían ese día se reconstruye con lo cargado, las correcciones y la auditoría.
import { auditar } from "@crm/auditoria";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { type DatosDeEstacionCorregidos, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import {
  atributosEnTexto,
  decidirAtributos,
  decidirPosicion,
  esElKmDeEseDia,
  exigirFechaParaElKm,
  exigirPatioDelMismoLado,
  exigirQueSeaUnCambio,
  type PedidoDeDatosDeEstacion,
  primerDiaDeLosDos,
  sinNadaQueCorregir,
  validarPedidoDeEstacion,
} from "../dominio/datosDeEstacion.ts";
import { iniciosQueReemplaza, type TramoDeValor, tramoPedido } from "../dominio/datosDePaso.ts";
import { puntoInvalido } from "../dominio/puntos.ts";
import { type FechaCivil, rigeEn, validarCambio } from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { candadoDeImportacion } from "./cargaInicial.ts";
import { bloquearKmDeEstacion, corregir, hoyEnArgentina, moverKmDeEstacion, ubicarEstacion } from "./correcciones.ts";
import { limitesDelRamal } from "./cruces.ts";
import { candadoDelElemento } from "./dadosDeBaja.ts";
import {
  atributosEnElTiempo,
  exigirPatioConSuKm,
  insertarCorreccionDeAtributos,
  insertarCorreccionDePosicion,
  kmsDeLaEstacion,
  posicionEnElTiempo,
} from "./datosDeEstacion.ts";
import {
  contextoDe,
  type DependenciasDeEscritura,
  type TablasDeEscritura,
  ubicarSinDelatar,
} from "./escrituraDelUsuario.ts";
import { type ConNumeracion, exigirNumeracionDelDato } from "./numeracionLeida.ts";
import { tramosDelRamal } from "./tramos.ts";

export type EntradaDeDatosDeEstacion = PedidoDeDatosDeEstacion & ConNumeracion & { estacionId: string; motivo: string };

const sinAtributos = () => {
  const mensaje = "La estación no tiene el tipo cargado en este módulo: no hay qué corregir";
  return puntoInvalido([{ campo: "estacionId", mensaje }]);
};

/**
 * Corrige lo que se pide, todo o nada. El tipo, los límites y la posición tienen los dos casos; el km, que es de
 * `plataforma/red`, solo «cambio». Rechaza una estación dada de baja (422), lo que ya dice eso (409), un km que pasa al
 * otro lado de un límite de la concesión o un patio que ocupa más de ese lado (`cambio-de-extension`, 422), los km
 * leídos con otras progresivas (`numeracion-concurrente`, 409) y un patio con su km fuera de sus límites algún día
 * (`punto-invalido`, 422; reglamento operativo art. 14).
 */
export const corregirDatosDeEstacion = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeDatosDeEstacion,
): Promise<DatosDeEstacionCorregidos & { motivo: string }> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) =>
      ubicarSinDelatar(usuario, deps.empresaConcesionaria, `la estación ${entrada.estacionId}`, () =>
        ubicarEstacion(trx, entrada.estacionId),
      ),
    async (trx, { linea, ramal }, motivo) => {
      const { estacionId } = entrada;
      const { actor } = contextoDe(usuario);
      const hoy = hoyEnArgentina(deps);
      // El de las importaciones, porque el anexo 2 mira qué estaciones tienen posición, y el de la estación, que toma su baja.
      await candadoDeImportacion(linea).execute(trx);
      await candadoDelElemento("estacion", estacionId).execute(trx);
      const kmVigente = await bloquearKmDeEstacion(trx, estacionId);
      const kms = await kmsDeLaEstacion(trx, estacionId);
      const atributos = await atributosEnElTiempo(trx, estacionId);
      const { primerDia } = kmVigente;
      const pedida = validarPedidoDeEstacion(entrada, (km, fecha) => ({
        dia: primerDiaDeLosDos(atributos ?? [], primerDia, km) as FechaCivil,
        hoy,
        yaRige: esElKmDeEseDia(kms, fecha, km),
      }));
      const tocaAtributos = pedida.tipo !== undefined || pedida.limitesDePatio !== undefined;
      if (tocaAtributos && !atributos) throw sinAtributos();
      exigirFechaParaElKm(pedida, atributos ?? [], kms, { primerDia, hoy });

      if (pedida.km !== undefined || pedida.limitesDePatio) {
        // Con «cambio», la del día en que cambió; mal cargado, la de los días en que rige lo que se corrige.
        const rige = atributos
          ? tramoPedido(pedida, atributos, "La estación")
          : { vigenteDesde: hoy, vigenteHasta: null };
        await exigirNumeracionDelDato(trx, ramal, entrada, { ...pedida, rige }, hoy);
      }

      const corregidos: DatosDeEstacionCorregidos["corregidos"] = [];
      /** Agrega la corrección en cada inicio que hay que reemplazar, con su cambio. */
      const agregar = async (
        desde: FechaCivil,
        enElTiempo: readonly TramoDeValor[],
        insertar: (respaldo: { caso: string; vigenteDesde: FechaCivil; cambioId: string }) => Promise<void>,
      ) => {
        for (const vigenteDesde of iniciosQueReemplaza(desde, enElTiempo)) {
          const cambio = validarCambio({ vigenteDesde, fundamento: motivo }, { autor: actor, hoy });
          const cambioId = await insertarCambio(trx, `estacion/${estacionId}`, "datos-de-estacion", cambio);
          await insertar({ caso: pedida.caso, vigenteDesde, cambioId });
        }
      };

      const nuevos = tocaAtributos && atributos ? decidirAtributos(pedida, atributos) : null;
      if (nuevos && atributos) {
        const { anterior, valor, vigenteDesde, vigenteHasta } = nuevos;
        const suKm = (kms.find((k) => rigeEn(k, vigenteDesde)) ?? kmVigente).km;
        const antes = anterior.limitesDePatio ?? { kmInicio: suKm, kmFin: suKm };
        const limites = await limitesDelRamal(trx, ramal);
        exigirPatioDelMismoLado(limites, ramal, antes, nuevos, await tramosDelRamal(trx, ramal));
        await agregar(vigenteDesde, atributos, (r) => insertarCorreccionDeAtributos(trx, estacionId, nuevos, r));
        const dias = { vigenteDesde, vigenteHasta };
        if (anterior.tipo !== valor.tipo) {
          corregidos.push({ campo: "tipo", anterior: anterior.tipo, valor: valor.tipo, ...dias });
        }
        const [antesDecia, dice] = [anterior, valor].map((a) => atributosEnTexto({ ...a, tipo: "patio" }));
        if (antesDecia !== dice) {
          const limites = { anterior: anterior.limitesDePatio, valor: valor.limitesDePatio };
          corregidos.push({ campo: "limitesDePatio", ...limites, ...dias });
        }
      }

      if (pedida.posicion !== undefined) {
        const enElTiempo = await posicionEnElTiempo(trx, estacionId);
        const nueva = decidirPosicion({ ...pedida, posicion: pedida.posicion }, enElTiempo);
        if (nueva) {
          await agregar(nueva.vigenteDesde, enElTiempo, (r) => insertarCorreccionDePosicion(trx, estacionId, nueva, r));
          const { anterior, valor, vigenteDesde, vigenteHasta } = nueva;
          const enGrados = valor && { latitud: valor.latitud, longitud: valor.longitud };
          corregidos.push({ campo: "posicion", anterior, valor: enGrados, vigenteDesde, vigenteHasta });
        }
      }

      const [kmNuevo, desde] = [pedida.km, pedida.fecha];
      if (kmNuevo !== undefined && desde !== null) {
        const eseDia = kms.find((k) => rigeEn(k, desde));
        if (eseDia?.km !== kmNuevo) {
          const donde = { estacionId, linea, ramal, kmAnterior: kmVigente.km, km: kmNuevo, vigenteDesde: desde };
          await moverKmDeEstacion(trx, donde, { motivo, actor, hoy, motivoEnElEvento: false });
          const dias = { vigenteDesde: desde, vigenteHasta: null };
          corregidos.push({ campo: "km", anterior: kmVigente.km, valor: kmNuevo, ...dias });
        }
      }
      if (corregidos.length === 0) throw sinNadaQueCorregir();
      const desdeCuando = corregidos.map((c) => c.vigenteDesde).sort()[0] as FechaCivil;
      await exigirPatioConSuKm(trx, estacionId, desdeCuando, { primerDia, hoy, km: pedida.km });
      if (nuevos && atributos) exigirQueSeaUnCambio(pedida, atributos, kms);

      const datos: DatosDeEstacionCorregidos = { estacionId, linea, ramal, caso: pedida.caso, corregidos };
      await auditar<TablasDeEscritura>(trx, {
        actor,
        accion: "corregir-datos-de-estacion",
        recurso: `red.estacion/${estacionId}`,
        antes: Object.fromEntries(corregidos.map((c) => [c.campo, c.anterior])),
        despues: { ...datos, motivo },
      });
      // Sin el motivo, que es un texto libre (Ley 25.326): queda en el cambio y en la auditoría.
      await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.datosDeEstacionCorregidos, datos });
      return { ...datos, motivo };
    },
  );
