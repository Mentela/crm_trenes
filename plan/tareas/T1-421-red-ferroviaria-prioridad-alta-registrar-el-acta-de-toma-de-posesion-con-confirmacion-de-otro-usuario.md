---
id: T1-421
titulo: Red ferroviaria: prioridad alta: registrar el Acta de Toma de Posesión, con confirmación de otro usuario
etapa: 1
modulo: modulos/red-ferroviaria
estado: lista
depende: [T1-379]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

El Acta de TdP congela la red de la línea y cierra su carga inicial ([T1-379](T1-379-red-ferroviaria-rutas-de-carga-inicial-y-correccion-de-atributos.md)). Existe `registrarActaDeTdP`, pero ninguna ruta lo llama: hoy la carga inicial de una línea no se cierra desde la aplicación. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #442).

## Criterio de aceptación

- La registra el rol `concesionario` con alcance sobre la línea entera, y la confirma **otro** usuario del concesionario con el mismo alcance. La AC, la CNRT y los demás roles solo leen (403).
- Quien registra no confirma: 403, y también lo impide la base, con test. Sin confirmar, no se congela nada ni se cierra la carga inicial, y se ve como pendiente.
- Lleva la fecha, la referencia y el PDF del acta firmada, con su huella. Sin acta, 422; con fecha posterior a hoy, 422.
- Antes de confirmar se ve qué se va a congelar: cantidades por tipo, filas observadas y datos «sin dato».
- Si entre el registro y la confirmación cambió la red de la línea, 409: se registra de nuevo.
- La fecha y la referencia coinciden con las del inventario inicial de `bienes` de esa línea (`fechaDelActa`, `referenciaDelActa`), si ya está congelado. Si no, 409. La lectura entre módulos sigue el patrón del ADR 0009; si hace falta otra cosa, ADR en `Propuesta` y tarea `bloqueada`.
- Dos confirmaciones a la vez: una sola congela, con test. Una carga inicial que corre a la vez que la confirmación no entra después del congelado.
- Al confirmar, la carga inicial de esa línea responde 409 y la de las otras sigue abierta.
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- PBCG 2.1.1.1 y contrato 5.4.1 (el acta la firman el Concesionario, el Concedente y BCyL); contrato 5.4.2, 6.1.4 a 6.1.6 y 9.6.7; REQ-RED-022.

## Notas

- **Sensible, prioridad alta:** congela la línea de base de los dos primeros años y no tiene vuelta atrás.
- Pedida por la sesión de revisión en la PR #442, 2026-12-24. Lleva la misma separación de funciones que [T1-382](T1-382-red-ferroviaria-rutas-de-los-cambios-de-extension-con-acto-y-confirmacion.md).
- El caso inverso, `bienes` congelado después con otra fecha u otra referencia, es de ese módulo: va en [T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md).
