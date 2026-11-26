---
id: T1-20
titulo: Sucesos: dominio de los documentos y requisitos del expediente
etapa: 1
modulo: modulos/sucesos
estado: lista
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
