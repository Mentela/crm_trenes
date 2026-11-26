---
id: T1-87
titulo: Sucesos: lectura auditada de testigos, víctimas, lesiones y descargos con el rol de datos reservados
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-37, T1-38, T1-39, T1-40, T1-86]
requisitos: [REQ-SUC-007, REQ-SUC-024]
requiere_humano: true
---

## Objetivo

Dar acceso a los datos reservados que guardan T1-25 y T1-29 solo a quien tiene el rol `datos_reservados` de T1-86, con cada lectura auditada. Son datos de salud y de víctimas (Ley 25.326): lo aprueba una persona.

## Criterio de aceptación

- Una ruta por suceso devuelve testigos, víctimas, lesiones, la denuncia, los pedidos de informe y los descargos, y los documentos reservados del expediente (/03, /06, /07; T1-24). Exige el rol `datos_reservados` por nombre (T1-86) y, en el caso de uso, carga el suceso y llama `exigir(usuario, "leer", { tipo: "suceso", id, empresa, linea, ramal })`.
- Cada lectura queda en la auditoría con el usuario, el suceso, los campos leídos (sin su valor) y el motivo, que es obligatorio.
- Pasa REQ-SUC-007 y REQ-SUC-024 a `Estado: hecho` (es la última tarea del grafo que los cubre; antes: T1-19, T1-20, T1-25 y T1-29), con al menos un test que nombra cada uno en el título.
- Test de integración: un concesionario sin el rol, un subcontratista, un operador y la CNRT reciben 403; un usuario con el rol pero de otra empresa o de otro ramal recibe 404.
- La pantalla del detalle (T1-37) muestra un botón «Ver datos reservados» solo a quien tiene el rol. Al usarlo, pide el motivo y muestra los datos sin guardarlos en la caché del cliente (tests de componentes con jsdom).

## Fuentes

- [ADR 0004](../../docs/adr/0004-identidad-oidc-keycloak.md); Ley 25.326 de protección de datos personales
- [plan/requisitos/SUC.md](../requisitos/SUC.md) (REQ-SUC-007, REQ-SUC-024)

## Notas

- Creada por la segunda revisión de la PR #40 (sesión principal): primer id libre de seguimiento. Es una hoja del grafo (regla 9 de T0-30) y va después de todas las tareas automáticas de sucesos.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): cierra REQ-SUC-007 y REQ-SUC-024 y suma los documentos reservados de T1-24.
