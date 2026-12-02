// Personas del suceso (T1-29; REQ-SUC-024; SO-001 IV.3.1.2 b; SO-PE-001 V.3.3.5 a V.3.3.8 y formulario /03; reglamento
// operativo arts. 403 y 406): testigos, víctimas, conductores de vehículos, quien socorrió y el personal lesionado, con
// nombre, documento, domicilio, teléfono y lesiones.
//
// Lo reservado (Ley 25.326): todo va a `personas_del_suceso` (comentario `reservado`, fuera de la exportación general),
// que este archivo solo escribe y cuenta: sus rutas no devuelven esos datos, a ningún rol (tampoco al concesionario). La
// auditoría y los eventos guardan solo el id y el rol, nunca el valor ni un SHA-256 simple (un DNI o un nombre se
// recuperan probando candidatos). Su lectura auditada con el rol de datos reservados está en `datosReservados.ts` (T1-87).
//
// Autorización por recurso (contrato 7.2.10.2): cada operación carga el suceso y llama `exigir`; lo que no se ve, 404.
import { auditar } from "@crm/auditoria";
import { enTransaccion, sql } from "@crm/db";
import { publicar } from "@crm/eventos";
import type { Usuario } from "@crm/identidad";
import { nuevoId } from "@crm/nucleo";
import { EVENTOS_DE_SUCESOS } from "../contratos.ts";
import type { TablasDeSucesos } from "../db/esquema.ts";
import { type DatosDePersona, type RolDePersona, validarPersona } from "../dominio/personas.ts";
import { actorDe, ahoraDe, conservarDe, type DependenciasDelPlan, iso } from "./comun.ts";
import { recursoDe, sucesoAutorizado } from "./delSuceso.ts";

export type NuevaPersona = DatosDePersona & { rol: RolDePersona };

/** Lo único que se devuelve de una persona registrada: su id y su rol. */
export type PersonaRegistrada = { id: string; sucesoId: string; rol: RolDePersona; registradaEn: string };

/** Cuántas personas hay, sin nada más (la usa la pantalla del expediente, T1-37). */
export type CantidadDePersonas = { sucesoId: string; testigos: number; victimas: number; lesiones: number };

const textoONulo = (valor: string | null | undefined) => (typeof valor === "string" && valor.trim()) || null;

/** Registra una persona del suceso en la tabla reservada. La respuesta, la auditoría y el evento llevan solo ids. */
export async function registrarPersona(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
  entrada: NuevaPersona,
): Promise<PersonaRegistrada> {
  return enTransaccion(deps.db, async (trx) => {
    const suceso = await sucesoAutorizado(trx, usuario, "escribir", sucesoId);
    validarPersona(entrada);
    const id = nuevoId("per");
    const ahora = ahoraDe(deps);
    await trx
      .insertInto("sucesos.personas_del_suceso")
      .values({
        id,
        suceso_id: sucesoId,
        rol: entrada.rol,
        nombre: textoONulo(entrada.nombre),
        documento: textoONulo(entrada.documento),
        legajo: textoONulo(entrada.legajo),
        domicilio: textoONulo(entrada.domicilio),
        contacto: textoONulo(entrada.contacto),
        lesiones: textoONulo(entrada.lesiones),
        conservar_hasta: conservarDe(deps),
        registrado_por: actorDe(usuario),
        registrado_en: ahora,
        actualizado_en: ahora,
      })
      .execute();
    await auditar<TablasDeSucesos>(trx, {
      actor: actorDe(usuario),
      accion: "crear",
      recurso: `sucesos.persona/${id}`,
      // Ley 25.326: solo el id y el rol; ni el dato ni su huella.
      despues: { id, sucesoId, rol: entrada.rol, reservado: true },
    });
    await publicar(trx, {
      ...EVENTOS_DE_SUCESOS.personaRegistrada,
      datos: { ...recursoDe(suceso), personaId: id, rol: entrada.rol },
    });
    return { id, sucesoId, rol: entrada.rol, registradaEn: iso(ahora) };
  });
}

/** REQ-SUC-024: cuántos testigos, víctimas y personas con lesiones registradas tiene el suceso. */
export async function cantidadDePersonas(
  deps: DependenciasDelPlan,
  usuario: Usuario,
  sucesoId: string,
): Promise<CantidadDePersonas> {
  await sucesoAutorizado(deps.db, usuario, "leer", sucesoId);
  const fila = await deps.db
    .selectFrom("sucesos.personas_del_suceso")
    .select([
      sql<number>`count(*) filter (where rol = 'testigo')::int`.as("testigos"),
      sql<number>`count(*) filter (where rol = 'victima')::int`.as("victimas"),
      sql<number>`count(*) filter (where btrim(coalesce(lesiones, '')) <> '')::int`.as("lesiones"),
    ])
    .where("suceso_id", "=", sucesoId)
    .executeTakeFirstOrThrow();
  return { sucesoId, testigos: fila.testigos, victimas: fila.victimas, lesiones: fila.lesiones };
}
