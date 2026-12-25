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

describe("lo que se tapaba de más o de menos (Ley 25.326, arts. 4 y 10; técnico 8.4.1)", () => {
  const TRES_TELEFONOS = "341-555-0101 555 0202 555 0303";
  it.each([
    // Un teléfono entero, aunque los demás del campo admitan repartirse de otra forma.
    ["Se llamó al 555-0101", { contacto: TRES_TELEFONOS }, true],
    ["Se llamó al 555-0202", { contacto: TRES_TELEFONOS }, true],
    ["Se llamó al 555-0303", { contacto: TRES_TELEFONOS }, true],
    ["Se llamó al 555-0404", { contacto: TRES_TELEFONOS }, false],
    ["Se llamó al 42-1235", { contacto: "3476 421234 421235 421236" }, true],
    // El número de un tren, un km o una locomotora no es un código personal.
    ["Demora del tren 3045", { nombre: "Conductor del tren 3045" }, false],
    ["Demora del tren 3045", { nombre: "Conductor del tren N.º 3045" }, false],
    ["Demora del tren 3045", { nombre: "Pérez, tren 3045" }, false],
    ["Falla de la locomotora 9403", { nombre: "Conductor de la locomotora 9403" }, false],
    ["Rotura de riel en el km 12", { nombre: "Guarda, km 12" }, false],
    ["Rotura de riel en el km 210,500", { nombre: "Guardabarrera del km 210,500" }, false],
    ["Rotura de riel en el kilómetro 210", { nombre: "Guardabarrera del kilómetro 210" }, false],
    // Pero sí quién lo conduce, el que se dice como legajo y el que no sigue a «tren».
    ["Recapacitar al conductor del tren 3045", { nombre: "Conductor del tren 3045" }, true],
    ["Recapacitar al maquinista del tren N.º 3045", { nombre: "Conductor del tren 3045" }, true],
    ["Recapacitar al maquinista del 3045", { nombre: "Conductor del tren 3045" }, true],
    ["Recapacitar al legajo 3045", { nombre: "Conductor del tren 3045" }, true],
    ["Omisión de Pérez en el tren 3045", { nombre: "Pérez, tren 3045" }, true],
    ["Recapacitar al 1234", { nombre: "Conductor del tren 3045, 1234" }, true],
    ["Recapacitar al 1234", { nombre: "Jefe de tren 1234" }, true],
    ["Recapacitar al 1234", { nombre: "Jefe tren 1234" }, true],
    ["Citar al 30.123.456", { nombre: "Conductor tren 30123456" }, true],
    // «Legajo», «leg», «DNI» y «CUIL» no identifican; el número que llevan al lado, sí.
    ["Archivar en el legajo de la vía", { nombre: "Legajo 1234" }, false],
    ["Archivar en los legajos de la vía", { nombre: "Legajos 1234 y 1235" }, false],
    ["Archivar en el leg. de la vía", { nombre: "Leg. 1234" }, false],
    ["Verificar el DNI de los contratistas", { nombre: "Pérez DNI 30123456" }, false],
    ["Verificar el CUIL de los contratistas", { nombre: "CUIL 20-30123456-3" }, false],
    ["Recapacitar al legajo 1235", { nombre: "Legajo 1234" }, false],
    ["Recapacitar al legajo 46", { nombre: "Legajo 45" }, false],
    ["Citar al DNI 30.123.457", { nombre: "Pérez DNI 30123456" }, false],
    ["Recapacitar al 1234", { nombre: "Legajo 1234" }, true],
    ["Recapacitar al leg. 1234", { nombre: "Leg. 1234" }, true],
    ["Citar al 30.123.456", { nombre: "Pérez DNI 30123456" }, true],
    ["Citar al 30.123.456", { nombre: "CUIL 20-30123456-3" }, true],
    // Un punto, una coma o un punto y coma detrás del cargo corta, si lo que sigue es una cantidad.
    ["Revisar el legajo del maquinista; 45 días", { legajo: "45" }, false],
    ["Revisar el legajo del maquinista, 45 días", { legajo: "45" }, false],
    ["Revisar el legajo del maquinista. 45 días de plazo", { legajo: "45" }, false],
    ["Revisar el legajo del maquinista, en 45 días", { legajo: "45" }, false],
    ["Revisar el legajo del jefe de tren; 45 días", { legajo: "45" }, false],
    ["Revisar el legajo del maquinista; 45 % de avance", { legajo: "45" }, false],
    ["Revisar el legajo del maquinista, N.º 45 de la línea", { legajo: "45" }, true],
    ["Revisar el legajo del maquinista, L-45 de la línea", { legajo: "45" }, true],
    ["Revisar el legajo del maquinista.45 días de plazo", { legajo: "45" }, false],
    ["Revisar el legajo del maquinista, L 45 de la línea", { legajo: "45" }, true],
    ["Revisar el legajo del maquinista, 45.", { legajo: "45" }, true],
    ["Revisar los legajos de los maquinistas, 12 y 45", { legajo: "45" }, true],
    ["Revisar el legajo del maquinista: 45", { legajo: "45" }, true],
    ["Revisar el legajo N.º, 45 días", { legajo: "45" }, true],
  ])("REQ-SUC-014: «%s» con %j: %s", (texto, dato, esperado) => {
    expect(nombra(texto, dato)).toBe(esperado);
  });

  const ENTRE_CALLES = "Mitre 742 entre 3 y 4";
  it.each([
    ["Reponer 3 durmientes en la estación Mitre", ENTRE_CALLES, false],
    ["Reponer 4 durmientes en la estación Mitre", ENTRE_CALLES, false],
    ["Reponer 3 durmientes en la estación Mitre", "Mitre 742 entre calles 3 y 4", false],
    ["Reponer 3 durmientes en la estación Mitre", "Mitre 742, piso N° 3", false],
    ["Reponer 3 durmientes en la estación Mitre", "Mitre 742, piso N.º 3", false],
    ["Reponer 3 durmientes en la estación Mitre", "Piso N° 3 Mitre 742", false],
    ["Reponer 2 durmientes en la estación Mitre", "Mitre 742 2 B", false],
    // El domicilio, entero o sin la altura.
    ["Vive en Mitre 742 entre 3 y 4", ENTRE_CALLES, true],
    ["Vive en Mitre 742", ENTRE_CALLES, true],
    ["Vive en Mitre 742, piso N° 3", "Mitre 742, piso N° 3", true],
    ["Vive en Mitre 742", "Mitre 742, piso N° 3", true],
    ["Vive en Mitre 742 2 B", "Mitre 742 2 B", true],
    ["Vive en Mitre 742", "Mitre 742 2 B", true],
    ["Vive en Mitre entre 3 y 4", ENTRE_CALLES, true],
    ["Vive en Mitre e/ 3 y 4", ENTRE_CALLES, true],
    ["Vive en Mitre, 3 y 4", ENTRE_CALLES, true],
    ["Vive en 4 y Mitre", ENTRE_CALLES, true],
    ["Vive en Mitre 2 B", "Mitre 742 2 B, 1878 Quilmes", true],
    ["Vive en Mitre 2 E", "Mitre 742 2 E, 1878 Quilmes", true],
    ["Vive en Mitre 3 B", "Mitre 742, piso N° 3, depto B", true],
    ["Vive en Mitre y 4", ENTRE_CALLES, true],
    ["Vive en Mitre, piso 3", "Mitre 742, piso N° 3", true],
    ["Vive en Mitre, 3er piso", "Mitre 742, piso N° 3", true],
    ["Vive en Mitre 2° B", "Mitre 742 2 B", true],
    // Un número corto que sí puede ser la altura o parte del nombre de la calle.
    ["Vive en Mitre 5", "Quilmes 1878 Mitre 5", true],
    ["Vive en Mitre y 9 de Julio", "Mitre 742 esquina 9 de Julio", true],
    ["Vive en el lote 5 del barrio Norte", "Barrio Norte manzana 120 5", true],
    ["Vive en la casa 5 del barrio Norte", "Barrio Norte 1200 casa 5", true],
  ])("REQ-SUC-014: «%s» con el domicilio «%s»: %s", (texto, domicilio, esperado) => {
    expect(nombra(texto, { domicilio })).toBe(esperado);
  });

  const CONDUCTOR = "Conductor del tren 3045";
  it.each([
    // La función y el tren, en cualquier orden y con cualquier palabra en el medio.
    ["Tren 3045: el maquinista pasó la señal en rojo", CONDUCTOR, true],
    ["El tren 3045, cuyo conductor no respetó la señal", CONDUCTOR, true],
    ["En el tren 3045 el conductor se durmió", CONDUCTOR, true],
    ["Tren 3045: conductor alcoholizado", CONDUCTOR, true],
    ["Recapacitar al conductor a cargo del tren 3045", CONDUCTOR, true],
    ["Recapacitar al conductor que llevaba el tren 3045", CONDUCTOR, true],
    ["Sancionar al conductor asignado al tren 3045", CONDUCTOR, true],
    ["Recapacitar al personal del tren 3045", CONDUCTOR, true],
    ["El motorman del tren 3045 omitió la señal", CONDUCTOR, true],
    ["La tripulación del tren 3045 omitió la señal", CONDUCTOR, true],
    ["Demora del tren 3045. El maquinista omitió la señal", CONDUCTOR, true],
    ["Citar a quien llevaba el tren 3045", CONDUCTOR, true],
    ["Citar al que llevaba el tren 3045", CONDUCTOR, true],
    ["Citar al 3045 por la omisión", CONDUCTOR, true],
    ["La pasajera del tren 3045 cruzó", "Pasajera tren 3045", true],
    ["La víctima del km 210", "Víctima km 210", true],
    ["El peatón del km 1234", "Peatón km 1234", true],
    ["El peatón del km 1234", "Peatón km 1234,500", true],
    ["Los testigos del km 1234", "Testigo km 1234", true],
    ["El auto del km 1234 cruzó con barrera baja", "Auto km 1234", true],
    ["En el km 12 el guarda omitió la señal", "Guarda, km 12", true],
    // El número es el del tren solo si todo lo demás está en la lista de palabras sobre el servicio («auto» no está).
    ["Demora del tren 3045 por rotura de riel", CONDUCTOR, false],
    ["Cancelación de los trenes 3045 y 3047", CONDUCTOR, false],
    ["Choque del tren 3045 con un auto", CONDUCTOR, true],
    ["Reponer 210 durmientes", "Guardabarrera del km 210", false],
    ["El maquinista del tren 3047 omitió la señal", CONDUCTOR, false],
    ["El guarda esperó 12 minutos", "Guarda, km 12", false],
  ])("REQ-SUC-014: «%s» con el nombre «%s»: %s", (texto, nombre, esperado) => {
    expect(nombra(texto, { nombre })).toBe(esperado);
  });

  const EN_EL_PISO_3 = "Mitre 742, piso N° 3";
  it.each([
    // El piso o la calle que cruza, escritos de cualquier forma que no sea una cantidad.
    ["Vive en 3 esquina Mitre", ENTRE_CALLES, true],
    ["Vive en 3 esq. Mitre", ENTRE_CALLES, true],
    ["Vive en 4 y av. Mitre", ENTRE_CALLES, true],
    ["Vive en 3 y calle Mitre", ENTRE_CALLES, true],
    ["Vive en Mitre y la 3", ENTRE_CALLES, true],
    ["Vive en 3 entre Mitre y Belgrano", ENTRE_CALLES, true],
    ["Vive en la 3, casi Mitre", ENTRE_CALLES, true],
    ["Vive en Mitre casi 3 desde 2020", ENTRE_CALLES, true],
    ["Vive en Mitre P. 3", EN_EL_PISO_3, true],
    ["Vive en Mitre 3", EN_EL_PISO_3, true],
    ["Vive en Mitre 3 Quilmes", "Mitre 742, piso N° 3, Quilmes", true],
    ["Vive en Mitre y la 3 Belgranos", ENTRE_CALLES, true],
    ["Vive en Mitre 3, Buenos Aires", ENTRE_CALLES, true],
    ["Vive en Mitre 3 Buenos Aires", ENTRE_CALLES, true],
    ["Vive en Mitre km 3", "Mitre 742 km 3", true],
    ["Vive en 1 esquina Mitre", "Mitre 742 entre 1 y 2", true],
    ["Vive en Mitre, 1 según dijo", "Mitre 742 entre 1 y 2", true],
    // Solo una cantidad deja de contar: una fecha, una hora o el número de una vía se reservan, ante la duda.
    ["Reponer 1 durmiente en la estación Mitre", "Mitre 742 entre 1 y 2", false],
    ["Reponer tres (3) durmientes en la estación Mitre", ENTRE_CALLES, false],
    ["Reponer 3 o 4 durmientes en la estación Mitre", ENTRE_CALLES, false],
    ["Reponer 3 m de riel en la estación Mitre", ENTRE_CALLES, false],
    ["Cortar la vía 3 de la estación Mitre", ENTRE_CALLES, true],
    ["Cortar las vías 3 y 4 de la estación Mitre", ENTRE_CALLES, true],
    ["Inspeccionar la estación Mitre el 3 de mayo", ENTRE_CALLES, true],
    ["Inspeccionar la estación Mitre a las 3", ENTRE_CALLES, true],
  ])("REQ-SUC-014: «%s» si vive en «%s»: %s", (texto, domicilio, esperado) => {
    expect(nombra(texto, { domicilio })).toBe(esperado);
  });

  it.each([
    ["cargos con su legajo", "legajo del maquinista, "],
    ["cargos y cantidades", "legajo del maquinista; 46 días "],
    ["cargos sin número", "conductor del tren "],
    ["preposiciones detrás de un cargo", "conductor de ", "de "],
    ["pisos sin número", "piso n "],
    ["calles sin número", "calles "],
    ["espacios detrás de un piso", "mitre piso", " "],
    ["el número del piso repetido", "3 "],
    ["la calle repetida", "mitre "],
    ["ceros detrás de un piso", "mitre piso ", "0"],
    ["espacios detrás de una cantidad", "mitre 5", " "],
    ["vías con su número", "mitre vía 5 y 6 "],
    ["números en una lista", "mitre vía 5", " y 6"],
    ["cantidades en una lista", "mitre ", "5 y "],
  ])("REQ-SUC-014: %s en cien mil caracteres se revisan en menos de un segundo", (_, inicio, parte = inicio) => {
    const texto = `${inicio}${parte.repeat(Math.ceil(100_000 / parte.length))}x`;
    const persona = { nombre: "Conductor del tren 3045", legajo: "45", domicilio: "Mitre 742 entre 3 y 4, piso N° 2" };
    const desde = performance.now();
    expect(nombra(texto, persona)).toBe(false);
    expect(performance.now() - desde).toBeLessThan(1000);
  });
});

describe("se reserva todo, salvo una lista cerrada de contextos (Ley 25.326, arts. 4 y 10)", () => {
  it.each([
    ["Revisar el legajo del maquinista, 45 por la omisión", { legajo: "45" }],
    ["Revisar el legajo del maquinista, 45 según el parte", { legajo: "45" }],
    ["Revisar el legajo del maquinista, 45 de la línea", { legajo: "45" }],
    ["Se revisó el legajo del guarda. 45 fue sancionado", { legajo: "45" }],
    ["Legajo del conductor. 45 dio positivo de alcoholemia", { legajo: "45" }],
    ["Legajo del conductor, 45 fue suspendido", { legajo: "45" }],
    ["Revisar los legajos de los maquinistas, 45 reincidente", { legajo: "45" }],
    ["Citar al legajo conductor, L. 45 de la línea", { legajo: "45" }],
    ["Revisar legajo maquinista, 45 suspendido", { nombre: "Legajo 45" }],
    ["Citar a 3045 por la omisión", { nombre: "Conductor del tren 3045" }],
    ["Citar al n.º 3045", { nombre: "Conductor del tren 3045" }],
    ["Suspender a 3045 por 10 días", { nombre: "Conductor del tren 3045" }],
    ["Sanción a 3045", { nombre: "Conductor del tren 3045" }],
    ["Sanción para 3045", { nombre: "Conductor del tren 3045" }],
    ["Omisión de 3045", { nombre: "Conductor del tren 3045" }],
    ["3045 fue suspendido", { nombre: "Conductor del tren 3045" }],
    ["Recapacitar a 1234", { nombre: "Maquinista de locomotora 1234" }],
    ["Recapacitar al 1234", { nombre: "Guarda tren 1234" }],
    ["Falla del tren 1234", { nombre: "Guarda tren 1234" }],
    ["Falla del tren 1234", { nombre: "Maquinista tren 1234" }],
    ["Atropelló a un menor en el km 210", { nombre: "Peatón km 210" }],
    ["El tren 3045 y el novato", { nombre: "Conductor del tren 3045" }],
    // Solo con palabras de la lista también se puede señalar a alguien.
    ["Falla del tren 3045 por el del servicio", { nombre: "Conductor del tren 3045" }],
    ["Falla del tren 3045 por la, en la vía", { nombre: "Conductor del tren 3045" }],
    ["Detención en el tren 3045", { nombre: "Conductor del tren 3045" }],
    ["Demora del tren 3045 a las 3045", { nombre: "Conductor del tren 3045" }],
    ["Falla en el tren 3045, 45 años", { nombre: "Conductor del tren 3045" }],
    ["Demora del tren 3045 por 45", { nombre: "Conductor del tren 3045" }],
    ["Demora del tren 3045", { nombre: "Conductor del tren 3045", legajo: "3045" }],
    ["Demora del tren 3045", { nombre: "Conductor del tren 3045, legajo 3045" }],
    ["Vive en Mitre 3 Los Polvorines", { domicilio: "Mitre 742 entre 3 y 4" }],
    ["Vive en Mitre 3 días por semana", { domicilio: "Mitre 742 entre 3 y 4" }],
    ["Vive en Mitre, piso 3 metros al fondo", { domicilio: "Mitre 742, piso N° 3" }],
    ["Vive en 3 Rieles y Mitre", { domicilio: "Mitre 742 entre 3 Rieles y 4" }],
  ])("REQ-SUC-014: «%s» con %j se reserva", (texto, dato) => {
    expect(nombra(texto, dato)).toBe(true);
  });

  it.each([
    ["Demora de 45 minutos del tren 3045 el 3 de mayo a las 10:30", { nombre: "Conductor del tren 3045" }],
    ["Demora del tren 3045 a las 10", { nombre: "Conductor del tren 3045" }],
    ["Detención del tren 3045 en la vía 2 por falla eléctrica", { nombre: "Conductor del tren 3045" }],
    ["Cancelación del tren 3045 de la línea San Martín", { nombre: "Conductor del tren 3045" }],
    ["Revisar el legajo del maquinista, 45 días hábiles", { legajo: "45" }],
    ["Falla en el km 341,555", { contacto: "341555 0101" }],
  ])("REQ-SUC-014: «%s» con %j no se reserva", (texto, dato) => {
    expect(nombra(texto, dato)).toBe(false);
  });

  it("REQ-SUC-014: el km que el documento ya muestra no tapa la demora de un tren", () => {
    const persona = con({ nombre: "Conductor del tren 3045" });
    expect(nombraAUnaPersona("Demora del tren 3045 en el km 210,500", persona, ["210,500"])).toBe(false);
  });

  // Lo que puede seguir a la persona: la lista no la conoce el filtro, que tiene que reservar con cualquiera.
  const DETRAS = (
    "|por la omisión|según el parte|de la línea|en la vía|para el sumario|con la señal|sin servicio|tras la demora|" +
    "fue suspendido|dio positivo|omitió la señal|se durmió|cruzó|manejaba|declaró|reincidente|suspendido|ebrio|" +
    "novato|despachador|suicida|dotación|gendarme|inspectora|contratista|practicante|" +
    "Morris|los demás|las otras|unos y otros|Los Polvorines|y 46|, 46|. Citar|; apercibir|(suplente)|: sancionar"
  ).split("|");
  const DELANTE =
    "Citar a|Citar al|Sanción a|Sanción para|Omisión de|Suspender al n.º|Avisar a|Junto con|Declaró|Falla de|Demora por".split(
      "|",
    );
  const ALGUIEN =
    "novato|despachador|suicida|dotación|gendarme|menor|maquinista|señalero|contratista|borracho|practicante|intruso|jubilado|Gómez|auxiliar técnico|mecánico|que cruzó|el del servicio|otro".split(
      "|",
    );
  const cruzar = (inicios: readonly string[], finales: readonly string[]) =>
    inicios.flatMap((inicio) => finales.map((final) => `${inicio} ${final}`.trim()));
  const salenEnClaro = (textos: readonly string[], dato: Parameters<typeof con>[0]) =>
    textos.filter((texto) => !nombra(texto, dato));

  it.each([
    ["Conductor del tren 3045", "tren 3045", "3045"],
    ["Pérez, tren 3045", "tren N.º 3045", "3045"],
    ["Conductor de la locomotora 9403", "locomotora 9403", "9403"],
    ["Guarda, km 1234", "km 1234", "1234"],
    ["Peatón del kilómetro 1234,500", "km 1234", "1234"],
  ])("REQ-SUC-014: a «%s» se lo reserva por su número y junto a cualquier palabra", (nombre, lugar, numero) => {
    const enSuLugar = cruzar(
      DELANTE.map((d) => `${d} ${numero}`),
      DETRAS,
    );
    const alPrincipio = DETRAS.filter((d) => /^\p{L}/u.test(d)).map((d) => `${numero} ${d}`);
    const conAlguien = ALGUIEN.flatMap((quien) => [
      `El ${lugar} y el ${quien}`,
      `Falla en el ${lugar}: ${quien}`,
      `${quien} del ${lugar}`,
      `Demora del ${lugar} por el ${quien}`,
      `Demora de 45 minutos por ${quien}. Servicio del ${lugar}`,
      `El ${quien}, en el ${lugar}, el 3 de mayo`,
    ]);
    expect(salenEnClaro([...enSuLugar, ...alPrincipio, ...conAlguien], { nombre })).toEqual([]);
  });

  it.each(["Guarda tren 1234", "Maquinista tren 1234", "Jefe de tren 1234", "Maquinista de locomotora 1234"])(
    "REQ-SUC-014: el número de «%s» puede ser su legajo y se reserva siempre",
    (nombre) => {
      const lugares = ["Demora del tren 1234", "Falla de la locomotora 1234", "Rotura en el km 1234"];
      const textos = [
        ...lugares,
        ...cruzar(
          DELANTE.map((d) => `${d} 1234`),
          DETRAS,
        ),
      ];
      expect(salenEnClaro(textos, { nombre })).toEqual([]);
    },
  );

  it.each([{ legajo: "45" }, { nombre: "Legajo 45" }])(
    "REQ-SUC-014: el legajo de %j detrás de un cargo se reserva siga lo que siga",
    (dato) => {
      const cargos = "maquinista|conductor|guarda|jefe de tren|señalero|guardabarrera".split("|");
      const inicios = cargos.flatMap((cargo) =>
        ["", ",", ".", ";", ":", ", N.º", ", L-", ", L"].flatMap((corte) => [
          `Revisar el legajo del ${cargo}${corte} 45`.replace("- ", "-"),
          `Revisar legajo ${cargo}${corte} 45`.replace("- ", "-"),
        ]),
      );
      expect(salenEnClaro(cruzar(inicios, DETRAS), dato)).toEqual([]);
    },
  );

  it.each(["Mitre 742 entre 3 y 4", "Mitre 742, piso N° 3", "Mitre 742 3 B", "Mitre 3, Los Polvorines"])(
    "REQ-SUC-014: el domicilio «%s» se reserva siga lo que siga",
    (domicilio) => {
      const inicios = "Vive en Mitre 3|Mitre, 3|Mitre y 3|Mitre y la 3|Mitre entre 3|Mitre, piso 3|Mitre P. 3".split(
        "|",
      );
      const alReves = ["3 esquina Mitre", "Vive en 3 y Mitre", "La 3, casi Mitre", "En 3 entre Mitre y Belgrano"];
      expect(
        salenEnClaro([...cruzar(inicios, [...DETRAS, "metros al fondo", "días"]), ...cruzar(alReves, DETRAS)], {
          domicilio,
        }),
      ).toEqual([]);
    },
  );

  it.each([
    ["palabras de la lista", "demora de la formación, "],
    ["artículos", "el "],
    ["números de una lista", "trenes 3045", " y 6"],
    ["números sueltos", "demora 1", "0"],
    ["espacios detrás de un artículo", "demora de la", " "],
    ["espacios detrás de un número", "tren 5 y 45", " "],
    ["verbos y cantidades", "reponer 3 "],
  ])("REQ-SUC-014: %s en cien mil caracteres se revisan en menos de un segundo", (_, inicio, parte = inicio) => {
    const texto = `mitre tren 3045 ${inicio}${parte.repeat(Math.ceil(100_000 / parte.length))}q`;
    const desde = performance.now();
    nombra(texto, { nombre: "Conductor del tren 3045", legajo: "45", domicilio: "Mitre 742 entre 3 y 4" });
    expect(performance.now() - desde).toBeLessThan(1000);
  });
});

// El número de uno o dos dígitos que rotula el nombre, junto con la palabra «legajo» o «DNI» en cualquier lugar del texto:
// nadie tiene que estar en una lista de cargos para que se reserve.
describe("un legajo corto cargado en el nombre, con cualquier función o sin ella (Ley 25.326, arts. 4 y 10)", () => {
  const TEXTOS = [
    "Revisar el legajo del motorman 45",
    "Citar al legajo del suplente 45",
    "Legajo del banderillero N.º 45",
    "Sancionar al legajo del maquinista suplente 45",
    "Sancionar al legajo nuevo 45",
    "El legajo correspondiente al 45",
    "Citar al 45 y archivar en su legajo",
    "Revisar el legajo disciplinario 45",
    "Revisar el legajo digital N.º 45",
    "Suspender al 45 (ver legajo)",
    "El maquinista 45 fue suspendido; se agregó al legajo",
    "Suspender al 45 por 10 días; consta en el legajo del maquinista; 45 días",
    "Revisar los legajos del relevo 44,45,46",
    "Revisar el legajo del novato 0045",
    "Revisar el legajo cuarenta y cinco",
  ];
  it.each(
    ["Legajo 45", "Pérez, legajo 45", "Leg. 45", "Motorman, legajo N.º 045"].flatMap((nombre) =>
      TEXTOS.map((texto) => [texto, nombre] as const),
    ),
  )("REQ-SUC-014: «%s» se reserva con «%s»", (texto, nombre) => {
    expect(nombraAUnaPersona(texto, [{ nombre }], [])).toBe(true);
  });

  it.each([
    ["Citar al 7, según su legajo", { nombre: "Gómez legajo 7" }],
    ["Pedir el DNI al 45", { nombre: "DNI 45" }],
    ["Verificar el DNI terminado en 456", { nombre: "DNI 30123456" }],
    ["Revisar el legajo del suplente 45", { nombre: "Suplente, legajo a confirmar", legajo: "45" }],
  ])("REQ-SUC-014: «%s» se reserva con %j", (texto, persona) => {
    expect(nombraAUnaPersona(texto, [persona], [])).toBe(true);
  });

  it.each([
    ["Revisar el legajo del maquinista; 45 días", "Legajo 45"],
    ["Revisar el legajo del jefe de tren, en 45 días", "Legajo 45"],
    ["Revisar el legajo del suplente", "Legajo 45"],
    ["Revisar el legajo del suplente 46", "Legajo 45"],
    ["Pedir el DNI a quien circule en 10 días", "Pérez DNI 30123456"],
  ])("REQ-SUC-014: «%s» no se reserva con «%s»", (texto, nombre) => {
    expect(nombraAUnaPersona(texto, [{ nombre }], [])).toBe(false);
  });
});

describe("cada aparición y cada grafía del número (Ley 25.326, arts. 4 y 10)", () => {
  it.each(["cuarentaicinco", "treintaitrés", "ochentaicinco", "cuarentaycinco", "dosmil", "doscientosmil", "milcinco"])(
    "REQ-SUC-014: un número en letras y en una sola palabra se reserva: «legajo %s»",
    (letras) => {
      expect(nombra(`Revisar el legajo ${letras}`, { nombre: "Legajo 45" })).toBe(true);
    },
  );

  it.each([
    // La terminación de un documento, también si empieza con cero.
    ["Verificar el DNI terminado en 056", { nombre: "DNI 30123056" }],
    ["Verificar el DNI terminado en 056", { nombre: "Pérez DNI 30.123.056" }],
    ["Verificar el DNI terminado en 006", { nombre: "DNI 30123006" }],
    ["Verificar el DNI que empieza con 051", { nombre: "DNI 05123456" }],
    // El mismo número, una vez como cantidad y otra como quien es.
    ["Anotar en el legajo del maquinista, 45 días de suspensión para el maquinista 45", { legajo: "45" }],
    ["Suspender al 45; anotar en el legajo del maquinista, 45 días", { legajo: "45" }],
    ["Revisar el legajo del maquinista; 45 días. Citar al L-045", { legajo: "45" }],
    ["Revisar el legajo del maquinista; 45 días para el 45", { nombre: "Maquinista 45" }],
    // La unidad que usa el domicilio, escrita de otra forma.
    ["Vive sobre la Ruta 11, a unos 45 kilómetros de Rosario", { domicilio: "Ruta 11 km 45" }],
    ["Vive sobre la Ruta 11, a unos 45 kms de Rosario", { domicilio: "Ruta 11 kilómetro 45" }],
    ["Vive en Mitre, a unos 45 metros de la vía", { domicilio: "Mitre 742 mts 45" }],
    ["Vive en Mitre, a unos 45 mts de la vía", { domicilio: "Mitre 742 45 m" }],
    ["Vive en Mitre, a unos 45 m de vía", { domicilio: "Mitre 742 45 metros" }],
    // El legajo en su propio campo, pegado a quien reemplaza a otro.
    ["Revisar el legajo del suplente 45", { legajo: "45" }],
    ["Revisar el legajo de la suplente 45 por la omisión", { legajo: "45" }],
    ["Revisar el legajo del maquinista suplente 45", { legajo: "45" }],
    ["Revisar el legajo del motorman N.º 45", { legajo: "45" }],
    ["Revisar los legajos de los relevos 44, 45 y 46", { legajo: "45" }],
  ])("REQ-SUC-014: «%s» con %j se reserva", (texto, dato) => {
    expect(nombra(texto, dato)).toBe(true);
  });

  it.each([
    ["Revisar el legajo del suplente en 45 días", { legajo: "45" }],
    ["Revisar el legajo del suplente 45 días", { legajo: "45" }],
    ["Revisar el legajo del suplente; 45 días", { legajo: "45" }],
    ["Revisar el legajo técnico de la locomotora 45", { legajo: "45" }],
    ["Capacitar a 45 agentes y asentarlo en sus legajos", { legajo: "45" }],
    ["Revisar el legajo del maquinista; 45 días, y a los 45 días de nuevo", { legajo: "45" }],
    ["Verificar el DNI terminado en 057", { nombre: "DNI 30123056" }],
    ["Archivar en el legajo un informe verosímil del militar", { nombre: "Legajo 45" }],
    ["Reponer 45 metros de riel en la estación Mitre", { domicilio: "Mitre 742 km 45" }],
  ])("REQ-SUC-014: «%s» con %j no se reserva", (texto, dato) => {
    expect(nombra(texto, dato)).toBe(false);
  });
});
