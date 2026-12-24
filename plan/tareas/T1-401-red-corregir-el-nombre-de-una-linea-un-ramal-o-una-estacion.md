---
id: T1-401
titulo: Red: corregir el nombre de una línea, un ramal o una estación
etapa: 1
modulo: plataforma/red
estado: lista
depende: [T1-378]
requisitos: [REQ-RED-001]
requiere_humano: true
---

## Objetivo

[T1-378](T1-378-red-crm-app-escribe-en-la-red-lo-que-piden-las-rutas-de-red-ferroviaria.md) le dio a la aplicación permiso para cargar la red, pero no para corregir un nombre mal escrito: la base no lo permite. [T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md) lo necesita para la corrección de atributos.

## Criterio de aceptación

- Una función de `@crm/red` corrige el nombre de una línea, un ramal o una estación, con motivo obligatorio, y audita el valor anterior, el nuevo y el motivo en la misma transacción.
- `crm_app` recibe `UPDATE` solo sobre la columna del nombre de esas tres tablas. Un test con `crm_app` comprueba que cambiar cualquier otra columna, el código incluido, sigue dando 42501.
- El código no cambia nunca: es la identidad con la que la nombran los demás módulos.
- `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; REQ-RED-001 ([plan/requisitos/RED.md](../requisitos/RED.md)).

## Notas

- **Sensible:** amplía los permisos de la aplicación sobre la red de la concesión. Seguimiento de la PR #423.
