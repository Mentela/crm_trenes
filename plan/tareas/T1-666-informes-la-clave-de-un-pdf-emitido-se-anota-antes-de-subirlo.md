---
id: T1-666
titulo: Informes: la clave de un PDF emitido se anota antes de subirlo
etapa: 1
modulo: plataforma/informes
estado: lista
depende: [T1-640]
requisitos: []
requiere_humano: true
---

## Objetivo

`emitir` sube el PDF y después registra la emisión. Cuando quien llama audita en `alRegistrar`, como los documentos a la CNRT de sucesos, y la auditoría está ocupada, falla y el PDF queda en el almacén, que no se puede vaciar, sin nada que lo nombre. Repetir la emisión sube otro.

## Criterio de aceptación

- **La clave se anota y se confirma antes de subir,** como `registrarActa` de la red (`modulos/red-ferroviaria/src/aplicacion/actaDeTdP.ts`) o `cargas_de_evidencia` de sucesos. Con la auditoría ocupada no queda en el almacén ningún archivo que nada nombre (test con la cabeza tomada de verdad por otra conexión, contando los objetos del almacén).
- Repetir una emisión que falló no deja dos PDF sin explicación: usa el ya subido o queda anotado cuál se descartó (test).
- Una emisión que hoy sale bien da el mismo PDF, el mismo número y la misma huella (test).
- La interfaz que usa sucesos no cambia. Si tuviera que cambiar, se frena y se dice.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003; `plataforma/informes/src/informes.ts`

## Notas

- **Sensible, prioridad media, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- Sin `alRegistrar` que audite, no pasa.
- Comprobado el 2026-12-31 con la base, el almacén y la auditoría tomada de verdad, sobre la rama de la PR #641.
- Pedida por la sesión de revisión al leer la PR #641, 2026-12-31. No la frena.
