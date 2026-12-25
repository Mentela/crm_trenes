---
id: T1-455
titulo: Sucesos: prioridad alta: reservar el contenido de los documentos en las exportaciones
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-359]
requisitos: [REQ-SUC-016, REQ-SUC-017]
requiere_humano: true
---

## Objetivo

El contenido de los documentos no reservados sale completo en `contenidos_de_documentos.json`, también sin `incluirReservados`. Los formularios /02 y /05 llevan los nombres y los legajos del personal, y la constancia de escribano, su nombre: son los mismos datos que [T1-359](T1-359-sucesos-el-expediente-para-la-autoridad-reserva-los-textos-y-datos-personales-que-faltan.md) reserva en las tablas. **Tiene que estar antes del primer expediente real que se entregue a una autoridad y de la primera exportación general con datos reales.**

## Criterio de aceptación

- Sin `incluirReservados` en el expediente, o sin el rol en la exportación general, los valores del contenido salen «[reservado]». Tampoco sale su huella ni la de sus firmas.
- Siguen saliendo el tipo, la versión, las claves del contenido, las fechas y los firmantes. El manifiesto verifica sobre lo que sale.
- Con `incluirReservados` (o con el rol, en la general), sale completo, con sus huellas.
- Los tests que hoy exigen el contenido completo pasan a exigirlo en ese caso, sin asserts más débiles, y la PR los nombra.
- Un test con el contenido de los formularios /02 y /05 comprueba que ningún nombre ni legajo sale en ningún archivo del paquete. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; PETG, 06-221 y 06-224; REQ-SUC-016 y REQ-SUC-017.

## Notas

- **Sensible, prioridad alta:** datos personales que salen de la empresa.
- Pedida por la sesión de revisión en la PR #464, 2026-12-24. Ya salía así desde T1-75.
