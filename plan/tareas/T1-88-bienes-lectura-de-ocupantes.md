---
id: T1-88
titulo: Bienes: lectura auditada de la identidad del ocupante con el rol de datos reservados
etapa: 1
modulo: modulos/bienes
estado: hecha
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
- Plan (agente autónomo): (1) tests de integración de la ruta y de la función del informe, con el requisito en el título; (2) validación del motivo en el dominio; (3) `leerOcupante` e `identidadesDeOcupantes` en `aplicacion/ocupaciones.ts`; (4) ruta, esquemas y SPEC; (5) verificación y revisión.
- Hecha. Ruta `POST /bienes/ocupaciones/:id/ocupante/lecturas` con `{ motivo }` y `config.permiso: { rol: "datos_reservados", accion: "leer", recurso: "bienes.ocupante" }`; es POST porque cada lectura deja un registro y el motivo no viaja en la URL. `leerOcupante` vuelve a exigir el rol (`tieneRol` y `rolPermite`, 403), carga la ocupación a través de su bien y llama `exigir(usuario, "leer", { tipo, id, empresa, linea, ramal })` (404 fuera de alcance), valida el motivo (`validarMotivoDeLectura`, 422 `motivo-obligatorio`) y audita en la misma transacción `leer` sobre `bienes.ocupante/<id>` con `{ ocupacionId, motivo }`, sin el valor; responde con `cache-control: no-store`.
- Para T1-76: `identidadesDeOcupantes(deps, usuario, { linea, motivo })` con la misma exigencia, el alcance filtrado en SQL sobre la ocupación y su bien, y un registro de auditoría por ocupación leída. No pagina (el informe de una línea lee todas sus ocupaciones). Actualizado por T1-199: ahora recibe `{ empresa, linea, informeId?, bienIds, ocupacionIds?, motivo }`, lee las ocupaciones de los bienes del informe (T1-133) y controla el alcance sobre el informe (su empresa y su línea; sin él devuelve `[]`), no sobre la ocupación ni su bien: la línea y el ramal de la ocupación no siguen al bien que cambia de línea.
- El entorno de tests del módulo pasa `empresaConcesionaria: "concesionaria"` al verificador, como hace `apps/api`; sin eso, un token con el rol reservado se rechaza (T1-86).
- Para la sesión principal: el título del test de T1-44 «se guarda en una tabla reservada, pero ninguna ruta la devuelve a ningún rol» (`http/ocupaciones.test.ts`) sigue siendo cierto para las rutas que recorre, pero ya no para todo el módulo; no lo cambié (regla de no editar tests).
- No hay subagentes en esta sesión: la revisión de `revision/SKILL.md` la hice yo mismo con los roles de revisor de código y de seguridad.
