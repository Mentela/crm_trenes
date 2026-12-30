---
id: T2-99
titulo: Plan: ajustar las tareas por el ADR 0025, ya aceptado
etapa: 2
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Llevar lo que fija el [ADR 0025](../../docs/adr/0025-lectura-de-las-consultas-de-informacion-no-publicada.md), aceptado por la sesión de revisión, a las tareas que lo usan. De paso, cargar las tareas que pidió la sesión de revisión y poner al día los registros.

## Criterio de aceptación

- T2-10, T2-14, T2-15, T2-18, T2-20, T2-26, T2-81, T2-92, T2-93, T2-95 y T2-96 dicen lo mismo que la lista de [T2-94](T2-94-auditoria-adr-de-la-lectura-de-consultas-de-varios-modulos.md), sin criterios que se contradigan.
- T2-93 dice cómo conoce acceso las versiones de tráfico y de boletines, y cada evento de tráfico que las informa tiene nombre y lleva recurso, versión, línea y período. El de boletines lleva `cubre`, porque llega ya publicado.
- Quedan cargadas nueve tareas: T1-635, T1-636, T1-638, T1-639, T1-640, T1-642, T1-643, T2-100 y T2-101. T2-09 espera a T1-638. T1-639 y T1-643 nacen bloqueadas: esperan a Lorenzo.
- `plan/decisiones.md` y `plan/revision-final.md` suman filas sin cambiar las que tenían. `plan/handoff-cierre.md` suma lo decidido, lo que falta decidir y lo integrado.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs` no dan errores.

## Notas

- **No cambia el estado del ADR 0025 ni el de T2-94.** Los cambia una PR aparte, desde la rama de T2-94, que integra Lorenzo: `pr.mjs` no deja que una sesión decida un ADR sola. Hasta entonces T2-95 y las que siguen no se pueden tomar.
- **Diecisiete tareas que ya existían cambian de texto o de dependencias:** T2-09, T2-10, T2-14, T2-15, T2-18, T2-20, T2-26, T2-72, T2-73, T2-78, T2-81, T2-89, T2-92, T2-93, T2-95, T2-96 y T2-98. A ninguna se le quita una dependencia ni se le cambia el estado.
- **No se tocan T2-05 ni T2-07,** que están en curso. Lo que el ADR pide a T2-07 va en T2-100.
- **Un subcontratista cuyos ramales no se pudieron leer.** La sesión de revisión propone 503 en vez de 404. Cambia lo que decide el ADR 0009, así que lo decide Lorenzo: la pregunta está en T1-639 y en `plan/handoff-cierre.md`, sección a. T2-20 vale con cualquiera de las dos respuestas.
- **REQ-ACC-019** lo precisa Lorenzo en la PR #632 (T1-641). Hasta entonces no pasa a `hecho`, y T2-81 lo dice.
- **T1-634 no se usa.** Era el test de pantalla de los envíos anulados, para sacarlo de la PR #630. Sin él falla un test que ya estaba, así que esa PR queda entera y la integra Lorenzo.
- **T1-637 no se usa.** Era por un 500 con un carácter nulo en la dirección, y la API ya contesta 422 en toda ruta (T1-520).
- PR sin integrar al escribir esto: #625 (T2-01), #630 (T1-633), #631 (T2-07), #632 (T1-641) y #633 (T2-05).

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** diecisiete tareas que ya existían se ajustan. Once dicen ahora lo que fija el ADR 0025 sobre quién lee información de los trenes, la capacidad y los criterios antes de que se publique: T2-10, T2-14, T2-15, T2-18, T2-20, T2-26, T2-81, T2-92, T2-93, T2-95 y T2-96. T2-09 espera a T1-638, y T2-89 prueba también los pedidos de toma de posesión, con su confirmación y su descarte, y que en una línea en modo degradado el operador solo pueda ver sus trenes e informar sus pasos. T2-72, T2-73 y T2-78 esperan a T2-98, para que ninguna precaución de velocidad se pierda, y T2-98 suma un aviso si una no llega a la vía. Una publicación nombra qué versión de cada dato publica, y la persona las ve antes de publicar. Se suman nueve tareas. Las principales: toda escritura espera a la auditoría hasta un tope y, si vence, no se guarda nada (T1-640) y la respuesta dice cuándo reintentar (T1-642); se registra también quién lee un borrador del procedimiento o del convenio modelo, aunque pueda leerlo (T2-100); y en el km donde cambia la vía se ve la velocidad menor (T1-638); y una hora mal informada, de la que depende quién responde por un tren, se corrige entre dos personas (T2-101). Otras dos, T1-639 y T1-643, quedan bloqueadas hasta que decida Lorenzo. No cambia código.
- **Por qué es sensible:** con esos registros se prueba que ningún operador vinculado leyó algo antes de su publicación (contrato 7.2.10.2; anexo IV 5.2: 5.000 UP por infracción). La auditoría no se corrige después.
- **Qué mirar:** si la base no contesta, ¿un subcontratista tiene que recibir «probá de nuevo» en vez de «no existe»? (T1-639; cambia el ADR 0009). ¿Están hechas T1-640, T1-642 y T2-100 antes de producción, y T2-101 antes de la primera toma de posesión? ¿Está definido quién guarda y lee el log, y por cuánto tiempo?
- **Si está mal:** mientras nada se implemente, se cambia en otra PR de plan. Ningún dato cambia. Con consultas ya registradas, los campos nuevos valen solo de ahí en adelante.
