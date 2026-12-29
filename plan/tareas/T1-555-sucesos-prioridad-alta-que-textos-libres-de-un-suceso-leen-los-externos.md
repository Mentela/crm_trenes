---
id: T1-555
titulo: Sucesos: prioridad alta: qué textos libres de un suceso leen los externos
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-494, T1-559]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

La CNRT, los subcontratistas y los operadores leen enteros por la API varios textos que escribe una persona: las conclusiones del informe, la evaluación de la eficacia, el responsable de una medida, y las causas y medidas que en el documento tapa solo el filtro de personas. Pueden nombrar a alguien. **Tiene que estar antes del primer envío real.**

## Criterio de aceptación

- **Antes de escribir código:** la nota lista cada campo de texto libre que un externo puede leer, por rol, con lo que se propone para cada uno y su fundamento. La sesión de revisión decide sobre esa lista.
- La lista incluye las causas sin firmar y las medidas sin cumplir: no se pueden reservar a mano (422) y un externo las lee desde que se cargan.
- **Copias sin decidir** ([T1-559](T1-559-sucesos-prioridad-alta-el-mismo-texto-reservado-no-sale-en-claro-sin-decidirlo.md)): a quien no puede leer el original, una copia de un texto reservado se le muestra «[reservado]» hasta que alguien decida. Si se decidió dejarla en claro, se ve. Vale también para las causas sin firmar y las medidas sin cumplir.
- **Lo reservado a mano se compara también** con el fundamento de la validación de un hecho relevante y con los textos de los avisos y del hecho relevante, con la regla de T1-559. Si agranda mucho la tarea, se parte en dos: las dos partes van antes del primer envío real.
- Si un assert de T1-494 exige lo contrario, cambia por uno más estricto y la nota lo explica.
- Cada ruta aplica lo decidido, con un test por campo y por rol, atendido con `crm_app`.
- Lo que el filtro de personas tapa en el documento no se lee en claro en otra ruta.
- El expediente que se entrega a la autoridad (contrato 7.6.4.2) no pierde nada: sale por su circuito, con autoridad y motivo.
- Un test falla si se suma un texto libre sin clasificar. `SPEC.md` y OpenAPI al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4, 9 y 10; contrato 7.6.4.2; REQ-SUC-014.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #567, 2026-12-28. Las copias sin decidir y el hecho relevante, en la PR #582, 2026-12-29.
