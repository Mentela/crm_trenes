// Se carga con `--import` antes de servidor.ts: el proceso real de la API, con el tope de T1-640 simulado en la base.
import { crearPool } from "@crm/db";
import { simularElTope } from "./topeDeLaAuditoria.test-utils.ts";

// El pool no se conecta hasta usarlo: solo sirve para llegar al prototipo de la clase, que es la de todos.
const pool = crearPool({ url: "postgres://sin-usar@127.0.0.1:1/sin-usar" });
simularElTope(Object.getPrototypeOf(pool), 200);
