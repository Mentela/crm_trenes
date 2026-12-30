// Corrección del km y de los datos del anexo de una obra de arte por HTTP (T1-482; REQ-RED-017, REQ-RED-018 y
// REQ-RED-033). Sigue a `correccionesDePaso.ts`: el concesionario, con su alcance, con motivo y sin cambiar la extensión
// de la concesión; con los mismos candados y sin tocar lo cargado.
//
// El km y el estado de una OdA deciden qué se le puede reclamar al concesionario (contrato 9.6.7). Vale también después
// del Acta de TdP: el inventario congelado guarda su propia copia y no cambia (REQ-RED-022).
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { conflicto, noEncontrado } from "@crm/nucleo";
import { type DatosDeObraDeArteCorregidos, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import { exigirMismoLadoDelLimite } from "../dominio/cargaInicial.ts";
import {
  type CampoDeObraCorregido,
  calificacionDelEstadoCorregido,
  decidirCorreccionDeObra,
  type PedidoDeDatosDeObra,
  validarPedidoDeDatosDeObra,
} from "../dominio/datosDeObraDeArte.ts";
import { iniciosQueReemplaza, tramoPedido } from "../dominio/datosDePaso.ts";
import { claveDeObra } from "../dominio/obrasDeArte.ts";
import { type FechaCivil, validarCambio } from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { candadoDeImportacion } from "./cargaInicial.ts";
import { corregir, hoyEnArgentina, type TrxDeCorreccion } from "./correcciones.ts";
import { limitesDelRamal } from "./cruces.ts";
import { noDadoDeBaja } from "./dadosDeBaja.ts";
import { contextoDe, type DependenciasDeEscritura, type TablasDeEscritura } from "./escrituraDelUsuario.ts";
import { type ConNumeracion, exigirNumeracionDelDato } from "./numeracionLeida.ts";
import { candadoDeObra, datosDeLaObraEnElTiempo, insertarCalificacion, obrasDeArteALaFecha } from "./obrasDeArte.ts";
import { primerRepetido } from "./repetidos.ts";

export type EntradaDeDatosDeObra = PedidoDeDatosDeObra & ConNumeracion & { obraDeArteId: string; motivo: string };

async function ubicarObra(trx: TrxDeCorreccion, id: string): Promise<{ linea: string; ramal: string }> {
  const { rows } = await sql<{ linea: string; ramal: string }>`
    select linea, ramal from red_ferroviaria.obras_de_arte
     where id = ${id}::bigint and ${noDadoDeBaja("obra-de-arte", sql`${id}::bigint`)}`.execute(trx);
  if (!rows[0]) throw noEncontrado("Obra de arte", id);
  return rows[0];
}

/** El inicio de cada OdA del ramal y el de cada corrección de su km o de su tipo: los días de `primerRepetido`. */
async function diasQueIdentifican(trx: TrxDeCorreccion, ramal: string): Promise<FechaCivil[]> {
  const { rows } = await sql<{ dia: FechaCivil }>`
    select o.vigente_desde::text as dia from red_ferroviaria.obras_de_arte o
     where o.ramal = ${ramal} and ${noDadoDeBaja("obra-de-arte", sql`o.id`)}
    union
    select c.vigente_desde::text from red_ferroviaria.correcciones_de_obras_de_arte c
      join red_ferroviaria.obras_de_arte o on o.id = c.obra_de_arte_id
     where o.ramal = ${ramal} and c.campo in ('km', 'tipo') and ${noDadoDeBaja("obra-de-arte", sql`o.id`)}
     order by dia`.execute(trx);
  return rows.map((f) => f.dia);
}

/**
 * Ramal, km y tipo identifican a una OdA (REQ-RED-004): la corrección, ya guardada, no la deja igual a otra ningún día de
 * los que corrige (409). Si el del acta cayera ahí, se congelarían las dos.
 */
async function rechazarSiQuedaRepetida(
  trx: TrxDeCorreccion,
  id: string,
  ramal: string,
  corregidos: readonly CampoDeObraCorregido[],
) {
  const repetida = await primerRepetido(corregidos, await diasQueIdentifican(trx, ramal), {
    leer: (fecha) => obrasDeArteALaFecha(trx, { fecha, ramal }),
    esElPropio: (o) => o.obraDeArteId === id,
    clave: claveDeObra,
  });
  if (!repetida) return;
  const { desde, otro } = repetida;
  throw conflicto(`El ${desde} la obra de arte ${otro.obraDeArteId} ya está en ese km con ese tipo`);
}

/**
 * La calificación del inventario inicial se lee del estado general corregido (`leerCalificaciones`). Si el anexo no la
 * traía, no hay fila de la que leerla: se agrega (REQ-RED-018).
 */
async function agregarCalificacionInicial(
  trx: TrxDeCorreccion,
  obraDeArteId: string,
  { valor, vigenteDesde: fecha }: CampoDeObraCorregido,
  actor: string,
) {
  const inicial = calificacionDelEstadoCorregido(valor);
  if (!inicial) return;
  const { rows } = await sql`
    select 1 from red_ferroviaria.calificaciones_de_obras_de_arte
     where obra_de_arte_id = ${obraDeArteId}::bigint and origen = 'inventario-inicial'`.execute(trx);
  if (rows.length > 0) return;
  await insertarCalificacion(trx, obraDeArteId, {
    ...inicial,
    fecha,
    origen: "inventario-inicial",
    inspector: null,
    observaciones: "Del estado general del anexo, corregido",
    actor,
  });
}

const EN_NUMERO: ReadonlySet<string> = new Set(["km", "longitud", "luz"]);
const comoSePublica = (campo: string, valor: string | null) =>
  valor !== null && EN_NUMERO.has(campo) ? Number(valor) : valor;

/**
 * Corrige el km o los datos del anexo de una OdA. Agrega una corrección por dato (y una más por cada inicio que dejó un
 * cambio deshecho) y no toca lo cargado, así reimportar el listado reconoce la misma fila (REQ-RED-004). Rechaza lo que
 * dice `decidirCorreccionDeObra`, un km al otro lado de un límite de la concesión (`cambio-de-extension`, 422) y la que
 * queda igual a otra (409). La calificación de una inspección no cambia: la cambia otra inspección (técnico 27.9.1).
 */
export const corregirDatosDeObraDeArte = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeDatosDeObra,
): Promise<DatosDeObraDeArteCorregidos> =>
  corregir(
    deps,
    usuario,
    entrada,
    (trx) => ubicarObra(trx, entrada.obraDeArteId),
    async (trx, { linea, ramal }, motivo) => {
      const pedida = validarPedidoDeDatosDeObra(entrada);
      const { obraDeArteId } = entrada;
      const recurso = `obra-de-arte/${obraDeArteId}`;
      const { actor } = contextoDe(usuario);
      const hoy = hoyEnArgentina(deps);
      // El de las importaciones, que buscan la OdA por su km y su tipo, y el de la OdA: dos correcciones se ordenan y la
      // segunda ve lo que dejó la primera.
      await candadoDeImportacion(linea).execute(trx);
      await candadoDeObra(obraDeArteId).execute(trx);
      const enElTiempo = await datosDeLaObraEnElTiempo(trx, obraDeArteId);
      if (entrada.km !== undefined) {
        await exigirNumeracionDelDato(
          trx,
          ramal,
          entrada,
          { ...pedida, rige: tramoPedido(pedida, enElTiempo.km, "La obra de arte") },
          hoy,
        );
      }
      const corregidos = decidirCorreccionDeObra(pedida, enElTiempo);

      for (const c of corregidos) {
        const { campo, vigenteDesde } = c;
        if (campo === "km") {
          const [kmAnterior, km] = [Number(c.anterior), Number(c.valor)];
          exigirMismoLadoDelLimite(await limitesDelRamal(trx, ramal), { ramal, kmAnterior, km, vigenteDesde });
        }
        for (const inicio of iniciosQueReemplaza(vigenteDesde, enElTiempo[campo])) {
          const cambio = validarCambio({ vigenteDesde: inicio, fundamento: motivo }, { autor: actor, hoy });
          const cambioId = await insertarCambio(trx, recurso, "datos-de-obra-de-arte", cambio);
          await sql`
            insert into red_ferroviaria.correcciones_de_obras_de_arte (obra_de_arte_id, campo, caso, anterior, valor,
                   vigente_desde, cambio_id)
            values (${obraDeArteId}::bigint, ${campo}, ${pedida.caso}, ${c.anterior}, ${c.valor},
                    ${inicio}::date, ${cambioId}::bigint)`.execute(trx);
        }
        // Solo el estado que vale desde el principio es el del inventario inicial.
        if (campo === "estado.general" && vigenteDesde === enElTiempo[campo][0]?.vigenteDesde) {
          await agregarCalificacionInicial(trx, obraDeArteId, c, actor);
        }
      }
      const queIdentifican = corregidos.filter((c) => c.campo === "km" || c.campo === "tipo");
      if (queIdentifican.length > 0) await rechazarSiQuedaRepetida(trx, obraDeArteId, ramal, queIdentifican);

      const datos: DatosDeObraDeArteCorregidos = {
        obraDeArteId,
        linea,
        ramal,
        caso: pedida.caso,
        corregidos: corregidos.map((c) => ({
          ...c,
          anterior: comoSePublica(c.campo, c.anterior),
          valor: comoSePublica(c.campo, c.valor),
        })),
        motivo,
      };
      await auditar<TablasDeEscritura>(trx, {
        actor,
        accion: "corregir-datos-de-obra-de-arte",
        recurso: `red-ferroviaria.${recurso}`,
        antes: Object.fromEntries(datos.corregidos.map((c) => [c.campo, c.anterior])),
        despues: datos,
      });
      await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.datosDeObraDeArteCorregidos, datos });
      return datos;
    },
  );
