---
id: T1-698
titulo: API: prioridad alta: un número vacío no se guarda como cero
etapa: 1
modulo: apps/api
estado: lista
depende: [T1-696, T1-697]
requisitos: []
requiere_humano: true
---

## Objetivo

Un suceso, un surco o un pasivo ambiental cargado con `km: null` se guarda en el km 0, con su auditoría y sus plazos. Pasa porque la API convierte los tipos del cuerpo. Solo la red lo tiene apagado.

## Criterio de aceptación

- El cuerpo de un pedido se valida sin convertir tipos, en todas las rutas. La dirección, los filtros y los encabezados siguen como hoy.
- Cambia solo `coerceTypes`: `removeAdditional`, `useDefaults` y `allErrors` quedan igual (test).
- **Un test recorre todas las rutas montadas que reciben un cuerpo.** En cada campo numérico o booleano, también dentro de listas y objetos, prueba `null`, `true`, `"7"` y `[5]`, y espera 400 salvo lo que el esquema acepta de forma expresa. Una ruta nueva entra sola. Una con un validador propio que convierta lo hace fallar.
- Por HTTP y con la base: `POST /sucesos` con `km: null` da 400 y no deja suceso, auditoría, evento ni plazo (test).
- El error nombra el campo y no el valor (test).
- El control de textos no admitidos sigue en verde, sin tocar sus tests.
- OpenAPI: ningún campo que deba aceptar `null` queda sin declararlo.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 24.3.1; REQ-PLA-003
- `modulos/red-ferroviaria/src/http/esquemasDeEscritura.ts` (`validarSinConvertirTipos`)

## Notas

- **Sensible, prioridad alta, antes de cualquier dato real y de la primera toma de posesión.** Al cerrarla lleva la sección «Para la revisión final»: tema 2 (Plazos y comunicaciones a la CNRT, el Concedente y la AC).
- Se comprobó con los esquemas reales de sucesos, tráfico y ambiente, 2026-12-31. La lista completa la trae [T1-696](T1-696-sucesos-prioridad-alta-declarar-los-vacios-que-hoy-se-aceptan-por-la-conversion.md).
- Es un arreglo único y no uno por módulo: solo sucesos y ambiente tienen más de 300 campos así, y el próximo módulo nacería con el mismo problema.
- Va tercera de tres. Si hace falta cambiar otro módulo, se frena y se abre otra tarea.
- Pedida por la sesión de revisión, 2026-12-31.
