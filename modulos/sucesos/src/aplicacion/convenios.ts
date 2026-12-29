// Convenios con el operador de pasajeros (T1-32; REQ-SUC-028 y REQ-SUC-029; anexo 4 de los PBCP): el vínculo del
// suceso con su convenio, las demandas y reclamos con el reloj del aviso, y la estadística por convenio y período.
// Cada escritura, en una transacción que audita y publica su evento (outbox).
//
// Autorización por recurso (contrato 7.2.10.2): toda operación carga el suceso del que cuelga (por su id, o el de la
// demanda) y llama `exigir`; los listados y la estadística filtran el alcance en la consulta. Lo que no se ve responde
// 404.
import { createHash } from "node:crypto";
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { calendarioAdministrativo, finDelDiaAR, inicioDelDiaAR, validarFecha } from "@crm/plazos";
import type { ExpressionBuilder } from "kysely";
import { EVENTOS_DE_SUCESOS, RESERVADOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import type { Clase, Gravedad } from "../dominio/catalogos.ts";
import {
  type AvisoDeDemanda,
  type CalendarioDelConvenio,
  CONVENIOS_DE_PASAJEROS,
  type ConvenioDePasajeros,
  convenioDe,
  type EstadisticaPorConvenio,
  estadisticaPorConvenio,
  type MedioDeAviso,
  type TipoDeDemanda,
  validarAvisoDeDemanda,
  validarDemanda,
  validarVinculoConConvenio,
} from "../dominio/convenios.ts";
import {
  type EstadoDelReloj,
  evaluarRelojDelSuceso,
  type PlazoDeConvenio,
  relojDeDemanda,
} from "../dominio/relojes.ts";
import { auditado } from "../dominio/textosEnLaAuditoria.ts";
import {
  actorDe,
  ahoraDe,
  condicionDe,
  conservarDe,
  type Db,
  iso,
  limiteDeListado,
  sinDuplicado,
  type Trx,
} from "./comun.ts";
import { recursoDe, sucesoAutorizado } from "./delSuceso.ts";
import type { DependenciasDeSucesos } from "./sucesos.ts";

const VINCULO = "Convenio de pasajeros del suceso";
const DEMANDA = "Demanda";
const recursoDelVinculo = (id: string) => `sucesos.vinculo-con-convenio/${id}`;
const recursoDeLaDemanda = (id: string) => `sucesos.demanda/${id}`;

export type NuevoVinculoConConvenio = { convenio: string; tren: string };

export type NuevaDemanda = {
  tipo: TipoDeDemanda;
  /** Número de expediente judicial o de reclamo. Sin datos personales. */
  referencia: string;
  /** ISO 8601: recepción de la demanda o el reclamo; desde ahí corre el reloj. */
  recibidaEn: string;
};

export type NuevoAvisoDeDemanda = Omit<AvisoDeDemanda, "enviadoEn"> & { enviadoEn: string };

export type ConvenioVisible = ConvenioDePasajeros;

export type VinculoVisible = {
  id: string;
  sucesoId: string;
  numero: string;
  linea: string;
  ramal: string;
  convenio: ConvenioVisible;
  tren: string;
  registradoPor: string;
  registradoEn: string;
};

export type AvisoDeDemandaVisible = {
  enviadoEn: string;
  medio: MedioDeAviso;
  destinatario: string;
  copia: { nombre: string; huella: string };
  constancia: { referencia: string; huella: string };
  enPlazo: boolean;
  registradoPor: string;
  registradoEn: string;
};

export type DemandaVisible = {
  id: string;
  sucesoId: string;
  convenio: string;
  tipo: TipoDeDemanda;
  referencia: string;
  recibidaEn: string;
  plazo: PlazoDeConvenio;
  calendario: CalendarioDelConvenio;
  vence: string;
  estado: EstadoDelReloj;
  aviso: AvisoDeDemandaVisible | null;
  registradoPor: string;
  registradoEn: string;
};

export type DemandaListada = DemandaVisible & { numero: string; linea: string; ramal: string };

export type FiltroDeVinculos = {
  linea?: string;
  ramal?: string;
  convenio?: string;
  despuesDe?: string;
  limite?: number;
};

export type FiltroDeDemandas = FiltroDeVinculos & {
  /** Solo las que esperan el aviso. */
  pendientes?: boolean;
};

export type PedidoDeEstadistica = {
  /** `AAAA-MM-DD`: primer y último día del período, por la fecha del suceso en Argentina. */
  desde: string;
  hasta: string;
  /** ISO 8601: solo lo registrado hasta ese instante (por omisión, ahora). Con el mismo corte sale lo mismo. */
  corte?: string;
  linea?: string;
  ramal?: string;
};

export type EstadisticaDeConvenios = EstadisticaPorConvenio & {
  periodo: { desde: string; hasta: string };
  corte: string;
  filtro: { linea: string | null; ramal: string | null };
  /** SHA-256 del período, el corte, el filtro y los números: dos emisiones iguales tienen la misma huella. */
  huella: string;
};

const calendarioDe = (deps: DependenciasDeSucesos) => deps.calendario ?? calendarioAdministrativo();
const calendarioDelPlazo = (plazo: PlazoDeConvenio): CalendarioDelConvenio =>
  plazo === "48_horas_corridas" ? "corrido" : "habiles_administrativos";

/** El catálogo de convenios del anexo 4 de los PBCP, con el plazo y el calendario del aviso de cada uno. */
export const catalogoDeConvenios = (): ConvenioVisible[] => CONVENIOS_DE_PASAJEROS.map((c) => ({ ...c }));

// --- Vínculo ---------------------------------------------------------------------------------------------------------

const consultaDeVinculos = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.vinculos_con_convenio as v")
    .innerJoin("sucesos.sucesos as s", "s.id", "v.suceso_id")
    .select([
      "v.id",
      "v.suceso_id",
      "v.convenio",
      "v.tren",
      "v.registrado_por",
      "v.registrado_en",
      "s.numero",
      "s.linea",
      "s.ramal",
    ]);

type FilaDeVinculo = {
  id: string;
  suceso_id: string;
  convenio: string;
  tren: string;
  registrado_por: string;
  registrado_en: Date;
  numero: string;
  linea: string;
  ramal: string;
};

const vinculoVisible = (f: FilaDeVinculo): VinculoVisible => ({
  id: f.id,
  sucesoId: f.suceso_id,
  numero: f.numero,
  linea: f.linea,
  ramal: f.ramal,
  convenio: { ...convenioDe(f.convenio) },
  tren: f.tren,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
});

/**
 * REQ-SUC-028: vincula el suceso con un tren de pasajeros al convenio que corresponde (uno por suceso; 409 si ya
 * tiene). El convenio tiene que regir en la línea del suceso. Publica `sucesos.convenio-de-pasajeros-vinculado`.
 */
export async function vincularConvenio(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
  entrada: NuevoVinculoConConvenio,
): Promise<VinculoVisible> {
  return enTransaccion(deps.db, async (trx) => {
    // REQ-SUC-028: el suceso se bloquea antes de validar la línea y el alcance. Si una edición lo mueve a la vez, el
    // vínculo espera a que se confirme y valida contra la línea y el ramal nuevos (la edición, a su vez, ve el vínculo).
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId, undefined, "actualizar");
    const { convenio, tren } = validarVinculoConConvenio(entrada, { linea: suceso.linea });
    const id = nuevoId("vcp");
    const ahora = ahoraDe(deps);
    await sinDuplicado(
      trx
        .insertInto("sucesos.vinculos_con_convenio")
        .values({
          id,
          suceso_id: sucesoId,
          convenio: convenio.id,
          tren,
          conservar_hasta: conservarDe(deps),
          registrado_por: actorDe(usuario),
          // La hora de la aplicación: el corte de la estadística se cuenta con el mismo reloj.
          registrado_en: ahora,
        })
        .execute(),
      "El suceso ya está vinculado a un convenio",
    );
    await registrarDatosDelVinculo(deps, trx, { vinculoId: id, sucesoId, registradoEn: ahora });
    const visible = vinculoVisible({
      id,
      suceso_id: sucesoId,
      convenio: convenio.id,
      tren,
      registrado_por: actorDe(usuario),
      registrado_en: ahora,
      numero: suceso.numero,
      linea: suceso.linea,
      ramal: suceso.ramal,
    });
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDelVinculo(id),
      despues: auditado("vinculoConConvenio", { id, sucesoId, convenio: convenio.id, tren }),
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.convenioDePasajerosVinculado,
      datos: {
        ...recursoDe(suceso),
        vinculoId: id,
        convenio: convenio.id,
        operador: convenio.operador,
        tren,
        plazoDeAviso: convenio.plazoDeAviso,
      },
      reservados: [...RESERVADOS_DE_SUCESOS.convenioDePasajerosVinculado],
    });
    return visible;
  });
}

/**
 * REQ-SUC-028 (Acuerdo Marco SOFSE–BCyL art. 8): guarda lo que la estadística suma del suceso vinculado (empresa,
 * línea, ramal, clase, gravedad, hora del suceso y víctimas) si cambió desde la última foto, con la hora de la
 * aplicación. La estadística a un corte lee la última foto registrada hasta el corte: una edición posterior no la cambia.
 */
async function registrarDatosDelVinculo(
  deps: DependenciasDeSucesos,
  trx: Trx,
  vinculo: { vinculoId: string; sucesoId: string; registradoEn: Date },
): Promise<void> {
  const s = await trx
    .selectFrom("sucesos.sucesos")
    .select([
      "empresa_id",
      "linea",
      "ramal",
      "clase",
      "gravedad",
      "hora_suceso",
      "victimas_fatales",
      "heridos_graves",
      "heridos_leves",
    ])
    .where("id", "=", vinculo.sucesoId)
    // El bloqueo del suceso ordena el vínculo y una edición concurrentes: la foto ve la edición ya confirmada, o la
    // edición ve el vínculo y agrega la suya.
    .forUpdate()
    .executeTakeFirstOrThrow();
  const datos = {
    empresa_id: s.empresa_id,
    linea: s.linea,
    ramal: s.ramal,
    clase: s.clase,
    gravedad: s.gravedad,
    hora_suceso: new Date(s.hora_suceso),
    victimas_fatales: s.victimas_fatales,
    heridos_graves: s.heridos_graves,
    heridos_leves: s.heridos_leves,
  };
  const columnas = Object.keys(datos) as (keyof typeof datos)[];
  const ultima = await trx
    .selectFrom("sucesos.datos_del_vinculo")
    .select(columnas)
    .where("vinculo_id", "=", vinculo.vinculoId)
    .orderBy("registrado_en", "desc")
    .orderBy("secuencia", "desc")
    .limit(1)
    .executeTakeFirst();
  const comparable = (v: unknown) => (v instanceof Date ? v.toISOString() : v);
  if (ultima && columnas.every((c) => comparable(ultima[c]) === comparable(datos[c]))) return;
  await trx
    .insertInto("sucesos.datos_del_vinculo")
    .values({
      id: nuevoId("dvc"),
      vinculo_id: vinculo.vinculoId,
      suceso_id: vinculo.sucesoId,
      ...datos,
      conservar_hasta: conservarDe(deps),
      registrado_en: vinculo.registradoEn,
    })
    .execute();
}

const convenioNoRige = (convenio: ConvenioDePasajeros) =>
  new ErrorDeDominio({
    codigo: "convenio-no-rige-en-la-linea",
    titulo: "El convenio del suceso no rige en la línea nueva",
    detalle: "El suceso está vinculado a un convenio de pasajeros que no rige en esa línea",
    errores: [{ campo: "linea", mensaje: `${convenio.nombre} rige en ${convenio.lineas.join(", ")}` }],
  });

/**
 * REQ-SUC-028: antes de que la edición cambie la línea del suceso, el convenio al que está vinculado tiene que regir en
 * la línea nueva (la misma regla que `validarVinculoConConvenio` al vincular). 422 si no rige.
 */
export async function exigirConvenioEnLaLinea(trx: Trx, sucesoId: string, linea: string): Promise<void> {
  const vinculo = await trx
    .selectFrom("sucesos.vinculos_con_convenio")
    .select("convenio")
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  if (!vinculo) return;
  const convenio = convenioDe(vinculo.convenio);
  if (!convenio.lineas.includes(linea)) throw convenioNoRige(convenio);
}

/**
 * REQ-SUC-028: después de editar el suceso, si está vinculado a un convenio, guarda lo que la estadística suma de él
 * (solo si cambió), con la hora de la aplicación.
 */
export async function actualizarDatosDelVinculo(deps: DependenciasDeSucesos, trx: Trx, sucesoId: string) {
  const vinculo = await trx
    .selectFrom("sucesos.vinculos_con_convenio")
    .select("id")
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  if (!vinculo) return;
  await registrarDatosDelVinculo(deps, trx, { vinculoId: vinculo.id, sucesoId, registradoEn: ahoraDe(deps) });
}

async function vinculoDe(db: Db | Trx, sucesoId: string): Promise<FilaDeVinculo | undefined> {
  return (await consultaDeVinculos(db).where("v.suceso_id", "=", sucesoId).executeTakeFirst()) as
    | FilaDeVinculo
    | undefined;
}

/** El vínculo del suceso con su convenio y sus demandas; 404 si el suceso no tiene convenio. */
export async function vinculoDelSuceso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
): Promise<VinculoVisible & { demandas: DemandaVisible[] }> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const fila = await vinculoDe(deps.db, sucesoId);
  if (!fila) throw noEncontrado(VINCULO, sucesoId);
  const { demandas } = await demandasDelSuceso(deps, usuario, sucesoId);
  return { ...vinculoVisible(fila), demandas };
}

/** Los vínculos que el usuario puede ver: el alcance se filtra en la consulta. */
export async function listarVinculos(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  filtro: FiltroDeVinculos = {},
): Promise<{ vinculos: VinculoVisible[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeVinculos(deps.db)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("v.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.convenio) consulta = consulta.where("v.convenio", "=", filtro.convenio);
  if (filtro.despuesDe) consulta = consulta.where("v.id", ">", filtro.despuesDe);
  const filas = (await consulta.execute()) as FilaDeVinculo[];
  const pagina = filas.slice(0, limite);
  return {
    vinculos: pagina.map(vinculoVisible),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

// --- Demandas --------------------------------------------------------------------------------------------------------

const consultaDeDemandas = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.demandas_del_suceso as d")
    .innerJoin("sucesos.vinculos_con_convenio as v", "v.id", "d.vinculo_id")
    .innerJoin("sucesos.sucesos as s", "s.id", "d.suceso_id")
    .select([
      "d.id",
      "d.suceso_id",
      "v.convenio",
      "d.tipo",
      "d.referencia",
      "d.recibida_en",
      "d.plazo",
      "d.aviso_enviado_en",
      "d.aviso_medio",
      "d.aviso_destinatario",
      "d.copia_nombre",
      "d.copia_huella",
      "d.constancia_referencia",
      "d.constancia_huella",
      "d.aviso_registrado_por",
      "d.aviso_registrado_en",
      "d.registrado_por",
      "d.registrado_en",
      "s.numero",
      "s.linea",
      "s.ramal",
    ]);

type FilaDeDemanda = {
  id: string;
  suceso_id: string;
  convenio: string;
  tipo: TipoDeDemanda;
  referencia: string;
  recibida_en: Date;
  plazo: PlazoDeConvenio;
  aviso_enviado_en: Date | null;
  aviso_medio: MedioDeAviso | null;
  aviso_destinatario: string | null;
  copia_nombre: string | null;
  copia_huella: string | null;
  constancia_referencia: string | null;
  constancia_huella: string | null;
  aviso_registrado_por: string | null;
  aviso_registrado_en: Date | null;
  registrado_por: string;
  registrado_en: Date;
  numero: string;
  linea: string;
  ramal: string;
};

function demandaVisible(deps: DependenciasDeSucesos, f: FilaDeDemanda): DemandaVisible {
  const avisoEn = f.aviso_enviado_en ? new Date(f.aviso_enviado_en) : null;
  const reloj = relojDeDemanda(
    { id: f.id, recibidaEn: new Date(f.recibida_en), plazo: f.plazo, avisoEn },
    calendarioDe(deps),
  );
  const vence = reloj.reloj.vencimiento;
  return {
    id: f.id,
    sucesoId: f.suceso_id,
    convenio: f.convenio,
    tipo: f.tipo,
    referencia: f.referencia,
    recibidaEn: iso(f.recibida_en),
    plazo: f.plazo,
    calendario: calendarioDelPlazo(f.plazo),
    vence: iso(vence),
    estado: evaluarRelojDelSuceso(reloj, ahoraDe(deps)).estado,
    aviso:
      avisoEn && f.aviso_medio && f.aviso_registrado_en
        ? {
            enviadoEn: iso(avisoEn),
            medio: f.aviso_medio,
            destinatario: f.aviso_destinatario ?? "",
            copia: { nombre: f.copia_nombre ?? "", huella: f.copia_huella ?? "" },
            constancia: { referencia: f.constancia_referencia ?? "", huella: f.constancia_huella ?? "" },
            enPlazo: avisoEn.getTime() <= vence.getTime(),
            registradoPor: f.aviso_registrado_por ?? "",
            registradoEn: iso(f.aviso_registrado_en),
          }
        : null,
    registradoPor: f.registrado_por,
    registradoEn: iso(f.registrado_en),
  };
}

const listada = (deps: DependenciasDeSucesos, f: FilaDeDemanda): DemandaListada => ({
  ...demandaVisible(deps, f),
  numero: f.numero,
  linea: f.linea,
  ramal: f.ramal,
});

/** La demanda por su id y su suceso, autorizado; 404 si no existe o es de otro alcance. */
async function demandaAutorizada(db: Db | Trx, usuario: Usuario, accion: "leer" | "escribir", demandaId: string) {
  const fila = (await consultaDeDemandas(db).where("d.id", "=", demandaId).executeTakeFirst()) as
    | FilaDeDemanda
    | undefined;
  if (!fila) throw noEncontrado(DEMANDA, demandaId);
  const suceso = await sucesoAutorizado(db, usuario, accion, fila.suceso_id, { tipo: DEMANDA, id: demandaId });
  return { fila, suceso };
}

const sinConvenio = () =>
  new ErrorDeDominio({
    codigo: "suceso-sin-convenio",
    titulo: "El suceso no está vinculado a un convenio de pasajeros",
    detalle: "Vinculá el suceso al convenio que corresponde: el plazo del aviso sale de él",
  });

/**
 * REQ-SUC-029: registra una demanda o un reclamo vinculado al suceso y abre su reloj con el plazo y el calendario del
 * convenio (48 h corridas o 2 días hábiles). 422 si el suceso no tiene convenio. Publica `sucesos.demanda-registrada`.
 */
export async function registrarDemanda(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
  entrada: NuevaDemanda,
): Promise<DemandaVisible> {
  return enTransaccion(deps.db, async (trx) => {
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    const vinculo = await vinculoDe(trx, sucesoId);
    if (!vinculo) throw sinConvenio();
    const { hora_suceso } = await trx
      .selectFrom("sucesos.sucesos")
      .select("hora_suceso")
      .where("id", "=", sucesoId)
      .executeTakeFirstOrThrow();
    const ahora = ahoraDe(deps);
    const recibidaEn = new Date(entrada.recibidaEn);
    validarDemanda(
      { tipo: entrada.tipo, referencia: entrada.referencia, recibidaEn },
      { horaSuceso: new Date(hora_suceso), ahora },
    );
    // El plazo del convenio al registrarla: un cambio del catálogo no mueve un reloj abierto.
    const { plazoDeAviso } = convenioDe(vinculo.convenio);
    const id = nuevoId("dem");
    const conservar = conservarDe(deps);
    const fila: FilaDeDemanda = {
      id,
      suceso_id: sucesoId,
      convenio: vinculo.convenio,
      tipo: entrada.tipo,
      referencia: entrada.referencia.trim(),
      recibida_en: recibidaEn,
      plazo: plazoDeAviso,
      aviso_enviado_en: null,
      aviso_medio: null,
      aviso_destinatario: null,
      copia_nombre: null,
      copia_huella: null,
      constancia_referencia: null,
      constancia_huella: null,
      aviso_registrado_por: null,
      aviso_registrado_en: null,
      registrado_por: actorDe(usuario),
      registrado_en: ahora,
      numero: suceso.numero,
      linea: suceso.linea,
      ramal: suceso.ramal,
    };
    await trx
      .insertInto("sucesos.demandas_del_suceso")
      .values({
        id,
        suceso_id: sucesoId,
        vinculo_id: vinculo.id,
        tipo: fila.tipo,
        referencia: fila.referencia,
        recibida_en: recibidaEn,
        plazo: plazoDeAviso,
        conservar_hasta: conservar,
        registrado_por: fila.registrado_por,
        registrado_en: ahora,
      })
      .execute();
    // Convenios con SOFSE (anexo 4 de los PBCP): el reloj del aviso, `demanda:<id>` (REQ-SUC-029).
    const reloj = relojDeDemanda({ id, recibidaEn, plazo: plazoDeAviso, avisoEn: null }, calendarioDe(deps));
    await trx
      .insertInto("sucesos.relojes_del_suceso")
      .values({
        id: nuevoId("rel"),
        suceso_id: sucesoId,
        clave: reloj.id,
        tipo: reloj.tipo,
        inicio: reloj.reloj.inicio,
        vence: reloj.reloj.vencimiento,
        conservar_hasta: conservar,
      })
      .execute();
    const visible = demandaVisible(deps, fila);
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: recursoDeLaDemanda(id),
      despues: auditado("demanda", visible),
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.demandaRegistrada,
      datos: {
        ...recursoDe(suceso),
        demandaId: id,
        convenio: vinculo.convenio,
        tipo: visible.tipo,
        recibidaEn: visible.recibidaEn,
        plazo: visible.plazo,
        vence: visible.vence,
      },
    });
    return visible;
  });
}

const yaAvisada = () =>
  new ErrorDeDominio({
    codigo: "conflicto",
    titulo: "La demanda ya tiene su aviso",
    estado: 409,
    detalle: "El aviso al operador se registra una sola vez, como se envió",
  });

/**
 * REQ-SUC-029: registra el aviso fehaciente al operador, con la copia de lo recibido adjunta y la constancia del envío,
 * una sola vez; cumple el reloj de la demanda a la hora del envío. Publica `sucesos.demanda-avisada`.
 */
export async function registrarAvisoDeDemanda(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  demandaId: string,
  entrada: NuevoAvisoDeDemanda,
): Promise<DemandaVisible> {
  return enTransaccion(deps.db, async (trx) => {
    const { suceso } = await demandaAutorizada(trx, usuario, "escribir", demandaId);
    // El bloqueo de la demanda ordena los avisos concurrentes; se relee con el bloqueo tomado.
    await trx.selectFrom("sucesos.demandas_del_suceso").select("id").where("id", "=", demandaId).forUpdate().execute();
    const fila = (await consultaDeDemandas(trx)
      .where("d.id", "=", demandaId)
      .executeTakeFirstOrThrow()) as FilaDeDemanda;
    if (fila.aviso_enviado_en) throw yaAvisada();
    const ahora = ahoraDe(deps);
    const aviso: AvisoDeDemanda = { ...entrada, enviadoEn: new Date(entrada.enviadoEn) };
    validarAvisoDeDemanda(aviso, { recibidaEn: new Date(fila.recibida_en), ahora });
    const valores = {
      aviso_enviado_en: aviso.enviadoEn,
      aviso_medio: aviso.medio,
      aviso_destinatario: aviso.destinatario.trim(),
      copia_nombre: aviso.copia.nombre.trim(),
      copia_huella: aviso.copia.huella,
      constancia_referencia: aviso.constancia.referencia.trim(),
      constancia_huella: aviso.constancia.huella,
      aviso_registrado_por: actorDe(usuario),
      aviso_registrado_en: ahora,
    };
    await trx.updateTable("sucesos.demandas_del_suceso").set(valores).where("id", "=", demandaId).execute();
    // Convenios con SOFSE: el aviso enviado con copia adjunta y constancia cumple el reloj (REQ-SUC-029).
    await trx
      .updateTable("sucesos.relojes_del_suceso")
      .set({ cumplido_en: aviso.enviadoEn, actualizado_en: sql<Date>`now()` })
      .where("suceso_id", "=", fila.suceso_id)
      .where("clave", "=", `demanda:${demandaId}`)
      .where("cumplido_en", "is", null)
      .where("descartado_en", "is", null)
      .execute();
    const visible = demandaVisible(deps, { ...fila, ...valores });
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "actualizar",
      recurso: recursoDeLaDemanda(demandaId),
      antes: { aviso: null },
      despues: auditado("demanda", { aviso: visible.aviso }),
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.demandaAvisada,
      datos: {
        ...recursoDe(suceso),
        demandaId,
        convenio: fila.convenio,
        enviadoEn: visible.aviso?.enviadoEn ?? iso(aviso.enviadoEn),
        medio: aviso.medio,
        copiaHuella: aviso.copia.huella,
        constanciaHuella: aviso.constancia.huella,
        vence: visible.vence,
        enPlazo: visible.aviso?.enPlazo ?? false,
      },
    });
    return visible;
  });
}

/** Una demanda por su id, con su reloj y su aviso. */
export async function leerDemanda(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  demandaId: string,
): Promise<DemandaVisible> {
  const { fila } = await demandaAutorizada(deps.db, usuario, "leer", demandaId);
  return demandaVisible(deps, fila);
}

/** Las demandas de un suceso, por recepción. */
export async function demandasDelSuceso(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  sucesoId: string,
): Promise<{ sucesoId: string; demandas: DemandaVisible[] }> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const filas = (await consultaDeDemandas(deps.db)
    .where("d.suceso_id", "=", sucesoId)
    .orderBy("d.recibida_en")
    .orderBy("d.id")
    .execute()) as FilaDeDemanda[];
  return { sucesoId, demandas: filas.map((f) => demandaVisible(deps, f)) };
}

/** Las demandas que el usuario puede ver, de todos sus sucesos: el alcance se filtra en la consulta. */
export async function listarDemandas(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  filtro: FiltroDeDemandas = {},
): Promise<{ demandas: DemandaListada[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeDemandas(deps.db)
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("d.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.convenio) consulta = consulta.where("v.convenio", "=", filtro.convenio);
  if (filtro.pendientes) consulta = consulta.where("d.aviso_enviado_en", "is", null);
  if (filtro.despuesDe) consulta = consulta.where("d.id", ">", filtro.despuesDe);
  const filas = (await consulta.execute()) as FilaDeDemanda[];
  const pagina = filas.slice(0, limite);
  return {
    demandas: pagina.map((f) => listada(deps, f)),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

// --- Estadística (REQ-SUC-028; Acuerdo Marco SOFSE–BCyL art. 8) -----------------------------------------------------

/** Las tablas del esquema con el vínculo como `v`: lo que ven las subconsultas laterales de la estadística. */
type TablasYVinculo = TablasDeSucesos & { v: TablasDeSucesos["sucesos.vinculos_con_convenio"] };

const periodoInvalido = (errores: { campo: string; mensaje: string }[]) =>
  new ErrorDeDominio({ codigo: "periodo-invalido", titulo: "El período de la estadística no es válido", errores });

/**
 * La estadística de los sucesos con trenes de pasajeros por convenio y período (Acuerdo Marco art. 8: registros y
 * estadísticas de cada evento dañoso). El período es por la fecha del suceso en Argentina; solo cuenta lo registrado
 * hasta el corte (por omisión, ahora), así que con el mismo período, corte y alcance sale siempre lo mismo, con la
 * misma huella, para un alcance fijo. El alcance del usuario se filtra en la consulta sobre la foto al corte y, además,
 * sobre el suceso hoy (T1-323): quien ya no alcanza el suceso, porque cambió el suceso o su alcance, deja de contarlo
 * aunque el corte sea anterior.
 */
export async function estadisticaDeConvenios(
  deps: DependenciasDeSucesos,
  usuario: Usuario,
  pedido: PedidoDeEstadistica,
): Promise<EstadisticaDeConvenios> {
  const errores: { campo: string; mensaje: string }[] = [];
  const fecha = (campo: "desde" | "hasta") => {
    try {
      return validarFecha(pedido[campo], campo);
    } catch {
      errores.push({ campo, mensaje: "No es una fecha AAAA-MM-DD válida" });
      return null;
    }
  };
  const desde = fecha("desde");
  const hasta = fecha("hasta");
  if (desde && hasta && desde > hasta) errores.push({ campo: "hasta", mensaje: "No puede ser anterior a desde" });
  const ahora = ahoraDe(deps);
  const corte = pedido.corte ? new Date(pedido.corte) : ahora;
  if (Number.isNaN(corte.getTime())) errores.push({ campo: "corte", mensaje: "No es un instante válido" });
  else if (corte.getTime() > ahora.getTime()) errores.push({ campo: "corte", mensaje: "No puede ser futuro" });
  if (errores.length || !desde || !hasta) throw periodoInvalido(errores);

  // REQ-SUC-028: de cada vínculo registrado hasta el corte, lo que se sabía del suceso al corte (la última foto de
  // `datos_del_vinculo` registrada hasta el corte). El período y los filtros van sobre esa foto; el alcance, sobre esa
  // foto y sobre el suceso hoy.
  const alCorte = (eb: ExpressionBuilder<TablasYVinculo, "v">) =>
    eb
      .selectFrom("sucesos.datos_del_vinculo as f")
      .select([
        "f.empresa_id",
        "f.linea",
        "f.ramal",
        "f.clase",
        "f.gravedad",
        "f.hora_suceso",
        "f.victimas_fatales",
        "f.heridos_graves",
        "f.heridos_leves",
      ])
      .whereRef("f.vinculo_id", "=", "v.id")
      .where("f.registrado_en", "<=", corte)
      .orderBy("f.registrado_en", "desc")
      .orderBy("f.secuencia", "desc")
      .limit(1)
      .as("f");
  // REQ-SUC-029: cada demanda cuenta si se registró hasta el corte; su aviso, si también se registró hasta el corte, y
  // en plazo si se envió hasta el vencimiento de su reloj `demanda:<id>` (el que contó `relojDeDemanda` del dominio con
  // el plazo y el calendario del convenio). Se agrega en la consulta, por vínculo.
  const demandas = (eb: ExpressionBuilder<TablasYVinculo, "v">) =>
    eb
      .selectFrom("sucesos.demandas_del_suceso as d")
      .leftJoin("sucesos.relojes_del_suceso as r", (j) =>
        j.onRef("r.suceso_id", "=", "d.suceso_id").on("r.clave", "=", sql<string>`'demanda:' || d.id`),
      )
      .select([
        sql<number>`count(*)::int`.as("demandas"),
        sql<number>`count(*) filter (where d.aviso_registrado_en <= ${corte})::int`.as("avisadas"),
        sql<number>`count(*) filter (where d.aviso_registrado_en <= ${corte} and d.aviso_enviado_en <= r.vence)::int`.as(
          "en_plazo",
        ),
      ])
      // Un vínculo por suceso: por el suceso, con su índice.
      .whereRef("d.suceso_id", "=", "v.suceso_id")
      .where("d.registrado_en", "<=", corte)
      .as("dm");
  let consulta = deps.db
    .selectFrom("sucesos.vinculos_con_convenio as v")
    .innerJoinLateral(alCorte, (j) => j.onTrue())
    .innerJoinLateral(demandas, (j) => j.onTrue())
    .innerJoin("sucesos.sucesos as s", "s.id", "v.suceso_id")
    .select([
      "v.convenio",
      "f.clase",
      "f.gravedad",
      "f.victimas_fatales",
      "f.heridos_graves",
      "f.heridos_leves",
      "dm.demandas",
      "dm.avisadas",
      "dm.en_plazo",
    ])
    .where(condicionDe(usuario, "leer", "f", { ramal: true }))
    // Contrato 7.2.10.2 (alcance por empresa, línea y ramal): el usuario tiene que alcanzar también el suceso hoy, como
    // en la exportación (T1-323). Sin esto, un corte anterior a un cambio de ramal mostraría un suceso fuera de alcance.
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .where("v.registrado_en", "<=", corte)
    .where("f.hora_suceso", ">=", inicioDelDiaAR(desde))
    .where("f.hora_suceso", "<=", finDelDiaAR(hasta))
    .orderBy("v.suceso_id");
  if (pedido.linea) consulta = consulta.where("f.linea", "=", pedido.linea);
  if (pedido.ramal) consulta = consulta.where("f.ramal", "=", pedido.ramal);
  const filas = await consulta.execute();

  const estadistica = estadisticaPorConvenio(
    filas.map((f) => ({
      convenio: f.convenio,
      clase: f.clase as Clase,
      gravedad: f.gravedad as Gravedad,
      victimasFatales: f.victimas_fatales,
      heridosGraves: f.heridos_graves,
      heridosLeves: f.heridos_leves,
      demandas: Number(f.demandas),
      demandasAvisadas: Number(f.avisadas),
      demandasAvisadasEnPlazo: Number(f.en_plazo),
    })),
  );
  const contenido = {
    periodo: { desde, hasta },
    corte: corte.toISOString(),
    filtro: { linea: pedido.linea ?? null, ramal: pedido.ramal ?? null },
    ...estadistica,
  };
  return { ...contenido, huella: createHash("sha256").update(JSON.stringify(contenido)).digest("hex") };
}
