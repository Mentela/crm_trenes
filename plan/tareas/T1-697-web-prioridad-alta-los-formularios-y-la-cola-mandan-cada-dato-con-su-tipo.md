---
id: T1-697
titulo: Web: prioridad alta: los formularios y la cola mandan cada dato con su tipo
etapa: 1
modulo: apps/web
estado: lista
depende: [T1-696]
requisitos: []
requiere_humano: true
---

## Objetivo

Cuando la API deje de convertir tipos ([T1-698](T1-698-api-prioridad-alta-un-numero-vacio-no-se-guarda-como-cero.md)), un número mandado como texto va a dar 400. Hay que saber antes qué manda cada pantalla, y qué pasa con lo que quedó guardado sin conexión.

## Criterio de aceptación

- Ningún formulario manda un número como texto, ni un campo vacío como `null` donde el esquema no lo acepta. La nota lista los formularios revisados (tests en los que se corrijan).
- **Un envío viejo de la cola sin conexión que ahora da 400 cae en «Corregir».** No se pierde ni se reintenta sin fin (test).
- La API de prueba del e2e (`esquema-del-aviso-de-prueba.ts` y `once-datos-de-prueba.ts`) deja de convertir los cuerpos, como va a hacer la API.
- El test de `onceDatosDePrueba.test.ts` que dice que las dos APIs convierten un motivo numérico en texto pasa a exigir el rechazo. Es más estricto, y la nota lo declara. Ningún otro assert cambia sin consultarlo antes.
- `pnpm verificar` y el e2e en verde.

## Fuentes

- REQ-PLA-003; contrato 24.3.1

## Notas

- **Sensible, prioridad alta, antes de cargar datos reales.** Al cerrarla lleva la sección «Para la revisión final»: tema 11 (Asserts cambiados en tests existentes).
- Si un formulario que hay que corregir es de un módulo y no de `apps/web`, se abre otra tarea.
- Va segunda de tres. Pedida por la sesión de revisión, 2026-12-31.
