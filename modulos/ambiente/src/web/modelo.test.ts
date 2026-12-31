import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { EntradaDeCola } from "@crm/ui";
import { describe, expect, it } from "vitest";
import { TIPOS_DE_PASIVO } from "../dominio/catalogos.ts";
import { jpegConExif, jpegSinExif } from "../pruebas.test-utils.ts";
import {
  aBase64,
  capturaDeFoto,
  entradasDeLaLineaDeBase,
  escrituraDePasivo,
  escrituraDePunto,
  type FotoCapturada,
  faltasDeProblema,
  fechaCorta,
  formatearKm,
  formularioDeEntrada,
  fotoCapturada,
  hoyEnArgentina,
  leerNumero,
  motivoLegible,
  NOMBRE_DE_TIPO_DE_PASIVO,
  RUTA_DE_PASIVOS,
  RUTA_DE_PUNTOS,
  ubicacionesPermitidas,
  validarPasivo,
  validarPunto,
} from "./modelo.ts";

const ahora = new Date("2026-11-27T13:30:00Z");

const foto = (cambios: Partial<FotoCapturada> = {}): FotoCapturada => ({
  id: "f1",
  nombre: "IMG_0001.jpg",
  tipo: "image/jpeg",
  tamano: 1200,
  contenido: "AAAA",
  archivo: {},
  dispositivo: { tomadaEn: "2026-11-27T13:00:00.000Z", posicion: { lat: -26.75, lon: -65.2 } },
  ...cambios,
});

const punto = {
  linea: "belgrano",
  ramal: "c3",
  relevadoEl: "2026-11-27",
  km: "12,4",
  descripcion: "Banquina con residuos de balasto",
};

const pasivo = {
  linea: "belgrano",
  ramal: "c3",
  relevadoEl: "2026-11-27",
  kmInicio: "12,4",
  kmFin: "12.65",
  tipo: "basural",
  descripcion: "",
  extensionEstimadaM: "250",
};

describe("modelo de la app de campo de la línea de base", () => {
  it("lee números con coma o punto decimal y deja NaN lo que no es un número", () => {
    expect(leerNumero("12,4")).toBe(12.4);
    expect(leerNumero(" 12.650 ")).toBe(12.65);
    expect(leerNumero("")).toBeNaN();
    expect(leerNumero("doce")).toBeNaN();
  });

  it("escribe el km con coma decimal y tres decimales", () => {
    expect(formatearKm(12.4)).toBe("12,400");
    expect(formatearKm(0)).toBe("0,000");
  });

  it("la fecha de hoy es la civil argentina (UTC−3)", () => {
    expect(hoyEnArgentina(new Date("2026-11-28T02:00:00Z"))).toBe("2026-11-27");
    expect(hoyEnArgentina(new Date("2026-11-28T03:00:00Z"))).toBe("2026-11-28");
  });

  it("pasa bytes a base64", () => {
    expect(aBase64(new Uint8Array([0xff, 0xd8, 0xff]))).toBe("/9j/");
    expect(aBase64(new Uint8Array(70_000).fill(65))).toBe(btoa("A".repeat(70_000)));
  });

  it("nombra cada tipo del catálogo de pasivos", () => {
    expect(Object.keys(NOMBRE_DE_TIPO_DE_PASIVO)).toEqual([...TIPOS_DE_PASIVO]);
  });

  describe("captura de cada foto", () => {
    it("REQ-AMB-001: la hora y la posición salen del EXIF del archivo cuando las trae", () => {
      const bytes = jpegConExif({ fechaHora: "2026:11:20 09:15:00", posicion: { lat: -26.7, lon: -65.3 } });
      const capturada = fotoCapturada(
        { nombre: "a.jpg", tipo: "image/jpeg", ultimaModificacion: Date.parse("2026-11-26T10:00:00Z") },
        bytes,
        { posicion: { lat: -26.75, lon: -65.2 }, ahora, id: "f1" },
      );
      const captura = capturaDeFoto(capturada);
      expect(captura.origenFecha).toBe("archivo");
      expect(captura.tomadaEn?.toISOString()).toBe("2026-11-20T12:15:00.000Z");
      expect(captura.origenPosicion).toBe("archivo");
      expect(captura.posicion?.lat).toBeCloseTo(-26.7, 5);
      expect(captura.errores).toEqual([]);
    });

    it("REQ-AMB-001: sin EXIF, la hora es la del archivo en el dispositivo y la posición la del dispositivo al adjuntarla", () => {
      const capturada = fotoCapturada(
        { nombre: "b.jpg", tipo: "image/jpeg", ultimaModificacion: Date.parse("2026-11-26T10:00:00Z") },
        jpegSinExif(),
        { posicion: { lat: -26.75, lon: -65.2 }, ahora, id: "f2" },
      );
      expect(capturada.dispositivo).toEqual({
        tomadaEn: "2026-11-26T10:00:00.000Z",
        posicion: { lat: -26.75, lon: -65.2 },
      });
      expect(capturada.contenido).toBe(aBase64(jpegSinExif()));
      const captura = capturaDeFoto(capturada);
      expect(captura.origenFecha).toBe("dispositivo");
      expect(captura.origenPosicion).toBe("dispositivo");
      expect(captura.errores).toEqual([]);
    });

    it("REQ-AMB-001: si el archivo no trae su hora, vale la del dispositivo al adjuntarla, nunca la del envío", () => {
      const capturada = fotoCapturada({ nombre: "c.png", tipo: "image/png", ultimaModificacion: 0 }, jpegSinExif(), {
        posicion: null,
        ahora,
        id: "f3",
      });
      expect(capturada.dispositivo).toEqual({ tomadaEn: ahora.toISOString() });
      const captura = capturaDeFoto(capturada);
      expect(captura.posicion).toBeNull();
      expect(captura.errores).toEqual(["Sin posición: ni la foto ni el teléfono la dieron. Activá la ubicación."]);
    });
  });

  describe("formulario de un punto", () => {
    it("REQ-AMB-001: completo y con una foto, no tiene faltas", () => {
      expect(validarPunto(punto, [foto()])).toEqual({});
    });

    it("REQ-AMB-001: dice qué falta y cómo corregirlo, campo por campo", () => {
      expect(validarPunto({ linea: "", ramal: "C 3", relevadoEl: "", km: "-1", descripcion: " " }, [])).toEqual({
        linea: "Elegí la línea.",
        ramal: "Código del ramal en minúsculas, como c3.",
        relevadoEl: "Fecha del relevamiento.",
        km: "Km mayor o igual a cero, con hasta tres decimales.",
        descripcion: "Describí el estado relevado.",
        fotos: "Sumá al menos una foto: sin foto no entra a la línea de base.",
      });
      expect(validarPunto({ ...punto, km: "12,4567" }, [foto()]).km).toBe(
        "Km mayor o igual a cero, con hasta tres decimales.",
      );
    });

    it("REQ-AMB-001: una foto sin posición, de otro tipo o más de 20 fotos no pasan", () => {
      const sinPosicion = foto({ dispositivo: { tomadaEn: "2026-11-27T13:00:00.000Z" } });
      expect(validarPunto(punto, [sinPosicion]).fotos).toBe(
        "IMG_0001.jpg: Sin posición: ni la foto ni el teléfono la dieron. Activá la ubicación.",
      );
      expect(validarPunto(punto, [foto({ tipo: "image/gif", nombre: "a.gif" })]).fotos).toBe(
        "a.gif: tiene que ser una foto JPEG o PNG.",
      );
      expect(
        validarPunto(
          punto,
          Array.from({ length: 21 }, () => foto()),
        ).fotos,
      ).toBe("Hasta 20 fotos por registro.");
    });

    it("REQ-AMB-001: arma el alta para la cola: encolable, con la hora y la posición de cada foto ya fijadas", () => {
      const escritura = escrituraDePunto(punto, [foto()]);
      expect(escritura).toEqual({
        ruta: RUTA_DE_PUNTOS,
        metodo: "POST",
        sinConexion: true,
        descripcion: "Punto en el ramal c3, km 12,400",
        cuerpo: {
          linea: "belgrano",
          ramal: "c3",
          km: 12.4,
          descripcion: "Banquina con residuos de balasto",
          relevadoEl: "2026-11-27",
          fotos: [
            {
              tipo: "image/jpeg",
              contenido: "AAAA",
              dispositivo: { tomadaEn: "2026-11-27T13:00:00.000Z", posicion: { lat: -26.75, lon: -65.2 } },
            },
          ],
        },
      });
    });
  });

  describe("formulario de un pasivo", () => {
    it("REQ-AMB-002: completo y con una foto, no tiene faltas", () => {
      expect(validarPasivo(pasivo, [foto()])).toEqual({});
    });

    it("REQ-AMB-002: «otro» exige descripción, el tipo es del catálogo y la extensión es mayor que cero", () => {
      expect(validarPasivo({ ...pasivo, tipo: "otro" }, [foto()])).toEqual({
        descripcion: "Con el tipo «Otro», describí el pasivo.",
      });
      expect(validarPasivo({ ...pasivo, tipo: "", extensionEstimadaM: "0", kmInicio: "", kmFin: "x" }, [])).toEqual({
        tipo: "Elegí el tipo de pasivo.",
        extensionEstimadaM: "Extensión estimada en metros, mayor que cero.",
        kmInicio: "Km mayor o igual a cero, con hasta tres decimales.",
        kmFin: "Km mayor o igual a cero, con hasta tres decimales.",
        fotos: "Sumá al menos una foto: sin foto no entra a la línea de base.",
      });
    });

    it("REQ-AMB-002: dice cuántos decimales admite la extensión y cuál es el máximo, sin redondear (T1-683)", () => {
      const limites = "Con dos decimales como máximo, como 12,35, y hasta 9.999.999.999,99 metros.";
      const falta = (extensionEstimadaM: string) => validarPasivo({ ...pasivo, extensionEstimadaM }, [foto()]);
      for (const texto of ["0,004", "12345678901", "12,345", "1.500", "9999999999,9900000001"]) {
        expect(falta(texto), texto).toEqual({ extensionEstimadaM: limites });
      }
      for (const texto of ["0,01", "12,35", "9999999999,99"]) expect(falta(texto), texto).toEqual({});
      expect(validarPasivo({ ...pasivo, kmInicio: "1234567", kmFin: "2,0004" }, [foto()])).toEqual({
        kmInicio: "El km más grande que se puede cargar es 999.999,999.",
        kmFin: "Km mayor o igual a cero, con hasta tres decimales.",
      });
    });

    it("REQ-AMB-002: un alta de la cola vuelve al formulario tal cual, con la captura de cada foto (T1-683)", () => {
      const conDecimales = { ...pasivo, tipo: "otro", descripcion: "Escombros", extensionEstimadaM: "12,345" };
      const fotos = [foto({ contenido: aBase64(jpegConExif({ fechaHora: "2026:11:20 09:15:00" })) })];
      for (const escritura of [escrituraDePasivo(conDecimales, fotos), escrituraDePunto(punto, fotos)]) {
        const entrada = {
          clave: "k1",
          ruta: escritura.ruta,
          cuerpo: JSON.stringify(escritura.cuerpo),
        } as EntradaDeCola;
        const vuelta = formularioDeEntrada(entrada);
        const rearmada =
          escritura.ruta === RUTA_DE_PUNTOS
            ? escrituraDePunto(vuelta.datos as typeof punto, vuelta.fotos)
            : escrituraDePasivo(vuelta.datos as typeof pasivo, vuelta.fotos);
        expect(rearmada).toEqual(escritura);
        expect(capturaDeFoto(vuelta.fotos[0] as FotoCapturada)).toMatchObject({
          origenFecha: "archivo",
          tomadaEn: new Date("2026-11-20T12:15:00.000Z"),
        });
      }
    });

    it("el motivo de un rechazo nombra los campos como el formulario", () => {
      expect(motivoLegible("kmFin: Km mayor; extensionEstimadaM: Con dos decimales; fotos[0].tipo: Foto")).toBe(
        "Km de fin: Km mayor; Extensión estimada: Con dos decimales; fotos[0].tipo: Foto",
      );
      expect(motivoLegible("km: el km no está en el ramal c3")).toBe("km: el km no está en el ramal c3");
    });

    it("REQ-AMB-002: arma el alta encolable, sin descripción si quedó vacía", () => {
      const escritura = escrituraDePasivo(pasivo, [foto()]);
      expect(escritura.ruta).toBe(RUTA_DE_PASIVOS);
      expect(escritura.sinConexion).toBe(true);
      expect(escritura.descripcion).toBe("Pasivo (basural) en el ramal c3, km 12,400 a 12,650");
      expect(escritura.cuerpo).toMatchObject({
        kmInicio: 12.4,
        kmFin: 12.65,
        tipo: "basural",
        descripcion: null,
        extensionEstimadaM: 250,
      });
    });
  });

  it("de la cola, solo las altas de la línea de base: pendientes y rechazos por separado", () => {
    const entrada = (orden: number, ruta: string, estado: EntradaDeCola["estado"]): EntradaDeCola => ({
      orden,
      clave: `k${orden}`,
      ruta,
      metodo: "POST",
      cuerpo: null,
      descripcion: `e${orden}`,
      sub: "u-1",
      empresa: "concesionaria",
      capturadoEn: ahora.toISOString(),
      estado,
      intentos: 0,
      ultimoIntentoEn: null,
      rechazo: null,
    });
    const entradas = [
      entrada(1, RUTA_DE_PUNTOS, "pendiente"),
      entrada(2, "/api/sucesos", "pendiente"),
      entrada(3, RUTA_DE_PASIVOS, "rechazado"),
    ];
    expect(entradasDeLaLineaDeBase(entradas).map((e) => e.orden)).toEqual([1, 3]);
  });

  describe("respuesta de la API al formulario", () => {
    it("pone cada falta del 422 junto a su campo y deja el resto en el mensaje general", () => {
      expect(
        faltasDeProblema({
          title: "El punto no cumple con la línea de base",
          errores: [
            { campo: "km", mensaje: "El km no está en el ramal" },
            { campo: "fotos[0].tomadaEn", mensaje: "Tomada en la TdP o después" },
            { campo: "fotos[1].tomadaEn", mensaje: "Tomada en la TdP o después" },
            { campo: "red", mensaje: "La red no deriva coordenadas." },
          ],
        }),
      ).toEqual({
        faltas: { km: "El km no está en el ramal", fotos: "fotos[0].tomadaEn: Tomada en la TdP o después" },
        mensaje: "El punto no cumple con la línea de base La red no deriva coordenadas.",
      });
      expect(faltasDeProblema({ detail: "No existe el ramal" })).toEqual({ faltas: {}, mensaje: "No existe el ramal" });
      expect(faltasDeProblema({})).toEqual({ faltas: {}, mensaje: "La API rechazó el registro." });
    });

    it("escribe las fechas como dd/mm/aaaa", () => {
      expect(fechaCorta("2026-11-27")).toBe("27/11/2026");
    });
  });

  it("de dominio/ solo importa reglas puras, que no arrastran node:crypto ni otros paquetes al navegador", () => {
    const carpeta = import.meta.dirname;
    const importados = (archivo: string) =>
      [...readFileSync(archivo, "utf8").matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gms)].map(
        (m) => m[1] ?? "",
      );
    const fuentes = readdirSync(carpeta).filter((f) => /\.tsx?$/.test(f) && !/\.test(-utils)?\.tsx?$/.test(f));
    const prohibidos: string[] = [];
    const vistos = new Set<string>();
    const revisarDominio = (archivo: string) => {
      if (vistos.has(archivo)) return;
      vistos.add(archivo);
      for (const origen of importados(archivo)) {
        if (origen.startsWith("./")) revisarDominio(path.join(path.dirname(archivo), origen));
        else prohibidos.push(`${path.basename(archivo)}: ${origen}`);
      }
    };
    for (const archivo of fuentes) {
      for (const origen of importados(path.join(carpeta, archivo))) {
        if (/^\.\.\/(aplicacion|db|http)\/|^@crm\/(?!ui$)/.test(origen)) prohibidos.push(`${archivo}: ${origen}`);
        if (origen.startsWith("../dominio/")) revisarDominio(path.join(carpeta, origen));
      }
    }
    expect(prohibidos).toEqual([]);
  });

  describe("ubicaciones que ofrece el formulario", () => {
    it("con todo el alcance, las tres líneas y el ramal se escribe", () => {
      const u = ubicacionesPermitidas({ lineas: "sin-restriccion", ramales: "sin-restriccion" });
      expect(u.lineas.map((l) => l.id)).toEqual(["belgrano", "san-martin", "urquiza"]);
      expect(u.ramales).toBeNull();
    });

    it("con un alcance acotado, solo sus líneas y sus ramales", () => {
      const u = ubicacionesPermitidas({ lineas: ["belgrano"], ramales: ["c3", "c14"] });
      expect(u.lineas.map((l) => l.id)).toEqual(["belgrano"]);
      expect(u.ramales).toEqual(["c3", "c14"]);
    });
  });
});
