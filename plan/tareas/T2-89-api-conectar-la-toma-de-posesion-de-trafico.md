---
id: T2-89
titulo: API: conectar la toma de posesión de tráfico y exigir un recurso por colección
etapa: 2
modulo: apps/api
estado: lista
depende: [T2-87, T2-05, T2-88]
requisitos: [REQ-TRA-001, REQ-STC-002]
requiere_humano: true
---

## Objetivo

Las rutas de tráfico de T2-87, T2-05 y T2-88 no se montan hasta que la API les pase el puerto `leerActaConfirmada`. Al montarlas, dos tests que hoy esperan una sola colección tienen que comprobar todas.

## Criterio de aceptación

- `registro.ts` le pasa a tráfico el puerto que ya está armado para bienes. Las rutas quedan montadas y responden por la API compuesta, atendidas con `crm_app` (tests).
- **`composicion.test.ts` comprueba más que hoy.** Cada colección (el primer tramo después de `/trafico` o `/stc`) tiene un solo recurso y dos colecciones no comparten recurso; `avisos-de-comunicacion` va como excepción nombrada, y las rutas de hoy conservan su recurso exacto. La acción sale del método: GET y HEAD leen, el resto escribe.
- Test de que el control sirve: una ruta con el recurso de otra colección lo hace fallar. La nota explica por qué no es un assert aflojado.
- **El módulo declara en `contratos` la lista de sus colecciones con su recurso.** `composicion.test.ts` la compara en los dos sentidos: falla si hay una ruta que la lista no nombra y si la lista nombra una que no existe. Los recursos de las rutas de hoy quedan además escritos en el test, para que un cambio en la lista del módulo no los cambie sin que se note.
- **`modoDegradadoPorLaRed.test.ts` usa un registro real de cada colección:** lo crea, lo pide por HTTP con la línea en modo degradado y recibe 503 `stc-no-habilitado`. El módulo exporta para eso un ayudante de pruebas, aparte de `contratos`. Una colección con parámetros en la dirección y sin su ayudante hace fallar el test.
- **El control de recursos y el test del modo degradado cubren `/trafico/pedidos-de-toma-de-posesion`** con todas sus rutas, también `/:id/confirmacion` y `/:id/descarte` (tests).
- **El modo degradado frena también al operador que corre el tren.** Con solo su empresa en el alcance, recibe 503 `stc-no-habilitado` al leer, listar e informar un paso en una línea degradada, igual que la concesionaria (un test por ruta). Hoy `modoDegradado.ts` deja pasar a quien no tiene la concesionaria en su alcance, porque supone que el módulo no le muestra nada; desde T2-05 el operador ve sus trenes, y un paso informado no se puede borrar.
- Con eso, una tarea de tráfico que agregue una colección no toca `apps/api`. Si `pnpm limites` no deja importar el ayudante, se frena y se consulta a la sesión de revisión.
- `pnpm verificar` en verde.

## Fuentes

- ADR 0009 §2 y 0019; contrato 7.7.2

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 11 (Asserts cambiados en tests existentes).
- Pedida por la sesión de revisión, 2026-12-30, por delegación, al partir [T2-05](T2-05-trafico-circulaciones-y-toma-de-posesion.md).
- Ajustada el 2026-12-30 por [T1-629](T1-629-plan-registros-al-dia-despues-de-la-587.md) (revisión de la PR #626): queda resuelta la propuesta de que el módulo declare sus colecciones, con la lista comparada en los dos sentidos y un registro real por colección.
- Ajustada el 2026-12-30 por [T2-99](T2-99-plan-ajustar-las-tareas-por-el-adr-0025.md): nombra los pedidos de toma de posesión, con su confirmación y su descarte, que T2-87 agregó y esta tarea no decía. Suma el corte del operador en una línea degradada, reproducido en la revisión de la PR #633. Dejarlo informar igual cambiaría el ADR 0019: iría por otro ADR.
