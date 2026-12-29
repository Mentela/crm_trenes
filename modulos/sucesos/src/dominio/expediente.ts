// Documentos y firmas que exige el expediente de cada suceso y cuándo se puede presentar o cerrar, migrado de la
// demo (domain/expediente.ts). Fuentes: SO-PE-001 V.1.6 a V.1.11, V.2.5, V.3.3, V.3.7, V.4 y V.5, formularios /02 a
// /05; SO-001 IV.4.5; técnico 8.3.6. Las definiciones de campos de cada formulario (editor e impresión) no van acá.
import { type Cargo, type CargoOcupado, ocupaCargo, type Ubicacion, type Usuario } from "@crm/identidad";
import { ErrorDeDominio, prohibido } from "@crm/nucleo";
import { subtipo as buscarSubtipo, type Categoria, type Clase } from "./catalogos.ts";
import { huboOperador } from "./operador.ts";

export type TipoDeDocumento =
  | "informe_descarrilamiento"
  | "informe_tercero"
  | "planilla_recursos"
  | "informe_incidente"
  | "acta_conjunta"
  | "denuncia"
  | "relevamiento"
  | "informe_conjunto_final"
  | "constancia_escribano";

/** Quién firma cada documento. */
export type Firmante =
  | "jefe_via_y_obras"
  | "jefe_transporte"
  | "jefe_mecanica"
  | "jefe_up"
  | "referente_so"
  | "concesionario"
  | "operador";

export const FIRMANTES: Record<Firmante, string> = {
  jefe_via_y_obras: "Jefe de Vía y Obras",
  jefe_transporte: "Jefe de Transporte",
  jefe_mecanica: "Jefe de Mecánica",
  jefe_up: "Jefe de UP",
  referente_so: "Referente de Seguridad Operacional",
  concesionario: "Responsable del concesionario",
  operador: "Responsable del operador ferroviario",
};

/** «presentacion»: el expediente a Seguridad Operacional (5 DH, REQ-SUC-008); «cierre»: el cierre del suceso. */
export type Momento = "presentacion" | "cierre";

export type CampoObligatorio = { clave: string; etiqueta: string };

export type DefinicionDeDocumento = {
  tipo: TipoDeDocumento;
  nombre: string;
  formulario: string;
  norma: string;
  /** Firmas que lo cierran, en orden. */
  firmas: readonly Firmante[];
  /** Contenido sin el cual el documento no está completo. */
  campos: readonly CampoObligatorio[];
};

export const DOCUMENTOS_DEL_EXPEDIENTE: Record<TipoDeDocumento, DefinicionDeDocumento> = {
  informe_descarrilamiento: {
    tipo: "informe_descarrilamiento",
    nombre: "Informe sectorial de descarrilamiento",
    formulario: "SO-PE-001/02",
    // SO-PE-001 V.1.6 a V.1.10: lo redacta el Referente de SO de la UP y lo firman cuatro jefes.
    norma: "SO-PE-001 V.1.6 a V.1.10 y formulario /02",
    firmas: ["jefe_via_y_obras", "jefe_transporte", "jefe_mecanica", "jefe_up"],
    campos: [],
  },
  informe_tercero: {
    tipo: "informe_tercero",
    nombre: "Informe de accidente con terceros",
    formulario: "SO-PE-001/03",
    // SO-PE-001 V.3.7 y V.4: lo redacta el Referente de SO y lo firma el Jefe de UP.
    norma: "SO-PE-001 V.3.7, V.4 y formulario /03",
    firmas: ["jefe_up"],
    campos: [],
  },
  planilla_recursos: {
    tipo: "planilla_recursos",
    nombre: "Planilla de utilización de recursos",
    formulario: "SO-PE-001/04",
    // SO-PE-001 V.1.10 (la firma el Jefe de UP) y V.3.7 (se agrega si hubo daños).
    norma: "SO-PE-001 V.1.10, V.3.7 y formulario /04",
    firmas: ["jefe_up"],
    campos: [],
  },
  informe_incidente: {
    tipo: "informe_incidente",
    nombre: "Informe de incidente",
    formulario: "SO-PE-001/05",
    // SO-PE-001 V.2.5: lo redacta y firma el Referente de SO.
    norma: "SO-PE-001 V.2.5 y formulario /05",
    firmas: ["referente_so"],
    campos: [],
  },
  acta_conjunta: {
    tipo: "acta_conjunta",
    nombre: "Acta conjunta con el operador",
    formulario: "Acta conjunta",
    // SO-001 IV.4.5 y SO-PE-001 V.5: hecho, mecánica y causas, firmada por las dos empresas.
    norma: "SO-001 IV.4.5; SO-PE-001 V.5",
    firmas: ["concesionario", "operador"],
    campos: [
      { clave: "hecho", etiqueta: "Hecho" },
      { clave: "mecanica", etiqueta: "Mecánica" },
      { clave: "causas", etiqueta: "Causas" },
    ],
  },
  denuncia: {
    tipo: "denuncia",
    nombre: "Denuncia policial o exposición civil",
    formulario: "Denuncia o exposición civil",
    // SO-PE-001 V.2.1 y V.3.3.7-8: denuncia en todos los casos; exposición civil si la policía no la toma.
    norma: "SO-PE-001 V.2.1 y V.3.3.7 a V.3.3.8; SO-001 IV.3.1.2 b",
    firmas: [],
    campos: [
      { clave: "comisaria", etiqueta: "Comisaría" },
      { clave: "fecha", etiqueta: "Fecha" },
      { clave: "numero", etiqueta: "Número" },
    ],
  },
  relevamiento: {
    tipo: "relevamiento",
    nombre: "Relevamiento del paso a nivel o cruce",
    formulario: "Relevamiento adjunto",
    // SO-PE-001 V.3.3.3: Infraestructura releva el paso a nivel con el mayor detalle posible.
    norma: "SO-PE-001 V.3.3.2 a V.3.3.4",
    firmas: [],
    campos: [],
  },
  informe_conjunto_final: {
    tipo: "informe_conjunto_final",
    nombre: "Informe conjunto final con el operador",
    formulario: "Informe conjunto",
    // Técnico 8.3.6: la investigación concluye con un informe conjunto del operador y el concesionario.
    norma: "Técnico 8.3.6 y 8.4.1",
    firmas: ["concesionario", "operador"],
    campos: [
      { clave: "causas", etiqueta: "Causas" },
      { clave: "responsables", etiqueta: "Responsables" },
      { clave: "medidas", etiqueta: "Medidas" },
    ],
  },
  constancia_escribano: {
    tipo: "constancia_escribano",
    nombre: "Constancia de escribano del cierre del cruce irregular",
    formulario: "Acta de escribano",
    // SO-PE-001 V.3.3.4: el cierre cuenta con un escribano público que deja constancia de lo actuado.
    norma: "SO-PE-001 V.3.3.4",
    firmas: [],
    campos: [{ clave: "escribano", etiqueta: "Escribano" }],
  },
};

/**
 * Documentos con datos personales reservados (Ley 25.326): el informe /03 lleva los datos de testigos y víctimas
 * (SO-PE-001 V.3.7 y formulario /03) y la denuncia o exposición civil, los del denunciante y los involucrados
 * (SO-PE-001 V.2.1 y V.3.3.7-8). Se guardan marcados `reservado`: el expediente muestra que existen y cuentan para la
 * completitud, pero su contenido no sale por ninguna ruta general (su lectura auditada es T1-87). El pedido de
 * informe /06 y el descargo /07 también son reservados y viven en sus propias tablas (T1-25).
 */
export const DOCUMENTOS_RESERVADOS: readonly TipoDeDocumento[] = ["informe_tercero", "denuncia"];

export const esReservado = (tipo: TipoDeDocumento) => DOCUMENTOS_RESERVADOS.includes(tipo);

/** Solo firma un documento el cargo que su formulario pide (SO-PE-001 V.1.6 a V.1.10, V.2.5, V.3.7 y V.5). */
export function validarFirmante(tipo: TipoDeDocumento, firmante: Firmante): void {
  const definicion = DOCUMENTOS_DEL_EXPEDIENTE[tipo];
  if (definicion.firmas.includes(firmante)) return;
  const pedidas = definicion.firmas.map((f) => FIRMANTES[f]).join(", ");
  throw new ErrorDeDominio({
    codigo: "firmante-no-pedido",
    titulo: "Ese cargo no firma este documento",
    errores: [
      {
        campo: "firmante",
        mensaje: `${definicion.nombre} (${definicion.formulario}) ${
          pedidas ? `lo firman: ${pedidas}` : "no lleva firmas"
        }; no ${FIRMANTES[firmante]}`,
      },
    ],
  });
}

/** Los cargos que firma el operador ferroviario; todos los demás los firma el concesionario. */
export const CARGOS_DEL_OPERADOR: readonly Firmante[] = ["operador"];

/** Quien pone la firma: su empresa y sus roles (los del token). */
export type QuienFirma = { empresa: string; roles: readonly string[] };

/** Las dos empresas del suceso: la dueña del suceso (el concesionario) y la operadora, si la registró el expediente. */
export type PartesDelSuceso = { empresaDelSuceso: string; empresaOperadora: string | null };

/**
 * El cargo funcional de `@crm/identidad` (ADR 0013) que ocupa quien firma por cada firmante del expediente. El acta
 * conjunta y el informe conjunto final los firman los responsables de las dos empresas (SO-001 IV.4.5; SO-PE-001 V.5);
 * los demás, el jefe o el referente que pide su formulario (SO-PE-001 V.1.6 a V.1.10, V.2.5 y V.3.7).
 */
export const CARGO_DEL_FIRMANTE: Record<Firmante, Cargo> = {
  jefe_via_y_obras: "jefe_via_y_obras",
  jefe_transporte: "jefe_transporte",
  jefe_mecanica: "jefe_mecanica",
  jefe_up: "jefe_up",
  referente_so: "referente_so",
  concesionario: "responsable_concesionario",
  operador: "responsable_operador",
};

/**
 * La firma queda atada a la empresa de quien la pone, no solo al cargo que se declara (SO-001 IV.4.5 y SO-PE-001 V.5:
 * el acta la firman los responsables de las dos empresas). El cargo del operador lo firma un usuario con rol `operador`
 * de la empresa operadora que registró el expediente; los demás cargos, un usuario con rol `concesionario` de la
 * empresa del suceso (T1-24). Las firmas del expediente exigen además el cargo: `validarQuienFirma`.
 */
export function validarEmpresaQueFirma(firmante: Firmante, quien: QuienFirma, partes: PartesDelSuceso): void {
  if (CARGOS_DEL_OPERADOR.includes(firmante)) {
    if (partes.empresaOperadora === null) {
      throw new ErrorDeDominio({
        codigo: "expediente-sin-operadora",
        titulo: "El expediente no registra la empresa operadora",
        errores: [
          { campo: "empresaOperadora", mensaje: "Registrá en el expediente la empresa operadora antes de que firme" },
        ],
      });
    }
    if (quien.roles.includes("operador") && quien.empresa === partes.empresaOperadora) return;
    throw prohibido(`${FIRMANTES[firmante]} lo firma un usuario de la empresa operadora del suceso`);
  }
  if (quien.roles.includes("concesionario") && quien.empresa === partes.empresaDelSuceso) return;
  throw prohibido(`${FIRMANTES[firmante]} lo firma un usuario del concesionario dueño del suceso`);
}

/**
 * Quien firma un documento del expediente es de la empresa que corresponde (`validarEmpresaQueFirma`) y ocupa el cargo
 * con el que firma en la línea y el ramal del suceso (ADR 0013, opción A; SO-PE-001 V.1.6 a V.1.10, V.2.5, V.3.7 y V.5;
 * SO-001 IV.4.5): un Jefe de Vía y Obras de una línea no firma por otra, ni un usuario del concesionario por un jefe que
 * no es. Devuelve el cargo ocupado con el que firma (el más específico para esa ubicación), que la firma guarda.
 */
export function validarQuienFirma(
  firmante: Firmante,
  quien: Usuario,
  partes: PartesDelSuceso & Ubicacion,
): CargoOcupado {
  validarEmpresaQueFirma(firmante, quien, partes);
  const cargo = CARGO_DEL_FIRMANTE[firmante];
  const ocupados = (quien.cargos ?? []).filter((ocupado) => ocupaCargo({ ...quien, cargos: [ocupado] }, cargo, partes));
  // Del más específico al más general: el del ramal, el de la línea, el de toda la concesión.
  const especificidad = (o: CargoOcupado) => (o.ramal !== undefined ? 2 : o.linea !== undefined ? 1 : 0);
  const [elegido] = ocupados.sort((a, b) => especificidad(b) - especificidad(a));
  if (elegido) return elegido;
  const donde = [partes.linea && `la línea ${partes.linea}`, partes.ramal && `el ramal ${partes.ramal}`]
    .filter(Boolean)
    .join(", ");
  throw prohibido(
    `${FIRMANTES[firmante]} lo firma quien ocupa ese cargo${donde ? ` en ${donde}` : ""}; tu usuario no lo ocupa`,
  );
}

/**
 * Separación de funciones (técnico 8.3.2 y 8.3.3; SO-PE-001 V.1.11): el expediente lo presenta a Seguridad Operacional
 * el concesionario dueño del suceso. Un subcontratista o un operador pueden cargar o firmar lo suyo, pero presentar es
 * del concesionario, aunque el suceso esté en su alcance.
 */
export function validarQuienPresenta(quien: QuienFirma, empresaDelSuceso: string): void {
  if (quien.roles.includes("concesionario") && quien.empresa === empresaDelSuceso) return;
  throw prohibido("El expediente lo presenta a Seguridad Operacional un usuario del concesionario dueño del suceso");
}

/** Lo que el expediente necesita saber del suceso. */
export type SucesoParaExpediente = {
  clase: Clase;
  categoria: Categoria;
  subtipo: string | null;
  conTerceros: boolean;
  /** Lo que dice el expediente: involucra un tren de un operador ferroviario (no de operación propia). */
  conOperador: boolean;
  /** El suceso está vinculado a un convenio de pasajeros: cuenta como operador (`huboOperador`). */
  conConvenio?: boolean;
  /** Hubo daños materiales (vía, material o terceros). */
  conDanos: boolean;
  /** Formulario /03: paso a nivel regular o clandestino (cruce irregular). */
  pasoANivel: "regular" | "cruce_irregular" | null;
};

export type DocumentoDelExpediente = {
  id: string;
  tipo: TipoDeDocumento;
  /** Firmas puestas hasta ahora. */
  firmas: readonly Firmante[];
  contenido: Readonly<Record<string, string | null | undefined>>;
};

export type Requisito = DefinicionDeDocumento & { momento: Momento; motivo: string };

export type Faltante = {
  tipo: TipoDeDocumento;
  nombre: string;
  formulario: string;
  /** «falta»: no hay documento de ese tipo; «incompleto»: lo hay, pero le faltan firmas o contenido. */
  motivo: "falta" | "incompleto";
  /** El documento más avanzado de ese tipo, si hay alguno. */
  documentoId: string | null;
  firmas: Firmante[];
  campos: string[];
  detalle: string;
};

function enPasoANivel(s: SucesoParaExpediente): boolean {
  return s.pasoANivel !== null || Boolean(buscarSubtipo(s.categoria, s.subtipo)?.enPasoANivel);
}

/** SO-PE-001 V.3.3.2 a V.3.3.4: un accidente (no un incidente) en un paso a nivel o un cruce irregular. */
export function accidenteEnPasoANivel(s: SucesoParaExpediente): boolean {
  return s.clase === "accidente" && enPasoANivel(s);
}

/** Los documentos que exige el expediente del suceso, en orden. El cierre suma los suyos a los de la presentación. */
export function requisitosDelExpediente(s: SucesoParaExpediente, momento: Momento = "presentacion"): Requisito[] {
  const requisitos: Requisito[] = [];
  const exigir = (tipo: TipoDeDocumento, motivo: string, en: Momento = "presentacion") =>
    requisitos.push({ ...DOCUMENTOS_DEL_EXPEDIENTE[tipo], momento: en, motivo });

  if (s.clase === "incidente") {
    // SO-PE-001 V.2.5: el expediente del incidente lleva el informe /05.
    exigir("informe_incidente", "Incidente");
  } else {
    const descarrilamiento = s.categoria === "descarrilamiento";
    // SO-PE-001 V.4: el corte de vía se informa con el formulario de accidentes con terceros.
    const corteDeVia = s.categoria === "otros" && s.subtipo === "corte_via";
    if (descarrilamiento) exigir("informe_descarrilamiento", "Descarrilamiento");
    if (s.conTerceros || corteDeVia)
      exigir("informe_tercero", s.conTerceros ? "Accidente con terceros" : "Corte de vía");
    // SO-PE-001 V.1.10: la /04 va siempre en el descarrilamiento; V.3.7: en los demás, si hubo daños.
    if (descarrilamiento || ((s.conTerceros || corteDeVia) && s.conDanos)) {
      exigir("planilla_recursos", descarrilamiento ? "Descarrilamiento" : "Hubo daños");
    }
  }

  // SO-001 IV.4.5; SO-PE-001 V.5: con un tren de un operador, acta conjunta firmada por las dos empresas.
  const conOperador = huboOperador(s);
  const porElOperador = s.conOperador ? "Tren de un operador" : "Vinculado a un convenio de pasajeros";
  if (conOperador) exigir("acta_conjunta", porElOperador);
  // SO-PE-001 V.2.1 y V.3.3.7-8: la denuncia se hace en todos los casos con terceros.
  if (s.conTerceros) exigir("denuncia", "Suceso con terceros");
  // SO-PE-001 V.3.3.2 a V.3.3.4: después de un accidente en un paso a nivel o cruce irregular, el relevamiento.
  const accidenteEnPaso = accidenteEnPasoANivel(s);
  if (accidenteEnPaso) exigir("relevamiento", "Accidente en un paso a nivel o cruce");

  if (momento === "cierre") {
    // Técnico 8.3.6: la investigación con operador concluye con el informe conjunto final.
    if (conOperador) exigir("informe_conjunto_final", porElOperador, "cierre");
    // SO-PE-001 V.3.3.4: el cierre del cruce irregular con constancia de escribano.
    if (accidenteEnPaso && s.pasoANivel === "cruce_irregular") {
      exigir("constancia_escribano", "Accidente en un cruce irregular", "cierre");
    }
  }
  return requisitos;
}

const lleno = (valor: string | null | undefined) => typeof valor === "string" && valor.trim() !== "";

function pendientesDe(req: DefinicionDeDocumento, doc: DocumentoDelExpediente) {
  return {
    firmas: req.firmas.filter((f) => !doc.firmas.includes(f)),
    campos: req.campos.filter((c) => !lleno(doc.contenido[c.clave])).map((c) => c.clave),
  };
}

function detalleDe(req: DefinicionDeDocumento, firmas: Firmante[], campos: string[]): string {
  const partes = [
    ...(campos.length
      ? [`falta ${campos.map((c) => req.campos.find((x) => x.clave === c)?.etiqueta ?? c).join(", ")}`]
      : []),
    ...(firmas.length ? [`falta la firma de ${firmas.map((f) => FIRMANTES[f]).join(", ")}`] : []),
  ];
  return `${req.nombre} (${req.formulario}): ${partes.join("; ")}`;
}

/**
 * Lo que le falta al expediente para el momento pedido: la lista vacía quiere decir que está completo. Entre varios
 * documentos del mismo tipo vale el más avanzado.
 */
export function faltantesDelExpediente(
  s: SucesoParaExpediente,
  documentos: readonly DocumentoDelExpediente[],
  momento: Momento = "presentacion",
): Faltante[] {
  const faltantes: Faltante[] = [];
  for (const req of requisitosDelExpediente(s, momento)) {
    const candidatos = documentos
      .filter((d) => d.tipo === req.tipo)
      .map((d) => ({ doc: d, ...pendientesDe(req, d) }))
      .sort((a, b) => a.firmas.length + a.campos.length - (b.firmas.length + b.campos.length));
    const mejor = candidatos[0];
    if (!mejor) {
      faltantes.push({
        tipo: req.tipo,
        nombre: req.nombre,
        formulario: req.formulario,
        motivo: "falta",
        documentoId: null,
        firmas: [],
        campos: [],
        detalle: `Falta ${req.nombre} (${req.formulario}): ${req.motivo.toLowerCase()}`,
      });
    } else if (mejor.firmas.length || mejor.campos.length) {
      faltantes.push({
        tipo: req.tipo,
        nombre: req.nombre,
        formulario: req.formulario,
        motivo: "incompleto",
        documentoId: mejor.doc.id,
        firmas: mejor.firmas,
        campos: mejor.campos,
        detalle: detalleDe(req, mejor.firmas, mejor.campos),
      });
    }
  }
  return faltantes;
}

/**
 * El expediente no se presenta (ni el suceso se cierra) con algún documento o firma faltante (REQ-SUC-008, 011, 012,
 * 024 y 032). Lanza un ErrorDeDominio 422 con todos los faltantes juntos.
 */
export function validarExpediente(
  s: SucesoParaExpediente,
  documentos: readonly DocumentoDelExpediente[],
  momento: Momento = "presentacion",
): void {
  const faltantes = faltantesDelExpediente(s, documentos, momento);
  if (!faltantes.length) return;
  throw new ErrorDeDominio({
    codigo: "expediente-incompleto",
    titulo:
      momento === "cierre"
        ? "El suceso no se puede cerrar: el expediente está incompleto"
        : "El expediente está incompleto y no se puede presentar",
    errores: faltantes.map((f) => ({ campo: f.tipo, mensaje: f.detalle })),
  });
}

/** Los datos del expediente que deciden qué documentos y firmas se exigen. */
export type DatosQueDecidenLoExigido = { suceso: SucesoParaExpediente; empresaOperadora: string | null };

/** SO-001 IV.4.5; SO-PE-001 V.5: la empresa operadora firma el acta conjunta, así que solo existe si hubo operador. */
export function validarEmpresaOperadoraConOperador(conOperador: boolean, empresaOperadora: string | null): void {
  if (conOperador || empresaOperadora === null) return;
  throw new ErrorDeDominio({
    codigo: "empresa-operadora-sin-operador",
    titulo: "Sin un tren de un operador no hay empresa operadora",
    errores: [{ campo: "empresaOperadora", mensaje: "La empresa operadora se registra solo si hubo un operador" }],
  });
}

/**
 * Un cambio de los datos del expediente no puede liberar a una parte de lo que tiene que presentar o firmar
 * (REQ-SUC-008 y REQ-SUC-011). Con la empresa operadora registrada no se quita el operador ni se borra la empresa
 * (SO-PE-001 V.5: el acta conjunta la firman las dos), y un dato no deja de exigir un documento que ya está cargado.
 * Deshacer esos datos pide una decisión (quién y cómo) que este caso de uso no toma: responde 409.
 */
export function validarCambioDelExpediente(
  antes: DatosQueDecidenLoExigido,
  despues: DatosQueDecidenLoExigido,
  cargados: readonly TipoDeDocumento[],
): void {
  if (antes.empresaOperadora !== null && (!despues.suceso.conOperador || despues.empresaOperadora === null)) {
    throw new ErrorDeDominio({
      codigo: "operador-registrado",
      titulo: "La empresa operadora ya está registrada",
      estado: 409,
      detalle:
        "Con la empresa operadora registrada no se quita el operador ni se borra la empresa: firma el acta conjunta",
    });
  }
  validarEmpresaOperadoraConOperador(despues.suceso.conOperador, despues.empresaOperadora);
  const siguen = new Set(requisitosDelExpediente(despues.suceso, "cierre").map((r) => r.tipo));
  const seCaen = requisitosDelExpediente(antes.suceso, "cierre").filter(
    (r) => !siguen.has(r.tipo) && cargados.includes(r.tipo),
  );
  if (!seCaen.length) return;
  throw new ErrorDeDominio({
    codigo: "documento-exigido-cargado",
    titulo: "El cambio deja de exigir documentos que ya están cargados",
    estado: 409,
    errores: seCaen.map((r) => ({
      campo: r.tipo,
      mensaje: `${r.nombre} (${r.formulario}) ya está cargado: el dato que lo exige no se quita`,
    })),
  });
}
