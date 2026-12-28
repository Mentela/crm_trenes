---
id: T1-509
titulo: Exportación: el inventario inicial y el informe conjunto salen también sin los reservados
etapa: 1
modulo: apps/worker
estado: lista
depende: [T1-499]
requisitos: [REQ-PLA-011, REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Desde [T1-499](T1-499-bienes-prioridad-alta-la-auditoria-no-lleva-datos-de-personas-en-claro.md), la exportación completa sin los datos reservados deja afuera el contenido del inventario inicial y el de los informes conjuntos, porque adentro llevan nombres de personas. El inventario es la línea de base de la concesión (contrato 5.4.2 y 9.6.7), y quien reciba los datos al final lo necesita entero (técnico 9.2.6). **Tiene que estar antes de la primera exportación final.** No condiciona la primera toma de posesión: el contenido queda guardado y la exportación con los reservados lo lleva.

## Criterio de aceptación

- Sin los reservados, los dos contenidos salen con «[reservado]» solo en los campos que nombran personas, y todo lo demás igual. Con los reservados no cambia nada.
- El manifiesto dice qué campos se taparon.
- La huella del contenido completo sigue saliendo, y dice que es la del original, no la del texto tapado.
- La tarea declara un límite: con la huella del original y el texto tapado a la vista, alguien puede probar un nombre si acierta todos los textos tapados a la vez. Dice además qué se hace cuando hay **un solo** texto tapado, porque ahí alcanza con probar nombres de a uno.
- Un campo nuevo que nombre a una persona no puede salir sin que un test lo detecte.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; técnico 9.2.6; Ley 25.326, art. 4; REQ-PLA-003 y REQ-PLA-011.

## Notas

- **Sensible, prioridad media:** decide qué datos de personas salen al terminar la concesión.
- Si hace falta que bienes diga qué campos nombran personas, va en sus contratos y en otra tarea.
- Decidida por la sesión de revisión en la PR #522, 2026-12-25. El límite de la huella lo sumó en la PR #523.
