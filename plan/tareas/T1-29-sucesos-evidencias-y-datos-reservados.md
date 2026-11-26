---
id: T1-29
titulo: Sucesos: evidencias con huella y verificación, denuncia y datos personales reservados auditados
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-24]
requisitos: [REQ-SUC-010, REQ-SUC-024]
requiere_humano: false
---

## Objetivo

Preservar las evidencias del suceso en `@crm/archivos` con su huella y verificarlas, y guardar la denuncia, los testigos, las víctimas y las lesiones como datos reservados con cada consulta auditada (Ley 25.326).

## Criterio de aceptación

- Cada evidencia se guarda con huella SHA-256, autor, hora de carga y hora de captura; un intento de reemplazarla o borrarla falla.
- La verificación del expediente recalcula las huellas y detecta una evidencia alterada.
- Un suceso con terceros no se presenta sin la denuncia o exposición civil; los datos de testigos, víctimas y lesiones solo los ven los roles autorizados, y cada consulta queda auditada.
- Pasa REQ-SUC-010 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-024 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-20), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- `plataforma/archivos` y `plataforma/auditoria`
- Técnico 8.3.4; SO-001 IV.2 y IV.3.1.2; reglamento operativo arts. 400 a 406

## Notas

- Creada por T0-30 (planificación de la etapa 1).
