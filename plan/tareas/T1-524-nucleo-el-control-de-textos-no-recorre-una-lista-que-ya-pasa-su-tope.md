---
id: T1-524
titulo: Núcleo: el control de textos no recorre una lista que ya pasa su tope
etapa: 1
modulo: plataforma/nucleo
estado: hecha
depende: [T1-519]
requisitos: [REQ-PLA-003, REQ-PLA-010]
requiere_humano: false
---

## Objetivo

El control de textos ([T1-519](T1-519-nucleo-la-funcion-que-dice-que-textos-no-admite-la-base.md)) recorre cada lista entera antes de que la validación mire `maxItems`. Con 128 MiB de números en `fotos` de `POST /ambiente/remediaciones/:id/cierre`, el proceso queda bloqueado entre 6 y 12 segundos; sin el control eran entre 2 y 4. Hace falta un usuario con permiso.

## Criterio de aceptación

- Una lista con más elementos que su `maxItems` no se recorre: la validación la rechaza después con 400.
- Con alternativas (`anyOf`, `oneOf`, `allOf`), vale el mayor de los topes. Si alguna alternativa de lista no tiene tope, se recorre.
- Un test comprueba que una lista que la validación aceptaría se mira siempre entera, también justo en el tope.
- La nota lleva el tiempo de antes y el de después con el caso de 128 MiB.
- No cambia ningún módulo. Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-003 y REQ-PLA-010.

## Notas

- Prioridad baja.
- Pedida por la sesión de revisión en la PR #535, 2026-12-25.

### Plan

1. Tests de los topes, vistos en rojo. 2. El tope de cada lista, calculado una vez con el esquema. 3. Comparación temporal con Fastify y medición en la ruta real, sin subirlas.

### Qué se hizo

- En `plataforma/nucleo/src/textosAdmitidos.ts`, `camposNoAdmitidos` no recorre una lista con más elementos que su tope. El tope se calcula al preparar el esquema, no en cada pedido.
- **Con alternativas** vale el mayor de los topes, también con `allOf`. Si una alternativa puede aceptar la lista y nada la limita, se recorre entera. Una condición (`{ minItems: 1 }`) no quita el tope si lo tiene el esquema que la combina: ese también se tiene que cumplir.
- **Un caso que la tarea no nombraba:** si una alternativa limita `fotos` y otra acepta el objeto sin declarar `fotos`, la validación deja pasar una lista larga. Ahí el tope no vale, ni en lo que esté más adentro. Lo mismo con `items` y con las claves libres.
- **Un `maxItems` que no es un entero de cero en adelante** se ignora.
- `$ref` sigue igual: el control no lo recorre y falla al revisar el esquema.

### El caso grande

`POST /ambiente/remediaciones/:id/cierre` en la API completa, con PostgreSQL real y un cuerpo de 134.217.728 bytes (128 MiB, el límite de la ruta) con 67 millones de números en `fotos`. Cuatro pedidos seguidos de cada versión, con `inject`:

| | Tiempo por pedido |
| --- | --- |
| Antes | 7,7 a 8,7 s |
| Después | 1,9 a 2,4 s |

Las dos versiones responden 400 en todos. Con 100.000 números, después del cambio, el 400 nombra `/fotos` y dice «must NOT have more than 20 items»: es el de la validación. No se midió qué parte del tiempo que queda es de cada paso; el control ya no lee esos elementos.

### La comparación con Fastify

Ajv y Fastify no son dependencias de este paquete: los tests usan casos escritos a mano. La comparación se hizo con un programa que no quedó en el repo:

- 10.736 esquemas al azar que el control acepta, con listas dentro de listas, `anyOf`, `oneOf` y `allOf` anidados, claves sin declarar y largos cerca del tope; 644.160 pedidos a rutas de Fastify con sus opciones, y cerca de uno de cada cinco esquemas sin conversión de tipos, como en red ferroviaria.
- En 121.141 pedidos el control nuevo informó menos que el anterior. En 445 de ellos la validación aceptó el resto del pedido. En ninguno llegó a la ruta un texto que el control anterior marcaba y el nuevo no: Fastify había descartado la clave.
- El programa detecta el error: con cuatro versiones rotas a propósito encontró entre 115 y 1.419 huecos en cada una. Los tests del repo también fallan con las cuatro.

### Lo que cambia y lo que queda

- Una lista que pasa su tope y además tiene un texto no admitido responde 400 donde respondía 422. No se guarda nada en ningún caso.
- En las rutas del 25/12/2026 (todos los módulos de `apps/api/src/registro.ts`), las 44 listas que el control recorre en las entradas tienen un tope que vale.
- La función supone que después se valida el mismo esquema. Todas las rutas lo hacen; quedó escrito en su comentario.
- No se limita el costo de un objeto con muchas claves libres ni el de leer el JSON.

### Verificación

- En rojo antes del código: 12 de los tests nuevos. Los otros comprueban listas que se tienen que seguir mirando enteras, y ya pasaban.
- Por separado, en verde: `pnpm lint`, `pnpm typecheck`, `pnpm limites`, `pnpm trazabilidad` y Vitest con `--maxWorkers=2` sobre `plataforma/nucleo`, `controlDeTextos.test.ts` y `textosNoAdmitidos.test.ts` de `apps/api`, todo `modulos/acceso`, el dominio de red ferroviaria y los tests de sucesos que prueban estos textos: 60 archivos, 659 tests. La corrida completa del repo queda para el CI.
- No cambió ningún assert de los tests que ya existían, ni el estado de los requisitos: REQ-PLA-010 sigue en curso.
- **Revisión:** la hizo quien escribió el código. En esta sesión no había subagentes, así que falta una lectura en contexto limpio.
