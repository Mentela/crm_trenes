// `contraElAlmacen` (T1-216): lo que el almacén dice del archivo es un problema que la verificación informa; lo que no
// dice nada del archivo (sin conexión) sigue siendo un error. El almacén es uno de prueba que solo falla al leer: el
// real valida la clave con `validarClaveComun`, que es lo que se usa acá para reproducir sus errores.
import { type Almacen, validarClaveComun } from "@crm/archivos";
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import { contenidoContraElAlmacen, contraElAlmacen } from "./evidencias.ts";

const almacenQue = (leer: Almacen["leer"]): Almacen => ({
  prepararBucket: async () => {},
  subir: async () => {
    throw new Error("no se sube nada");
  },
  leer,
  urlFirmada: async () => "",
});

const archivo = (clave: string) => ({ clave, version: "v1", huella: "a".repeat(64), tamano: 10 });

describe("contraElAlmacen", () => {
  it("REQ-BIE-006: una clave inválida o de otro almacén en la fila es un problema del archivo, no un error del servidor", async () => {
    const almacen = almacenQue(async ({ clave }) => {
      validarClaveComun(clave);
      throw new Error("no debería llegar acá");
    });
    // En palabras y sin la clave: sale en la respuesta de la verificación (T1-356).
    for (const [clave, problema] of [
      ["Bienes/../Acta Firmada.pdf", "la clave que guarda la fila no es válida"],
      ["exportaciones/bienes/acta.pdf", "la clave que guarda la fila es de otro almacén"],
    ] as const) {
      expect(await contraElAlmacen(almacen, archivo(clave))).toBe(problema);
    }
  });

  it("REQ-BIE-006: un error del almacén que no dice nada del archivo (sin conexión) sale como error, con la clave y sin el original (T1-557)", async () => {
    const sinConexion = new Error("connect ECONNREFUSED 127.0.0.1:9000");
    const almacen = almacenQue(async () => {
      throw sinConexion;
    });
    await expect(contraElAlmacen(almacen, archivo("bienes/acta.pdf"))).rejects.toMatchObject({
      name: "ErrorDelAlmacen",
      message: "El almacén falló: Error",
      clave: "bienes/acta.pdf",
      codigo: "Error",
    });
  });
});

describe("contenidoContraElAlmacen", () => {
  it("REQ-BIE-006: dice el motivo de cada alteración, para la alerta y la auditoría (T1-356)", async () => {
    const queValida = almacenQue(async ({ clave }) => {
      validarClaveComun(clave);
      throw new Error("no debería llegar acá");
    });
    const conOtroArchivo = almacenQue(async (referencia) => ({
      ...referencia,
      huella: "b".repeat(64),
      tipo: "application/pdf",
      tamano: 10,
      contenido: new Uint8Array(10),
    }));
    const motivo = async (almacen: Almacen, clave: string) =>
      (await contenidoContraElAlmacen(almacen, archivo(clave)))?.motivo;
    expect(await motivo(queValida, "Bienes/../Acta Firmada.pdf")).toBe("clave-invalida");
    expect(await motivo(queValida, "exportaciones/bienes/acta.pdf")).toBe("clave-de-otro-almacen");
    expect(await motivo(conOtroArchivo, "bienes/acta.pdf")).toBe("otro-archivo");
  });

  it("REQ-BIE-006: una versión registrada en blanco es una fila reescrita: una alteración, no un error (T1-356)", async () => {
    // Lo que lanza `leer` de @crm/archivos ante una versión vacía o de solo espacios.
    const almacen = almacenQue(async () => {
      throw new ErrorDeDominio({ codigo: "version-invalida", titulo: "La versión no es válida", estado: 400 });
    });
    const alterado = await contenidoContraElAlmacen(almacen, { ...archivo("bienes/acta.pdf"), version: " " });
    expect(alterado?.motivo).toBe("version-invalida");
  });
});
