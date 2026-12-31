---
id: T2-111
titulo: Tráfico: la clave de un archivo se anota antes de subirlo
etapa: 2
modulo: modulos/trafico
estado: lista
depende: [T1-640]
requisitos: []
requiere_humano: true
---

## Objetivo

La comunicación de una decisión del sistema de tráfico sube su constancia al almacén, que no se puede vaciar, y después audita. Con la auditoría ocupada contesta 503, no guarda nada y el archivo queda sin nada que lo nombre. Cada reintento sube otra copia.

## Criterio de aceptación

- **La clave se anota y se confirma antes de subir,** como `registrarActa` de la red (`modulos/red-ferroviaria/src/aplicacion/actaDeTdP.ts`) o `cargas_de_evidencia` de sucesos. Con la auditoría ocupada no queda en el almacén ningún archivo que nada nombre (test con la cabeza tomada de verdad por otra conexión, contando los objetos del almacén).
- Repetir el pedido con la auditoría libre guarda la comunicación una sola vez (test).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; `modulos/trafico/src/aplicacion/decisiones.ts`

## Notas

- **Sensible, prioridad media, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Comprobado el 2026-12-31 con la base, el almacén y la auditoría tomada de verdad, sobre la rama de la PR #641.
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31. No la frena.
