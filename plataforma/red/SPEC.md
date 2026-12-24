# @crm/red

Ubicación por ramal y km como fuente de verdad (REQ-PLA-007; técnico 25.2.14.2; [ADR 0009](../../docs/adr/0009-modulo-red-y-consultas-entre-modulos.md) §1). Esquema `red`: líneas, ramales, versiones del eje, puntos fijos y estaciones como punto de la red. Los atributos, las rutas y las pantallas son de `modulos/red-ferroviaria`.

## Escritura

Las funciones de [src/escritura.ts](src/escritura.ts) reciben la `Transaction` del caso de uso y no abren otra. Quién puede llamarlas (rol, alcance, acto del Concedente, confirmación) lo controla la ruta: la base no distingue al usuario. Las altas, los cambios por versión y las bajas no auditan: lo hace el caso de uso, que también publica el evento.

### Corregir un nombre

`corregirNombre(trx, { de, id, nombre, motivo, actor }, auditar)` corrige el nombre mal escrito de una línea, un ramal o una estación (T1-401) y devuelve `{ anterior, nombre }`.

- `de` es `linea`, `ramal` o `estacion`; `id` es el código de la línea o el id del ramal o de la estación. El código o el id no cambia nunca: es la identidad con la que la nombran los demás módulos.
- `auditar` es la función de `@crm/auditoria`. La pasa el caso de uso porque este paquete no depende de la auditoría. `corregirNombre` la llama en la misma transacción con la acción `corregir-nombre`, el recurso `red.linea/<código>`, `red.ramal/<id>` o `red.estacion/<id>`, el nombre anterior en `antes`, y el nuevo y el motivo en `despues`. Si falla y el caso de uso deja pasar el error, no queda ni la corrección ni el registro.
- El nombre no guarda versiones: una consulta a una fecha anterior a la corrección ya devuelve el nombre corregido. El anterior se lee en la auditoría.
- No publica ningún evento: si hace falta, lo publica el caso de uso en la misma transacción con lo que devuelve.
- No es para un cambio de nombre real con acto y fecha: eso pide guardar la historia del nombre, que hoy no existe.

| Rechazo | Código | Estado |
| --- | --- | --- |
| Sin motivo, o en blanco | `motivo-obligatorio` | 422 |
| Nombre vacío, o `de` desconocido | `ubicacion-invalida` | 400 |
| No está en la red | `no-encontrado` | 404 |
| Ya se llama así, o el nombre lo usa otra línea, otro ramal de la línea u otra estación del ramal | `conflicto` | 409 |

```ts
await enTransaccion(db, (trx) =>
  corregirNombre(trx, { de: "ramal", id, nombre, motivo, actor: contexto.actor }, auditar<Tablas>),
);
```

## Permisos de `crm_app`

Los fijan las migraciones `0003` a `0005` y los comprueba [src/permisos.test.ts](src/permisos.test.ts) ([ADR 0011](../../docs/adr/0011-roles-de-base-separados.md)). `crm_worker` los hereda (ADR 0018).

| Tablas | Leer | Agregar | Cambiar |
| --- | --- | --- | --- |
| `lineas`, `ramales`, `estaciones` | Sí | Sí | Solo `nombre` |
| `ejes`, `puntos_fijos`, `km_de_estaciones` | Sí | Sí, sin `vigente_hasta` | Solo `vigente_hasta` |
| `calibracion` | Sí | No: la escriben los triggers | No |

Nunca borra ni vacía.
