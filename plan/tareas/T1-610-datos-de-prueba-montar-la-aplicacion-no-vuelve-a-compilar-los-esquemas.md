---
id: T1-610
titulo: Datos de prueba: montar la aplicación no vuelve a compilar los esquemas
etapa: 1
modulo: apps/datos-de-prueba
estado: lista
depende: [T1-589]
requisitos: []
requiere_humano: false
---

## Objetivo

`cargarConRed.test.ts` monta la aplicación 69 veces y cada vez Fastify compila otra vez los esquemas de todas las rutas. Guardarlos por proceso bajó el archivo de unos 248 a 158 segundos en una máquina local.

## Criterio de aceptación

- `src/montaje.ts` guarda los validadores y serializadores por el texto del esquema. Los sigue compilando Fastify. El comentario del código avisa que no sirve si algún módulo usa esquemas con `$id` o de `headers`.
- Nada de `apps/api`, `apps/worker` ni `modulos/` importa `montaje.ts`, comprobado.
- Guardarlos no comparte estado entre casos ni acepta algo que antes se rechazaba: los mismos pedidos inválidos dan lo mismo antes y después, con test.
- Mismos casos: igual cantidad, títulos completos idénticos y los mismos asserts. Cada caso sigue con su propia base.
- Tres roturas a propósito en el código de producción las detectan los mismos casos antes y después.
- La nota lleva el tiempo total de la suite completa con la cantidad de procesos del CI: al menos tres vueltas alternadas, con y sin el cambio. Se integra si baja más que la diferencia entre vueltas iguales. Si no, se cierra como «no conviene».
- Los archivos que en la máquina local fallan por el entorno (`cargar.test.ts` y los de `plataforma/archivos`) se ven en verde en el CI de la PR.
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Notas

- No es sensible. Prioridad media. Condiciones de la sesión de revisión, 2026-12-29.
- Con los tests en orden al azar (semillas 202, 404 y 505) falla «deja la línea de base presentada y un pasivo preexistente comunicado», también sin este cambio: probablemente otro caso congela una versión en la base compartida. En orden, como el CI, no falla.
