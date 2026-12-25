---
id: T1-458
titulo: Bienes: prioridad alta: sin la lectura del acta de la red no se congela el inventario
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-454, T1-457]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

[T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md) deja opcional la lectura del acta de la red, para no romper la API ni los datos de prueba mientras se conecta. Una vez conectada en los dos ([T1-454](T1-454-api-prioridad-alta-conectar-el-acta-de-la-red-con-el-inventario-inicial-de-bienes.md) y [T1-457](T1-457-datos-de-prueba-prioridad-alta-pasar-el-acta-de-la-red-al-congelar-bienes.md)), su falta tiene que frenar: si no, un armado sin ella congelaría sin comparar y nadie se enteraría. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- Sin la lectura, congelar el inventario inicial responde 503 y no congela nada, como la confirmación del acta en la red. Con test.
- Si la lectura falla, tampoco congela: el error sale como error y no como «la red no tiene acta».
- Los tests que congelan sin la lectura pasan a recibirla, sin asserts más débiles. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1, 5.4.2 y 6.1.4 a 6.1.6; ADR 0009; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** los dos congelados no tienen vuelta atrás.
- Pedida por la sesión de revisión en la PR #465, 2026-12-24. Va en una tarea aparte de T1-432 porque hacerlo ahí rompería la carga de datos de prueba, que es de otro módulo.
