import { describe, expect, it } from "vitest";
import {
  type AvisoDeOperacion,
  esAlcanceLimitado,
  explicarCausa,
  explicarCierre,
  explicarFallaDelCierre,
  explicarResolucion,
  explicarTipo,
  fechaYHora,
  sinRevisarHaceMasDeUnaHora,
  unirPaginas,
} from "./avisosDeOperacion.ts";
import { ErrorConCodigo } from "./errores.ts";

const aviso = (cambios: Partial<AvisoDeOperacion> = {}): AvisoDeOperacion => ({
  id: "avi_1",
  tipo: "resto-de-exportacion-sin-borrar",
  maquina: "worker-1",
  disco: "disco-0001",
  ruta: "/datos/tmp/x",
  codigo: "EACCES",
  desde: "2026-12-30T10:00:00.000Z",
  ultimaRevision: "2026-12-30T12:00:00.000Z",
  resueltoEn: null,
  resolucion: null,
  cerradoPor: null,
  ...cambios,
});

describe("ADR 0024: la última revisión de un aviso abierto", () => {
  const leido = (consultadoEn: string, cambios?: Partial<AvisoDeOperacion>) => ({ ...aviso(cambios), consultadoEn });

  it("con una hora justa todavía no avisa, y con un milisegundo más, sí", () => {
    expect(sinRevisarHaceMasDeUnaHora(leido("2026-12-30T13:00:00.000Z"))).toBe(false);
    expect(sinRevisarHaceMasDeUnaHora(leido("2026-12-30T13:00:00.001Z"))).toBe(true);
  });

  it("de uno resuelto no avisa nunca: ya nadie lo revisa", () => {
    const resuelto = { resueltoEn: "2026-12-30T12:00:00.000Z" };
    expect(sinRevisarHaceMasDeUnaHora(leido("2027-01-05T00:00:00.000Z", resuelto))).toBe(false);
  });
});

describe("las páginas de avisos", () => {
  it("de un aviso que viene dos veces vale la última, y cada uno guarda la hora de su página", () => {
    const resuelto = aviso({ resueltoEn: "2026-12-30T12:30:00.000Z", resolucion: "ya-no-esta" });
    const unidos = unirPaginas([
      { avisos: [aviso(), aviso({ id: "avi_2" })], siguiente: "x", consultadoEn: "2026-12-30T12:10:00.000Z" },
      { avisos: [resuelto], siguiente: null, consultadoEn: "2026-12-30T12:40:00.000Z" },
    ]);
    expect(unidos.map((a) => [a.id, a.resueltoEn, a.consultadoEn])).toEqual([
      ["avi_2", null, "2026-12-30T12:10:00.000Z"],
      ["avi_1", "2026-12-30T12:30:00.000Z", "2026-12-30T12:40:00.000Z"],
    ]);
  });
});

describe("los códigos en palabras", () => {
  it("dice qué pasó, por qué, cómo se resolvió y quién lo cerró", () => {
    expect(explicarTipo("resto-de-exportacion-sin-borrar").titulo).toBe("Quedó una carpeta de exportación sin borrar");
    expect(explicarTipo("carpeta-de-exportacion-ilegible").titulo).toBe(
      "No se pudo revisar la carpeta de exportaciones",
    );
    expect(explicarCausa("EACCES")).toBe("El sistema no tiene permiso sobre la carpeta");
    expect(explicarResolucion("ya-no-esta")).toBe("El sistema volvió a revisar y el problema ya no está");
    expect(explicarResolucion("carpeta-borrada-a-mano")).toBe("Se borró la carpeta");
    expect(explicarResolucion("volumen-destruido")).toBe("Se destruyó el disco");
    expect(explicarCierre("sistema:operacion", "u-1")).toBe("El sistema, solo");
    expect(explicarCierre("usuario:u-1", "u-1")).toBe("Vos");
    expect(explicarCierre("usuario:u-2", "u-1")).toBe("Otra persona, con el usuario u-2");
  });

  it("uno que la pantalla no conoce se muestra con su código, no se esconde", () => {
    expect(explicarTipo("otro-tipo").texto).toBe("La pantalla todavía no sabe explicar este aviso: otro-tipo.");
    expect(explicarTipo("constructor").titulo).toBe("Hay un problema en una máquina");
    expect(explicarCausa("SIN_CODIGO")).toBe("La máquina no dio una causa conocida");
    expect(explicarResolucion("otra-forma")).toBe("otra-forma");
  });

  it("las horas van en la de Argentina, con el año, aunque el navegador esté en otra zona", () => {
    expect(fechaYHora("2027-01-01T02:05:00.000Z")).toBe("31/12/2026 23:05");
    expect(fechaYHora("2027-01-01T03:00:00.000Z")).toBe("01/01/2027 00:00");
  });
});

describe("lo que contesta la API", () => {
  it("solo el 404 del alcance es «no ves toda la concesión»: el de una ruta que no existe es una falla", () => {
    expect(esAlcanceLimitado(new ErrorConCodigo(404, "no-encontrado", ""))).toBe(true);
    expect(esAlcanceLimitado(new ErrorConCodigo(404, "http-404", ""))).toBe(false);
  });

  it.each([
    [503, "auditoria-ocupada", "No se cerró: la auditoría está ocupada", false],
    [503, null, "No sabemos si se cerró", false],
    [500, "error-interno", "No sabemos si se cerró", false],
    [0, null, "No sabemos si se cerró", false],
    [409, "conflicto", "Este aviso ya estaba resuelto", true],
    [404, "no-encontrado", "No se cerró: no encontramos el aviso", true],
    [403, "prohibido", "No se cerró: tu usuario no puede hacerlo", true],
    [422, "motivo-invalido", "No se cerró: la API rechazó el pedido", false],
  ])("un cierre que da %s (%s) dice «%s»", (estado, codigo, titulo, sigueIgual) => {
    expect(explicarFallaDelCierre(new ErrorConCodigo(estado, codigo, "m"))).toMatchObject({ titulo, sigueIgual });
  });
});
