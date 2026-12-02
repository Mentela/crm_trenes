// El suceso del que cuelga todo lo del expediente, los pedidos de informe y el paso a nivel: se carga y se autoriza
// antes de leer o escribir (contrato 7.2.10.2). Lo que el usuario no ve responde 404 con el id que pidió.
import { exigir, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado } from "@crm/nucleo";
import type { Categoria, Clase } from "../dominio/catalogos.ts";
import type { Db, Trx } from "./comun.ts";

const SUCESO = "Suceso";

export type SucesoDelExpediente = {
  id: string;
  numero: string;
  empresa_id: string;
  linea: string;
  ramal: string;
  km: string;
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  con_terceros: boolean;
};

export const consultaDelSuceso = (db: Db | Trx) =>
  db
    .selectFrom("sucesos.sucesos as s")
    .select([
      "s.id",
      "s.numero",
      "s.empresa_id",
      "s.linea",
      "s.ramal",
      "s.km",
      "s.clase",
      "s.categoria",
      "s.subtipo",
      "s.con_terceros",
    ]);

export const alcanceDe = (s: SucesoDelExpediente) => ({
  tipo: SUCESO,
  id: s.id,
  empresa: s.empresa_id,
  linea: s.linea,
  ramal: s.ramal,
});

/**
 * Cómo se bloquea la fila del suceso al cargarlo. Lo que toca el expediente bloquea siempre en el mismo orden: primero
 * el suceso, después el expediente, después sus documentos (T1-89: sin ese orden, editar el suceso y cargar un documento
 * a la vez terminaba en deadlock). `actualizar` (FOR UPDATE) es para lo que depende de la clasificación del suceso y de
 * los datos del expediente (editarlo, presentarlo); `compartir` (FOR KEY SHARE, el bloqueo que ya toma la clave foránea
 * de los documentos y firmas) es para lo que agrega al expediente: espera a quien lo edita, sin trabarse con quien lo
 * completa en paralelo. `documentos` (FOR NO KEY UPDATE) es para quien corrige o firma un documento: también deja pasar a
 * quien carga, pero las correcciones y las firmas del suceso se esperan entre sí en el orden en que llegaron, así una
 * firma que llega detrás de una corrección ve la versión nueva (409) en lugar de correr en paralelo con ella.
 */
export type BloqueoDelSuceso = "actualizar" | "compartir" | "documentos";

/**
 * Carga el suceso y exige el alcance del usuario sobre él; si no existe o no lo ve, 404 con el id pedido.
 *
 * Con bloqueo, primero autoriza sin bloquear y recién después bloquea y vuelve a autorizar con la fila bloqueada: quien
 * no tiene el suceso en su alcance no toma bloqueos sobre él ni espera los de otros (si esperara, la demora antes del
 * 404 le diría que el suceso existe y que alguien lo está editando; contrato 7.2.10.2).
 */
export async function sucesoAutorizado(
  db: Db | Trx,
  usuario: Usuario,
  accion: "leer" | "escribir",
  sucesoId: string,
  pedido: { tipo: string; id: string } = { tipo: SUCESO, id: sucesoId },
  bloqueo?: BloqueoDelSuceso,
): Promise<SucesoDelExpediente> {
  const autorizar = (suceso: SucesoDelExpediente | undefined) => {
    if (!suceso) throw noEncontrado(pedido.tipo, pedido.id);
    try {
      exigir(usuario, accion, alcanceDe(suceso));
    } catch (error) {
      // Lo que el usuario no ve se responde como inexistente, con el id que pidió (contrato 7.2.10.2).
      if (error instanceof ErrorDeDominio && error.estado === 404) throw noEncontrado(pedido.tipo, pedido.id);
      throw error;
    }
    return suceso;
  };
  const consulta = () => consultaDelSuceso(db).where("s.id", "=", sucesoId);
  const libre = autorizar(await consulta().executeTakeFirst());
  if (!bloqueo) return libre;
  const bloqueada =
    bloqueo === "actualizar"
      ? consulta().forUpdate()
      : bloqueo === "compartir"
        ? consulta().forKeyShare()
        : consulta().forNoKeyUpdate();
  return autorizar(await bloqueada.executeTakeFirst());
}

export const es404 = (error: unknown) => error instanceof ErrorDeDominio && error.estado === 404;

/** Los campos comunes de los eventos del suceso (SPEC.md). */
export const recursoDe = (s: SucesoDelExpediente) => ({
  sucesoId: s.id,
  numero: s.numero,
  empresaId: s.empresa_id,
  linea: s.linea,
  ramal: s.ramal,
  km: Number(s.km),
});
