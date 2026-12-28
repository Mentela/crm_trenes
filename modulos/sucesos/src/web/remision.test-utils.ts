// Documentos y envíos a la CNRT como los devuelven las rutas de T1-72 y T1-474, para los tests de las pantallas.
import type { DocumentoALaCnrt, EnvioALaCnrt } from "./remision.ts";

export const HUELLA = "b7d04f6a8c5e1b2d3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2aa3f1c9e2";

/** Un envío del 10/9/2027 a las 08:30, cargado a las 08:35 por otra persona. */
export const envioDeEjemplo = (cambios: Partial<EnvioALaCnrt> = {}): EnvioALaCnrt => ({
  id: "env_00000000-0000-4000-8000-000000000001",
  documentoId: "inf_00000000-0000-4000-8000-000000000001",
  huella: HUELLA,
  enviadoEn: "2027-09-10T11:30:00.000Z",
  registradoEn: "2027-09-10T11:35:00.000Z",
  canal: "correo_electronico",
  destinatario: "partes@cnrt.example",
  constancia: "Acuse 4471",
  registradoPor: "usuario:u-otro",
  archivo: null,
  aValidar: false,
  puedeValidar: false,
  validacion: null,
  rechazoAnterior: null,
  anulacion: null,
  ...cambios,
});

/** El parte del 9/9/2027 de Belgrano, emitido el 10/9 a las 08:00 y sin enviar. */
export const documentoDeEjemplo = (cambios: Partial<DocumentoALaCnrt> = {}): DocumentoALaCnrt => ({
  id: "inf_00000000-0000-4000-8000-000000000001",
  empresa: "concesionaria",
  linea: "belgrano",
  tipo: "parte_diario",
  periodo: "2027-09-09",
  version: 1,
  corte: "2027-09-10T11:00:00.000Z",
  huella: HUELLA,
  sucesos: 2,
  textosReservados: [],
  emitidoEn: "2027-09-10T11:00:20.000Z",
  remision: { vence: "2027-09-11T02:59:59.999Z", estado: "pendiente", cumplidaEn: null, aValidarEn: null },
  envios: [],
  ...cambios,
});
