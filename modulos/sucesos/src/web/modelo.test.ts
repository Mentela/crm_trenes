import { describe, expect, it } from "vitest";
import {
  campoDeLaApi,
  categoriasDe,
  cuerpoDelAviso,
  despuesDeReleer,
  estadoDeLosOnce,
  type Formulario,
  fallaAlInformar,
  faltantesDelAviso,
  faltasDeProblema,
  formularioInicial,
  gravedadesDe,
  horaLegible,
  horaLocalOficial,
  instanteOficial,
  nombreDelRamal,
  subtiposDe,
  validarAviso,
} from "./modelo.ts";

const AHORA = new Date("2026-11-27T13:30:00Z");

/** Un aviso con los once datos completos. */
const completo = (cambios: Partial<Formulario> = {}): Formulario => ({
  ...formularioInicial({ ahora: AHORA, linea: "belgrano", ramal: "c3" }),
  km: "12,4",
  horaSuceso: "2026-11-27T10:05",
  clase: "accidente",
  categoria: "descarrilamiento",
  subtipo: "falla_tecnica",
  gravedad: "accidente_leve",
  tren: "2410",
  locomotora: "A-912",
  conductor: "Legajo 1234",
  jefeTren: "Legajo 5678",
  origen: "Rosario",
  destino: "Tucumán",
  afectaViaPrincipal: "si",
  magnitud: "Vagones 4 y 5 descarrilados",
  danosViaM: "0",
  clima: "Despejado",
  accesoVehicular: "no",
  otrosDatos: "Sin derrame",
  ...cambios,
});

describe("hora oficial del aviso", () => {
  it("REQ-SUC-001: la hora de conocimiento arranca en la hora oficial de Argentina (UTC−3), no en la del navegador", () => {
    expect(horaLocalOficial(AHORA)).toBe("2026-11-27T10:30");
    expect(formularioInicial({ ahora: AHORA }).horaConocimiento).toBe("2026-11-27T10:30");
  });

  it("REQ-SUC-001: lo que se escribe se manda como ISO 8601 con la zona oficial", () => {
    expect(instanteOficial("2026-11-27T10:05")).toBe("2026-11-27T10:05:00-03:00");
    expect(instanteOficial("")).toBeNull();
    expect(instanteOficial("27/11/2026")).toBeNull();
    expect(horaLegible("2026-11-27T10:05")).toBe("27/11/2026 10:05");
    expect(horaLegible("")).toBe("");
  });
});

describe("los once datos del aviso (SO-PE-001 V.1.1.1)", () => {
  it("REQ-SUC-001: un formulario vacío tiene los once datos faltantes, en orden", () => {
    const faltan = faltantesDelAviso(formularioInicial({ ahora: AHORA }));
    expect(faltan.map((d) => d.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it("REQ-SUC-001: completo no falta ninguno; cero metros de vía dañada es un dato", () => {
    expect(faltantesDelAviso(completo())).toEqual([]);
    expect(estadoDeLosOnce(completo()).every((d) => d.estado === "completo")).toBe(true);
  });

  it("REQ-SUC-001: «no aplica» cuenta solo con su fundamento", () => {
    const sinTren = completo({ tren: "", locomotora: "" });
    expect(faltantesDelAviso(sinTren).map((d) => d.id)).toEqual(["tren"]);
    expect(faltantesDelAviso({ ...sinTren, noAplica: { tren: "  " } }).map((d) => d.id)).toEqual(["tren"]);
    const justificado = { ...sinTren, noAplica: { tren: "Corte de vía sin tren involucrado" } };
    expect(faltantesDelAviso(justificado)).toEqual([]);
    expect(estadoDeLosOnce(justificado).find((d) => d.id === "tren")?.estado).toBe("no-aplica");
  });
});

describe("validación antes de enviar", () => {
  it("REQ-SUC-001: sin hora, ramal ni km no se registra, y lo dice junto a cada campo", () => {
    const faltas = validarAviso(formularioInicial({ ahora: AHORA, linea: "belgrano" }), { informar: false });
    expect(faltas.ramal).toBe("Elegí el ramal.");
    expect(faltas.km).toBe("Indicá el km, como 12,400.");
    expect(faltas.horaSuceso).toBe("Indicá la fecha y hora del suceso.");
    expect(faltas.clase).toBe("Elegí si es un accidente o un incidente.");
    expect(faltas.gravedad).toBe("Elegí la gravedad.");
    // Registrar sin informar no exige los once.
    expect(faltas.tren).toBeUndefined();
  });

  it("REQ-SUC-001: la hora de conocimiento no puede ser anterior a la del suceso", () => {
    const faltas = validarAviso(completo({ horaConocimiento: "2026-11-27T09:00" }), { informar: false });
    expect(faltas.horaConocimiento).toBe("La hora de conocimiento no puede ser anterior a la del suceso.");
    expect(validarAviso(completo({ horaConocimiento: "" }), { informar: false }).horaConocimiento).toMatch(/Ahora/);
  });

  it("REQ-SUC-001: un km mal escrito o negativo se corrige antes de enviar", () => {
    expect(validarAviso(completo({ km: "doce" }), { informar: false }).km).toMatch(/número desde cero/);
    expect(validarAviso(completo({ km: "-1" }), { informar: false }).km).toMatch(/número desde cero/);
    expect(validarAviso(completo({ danosViaM: "-3" }), { informar: false }).danosViaM).toMatch(/desde cero/);
  });

  it("REQ-SUC-001: validarAviso lleva los topes del esquema del alta: km, metros de vía y víctimas que entran en su columna (T1-327)", () => {
    const sinFaltas = (cambios: Partial<Formulario>) => validarAviso(completo(cambios), { informar: false });
    expect(sinFaltas({ km: "999999,9995" }).km).toMatch(/999\.999,999/);
    expect(sinFaltas({ km: "999999,999" }).km).toBeUndefined();
    expect(sinFaltas({ danosViaM: "100000000" }).danosViaM).toMatch(/99\.999\.999,9/);
    expect(sinFaltas({ danosViaM: "99999999,9" }).danosViaM).toBeUndefined();
    const grave = { gravedad: "accidente_grave" } as const;
    expect(sinFaltas({ ...grave, heridosLeves: "2147483648" }).heridosLeves).toMatch(/2\.147\.483\.647/);
    expect(sinFaltas({ ...grave, fatales: "2147483648" }).fatales).toMatch(/2\.147\.483\.647/);
    expect(sinFaltas({ ...grave, fatales: "2147483647" }).fatales).toBeUndefined();
  });

  it("REQ-SUC-002: la clasificación sigue las reglas del dominio (técnico 2.1.1.1; SO-001 III.1.3)", () => {
    expect(validarAviso(completo({ categoria: "" }), { informar: false }).categoria).toMatch(/siete tipos/);
    expect(validarAviso(completo({ fatales: "1" }), { informar: false }).gravedad).toBe(
      "Un accidente con víctimas fatales es un accidente grave.",
    );
    expect(validarAviso(completo({ fatales: "1,5" }), { informar: false }).fatales).toMatch(/entero/);
    const incidente = completo({ clase: "incidente", categoria: "", subtipo: "", gravedad: "incidente" });
    expect(validarAviso({ ...incidente, heridosLeves: "2" }, { informar: false }).fatales).toMatch(/accidente/);
    expect(validarAviso(incidente, { informar: false })).toEqual({});
    expect(
      validarAviso(completo({ clase: "accidente", gravedad: "", categoria: "" }), { informar: false }),
    ).toMatchObject({
      categoria: "Elegí el tipo de accidente (técnico 2.1.1.1).",
    });
  });

  it("REQ-SUC-001: para informar exige cada uno de los once, junto a su campo", () => {
    const faltas = validarAviso(completo({ clima: "", origen: "" }), { informar: true });
    expect(faltas.clima).toBe("Falta «Estado del tiempo»: completalo o marcá «no aplica» con su fundamento.");
    expect(faltas.origen).toMatch(/Origen y destino/);
    expect(validarAviso(completo(), { informar: true })).toEqual({});
  });

  it("REQ-SUC-001: «no aplica» sin fundamento no se envía", () => {
    const faltas = validarAviso(completo({ noAplica: { clima: "" } }), { informar: false });
    expect(faltas["fundamento-clima"]).toMatch(/fundamento/);
  });
});

describe("el cuerpo del alta", () => {
  it("REQ-SUC-001: ramal y km con coma, horas con zona, el conductor como dato reservado y los «no aplica»", () => {
    const cuerpo = cuerpoDelAviso(completo({ noAplica: { clima: " Bajo techo " }, heridosLeves: "2", derrame: true }));
    expect(cuerpo).toMatchObject({
      linea: "belgrano",
      ramal: "c3",
      km: 12.4,
      horaSuceso: "2026-11-27T10:05:00-03:00",
      horaConocimiento: "2026-11-27T10:30:00-03:00",
      clase: "accidente",
      categoria: "descarrilamiento",
      subtipo: "falla_tecnica",
      victimas: { fatales: 0, heridosGraves: 0, heridosLeves: 2 },
      marcas: { incendio: false, derrame: true, danoAmbiental: false },
      afectaViaPrincipal: true,
      accesoVehicular: false,
      conductor: { nombre: "Legajo 1234" },
      magnitud: { vagones: [], detalle: "Vagones 4 y 5 descarrilados" },
      danosViaM: 0,
      noAplica: [{ dato: "clima", fundamento: "Bajo techo" }],
    });
    expect(cuerpo).not.toHaveProperty("empresaId");
    const vacio = cuerpoDelAviso(formularioInicial({ ahora: AHORA, linea: "belgrano" }));
    expect(vacio).toMatchObject({ ramal: null, km: null, tren: null, conductor: null, magnitud: null });
    expect(vacio.afectaViaPrincipal).toBeNull();
  });
});

describe("errores de la API junto a cada campo", () => {
  const noAplica = [{ dato: "tren" as const, fundamento: "x" }];

  it("REQ-SUC-001: ubica los errores de dominio, de validación y de los once en su campo", () => {
    expect(campoDeLaApi("km", noAplica)).toBe("km");
    expect(campoDeLaApi("/km", noAplica)).toBe("km");
    expect(campoDeLaApi("/conductor/nombre", noAplica)).toBe("conductor");
    expect(campoDeLaApi("victimas.heridosGraves", noAplica)).toBe("heridosGraves");
    expect(campoDeLaApi("/marcas/derrame", noAplica)).toBe("derrame");
    expect(campoDeLaApi("noAplica.0.fundamento", noAplica)).toBe("fundamento-tren");
    expect(campoDeLaApi("noAplica.3.fundamento", noAplica)).toBeNull();
    expect(campoDeLaApi("acceso_vehicular", noAplica)).toBe("accesoVehicular");
    expect(campoDeLaApi("empresaId", noAplica)).toBeNull();
  });

  it("REQ-SUC-001: lo que no es de un campo va al mensaje general", () => {
    const { faltas, mensaje } = faltasDeProblema(
      {
        title: "Al aviso le faltan datos obligatorios",
        errores: [
          { campo: "km", mensaje: "Falta el km" },
          { campo: "km", mensaje: "otro" },
          { campo: "empresaId", mensaje: "No se manda" },
        ],
      },
      [],
    );
    expect(faltas).toEqual({ km: "Falta el km" });
    expect(mensaje).toBe("Al aviso le faltan datos obligatorios. No se manda");
    expect(faltasDeProblema({}, []).mensaje).toBe("La API rechazó el aviso.");
  });
});

describe("catálogos de la clasificación", () => {
  it("REQ-SUC-002: categorías, subtipos y gravedades según la clase", () => {
    expect(categoriasDe("accidente")).toHaveLength(7);
    expect(categoriasDe("")).toEqual([]);
    expect(subtiposDe("incidente", "").map((s) => s.valor)).toContain("transposicion_senal");
    expect(subtiposDe("accidente", "danos_humanos")).toEqual([]);
    expect(gravedadesDe("incidente").map((g) => g.valor)).toEqual(["incidente_grave", "incidente"]);
  });
});

describe("reintento seguro del paso a informado (T1-105)", () => {
  it("REQ-SUC-001: clasifica la falla: 409 es conflicto, 422 es validación, 5xx o sin red no se puede confirmar", () => {
    expect(fallaAlInformar(409, "Otra persona lo cambió", {})).toEqual({
      tipo: "conflicto",
      mensaje: "Otra persona lo cambió",
    });
    expect(
      fallaAlInformar(422, "x", { title: "Faltan datos", errores: [{ campo: "tren", mensaje: "Falta el tren" }] }),
    ).toEqual({ tipo: "validacion", mensaje: "Faltan datos. Falta el tren" });
    expect(fallaAlInformar(0, "Sin red", {}).tipo).toBe("sin-confirmar");
    expect(fallaAlInformar(502, "Sin respuesta", {}).tipo).toBe("sin-confirmar");
    expect(fallaAlInformar(401, "Tu sesión venció.", {}).tipo).toBe("rechazo");
    expect(fallaAlInformar(403, "Tu rol no permite registrar sucesos.", {}).tipo).toBe("rechazo");
  });

  it("REQ-SUC-001: después de releer, informa solo si el suceso sigue como se vio; si ya está informado, no reenvía", () => {
    const visto = { version: 1, estado: "registrado" };
    expect(despuesDeReleer(visto, { version: 2, estado: "informado" })).toBe("informado");
    expect(despuesDeReleer(visto, { version: 2, estado: "registrado" })).toBe("cambio");
    expect(despuesDeReleer(visto, { version: 1, estado: "registrado" })).toBe("informar");
  });
});

describe("nombre del ramal en el resultado del aviso (T1-131)", () => {
  const lineas = [
    { codigo: "belgrano", nombre: "Belgrano", ramales: [{ id: "c3", nombre: "C3" }] },
    { codigo: "urquiza", nombre: "Urquiza", ramales: [{ id: "u1", nombre: "Ramal U1" }] },
  ];

  it("REQ-SUC-001: muestra el nombre del ramal del catálogo, no su id", () => {
    expect(nombreDelRamal(lineas, "c3")).toBe("Ramal C3");
  });

  it("REQ-SUC-001: no repite «Ramal» si el nombre del catálogo ya lo trae", () => {
    expect(nombreDelRamal(lineas, "u1")).toBe("Ramal U1");
  });

  it("REQ-SUC-001: si el ramal no está en el catálogo, muestra el id con una aclaración", () => {
    expect(nombreDelRamal(lineas, "x9")).toBe("Ramal con id x9 (no figura entre los ramales de tu alcance)");
  });

  it("REQ-SUC-001: un nombre que empieza con «Ramal» sin ser esa palabra (Ramallo) lleva «Ramal» adelante", () => {
    const conRamallo = [{ codigo: "mitre", nombre: "Mitre", ramales: [{ id: "r1", nombre: "Ramallo" }] }];
    expect(nombreDelRamal(conRamallo, "r1")).toBe("Ramal Ramallo");
  });
});
