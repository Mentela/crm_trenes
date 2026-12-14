import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  exigirDebajoDelTopeDeObservaciones,
  exigirInformeAbierto,
  exigirMismaFotoPendiente,
  MAXIMO_DE_FOTOS,
  MAXIMO_DE_FOTOS_POR_PEDIDO,
  MAXIMO_DE_OBSERVACIONES_POR_BIEN,
  validarCierreDelInforme,
  validarFotos,
  validarObservacion,
} from "./observacion.ts";

const AHORA = new Date("2027-03-10T15:00:00Z");
const HUELLA = "a".repeat(64);

function error(accion: () => unknown): ErrorDeDominio {
  try {
    accion();
  } catch (e) {
    expect(e).toBeInstanceOf(ErrorDeDominio);
    return e as ErrorDeDominio;
  }
  throw new Error("no lanzó");
}

const campos = (accion: () => unknown) => (error(accion).errores ?? []).map((f) => f.campo);

describe("observación del estado de un bien (contrato 6.1.3 y 6.1.5)", () => {
  it("REQ-BIE-005: se guarda con texto, fotos con huella SHA-256, autor y hora de captura, y el dato del anexo que contradice", () => {
    expect(
      validarObservacion(
        {
          texto: "  El galpón tiene el techo caído  ",
          datoDelAnexo: { campo: "estado", valor: "Bueno" },
          fotos: [
            {
              huella: HUELLA.toUpperCase(),
              nombre: "techo.jpg",
              autor: "Ana Gómez",
              capturadaEn: "2027-03-09T10:00:00-03:00",
            },
          ],
        },
        AHORA,
      ),
    ).toEqual({
      texto: "El galpón tiene el techo caído",
      datoDelAnexo: { campo: "estado", valor: "Bueno" },
      pideDesafectacion: false,
      fotos: [{ huella: HUELLA, nombre: "techo.jpg", autor: "Ana Gómez", capturadaEn: "2027-03-09T13:00:00.000Z" }],
    });
  });

  it("REQ-BIE-005: sin texto ni dato del anexo no se guarda, y avisa todas las faltas juntas", () => {
    const e = error(() => validarObservacion({ texto: "  ", datoDelAnexo: { campo: "", valor: null } }, AHORA));
    expect(e.estado).toBe(422);
    expect(e.codigo).toBe("observacion-invalida");
    expect(e.errores?.map((f) => f.campo)).toEqual(["texto", "datoDelAnexo/campo", "datoDelAnexo/valor"]);
    expect(campos(() => validarObservacion({ texto: "Algo" }, AHORA))).toEqual(["datoDelAnexo"]);
  });

  it("REQ-BIE-005: una foto sin huella SHA-256, sin autor o con una hora de captura futura o sin zona no entra", () => {
    expect(
      campos(() =>
        validarFotos(
          [
            { huella: "abc", nombre: "a.jpg", autor: "Ana", capturadaEn: "2027-03-09T10:00:00Z" },
            { huella: HUELLA, nombre: "b.jpg", autor: " ", capturadaEn: "2027-03-09T10:00:00Z" },
            { huella: "b".repeat(64), nombre: "c.jpg", autor: "Ana", capturadaEn: "2027-03-11T10:00:00Z" },
            { huella: "c".repeat(64), nombre: "d.jpg", autor: "Ana", capturadaEn: "2027-03-09T10:00:00" },
            { huella: "d".repeat(64), nombre: "", autor: "Ana", capturadaEn: "2027-03-09T10:00:00Z" },
          ],
          AHORA,
        ),
      ),
    ).toEqual(["fotos/0/huella", "fotos/1/autor", "fotos/2/capturadaEn", "fotos/3/capturadaEn", "fotos/4/nombre"]);
  });

  it("REQ-BIE-005: la misma foto (misma huella) no se carga dos veces", () => {
    const foto = { huella: HUELLA, nombre: "a.jpg", autor: "Ana", capturadaEn: "2027-03-09T10:00:00Z" };
    expect(campos(() => validarFotos([foto, { ...foto, nombre: "copia.jpg" }], AHORA))).toEqual(["fotos/1/huella"]);
  });
});

describe("fotos con su archivo (T1-135)", () => {
  const foto = (n: number) => ({
    huella: n.toString(16).padStart(64, "0"),
    nombre: `${n}.jpg`,
    autor: "Ana",
    capturadaEn: "2027-03-09T10:00:00Z",
  });
  const fotos = (cantidad: number, desde = 1) => Array.from({ length: cantidad }, (_, i) => foto(desde + i));

  it("REQ-BIE-005: hay un tope de fotos por pedido y por observación, contando las pendientes", () => {
    expect(validarFotos(fotos(MAXIMO_DE_FOTOS_POR_PEDIDO), AHORA)).toHaveLength(MAXIMO_DE_FOTOS_POR_PEDIDO);
    expect(campos(() => validarFotos(fotos(MAXIMO_DE_FOTOS_POR_PEDIDO + 1), AHORA))).toEqual(["fotos"]);
    expect(
      campos(() =>
        validarObservacion(
          {
            texto: "Algo",
            datoDelAnexo: { campo: "estado", valor: "Bueno" },
            fotos: fotos(MAXIMO_DE_FOTOS_POR_PEDIDO + 1),
          },
          AHORA,
        ),
      ),
    ).toEqual(["fotos"]);
    const yaCargadas = fotos(MAXIMO_DE_FOTOS - 1, 100).map((f) => f.huella);
    expect(validarFotos(fotos(1), AHORA, yaCargadas)).toHaveLength(1);
    expect(campos(() => validarFotos(fotos(2), AHORA, yaCargadas))).toEqual(["fotos"]);
  });

  it("REQ-BIE-005: las faltas del archivo van junto con las de la foto, sin repetir la de la huella", () => {
    const sinArchivo = { ...foto(1), huella: null, autor: " " };
    expect(
      campos(() =>
        validarFotos([sinArchivo, foto(2)], AHORA, [], [{ campo: "fotos/0/contenido", mensaje: "No es una imagen" }]),
      ),
    ).toEqual(["fotos/0/contenido", "fotos/0/autor"]);
    expect(
      campos(() =>
        validarObservacion({ texto: "", fotos: [sinArchivo] }, AHORA, [
          { campo: "fotos/0/tipo", mensaje: "Solo JPEG o PNG" },
        ]),
      ),
    ).toEqual(["texto", "datoDelAnexo", "fotos/0/tipo", "fotos/0/autor"]);
  });
});

describe("reintento de una foto pendiente y tope de observaciones (T1-204)", () => {
  const pendiente = { huella: HUELLA, nombre: "a.jpg", autor: "Ana", capturadaEn: "2027-03-09T13:30:00.000Z" };

  it("REQ-BIE-005: el reenvío de una pendiente es la misma foto declarada; con otro nombre, autor u hora de captura, 409", () => {
    expect(() => exigirMismaFotoPendiente({ ...pendiente }, pendiente, "fotos/0")).not.toThrow();
    expect(() =>
      exigirMismaFotoPendiente({ ...pendiente, capturadaEn: "2027-03-09T10:30:00-03:00" }, pendiente, "fotos/0"),
    ).not.toThrow();
    const distinta = error(() =>
      exigirMismaFotoPendiente(
        { ...pendiente, nombre: "b.jpg", autor: "Juan", capturadaEn: "2027-03-09T13:31:00Z" },
        pendiente,
        "fotos/2",
      ),
    );
    expect(distinta).toMatchObject({ codigo: "foto-pendiente-distinta", estado: 409 });
    expect(distinta.errores?.map((e) => e.campo)).toEqual(["fotos/2/nombre", "fotos/2/autor", "fotos/2/capturadaEn"]);
  });

  it("REQ-BIE-005: un bien admite observaciones hasta el tope; la siguiente da 422 tope-de-observaciones", () => {
    expect(MAXIMO_DE_OBSERVACIONES_POR_BIEN).toBeGreaterThan(0);
    expect(() => exigirDebajoDelTopeDeObservaciones(0, 1)).not.toThrow();
    expect(() =>
      exigirDebajoDelTopeDeObservaciones(MAXIMO_DE_OBSERVACIONES_POR_BIEN - 1, MAXIMO_DE_OBSERVACIONES_POR_BIEN),
    ).not.toThrow();
    expect(
      error(() =>
        exigirDebajoDelTopeDeObservaciones(MAXIMO_DE_OBSERVACIONES_POR_BIEN, MAXIMO_DE_OBSERVACIONES_POR_BIEN),
      ),
    ).toMatchObject({ codigo: "tope-de-observaciones", estado: 422 });
  });
});

describe("una sola oportunidad (contrato 6.3.5)", () => {
  it("REQ-BIE-005: cerrado el informe inicial de la línea, una observación nueva de estado se rechaza", () => {
    expect(() => exigirInformeAbierto(false, "belgrano")).not.toThrow();
    const e = error(() => exigirInformeAbierto(true, "belgrano"));
    expect(e.estado).toBe(422);
    expect(e.codigo).toBe("informe-inicial-cerrado");
    expect(e.message).toContain("6.3.5");
  });
});

describe("cierre del informe conjunto (contrato 6.1.1)", () => {
  it("REQ-BIE-003: el informe no se cierra con bienes no relevados, ni sin bienes transferidos", () => {
    expect(() =>
      validarCierreDelInforme([
        { bienId: "bie_1", existencia: "verificada" },
        { bienId: "bie_2", existencia: "faltante" },
      ]),
    ).not.toThrow();
    const e = error(() =>
      validarCierreDelInforme([
        { bienId: "bie_1", existencia: "verificada" },
        { bienId: "bie_2", existencia: "no_relevada" },
        { bienId: "bie_3", existencia: "no_relevada" },
      ]),
    );
    expect(e.estado).toBe(422);
    expect(e.codigo).toBe("informe-con-bienes-sin-relevar");
    expect(e.errores).toEqual([
      { campo: "bienes/bie_2", mensaje: "No relevado" },
      { campo: "bienes/bie_3", mensaje: "No relevado" },
    ]);
    expect(error(() => validarCierreDelInforme([])).codigo).toBe("informe-sin-bienes");
  });
});
