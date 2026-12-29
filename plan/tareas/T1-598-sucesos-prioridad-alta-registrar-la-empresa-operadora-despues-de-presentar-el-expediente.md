---
id: T1-598
titulo: Sucesos: prioridad alta: registrar la empresa operadora después de presentar el expediente
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-405]
requisitos: [REQ-SUC-012, REQ-SUC-028]
requiere_humano: true
---

## Objetivo

Un suceso con el expediente ya presentado «sin operador» no se puede cerrar si está vinculado a un convenio de pasajeros, o si se lo vincula después: el cierre pide el acta y el informe conjuntos, lo presentado no cambia y sin empresa operadora nadie firma por el operador ([T1-405](T1-405-sucesos-un-convenio-de-pasajeros-cuenta-como-operador-en-la-investigacion-y-en-el-cierre.md)). **Tiene que estar antes de cargar datos reales.**

## Criterio de aceptación

- El concesionario de la empresa del suceso, y nadie más, registra la empresa operadora después de presentar: un registro aparte, con motivo y auditado. Lo presentado no cambia y se sigue viendo como se presentó.
- Después se pueden cargar y firmar el acta conjunta y el informe conjunto, como complemento posterior y con su fecha. Recién ahí se cierra. Un test recorre el camino entero.
- Vale para cualquier suceso presentado «sin operador», con convenio o sin él.
- Al vincular un convenio a un suceso presentado «sin operador», la respuesta lo avisa y le llega un aviso al concesionario, también si lo hizo un subcontratista.
- La derivación de avisos (`src/aplicacion/avisos.ts`) decide si hubo operador con `huboOperador`, no solo con el expediente.
- El dato del convenio deja de ser optativo en `SucesoParaExpediente` y en `DatosDelOperador`: hoy, quien se olvida de pasarlo no se entera y vale «sin convenio».
- La pantalla del expediente (`ExpedienteDelSuceso.tsx`) muestra también el convenio: hoy dice operador «No» en un suceso vinculado.
- Firma quien firma hoy: un usuario con rol `operador` de la empresa registrada (ADR 0013, opción A). Cambia cuándo se registra esa empresa, no quién firma, y por eso no pide un ADR. Si hiciera falta que firme otro, va un ADR `Propuesta` y la tarea se bloquea.
- Tests por ruta, atendidos con `crm_app`, vistos en rojo antes. OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde, y e2e si cambia una pantalla.

## Fuentes

- Técnico 8.3.2, 8.3.3 y 8.3.6; SO-001 IV.4.5; SO-PE-001 V.5; REQ-SUC-012 y REQ-SUC-028.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Decidida por la sesión de revisión en la PR #607, 2026-12-29, por delegación.
