// Comunicaciones con constancia del suceso (T1-73; REQ-SUC-006, REQ-SUC-026 y REQ-SUC-028): el hecho relevante al
// Concedente y a la CNRT (contrato 24.3.1), el arrollamiento al registro de la CNRT y a la ART (CCT LF art. 34) y el
// informe del suceso con tren de pasajeros a la CNRT con copia al operador (Acuerdo Marco SOFSE–BCyL 2014, arts. 7 y
// 8). El texto lo redacta `dominio/comunicaciones.ts` con los datos no personales del suceso; quien envía confirma la
// huella del texto que leyó (409 si el suceso cambió), y cada destino queda en `comunicaciones_del_suceso` con el
// texto, su huella SHA-256 (la constancia de lo enviado), canal, destinatario, hora y, si se tiene, la constancia de
// recepción. El envío del hecho relevante cumple su reloj de 24 h a la hora del envío. Cada envío, en una transacción
// que audita y publica `sucesos.comunicacion-enviada` (sin destinatarios ni texto).
//
// Autorización por recurso (contrato 7.2.10.2): toda operación carga el suceso (por su id, o el de la comunicación) y
// llama `exigir`; el listado filtra el alcance en la consulta con `filtroDeAlcance`. Lo que no se ve responde 404.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado, nuevoId } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { huellaDelTexto } from "../dominio/avisos.ts";
import {
  type CanalDeComunicacion,
  COMUNICACIONES,
  type DatosDeLaComunicacion,
  type EnvioADestino,
  esTipoDeComunicacion,
  type PapelDelDestino,
  redactarComunicacion,
  TIPOS_DE_COMUNICACION,
  type TipoDeComunicacionConConstancia,
  validarEnvioDeComunicacion,
} from "../dominio/comunicaciones.ts";
import { convenioDe } from "../dominio/convenios.ts";
import { DESTINOS, type Destino } from "../dominio/derivacion.ts";
import { exigirSinDatosReservados } from "./avisos.ts";
import {
  actorDe,
  ahoraDe,
  condicionDe,
  conservarDe,
  type Db,
  type DependenciasDelPlan,
  iso,
  limiteDeListado,
  sinDuplicado,
  type Trx,
} from "./comun.ts";
import { recursoDe, sucesoAutorizado } from "./delSuceso.ts";

const COMUNICACION = "Comunicación";
const recursoDeLaComunicacion = (id: string) => `sucesos.comunicacion/${id}`;

export type NuevaComunicacion = {
  tipo: TipoDeComunicacionConConstancia;
  /** SHA-256 del texto que se leyó en `GET /sucesos/:id/comunicaciones`: sale ese texto o ninguno. */
  huella: string;
  canal: CanalDeComunicacion;
  /** ISO 8601: cuándo salió. */
  enviadaEn: string;
  /** Uno por cada destino de la comunicación. */
  envios: EnvioADestino[];
};

export type DestinoVisible = { destino: Destino; nombre: string; papel: PapelDelDestino };

/** Una comunicación que corresponde al suceso, con el texto que saldría y si ya salió. */
export type ComunicacionQueCorresponde = {
  tipo: TipoDeComunicacionConConstancia;
  nombre: string;
  norma: string;
  destinos: DestinoVisible[];
  asunto: string;
  texto: string;
  huella: string;
  enviada: boolean;
  /** Vencimiento del reloj que cumple (hecho relevante, 24 h), o null si no tiene reloj. */
  vence: string | null;
};

/** Lo enviado a un destino, con la huella del texto como constancia. */
export type ComunicacionVisible = {
  id: string;
  sucesoId: string;
  tipo: string;
  destino: string | null;
  papel: PapelDelDestino | null;
  destinatario: string;
  canal: string;
  asunto: string;
  huella: string;
  enviadaEn: string | null;
  constancia: string | null;
  registradoPor: string;
  registradoEn: string;
};

export type ComunicacionConTexto = ComunicacionVisible & { texto: string };

export type ComunicacionListada = ComunicacionVisible & { numero: string; linea: string; ramal: string };

export type ComunicacionEnviada = {
  sucesoId: string;
  tipo: TipoDeComunicacionConConstancia;
  asunto: string;
  texto: string;
  huella: string;
  canal: string;
  enviadaEn: string;
  /** Vencimiento del reloj que cumple y si salió a tiempo; null si la comunicación no tiene reloj. */
  vence: string | null;
  enPlazo: boolean | null;
  envios: ComunicacionVisible[];
};

export type FiltroDeComunicaciones = {
  linea?: string;
  ramal?: string;
  tipo?: string;
  despuesDe?: string;
  limite?: number;
};

// --- Lectura --------------------------------------------------------------------------------------------------------

const consultaDeComunicaciones = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.comunicaciones_del_suceso as c")
    .select([
      "c.id",
      "c.suceso_id",
      "c.tipo",
      "c.destino",
      "c.papel",
      "c.destinatario",
      "c.canal",
      "c.asunto",
      "c.huella",
      "c.enviada_en",
      "c.constancia",
      "c.registrado_por",
      "c.registrado_en",
    ]);

type FilaDeComunicacion = Awaited<ReturnType<ReturnType<typeof consultaDeComunicaciones>["executeTakeFirstOrThrow"]>>;

const comunicacionDe = (f: FilaDeComunicacion): ComunicacionVisible => ({
  id: f.id,
  sucesoId: f.suceso_id,
  tipo: f.tipo,
  destino: f.destino,
  papel: f.papel,
  destinatario: f.destinatario,
  canal: f.canal,
  asunto: f.asunto,
  huella: f.huella,
  enviadaEn: f.enviada_en ? iso(f.enviada_en) : null,
  constancia: f.constancia,
  registradoPor: f.registrado_por,
  registradoEn: iso(f.registrado_en),
});

/** Lo que el suceso guardado aporta a las comunicaciones: solo datos no personales (Ley 25.326). */
async function contextoDeComunicacion(db: Db | Trx, sucesoId: string) {
  const s = await db
    .selectFrom("sucesos.sucesos")
    .select([
      "numero",
      "linea",
      "ramal",
      "km",
      "hora_suceso",
      "hora_conocimiento",
      "clase",
      "categoria",
      "subtipo",
      "gravedad",
      "victimas_fatales",
      "heridos_graves",
      "heridos_leves",
      "interrumpe",
      "afecta_via_principal",
      "tren",
      "motivos_de_hecho_relevante",
      "descarte_de_hecho_relevante",
    ])
    .where("id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  const vinculo = await db
    .selectFrom("sucesos.vinculos_con_convenio")
    .select(["convenio", "tren"])
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  const arrollamiento = await db
    .selectFrom("sucesos.arrollamientos_del_suceso")
    .select("id")
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirst();
  const reloj = await db
    .selectFrom("sucesos.relojes_del_suceso")
    .select(["vence", "cumplido_en", "descartado_en"])
    .where("suceso_id", "=", sucesoId)
    .where("clave", "=", "hecho_relevante")
    .executeTakeFirst();
  const convenio = vinculo ? convenioDe(vinculo.convenio) : null;
  const datos: DatosDeLaComunicacion = {
    numero: s.numero,
    linea: s.linea,
    ramal: s.ramal,
    km: Number(s.km),
    horaSuceso: new Date(s.hora_suceso),
    horaConocimiento: new Date(s.hora_conocimiento),
    clase: s.clase,
    categoria: s.categoria,
    subtipo: s.subtipo,
    gravedad: s.gravedad,
    victimas: { fatales: s.victimas_fatales, heridosGraves: s.heridos_graves, heridosLeves: s.heridos_leves },
    interrumpe: s.interrumpe,
    afectaViaPrincipal: s.afecta_via_principal,
    tren: s.tren,
    motivos: s.motivos_de_hecho_relevante,
    convenio: vinculo && convenio ? { nombre: convenio.nombre, operador: convenio.operador, tren: vinculo.tren } : null,
  };
  /** Por qué no corresponde cada tipo; null si corresponde. */
  const porQueNo: Record<TipoDeComunicacionConConstancia, string | null> = {
    // Contrato 24.3.1: corre mientras haya motivos y nadie lo haya descartado con fundamento.
    hecho_relevante:
      s.motivos_de_hecho_relevante.length === 0
        ? "El suceso no tiene motivos de hecho relevante"
        : s.descarte_de_hecho_relevante
          ? "El hecho relevante se descartó con fundamento"
          : null,
    // CCT LF art. 34: colisión con persona con el conductor identificado, registrada por T1-31.
    arrollamiento: arrollamiento
      ? null
      : "El suceso no tiene un arrollamiento registrado (colisión con persona con el legajo del conductor)",
    // Acuerdo Marco SOFSE arts. 7 y 8: el suceso vinculado al convenio del tren de pasajeros (T1-32).
    informe_pasajeros: vinculo ? null : "El suceso no está vinculado a un convenio de pasajeros",
  };
  return { datos, porQueNo, reloj, horaSuceso: new Date(s.hora_suceso) };
}

const destinosDe = (tipo: TipoDeComunicacionConConstancia): DestinoVisible[] =>
  COMUNICACIONES[tipo].destinos.map(({ destino, papel }) => ({ destino, nombre: DESTINOS[destino].nombre, papel }));

/** Las comunicaciones que corresponden al suceso, con el texto que saldría y su huella, y las ya enviadas. */
export async function comunicacionesDelSuceso(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
): Promise<{ sucesoId: string; comunicaciones: ComunicacionQueCorresponde[]; enviadas: ComunicacionVisible[] }> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const { datos, porQueNo, reloj } = await contextoDeComunicacion(deps.db, sucesoId);
  const enviadas = (
    await consultaDeComunicaciones(deps.db)
      .where("c.suceso_id", "=", sucesoId)
      .orderBy("c.registrado_en")
      .orderBy("c.id")
      .execute()
  ).map(comunicacionDe);
  const comunicaciones = TIPOS_DE_COMUNICACION.filter((tipo) => porQueNo[tipo] === null).map((tipo) => {
    const { asunto, texto } = redactarComunicacion(tipo, datos);
    return {
      tipo,
      nombre: COMUNICACIONES[tipo].nombre,
      norma: COMUNICACIONES[tipo].norma,
      destinos: destinosDe(tipo),
      asunto,
      texto,
      huella: huellaDelTexto(texto),
      // Como en el envío: solo cuentan las filas con destino (las de antes de 0016 no la dan por enviada).
      enviada: enviadas.some((e) => e.tipo === tipo && e.destino !== null),
      vence: tipo === "hecho_relevante" && reloj ? iso(reloj.vence) : null,
    };
  });
  return { sucesoId, comunicaciones, enviadas };
}

/** Una comunicación por su id, con su texto, si el usuario ve su suceso; si no, 404 con el id pedido. */
export async function leerComunicacion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  comunicacionId: string,
): Promise<ComunicacionConTexto> {
  const fila = await consultaDeComunicaciones(deps.db)
    .select("c.texto")
    .where("c.id", "=", comunicacionId)
    .executeTakeFirst();
  if (!fila) throw noEncontrado(COMUNICACION, comunicacionId);
  await sucesoAutorizado(deps.db, usuario, "leer", fila.suceso_id, { tipo: COMUNICACION, id: comunicacionId });
  return { ...comunicacionDe(fila), texto: fila.texto };
}

/** Las comunicaciones que el usuario puede ver, de todos sus sucesos: el alcance se filtra en la consulta. */
export async function listarComunicaciones(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  filtro: FiltroDeComunicaciones = {},
): Promise<{ comunicaciones: ComunicacionListada[]; siguiente: string | null }> {
  const limite = limiteDeListado(filtro.limite);
  let consulta = consultaDeComunicaciones(deps.db)
    .innerJoin("sucesos.sucesos as s", "s.id", "c.suceso_id")
    .select(["s.numero", "s.linea", "s.ramal"])
    .where(condicionDe(usuario, "leer", "s", { ramal: true }))
    .orderBy("c.id")
    .limit(limite + 1);
  if (filtro.linea) consulta = consulta.where("s.linea", "=", filtro.linea);
  if (filtro.ramal) consulta = consulta.where("s.ramal", "=", filtro.ramal);
  if (filtro.tipo && esTipoDeComunicacion(filtro.tipo)) consulta = consulta.where("c.tipo", "=", filtro.tipo);
  if (filtro.despuesDe) consulta = consulta.where("c.id", ">", filtro.despuesDe);
  const filas = await consulta.execute();
  const pagina = filas.slice(0, limite);
  return {
    comunicaciones: pagina.map((f) => ({ ...comunicacionDe(f), numero: f.numero, linea: f.linea, ramal: f.ramal })),
    siguiente: filas.length > limite ? (pagina.at(-1)?.id ?? null) : null,
  };
}

// --- Envío ----------------------------------------------------------------------------------------------------------

const conflicto = (titulo: string, detalle: string) =>
  new ErrorDeDominio({ codigo: "conflicto", titulo, estado: 409, detalle });

/**
 * Registra el envío de una comunicación con constancia a todos sus destinos: el texto redactado del suceso guardado,
 * su huella (que tiene que ser la que se leyó), canal, hora, destinatario y la constancia de recepción si se tiene.
 * 422 si no corresponde al suceso o el envío no es válido; 409 si ya salió o el texto cambió. El hecho relevante cumple
 * su reloj de 24 h a la hora del envío (contrato 24.3.1). Publica `sucesos.comunicacion-enviada`.
 */
export async function enviarComunicacion(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  entrada: NuevaComunicacion,
): Promise<ComunicacionEnviada> {
  return enTransaccion(deps.db, async (trx) => {
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    // Bloquea el suceso: una edición o un envío simultáneos esperan y ven lo que quedó.
    await trx.selectFrom("sucesos.sucesos").select("id").where("id", "=", sucesoId).forUpdate().execute();
    const tipo = entrada.tipo;
    const ya = await trx
      .selectFrom("sucesos.comunicaciones_del_suceso")
      .select("id")
      .where("suceso_id", "=", sucesoId)
      .where("tipo", "=", tipo)
      .where("destino", "is not", null)
      .executeTakeFirst();
    if (ya) throw conflicto("La comunicación ya se envió", "Cada comunicación sale una sola vez, como se envió");
    const { datos, porQueNo, reloj, horaSuceso } = await contextoDeComunicacion(trx, sucesoId);
    const motivo = porQueNo[tipo];
    if (motivo !== null) {
      throw new ErrorDeDominio({
        codigo: "comunicacion-no-corresponde",
        titulo: "El suceso no lleva esa comunicación",
        detalle: motivo,
        errores: [{ campo: "tipo", mensaje: motivo }],
      });
    }
    const { asunto, texto } = redactarComunicacion(tipo, datos);
    const huella = huellaDelTexto(texto);
    if (entrada.huella !== huella) {
      throw conflicto(
        "El texto de la comunicación cambió",
        "El suceso cambió desde que se leyó el texto: volvé a leerlo y confirmá el que sale",
      );
    }
    const ahora = ahoraDe(deps);
    const enviadaEn = new Date(entrada.enviadaEn);
    const envios = validarEnvioDeComunicacion(
      { canal: entrada.canal, enviadaEn, envios: entrada.envios },
      { tipo, horaSuceso, ahora },
    );
    // SO-001 IV.3.1.4 y Ley 25.326: ningún texto enviado lleva los datos personales reservados del suceso.
    await exigirSinDatosReservados(trx, sucesoId, `${asunto}\n${texto}`);
    const conservar = conservarDe(deps);
    const ids: string[] = [];
    for (const envio of envios) {
      const id = nuevoId("com");
      ids.push(id);
      await sinDuplicado(
        trx
          .insertInto("sucesos.comunicaciones_del_suceso")
          .values({
            id,
            suceso_id: sucesoId,
            tipo,
            destino: envio.destino,
            papel: envio.papel,
            destinatario: envio.destinatario,
            canal: entrada.canal,
            asunto,
            texto,
            huella,
            enviada_en: enviadaEn,
            constancia: envio.constancia,
            conservar_hasta: conservar,
            registrado_por: actorDe(usuario),
            registrado_en: ahora,
          })
          .execute(),
        "La comunicación ya se envió a ese destino",
      );
    }
    let vence: Date | null = null;
    if (tipo === "hecho_relevante" && reloj && !reloj.descartado_en) {
      vence = new Date(reloj.vence);
      // Contrato 24.3.1: la comunicación al Concedente y a la CNRT con hora y constancia cumple el reloj.
      await trx
        .updateTable("sucesos.relojes_del_suceso")
        .set({ cumplido_en: enviadaEn, actualizado_en: sql<Date>`now()` })
        .where("suceso_id", "=", sucesoId)
        .where("clave", "=", "hecho_relevante")
        .where("cumplido_en", "is", null)
        .where("descartado_en", "is", null)
        .execute();
    }
    const filas = await consultaDeComunicaciones(trx).where("c.id", "in", ids).orderBy("c.id").execute();
    const visibles = envios.map((e) => {
      const fila = filas.find((f) => f.destino === e.destino);
      if (!fila) throw new Error(`Falta la comunicación guardada a ${e.destino}`);
      return comunicacionDe(fila);
    });
    for (const visible of visibles) {
      await auditar<TablasDeSucesos>(trx, {
        actor: actorDe(usuario),
        accion: "enviar",
        recurso: recursoDeLaComunicacion(visible.id),
        despues: visible,
      });
    }
    const enviada: ComunicacionEnviada = {
      sucesoId,
      tipo,
      asunto,
      texto,
      huella,
      canal: entrada.canal,
      enviadaEn: iso(enviadaEn),
      vence: vence ? iso(vence) : null,
      enPlazo: vence ? enviadaEn.getTime() <= vence.getTime() : null,
      envios: visibles,
    };
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.comunicacionEnviada,
      datos: {
        ...recursoDe(suceso),
        tipo,
        comunicaciones: visibles.map((v) => ({
          comunicacionId: v.id,
          destino: v.destino as Destino,
          papel: v.papel as PapelDelDestino,
        })),
        canal: entrada.canal,
        enviadaEn: enviada.enviadaEn,
        huella,
        vence: enviada.vence,
        enPlazo: enviada.enPlazo,
      },
    });
    return enviada;
  });
}
