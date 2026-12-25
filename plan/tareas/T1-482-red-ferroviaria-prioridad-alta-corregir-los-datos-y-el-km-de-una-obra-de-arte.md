---
id: T1-482
titulo: Red ferroviaria: prioridad alta: corregir los datos y el km de una obra de arte
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-446]
requisitos: [REQ-RED-017, REQ-RED-033]
requiere_humano: true
---

## Objetivo

De una obra de arte no se puede corregir nada: ni el km ni los datos que trae el listado. [T1-446](T1-446-red-ferroviaria-prioridad-alta-corregir-una-obra-de-arte-y-la-condicion-legal-desde-el-principio.md) resuelve la condición legal de los pasos a nivel y deja esto afuera, porque juntas no entraban en una PR revisable. **Tiene que estar antes de la primera toma de posesión:** ese día se congela el inventario.

## Criterio de aceptación

- Se corrigen el km de una obra de arte y los datos que trae el listado, con los mismos dos casos que un paso a nivel: «estaba mal cargado», con motivo, vale desde el principio; «cambió tal día», con fecha, vale desde ese día.
- Nada se pisa ni se borra: queda qué decía antes, quién lo cambió, cuándo y por qué. La lectura a una fecha da lo que regía ese día en todos los que leen esos datos: inventario, comparación con el de inicio, consultas de otros módulos y exportación.
- Volver a importar el mismo listado no deshace la corrección ni duplica la obra.
- Escribe solo el rol `concesionario`, con alcance sobre la línea o el ramal; los demás roles solo leen (403). Motivo obligatorio (422 si falta). No hay ruta `DELETE`. Dos correcciones a la vez no se pisan, con test.
- Un km que pasa al otro lado de un límite de la concesión es un cambio de extensión: 422.
- Corregir algo que rige el día del acta, con el acta pendiente, frena la confirmación con 409. El inventario ya congelado no cambia, con test.
- En `src/http/actaDeTdP.test.ts`, `pasosSinCondicionLegal` se prueba también con un paso que ya tiene la condición cargada (espera 1) y con otro que vuelve a «sin dato» (espera 2): hoy ninguno la tiene, y daría bien aunque contara todos los pasos.
- `SPEC.md` («Condición legal») y el comentario de `src/aplicacion/inventarioDeInicio.ts` dejan de decir que se congela lo que «se conocía ese día». Se congela la condición que rige el día del acta según todo lo registrado hasta congelar, incluidas las correcciones cargadas después de esa fecha.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7; REQ-RED-017 y REQ-RED-033.

## Notas

- **Sensible, prioridad alta:** lo que no se corrija antes del acta queda en la línea de base.
- Es la mitad que falta de [T1-446](T1-446-red-ferroviaria-prioridad-alta-corregir-una-obra-de-arte-y-la-condicion-legal-desde-el-principio.md) (PR #489), 2026-12-25. Las dos últimas correcciones las pidió la sesión de revisión en esa PR.
