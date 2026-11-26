import { crearApp } from "./app.ts";

const puerto = Number(process.env.PUERTO_API ?? 4100);
const app = crearApp({ logger: true });

await app.listen({ port: puerto, host: "0.0.0.0" });
