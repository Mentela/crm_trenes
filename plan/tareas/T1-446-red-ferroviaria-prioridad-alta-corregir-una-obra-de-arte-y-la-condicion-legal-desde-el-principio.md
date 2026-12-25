---
id: T1-446
titulo: Red ferroviaria: prioridad alta: corregir una obra de arte y la condición legal de un paso desde el principio
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-419]
requisitos: [REQ-RED-013, REQ-RED-017, REQ-RED-033]
requiere_humano: true
---

## Objetivo

Lo que [T1-419](T1-419-red-ferroviaria-prioridad-alta-corregir-los-datos-de-un-paso-a-nivel-y-de-una-obra-de-arte.md) deja afuera. De una obra de arte no se puede corregir nada: ni el km ni los datos que trae el listado. Y la condición legal de un paso a nivel se corrige solo desde un día posterior al inicio de la vigente: si se cargó mal, ese primer día queda mal, y no se puede volver a «sin dato». **Tiene que estar antes de la primera toma de posesión:** ese día se congela el inventario.

## Criterio de aceptación

- Se corrigen el km de una obra de arte y los datos que trae el listado, con los mismos dos casos que un paso a nivel: «estaba mal cargado», con motivo, vale desde el principio; «cambió tal día», con fecha, vale desde ese día.
- La condición legal de un paso admite también «estaba mal cargado» desde el principio, y volver a «sin dato». El listado de exposición a la multa refleja la corrección, también al leerlo a una fecha pasada, con test.
- Nada se pisa ni se borra: queda qué decía antes, quién lo cambió, cuándo y por qué. La lectura a una fecha da lo que regía ese día, en todos los que leen esos datos.
- Volver a importar el mismo listado no deshace la corrección ni duplica la obra.
- Escribe solo el rol `concesionario`, con alcance sobre la línea o el ramal; los demás roles solo leen (403). Motivo obligatorio (422 si falta). No hay ruta `DELETE`.
- Un km que pasa al otro lado de un límite de la concesión es un cambio de extensión: 422. El inventario congelado con el acta no cambia, con test.
- El inventario que congela el Acta de TdP lleva la condición legal de cada paso con su antecedente, o «sin dato». Una corrección posterior no cambia lo congelado, con test. Que esté congelada no saca a un paso del listado de exposición a la multa.
- Lo que se ve antes de confirmar el acta (`seCongela.sinDato`) cuenta los pasos sin condición legal. Corregir una obra de arte o una condición legal que rige el día del acta, con el acta pendiente, frena la confirmación con 409.
- Un test cubre el cierre de cruce sin `cruceId` sobre un paso con el km corregido.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7; anexo IV 5.3 y 5.3.3; REQ-RED-013, REQ-RED-017 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta:** la condición legal decide si un paso se expone a la multa, y lo que no se corrija antes del acta queda en la línea de base. Hoy la condición legal no se congela: el anexo IV 5.3, que incluye la multa del 5.3.3, sanciona «en los términos de la cláusula 9.6.7», así que tiene que quedar qué se sabía ese día (sesión de revisión, PR #460, 2026-12-24).
- Sale de [T1-419](T1-419-red-ferroviaria-prioridad-alta-corregir-los-datos-de-un-paso-a-nivel-y-de-una-obra-de-arte.md) (PR #460), 2026-12-24: juntas no entraban en una PR revisable.
- Si no entra en una PR, se parte en obras de arte y condición legal, sin dar por cumplida la condición del handoff hasta que estén las dos.
- **Parcial: entra la mitad de la condición legal** (2026-12-25), que es la de mayor riesgo. **Falta todo lo de las obras de arte, y va en T1-482, que entra en la próxima PR del plan:** corregir su km y los datos que trae el listado con los dos casos; que las lecturas a una fecha, el inventario y la exportación den lo corregido; que reimportar no la deshaga ni duplique la obra; el 422 si el km cruza un límite de la concesión; el 409 con el acta pendiente; y el test de que lo congelado no cambia. Juntas pasaban de las 1500 líneas. La condición del handoff no está cumplida hasta que entre.
- **Plan seguido:** los controles, el candado, la regla de tramos y la auditoría de T1-419 sobre la condición legal. Lo que la 0011 ya guardaba no se toca: la migración 0024 agrega una tabla de correcciones, y la condición a una fecha sale de las dos juntas. `caso` es optativo en la ruta y sin él es `cambio`, como hasta ahora. «Sin dato» va solo con `mal-cargado`.
- **De paso:** un cambio de condición anterior a otro ya registrado ahora entra y vale hasta ese; antes era 422. La baja de un paso y el cierre de un cruce miran la condición corregida, no la cargada.
- **Contratos:** evento nuevo `red-ferroviaria.condicion-legal-de-paso-corregida`, que todavía no consume nadie. En `VersionDeCondicionLegal`, `versionId` pasa a ser el id del cambio, único entre las dos tablas.
- **Despliegue:** la huella que compara la confirmación del acta cambió de forma. Un acta registrada y sin confirmar antes de desplegar esto responde 409 al confirmarla y hay que registrarla de nuevo. La migración es la 0024 porque la 0023 es de la PR #486; se pueden aplicar en cualquier orden.
- **Asserts que cambian en tests existentes:** en `modulos/red-ferroviaria/src/http/actaDeTdP.test.ts`, el objeto exacto de `seCongela.sinDato` no tenía `pasosSinCondicionLegal` y ahora lo exige en 2. Ningún otro.
- **Límites:** la condición legal congelada no se compara con la de hoy, porque no es un estado que empeore. Un inventario congelado antes de esto no la tiene. El antecedente es texto libre y queda en lo congelado: no tiene que llevar datos de personas.
- **Revisión:** no había herramienta para lanzar revisores aparte; los roles de código y seguridad del plugin los aplicó la misma sesión sobre el diff. Se comprobó que los tests fallan al romper a propósito siete partes del código. Se corrieron los tests de `modulos/red-ferroviaria` y los de `apps/` que usan la red; la corrida completa queda para el CI.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** El concesionario puede corregir la condición legal de un paso a nivel desde el principio, si se cargó mal, y volver a dejarla «sin dato», siempre con motivo. Lo que decía antes queda guardado. El inventario que congela el Acta de TdP lleva ahora la condición legal de cada paso con su antecedente, o «sin dato», y antes de confirmar el acta se ve cuántos pasos no la tienen. La tarea queda parcial: corregir los datos y el km de una obra de arte pasa a T1-482, que tiene que estar antes de la primera toma de posesión. En `modulos/red-ferroviaria/src/http/actaDeTdP.test.ts`, lo que se ve antes de confirmar exigía un objeto sin la cuenta de pasos sin condición legal y ahora exige el mismo objeto con esa cuenta en 2.
- **Por qué es sensible:** La condición legal decide si un paso vehicular se expone a la multa del anexo IV 5.3.3 (10.000 UP por paso no autorizado sin acciones legales iniciadas). Una corrección cambia también lo que se lee para fechas pasadas, y volver a «sin dato» saca al paso del listado de exposición. Que un paso esté en el inventario congelado como no autorizado no lo saca de ese listado.
- **Qué mirar:** ¿Está bien que el concesionario pueda, solo con un motivo y sin que lo apruebe otra persona, volver a «sin dato» un paso que figuraba no autorizado, y que así deje de aparecer en el listado de exposición a la multa?
- **Si está mal:** Un paso puede faltar en el listado de exposición, o estar de más, también para fechas pasadas. La condición se corrige de nuevo desde el principio, salvo en un paso ya dado de baja, que no admite correcciones, y quedan guardados lo que decía cada vez, quién la cambió y por qué. Lo que ya se congeló con el acta no se corrige.
