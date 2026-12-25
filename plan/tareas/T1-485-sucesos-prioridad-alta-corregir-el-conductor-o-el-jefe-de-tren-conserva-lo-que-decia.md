---
id: T1-485
titulo: Sucesos: prioridad alta: corregir el conductor o el jefe de tren conserva lo que decía
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-473]
requisitos: [REQ-SUC-016, REQ-SUC-017, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Corregir el nombre o el legajo del conductor o del jefe de tren pisa la fila de `personas_del_suceso` (`guardarPersona`, `src/aplicacion/sucesos.ts`). Lo que decía antes no queda en ninguna parte y la auditoría no dice que ese dato cambió. Además, mandar solo el nombre borra el legajo, y al revés, sin aviso. **Tiene que estar antes de cargar datos reales:** lo pisado no se recupera.

## Criterio de aceptación

- El valor anterior del nombre y del legajo va a `sucesos.textos_de_la_auditoria` ([T1-473](T1-473-sucesos-prioridad-alta-el-valor-anterior-de-un-texto-va-a-una-tabla-reservada.md)), en la misma transacción. La auditoría dice qué dato cambió y de quién, con «[reservado]» y el id de la fila; nunca el valor ni su huella.
- Si el pedido no trae el nombre o el legajo, se conserva el que había. `null` explícito en `nombre` o en `legajo` lo borra, y lo borrado también queda en la tabla. Guardar lo mismo no agrega nada.
- `conductor: null` y `jefeDeTren: null` siguen como hoy: equivalen a no mandarlos, y los tests que lo fijan en `personasDelAviso.test.ts` no cambian.
- Si al borrar no queda ningún dato que identifique a la persona, responde 422 y no guarda nada. Hoy se ignora sin avisar (`personaONula`).
- `exigirLegajoDelArrollamiento` compara el legajo que queda y no el del pedido: con el arrollamiento ya registrado, corregir solo el nombre no da 409.
- El expediente con los datos reservados lleva esos valores anteriores; sin ellos, no. El evento no los lleva.
- Dos correcciones a la vez no pierden ningún valor, con test. Se respeta el orden de candados del módulo.
- Tests por ruta vistos en rojo. OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 7.6.4.2 y 24.3.3; Ley 25.326; REQ-SUC-016, REQ-SUC-017 y REQ-PLA-003.

## Notas

- **Sensible, prioridad alta:** datos personales y prueba de un suceso.
- Pedida por la sesión de revisión en la PR #490, 2026-12-25. Ningún texto pide literalmente guardar el valor anterior de un dato: es la lectura de esa sesión de los artículos citados.
- Qué pasa con los `null`, con la persona que queda sin datos y con el legajo del arrollamiento lo decidió la sesión de revisión en la PR #493.
- Vista leyendo el código, sin reproducir.
