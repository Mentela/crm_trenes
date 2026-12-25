---
id: T1-466
titulo: API: límite de frecuencia para los PDF de las actas de toma de posesión
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-310, T1-440]
requisitos: [REQ-PLA-010]
requiere_humano: true
---

## Objetivo

Cada PDF del Acta de Toma de Posesión queda en el almacén y no se puede borrar. Registrar y descartar un acta en bucle deja hasta 50 MB por vuelta; antes de [T1-440](T1-440-api-prioridad-alta-conectar-el-acta-de-toma-de-posesion-de-la-red.md) no pasaba de unos 750 KB. [T1-310](T1-310-api-limite-de-frecuencia-por-usuario-de-las-rutas-que-suben-el-pdf-de-la-constatacion.md) ya limita por usuario las rutas parecidas de bienes.

## Criterio de aceptación

- `POST /red/actas-de-tdp` y la ruta de bienes que sube el PDF de su acta entran en la ventana por usuario de T1-310, con 429 y `retry-after`.
- El límite deja cargar las tres líneas y corregir un error de carga sin esperar. El valor queda justificado en Notas.
- Con test por cada ruta y con la aplicación armada. Las demás rutas de la ventana no cambian. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2; ADR 0015 y 0017; técnico 9.2.2 y 9.2.3; REQ-PLA-010.

## Notas

- **Sensible:** límites de uso. Prioridad baja.
- Pedida por la sesión de revisión en la PR #471, 2026-12-25.
- **Plan seguido:** primero el test con la aplicación armada (falló entero), después la regla en `src/limiteDeSubidasDeLasActas.ts`, su lugar en `src/app.ts` y la 429 en `src/openapi.ts`.
- **Hecha (2026-12-25, corrida autónoma).** Las dos rutas son `POST /red/actas-de-tdp` y `POST /bienes/inventarios-iniciales/:id/acta`. Usan la ventana deslizante de T1-310 y el gancho de T1-317, sin mecanismo nuevo. Se cuenta por usuario, después de la identidad y antes de leer el cuerpo. El 401 y el 403 de la identidad no cuentan; un pedido que después rechaza el módulo, sí.
- **Ventana propia, compartida por las dos rutas de actas.** Con la de la constatación, cargar un acta le sacaría un lugar a quien constata reclamos, y esas rutas no pueden cambiar. Entre ellas la comparten porque es la misma acta y el mismo daño: PDF que no se borran.
- **Valor: 12 cada 10 minutos.** Cargar las tres líneas en la red y en bienes son 6 subidas; con 12, cada una se puede repetir una vez sin esperar. La ventana dura lo mismo que la de T1-310. Confirmar y descartar no cuentan.
- **Sin tope propio de pedidos en curso:** el común de cuerpos grandes (T1-319) ya alcanza a las dos rutas.
- **Tests:** `src/limiteDeSubidasDeLasActas.test.ts`, con PostgreSQL y un S3 reales y un intermediario que cuenta las subidas. No se cambió ningún assert existente.
- **Lo que no cubre:**
  - La cuenta es de cada proceso de la API: con varias réplicas el tope se multiplica, y un reinicio la vacía (como T1-310).
  - `POST /bienes/inventarios-iniciales/:id/comunicaciones` también sube un PDF que no se borra y no entra en esta ventana: la tarea pide la ruta del acta. Bienes ya la corta en 30 comunicaciones por inventario.
- **Verificación local (`pnpm verificar` completo):** lint, tipos, límites y trazabilidad en verde. De 7516 tests pasaron 7514. Los otros dos, de `apps/datos-de-prueba/src/cargarConRed.test.ts`, pasaron los 60 s de espera con la máquina cargada; corridos solos, pasan en menos de 30 s cada uno. Falta la corrida completa en verde del CI.
- **Corrección de la revisión de la PR #483:** la prioridad de la nota final pasó de media a alta, porque la PR cambia `src/app.ts`, que es arranque de la API.
- **Revisión:** la hizo la misma sesión con los criterios de los revisores de código y de seguridad, porque no tenía cómo lanzar subagentes. No es una revisión en contexto limpio.

## Para la revisión final

- **Tema:** 10. Límites de uso
- **Prioridad:** alta
- **Qué cambió:** cada usuario puede subir hasta 12 veces en 10 minutos el PDF del Acta de Toma de Posesión, sumando la red y los bienes. El pedido siguiente se rechaza sin leerlo ni guardar nada, y dice cuántos segundos esperar. Antes no había límite. La cuenta es aparte de la de las constataciones, que siguen igual. No se cambió ningún assert de tests existentes.
- **Por qué es sensible:** es un límite de uso sobre un trámite con efecto legal (contrato 5.4.2), y lo que protege es un almacén del que no se puede borrar. Si es bajo, frena una carga legítima; si es alto, deja acumular archivos.
- **Qué mirar:** cargar las tres líneas en los dos módulos son 6 subidas, y también cuentan los intentos rechazados por un dato mal cargado. Con archivos de 50 MB, el máximo por omisión, un usuario todavía puede dejar hasta 600 MB cada 10 minutos. ¿12 cada 10 minutos está bien, o conviene otro número?
- **Si está mal:** si es bajo, quien carga espera como mucho 10 minutos o sigue otra persona; no se pierde nada. Si es alto, quedan archivos de más que no se borran hasta que venza su retención. El número se cambia en `limiteDeSubidasDeLasActas.ts`, junto con el test que lo fija.
