---
id: T1-583
titulo: Worker: prioridad alta: los tests de los PDF del acta siembran el pedido con su valor al azar
etapa: 1
modulo: apps/worker
estado: hecha
depende: [T1-564]
requisitos: [REQ-BIE-005]
requiere_humano: true
---

## Objetivo

`apps/worker/src/conciliarPdfsDelActa.test.ts` carga por SQL un pedido de congelamiento y su inventario sin el valor al azar de [T1-564](T1-564-bienes-prioridad-alta-la-huella-del-inventario-inicial-no-deja-probar-nombres.md). Mientras siga así, la base no lo puede exigir ([T1-584](T1-584-bienes-prioridad-alta-la-base-exige-el-valor-al-azar-del-inventario-inicial.md)). **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- El test siembra el pedido y el inventario con el mismo valor, con la forma que controla la migración 0025 de bienes.
- Los asserts no cambian. La nota dice si hay otro test de `apps/` que siembre pedidos o inventarios por SQL, y cuál.
- Probado a mano, sin dejarlo en la PR: con la base exigiendo el valor, estos tests siguen en verde.
- `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.2 y 9.6.7; REQ-BIE-005.

## Notas

- **Sensible, prioridad media.** Lleva la sección «Para la revisión final»: tema 1 (Actas, inventario inicial y escudo del 9.6.7).
- Decidida por la sesión de revisión en la PR #586, 2026-12-29, por delegación.

### Qué se hizo (2026-12-29)

- `sembrarInventario` (`apps/worker/src/conciliarPdfsDelActa.test.ts`) genera un valor con `randomBytes(32)` en hexadecimal, igual que `nuevaSal` de bienes, y lo pone en `pedidos_de_congelamiento.sal` y en `contenido.sal` del inventario. No importa `nuevaSal`: es del interior de bienes.
- Ningún assert cambió. La huella sembrada sigue siendo inventada (`"a".repeat(64)`): la conciliación no la recalcula.

### Otros tests de `apps/`

Ninguno más siembra pedidos ni inventarios por SQL. `apps/api` y `apps/datos-de-prueba` los crean por las rutas de la API, y su SQL sobre esas tablas solo lee o cambia permisos; `apps/web/e2e` usa una API falsa, sin base. `conciliarFotos.test.ts` siembra bienes y fotos, no inventarios.

Fuera de `apps/`, y sin tocar, los insertan por SQL `src/db/migraciones.test.ts`, `src/http/inventarioSinPedido.test.ts` y `src/entorno.test-utils.ts` (`pedirComoAntes`) de bienes: los tiene que mirar T1-584.

### Prueba con la base exigiendo el valor

Sin dejarla en la PR: una migración 0026 de bienes, solo en la carpeta de trabajo, que se aplicó en las bases efímeras de estos tests, que se borran al terminar:

```sql
alter table pedidos_de_congelamiento add constraint prueba_pedido_con_sal check (sal is not null) not valid;
alter table inventarios_iniciales add constraint prueba_inventario_con_sal check (coalesce(contenido ->> 'sal', '') ~ '^[0-9a-f]{64}$') not valid;
```

| Base | Test | Resultado |
| --- | --- | --- |
| Las dos restricciones | Con el arreglo | 7 de 7 en verde |
| Las dos restricciones | Como estaba | Fallan los 7: `new row for relation "pedidos_de_congelamiento" violates check constraint "prueba_pedido_con_sal"` |
| Solo la del inventario | Como estaba | Fallan los 7: `new row for relation "inventarios_iniciales" violates check constraint "prueba_inventario_con_sal"` |

### Verificación

Con Node 24: lint, tipos, límites y trazabilidad sin errores; Vitest sobre `apps/worker` completo, 29 archivos y 404 tests en verde. No se corrió `apps/api`: solo cambia un archivo de test del worker, que nadie importa. `pnpm verificar` entero queda para el CI.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** media
- **Qué cambió:** los datos de ejemplo de un test del worker, el que busca en el almacén los PDF del acta que quedaron pendientes. Ahora cargan el pedido de congelamiento y el inventario inicial con el mismo número al azar, como lo hace el sistema. No cambia ninguna comprobación ni el código que se usa.
- **Por qué es sensible:** ese número impide probar nombres de personas con la huella impresa en el acta (Ley 25.326; contrato 5.4.2 y 9.6.7). Mientras el test no lo cargara, la base no lo podía exigir.
- **Qué mirar:** que T1-584, la tarea que hace que la base lo exija, esté integrada antes de la primera toma de posesión. Esta sola no protege nada nuevo.
- **Si está mal:** falla un test; ningún dato real cambia. Se corrige en otra PR.
