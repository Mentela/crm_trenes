---
id: T1-154
titulo: Sucesos: expediente, parte diario y registro accesibles, con reintento que conserva el resultado y corte del servidor
etapa: 1
modulo: modulos/sucesos
estado: lista
depende: [T1-39, T1-40]
requisitos: []
requiere_humano: false
---

## Objetivo

Cerrar la parte de accesibilidad y de estado de las pantallas que encontraron las revisiones de las PR #164 (T1-39, expediente) y #165 (T1-40, parte, registro y plan). La paginación de los listados del plan va en T1-155.

## Criterio de aceptación

Expediente (`src/web/ExpedienteDelSuceso.tsx`, `src/web/expediente.ts`), REQ-SUC-010:

- **Región viva siempre presente.** La región que anuncia el resultado de la verificación no se oculta con `display: none` (`src/web/sucesos.css`): queda montada y visible para los lectores de pantalla (vacía o con clase de solo lectores) y cambia su texto, así el anuncio llega (WCAG 4.1.3). Test.
- **«Reintentar» que conserva el error y el foco.** Si la verificación falla, el mensaje de error sigue a la vista mientras se reintenta (no se borra al apretar), el botón mantiene el foco (o el foco vuelve a él al terminar) y el resultado nuevo reemplaza al error recién cuando llega. Test.
- **Re-verificar sin perder el resultado anterior.** Mientras corre una nueva verificación se sigue viendo el resultado anterior, marcado como «verificando…» (con `aria-busy`), y no un estado vacío. Test.
- **Huella completa sin hover.** La huella SHA-256 de cada evidencia se puede leer entera sin pasar el mouse: texto completo accesible (p. ej. un `<details>` o un botón «Ver huella completa» y un botón de copiar con su anuncio), no solo un `title`. Test con teclado.

Parte diario (`src/web/ParteDiario.tsx`, `src/web/sucesos.css`), REQ-SUC-018:

- **Foco al deshabilitar «Día siguiente».** Cuando se llega al día de hoy y «Día siguiente» queda deshabilitado, el foco no se pierde: pasa al campo Día o a «Día anterior». Test.
- **Orden del DOM igual al visual a 375 px.** En el campo Día, el orden de lectura y de tabulación coincide con el orden visual en pantallas angostas (sin `order` ni posiciones que lo inviertan; WCAG 1.3.2 y 2.4.3). Test o e2e a 375 px.

Registro semestral (`src/web/RegistroSemestral.tsx`), REQ-SUC-014:

- **Corte sin depender del reloj del navegador.** Hoy el corte sale de `new Date()` del navegador. Se elige una y se escribe en Notas: (a) el corte lo fija el servidor (la respuesta del registro devuelve el `corte` que usó y la pantalla lo muestra y lo reusa para descargar), o (b) la pantalla manda el corte con un margen documentado y el servidor lo acota a su hora. Test con el reloj del navegador adelantado: el registro no incluye sucesos posteriores a la hora del servidor.

- `pnpm verificar` y el e2e de sucesos pasan.

## Fuentes

- Revisiones de las PR #164 (T1-39) y #165 (T1-40), 2026-12-01.
- REQ-SUC-010, REQ-SUC-014, REQ-SUC-018; WCAG 2.2: 1.3.2, 2.4.3, 4.1.3; skill `delta4c-dev:ui`.

## Notas

- Creada por T1-150 (2026-12-01), primera mitad del seguimiento de las pantallas de expediente y plan; la segunda es T1-155.
