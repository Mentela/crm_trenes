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
  limiteYaDadoDeBaja,
} from "../dominio/bajaDeLimite.ts";
import { enMetros, normalizarKm } from "../dominio/km.ts";
import type { DatosDeLimite } from "../dominio/limites.ts";
import { formatearKm, type LimiteParaLaCarga } from "../dominio/listadoDeRamales.ts";
import { type FechaCivil, fechaCivilEnArgentina, validarCambio } from "../dominio/vigencia.ts";
import { insertarCambio } from "./capas.ts";
import { cargar, ubicarRamal } from "./cargaInicial.ts";
import { type DependenciasDeEscritura, exigirMotivo, type TablasDeEscritura } from "./escrituraDelUsuario.ts";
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

/**
 * Las filas del listado de ramales que están fuera de la concesión y sobre las que ninguna baja decidió todavía, en el
 * orden en que se cargaron (el id: las importaciones de una línea se ordenan con su candado).
 */
async function filasFuera(conexion: Conexion, ramal: string): Promise<FilaDelRamal[]> {
  const { rows } = await sql<{
    id: string;
    linea: string;
    km_desde: string;
    km_hasta: string;
    situacion: FilaDelRamal["situacion"];
    archivo: string;
    pagina: number;
    fila: number;
    vigente_desde: FechaCivil;
  }>`
    select f.id::text as id, f.linea, f.km_desde::text as km_desde, f.km_hasta::text as km_hasta, f.situacion, f.archivo,
           f.pagina, f.fila, i.vigente_desde::text as vigente_desde
      from red_ferroviaria.tramos_del_listado f
      join red_ferroviaria.importaciones i on i.id = f.importacion_id
     where f.ramal = ${ramal} and f.alcance = 'fuera-de-la-concesion'
       and not exists (select 1 from red_ferroviaria.incorporaciones_del_listado n where n.fila_id = f.id)
     order by f.id`.execute(conexion);
  return rows.map((f) => ({
    filaId: f.id,
    linea: f.linea,
    ramal,
    kmDesde: Number(f.km_desde),
    kmHasta: Number(f.km_hasta),
    situacion: f.situacion,
    origen: { archivo: f.archivo, pagina: f.pagina, fila: f.fila },
    vigenteDesde: f.vigente_desde,
  }));
}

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
        // En el mismo km, el dado de baja es el de este pedido; en otro, alguien decidió antes que ahí no había límite.
        const enElMismoKm = enMetros(Number(correcto.km)) === enMetros(km);
        enSuLugar = await registrarLimite(trx, { ...correcto, ramal }, contexto, {
          volverACargar: enElMismoKm || volverACargar === true,
        });
      }
      const tramos = await tramosDelRamal(trx, ramal);
      if (enSuLugar) exigirTramosDeEsteLado(tramos, limite, enSuLugar);

      const filas = await filasFuera(trx, ramal);
      const limites = new Map<FechaCivil, LimiteParaLaCarga[]>();
      for (const fecha of new Set(filas.map((f) => f.vigenteDesde)))
        limites.set(fecha, await limitesVigentes(trx, fecha));
      const decision = filasQueEntran(filas, (fecha) => limites.get(fecha) ?? [], tramos);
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
