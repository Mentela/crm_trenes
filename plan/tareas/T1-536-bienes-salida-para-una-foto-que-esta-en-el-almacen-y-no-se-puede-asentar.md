---
id: T1-536
titulo: Bienes: salida para una foto que está en el almacén y no se puede asentar
etapa: 1
modulo: modulos/bienes
estado: lista
depende: [T1-423, T1-534]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

Una foto que sigue `pendiente`, está en el almacén y no se puede asentar (tiene otro contenido, o le falta la huella) no tiene salida si además se perdió la guardada que sirve de control. [T1-423](T1-423-bienes-prioridad-alta-salida-para-un-archivo-pendiente-cuyo-control-tambien-se-perdio.md) resolvió las que faltan; esta es la otra parte. **Tiene que estar antes de cerrar el primer informe inicial** (contrato 6.3.5). No es condición de la toma de posesión.

## Criterio de aceptación

- Esa foto sale de `pendiente` a mano: la pide una persona, con motivo, y la confirma otra. Quien pidió recibe 403, y también lo impide la base. Nunca es automático.
- El almacén se comprueba con el criterio de [T1-534](T1-534-bienes-prioridad-alta-cierre-manual-de-los-pdf-del-acta-perdidos-con-registro.md) para el PDF huérfano: si en su clave está el contenido registrado, con el SHA-256 recalculado, alcanza con que esté bien la guardada más reciente. Si hay otra cosa, hace falta una sana de cada lado. Con el almacén equivocado no se cierra nada, con test contra dos buckets.
- La nota decide, con su fundamento, en qué estado queda: las fotos no tienen `huerfana`. No puede quedar `guardada` si no lo está. Ningún archivo se borra.
- **Orden al anotar las guardadas que faltan:** un test hace dos pedidos a la vez que saltean las mismas en orden inverso y exige 201 y 201, sin bloqueo entre ellos. Hoy, sacar el orden por id de `registrarLosPerdidos` (T1-534) no hace fallar ningún test.
- Al confirmar se exige que el hallazgo, la versión y la huella sean los del pedido; si no, 409.
- Los textos que puedan nombrar a una persona van a la tabla reservada, no a la auditoría ni a los eventos (T1-499).
- Tests por ruta atendidos con `crm_app`; auditoría y outbox en la misma transacción; OpenAPI y `SPEC.md` al día. Ningún assert existente se afloja. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 6.3.5; REQ-BIE-005.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 9 (Evidencias que no se pueden borrar).
- `comprobarParaElCierre` ya recibe qué archivos se encontraron con su contenido (`encontradas`, T1-534); para las fotos hoy va vacío.
- Pedida por la sesión de revisión en la PR #546, 2026-12-28.
