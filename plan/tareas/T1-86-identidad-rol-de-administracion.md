---
id: T1-86
titulo: Identidad: roles de administración y de datos reservados, vedados a subcontratistas, operadores y la CNRT
etapa: 1
modulo: plataforma/identidad
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Definir en `@crm/identidad` un rol de administración para las operaciones sobre toda la concesión (la exportación completa de T1-61) y un rol de datos reservados para leer los datos personales protegidos por la Ley 25.326 (testigos, víctimas, lesiones, descargos del personal, identidad de ocupantes; T1-87 y T1-88). Hoy ninguno se puede expresar: `config.permiso` solo verifica la acción leer o escribir, y cualquier rol que lea la pasa. Toda tarea de `plataforma/identidad` la aprueba una persona.

## Criterio de aceptación

- Un rol nuevo en `ROLES` (`administracion`) y un permiso de ruta que lo exige por nombre (por ejemplo `config.permiso: { rol: "administracion", recurso }`), comprobado en el plugin además del rol que permite la acción; una ruta así responde 403 a cualquier usuario sin ese rol.
- Un segundo rol nuevo, `datos_reservados`, con el mismo tipo de chequeo por nombre (`config.permiso: { rol: "datos_reservados", recurso }`) y una función pura `tieneRol(usuario, rol)` para los casos de uso. No reemplaza a `exigir`: quien lo tiene sigue limitado a su empresa, línea y ramal.
- El verificador rechaza un token que combine `administracion` o `datos_reservados` con `subcontratista`, `operador` o `cnrt`, o cuya empresa no sea la del concesionario (test con cada combinación).
- `rolPermite` y `exigir` no cambian para los roles actuales: el rol de administración no da por sí solo acceso a los recursos de cada módulo.
- Cada uso de una ruta de administración o de datos reservados queda auditado con el usuario, la ruta y la hora.
- El realm de desarrollo (`plataforma/identidad/keycloak/realm-crm.json`) suma el rol y documenta quién lo asigna; la plataforma no importa ningún módulo (`pnpm limites`).

## Fuentes

- [ADR 0004](../../docs/adr/0004-identidad-oidc-keycloak.md)
- `plataforma/identidad/src/plugin.ts` y `permisos.ts`
- Técnico 9.2.6 (exportación completa al final de la concesión)

## Notas

- Creada por la revisión de la PR #40 (seguimiento de la etapa 1, primer id libre después de T1-85). `requiere_humano: true` por ser de `plataforma/identidad`; la única tarea que depende de ella, T1-61, también es `requiere_humano`.
- Ajustada por la segunda revisión de la PR #40 (sesión principal): suma el rol `datos_reservados` (hallazgo confirmado: «los roles autorizados» de T1-25, T1-29, T1-37 y T1-44 no existían). Dependen de ella T1-61, T1-87 y T1-88, todas `requiere_humano`.
- Alcance ampliado (2026-11-28, decisión del dueño en la sesión del orquestador, T1-97): además de `plataforma/identidad`, esta tarea cambia `plataforma/ui/src/sesion/usuario.ts` y su test espejo (REQ-PLA-006). Los roles nuevos tienen que entrar en `ROLES_WEB` y `puedeEscribir` tiene que seguir coincidiendo con `rolPermite` (un rol reservado no habilita escribir). Las dos partes van en la misma PR porque la que se integre primero deja rojo el test espejo. Pasar `empresaConcesionaria` al verificador en `apps/api` queda para T1-103.
- Hecha. En `@crm/identidad`: roles `administracion` y `datos_reservados` en `ROLES` sin acciones (no dan acceso por sí solos; `rolPermite` y `exigir` no cambian para los roles actuales), permiso de ruta por nombre (`config.permiso: { rol, recurso, accion? }`) comprobado en el plugin, `tieneRol(usuario, rol)`, rechazo en el verificador de los tokens que combinan un rol reservado con `subcontratista`, `operador` o `cnrt` o cuya empresa no es la del concesionario (opción `empresaConcesionaria`; sin ella, el rol reservado se rechaza), auditoría de cada uso con usuario, ruta y hora, y los roles documentados en el realm de desarrollo.
- Cumplido el alcance ampliado: `ROLES_WEB` espeja el catálogo con los dos roles nuevos y `puedeEscribir` exige un rol que escriba, igual que `rolPermite`, así que un usuario con solo `administracion` o `datos_reservados` no ve acciones de escritura; `nombreDeRoles` lo dice («· sin acceso a los módulos»). Mientras T1-103 no pase `empresaConcesionaria` al verificador en `apps/api`, la API rechaza todo token con un rol reservado.
