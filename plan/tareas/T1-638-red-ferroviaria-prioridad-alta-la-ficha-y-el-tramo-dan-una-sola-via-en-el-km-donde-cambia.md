---
id: T1-638
titulo: Red ferroviaria: prioridad alta: la ficha y el tramo dan el valor menor en el km donde cambia la vía
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T2-01]
requisitos: [REQ-RED-010]
requiere_humano: true
---

## Objetivo

En el km donde la vía pasa de doble a única, o al revés, `GET /red/ficha` y el método `tramo` del puerto listan juntos el segmento que termina y el que empieza. Quien lea de ahí la velocidad o la carga por eje puede tomar la mayor. [T2-01](T2-01-red-ferroviaria-velocidad-y-carga-vigentes.md) ya lo resolvió para `velocidadVigente`; falta el resto.

## Criterio de aceptación

- En ese km, las cuatro capas de `GET /red/ficha` y del método `tramo` no dejan tomar el valor mayor: dan, por vía y por capa, el menor de los dos segmentos, y si uno no tiene dato, el que tiene. Es la misma regla que `velocidadVigente` (tests REQ-RED-010, por la ruta y por el puerto: de doble a única y de única a doble, con la velocidad mayor de cada lado).
- Con vía doble en los dos lados, siguen saliendo las dos vías (test).
- `atributosALaFecha` (`modulos/red-ferroviaria/src/aplicacion/capas.ts`) usa la misma función: con `via` y sin ella contesta por la misma regla (test).
- La regla queda escrita una sola vez en el dominio, y la usa también `velocidadVigente`. Los huecos de cobertura (REQ-RED-008) no cambian (test).
- Tests vistos en rojo antes. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-RED-010; técnico anexo III y 25.3.7.9
- `modulos/red-ferroviaria/src/dominio/capas.ts:307` (`atributosEn`) y `modulos/red-ferroviaria/src/consultas.ts:94`, `:119` y `:150`

## Notas

- **Sensible, prioridad alta.** Al cerrarla lleva la sección «Para la revisión final»: de la velocidad de la vía depende la seguridad de la circulación.
- Pedida por la sesión de revisión en la PR #625, 2026-12-30. **Va antes de que tráfico use la velocidad:** la primera es [T2-09](T2-09-trafico-surcos-diagramas-y-horarios.md), que la suma a `depende`.
- **La regla del menor** la decidió la sesión de revisión el 2026-12-30: con «lo que empieza ahí», un tren que va hacia los km menores entraba a un tramo de 30 km/h con el dato de 90.
- **Por qué pasa:** `atributosEn` resuelve cada vía por separado, así que la doble que termina y la única que empieza salen las dos.
- Hoy usan `tramo` bienes y sucesos, para ubicar por ramal y km. Si un test de ellos exige los dos segmentos, se dice y no se cambia acá.
