import { createHash } from "node:crypto";
import { ErrorDeDominio } from "@crm/nucleo";
import { describe, expect, it } from "vitest";
import {
  AVISO_POR_DEFECTO_DIAS,
  type ContenidoDeLineaDeBase,
  erroresDeActo,
  estadoDelAviso,
  exigirActoPosible,
  huellaDeContenido,
  jsonCanonico,
  relojDeLaTdp,
} from "./versiones.ts";

const TDP = new Date("2027-03-01T00:00:00-03:00");

const contenido = (cambios: Partial<ContenidoDeLineaDeBase> = {}): ContenidoDeLineaDeBase => ({
  empresaId: "concesionaria",
  linea: "belgrano",
  puntos: [
    {
      id: "pto_1",
      ramal: "c3",
      km: 5.25,
      descripcion: "Alcantarilla con residuos",
      relevadoEl: "2027-01-10",
      version: 1,
      fotos: [
        {
          id: "fot_1",
          huella: "a".repeat(64),
          clave: "ambiente/x.jpg",
          version: "v1",
          tomadaEn: "2027-01-10T13:30:00.000Z",
          posicion: { lat: -26.75, lon: -65.2 },
        },
      ],
    },
  ],
  pasivos: [],
  ...cambios,
});

describe("huella del contenido de una versión", () => {
  it("REQ-AMB-003: la huella es el SHA-256 del JSON canónico de puntos, pasivos y fotos", () => {
    const valor = contenido();
    expect(huellaDeContenido(valor)).toBe(createHash("sha256").update(jsonCanonico(valor)).digest("hex"));
    expect(huellaDeContenido(valor)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("REQ-AMB-003: el mismo contenido da la misma huella aunque las claves vengan en otro orden", () => {
    const { empresaId, linea, puntos, pasivos } = contenido();
    expect(huellaDeContenido({ pasivos, puntos, linea, empresaId })).toBe(huellaDeContenido(contenido()));
  });

  it("REQ-AMB-003: cualquier cambio en un punto, un pasivo o una foto cambia la huella", () => {
    const base = huellaDeContenido(contenido());
    const [punto] = contenido().puntos;
    if (!punto) throw new Error("falta el punto de prueba");
    expect(huellaDeContenido(contenido({ puntos: [{ ...punto, km: 5.251 }] }))).not.toBe(base);
    const foto = { ...(punto.fotos[0] as (typeof punto.fotos)[number]), huella: "b".repeat(64) };
    expect(huellaDeContenido(contenido({ puntos: [{ ...punto, fotos: [foto] }] }))).not.toBe(base);
  });

  it("el JSON canónico rechaza lo que no vuelve igual al leerlo", () => {
    expect(() => jsonCanonico({ fecha: new Date() })).toThrow(/fecha/);
    expect(() => jsonCanonico({ n: Number.NaN })).toThrow(/finito/);
    expect(jsonCanonico({ b: [1, null, "x"], a: true })).toBe('{"a":true,"b":[1,null,"x"]}');
  });
});

describe("acto de la AC sobre una versión", () => {
  const contexto = { congeladaEl: "2027-01-20", hoy: "2027-02-10" };

  it("REQ-AMB-003: el acto aprueba u observa, con su fecha y su referencia", () => {
    expect(
      erroresDeActo({ resultado: "aprobada", fecha: "2027-02-01", referencia: "Nota CNRT 123/27" }, contexto),
    ).toEqual([]);
    expect(
      erroresDeActo({ resultado: "observada", fecha: "2027-02-10", referencia: "Nota CNRT 124/27" }, contexto),
    ).toEqual([]);
  });

  it("REQ-AMB-003: sin fecha válida, con un resultado fuera del catálogo o sin referencia, no entra", () => {
    const errores = erroresDeActo({ resultado: "rechazada", fecha: "2027-02-30", referencia: "  " }, contexto);
    expect(errores.map((e) => e.campo)).toEqual(["resultado", "fecha", "referencia"]);
  });

  it("REQ-AMB-003: la fecha del acto no puede ser anterior al congelamiento ni futura", () => {
    const antes = erroresDeActo({ resultado: "aprobada", fecha: "2027-01-19", referencia: "N" }, contexto);
    const futura = erroresDeActo({ resultado: "aprobada", fecha: "2027-02-11", referencia: "N" }, contexto);
    expect(antes.map((e) => e.campo)).toEqual(["fecha"]);
    expect(futura.map((e) => e.campo)).toEqual(["fecha"]);
  });

  it("REQ-AMB-003: el acto sobre una versión presentada no puede ser anterior a la presentación", () => {
    const presentada = { ...contexto, presentadaEl: "2027-02-05" };
    const antes = erroresDeActo({ resultado: "aprobada", fecha: "2027-02-04", referencia: "N" }, presentada);
    expect(antes).toEqual([
      { campo: "fecha", mensaje: "El acto no puede ser anterior a la presentación de la versión" },
    ]);
    expect(erroresDeActo({ resultado: "aprobada", fecha: "2027-02-05", referencia: "N" }, presentada)).toEqual([]);
  });

  it("REQ-AMB-003: una versión ya aprobada u observada no recibe otro acto (409)", () => {
    expect(() => exigirActoPosible("congelada")).not.toThrow();
    expect(() => exigirActoPosible("presentada")).not.toThrow();
    for (const estado of ["aprobada", "observada"] as const) {
      try {
        exigirActoPosible(estado);
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(ErrorDeDominio);
        expect((error as ErrorDeDominio).estado).toBe(409);
      }
    }
  });
});

describe("reloj de la línea de base hasta la TdP", () => {
  it("REQ-AMB-003: vence en la TdP configurada y avisa los días antes que se configuren", () => {
    const reloj = relojDeLaTdp({ tomaDePosesion: TDP, avisoDiasAntes: 15, presentadaEn: null }, new Date("2027-02-01"));
    expect(reloj.vence.toISOString()).toBe(TDP.toISOString());
    expect(reloj.avisoDesde.toISOString()).toBe("2027-02-14T03:00:00.000Z");
    expect(reloj.estado).toBe("en_curso");
  });

  it("REQ-AMB-003: sin versión presentada pasa a «por vencer» al llegar el aviso y a «vencido» en la TdP", () => {
    const datos = { tomaDePosesion: TDP, avisoDiasAntes: 15, presentadaEn: null };
    expect(relojDeLaTdp(datos, new Date("2027-02-14T03:00:00Z")).estado).toBe("por_vencer");
    expect(relojDeLaTdp(datos, new Date("2027-02-28T23:59:59-03:00")).estado).toBe("por_vencer");
    expect(relojDeLaTdp(datos, TDP).estado).toBe("vencido");
  });

  it("REQ-AMB-003: con una versión presentada antes de la TdP el reloj se cumple y no avisa", () => {
    const presentadaEn = new Date("2027-02-20T12:00:00-03:00");
    const reloj = relojDeLaTdp({ tomaDePosesion: TDP, avisoDiasAntes: 15, presentadaEn }, new Date("2027-03-05"));
    expect(reloj).toMatchObject({ estado: "cumplido", aTiempo: true });
  });

  it("REQ-AMB-003: presentada después de la TdP queda cumplida tarde", () => {
    const presentadaEn = new Date("2027-03-02T10:00:00-03:00");
    const reloj = relojDeLaTdp({ tomaDePosesion: TDP, presentadaEn }, new Date("2027-03-05"));
    expect(reloj).toMatchObject({ estado: "cumplido", aTiempo: false });
  });

  it("sin anticipación configurada avisa con la de omisión y rechaza una negativa", () => {
    const reloj = relojDeLaTdp({ tomaDePosesion: TDP, presentadaEn: null }, new Date("2026-12-01"));
    expect(TDP.getTime() - reloj.avisoDesde.getTime()).toBe(AVISO_POR_DEFECTO_DIAS * 86_400_000);
    expect(() => relojDeLaTdp({ tomaDePosesion: TDP, avisoDiasAntes: -1, presentadaEn: null }, TDP)).toThrow();
  });
});

describe("aviso del reloj de la TdP", () => {
  const reloj = (presentadaEn: Date | null, ahora: Date) =>
    estadoDelAviso(relojDeLaTdp({ tomaDePosesion: TDP, avisoDiasAntes: 15, presentadaEn }, ahora));

  it("REQ-AMB-004: una presentación después de la TdP no oculta el incumplimiento: el reloj avisa «vencido»", () => {
    // Anexo IV 5.5: 5.000 UP por infracción y 1.000 UP por día sin subsanar; presentar tarde subsana, no borra la falta.
    expect(reloj(new Date("2027-03-02T10:00:00-03:00"), new Date("2027-03-05"))).toBe("vencido");
    expect(reloj(TDP, new Date("2027-03-05"))).toBe("vencido");
  });

  it("REQ-AMB-004: presentada a tiempo no avisa; sin presentar avisa «por vencer» y después «vencido»", () => {
    expect(reloj(new Date("2027-02-20T10:00:00-03:00"), new Date("2027-03-05"))).toBeNull();
    expect(reloj(null, new Date("2027-02-01"))).toBeNull();
    expect(reloj(null, new Date("2027-02-20"))).toBe("por_vencer");
    expect(reloj(null, new Date("2027-03-05"))).toBe("vencido");
  });
});
