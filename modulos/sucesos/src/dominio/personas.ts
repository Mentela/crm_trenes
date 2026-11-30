// Personas del suceso (SO-001 IV.3.1.2 b; SO-PE-001 V.3.3.5 a V.3.3.8 y formulario /03; reglamento operativo arts. 403
// y 406; REQ-SUC-024): se identifica a testigos, víctimas, conductores de vehículos y a quien socorrió, con nombre,
// documento, domicilio y teléfono, y se registran las lesiones. Son datos personales reservados (Ley 25.326).
import { ErrorDeDominio } from "@crm/nucleo";

/** Los roles que se cargan acá. El conductor y el jefe de tren los carga el alta del suceso (uno por rol). */
export const ROLES_DE_PERSONA = ["testigo", "victima", "conductor_vehiculo", "socorrista", "personal"] as const;

export type RolDePersona = (typeof ROLES_DE_PERSONA)[number];

export type DatosDePersona = {
  nombre?: string | null;
  documento?: string | null;
  /** Del personal propio lesionado. */
  legajo?: string | null;
  domicilio?: string | null;
  /** Teléfono u otro contacto. */
  contacto?: string | null;
  lesiones?: string | null;
};

const lleno = (valor: string | null | undefined) => typeof valor === "string" && valor.trim() !== "";

/** SO-PE-001 V.3.3.5 a V.3.3.8: la persona queda identificada por su nombre, su documento o su legajo. */
export function validarPersona(persona: DatosDePersona): void {
  if (!lleno(persona.nombre) && !lleno(persona.documento) && !lleno(persona.legajo)) {
    throw new ErrorDeDominio({
      codigo: "validacion",
      titulo: "La persona no está identificada",
      errores: [{ campo: "nombre", mensaje: "Identificá a la persona con su nombre, su documento o su legajo" }],
    });
  }
}
