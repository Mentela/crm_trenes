// Baja por HTTP de un límite de la concesión que se cargó mal (T1-433; REQ-RED-007 y REQ-RED-033; circular 5, C62): el
// concesionario, con alcance sobre el ramal, con motivo y hasta el Acta de TdP de la línea. Después es un cambio de
// extensión, con el acto del Concedente y otra persona (contrato 5.4.2 y 6.2.1; T1-382).
//
// El límite no se borra: queda marcado con el cambio que lo dio de baja y no cuenta a ninguna fecha
// (`0026-baja-de-limites-mal-cargados.sql`). El alcance de una estación y de una obra de arte se calcula al leer, así que
// cambia solo; una fila del listado que estaba afuera no tiene tramo, y acá se le da de alta. Todo en una transacción, con
// los mismos candados que la carga inicial.
import { auditar } from "@crm/auditoria";
import { sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { noEncontrado } from "@crm/nucleo";
import { type Conexion, type DatosLimiteDadoDeBaja, EVENTOS_DE_RED_FERROVIARIA } from "../contratos.ts";
import {
  exigirIncorporacionPedida,
  exigirTramosDeEsteLado,
  type FilaFueraDeLaConcesion,
  filasQueEntran,
  filasQueSiguenSinTramo,
  limiteYaDadoDeBaja,
} from "../dominio/bajaDeLimite.ts";
import { exigirVigenciaHastaHoy } from "../dominio/cargaInicial.ts";
import { normalizarKm } from "../dominio/km.ts";
import type { DatosDeLimite } from "../dominio/limites.ts";
import { formatearKm, type LimiteParaLaCarga } from "../dominio/listadoDeRamales.ts";
import { type FechaCivil, fechaCivilEnArgentina, validarCambio } from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { cargar, ubicarRamal } from "./cargaInicial.ts";
import { type DependenciasDeEscritura, exigirMotivo, type TablasDeEscritura } from "./escrituraDelUsuario.ts";
import { type FilaDelListado, filasDelRamal } from "./filasDelListado.ts";
import { limitesEnElPunto, registrarLimite } from "./limites.ts";
import { limitesVigentes, registrarTramoDelListado } from "./listados.ts";
import { obrasDeArteALaFecha } from "./obrasDeArte.ts";
import { puntosALaFecha } from "./puntos.ts";
import { tramosDelRamal } from "./tramos.ts";

/** El límite se nombra como se cargó: ramal, km y desde cuándo regía. */
export type EntradaDeBajaDeLimite = {
  ramal: string;
  km: number;
  vigenteDesde: FechaCivil;
  /** El límite correcto del mismo ramal, si el error es el km o algún dato. */
  enSuLugar?: Omit<DatosDeLimite, "ramal"> & {
    /** Si en ese otro km se había dado de baja uno: cargarlo otra vez se pide a propósito. */
    volverACargar?: boolean;
  };
  /** Que entren a la concesión los tramos que ese límite dejaba afuera, menos los que se superponen. */
  incorporarTramos?: boolean;
  motivo: string;
};

type Alcances = Map<string, DatosLimiteDadoDeBaja["cambiosDeAlcance"][number]>;

/** El alcance de cada estación y de cada obra de arte del ramal a una fecha. */
async function alcancesDelRamal(conexion: Conexion, consulta: { fecha: FechaCivil; ramal: string }): Promise<Alcances> {
  const puntos = await puntosALaFecha(conexion, consulta);
  const obras = await obrasDeArteALaFecha(conexion, consulta);
  return new Map(
    [
      ...puntos.map((p) => ({
        tipo: "estacion" as const,
        id: p.estacionId,
        km: p.km,
        alcance: p.alcance ?? "concesion",
      })),
      ...obras.map((o) => ({ tipo: "obra-de-arte" as const, id: o.obraDeArteId, km: o.km, alcance: o.alcance })),
    ].map((a) => [`${a.tipo}/${a.id}`, a]),
  );
}

type FilaDelRamal = FilaFueraDeLaConcesion & { linea: string };

const comoVale = ({ vigente: { ramal, kmDesde, kmHasta, situacion }, ...f }: FilaDelListado): FilaDelRamal => ({
  filaId: f.filaId,
  linea: f.linea,
  ...{ ramal, kmDesde, kmHasta, situacion },
  origen: f.origen,
  vigenteDesde: f.vigenteDesde,
});

/**
 * Las filas del listado de ramales que están fuera de la concesión y sobre las que nadie decidió todavía, como valen hoy:
 * ni otra baja de un límite ni quien le dio o le quitó su tramo a propósito (T1-497).
 */
const sinDecidir = (f: FilaDelListado) =>
  f.alcance === "fuera-de-la-concesion" && !f.decidida && !f.tramoDadoDeBaja && f.tramoId === null;

/**
 * Da de baja un límite mal cargado y, en la misma transacción, carga el correcto si viene en `enSuLugar` y da de alta los
 * tramos que quedan dentro de la concesión. Rechaza un límite que no está (404) o ya dado de baja (409), el que haría
 * entrar tramos sin pedirlo (`tramos-que-entran`, 409, con los que entran y los que no), un límite nuevo donde se había dado
 * de baja otro sin `volverACargar` (`limite-dado-de-baja`, 409), la fila que cruzaría otro límite
 * (`fila-cruza-limite`, 409), el límite nuevo que deja tramos de la concesión más allá (`tramos-mas-alla-del-limite`, 409)
 * y todo si la línea ya tiene su Acta de TdP (`carga-inicial-cerrada`, 409).
 */
export const darDeBajaLimite = (
  deps: DependenciasDeEscritura,
  usuario: Usuario,
  entrada: EntradaDeBajaDeLimite,
): Promise<DatosLimiteDadoDeBaja> =>
  cargar(
    deps,
    usuario,
    entrada,
    (trx) => ubicarRamal(trx, entrada.ramal),
    async (trx, contexto, reloj) => {
      const motivo = exigirMotivo(entrada.motivo);
      const hoy = fechaCivilEnArgentina(reloj.ahora());
      const { ramal, vigenteDesde } = entrada;
      const km = normalizarKm(entrada.km, "km");
      const enElPunto = await limitesEnElPunto(trx, { ramal, km });
      const deEseDia = enElPunto.filter((l) => l.limite.vigenteDesde === vigenteDesde);
      const limite = deEseDia.find((l) => !l.dadoDeBaja)?.limite;
      if (!limite) {
        if (deEseDia.length > 0) throw limiteYaDadoDeBaja(km);
        const otros = enElPunto.filter((l) => !l.dadoDeBaja).map((l) => l.limite.vigenteDesde);
        throw noEncontrado(
          "Límite de la concesión",
          `${ramal}, km ${formatearKm(km)}, desde el ${vigenteDesde}` +
            (otros.length > 0 ? ` (en ese km rige desde el ${otros.join(" y el ")})` : ""),
        );
      }

      const antes = await alcancesDelRamal(trx, { fecha: hoy, ramal });
      const recurso = `limite/${limite.limiteId}`;
      // Mal cargado: no vale desde su propio principio (REQ-RED-033).
      const cambio = validarCambio({ vigenteDesde, fundamento: motivo }, { autor: contexto.actor, hoy });
      const cambioId = await insertarCambio(trx, recurso, "baja-de-limite", cambio);
      await sql`update red_ferroviaria.limites set baja_cambio_id = ${cambioId}::bigint
                 where id = ${limite.limiteId}::bigint`.execute(trx);

      let enSuLugar: DatosLimiteDadoDeBaja["enSuLugar"] = null;
      if (entrada.enSuLugar) {
        const { volverACargar, ...correcto } = entrada.enSuLugar;
        exigirVigenciaHastaHoy(correcto.vigenteDesde, hoy, { campo: "enSuLugar/vigenteDesde", que: "Un límite" });
        enSuLugar = await registrarLimite(trx, { ...correcto, ramal }, contexto, {
          volverACargar: volverACargar === true,
          reemplaza: limite.limiteId,
        });
      }
      const tramos = await tramosDelRamal(trx, ramal);
      if (enSuLugar) exigirTramosDeEsteLado(tramos, limite, enSuLugar);

      const sinTramo = (await filasDelRamal(trx, ramal)).filter((f) => f.tramoId === null);
      const filas = sinTramo.filter(sinDecidir).map(comoVale);
      const limites = new Map<FechaCivil, LimiteParaLaCarga[]>();
      for (const fecha of new Set(sinTramo.map((f) => f.vigenteDesde)))
        limites.set(fecha, await limitesVigentes(trx, fecha));
      const limitesDesde = (fecha: FechaCivil) => limites.get(fecha) ?? [];
      const decision = filasQueEntran(filas, limitesDesde, tramos);
      exigirIncorporacionPedida(decision, entrada.incorporarTramos === true);
      const anotar = (filaId: string, tramoId: string | null, superpuestaCon: string | null) =>
        sql`
        insert into red_ferroviaria.incorporaciones_del_listado (fila_id, tramo_id, superpuesta_con, cambio_id)
        values (${filaId}::bigint, ${tramoId}::bigint, ${superpuestaCon}::bigint, ${cambioId}::bigint)`.execute(trx);
      const tramoDeLaFila = new Map<string, string>();
      const tramosIncorporados: DatosLimiteDadoDeBaja["tramosIncorporados"] = [];
      for (const f of decision.entran) {
        const tramoId = await registrarTramoDelListado(trx, { ...f, hoy }, contexto);
        await anotar(f.filaId, tramoId, null);
        tramoDeLaFila.set(f.filaId, tramoId);
        const { pagina, fila } = f.origen;
        tramosIncorporados.push({ tramoId, kmDesde: f.kmDesde, kmHasta: f.kmHasta, pagina, fila });
      }
      const filasQueNoEntran: DatosLimiteDadoDeBaja["filasQueNoEntran"] = [];
      for (const { fila: f, con } of decision.noEntran) {
        const tramoId = "tramoId" in con ? con.tramoId : (tramoDeLaFila.get(con.filaId) as string);
        await anotar(f.filaId, null, tramoId);
        const { pagina, fila } = f.origen;
        const { kmDesde, kmHasta } = f;
        filasQueNoEntran.push({ kmDesde, kmHasta, pagina, fila, motivo: "superposicion", tramoId });
      }
      const yaDecididas = sinTramo.filter((f) => !sinDecidir(f));
      const siguen = filasQueSiguenSinTramo(
        yaDecididas.map(comoVale),
        km,
        limitesDesde,
        await tramosDelRamal(trx, ramal),
      );
      for (const { filaId, kmDesde, kmHasta, origen } of siguen) {
        const { pagina, fila } = origen;
        const seSaco = yaDecididas.some((f) => f.filaId === filaId && f.tramoDadoDeBaja);
        const detalle =
          `${seSaco ? "Su tramo se dio de baja" : "Está cargada sin tramo"} y la baja del límite no la incorpora. Si es de la ` +
          "concesión, se pide con `POST /red/carga-inicial/incorporaciones-de-filas`";
        filasQueNoEntran.push({ kmDesde, kmHasta, pagina, fila, motivo: "fila-sin-tramo", detalle });
      }

      const despues = await alcancesDelRamal(trx, { fecha: hoy, ramal });
      const cambiosDeAlcance = [...despues].flatMap(([clave, a]) =>
        antes.get(clave)?.alcance === a.alcance ? [] : [a],
      );
      const datos: DatosLimiteDadoDeBaja = {
        limite,
        motivo,
        enSuLugar,
        tramosIncorporados,
        filasQueNoEntran,
        cambiosDeAlcance,
      };
      await auditar<TablasDeEscritura>(trx, {
        actor: contexto.actor,
        accion: "dar-de-baja-limite",
        recurso: `red-ferroviaria.${recurso}`,
        antes: limite,
        despues: datos,
      });
      await publicar(trx, { ...EVENTOS_DE_RED_FERROVIARIA.limiteDadoDeBaja, datos });
      return datos;
    },
  );
