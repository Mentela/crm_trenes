---
id: T1-432
titulo: Bienes: prioridad alta: el inventario inicial no se congela con otra acta que la de la red
etapa: 1
modulo: modulos/bienes
estado: hecha
depende: [T1-421, T1-453]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

Cada línea tiene una sola Acta de Toma de Posesión, y con ella se congelan dos cosas: la red y el inventario inicial de bienes. [T1-421](T1-421-red-ferroviaria-prioridad-alta-registrar-el-acta-de-toma-de-posesion-con-confirmacion-de-otro-usuario.md) controla que el acta de la red coincida con la de bienes. El caso inverso no lo controla nadie: bienes se puede congelar después con otra fecha u otra referencia. **Tiene que estar antes de la primera toma de posesión** (condición de la sesión de revisión para la PR #449).

## Criterio de aceptación

- Si la red de esa línea ya tiene su acta confirmada, congelar el inventario inicial con otra fecha u otra referencia responde 409 y no congela nada. El mensaje dice cuál es la de la red.
- Si la red todavía no tiene acta, se congela como hoy.
- Se prueba en los dos órdenes, primero la red y primero bienes, y que el acta de otra línea no afecta.
- Dos confirmaciones a la vez, una en cada módulo, no dejan los dos congelados con datos distintos, con test.
- La lectura entre módulos va por el puerto de contratos (ADR 0009). Si hace falta otra cosa, ADR en `Propuesta` y tarea `bloqueada`. El puerto queda opcional: sin él se congela como hoy, hasta [T1-458](T1-458-bienes-prioridad-alta-sin-la-lectura-del-acta-de-la-red-no-se-congela-el-inventario.md), que responde 503.
- Orden de los candados: bienes toma el suyo, después el de la red, y recién ahí lee el acta, audita e inserta. Auditar antes de pedir el de la red puede trabarse con la confirmación de la red, que toma su candado y después la cabeza de la auditoría.
- `SPEC.md` al día. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1, 5.4.2 y 6.1.4 a 6.1.6; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** los dos congelados no tienen vuelta atrás.
- Pedida por la sesión de revisión en la PR #449, 2026-12-24.
- El acta confirmada de la red y su candado los exporta [T1-453](T1-453-red-ferroviaria-prioridad-alta-exportar-el-acta-confirmada-con-su-candado.md). La lectura inversa, la de bienes para la red, ya está en [T1-439](T1-439-bienes-prioridad-alta-exportar-el-acta-del-inventario-inicial-congelado.md).
- Con dos congelaciones a la vez y actas distintas, solo una queda (sesión de revisión, PR #463). El orden de los candados es de la PR #465.
- Conectan el puerto [T1-454](T1-454-api-prioridad-alta-conectar-el-acta-de-la-red-con-el-inventario-inicial-de-bienes.md) (API) y [T1-457](T1-457-datos-de-prueba-prioridad-alta-pasar-el-acta-de-la-red-al-congelar-bienes.md) (datos de prueba).
- **Plan y resultado (2026-12-25):**
  1. Primero los tests. En `modulos/bienes/src/http/actaDeLaRed.test.ts`, por HTTP y con el rol `crm_app`: primero la red y primero bienes, el acta de otra línea, la lectura que falla, y las dos congelaciones a la vez en los dos órdenes, con la misma acta y con otra. En `dominio/lineaDeBase.test.ts`, la comparación.
  2. El puerto es `actaDeLaRed`, opcional en las dependencias del plugin, con el tipo `LeerActaConfirmadaDeLaRed` de la red. Sin él se congela como antes.
  3. `congelarInventarioInicial` toma el candado de bienes, lee el acta de la red (que toma el suyo) y recién después audita e inserta. Con otra acta responde 409 `acta-distinta-de-la-de-la-red`, que dice cuál es la de la red.
  4. `SPEC.md` al día y un párrafo nuevo en `docs/arquitectura.md`.
- **Misma regla que en el otro sentido:** los dos módulos guardan la fecha `AAAA-MM-DD` y la referencia sin los espacios de los bordes, hasta 300 caracteres. La comparación es exacta, igual que la de la red (`contraBienes`, T1-421): otras mayúsculas u otros espacios adentro son otra acta.
- **Para reutilizar (T1-476, que todavía no está en el plan):** `exigirActaDeLaRed(trx, deps, linea, acta)` en `aplicacion/inventarioInicial.ts` lee y compara; `exigirLaDeLaRed` en `dominio/lineaDeBase.ts` solo compara. Hay que llamarla dentro de una transacción, con los candados de bienes tomados y antes de auditar.
- **Vale para cualquier empresa de la línea:** la red guarda una sola acta por línea, sin empresa, y contra esa se compara todo inventario inicial de la línea.
- **Los tests fallan si se rompe el orden:** se probó auditando antes de leer la red (se traban y PostgreSQL corta una) y leyendo la red antes de tomar el candado de bienes.
- **Para T1-457:** quien llame a `congelarInventarioInicial` con su propia transacción no puede haber auditado antes en ella.
- **Sin hacer acá:** el control no actúa en la aplicación hasta T1-454 (API) y T1-457 (datos de prueba), y T1-458 lo hace obligatorio.
- **Sin probar:** las dos piezas reales juntas (T1-454). Un módulo no puede importar la implementación de otro: en los tests, del lado de la red hay una tabla de prueba que sigue el orden de su `SPEC.md`. La corrida completa de tests queda para el CI: acá se corrieron los de `modulos/bienes`, y lint, tipos, límites y trazabilidad de todo el repo.
- **Revisión:** la hizo la misma sesión con los criterios de los revisores de código y de seguridad, porque no tenía cómo lanzar subagentes. No es una revisión en contexto limpio. Sin problemas encontrados.
- REQ-BIE-006 ya estaba en `hecho`: no se tocó.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** si la red de una línea ya confirmó su Acta de Toma de Posesión, bienes no deja congelar el inventario inicial de esa línea con otra fecha u otra referencia, y el mensaje dice cuál es la de la red. Si las dos congelaciones se hacen a la vez con actas distintas, solo queda una. Hasta que estén T1-454, T1-457 y T1-458, este control todavía no actúa en la aplicación. No se cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** los dos congelados no tienen vuelta atrás, y con esa fecha empiezan los dos años de la línea de base (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** ¿está bien que una referencia escrita con otras mayúsculas u otros espacios en el medio cuente como otra acta y no deje congelar hasta escribirla igual que en la red?
- **Si está mal:** una vez conectado, bienes podría no dejar congelar con el acta correcta, o quedar congelado con otra acta que la red. Lo segundo no se puede deshacer desde la aplicación.
