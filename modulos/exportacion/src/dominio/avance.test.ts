// Reglas puras del avance del pedido por el trabajo y de la descarga (T1-149; REQ-PLA-011; técnico 9.2.6; ADR 0016):
// qué pedido se exporta, qué guarda `listo`, el motivo de la falla, cuándo vence y la única excepción `listo` →
// `fallido` (archivo no disponible), modelada aparte de la tabla de transiciones.
import { describe, expect, it } from "vitest";
import {
  algunTrabajoVivo,
  ESTADOS_DEL_TRABAJO,
  MOTIVO_ARCHIVO_NO_DISPONIBLE,
  motivoParaNoExportar,
  puedeFallarPorArchivo,
  validarArchivoListo,
  validarMotivoDeFalla,
  vencio,
} from "./avance.ts";
import { ESTADOS_DEL_PEDIDO, type EstadoDelPedido, puedePasar } from "./pedido.ts";

const AHORA = new Date("2026-12-02T12:00:00.000Z");
const MANANA = new Date("2026-12-03T12:00:00.000Z");

describe("qué pedido se exporta", () => {
  const pedido = (estado: EstadoDelPedido, resueltoPor: string | null = "u-beto") => ({
    estado,
    pedidoPor: "u-ana",
    resueltoPor,
  });

  it("REQ-PLA-011: un pedido `aprobado` o `en-curso` resuelto por otra persona se exporta", () => {
    expect(motivoParaNoExportar(pedido("aprobado"))).toBeNull();
    expect(motivoParaNoExportar(pedido("en-curso"))).toBeNull();
  });

  it("REQ-PLA-011: uno sin aprobar, rechazado o ya terminado no se exporta, con su motivo", () => {
    expect(motivoParaNoExportar(pedido("pedido", null))).toBe("sin-aprobar");
    expect(motivoParaNoExportar(pedido("rechazado"))).toBe("rechazado");
    for (const estado of ["listo", "fallido", "vencido"] as const) {
      expect(motivoParaNoExportar(pedido(estado)), estado).toBe(`ya-terminado:${estado}`);
    }
  });

  it("REQ-PLA-011: uno resuelto por quien lo pidió (aun con una variante del id) o sin resolutor no se exporta", () => {
    expect(motivoParaNoExportar(pedido("aprobado", "u-ana"))).toBe("sin-cuatro-ojos");
    expect(motivoParaNoExportar(pedido("en-curso", " U-Ana "))).toBe("sin-cuatro-ojos");
    expect(motivoParaNoExportar(pedido("aprobado", null))).toBe("sin-cuatro-ojos");
  });
});

describe("listo", () => {
  const archivo = { clave: "exportaciones/x.tar", version: "v1", manifiesto: { archivos: [] }, venceEl: MANANA };

  it("REQ-PLA-011: guarda clave, versión, manifiesto y `venceEl`, sin espacios al borde", () => {
    expect(validarArchivoListo({ ...archivo, clave: " exportaciones/x.tar " }, AHORA)).toEqual(archivo);
  });

  it("REQ-PLA-011: sin manifiesto, sin `venceEl`, con un `venceEl` inválido o ya pasado, o sin clave o versión falla con 422", () => {
    const incompletos: [string, unknown][] = [
      ["manifiesto", { ...archivo, manifiesto: undefined }],
      ["manifiesto", { ...archivo, manifiesto: null }],
      ["manifiesto", { ...archivo, manifiesto: [] }],
      ["venceEl", { ...archivo, venceEl: undefined }],
      ["venceEl", { ...archivo, venceEl: new Date("no") }],
      ["venceEl", { ...archivo, venceEl: AHORA }],
      ["clave", { ...archivo, clave: "  " }],
      ["version", { ...archivo, version: undefined }],
      ["clave", { ...archivo, clave: "x".repeat(1025) }],
    ];
    for (const [campo, entrada] of incompletos) {
      expect(() => validarArchivoListo(entrada as never, AHORA), campo).toThrow(
        expect.objectContaining({
          codigo: "archivo-incompleto",
          estado: 422,
          errores: [expect.objectContaining({ campo })],
        }),
      );
    }
  });
});

describe("fallido", () => {
  it("REQ-PLA-011: la falla lleva su motivo, sin espacios al borde y hasta 4000 caracteres", () => {
    expect(validarMotivoDeFalla("  Sin espacio en el almacén ")).toBe("Sin espacio en el almacén");
    for (const motivo of [undefined, null, "", "  ", "x".repeat(4001)]) {
      expect(() => validarMotivoDeFalla(motivo), String(motivo)).toThrow(
        expect.objectContaining({ codigo: "motivo-obligatorio", estado: 422 }),
      );
    }
  });

  it("REQ-PLA-011: `listo` → `fallido` solo por archivo no disponible, con el motivo exacto, y aparte de la tabla", () => {
    expect(MOTIVO_ARCHIVO_NO_DISPONIBLE).toBe("archivo-no-disponible");
    expect(puedeFallarPorArchivo("listo", "archivo-no-disponible")).toBe(true);
    for (const motivo of ["archivo-no-disponible ", "Archivo-No-Disponible", "Sin espacio en el almacén", null]) {
      expect(puedeFallarPorArchivo("listo", motivo), String(motivo)).toBe(false);
    }
    for (const estado of ESTADOS_DEL_PEDIDO.filter((e) => e !== "listo")) {
      expect(puedeFallarPorArchivo(estado, "archivo-no-disponible"), estado).toBe(false);
    }
    // La tabla de transiciones no cambia: `marcarFallido` sigue sin aceptar un pedido ya entregado.
    expect(puedePasar("listo", "fallido")).toBe(false);
  });
});

describe("vencimiento", () => {
  it("REQ-PLA-011: vence en el instante, no por día: igual o anterior a ahora venció, un instante después no", () => {
    expect(vencio(AHORA, AHORA)).toBe(true);
    expect(vencio(new Date(AHORA.getTime() - 1), AHORA)).toBe(true);
    expect(vencio(new Date(AHORA.getTime() + 1), AHORA)).toBe(false);
  });
});

describe("si el trabajo del pedido sigue vivo en la cola (T1-263)", () => {
  it("REQ-PLA-011: los estados son los de pg-boss 12.38.1 (`JOB_STATES`)", () => {
    expect(ESTADOS_DEL_TRABAJO).toEqual(["created", "retry", "active", "completed", "failed", "cancelled"]);
  });

  it("REQ-PLA-011: `created`, `retry` y `active` están vivos; `completed`, `failed` y `cancelled` no; sin trabajos, no", () => {
    for (const vivo of ["created", "retry", "active"] as const) expect(algunTrabajoVivo([vivo])).toBe(true);
    for (const terminado of ["completed", "failed", "cancelled"] as const) {
      expect(algunTrabajoVivo([terminado])).toBe(false);
    }
    expect(algunTrabajoVivo([])).toBe(false);
  });

  it("REQ-PLA-011: mira la lista entera: alcanza uno vivo, esté donde esté", () => {
    expect(algunTrabajoVivo(["completed", "retry"])).toBe(true);
    expect(algunTrabajoVivo(["retry", "completed"])).toBe(true);
    expect(algunTrabajoVivo(["failed", "cancelled", "completed", "active"])).toBe(true);
    expect(algunTrabajoVivo(["completed", "failed"])).toBe(false);
    expect(algunTrabajoVivo(["completed", "failed", "cancelled"])).toBe(false);
  });

  it("REQ-PLA-011: un estado que no conoce (otra versión de pg-boss) cuenta como vivo: ante la duda no se falla", () => {
    expect(algunTrabajoVivo(["completed", "desconocido" as never])).toBe(true);
  });
});
