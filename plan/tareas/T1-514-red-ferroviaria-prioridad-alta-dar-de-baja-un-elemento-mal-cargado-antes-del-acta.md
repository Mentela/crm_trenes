---
id: T1-514
titulo: Red ferroviaria: prioridad alta: dar de baja una estación, un paso, una obra o una capa mal cargados antes del acta
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-497]
requisitos: [REQ-RED-004, REQ-RED-007]
requiere_humano: true
---

## Objetivo

Un tramo incorporado por error se puede sacar antes del Acta de TdP ([T1-497](T1-497-red-ferroviaria-prioridad-alta-sacar-un-tramo-mal-incorporado-y-corregir-una-fila-mal-cargada.md)), pero no si tiene encima una estación, un paso a nivel, una obra de arte o un segmento de una capa de la vía. Si esos elementos también se cargaron por error, o están en km que no son de la concesión, no hay ruta para darlos de baja. Quedan dos salidas malas: el tramo que sobra no se saca, o alguien le inventa un km al elemento para destrabarlo. Lo que quede mal lo congela el acta como línea de base. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- Rutas de la carga inicial para dar de baja, con motivo, una estación, un paso a nivel, una obra de arte o un segmento de capa que se cargó por error o está en km que no son de la concesión. La baja de un segmento vale para las seis capas, también la intervención y el régimen, que hoy no tienen ruta de corrección.
- No se borra nada: queda con el motivo y quién lo pidió, y no cuenta a ninguna fecha. Repetir la importación no lo trae de vuelta, y el informe lo dice.
- Con un acta registrada o pendiente en la línea, 409.
- El elemento y el tramo que lo sostiene no quedan trabados uno con el otro: se dan de baja en el mismo pedido, o primero el elemento.
- Un elemento con un acto del Concedente, o del que dependen otros registros, no se da de baja en silencio: 409 y dice qué lo impide.
- Una lectura muestra por línea los tramos, los límites y los elementos dados de baja y las filas corregidas, con motivo, fecha y quién lo hizo, para que quien confirma el acta los vea antes de confirmar. El motivo y el autor los ve solo el rol `concesionario`.
- Escribe solo el rol `concesionario`, con alcance sobre el ramal. Auditoría y outbox en la misma transacción.
- **De paso, dos errores 500 de las lecturas, que ya estaban** (revisión de las PR #534 y #535): `GET /red/tramos` con un cursor armado a mano que lleva U+0000 en el ramal (`src/aplicacion/lecturas.ts`) responde 400, como los demás cursores inválidos; y una fecha del año 0000, que `esFechaCivil` (`src/dominio/vigencia.ts`) acepta y PostgreSQL no, responde 400 en todas las lecturas a una fecha. Cada uno con su test.
- Tests por ruta atendidos con `crm_app`; OpenAPI y `SPEC.md` al día. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Circular 5, C62; contrato 5.4.2 y 9.6.7; REQ-RED-004 y REQ-RED-007.

## Notas

- **Sensible, prioridad alta:** decide qué red congela el acta.
- No es la baja de un paso que existió y se cerró: esa va por acto, en [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md). Un responsable cargado por error va en [T1-422](T1-422-red-ferroviaria-rutas-de-la-situacion-los-responsables-el-eje-y-las-acciones-legales.md).
- Si no entra en una PR, se frena y se propone cómo partirla.
- Pedida por la sesión de revisión en la PR #527, 2026-12-25. En la PR #530 sumó las seis capas: un segmento de intervención o de régimen que cruza un hueco entre tramos no deja correr el tramo, y hoy no hay cómo sacarlo.
