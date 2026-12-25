import { describe, expect, it } from "vitest";
import type { DatosDePersona } from "./personas.ts";
import { nombraAUnaPersona } from "./personasEnTextos.ts";

const con = (dato: Partial<Record<"nombre" | "documento" | "legajo" | "contacto" | "domicilio", string>>) =>
  [
    { nombre: null, documento: null, legajo: null, contacto: null, domicilio: null, ...dato },
  ] as unknown as DatosDePersona[];
const nombra = (texto: string, dato: Parameters<typeof con>[0]) => nombraAUnaPersona(texto, con(dato), []);

describe("legajos de pocos dígitos en un texto libre (Ley 25.326, art. 10)", () => {
  it.each([
    ["Recapacitar al legajo 45", "45"],
    ["Recapacitar al Legajo N.º 45.", "45"],
    ["Recapacitar al leg. nº 045", "45"],
    ["Citar a los legajos 12, 7 y 45", "45"],
    ["Recapacitar al legajo 7", "L-7"],
    ["Recapacitar al legajo L 7", "L-7"],
    ["Recapacitar a L-7", "L-7"],
    ["Recapacitar al legajo 123", "L-123"],
    ["Recapacitar al legajo L 123", "L-123"],
    ["Recapacitar a L 123", "L-123"],
    ["Recapacitar al legajo 45", "0045"],
    ["Recapacitar a los Legajos Nros. 12 y 45", "45"],
    ["Recapacitar al Legajo personal 45", "45"],
    ["Recapacitar al legajo interno N° 45", "45"],
    ["Citar a los legajos 12-45", "45"],
    ["Citar a los legajos 12,45", "45"],
    ["Citar a los legajos 1.012, 45", "45"],
    ["Recapacitar al legajo 1045", "1045-2"],
    ["Recapacitar al legajo 1.045", "1045-2"],
    ["Recapacitar al legajo N.º 1045/2", "1045-2"],
    ["Revisar el legajo del conductor 45", "45"],
    ["Revisar el legajo del maquinista N° 45", "45"],
    ["Revisar el legajo de personal 45", "45"],
    ["Revisar el legajo de la conductora L-45", "45"],
    ["Revisar el legajo del jefe de tren 45", "45"],
    ["Revisar los legajos de los maquinistas 12 y 45", "45"],
    ["Citar a los legajos 12 - 45", "45"],
  ])("REQ-SUC-014: «%s» nombra al legajo %s", (texto, legajo) => {
    expect(nombra(texto, { legajo })).toBe(true);
  });

  it.each([
    ["Reponer 45 durmientes", "45"],
    ["Recapacitar al legajo 450", "45"],
    ["Recapacitar al legajo 1.045", "45"],
    ["Recapacitar al legajo 88 en 45 días", "45"],
    ["Recapacitar al legajo 88. 45 días de plazo", "45"],
    ["Recapacitar al legajo 88 y reponer 45 durmientes", "45"],
    ["Recapacitar al legajo 45", "1.045"],
    ["Reponer 1045 durmientes", "1045-2"],
    ["Recapacitar al legajo 88 - 45 días de suspensión", "45"],
    ["Recapacitar al legajo 88 – 45 días de suspensión", "45"],
    ["Archivar en el legajo de la vía 45", "45"],
    ["Archivar en el legajo del tren 45", "45"],
    ["Reponer 7 durmientes", "L-7"],
    ["Reponer 123 fijaciones", "L-123"],
  ])("REQ-SUC-014: «%s» no nombra al legajo %s", (texto, legajo) => {
    expect(nombra(texto, { legajo })).toBe(false);
  });

  it.each([
    ["una lista de legajos", "legajos 12, "],
    ["la palabra «legajo» repetida", "legajo "],
    ["legajos encadenados", "legajo 12 y l 12 / "],
    ["dígitos seguidos", "0"],
    ["espacios detrás de un legajo", "legajo 1                    "],
    ["miles encadenados", "1.045,"],
    ["cargos detrás de un legajo", "legajo del jefe de tren "],
  ])("REQ-SUC-014: %s de cien mil caracteres se revisa en menos de un segundo", (_, parte) => {
    const texto = `legajo ${parte.repeat(Math.ceil(100_000 / parte.length))}x`;
    const domicilio = "Quilmes 1878, Mitre y 25 de Mayo 7.420, piso 3";
    const persona = { legajo: "L-45", documento: "30123456", contacto: "341 555 0101 341 555 0202", domicilio };
    const desde = performance.now();
    expect(nombra(texto, persona)).toBe(false);
    expect(performance.now() - desde).toBeLessThan(1000);
  });
});

describe("domicilio en un texto libre (Ley 25.326, art. 10)", () => {
  it.each([
    ["Vive en Mitre 5", "Mitre 5, Quilmes", true],
    ["Vive en Mitre 742", "Mitre 742, Quilmes", true],
    ["Vive en 9 de Julio 742", "9 de Julio 742, Quilmes", true],
    ["Vive en San Martín 742", "Avda. San Martín 742, piso 3", true],
    ["Vive en San Martín 742", "Gral. San Martín 742", true],
    ["Vive en Mitre 742", "Pje. Mitre 742", true],
    ["Vive en Mitre 742", "Av. Bartolomé Mitre 742", true],
    ["Vive en Mitre 742", "Quilmes, Mitre 742", true],
    ["Vive en San Martín 742", "Dpto. 4, San Martín Nro. 742", true],
    ["Vive en calle 12 N° 742", "Calle 12 Nro. 742, La Plata", true],
    ["Vive en calle 12 N° 742", "Calle 12 N° 742, La Plata 1900", true],
    ["Vive en el pasaje 742", "Pasaje 742, piso 3", true],
    ["Vive en el pasaje 742", "Pasaje 742, casa 3", true],
    ["Vive en San Martín 742", "Piso 3 dpto. 4, San Martín 742", true],
    // Los que ya reservaba la primera versión: todos los datos del domicilio, en cualquier orden.
    ["Vive en la casa 742 del barrio 12", "Barrio 12, casa 742", true],
    ["Vive en 12 N° 742", "12 N° 742, La Plata", true],
    ["Vive en calle 12 al 742", "C. 12 N° 742", true],
    ["Vive en el km 5 de la ruta 9", "Km 5, Ruta 9", true],
    ["Vive en Mitre 742", "742 Mitre", true],
    ["Vive en Mitre 742", "742 Mitre, Quilmes", true],
    // La altura con su punto de miles.
    ["Vive en San Martín 1.500", "Av. San Martín 1.500, piso 3", true],
    ["Vive en San Martín 1500", "Av. San Martín 1.500, piso 3", true],
    ["Vive en San Martín 1.500", "Av. San Martín 1500, piso 3", true],
    // La altura no es el primer número.
    ["Vive en Mitre 742", "Quilmes 1878, Mitre 742", true],
    ["Vive en Mitre 742", "Barrio Norte 2, Mitre 742", true],
    ["Vive en Mitre 742", "Edificio 3, Mitre 742", true],
    ["Vive en Mitre 742", "Mitre y 25 de Mayo 742", true],
    ["Vive en Mitre 5", "Edificio 3, Mitre 5", true],
    ["Vive en la casa 45 del barrio Norte", "Barrio Norte 2, casa 45", true],
    ["Vive en calle 12 N° 742", "Quilmes 1878, calle 12 N° 742", true],
    ["Reponer 3 durmientes en la estación Mitre", "Mitre 742, piso 3", false],
    ["Reponer 3 durmientes en la estación Mitre", "Mitre 742, 3° B", false],
    ["Reponer 3 durmientes en la estación Mitre", "Piso 3, Mitre 742", false],
    ["Reponer 12 durmientes en La Plata", "Calle 12 Nro. 742, La Plata", false],
    ["Reponer 742 fijaciones", "Quilmes 1878, Mitre 742", false],
    ["Reponer 3 durmientes y 4 bulones", "Piso 3 dpto. 4, San Martín 742", false],
    ["Vive en San Martín 743", "Avda. San Martín 742, piso 3", false],
    ["Reponer 742 fijaciones en el pasaje a nivel", "Pje. Mitre 742", false],
    ["Reponer 742 fijaciones en el pasaje a nivel", "Pasaje Mitre 742", false],
    ["Ordenó la gerencia general reponer 742 fijaciones", "General Mitre 742", false],
    ["Vive en Mitre 6", "Mitre 5, Quilmes", false],
    ["El 9 de julio se repuso la señal", "9 de Julio 742, Quilmes", false],
  ])("REQ-SUC-014: «%s» con el domicilio «%s»: %s", (texto, domicilio, esperado) => {
    expect(nombra(texto, { domicilio })).toBe(esperado);
  });
});

describe("varios teléfonos o documentos en un mismo campo (Ley 25.326, art. 10)", () => {
  it.each([
    ["Llamar al 341 555-0101", "341 555-0101, 341 555-0202"],
    ["Llamar al 341 555-0202", "341 555-0101, 341 555-0202"],
    ["Llamar al 555 0101", "341 555-0101, 341 555-0202"],
    ["Llamar al 341 555-0101", "341 555-0101\n341 555-0202"],
    ["Llamar al 341 555-0101", "341 555-0101 341 555-0202"],
    ["Llamar al 3415550202", "341 555 0101 341 555 0202"],
    ["Llamar al 341 555-0202", "+54 341 555-0101 +54 341 555-0202"],
    ["Llamar al 555 0101", "341 555 0101 341 555 0202"],
    ["Llamar al 555 0202", "341 555 0101 341 555 0202"],
    ["Llamar al 555 0101", "341 555 0101 011 4567 8901"],
    ["Llamar al 555 0202", "555 0101 341 555 0202"],
    ["Llamar al 555 0101", "341 555 0101 123"],
    ["Llamar al 4567-8901", "4567 8901"],
    ["Llamar al 4567-8901", "011 4567 8901"],
  ])("REQ-SUC-014: «%s» lleva un teléfono de «%s»", (texto, contacto) => {
    expect(nombra(texto, { contacto })).toBe(true);
  });

  it.each([
    ["DNI 30123456", "30123456 20-30123456-3"],
    ["DNI 30.123.456", "20-30123456-3, 27-31222333-4"],
    ["DNI 31.222.333", "30.123.456, 31.222.333"],
    ["DNI 31.222.333", "30 123 456 31 222 333"],
    ["DNI 31.222.333", "30.123.456\n31.222.333"],
    ["DNI 30.123.456", "30 123 456"],
    ["DNI 30.123.456", "30,123,456"],
  ])("REQ-SUC-014: «%s» lleva un documento de «%s»", (texto, documento) => {
    expect(nombra(texto, { documento })).toBe(true);
  });

  it.each([
    ["Se perdieron 123.456 litros", { documento: "30 123 456" }],
    ["Se repusieron 4567 fijaciones", { contacto: "011 4567 8901" }],
    ["Ocurrió en el km 341,555", { contacto: "341 555 0101 341 555 0202" }],
    ["Ocurrió en el km 114,567", { contacto: "011 4567 8901 011 4567 8902" }],
    ["Ocurrió en el km 341,555", { contacto: "555 0101 341 555 0202" }],
    ["Se repusieron 341 durmientes y 555 bulones", { contacto: "341 555-0101, 341 555-0202" }],
  ])("REQ-SUC-014: «%s» no lleva un pedazo de un número escrito con espacios", (texto, dato) => {
    expect(nombra(texto, dato)).toBe(false);
  });
});

describe("el legajo cargado en el nombre, como lo guarda la pantalla del aviso (Ley 25.326, art. 10)", () => {
  it.each([
    ["Recapacitar al legajo 1234", "L-1234"],
    ["Recapacitar al legajo L1234", "L-1234"],
    ["Recapacitar al legajo 1234", "Legajo 1234"],
    ["Recapacitar al legajo 12.345", "12345"],
    ["Recapacitar al legajo 1234", "Pérez, L-1234"],
    ["Recapacitar a L 123", "Pérez, L-123"],
    ["Recapacitar al legajo 45", "Pérez 45"],
    ["Recapacitar al legajo 45", "Legajo 45"],
    ["Citar al DNI 30.123.456", "Pérez DNI 30123456"],
    ["Citar al DNI 30.123.456", "Pérez 20-30123456-3"],
  ])("REQ-SUC-014: «%s» nombra a «%s»", (texto, nombre) => {
    expect(nombra(texto, { nombre })).toBe(true);
  });

  it.each([
    ["Recapacitar al legajo 1235", "L-1234"],
    ["Reponer 45 durmientes", "Pérez 45"],
    ["Reponer 123 durmientes", "Pérez, L-123"],
    ["Cortar la vía 1 y avisar a los 12 agentes", "Testigo 1"],
  ])("REQ-SUC-014: «%s» no nombra a «%s»", (texto, nombre) => {
    expect(nombra(texto, { nombre })).toBe(false);
  });
});

describe("un nombre o una calle con apóstrofo (Ley 25.326, art. 10)", () => {
  it.each([
    ["Omisión de D Angelo", "Ana D'Angelo"],
    ["Omisión de Angelo", "Ana D'Angelo"],
    ["Omisión de Dangelo", "Ana D’Angelo"],
    ["Omisión de O Higgins", "Juan O'Higgins"],
    ["Omisión de O'Higgins", "Juan O'Higgins"],
    ["Omisión de D'Angelo", "Ana D Angelo"],
    ["Omisión de D‘Angelo", "Ana D'Angelo"],
  ])("REQ-SUC-014: «%s» nombra a «%s»", (texto, nombre) => {
    expect(nombra(texto, { nombre })).toBe(true);
  });

  it.each([
    ["Vive en O Higgins 742", "O'Higgins 742"],
    ["Vive en O'Higgins 742", "O Higgins 742"],
    ["Vive en OHiggins al 742", "O'Higgins 742"],
  ])("REQ-SUC-014: «%s» lleva el domicilio %s", (texto, domicilio) => {
    expect(nombra(texto, { domicilio })).toBe(true);
  });

  it("REQ-SUC-014: la partícula sola no nombra a nadie", () => {
    expect(nombra("Se cortó la vía D y la vía O", { nombre: "D'Angelo O'Higgins" })).toBe(false);
  });
});
