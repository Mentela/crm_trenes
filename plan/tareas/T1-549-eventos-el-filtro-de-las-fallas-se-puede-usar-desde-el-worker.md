---
id: T1-549
titulo: Eventos: el filtro de las fallas se puede usar desde el worker
etapa: 1
modulo: plataforma/eventos
estado: hecha
depende: [T1-541]
requisitos: [REQ-PLA-003, REQ-PLA-011]
requiere_humano: false
---

## Objetivo

[T1-541](T1-541-eventos-la-cola-de-los-suscriptores-no-guarda-el-mensaje-del-error.md) separa lo que va a la cola de trabajos de lo que va al log cuando falla la entrega de un evento, y saca del log los bytes de la red. [T1-540](T1-540-worker-la-cola-de-las-tareas-programadas-no-guarda-el-mensaje-del-error.md) necesita lo mismo para las tareas programadas del worker, y `@crm/eventos` no lo exporta. Copiarlo duplicaría un control de datos personales. **Tiene que estar antes de cargar datos reales, igual que T1-540.**

## Criterio de aceptación

- `@crm/eventos` suma la entrada `./fallas`, como `@crm/nucleo/errores-en-registros`, con `codigoSeguro`, `sinBytes`, `FallaDeTrabajo` y `registrarFalla`. El índice del paquete no cambia, y no se exporta nada que T1-540 no use.
- `registrarFalla` recibe el texto con que escribe en la consola cuando falla el log. Es un texto fijo de quien llama y nunca lleva un dato. Si no se le pasa, es el de hoy.
- El despachador usa esas mismas funciones: no quedan dos versiones. Sus dos colas se comportan igual que antes: los tests de T1-541 pasan sin tocarlos.
- Test que importa la entrada por su nombre público y comprueba las cuatro, con Node 24: los bytes de una respuesta (`rawPacket`, y `data` en el error de `fetch`) no salen. `pnpm verificar` en verde.

## Fuentes

- Ley 25.326, art. 4; contrato 24.3.3; REQ-PLA-003 y REQ-PLA-011.

## Notas

- No es sensible: no cambia qué se guarda ni dónde.
- Moverlo a `@crm/nucleo` tocaría dos módulos.
- Salió al empezar T1-540; la decidió la sesión de revisión el 2026-12-28.

### Qué se hizo (2026-12-28)

- **La entrada `@crm/eventos/fallas`** apunta a `src/entradaDeFallas.ts`, que reexporta `codigoSeguro`, `FallaDeTrabajo` y `registrarFalla` de `src/fallas.ts` y `sinBytes` de `src/errorParaElLog.ts`: es el mismo código que usa el despachador. Es un archivo aparte, y no `src/fallas.ts` directo, para no exportar `IntentoFallido`. El índice del paquete no cambia.
- **`registrarFalla`** recibe el prefijo de la consola como último parámetro, con «Despachador de eventos» por omisión. Sin él, los dos textos de la consola salen iguales que antes. Su comentario dice que es un texto fijo de quien llama y nunca lleva un dato.
- No cambia nada de lo que llega a la cola o al log. `src/despachador.ts` no se tocó.
- **Para T1-540:** `codigoSeguro` no da los códigos `HPE_*`, porque no están en el vocabulario de `codigoDelError` (T1-537). Una respuesta que no es HTTP queda como «Error» en la cola, y su código, en el log. Ya era así.

### Verificación

- `src/entradaDeFallas.test.ts` importa la entrada por su nombre público. Usa los errores de `http` y de `fetch` contra un servidor local que contesta el dato en crudo, y uno fijo como el de `fetch` en Node 24, sin código. Se vio en rojo sin la entrada y, con ella, fallaron los dos casos del prefijo propio. Si se saca la regla de `rawPacket` o la de `HTTPParserError`, falla. No pasa por una ruta ni por la base: no hay ninguna en esta tarea.
- No se tocó ningún test existente, tampoco los de T1-541.
- `tsc`, Vitest y el `tsx` con que arranca el worker resuelven la entrada. Lo de `apps/worker` se comprobó con un archivo temporal que se borró.
- En verde con Node 24.24: lint, límites, trazabilidad, los tipos de `@crm/eventos`, `@crm/worker` y `@crm/api`, y Vitest sobre `plataforma/eventos`, `apps/worker` y `apps/api`, con PostgreSQL y MinIO reales. `pnpm verificar` entero queda para el CI.
