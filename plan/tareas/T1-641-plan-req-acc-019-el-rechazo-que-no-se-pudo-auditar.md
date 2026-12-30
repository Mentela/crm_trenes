---
id: T1-641
titulo: Plan: REQ-ACC-019 dice qué pasa con un intento rechazado que no se pudo auditar
etapa: 1
modulo: plan/tareas
estado: hecha
depende: []
requisitos: []
requiere_humano: true
---

## Objetivo

Que el requisito diga lo mismo que el diseño: el sistema rechaza siempre el intento de un operador vinculado de leer algo no publicado, pero con la auditoría trabada puede no llegar a registrarlo ahí.

## Criterio de aceptación

- El criterio de REQ-ACC-019 suma: «si no se pudo registrar a tiempo, el intento se rechaza igual, queda en el log y el informe lo advierte». La obligación, la multa, las fuentes y el estado no cambian.
- `node herramientas/tareas.mjs` y `node herramientas/trazabilidad.mjs` no dan errores.

## Notas

- **La integra Lorenzo:** cambia el texto de un requisito.
- **Por qué hace falta.** Toda la auditoría pasa por una sola cadena, y otra operación puede tenerla ocupada. El ADR 0025 (T2-94, PR #627) fija un plazo de 2 segundos para registrar el intento. Si no alcanza, quien preguntó recibe la misma respuesta que si el dato no existiera.
- **Qué se descartó.** Contestar «probá más tarde» le confirmaría que hay algo sin publicar, que es lo que el contrato 7.2.10.2 prohíbe. Dejarlo esperando sin límite puede dejar sin conexiones al resto del sistema.
- **Lo que depende de esto.** El log pasa a ser la única constancia de esos casos: antes de producción hay que definir quién lo guarda, quién lo lee y por cuánto tiempo. Mientras esta PR no entre, REQ-ACC-019 no pasa a `hecho`.
- El agregado lo propuso la sesión de revisión, 2026-12-30. «Interpretación: validar con el asesor».

## Para la revisión final

- **Tema:** 6. Auditoría encadenada y anclas
- **Prioridad:** alta
- **Qué cambió:** el criterio de REQ-ACC-019 admite que un intento rechazado que no se pudo registrar a tiempo quede en el log y no en la auditoría, con un aviso en el informe. No cambia código.
- **Por qué es sensible:** es la prueba de que ningún operador vinculado recibió información privilegiada (contrato 7.2.10.2; 5.000 UP por infracción, anexo IV 5.2), y un log se puede borrar o cambiar; la auditoría, no.
- **Qué mirar:** ¿confirmó el asesor que alcanza con el log y el aviso del informe? ¿Está definido quién guarda ese log y por cuánto tiempo?
- **Si está mal:** otra PR vuelve al texto anterior, y hay que rediseñar el rechazo del ADR 0025 antes de que se implemente.
