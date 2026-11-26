---
id: T1-88
titulo: Bienes: lectura auditada de la identidad del ocupante con el rol de datos reservados
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-45, T1-86]
requisitos: [REQ-BIE-004]
requiere_humano: true
---

## Objetivo

Dar acceso a la identidad de los ocupantes de inmuebles que guarda T1-44 solo a quien tiene el rol `datos_reservados` de T1-86, con cada lectura auditada (Ley 25.326).

## Criterio de aceptación

- Una ruta por ocupación devuelve la identidad del ocupante. Exige el rol `datos_reservados` por nombre (T1-86) y, en el caso de uso, carga la ocupación a través de su bien y llama `exigir(usuario, "leer", { tipo, id, empresa, linea, ramal })`.
- Cada lectura queda en la auditoría con el usuario, la ocupación y el motivo (sin el valor leído), que es obligatorio.
- Ofrece a T1-76 una función del caso de uso que devuelve la identidad de los ocupantes para el informe inicial, con la misma exigencia de rol y auditoría.
- Pasa REQ-BIE-004 a `Estado: hecho` (es la última tarea del grafo que lo cubre; antes: T1-44), con al menos un test que lo nombra en el título.
- Test de integración: un concesionario sin el rol, un subcontratista, un operador y la CNRT reciben 403; un usuario con el rol pero de otra empresa recibe 404.

## Fuentes

- [ADR 0004](../../docs/adr/0004-identidad-oidc-keycloak.md); Ley 25.326 de protección de datos personales
- [plan/requisitos/BIE.md](../requisitos/BIE.md) (REQ-BIE-004)

## Notas

- Creada por la segunda revisión de la PR #40 (sesión principal). Es una hoja del grafo y va después de las tareas automáticas de bienes.
- Ajustada por la tercera revisión de la PR #40 (sesión principal): cierra REQ-BIE-004 y da la identidad de ocupantes a T1-76.
