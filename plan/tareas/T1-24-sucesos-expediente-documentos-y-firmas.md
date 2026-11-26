---
id: T1-24
titulo: Sucesos: expediente con documentos, firmas, versiones y acta conjunta, reloj de 5 días hábiles y completitud
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-22, T1-23]
requisitos: [REQ-SUC-008, REQ-SUC-011]
requiere_humano: false
---

## Objetivo

Casos de uso y rutas del expediente: cargar documentos de los formularios del SO-PE-001, firmarlos, versionarlos y presentar el expediente solo cuando está completo, con el reloj de 5 días hábiles.

## Criterio de aceptación

- El reloj del expediente vence al final del quinto día hábil posterior al suceso, sin feriados nacionales, y se cumple al presentarlo.
- No se presenta si falta un documento o una firma de los que pide el tipo de suceso (dominio de T1-20); con operador, el acta conjunta con una sola firma queda pendiente y bloquea la presentación.
- Cada documento y firma se audita y publica su evento; rutas con `config.permiso` y OpenAPI.
- Los documentos con datos personales reservados (informe /03 con testigos y víctimas, pedido de informe /06, descargo /07 y la denuncia o exposición civil) se guardan marcados `reservado`. No salen en los listados ni en la descarga del expediente, ni por ninguna otra ruta de esta tarea. El expediente muestra solo que existen, que alcanza para la completitud. Su lectura es T1-87. Test: un subcontratista y la CNRT dentro del alcance no obtienen esos archivos por ninguna ruta del módulo. La auditoría de lo reservado guarda solo el id del registro, o una huella HMAC con una clave del servidor que nunca se exporta; nunca el valor ni un SHA-256 simple de un dato chico (un DNI o un nombre se recuperan probando candidatos). El SHA-256 simple queda para los archivos. Test que lee la fila de `auditoria.registro` y no encuentra ni el dato ni su SHA-256.
- Toda ruta que cuelga de un suceso (por su id o por el id de un documento o una firma) carga el suceso en el caso de uso y llama `exigir(usuario, accion, { tipo: "suceso", id, empresa, linea, ramal })` antes de leer o escribir; los listados filtran en SQL con `filtroDeAlcance`. Test de integración: un usuario de otra empresa y uno de otro ramal reciben 404 al leer el expediente o agregarle un documento o una firma, y no ven nada de ese suceso en los listados.
- Pasa REQ-SUC-008 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-19, T1-20), con al menos un test que lo nombra en el título.
- Pasa REQ-SUC-011 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-20), con al menos un test que lo nombra en el título.

## Fuentes

- [plan/requisitos/SUC.md](../requisitos/SUC.md)
- C:/Users/loren/Proyectos/demo_trenes/api/src/servicios/expediente.ts
- Técnico 8.3.2 y 8.3.3; SO-PE-001 V.1.6 a V.1.11 y V.5

## Notas

- Creada por T0-30 (planificación de la etapa 1).
- Ajustada por la revisión de la PR #40: autorización por recurso (`config.permiso` solo mira el rol; el alcance sobre el recurso lo aplica el caso de uso, `plataforma/identidad/src/plugin.ts`).
- Ajustada por la tercera revisión de la PR #40 (sesión principal): los documentos /03, /06, /07 y la denuncia son reservados (hallazgo: los datos reservados también vivían en documentos del expediente).
- Ajustada por la cuarta revisión de la PR #40 (sesión principal): la auditoría de lo reservado no guarda un SHA-256 simple del valor (reversible por fuerza bruta).
