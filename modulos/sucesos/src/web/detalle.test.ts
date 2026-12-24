import { calendarioAdministrativo } from "@crm/plazos";
import { describe, expect, it } from "vitest";
import { CANALES as CANALES_DEL_DOMINIO } from "../dominio/avisos.ts";
import { TIPOS_DE_CONTACTO as CONTACTOS_DEL_DOMINIO } from "../dominio/emergencias.ts";
import { relojesDelSuceso } from "../dominio/relojes.ts";
import { INVESTIGACIONES } from "../dominio/situacionDeInvestigacion.ts";
import { sucesoDeEjemplo } from "./detalle.test-utils.ts";
import {
  CANALES,
  clasificacionDe,
  ESTADOS_DEL_SUCESO,
  faltantesDe,
  fechaHora,
  filasDelSuceso,
  INVESTIGACION_DEL_SUCESO,
  investigacionDelSuceso,
  ordenarRelojes,
  RELOJES,
  type RelojDelDetalle,
  TIPOS_DE_CONTACTO,
  textoDeReloj,
  ubicacionDe,
} from "./detalle.ts";

const mas = (base: Date, horas: number) => new Date(base.getTime() + horas * 3_600_000);

describe("detalle del suceso: los relojes", () => {
  it("REQ-SUC-004: cada tipo de reloj lleva el nombre y la norma que le pone el dominio", () => {
    const conocido = new Date("2026-11-27T13:30:00Z");
    const relojes = relojesDelSuceso(
      {
        clase: "accidente",
        interrumpe: true,
        motivosDeHechoRelevante: ["victimas"],
        horaSuceso: conocido,
        horaConocimiento: conocido,
        pedidosDeInforme: [{ id: "pin-1", notificadoEn: mas(conocido, 2), descargoEn: null }],
        demandas: [{ id: "dem-1", recibidaEn: mas(conocido, 1), plazo: "48_horas_corridas", avisoEn: null }],
        primerParteDiarioEn: mas(conocido, 12),
        fuerzaMayor: { notificacionEn: mas(conocido, 30), informeEn: null },
      },
      calendarioAdministrativo(),
    );
    const vistos = new Set<string>();
    for (const r of relojes) {
      expect(RELOJES[r.tipo]).toEqual({ nombre: r.nombre, norma: r.norma });
      vistos.add(r.tipo);
    }
    expect([...vistos].sort()).toEqual(Object.keys(RELOJES).sort());
  });

  it("un tipo de reloj que la pantalla no conoce se muestra igual, con su clave", () => {
    expect(textoDeReloj("nuevo_reloj")).toEqual({ nombre: "nuevo_reloj", norma: "Norma sin catalogar" });
  });

  it("REQ-SUC-006: ordena el más comprometido primero y aparta los descartados", () => {
    const ahora = new Date("2026-11-28T12:00:00Z");
    const reloj = (clave: string, inicio: string, vence: string, extra: Partial<RelojDelDetalle> = {}) => ({
      clave,
      tipo: clave,
      inicio,
      vence,
      cumplidoEn: null,
      descartadoEn: null,
      ...extra,
    });
    const { vigentes, descartados } = ordenarRelojes(
      [
        reloj("expediente", "2026-11-27T13:00:00Z", "2026-12-04T13:00:00Z"),
        reloj("restitucion", "2026-11-27T13:30:00Z", "2026-11-28T13:30:00Z", {
          cumplidoEn: "2026-11-27T20:00:00Z",
        }),
        reloj("restablecimiento", "2026-11-27T13:30:00Z", "2026-11-28T13:30:00Z"),
        reloj("hecho_relevante", "2026-11-27T13:30:00Z", "2026-11-28T13:30:00Z", {
          descartadoEn: "2026-11-27T15:00:00Z",
        }),
        reloj("aseguradora", "2026-11-27T10:00:00Z", "2026-11-28T10:00:00Z"),
        reloj("demanda:dem-1", "2026-11-26T10:00:00Z", "2026-11-27T10:00:00Z", {
          tipo: "demanda",
          cumplidoEn: "2026-11-27T11:00:00Z",
        }),
      ],
      ahora,
    );
    expect(vigentes.map((r) => [r.clave, r.estado])).toEqual([
      ["aseguradora", "vencido"],
      ["restablecimiento", "por-vencer"],
      ["expediente", "corriendo"],
      ["demanda:dem-1", "cumplido-tarde"],
      ["restitucion", "cumplido"],
    ]);
    expect(vigentes[0]).toMatchObject({ nombre: "Denunciar el siniestro a la aseguradora" });
    expect(descartados.map((r) => r.clave)).toEqual(["hecho_relevante"]);
  });
});

describe("detalle del suceso: datos", () => {
  it("las horas se leen en la hora oficial, con fecha completa", () => {
    expect(fechaHora("2026-11-27T13:05:00.000Z")).toBe("27/11/2026 10:05");
    expect(fechaHora(null)).toBe("—");
  });

  it("la ubicación va por línea, ramal y km con resolución de 1 m (técnico 25.3.7.10)", () => {
    expect(ubicacionDe(sucesoDeEjemplo())).toBe("Belgrano · ramal c3 · km 12,400");
    expect(ubicacionDe(sucesoDeEjemplo({ linea: "otra" }))).toBe("otra · ramal c3 · km 12,400");
  });

  it("REQ-SUC-002: la clasificación se lee con los nombres del catálogo (SO-001 III.1 a III.3)", () => {
    expect(clasificacionDe(sucesoDeEjemplo())).toBe("Accidente · Descarrilamientos · Accidente leve o importante");
    expect(
      clasificacionDe(
        sucesoDeEjemplo({ clase: "incidente", categoria: "incidencia", subtipo: "otro", gravedad: "incidente" }),
      ),
    ).toBe("Incidente · Incidencia operacional sin consecuencias · Otro · Incidente");
  });

  it("REQ-SUC-001: los once datos del aviso, con «no aplica» y lo que falta", () => {
    const filas = filasDelSuceso(
      sucesoDeEjemplo({
        tren: null,
        locomotora: null,
        afectaViaPrincipal: null,
        noAplica: [{ dato: "otros_datos", fundamento: "No hay más datos en el aviso" }],
      }),
    );
    const valor = (termino: string) => filas.find((f) => f.termino === termino)?.valor;
    expect(valor("Tren y locomotora")).toBe("Sin dato");
    expect(valor("Origen y destino")).toBe("Rosario → Tucumán");
    expect(valor("Afecta la vía principal")).toBe("Sin dato");
    expect(valor("Acceso vehicular")).toBe("No");
    expect(valor("Víctimas")).toBe("0 fatales · 1 herido grave · 2 heridos leves");
    expect(valor("Metros de vía dañada")).toBe("0");
    expect(valor("Otra información útil")).toBe("No aplica: No hay más datos en el aviso");
    expect(filas.find((f) => f.termino === "Km")).toMatchObject({ valor: "12,400", dato: true });
    expect(faltantesDe(sucesoDeEjemplo({ datosFaltantes: ["tren", "clima", "desconocido"] }))).toEqual([
      "2 Tren y locomotora",
      "9 Estado del tiempo",
      "desconocido",
    ]);
  });

  it("REQ-SUC-003: los canales y los tipos de contacto se leen como en el dominio", () => {
    expect(CANALES).toEqual(CANALES_DEL_DOMINIO);
    expect(TIPOS_DE_CONTACTO).toEqual(CONTACTOS_DEL_DOMINIO);
  });
});

describe("detalle del suceso: el estado y la investigación", () => {
  it("REQ-SUC-009: la investigación se dice en palabras y aparte del estado, y «en investigación» no se ofrece como estado", () => {
    expect(INVESTIGACIONES.map((i) => investigacionDelSuceso(i).texto)).toEqual([
      "Investigación sin abrir",
      "Investigación en curso",
      "Investigación concluida",
    ]);
    expect(Object.keys(INVESTIGACION_DEL_SUCESO)).toEqual([...INVESTIGACIONES]);
    expect(Object.keys(ESTADOS_DEL_SUCESO)).toEqual(["registrado", "informado", "normalizado", "cerrado"]);
    // Una API anterior no la manda: se dice que no hay dato, nunca que está sin abrir.
    expect(investigacionDelSuceso(undefined).texto).toBe("Investigación sin datos");
  });
});
