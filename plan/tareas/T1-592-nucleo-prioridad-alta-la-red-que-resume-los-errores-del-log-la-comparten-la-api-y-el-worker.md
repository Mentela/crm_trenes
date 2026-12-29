---
id: T1-592
titulo: Núcleo: prioridad alta: la red que resume los errores del log la comparten la API y el worker
etapa: 1
modulo: plataforma/nucleo
estado: lista
depende: [T1-581]
requisitos: [REQ-PLA-003]
requiere_humano: true
---

## Objetivo

[T1-581](T1-581-api-prioridad-alta-un-error-no-controlado-no-deja-datos-de-personas-en-el-log.md) dejó en `apps/api/src/sinErroresEnteros.ts` una red para lo que escriben los demás con el mismo log: si alguien pasa un error entero, queda su resumen. El worker necesita la misma y no puede importar de `apps/api`. Si se copia, un arreglo en una no llega a la otra. **Tiene que estar antes de [T1-582](T1-582-worker-prioridad-alta-una-tarea-que-falla-no-deja-datos-de-personas-en-el-log.md), y las dos antes de cargar datos reales.**

## Criterio de aceptación

- `sinErroresEnteros` está en `plataforma/nucleo` y sale por `@crm/nucleo/errores-en-registros`, con el mismo comportamiento y sin sumar dependencias.
- Tests propios en `plataforma/nucleo`: un error como primer argumento, en `err`, en otra clave, en una lista y entre los datos del texto; un objeto lanzado que no es un `Error`; una línea sin texto, y un texto que repite el mensaje.
- Uno usa un error con la forma de los de PostgreSQL, con un nombre en `message` y en `detail`: no aparece en ninguna parte del resultado.
- Acá no se toca `apps/api`: su copia la saca [T1-593](T1-593-api-una-respuesta-que-falla-al-enviarse-no-le-muestra-el-error-al-usuario.md).
- `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 9; REQ-PLA-003.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #599, 2026-12-29, por delegación.
