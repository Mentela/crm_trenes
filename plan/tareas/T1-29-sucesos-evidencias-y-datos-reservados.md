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
- Un suceso con terceros no se presenta sin la denuncia o exposición civil; los datos de testigos, víctimas y lesiones son reservados. Se pueden cargar, pero **ninguna ruta de esta tarea los devuelve** a ningún rol (tampoco al concesionario): viven en tablas propias marcadas `reservado` en la migración (T1-56 las deja fuera de las exportaciones) y las rutas de consulta y los listados no las leen. Test: un concesionario, un subcontratista, un operador y la CNRT dentro del alcance no reciben esos campos por ninguna ruta. Su lectura auditada con el rol de datos reservados es T1-87.
- Toda ruta que cuelga de un suceso (por su id o por el id de una evidencia) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al leer o agregar una evidencia o los datos reservados de ese suceso, y no ven nada de ese suceso en los listados.
- Pasa REQ-SUC-010 a `Estado: hecho`, con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-024 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-20), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- `plataforma/archivos` y `plataforma/auditoria`
- Técnico 8.3.4; SO-001 IV.2 y IV.3.1.2; reglamento operativo arts. 400 a 406

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la segunda revisión de la PR #40 (sesión principal): los datos reservados no salen por ninguna ruta automática; su lectura queda en T1-87, que depende del rol de T1-86 (el modelo de identidad no puede expresar hoy «roles autorizados»).
