---
id: T1-83
titulo: Identidad: interfaz AsignacionesDeRed y alcance por ramal derivado de la red una vez por request
etapa: 1
modulo: plataforma/identidad
estado: lista
depende: []
requisitos: [REQ-RED-006]
requiere_humano: true
---

## Objetivo

Definir en `@crm/identidad` la interfaz `AsignacionesDeRed` y usarla al armar `usuario.alcance`, para que un subcontratista vea solo los ramales que mantiene u opera (ADR 0009 §4). Toda tarea de `plataforma/identidad` la aprueba una persona.

## Criterio de aceptación

- `AsignacionesDeRed.ramalesAsignados(conexion, { empresa, fecha })` devuelve `{ linea, ramal }[]`; el plugin la recibe por opción y la resuelve una vez por request, de forma asíncrona, para las empresas cuyo alcance por ramal se deriva de la red.
- Solo achica el alcance: nunca suma una empresa ni una línea que el token no tenga; si la consulta falla, el alcance queda vacío (se niega).
- `exigir`, `puede` y `filtroDeAlcance` siguen sincrónicas y puras, y los listados se siguen filtrando en SQL.
- La plataforma no importa ningún módulo (`pnpm limites`).
- Deja REQ-RED-006 en `Estado: en-curso`, con sus tests nombrándolo: lo pasa a `hecho` T1-84.

## Fuentes

- [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §4
- [ADR 0004](../../docs/adr/0004-identidad-oidc-keycloak.md)
- `plataforma/identidad/src/plugin.ts` y `permisos.ts`

## Notas

- Creada por T0-30 (planificación de la etapa 1). `requiere_humano: true`: es una hoja del grafo (ninguna tarea automática depende de ella) y va después de las tareas automáticas de su módulo.
