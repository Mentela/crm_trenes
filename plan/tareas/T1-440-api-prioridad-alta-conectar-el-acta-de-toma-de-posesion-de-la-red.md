---
id: T1-440
titulo: API: prioridad alta: conectar el Acta de Toma de Posesión de la red
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-421, T1-439]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

[T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md) registra y confirma el Acta de TdP, pero en la aplicación real la confirmación responde 503 hasta que la API le pase la lectura del acta de bienes. Además, el PDF del acta no puede pasar de unos 750 KB. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- `apps/api` le pasa al plugin de la red la lectura `leerActaDelInventarioInicial` de `@crm/bienes/consultas` y el tamaño máximo de archivo.
- `POST /red/actas-de-tdp` entra en la lista de cuerpos grandes de `topeDeCuerposGrandes.test.ts`, con el mismo tope que los demás PDF.
- De punta a punta con la aplicación armada: con la misma acta en bienes, la confirmación congela la red; con otra fecha u otra referencia responde 409 y no congela nada.
- Sin el almacén de archivos la API falla como con las demás rutas que suben archivos. `pnpm verificar` en verde.

## Fuentes

- PBCG 2.1.1.1; contrato 5.4.2 y 9.6.7; REQ-RED-022.

## Notas

- `apps/api/src/composicion.test.ts` exige la lista exacta de lo que importa `composicion.ts`. Se le suma `@crm/bienes/consultas` y sigue siendo exacta: la PR lo justifica (sesión de revisión, PR #463).
- **Sensible, prioridad alta:** deja en uso el congelamiento de la red.
- Propuesta en [T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md) (PR #456), 2026-12-24.
- **Plan seguido:** primero el test de punta a punta (falló con `sin-conexion`), después `actaDeBienes` en `Puertos` (`src/registro.ts`), la lectura de bienes en `src/composicion.ts` y el tamaño máximo de archivo para el plugin de la red.
- **Hecha (2026-12-25, corrida autónoma).** `src/actaDeTdPDeLaRed.test.ts` arma la aplicación como el arranque, atiende con `crm_app` y usa PostgreSQL y un S3 reales. Todo se carga y se congela por las rutas, también la capa de clase de vía ([T1-444](T1-444-red-ferroviaria-prioridad-alta-cargar-las-capas-de-via-que-congela-el-acta.md)). Comprueba que:
  - con otra fecha o con otra referencia en bienes, confirmar responde 409, no congela nada y la carga inicial sigue abierta;
  - con la misma acta, de dos confirmaciones a la vez una sola congela (tramo, capa, pasos y obra de arte, un inventario, un registro de auditoría y un evento), y una corrección posterior no cambia lo congelado;
  - el acta de otra línea o de otra empresa en bienes no cuenta: si la propia no está congelada, confirma;
  - si la base no deja leer el acta de bienes, responde 500, no congela nada y el acta sigue pendiente;
  - entra un PDF del tamaño máximo configurado y uno más grande responde 413;
  - con el almacén caído responde 502 `archivo-no-subido`, igual que la carga del acta de bienes.
- **Tests existentes que cambiaron:** ver «Para la revisión final». En `src/registro.test.ts` los puertos de prueba suman `actaDeBienes`, sin cambiar ningún assert.
- **Sin cumplir o sin probar:**
  - El otro sentido, bienes congelado después con otra acta que la de la red, sigue sin control en la aplicación: es [T1-454](T1-454-api-prioridad-alta-conectar-el-acta-de-la-red-con-el-inventario-inicial-de-bienes.md). Tampoco está cubierto que las dos congelaciones corran a la vez.
  - El sistema no impide confirmar un acta sin las capas de vía cargadas: lo que se ve antes de confirmar muestra las cantidades y los km sin dato (`seCongela`), y quien confirma decide.
  - `src/exportacionDePuntaAPunta.test.ts` no pasó en la máquina local contra el MinIO compartido, tampoco sin estos cambios. Queda para el CI, que levanta el suyo, igual que la corrida completa de los tests.
- **Después de integrar T1-444 (PR #467):** la rama la incluye, el test carga la clase de vía por su ruta y los tests de `apps/api` pasan completos, salvo el de punta a punta de arriba.
- **Revisión:** la hizo la misma sesión con los criterios de los revisores de código y de seguridad, porque no tenía cómo lanzar subagentes. No es una revisión en contexto limpio.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** confirmar el Acta de Toma de Posesión ya funciona en la aplicación. Antes respondía siempre 503; ahora compara la fecha y la referencia con las del inventario inicial de bienes de esa línea y esa empresa y, si son las mismas o bienes todavía no se congeló, congela la red. Si son otras, responde 409 y no congela nada. El PDF del acta puede llegar al tamaño máximo de archivo de la API (50 MB si no se configura otro); antes no pasaba de unos 750 KB.
  Asserts que cambiaron en tests existentes: en `apps/api/src/composicion.test.ts`, la lista exacta de lecturas de otros módulos que importa `composicion.ts` era solo la de la red y ahora es la de bienes y la de la red; sigue siendo exacta. En `apps/api/src/topeDeCuerposGrandes.test.ts`, la lista exacta de rutas con cuerpo grande suma `POST /red/actas-de-tdp`, y se agregó que su tope sea igual al del acta de bienes.
- **Por qué es sensible:** deja en uso el congelamiento de la red, que es la línea de base de los dos primeros años y no tiene vuelta atrás (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** ninguna toma de posesión se confirma hasta cerrar **todas** las filas «Antes de la primera toma de posesión» de [`plan/handoff-cierre.md`](../handoff-cierre.md): quedan T1-420, T1-422, T1-423, T1-432, T1-433, T1-434, T1-446, T1-453, T1-454, T1-457, T1-458 y T1-468. El sistema no lo controla: ¿está bien que esto quede en uso antes, o la confirmación tiene que seguir apagada hasta entonces?
- **Si está mal:** antes de confirmar un acta no se pierde nada: se vuelve atrás este cambio y la confirmación responde 503 otra vez. Una línea ya confirmada queda congelada y con su carga inicial cerrada, y eso no se deshace desde la aplicación.
