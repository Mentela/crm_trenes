---
id: T1-429
titulo: Sucesos: el cursor del tablero no corta el vencimiento al milisegundo
etapa: 1
modulo: modulos/sucesos
estado: hecha
depende: [T1-349]
requisitos: [REQ-SUC-034]
requiere_humano: true
---

## Objetivo

El cursor del tablero (`cursorDe`, `src/aplicacion/tablero.ts`) lleva el próximo vencimiento cortado al milisegundo, y la base lo guarda con microsegundos. Al pasar de página podría repetirse un suceso. Se leyó en el código y no se probó.

## Criterio de aceptación

- Primero, un test que lo reproduzca: dos sucesos con vencimientos en el mismo milisegundo y distinto microsegundo. Si no se puede dar, la tarea se cierra con esa explicación y el test.
- El vencimiento va en el cursor con microsegundos, como en el parte diario ([T1-349](T1-349-sucesos-el-cursor-del-parte-diario-respeta-el-alcance-y-no-depende-de-la-fila-actual.md)).
- Un cursor del formato anterior responde 400 `cursor-invalido`.
- `pnpm verificar` en verde.

## Fuentes

- REQ-SUC-034.

## Notas

- Prioridad baja. Pedida por la sesión de revisión en la PR #448, 2026-12-24.
- **Humana** solo porque depende de T1-349, que es humana.

### Qué se hizo (2026-12-29)

- **Se reproduce, pero solo con un vencimiento escrito directo en la base.** Con dos vencimientos en el mismo milisegundo y distinto microsegundo, el tablero de a un suceso por página devolvía siempre el primero: no solo repetía, no avanzaba nunca.
- **Por las rutas hoy no se da.** Todos los vencimientos se calculan con `Date`, al milisegundo. Se probó con dos altas con hora de conocimiento a los 0,123400 s y 0,123900 s: los vencimientos de los dos quedan en 0,123. Los del pedido de informe y de la demanda se leyeron en el código. Dos vencimientos iguales se desempatan por id, y eso ya andaba.
- **Se corrigió igual** en lugar de cerrar la tarea solo con el test: la columna admite microsegundos y `crm_app` puede escribirlos, así que una carga de datos o una ruta futura lo activaría.
- El cursor es `vencimiento|id` en base64url, con el vencimiento en UTC y microsegundos, como texto que arma la base. Sin relojes pendientes sigue llevando `infinity`.
- **Un cursor del formato anterior responde 400 `cursor-invalido`:** quien estaba paginando durante el despliegue vuelve a pedir el tablero. Los de `infinity` no cambiaron y siguen valiendo.
- **También se corrigió:** un cursor armado a mano con un día inexistente (31 de febrero) respondía 500; ahora, 400.
- **Repetido a propósito:** la validación del instante es casi la de `esInstante` de `parteYRegistro.ts`, que no se exporta. Ese archivo lo cambia la PR #582; juntarlas queda para después.
- **Límite:** si a un suceso ya mostrado le cambia el vencimiento entre dos páginas, puede volver a salir o faltar, como antes. Es propio de paginar por valores.
- Tests en un archivo nuevo, `src/http/cursorDelTablero.test.ts`, por la ruta y atendidos con `crm_app`; el vencimiento con microsegundos se pone con SQL. Tres se vieron en rojo antes del cambio; el cuarto comprueba el usuario de la base. No cambió ningún assert existente.
- **Verificación, con Node 24:** lint, tipos, límites y trazabilidad en verde. Vitest de `modulos/sucesos`, `apps/api`, `apps/worker` y `apps/datos-de-prueba`: 4513 en verde y 8 en rojo, todos de `apps/datos-de-prueba/src/cargar.test.ts`. Esos 8 exigen que el bucket `crm-pruebas-datos` no exista, y el MinIO compartido de esta máquina ya lo tenía; no pasan por el tablero. Se confirman en el CI, que corre también la cobertura.
- La revisión independiente queda para la sesión de revisión.

## Para la revisión final

- **Tema:** 2. Plazos y comunicaciones a la CNRT, el Concedente y la AC
- **Prioridad:** media
- **Qué cambió:** al pasar de página en el tablero de sucesos, el sistema recuerda el vencimiento del último suceso con toda la precisión que guarda la base. Antes lo cortaba al milisegundo.
- **Por qué es sensible:** el tablero muestra los plazos que corren (REQ-SUC-034; SO-PE-001 V.7). Con dos vencimientos en el mismo milisegundo, la página siguiente repetía un suceso y los demás no se llegaban a ver. Con lo que se carga hoy por el sistema no pasa. No cambia ningún plazo ni quién ve cada suceso.
- **Qué mirar:** ¿se acepta que quien esté pasando de página justo durante la actualización reciba un error y tenga que volver a abrir el tablero?
- **Si está mal:** se vuelve atrás el cambio, sin migración ni datos que corregir.
