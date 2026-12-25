---
id: T1-453
titulo: Red ferroviaria: prioridad alta: exportar el acta confirmada, con su candado
etapa: 1
modulo: modulos/red-ferroviaria
estado: hecha
depende: [T1-421]
requisitos: [REQ-RED-022]
requiere_humano: true
---

## Objetivo

[T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md) pide que bienes no se congele con otra acta que la de la red, tampoco si las dos confirmaciones corren a la vez. Para eso bienes necesita leer el acta confirmada de la red y esperar a la confirmación en curso. La red todavía no exporta ninguna de las dos cosas. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- `@crm/red-ferroviaria/contratos` declara la interfaz y `@crm/red-ferroviaria/consultas` exporta la función: por línea, `{ fechaDelActa, referenciaDelActa }` del acta confirmada, o `null` si no hay. Una pendiente o descartada no cuenta.
- Se llama dentro de la transacción de quien la usa y toma el mismo candado que la confirmación del acta: si hay una en curso en esa línea, espera a que termine y lee el resultado.
- No mezcla líneas. Otra línea no espera. Con test.
- Un test con dos transacciones comprueba la espera en los dos órdenes, sin que se traben entre sí.
- Tests contra la base con el rol `crm_app`. `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- PBCG 2.1.1.1; contrato 5.4.2; ADR 0009; REQ-RED-022.

## Notas

- **Sensible, prioridad alta:** de esta lectura depende con qué acta se congela bienes.
- La sumó la sesión principal al ir a tomar T1-432, 2026-12-24: esa tarea es de `modulos/bienes` y esto es de la red.
- **Plan y resultado (2026-12-25):**
  1. Primero los tests, en `modulos/red-ferroviaria/src/consultasDelActa.test.ts`, con el rol `crm_app` y la confirmación real por HTTP. Prueban: sin acta, pendiente y descartada dan `null`; confirmada da su fecha y su referencia; no mezcla líneas; un error no sale como `null`. Con una confirmación parada con el candado tomado, quien lee espera y ve el resultado, también si se deshace, y otra línea no espera. En el otro orden espera la confirmación. En los dos órdenes, con la misma acta se congelan los dos lados y con otra el segundo no.
  2. La interfaz `LeerActaConfirmadaDeLaRed` está en `@crm/red-ferroviaria/contratos` y la función `leerActaConfirmada` en `@crm/red-ferroviaria/consultas`.
  3. El candado ahora tiene nombre propio, `candadoDelActaDeTdP`, y lo usan la confirmación, el registro, el descarte, la carga inicial, las correcciones y la lectura. La clave es la misma que antes, escrita en un solo lugar del código.
  4. `SPEC.md` al día y un párrafo nuevo en `docs/arquitectura.md`.
- **Orden para quien la usa (T1-432):** sus candados, después esta lectura, y recién ahí auditar y escribir. El porqué está en `SPEC.md`.
- **Nivel de aislamiento:** solo acepta READ COMMITTED. Con otro nivel no vería lo que confirmó la otra transacción mientras esperaba, así que lanza un error antes de tomar el candado. Fuera de una transacción no compila y, si se fuerza, también lanza.
- **Los tests fallan si se rompe la función:** se probó sacando el candado, el filtro de estado, el filtro de línea y el control del aislamiento, de a uno.
- **Sin hacer acá:** bienes todavía no la usa (T1-432) y nadie la conecta (T1-454 y T1-457).
- **Sin probar:** las dos piezas reales juntas. En los tests, del lado de bienes hay una tabla de prueba que sigue el orden pedido. La corrida completa de tests queda para el CI: acá se corrieron los de `modulos/red-ferroviaria`, y lint, tipos, límites y trazabilidad de todo el repo.
- **Para mirar en otra tarea:** la confirmación de la red también depende de READ COMMITTED para ver el acta de bienes después de esperar. Usa el nivel por omisión de la base y no lo comprueba. Hoy ninguna configuración del repo lo cambia para la API.
- **Revisión:** la hizo la misma sesión con los criterios del revisor de código, porque no tenía cómo lanzar subagentes. No es una revisión en contexto limpio. Sin problemas encontrados.
- REQ-RED-022 ya estaba en `hecho`: no se tocó.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** la red ofrece una lectura que dice con qué fecha y qué referencia de acta se confirmó la toma de posesión de una línea, o que todavía no hay ninguna confirmada. Si alguien está confirmando esa acta en ese momento, la lectura espera a que termine y da el resultado. Es la que necesita bienes para no congelar su inventario con otra acta. Todavía no la usa ni la conecta nadie: eso es de T1-432, T1-454 y T1-457. No se cambió ningún test que ya existía.
- **Por qué es sensible:** de esta lectura va a depender con qué acta se congela el inventario inicial de bienes, que no tiene vuelta atrás (contrato 5.4.2).
- **Qué mirar:** ¿está bien que un acta registrada en la red pero todavía sin confirmar no frene a bienes, que se podría congelar con otra acta, y que en ese caso la que no se pueda confirmar sea la de la red?
- **Si está mal:** hoy no afecta a nadie, porque ninguna pantalla ni ruta la usa. Después de conectarla, una respuesta equivocada frenaría el congelamiento de bienes o lo dejaría hacer con otra acta, y eso último no se puede deshacer desde la aplicación.
