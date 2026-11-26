import { SIN_RESTRICCION as SIN_RESTRICCION_IDENTIDAD, type Usuario } from "@crm/identidad";
import { USUARIOS_DE_EJEMPLO } from "@crm/identidad/pruebas";
import { describe, expect, it } from "vitest";
import {
  type AlcancePermitido,
  filtrarOpciones,
  LINEAS,
  opcionesDeAlcance,
  opcionVigente,
  SIN_ALCANCE,
  SIN_RESTRICCION,
  textoDeMiga,
} from "./alcance.ts";

/**
 * El alcance del usuario de prueba de @crm/identidad, como lo pasa la web al contexto de sesión. Leerlo del token de
 * Keycloak (`alcanceDesdeToken`) queda en apps/web, que lo prueba contra estos mismos usuarios.
 */
const alcanceDe = (usuario: Usuario): AlcancePermitido => ({
  lineas: usuario.alcance.lineas,
  ramales: usuario.alcance.ramales,
});

/** Las opciones como se leen en la lista: «Línea · Ramal». */
const leer = (permitido: AlcancePermitido) =>
  opcionesDeAlcance(permitido).opciones.map((o) => `${o.texto} · ${o.detalle}`);

describe("alcance permitido", () => {
  it("usa el mismo valor «sin restricción» que @crm/identidad", () => {
    expect(SIN_RESTRICCION).toBe(SIN_RESTRICCION_IDENTIDAD);
  });
});

describe("opciones del selector de alcance", () => {
  it("REQ-PLA-006: la CNRT y el concesionario ven todas las líneas, sin ramales de ejemplo", () => {
    for (const usuario of [USUARIOS_DE_EJEMPLO.cnrt, USUARIOS_DE_EJEMPLO.concesionario]) {
      expect(leer(alcanceDe(usuario))).toEqual([
        "Todas las líneas · Todos los ramales",
        "Belgrano · Todos los ramales",
        "San Martín · Todos los ramales",
        "Urquiza · Todos los ramales",
      ]);
      // Hasta que exista GET /red/ramales no se elige ramal: el selector lo dice.
      expect(opcionesDeAlcance(alcanceDe(usuario)).ramalesPendientes).toBe(true);
    }
  });

  it("REQ-PLA-006: el subcontratista solo ve su línea y su ramal", () => {
    const { opciones, ramalesPendientes } = opcionesDeAlcance(alcanceDe(USUARIOS_DE_EJEMPLO.subcontratista));
    expect(opciones.map((o) => `${o.texto} · ${o.detalle}`)).toEqual(["Belgrano · Ramal C3"]);
    expect(opciones[0]).toMatchObject({ linea: "belgrano", ramal: "C3", sigla: "LB" });
    expect(ramalesPendientes).toBe(false);
  });

  it("REQ-PLA-006: el operador ve solo sus líneas, juntas o de a una", () => {
    expect(leer(alcanceDe(USUARIOS_DE_EJEMPLO.operador))).toEqual([
      "Todas tus líneas · Todos los ramales",
      "Belgrano · Todos los ramales",
      "Urquiza · Todos los ramales",
    ]);
  });

  it("con varios ramales asignados ofrece cada uno y todos juntos, en cada línea suya", () => {
    expect(leer({ lineas: ["urquiza"], ramales: ["U1", "U2"] })).toEqual([
      "Urquiza · Todos tus ramales",
      "Urquiza · Ramal U1",
      "Urquiza · Ramal U2",
    ]);
  });

  it("ignora líneas que no son de la concesión y sin líneas no ofrece nada", () => {
    expect(leer({ lineas: ["roca", "urquiza"], ramales: SIN_RESTRICCION })).toEqual(["Urquiza · Todos los ramales"]);
    expect(opcionesDeAlcance(SIN_ALCANCE)).toEqual({ opciones: [], ramalesPendientes: false });
  });

  it("cada línea tiene su sigla y «todas» se abrevia «Todas»", () => {
    expect(LINEAS.map((l) => l.sigla)).toEqual(["LB", "LSM", "LU"]);
    const siglas = opcionesDeAlcance({ lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION }).opciones.map(
      (o) => o.sigla,
    );
    expect(siglas).toEqual(["Todas", "LB", "LSM", "LU"]);
  });

  it("las claves son únicas", () => {
    const { opciones } = opcionesDeAlcance({ lineas: SIN_RESTRICCION, ramales: ["A", "B"] });
    expect(new Set(opciones.map((o) => o.clave)).size).toBe(opciones.length);
  });
});

describe("búsqueda en el selector", () => {
  const { opciones } = opcionesDeAlcance({ lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION });
  const textos = (consulta: string) => filtrarOpciones(opciones, consulta).map((o) => o.texto);

  it("ignora tildes y mayúsculas", () => {
    expect(textos("san martin")).toEqual(["San Martín"]);
    expect(textos("MARTÍN")).toEqual(["San Martín"]);
  });

  it("busca también por la sigla y por cada palabra", () => {
    expect(textos("lu")).toEqual(["Urquiza"]);
    expect(textos("  todas   lineas ")).toEqual(["Todas las líneas"]);
  });

  it("sin consulta muestra todo; sin coincidencias, nada", () => {
    expect(filtrarOpciones(opciones, "")).toEqual(opciones);
    expect(filtrarOpciones(opciones, "roca")).toEqual([]);
  });
});

describe("alcance vigente", () => {
  const { opciones } = opcionesDeAlcance({ lineas: SIN_RESTRICCION, ramales: SIN_RESTRICCION });

  it("respeta lo elegido si sigue siendo una opción", () => {
    expect(opcionVigente({ linea: "urquiza", ramal: null }, opciones)?.texto).toBe("Urquiza");
  });

  it("vuelve a la primera opción si lo guardado ya no se puede elegir o no tiene forma", () => {
    expect(opcionVigente({ linea: "roca", ramal: null }, opciones)?.texto).toBe("Todas las líneas");
    expect(opcionVigente({ linea: "belgrano", ramal: "C3" }, opciones)?.texto).toBe("Todas las líneas");
    expect(opcionVigente("basura", opciones)?.texto).toBe("Todas las líneas");
    expect(opcionVigente(null, opciones)?.texto).toBe("Todas las líneas");
    expect(opcionVigente({ linea: 3 }, opciones)?.texto).toBe("Todas las líneas");
  });

  it("sin opciones no hay alcance", () => {
    expect(opcionVigente({ linea: "urquiza", ramal: null }, [])).toBeNull();
  });

  it("el alcance encabeza las migas: la línea y, si hay, el ramal", () => {
    const [todas, belgrano] = opciones;
    expect(textoDeMiga(todas ?? null)).toBe("Todas las líneas");
    expect(textoDeMiga(belgrano ?? null)).toBe("Belgrano");
    const [conRamal] = opcionesDeAlcance({ lineas: ["belgrano"], ramales: ["C3"] }).opciones;
    expect(textoDeMiga(conRamal ?? null)).toBe("Belgrano · Ramal C3");
    expect(textoDeMiga(null)).toBe("Sin líneas asignadas");
  });
});
