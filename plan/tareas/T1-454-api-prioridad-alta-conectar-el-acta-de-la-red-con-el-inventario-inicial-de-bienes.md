---
id: T1-454
titulo: API: prioridad alta: conectar el acta de la red con el inventario inicial de bienes
etapa: 1
modulo: apps/api
estado: hecha
depende: [T1-432, T1-440, T1-453]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

[T1-453](T1-453-red-ferroviaria-prioridad-alta-exportar-el-acta-confirmada-con-su-candado.md) exporta el acta confirmada de la red y [T1-432](T1-432-bienes-prioridad-alta-el-inventario-inicial-no-se-congela-con-otra-acta-que-la-de-la-red.md) la usa por un puerto, pero nadie la inyecta en la aplicación. [T1-440](T1-440-api-prioridad-alta-conectar-el-acta-de-toma-de-posesion-de-la-red.md) conecta solo el otro sentido. Sin esto, bienes se puede congelar con otra acta que la de la red. **Tiene que estar antes de la primera toma de posesión.**

## Criterio de aceptación

- `apps/api/src/registro.ts` le pasa al plugin de bienes la lectura de `@crm/red-ferroviaria/consultas`.
- Con la aplicación armada: primero la red y después bienes, y al revés. Con la misma acta se congelan los dos; con otra fecha u otra referencia, el segundo responde 409 y no congela nada.
- Con la aplicación armada: las dos congelaciones a la vez con actas distintas dejan una sola, sin abrazo mortal.
- Si cambia lo que importa `composicion.ts`, la lista de `composicion.test.ts` sigue siendo exacta y la PR lo justifica. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1, 5.4.2 y 6.1.4 a 6.1.6; ADR 0009; REQ-BIE-006.

## Notas

- **Sensible, prioridad alta:** los dos congelados no tienen vuelta atrás.
- Pedida por la sesión de revisión en la PR #465, 2026-12-24.
- **Plan seguido:** primero los tests con la aplicación armada (fallaron los seis que dependen de la conexión), después el puerto `actaDeLaRed` en `Puertos` (`src/registro.ts`) y la lectura `leerActaConfirmada` de `@crm/red-ferroviaria/consultas` en `src/composicion.ts`.
- **Hecha (2026-12-25, corrida autónoma).** `src/actaDeLaRedEnBienes.test.ts` arma la aplicación como el arranque, atiende con `crm_app` y usa PostgreSQL y un S3 reales. Todo se carga y se congela por las rutas. Comprueba que:
  - primero la red y después bienes: con otra fecha o con otra referencia, bienes responde 409 `acta-distinta-de-la-de-la-red`, dice la referencia y la fecha de la red y no congela nada. No queda ni un inventario, ni un registro de auditoría, ni un evento de más. Con la misma acta se congelan los dos;
  - otra empresa que congela en esa línea con un acta distinta también recibe el 409 y no congela nada; con la misma, congela (el test arma dos API sobre la misma base);
  - primero bienes y después la red: un acta registrada en la red sin confirmar no frena a bienes. Después la red responde 409 `acta-distinta-de-la-de-bienes` con otra acta y confirma con la misma;
  - si la base no deja leer el acta de la red, bienes responde 500 y no congela nada;
  - las dos a la vez, en los dos órdenes, con actas distintas: queda una sola congelada. Con la misma acta y la red primero, quedan las dos. Ninguna se traba.
- **Cómo se fuerza el orden:** el test bloquea una tabla que la primera lee cuando ya tiene el candado de la red, espera en `pg_locks` a que cada una esté esperando y la suelta. No hay tiempos fijos. Se probó que falla si bienes audita antes de esperar a la red: PostgreSQL corta una de las dos.
- **Límite de subidas de actas (T1-466):** ningún test lo alcanza, así que no hizo falta inyectarlo.
- **Tests existentes:** no cambió ningún assert, y ninguno congelaba bienes con otra acta que la de la red. En `src/registro.test.ts`, los puertos de prueba suman `actaDeLaRed`. La lista exacta de lecturas de `src/composicion.test.ts` no cambia: `@crm/red-ferroviaria/consultas` ya estaba.
- **Sin cumplir o sin probar:**
  - Los datos de prueba siguen congelando bienes sin este control hasta [T1-457](T1-457-datos-de-prueba-prioridad-alta-pasar-el-acta-de-la-red-al-congelar-bienes.md), y [T1-458](T1-458-bienes-prioridad-alta-sin-la-lectura-del-acta-de-la-red-no-se-congela-el-inventario.md) lo hace obligatorio.
  - Si otra empresa congelara primero con otra acta, la red confirmaría igual la suya, porque compara solo con los bienes de la concesionaria (T1-440). Solo podría pasar cambiando `CONCESION_EMPRESA` sobre una base con datos, o con dos API de empresas distintas sobre la misma base: congelar exige cerrar el informe conjunto de la misma empresa, que pide el rol `datos_reservados`, y el verificador lo rechaza en quien no es de la concesionaria. Queda así (sesión de revisión, PR #488).
  - El 409 le muestra a la otra empresa la referencia y la fecha del acta de la red. No le muestra el PDF.
- **Verificación local:** lint, tipos, límites y trazabilidad de todo el repo, y los tests de `apps/api` completos, en verde. Los tests del resto del repo quedan para el CI.
- **Revisión:** la hizo la misma sesión con los criterios de los revisores de código y de seguridad, porque no tenía cómo lanzar subagentes. No es una revisión en contexto limpio. Sin problemas encontrados.
- REQ-BIE-006 ya estaba en `hecho`: no se tocó.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** en la aplicación, si la red de una línea ya confirmó su Acta de Toma de Posesión, el inventario inicial de bienes de esa línea ya no se puede congelar con otra fecha u otra referencia. Responde un error que dice cuál es la de la red y no guarda nada. Antes se congelaba sin comparar. Vale para cualquier empresa que congele en esa línea. Si la red y los bienes de la concesionaria se congelan a la vez con actas distintas, queda una sola. Si otra empresa congela sus bienes primero con otra acta, la red confirma igual la suya y quedan las dos: ya era así, porque la red compara solo con los bienes de la concesionaria. Los datos de prueba siguen sin este control hasta T1-457, y T1-458 lo hace obligatorio. No se cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** los dos congelados no tienen vuelta atrás, y con la fecha del acta empiezan los dos años de la línea de base (contrato 5.4.2 y 9.6.7).
- **Qué mirar:** la referencia tiene que estar escrita igual en los dos lados. Si la red se confirmó con un error de tipeo, bienes solo se puede congelar con ese mismo error, porque el acta confirmada no se corrige. ¿Está bien así, o hace falta una forma de corregirla antes de la primera toma de posesión?
- **Si está mal:** si frena de más, bienes no se congela con el acta correcta y no se pierde nada: se vuelve atrás este cambio y se congela otra vez sin comparar (solo hasta T1-458: desde ahí, sin esta conexión bienes no congela). Si deja pasar una distinta, la red y los bienes de la línea quedan congelados con actas distintas, y eso no se deshace desde la aplicación: la base rechaza cambiar o borrar cualquiera de los dos.
