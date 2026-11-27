---
id: T1-20
titulo: Sucesos: dominio de los documentos y requisitos del expediente
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-18]
requisitos: [REQ-SUC-008, REQ-SUC-011, REQ-SUC-012, REQ-SUC-024, REQ-SUC-032]
requiere_humano: false
---

## Objetivo

Migrar de la demo las reglas puras que dicen qué documentos y firmas exige el expediente de cada tipo de suceso y cuándo se puede presentar.

## Criterio de aceptación

- Descarrilamiento: informe sectorial /02 con las cuatro firmas y planilla /04; accidente con terceros o corte de vía: informe /03, con la /04 si hubo daños; incidente: informe /05.
- Con un tren de un operador exige el acta conjunta con hecho, mecánica y causas y las dos firmas, y para cerrar, el informe conjunto final firmado por las dos partes.
- Con terceros exige la denuncia o exposición civil (comisaría, fecha y número); en un paso a nivel o cruce irregular, el relevamiento adjunto y, para cerrar un cruce irregular, la constancia de escribano.
- La función de completitud devuelve la lista de faltantes; con alguno, el expediente no se puede presentar.
- Deja REQ-SUC-008 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-24.
- Deja REQ-SUC-011 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-24.
- Deja REQ-SUC-012 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-74.
- Deja REQ-SUC-024 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-87.
- Deja REQ-SUC-032 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-25.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/domain/expediente.ts
- SO-PE-001 V.1.6 a V.1.11, V.3.3 y formularios /02 a /05; SO-001 IV.4.5

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): REQ-SUC-024 lo cierra T1-87.
- Hecha por el agente de T1-20. Plan: dominio puro en `modulos/sucesos/src/dominio/expediente.ts` (sin pantallas, endpoints ni tablas), tests primero en `expediente.test.ts` con un caso por criterio y el requisito en el título.
  - `DOCUMENTOS_DEL_EXPEDIENTE`: cada documento con formulario, norma, firmas en orden y contenido obligatorio. /02 con las cuatro firmas (Vía y Obras, Transporte, Mecánica y UP, SO-PE-001 V.1.6 a V.1.10); /03 y /04 con el Jefe de UP (V.1.10, V.3.7, V.4); /05 con el Referente de SO (V.2.5); acta conjunta con hecho, mecánica y causas (SO-001 IV.4.5; V.5) e informe conjunto final con causas, responsables y medidas (técnico 8.3.6), los dos firmados por concesionario y operador; denuncia o exposición civil con comisaría, fecha y número; relevamiento adjunto; constancia de escribano (V.3.3.4).
  - `requisitosDelExpediente(suceso, momento)`, `faltantesDelExpediente(suceso, documentos, momento)` (lista de faltantes; vacía = completo; entre varios documentos del mismo tipo vale el más avanzado) y `validarExpediente` (ErrorDeDominio 422 `expediente-incompleto` con todos los faltantes). El momento «cierre» suma el informe conjunto final y la constancia de escribano a lo de la presentación.
  - Lecturas a validar con el asesor: el /05 lleva solo la firma del Referente de SO (V.2.5), aunque el formulario tiene también la del agente informante; el acta conjunta se exige con un tren de un operador en cualquier suceso, como dice REQ-SUC-011, aunque SO-001 IV.4.5 habla de accidentes; el relevamiento y la constancia de escribano van solo después de un accidente (V.3.3 es del accidente con terceros), no en la incidencia «apertura de cruce no autorizado»; un accidente sin descarrilamiento, terceros ni corte de vía (por ejemplo, colisión entre trenes propios) no tiene formulario propio en SO-PE-001 y no exige ninguno de los /02 a /05.
  - Fuera de alcance: el pedido de informe /06, el descargo /07, el registro fotográfico y la definición de campos de cada formulario (editor e impresión) que tenía la demo; los arman las tareas del expediente (T1-24 y siguientes).
  - REQ-SUC-011, 012, 024 y 032 pasan a `en-curso` (008 ya lo estaba). Verificación: `pnpm verificar` contra la base `crm_t1_20`.
