---
id: T1-683
titulo: Ambiente: prioridad alta: un número fuera de rango no traba la cola del teléfono
etapa: 1
modulo: modulos/ambiente
estado: lista
depende: [T1-665]
requisitos: []
requiere_humano: true
---

## Objetivo

Un pasivo con una extensión de 0,004 o de 12345678901 pasa los controles de la pantalla y de la API, pero no entra en su columna (`numeric(12, 2)`, mayor que cero). El servidor contesta 500 siempre. La cola del teléfono lo toma como una falla pasajera y se detiene ahí: **no sale nada de lo cargado después**. La única salida es cerrar la sesión, y eso borra lo pendiente. Ya pasaba antes de la PR #668.

## Criterio de aceptación

- La pantalla y la API controlan el rango y los decimales de la extensión, con el mismo criterio que la columna. Fuera de eso, la API contesta 422 y dice qué campo es (tests por ruta con 0,004 y 12345678901, en el alta y en la corrección).
- No se redondea en silencio: se le dice a la persona cuántos decimales admite.
- Se revisan los demás números de un punto y de un pasivo contra su columna, también los km (`numeric(9, 3)`), con un test en el borde de cada uno.
- **Con la cola real del teléfono, el envío malo queda rechazado, con su motivo, y el siguiente sale** (test).
- Lo que ya estaba guardado se sigue pudiendo leer y corregir.
- Los otros flujos de ambiente que guardan números (residuos, inspecciones, incidentes) se miran. Si alguno tiene el mismo problema, se arregla acá o se dice en la nota.
- OpenAPI y `SPEC.md` al día. La pantalla pasa por el flujo de pantallas del repo, con su test e2e.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003
- `modulos/ambiente/src/dominio/lineaDeBase.ts` y `src/http/esquemas.ts`; las migraciones 0002, 0005 y 0009
- `plataforma/ui/src/sinConexion/cola.ts` (qué da por rechazado y con qué se detiene)

## Notas

- **Sensible, prioridad alta, antes de usar la carga sin conexión en el campo.** Al cerrarla lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Que la cola no se detenga para siempre con un 500 que se repite es de `plataforma/ui`: si hace falta, se propone en la nota.
- Pedida por la sesión de revisión al leer la PR #668, 2026-12-31. No la frenó.
