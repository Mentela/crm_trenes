// Lo que cambia durante toda la concesión, por HTTP (T1-422; contrato 7.4, 21.1 y 21.2; anexo IV 5.3.3): la situación de un
// tramo, sus responsables, el eje de un ramal y las acciones legales por un paso a nivel. El concesionario, con su alcance,
// antes y después del Acta de TdP. Nada cambia la extensión de la concesión ni lo ya congelado (contrato 5.4.2).
//
// Lo que lleva un cambio lleva su motivo, que queda como fundamento (REQ-RED-033), y no rige desde después de hoy. Anular
// una asignación cargada por error es de la carga inicial: hasta el acta, y tampoco con una pendiente.
import type { Transaction } from "@crm/db";
import type { Usuario } from "@crm/identidad";
import { conflicto, relojDelSistema } from "@crm/nucleo";
import type { AccionLegalDePaso, DatosResponsableDadoDeBaja, EjeDelRamal, ResponsableDeLaRed } from "../contratos.ts";
import type { DatosDeEje } from "../dominio/eje.ts";
import type { DatosDeResponsable } from "../dominio/responsables.ts";
import type { DatosDeCambioDeSituacion } from "../dominio/situacion.ts";
import type { DatosDelCambio, FechaCivil } from "../dominio/vigencia.ts";
import { cargar, situacionPedida, ubicarRamal, ubicarTramo } from "./cargaInicial.ts";
import { historiaLegalDelPasoANivel, registrarAccionLegalDePaso } from "./condicionLegal.ts";
import { corregir, escribirEnLaRed, ubicarPaso } from "./correcciones.ts";
import { registrarEjeDeRamal } from "./eje.ts";
import {
  contextoDe,
  type DependenciasDeEscritura,
  exigirMotivo,
  type TablasDeEscritura,
  ubicarSinDelatar,
} from "./escrituraDelUsuario.ts";
import { type ConNumeracion, exigirNumeracionLeida } from "./numeracionLeida.ts";
import { anularResponsable, asignarResponsable, darDeBajaResponsable, ubicarResponsable } from "./responsables.ts";
import { exigirSinActaPendiente } from "./tramosMalCargados.ts";

type Trx = Transaction<TablasDeEscritura>;
type Deps = DependenciasDeEscritura;
/** El motivo va en lugar del fundamento. */
type ConMotivo<T> = Omit<T, "fundamento"> & { motivo: string };

const sinDelatar =
  <D extends { linea: string; ramal: string }>(
    deps: Deps,
    usuario: Usuario,
    que: string,
    ubicar: (trx: Trx) => Promise<D>,
  ) =>
  (trx: Trx) =>
    ubicarSinDelatar(usuario, deps.empresaConcesionaria, que, () => ubicar(trx));

const enElRamal = (deps: Deps, usuario: Usuario, ramal: string) =>
  sinDelatar(deps, usuario, `el ramal ${ramal}`, (trx) => ubicarRamal(trx, ramal));
const deLaAsignacion = (deps: Deps, usuario: Usuario, id: string) =>
  sinDelatar(deps, usuario, `la asignación ${id}`, (trx) => ubicarResponsable(trx, id));

const relojDe = (deps: Deps) => deps.reloj ?? relojDelSistema;

/** REQ-RED-005: la situación de un tramo, con su causa, el acto y, si vuelve a operar, la habilitación de la obra. */
export const cambiarSituacionDelTramo = (
  deps: Deps,
  usuario: Usuario,
  { motivo, ...entrada }: ConMotivo<DatosDeCambioDeSituacion> & { tramoId: string },
) =>
  corregir(
    deps,
    usuario,
    { motivo, ...entrada },
    sinDelatar(deps, usuario, `el tramo ${entrada.tramoId}`, (trx) => ubicarTramo(trx, entrada.tramoId)),
    (trx, _donde, fundamento) => situacionPedida(trx, { ...entrada, fundamento }, contextoDe(usuario), relojDe(deps)),
  );

/** REQ-RED-006: un responsable de unos km, con el instrumento y, si es un subcontratista, la autorización del Concedente. */
export const asignarResponsableDelRamal = (
  deps: Deps,
  usuario: Usuario,
  { motivo, numeracion, ...entrada }: ConMotivo<DatosDeResponsable> & ConNumeracion,
): Promise<Omit<ResponsableDeLaRed, "cambio">> =>
  corregir(
    deps,
    usuario,
    { motivo, ...entrada },
    enElRamal(deps, usuario, entrada.ramal),
    async (trx, _donde, fundamento) => {
      const { cambio: _cambio, ...responsable } = await asignarResponsable(
        trx,
        { ...entrada, fundamento },
        contextoDe(usuario),
        relojDe(deps),
        { numeracion },
      );
      return responsable;
    },
  );

/** REQ-RED-006: el fin de una asignación. Si ya tenía uno, solo lo adelanta. */
export const darDeBajaResponsableDelRamal = (
  deps: Deps,
  usuario: Usuario,
  { motivo, ...entrada }: ConMotivo<DatosDelCambio> & { responsableId: string },
): Promise<Omit<DatosResponsableDadoDeBaja, "cambio" | "baja">> =>
  corregir(
    deps,
    usuario,
    { motivo, ...entrada } as { motivo: string; vigenteDesde?: FechaCivil },
    deLaAsignacion(deps, usuario, entrada.responsableId),
    async (trx, _donde, fundamento) => {
      const pedida = { ...entrada, fundamento } as DatosDelCambio & { responsableId: string };
      const conBaja = await darDeBajaResponsable(trx, pedida, contextoDe(usuario), relojDe(deps));
      const { cambio: _cambio, baja: _baja, ...responsable } = conBaja;
      return responsable;
    },
  );

/** REQ-RED-006; contrato 5.4.2: una asignación que nunca tuvo que estar. Hasta el Acta de TdP. */
export const anularResponsableMalCargado = (
  deps: Deps,
  usuario: Usuario,
  entrada: { responsableId: string; motivo: string },
): Promise<Omit<ResponsableDeLaRed, "cambio">> => {
  const { responsableId } = entrada;
  return cargar(
    deps,
    usuario,
    entrada,
    deLaAsignacion(deps, usuario, responsableId),
    async (trx, contexto, reloj) => {
      const motivo = exigirMotivo(entrada.motivo);
      await exigirSinActaPendiente(trx, (await ubicarResponsable(trx, responsableId)).linea);
      const { cambio: _cambio, ...anulada } = await anularResponsable(trx, { responsableId, motivo }, contexto, reloj);
      return anulada;
    },
    { despuesDelActa: "/red/cambios/bajas-de-responsables" },
  );
};

/** REQ-RED-024: el eje de un ramal. El km de sus extremos se lee como los demás (T1-560). */
export const registrarEjeDelRamal = (
  deps: Deps,
  usuario: Usuario,
  { motivo, numeracion, ...entrada }: DatosDeEje & ConMotivo<DatosDelCambio> & ConNumeracion,
): Promise<Omit<EjeDelRamal, "cambio">> =>
  corregir(
    deps,
    usuario,
    { motivo, ...entrada } as { motivo: string; vigenteDesde?: FechaCivil },
    enElRamal(deps, usuario, entrada.ramal),
    async (trx, { ramal }, fundamento) => {
      const pedido = { ...entrada, fundamento } as DatosDeEje & DatosDelCambio;
      const { cambio: _cambio, ...eje } = await registrarEjeDeRamal(trx, pedido, contextoDe(usuario), relojDe(deps));
      // Después de validar desde cuándo rige. Si es vieja, la transacción deshace el eje.
      await exigirNumeracionLeida(trx, ramal, { numeracion }, eje.vigenteDesde);
      return eje;
    },
  );

export type EntradaDeAccionLegal = { pasoANivelId: string; fecha: FechaCivil; tipo: string; constancia: string };

/**
 * REQ-RED-014; anexo IV 5.3.3: una acción legal iniciada por un cruce, que desde su fecha lo saca de los expuestos a la
 * multa. No es un cambio de la red: la respalda su constancia, no un motivo. La misma dos veces responde 409, porque no se
 * borra. Devuelve qué se registró, sin los textos (Ley 25.326).
 */
export const registrarAccionLegalDelPaso = (
  deps: Deps,
  usuario: Usuario,
  entrada: EntradaDeAccionLegal,
): Promise<Pick<AccionLegalDePaso, "accionId" | "pasoANivelId" | "fecha">> =>
  escribirEnLaRed(
    deps,
    usuario,
    entrada,
    sinDelatar(deps, usuario, `el paso a nivel ${entrada.pasoANivelId}`, (trx) =>
      ubicarPaso(trx, entrada.pasoANivelId),
    ),
    async (trx) => {
      const { acciones } = await historiaLegalDelPasoANivel(trx, entrada);
      const repetida = acciones.find(
        (a) =>
          a.fecha === entrada.fecha && a.tipo === entrada.tipo.trim() && a.constancia === entrada.constancia.trim(),
      );
      if (repetida) throw conflicto(`Esa acción legal ya está registrada: es la ${repetida.accionId}`);
      const { accionId, pasoANivelId, fecha } = await registrarAccionLegalDePaso(
        trx,
        entrada,
        contextoDe(usuario),
        relojDe(deps),
      );
      return { accionId, pasoANivelId, fecha };
    },
  );
