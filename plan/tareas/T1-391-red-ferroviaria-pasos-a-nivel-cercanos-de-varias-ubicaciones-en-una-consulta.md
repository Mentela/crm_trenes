---
id: T1-391
titulo: Red ferroviaria: los pasos a nivel cercanos de varias ubicaciones salen en una sola consulta
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: []
requisitos: [REQ-RED-013]
requiere_humano: false
---

## Objetivo

El tablero de sucesos pide los pasos a nivel cercanos de a uno, porque el puerto `ConsultasDeRed` solo tiene `pasosANivelCercanos` para una ubicación. Falta el método en lote. Quedó pendiente de T1-153 (PR #415).

## Criterio de aceptación

- `ConsultasDeRed` suma un método **opcional** que recibe varias ubicaciones (ramal, km, fecha y distancia) y devuelve los pasos de cada una, en el mismo orden (ADR 0009 §2: el puerto crece con métodos opcionales).
- Para cada ubicación da lo mismo que `pasosANivelCercanos`. Un test compara los dos con varios ramales, fechas distintas y la distancia justa.
- Hace una cantidad fija de consultas a la base, sin importar cuántas ubicaciones reciba. Un test las cuenta.
- Una ubicación inválida se rechaza con los mismos códigos. Una lista vacía da una lista vacía sin consultar. Hay un tope de ubicaciones por pedido, con su test.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-013 ([plan/requisitos/RED.md](../requisitos/RED.md)); [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md), §2.

## Notas

**Plan y resultado (2026-12-24)**

- Método nuevo: `pasosANivelCercanosDeVarias(conexion, ubicaciones)`, opcional en `ConsultasDeRed`. Recibe una lista de `{ ramal, km, fecha, distanciaKm }` y devuelve una lista de pasos por ubicación, en el mismo orden.
- `pasosANivelCercanos` ahora pasa por la misma lectura (`leerCercanos`, en `src/aplicacion/pasosANivel.ts`) con una lista de un elemento, así que las dos dan lo mismo por construcción. El test las compara y además fija los valores esperados a mano.
- Hace una sola consulta a la base, con 1 o con 200 ubicaciones (test que las cuenta).
- Tope: 200 ubicaciones, el mismo máximo que el límite de listado de sucesos (`limiteDeListado`). Se exporta en `contratos.ts` como `MAXIMO_DE_UBICACIONES_POR_CONSULTA`.
- Una ubicación inválida rechaza todo el pedido, sin consultar, con el mismo código que de a una. El campo del error dice cuál es (`ubicaciones/3/km`, desde 0). Pasarse del tope da `ubicacion-invalida` (400).
- **Queda para otra tarea:** el tablero de sucesos sigue pidiendo de a uno (`recurrenciasDe`, en `modulos/sucesos/src/aplicacion/indicadores.ts`). Es de otro módulo; hasta que lo use, su cantidad de consultas no cambia.
- **Sin probar:** no se midió el tiempo con el inventario real completo ni con 200 ubicaciones de distancia grande.
- **Revisión:** la sesión no tenía herramienta para lanzar subagentes, así que no hubo revisión independiente. El mismo agente revisó su diff con los criterios de `revisor-codigo`.
- Ningún assert de los tests existentes cambió.
