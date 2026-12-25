// Regla de `eventos.outbox.datos` en la exportación sin los datos reservados (Ley 25.326; REQ-PLA-011; T1-480). Los
// textos de cada caso son los que da PostgreSQL: el jsonb y el literal del text[].
import { quitarReservados } from "@crm/eventos";
import { describe, expect, it } from "vitest";
import { reservarDatosDelEvento } from "./reservadosDeLosEventos.ts";

const OBJETO_ENTERO = '"[reservado]"';
const VALOR = "LEG-48213";

const tratar = (datos: unknown, reservados: string) =>
  reservarDatosDelEvento({ datos: JSON.stringify(datos), reservados });

describe("reservar lo que cada evento declara reservado", () => {
  it("REQ-PLA-011: sin rutas reservadas, el texto sale tal cual, sin pasar por JSON", () => {
    const datos = '{"km": 12.50, "n": 12345678901234567890}';
    expect(reservarDatosDelEvento({ datos, reservados: "{}" })).toBe(datos);
  });

  const casos: [string, Record<string, unknown>, string[], Record<string, unknown>][] = [
    [
      "un objeto entero",
      { sucesoId: "suc_1", conductor: { legajo: VALOR } },
      ["conductor"],
      { sucesoId: "suc_1", conductor: "[reservado]" },
    ],
    [
      "un dato adentro de un objeto",
      { victima: { dni: VALOR, edad: 40 } },
      ["victima.dni"],
      { victima: { dni: "[reservado]", edad: 40 } },
    ],
    [
      "un dato en cada elemento de una lista",
      {
        testigos: [
          { dni: VALOR, orden: 1 },
          { dni: "2", orden: 2 },
        ],
        linea: "belgrano",
      },
      ["testigos.dni", "linea"],
      {
        testigos: [
          { dni: "[reservado]", orden: 1 },
          { dni: "[reservado]", orden: 2 },
        ],
        linea: "[reservado]",
      },
    ],
    ["una lista entera", { nombres: [VALOR, "otro"] }, ["nombres"], { nombres: "[reservado]" }],
    [
      "un número y un booleano",
      { legajo: 48213, herido: false },
      ["legajo", "herido"],
      { legajo: "[reservado]", herido: "[reservado]" },
    ],
    ["un dato vacío: sigue nulo", { dni: null, km: 1 }, ["dni"], { dni: null, km: 1 }],
    ["una lista sin elementos", { testigos: [], km: 1 }, ["testigos.dni"], { testigos: [], km: 1 }],
    [
      "una ruta adentro de otra, en los dos órdenes",
      { a: { x: VALOR }, b: { x: VALOR } },
      ["a", "a.x", "b.x", "b"],
      { a: "[reservado]", b: "[reservado]" },
    ],
  ];
  for (const [caso, datos, rutas, esperado] of casos) {
    it(`REQ-PLA-011: sale «[reservado]» en el lugar del dato: ${caso}`, () => {
      const salida = JSON.parse(tratar(datos, `{${rutas.join(",")}}`) as string);
      expect(salida).toEqual(esperado);
      // Lo demás es lo mismo que recibe un sistema externo.
      expect(quitarReservados(salida, rutas)).toEqual(quitarReservados(datos, rutas));
    });
  }

  it("REQ-PLA-011: una clave `__proto__` propia se reserva y no toca prototipos", () => {
    const salida = reservarDatosDelEvento({
      datos: `{"__proto__": {"dni": "${VALOR}"}}`,
      reservados: "{__proto__.dni}",
    });
    expect(salida).toBe('{"__proto__":{"dni":"[reservado]"}}');
    expect(({} as { dni?: string }).dni).toBeUndefined();
  });

  const conductor = { conductor: { legajo: VALOR } };
  const inesperados: [string, string | null | undefined, string | null | undefined][] = [
    ["una ruta que el evento no trae", JSON.stringify(conductor), "{conductor.dni}"],
    ["una ruta que está y otra que no", JSON.stringify(conductor), "{conductor,victima}"],
    ["una ruta que falta en un elemento de la lista", `{"t":[{"dni":"1"},{"doc":"${VALOR}"}]}`, "{t.dni}"],
    ["una ruta que sigue adentro de un texto", `{"conductor":"${VALOR}"}`, "{conductor.legajo}"],
    ["una ruta heredada del prototipo", JSON.stringify(conductor), "{constructor.name}"],
    ["una ruta con una forma inválida", JSON.stringify(conductor), '{"conductor legajo"}'],
    ["una ruta vacía", JSON.stringify(conductor), '{""}'],
    ["un elemento nulo", JSON.stringify(conductor), "{conductor,NULL}"],
    ["una lista de listas", JSON.stringify(conductor), "{{conductor},{conductor}}"],
    ["una lista con otros límites", JSON.stringify(conductor), "[2:2]={conductor}"],
    ["una ruta que `publicar` no admite", `{"año":"${VALOR}"}`, "{año}"],
    ["un literal cortado al final", `{"conducto":1,"conductor":"${VALOR}"}`, "{conductor"],
    ["un literal cortado al principio", `{"onductor":1,"conductor":"${VALOR}"}`, "conductor}"],
    ["`reservados` vacío", JSON.stringify(conductor), ""],
    ["`reservados` nulo", JSON.stringify(conductor), null],
    ["`reservados` ausente", JSON.stringify(conductor), undefined],
    ["datos que son una lista", JSON.stringify([conductor]), "{conductor}"],
    ["datos que son un texto", JSON.stringify(VALOR), "{conductor}"],
    ["datos nulos", "null", "{conductor}"],
    ["datos que no son un JSON", `{"conductor": ${VALOR}`, "{conductor}"],
    ["datos ausentes", undefined, "{conductor}"],
    [
      "datos más anidados de lo que se puede recorrer",
      `{"a":1,"b":${"[".repeat(200_000)}"${VALOR}"${"]".repeat(200_000)}}`,
      "{a}",
    ],
  ];
  for (const [caso, datos, reservados] of inesperados) {
    it(`REQ-PLA-011: sale «[reservado]» en lugar del objeto entero, sin lanzar: ${caso}`, () => {
      const fila = {
        ...(datos === undefined ? {} : { datos }),
        ...(reservados === undefined ? {} : { reservados }),
      };
      expect(reservarDatosDelEvento(fila)).toBe(OBJETO_ENTERO);
    });
  }
});
