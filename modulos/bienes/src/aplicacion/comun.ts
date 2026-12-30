// Lo que comparten los casos de uso que cuelgan de un bien (relevamiento y ocupación): cargar la raíz del bien con su
// versión vigente y autorizar a través de ella (contrato 7.2.10.2), y el límite de los listados.
import { condicionDeAlcance, type Kysely, sql, type Transaction } from "@crm/db";
import { type Accion, exigir, filtroDeAlcance, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, noEncontrado } from "@crm/nucleo";
import type { TablasDeBienes } from "../db/esquema.ts";
import { recursoDe } from "./bienes.ts";

export type Db = Kysely<TablasDeBienes>;
export type Trx = Transaction<TablasDeBienes>;

/** La raíz de un bien con lo que hace falta de su versión vigente para autorizar y validar. */
export type BienDeReferencia = {
  id: string;
  empresaId: string;
  linea: string;
  ramal: string | null;
  clase: string;
  tipo: string;
};

/**
 * Carga el bien (su raíz y su versión vigente) y exige la acción sobre su empresa, línea y ramal actuales. Si no existe
 * o es de otro alcance, 404 (`Bien`). Con `bloquear`, toma la raíz `FOR SHARE`: el bien no cambia de ubicación hasta el
 * fin de la transacción. Con `registro`, el 404 nombra ese registro (el relevamiento o la ocupación pedidos por id) y no
 * el bien: un usuario de otro alcance no se entera ni del id del bien ni de que el registro existe.
 */
export async function bienAutorizado(
  db: Db | Trx,
  usuario: Usuario,
  accion: Accion,
  bienId: string,
  opciones: { bloquear?: boolean; registro?: { tipo: string; id: string } } = {},
): Promise<BienDeReferencia> {
  const { registro } = opciones;
  const noEsta = () => (registro ? noEncontrado(registro.tipo, registro.id) : noEncontrado("Bien", bienId));
  let consulta = db
    .selectFrom("bienes.bienes as b")
    .innerJoin("bienes.versiones_bien as v", (j) =>
      j.onRef("v.bien_id", "=", "b.id").on(sql<boolean>`v.vigente_hasta is null`),
    )
    .select(["b.id", "b.empresa_id", "b.linea", "b.ramal", "v.clase", "v.tipo"])
    .where("b.id", "=", bienId);
  if (opciones.bloquear) consulta = consulta.forShare("b");
  const fila = await consulta.executeTakeFirst();
  if (!fila) throw noEsta();
  try {
    exigir(usuario, accion, recursoDe(fila.id, fila.empresa_id, fila));
  } catch (error) {
    if (error instanceof ErrorDeDominio && error.estado === 404) throw noEsta();
    throw error;
  }
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    linea: fila.linea,
    ramal: fila.ramal,
    clase: fila.clase,
    tipo: fila.tipo,
  };
}

/**
 * El alta toma la empresa del usuario autenticado, nunca del cuerpo (contrato 7.2.10.2): un registro que cuelga de un
 * bien es de la empresa del bien, así que solo lo carga alguien de esa empresa. Si no, 404 como fuera del alcance.
 */
export function exigirEmpresaDelUsuario(usuario: Usuario, bien: BienDeReferencia): string {
  if (usuario.empresa !== bien.empresaId) throw noEncontrado("Bien", bien.id);
  return usuario.empresa;
}

/** Condición del alcance de lectura del usuario sobre columnas `empresa_id`, `linea` y `ramal` de un alias. */
export const alcanceDeLectura = (usuario: Usuario) =>
  condicionDeAlcance(filtroDeAlcance(usuario, "leer"), { empresa: "empresa_id", linea: "linea", ramal: "ramal" });

/** Límite de un listado: 50 por omisión, hasta 200. */
export const limiteDeListado = (limite: number | undefined) => Math.min(Math.max(Math.trunc(limite ?? 50), 1), 200);

/** 409: otra persona cambió el registro mientras se editaba. */
export const registroCambiado = (que: string) =>
  new ErrorDeDominio({
    codigo: "conflicto",
    titulo: "El recurso cambió o ya existe",
    estado: 409,
    detalle: `Otra persona cambió ${que} mientras lo editabas: volvé a cargarlo`,
  });

/** Un `date` de PostgreSQL leído como texto (`::text`) o un `Date`, como AAAA-MM-DD. */
export const fechaDe = (valor: string | Date | null): string | null =>
  valor === null ? null : typeof valor === "string" ? valor.slice(0, 10) : valor.toISOString().slice(0, 10);

export const instante = (valor: Date | string) => new Date(valor).toISOString();

/**
 * El instante que guarda la fila de una evidencia. PostgreSQL admite unos que `Date` no puede dar (`infinity`, un año de
 * seis cifras): solo los pone quien reescribe la fila, y salen como texto, que no coincide con lo registrado. Si
 * lanzara, la verificación no podría decirlo (T1-372; contrato 5.4.2 y 9.6.7).
 */
export const instanteDeLaFila = (valor: Date | string | number): string => {
  const fecha = new Date(valor);
  return Number.isNaN(fecha.getTime()) ? String(valor) : fecha.toISOString();
};

/**
 * PostgreSQL cita los primeros caracteres de cada columna de la fila que rechaza (`detail`, y el texto cerca de la falla
 * en `where`), y ese error va entero al log. Con una fila que lleva el valor al azar de la huella, el error sale sin los
 * dos (T1-564; Ley 25.326, arts. 4 y 9): quedan el mensaje, el código, la tabla y la restricción.
 */
export async function sinCitarLaFila<T>(trabajo: Promise<T>): Promise<T> {
  try {
    return await trabajo;
  } catch (error) {
    if (error instanceof Error && "code" in error) Object.assign(error, { detail: undefined, where: undefined });
    throw error;
  }
}
