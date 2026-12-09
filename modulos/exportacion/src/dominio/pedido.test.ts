// Estados del pedido de exportación completa y regla de cuatro ojos (técnico 9.2.6; plan/decisiones.md). La tabla de
// transiciones es la misma que hace cumplir el trigger de 0002-pedidos.sql: este test recorre todas las combinaciones.
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  ESTADOS_DEL_PEDIDO,
  ESTADOS_FINALES,
  type EstadoDelPedido,
  esEstadoDelPedido,
  puedePasar,
  validarCuatroOjos,
  validarMotivoDeRechazo,
  validarNuevoPedido,
  validarSubDelUsuario,
  validarTransicion,
} from "./pedido.ts";

/** Las únicas transiciones válidas, escritas aparte de la implementación para que el test no la repita. */
const VALIDAS = new Set([
  "pedido→aprobado",
  "pedido→rechazado",
  "aprobado→en-curso",
  "aprobado→fallido",
  "en-curso→en-curso",
  "en-curso→listo",
  "en-curso→fallido",
  "listo→vencido",
]);

describe("estados del pedido de exportación", () => {
  it("REQ-PLA-011: son los siete del ADR 0016, y rechazado, fallido y vencido son finales", () => {
    expect([...ESTADOS_DEL_PEDIDO]).toEqual([
      "pedido",
      "aprobado",
      "rechazado",
      "en-curso",
      "listo",
      "fallido",
      "vencido",
    ]);
    expect([...ESTADOS_FINALES].sort()).toEqual(["fallido", "rechazado", "vencido"]);
    expect(esEstadoDelPedido("listo")).toBe(true);
    expect(esEstadoDelPedido("borrado")).toBe(false);
  });

  it("REQ-PLA-011: recorre todas las combinaciones: solo pasan las transiciones válidas, nunca hacia atrás", () => {
    for (const desde of ESTADOS_DEL_PEDIDO) {
      for (const hacia of ESTADOS_DEL_PEDIDO) {
        const valida = VALIDAS.has(`${desde}→${hacia}`);
        expect(puedePasar(desde, hacia), `${desde} → ${hacia}`).toBe(valida);
        if (valida) {
          expect(() => validarTransicion(desde, hacia)).not.toThrow();
        } else {
          expect(() => validarTransicion(desde, hacia), `${desde} → ${hacia}`).toThrow(
            expect.objectContaining({ codigo: "transicion-invalida", estado: 409 }),
          );
        }
      }
    }
  });

  it("REQ-PLA-011: un estado final no pasa a ningún otro, y fallido solo llega desde aprobado o en curso", () => {
    for (const final of ESTADOS_FINALES) {
      expect(ESTADOS_DEL_PEDIDO.filter((hacia) => puedePasar(final, hacia))).toEqual([]);
    }
    expect(ESTADOS_DEL_PEDIDO.filter((desde) => puedePasar(desde, "fallido"))).toEqual(["aprobado", "en-curso"]);
  });

  it("el error de una transición inválida dice desde dónde y hacia dónde", () => {
    try {
      validarTransicion("listo", "en-curso" satisfies EstadoDelPedido);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ErrorDeDominio);
      expect((error as ErrorDeDominio).message).toContain("listo → en-curso");
    }
  });
});

describe("cuatro ojos", () => {
  const pedido = { id: "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b", pedidoPor: "usuario:ana", empresaId: "concesionaria" };

  it("REQ-PLA-011: otra persona de la misma empresa puede aprobar o rechazar el pedido", () => {
    expect(() => validarCuatroOjos(pedido, { usuarioId: "usuario:beto", empresaId: "concesionaria" })).not.toThrow();
  });

  it("REQ-PLA-011: quien pidió no aprueba ni rechaza su propio pedido", () => {
    expect(() => validarCuatroOjos(pedido, { usuarioId: "usuario:ana", empresaId: "concesionaria" })).toThrow(
      expect.objectContaining({ codigo: "cuatro-ojos", estado: 403 }),
    );
  });

  it("REQ-PLA-011: nadie de otra empresa resuelve el pedido, ni se confirma que existe", () => {
    expect(() => validarCuatroOjos(pedido, { usuarioId: "usuario:beto", empresaId: "otra" })).toThrow(
      expect.objectContaining({ codigo: "no-encontrado", estado: 404, message: pedido.id }),
    );
  });
});

describe("cuatro ojos sin variantes del id (T1-166)", () => {
  const pedido = { id: "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b", pedidoPor: "usuario:ana", empresaId: "concesionaria" };

  it("REQ-PLA-011: una variante del id de quien pidió (espacios al borde o mayúsculas) no resuelve el pedido", () => {
    for (const usuarioId of [" usuario:ana", "usuario:ana ", "Usuario:Ana", " USUARIO:ANA\t"]) {
      expect(() => validarCuatroOjos(pedido, { usuarioId, empresaId: "concesionaria" }), usuarioId).toThrow(
        expect.objectContaining({ codigo: "cuatro-ojos", estado: 403 }),
      );
    }
    expect(() =>
      validarCuatroOjos(
        { ...pedido, pedidoPor: " Usuario:Ana" },
        { usuarioId: "usuario:ana", empresaId: "concesionaria" },
      ),
    ).toThrow(expect.objectContaining({ codigo: "cuatro-ojos" }));
  });

  it("REQ-PLA-011: otra persona cuyo id empieza igual que el de quien pidió (`usuario:anabel` ante `usuario:ana`) sigue pudiendo resolver", () => {
    expect(() => validarCuatroOjos(pedido, { usuarioId: "usuario:anabel", empresaId: "concesionaria" })).not.toThrow();
  });
});

describe("datos del pedido y del rechazo (T1-148)", () => {
  it("REQ-PLA-011: un pedido lleva si incluye los reservados y un motivo; el alcance, por omisión, es la exportación completa", () => {
    expect(validarNuevoPedido({ incluyeReservados: true, motivo: "  Entrega a la CNRT  " })).toEqual({
      alcance: "completa",
      incluyeReservados: true,
      motivo: "Entrega a la CNRT",
    });
    expect(validarNuevoPedido({ alcance: "completa", incluyeReservados: false, motivo: "Prueba" })).toMatchObject({
      incluyeReservados: false,
    });
  });

  it("REQ-PLA-011: un pedido sin motivo, sin decir si incluye los reservados o con otro alcance da 422 con todos los campos", () => {
    expect(() => validarNuevoPedido({ alcance: "parcial", motivo: "   " })).toThrow(
      expect.objectContaining({
        codigo: "pedido-invalido",
        estado: 422,
        errores: [
          { campo: "alcance", mensaje: expect.any(String) },
          { campo: "incluyeReservados", mensaje: expect.any(String) },
          { campo: "motivo", mensaje: expect.any(String) },
        ],
      }),
    );
    expect(() => validarNuevoPedido({ incluyeReservados: true, motivo: "x".repeat(2001) })).toThrow(
      expect.objectContaining({ errores: [{ campo: "motivo", mensaje: expect.any(String) }] }),
    );
  });

  it("REQ-PLA-011: el rechazo lleva su motivo, sin espacios al borde y hasta 2000 caracteres", () => {
    expect(validarMotivoDeRechazo("  No corresponde todavía ")).toBe("No corresponde todavía");
    for (const motivo of [undefined, null, "", "   ", "x".repeat(2001)]) {
      expect(() => validarMotivoDeRechazo(motivo), String(motivo)).toThrow(
        expect.objectContaining({
          codigo: "motivo-obligatorio",
          estado: 422,
          errores: [{ campo: "motivo", mensaje: expect.any(String) }],
        }),
      );
    }
  });
});

describe("formato del sub de quien pide o resuelve (T1-192)", () => {
  // Los mismos casos que los `check` pedido_por_formato_de_sub y resuelto_por_formato_de_sub de la migración 0003.
  const validos = [
    "u-ana",
    "usuario:ana",
    "6f1c1a52-6c1e-4d8a-9a0e-0c3a1f0b7a01",
    "f:google:ana@ejemplo.ar",
    "a".repeat(255),
  ];
  const invalidos = [
    "U-Ana",
    " u-ana",
    "u-ana ",
    "u ana",
    "u-ana\t",
    "u-ana\n",
    "",
    "-u-ana",
    ".u-ana",
    "u/ana",
    "u-añá",
    "a".repeat(256),
  ];

  it("REQ-PLA-011: acepta el sub recortado, en minúsculas, con [a-z0-9._:@-] y a lo sumo 255 caracteres", () => {
    for (const sub of validos) expect(() => validarSubDelUsuario(sub), sub).not.toThrow();
  });

  it("REQ-PLA-011: un sub con mayúsculas, espacios, caracteres fuera del patrón o más de 255 caracteres da 403", () => {
    for (const sub of invalidos) {
      let error: unknown;
      try {
        validarSubDelUsuario(sub);
      } catch (e) {
        error = e;
      }
      expect(error, JSON.stringify(sub)).toBeInstanceOf(ErrorDeDominio);
      expect(error, JSON.stringify(sub)).toMatchObject({ codigo: "usuario-fuera-de-formato", estado: 403 });
    }
  });
});
