---
id: T1-554
titulo: Sucesos: prioridad alta: marcar en la pantalla lo que se reserva a mano
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-494, T1-559]
requisitos: [REQ-SUC-014]
requiere_humano: true
---

## Objetivo

[T1-494](T1-494-sucesos-prioridad-alta-reservar-a-mano-una-causa-o-una-medida-al-emitir.md) permite tapar a mano una causa o una medida al emitir el registro semestral, pero solo por la API. Desde la pantalla no se puede volver a emitir un registro que ya tiene textos reservados. **Tiene que estar antes del primer envío real.**

## Criterio de aceptación

- Antes de emitir, la pantalla muestra las causas y las medidas que van a salir, y deja marcar cada una con su motivo. Dice qué hacer cuando una nombra a alguien.
- Muestra lo que ya se reservó en un corte anterior y pide decidir: mantenerlo o dejarlo en claro, con motivo.
- Resuelve cada rechazo de la API con un mensaje que dice qué pasó y qué hacer, también el del envío de un corte que muestra un texto reservado y su confirmación con motivo.
- Resuelve también el 409 de un texto que se repite ([T1-559](T1-559-sucesos-prioridad-alta-el-mismo-texto-reservado-no-sale-en-claro-sin-decidirlo.md)): marcar la copia o dejarla en claro, con motivo.
- El tope de 200 marcas por pedido no deja sin salida a un semestre con más textos reservados: lo ya reservado se puede mantener sin repetirlo, o el tope sube con su fundamento.
- Al marcar un texto y antes de emitir, muestra las causas y las medidas del mismo documento que se le parecen: iguales sin contar mayúsculas, acentos, espacios ni puntuación. Es un aviso y no frena: la API compara solo el texto idéntico.
- El motivo escrito no se pierde si la API rechaza el pedido.
- La pantalla del registro deja de decir que el mismo corte da siempre la misma huella: para un externo cambia si después se reserva un texto.
- Accesible y con e2e. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, arts. 4 y 10; REQ-SUC-014.

## Notas

- **Sensible, prioridad alta.** Lleva la sección «Para la revisión final»: tema 3 (Datos personales y reservados).
- Decidida por la sesión de revisión en la PR #567, 2026-12-28. Lo de los textos parecidos, en la PR #582, 2026-12-29.
