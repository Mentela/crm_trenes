---
id: T1-585
titulo: Archivos: un solo filtro para los errores del almacén
etapa: 1
modulo: plataforma/archivos
estado: lista
depende: [T1-558, T1-575]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

Bienes ([T1-557](T1-557-bienes-prioridad-alta-el-log-no-lleva-lo-que-contesta-el-almacen.md)) y sucesos ([T1-558](T1-558-sucesos-prioridad-alta-el-log-no-lleva-lo-que-contesta-el-almacen.md)) tienen cada uno su copia del filtro que deja en el log solo el código, el estado y el número del pedido de un error del almacén. Si se corrige una sola, la otra queda atrás.

## Criterio de aceptación

- El filtro, con sus listas y sus tests, pasa a `plataforma/archivos`, con lo que haya sumado [T1-575](T1-575-bienes-una-subida-que-falla-deja-la-causa-en-el-log.md).
- Acá no se toca ningún módulo: que bienes y sucesos lo usen y borren su copia va en una tarea por módulo, que la nota propone.
- Mientras convivan, un test falla si las copias de los módulos dejan de decir lo mismo que este, o la nota explica por qué no se puede.
- `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #591, 2026-12-29, por delegación.
- Sin condición de fecha.
