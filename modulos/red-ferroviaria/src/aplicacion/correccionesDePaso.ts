// Corrección del km, los datos del anexo y la condición legal de un paso a nivel por HTTP (T1-419; REQ-RED-013,
// REQ-RED-014 y REQ-RED-033; contrato 5.4.2). Sigue a `correcciones.ts`: el concesionario, con su alcance, con motivo y
// sin cambiar la extensión de la concesión.
//
// El tipo y la condición legal deciden si el paso se expone a la multa del anexo IV 5.3.3. Vale también después del
// Acta de TdP: el inventario congelado guarda su propia copia de la red y no cambia (REQ-RED-022).
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { conflicto } from "@crm/nucleo";
import { type DatosDePasoANivelCorregidos, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import { exigirMismoLadoDelLimite } from "../dominio/cargaInicial.ts";
import { type CondicionCorregible, validarPedidoDeCondicion } from "../dominio/condicionLegal.ts";
import {
  type CampoCorregido,
  decidirCorreccion,
  iniciosQueReemplaza,
  type PedidoDeCaso,
  type PedidoDeCorreccion,
  seSuperponen,
  validarPedidoDeCorreccion,
} from "../dominio/datosDePaso.ts";
import { claveDePaso, pasoANivelInvalido } from "../dominio/pasosANivel.ts";
import { type FechaCivil, validarCambio } from "../dominio/vigencia.ts";
import { versionesDeAutoridadVial } from "./autoridadVial.ts";
import { insertarCambio } from "./capas.ts";
import { candadoDeImportacion } from "./cargaInicial.ts";
import { aplicarCondicionLegal, pasoParaCambiar, recursoDePaso } from "./condicionLegal.ts";
import { corregir, hoyEnArgentina, type TrxDeCorreccion, ubicarPaso } from "./correcciones.ts";
import { limitesDelRamal } from "./cruces.ts";
import { contextoDe, type DependenciasDeEscritura, type TablasDeEscritura } from "./escrituraDelUsuario.ts";
import { datosDelPasoEnElTiempo, pasosANivelALaFecha } from "./pasosANivel.ts";

export type EntradaDeDatosDePaso = PedidoDeCorreccion & { pasoANivelId: string; motivo: string };

/** Técnico 27.10.4: la autoridad vial es de la calzada; un paso no puede ser peatonal en los días en que tiene una. */
async function rechazarPeatonalConAutoridadVial(trx: TrxDeCorreccion, id: string, tipo: CampoCorregido) {
  const autoridad = (await versionesDeAutoridadVial(trx, { pasoANivelId: id })).find((a) => seSuperponen(a, tipo));
  if (!autoridad) return;
  const mensaje = `El paso a nivel ${id} tiene autoridad vial (${autoridad.nombre}) en esos días: no puede ser peatonal`;
  throw pasoANivelInvalido([{ campo: "tipo", mensaje }]);
}

/** Ramal, km y denominación identifican a un paso (REQ-RED-004): la corrección no lo deja igual a otro (409). */
async function rechazarSiQuedaRepetido(trx: TrxDeCorreccion, id: string, ramal: string, fechas: Set<FechaCivil>) {
  for (const fecha of fechas) {
    const pasos = await pasosANivelALaFecha(trx, { fecha, ramal });
    const corregido = pasos.find((p) => p.pasoANivelId === id);
    if (!corregido) continue;
    const clave = claveDePaso(corregido);
    const otro = pasos.find((p) => p !== corregido && claveDePaso(p) === clave);
    if (otro) throw conflicto(`El ${fecha} el paso a nivel ${otro.pasoANivelId} ya está en ese km con ese nombre`);
  }
}

/**
 * Corrige el km, la denominación, la provincia, el tipo o el carácter de un PaN, del anexo o completados a mano. Agrega
 * una corrección por dato (y una más por cada inicio que dejó un cambio deshecho) y no toca lo cargado, así reimportar
 * el listado reconoce la misma fila (REQ-RED-004). Rechaza lo que dice `decidirCorreccion`, un km al otro lado de un
 * límite de la concesión (`cambio-de-extension`, 422), el tipo «peatonal» con autoridad vial (422), un PaN dado de baja
 * (422) y el que queda igual a otro (409).
 */
export const corregirDatosDePaso = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeDatosDePaso,
): Promise<DatosDePasoANivelCorregidos> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) => ubicarPaso(trx, entrada.pasoANivelId),
    async (trx, { linea, ramal }, motivo) => {
      const pedida = validarPedidoDeCorreccion(entrada);
      const { pasoANivelId } = entrada;
      const { actor } = contextoDe(usuario);
      const hoy = hoyEnArgentina(deps);
      // El de las importaciones, que buscan el paso por su km y su nombre, y el del paso: dos correcciones se ordenan y
      // la segunda ve lo que dejó la primera.
      await candadoDeImportacion(linea).execute(trx);
      await pasoParaCambiar(trx, pasoANivelId, { vivo: true });
      const enElTiempo = await datosDelPasoEnElTiempo(trx, pasoANivelId);
      const corregidos = decidirCorreccion(pedida, enElTiempo);

      for (const c of corregidos) {
        if (c.campo === "km") {
          const [kmAnterior, km] = [Number(c.anterior), Number(c.valor)];
          exigirMismoLadoDelLimite(await limitesDelRamal(trx, ramal), {
            ramal,
            kmAnterior,
            km,
            vigenteDesde: c.vigenteDesde,
          });
        }
        if (c.valor === "peatonal" && c.campo === "tipo") await rechazarPeatonalConAutoridadVial(trx, pasoANivelId, c);
        for (const vigenteDesde of iniciosQueReemplaza(c.vigenteDesde, enElTiempo[c.campo])) {
          const cambio = validarCambio({ vigenteDesde, fundamento: motivo }, { autor: actor, hoy });
          const cambioId = await insertarCambio(trx, recursoDePaso(pasoANivelId), "datos-de-paso-a-nivel", cambio);
          await sql`
            insert into red_ferroviaria.correcciones_de_pasos_a_nivel (paso_a_nivel_id, campo, caso, anterior, valor,
                   vigente_desde, cambio_id)
            values (${pasoANivelId}::bigint, ${c.campo}, ${pedida.caso}, ${c.anterior}, ${c.valor},
                    ${vigenteDesde}::date, ${cambioId}::bigint)`.execute(trx);
        }
      }
      const queIdentifican = corregidos.filter((c) => c.campo === "km" || c.campo === "denominacion");
      if (queIdentifican.length > 0) {
        const fechas = new Set([...queIdentifican.map((c) => c.vigenteDesde), hoy]);
        await rechazarSiQuedaRepetido(trx, pasoANivelId, ramal, fechas);
      }

      const datos: DatosDePasoANivelCorregidos = {
        pasoANivelId,
        linea,
        ramal,
        caso: pedida.caso,
        corregidos: corregidos.map((c) =>
          c.campo === "km" ? { ...c, anterior: Number(c.anterior), valor: Number(c.valor) } : c,
        ),
        motivo,
      };
      await auditar<TablasDeEscritura>(trx, {
        actor,
        accion: "corregir-datos-de-paso-a-nivel",
        recurso: `red-ferroviaria.${recursoDePaso(pasoANivelId)}`,
        antes: Object.fromEntries(datos.corregidos.map((c) => [c.campo, c.anterior])),
        despues: datos,
      });
      await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.datosDePasoANivelCorregidos, datos });
      return datos;
    },
  );

export type EntradaDeCondicionLegal = Omit<PedidoDeCaso, "caso"> & {
  pasoANivelId: string;
  /** Sin él, «cambio». */
  caso?: PedidoDeCaso["caso"];
  condicion: CondicionCorregible;
  antecedente?: string | null;
  motivo: string;
};

export type CondicionLegalCorregida = {
  pasoANivelId: string;
  /** El id del cambio que la respalda. */
  versionId: string;
  condicion: CondicionCorregible;
  antecedente: string | null;
  vigenteDesde: FechaCivil;
  /** El día en que empieza lo siguiente, si ya había algo; `null` si es lo último. */
  vigenteHasta: FechaCivil | null;
};

/**
 * Registra o corrige la condición legal de un PaN (REQ-RED-014), con los mismos dos casos que sus datos. Con
 * «mal-cargado» vale desde el principio de la equivocada y puede volver a «sin dato». Si ese día ya decía eso, 409.
 */
export const corregirCondicionLegalDePaso = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeCondicionLegal,
): Promise<CondicionLegalCorregida> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) => ubicarPaso(trx, entrada.pasoANivelId),
    async (trx, _donde, fundamento) => {
      const { pasoANivelId } = entrada;
      const pedida = validarPedidoDeCondicion(entrada);
      const hoy = hoyEnArgentina(deps);
      const aplicada = await aplicarCondicionLegal(trx, pasoANivelId, pedida, { fundamento }, contextoDe(usuario), hoy);
      if (!aplicada) throw conflicto(`El paso a nivel ${pasoANivelId} ya tiene esa condición legal en esa fecha`);
      const { versionId, nueva, vigenteDesde, vigenteHasta } = aplicada;
      return {
        pasoANivelId,
        versionId,
        condicion: nueva?.condicion ?? "sin-dato",
        antecedente: nueva?.antecedente ?? null,
        vigenteDesde,
        vigenteHasta,
      };
    },
  );
