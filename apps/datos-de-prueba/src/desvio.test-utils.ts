// Un proxy TCP delante de PostgreSQL que, a partir de `desviar()`, lleva las conexiones nuevas a otra base (T1-375):
// lo mismo que pasa cuando `localhost:5432` deja de ser el PostgreSQL local y pasa a ser un túnel.
//
// Las dos bases están en el mismo servidor, así que el destino se cambia en el primer mensaje del cliente, que es el
// que nombra la base. Las bases de prueba tienen nombres del mismo largo: no cambia el tamaño del mensaje.
import { connect, createServer, type Socket } from "node:net";
import type { BaseDePrueba } from "@crm/db/pruebas";

export type Desvio = {
  /** La misma cadena de conexión, por el puerto del proxy. */
  url(original: string): string;
  /** Las conexiones nuevas pasan a la otra base; las abiertas siguen donde estaban. */
  desviar(): void;
  /** Corta las conexiones de `rol` que no están en medio de nada, salvo la primera del migrador: la que retiene el candado. */
  cortar(rol: "crm_app" | "crm_migrador"): Promise<void>;
  /** Cuántas conexiones llegaron a la otra base. */
  desviadas(): number;
  cerrar(): Promise<void>;
};

export async function levantarDesvio(propia: BaseDePrueba, otra: BaseDePrueba): Promise<Desvio> {
  if (propia.nombre.length !== otra.nombre.length)
    throw new Error("Las dos bases tienen que tener nombres iguales de largo");
  const servidor = new URL(propia.url);
  const conexiones: { rol: string; cliente: Socket }[] = [];
  let desviado = false;
  let desviadas = 0;

  const proxy = createServer((cliente) => {
    const destino = connect(Number(servidor.port || 5432), servidor.hostname);
    for (const [uno, elOtro] of [
      [cliente, destino],
      [destino, cliente],
    ] as const) {
      uno.on("error", () => elOtro.destroy());
      uno.on("close", () => elOtro.destroy());
    }
    cliente.once("data", (inicio) => {
      const mensaje = inicio.toString("latin1");
      const rol = /user\0([^\0]+)\0/.exec(mensaje)?.[1] ?? "";
      conexiones.push({ rol, cliente });
      if (desviado) desviadas += 1;
      destino.write(desviado ? Buffer.from(mensaje.replace(propia.nombre, otra.nombre), "latin1") : inicio);
      cliente.pipe(destino);
      destino.pipe(cliente);
    });
  });
  await new Promise<void>((listo) => proxy.listen(0, "127.0.0.1", listo));
  const { port } = proxy.address() as { port: number };

  return {
    url(original) {
      const url = new URL(original);
      url.hostname = "127.0.0.1";
      url.port = String(port);
      return url.toString();
    },
    desviar() {
      desviado = true;
    },
    async cortar(rol) {
      const deEseRol = conexiones.filter((c) => c.rol === rol).slice(rol === "crm_migrador" ? 1 : 0);
      if (!deEseRol.length) throw new Error(`No hay ninguna conexión de ${rol} para cortar`);
      for (const { cliente } of deEseRol) cliente.destroy();
      // Hasta que el pool se entera de que la perdió.
      await new Promise((listo) => setTimeout(listo, 100));
    },
    desviadas: () => desviadas,
    async cerrar() {
      for (const { cliente } of conexiones) cliente.destroy();
      await new Promise((listo) => proxy.close(listo));
    },
  };
}
