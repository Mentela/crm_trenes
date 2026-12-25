---
id: T1-457
titulo: Datos de prueba: prioridad alta: pasar el acta de la red al congelar bienes
etapa: 1
modulo: apps/datos-de-prueba
estado: hecha
depende: [T1-432, T1-453]
requisitos: [REQ-BIE-006]
requiere_humano: true
---

## Objetivo

`apps/datos-de-prueba/src/montaje.ts` arma el plugin de bienes, y la carga congela el inventario inicial de Belgrano. Le tiene que pasar la lectura del acta de la red, igual que la API ([T1-454](T1-454-api-prioridad-alta-conectar-el-acta-de-la-red-con-el-inventario-inicial-de-bienes.md)), para que la carga siga andando cuando bienes la exija.

## Criterio de aceptación

- `montaje.ts` le pasa al plugin de bienes la lectura de `@crm/red-ferroviaria/consultas`.
- La carga de datos de prueba termina igual que hoy, también repetida, y el inventario de Belgrano queda congelado con su acta.
- Los tests existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- Contrato 5.4.1, 5.4.2 y 6.1.4 a 6.1.6; ADR 0009; REQ-BIE-006.

## Notas

- **Sensible:** va en la cadena de la primera toma de posesión. No toca datos reales.
- Pedida por la sesión de revisión en la PR #465, 2026-12-24.
- **Plan seguido:** primero el test con el montaje de la carga; después la lectura `leerActaConfirmada` de `@crm/red-ferroviaria/consultas` en `src/montaje.ts`, como la conecta T1-454 en la API; y por último que la carga termine cuando la red ya tiene su acta.
- **Hecha (2026-12-25, corrida autónoma).** `src/actaDeLaRed.test.ts` usa las rutas que arma la carga, con `crm_app`, PostgreSQL y un S3 reales. Comprueba que:
  - con la red de Belgrano confirmada, congelar bienes con otra fecha o con otra referencia da 409 `acta-distinta-de-la-de-la-red` y no suma inventarios, auditoría ni eventos; con la misma acta, congela. Sin la conexión, este test falla: el pedido con otra fecha da 201 y congela;
  - la carga termina igual, no cierra el informe conjunto ni congela Belgrano, y lo informa entre los pendientes. Con el acta registrada y sin confirmar hace lo mismo; con una descartada, congela.
- **Un cambio más en la carga (`src/bienes.ts`):** con la conexión sola, una carga cortada antes de congelar se habría cortado otra vez con ese 409 si mientras tanto alguien confirmaba el acta de la red por la API, y con el informe conjunto ya cerrado. Ahora la carga mira primero si la red tiene un acta confirmada o sin confirmar y, si la tiene, deja esos dos pasos para la persona. Es el mismo criterio que ya usaba con lo que cargó una persona. Una confirmación justo entre esa lectura y el congelamiento todavía corta la carga con el 409; al repetirla, termina. Con un acta sin confirmar, la carga congelaba con la inventada y esa acta ya no se podía confirmar nunca: pasaba también antes, y lo encontró la sesión de revisión en la PR #492.
- **No arreglado:** si la carga se corta con la red a medias y alguien confirma el acta, la carga inicial de esa línea ya quedó cerrada y cada repetición se corta con un 409. Hay que empezar con una base nueva; lo dice el README.
- **Lo que congela una persona queda como está:** la carga reconocía el inventario inicial como propio por su autor, y una persona puede congelar con ese mismo usuario. Al repetirla, le subía un acta inventada, que no se puede borrar, y la comunicaba; o se cortaba con un 422 si la fecha no daba. Ya podía pasar antes, y este cambio lo volvía un camino previsto. Ahora también mira que la referencia del acta sea la inventada. Lo encontró la revisión de la PR #492; el test falla sin el arreglo.
- **Tests existentes:** no cambió ningún assert. En `src/loDeUnaPersona.test.ts`, el cliente falso contesta además la lectura nueva, sin actas.
- **Sin cumplir o sin probar:**
  - Desde el montaje de la carga, confirmar el acta de la red sigue respondiendo 503, porque no recibe la lectura del acta de bienes. La carga nunca la confirma, así que no se conectó. En el test la confirma el plugin real de la red, armado aparte con esa lectura.
  - La carga completa y repetida con la red sin confirmar la cubren los tests que ya estaban (`cargar.test.ts` y `cargarConRed.test.ts`).
- **Verificación local:** lint, tipos, límites y trazabilidad de todo el repo, y los tests de `apps/datos-de-prueba` completos (865), en verde. Los tests del resto del repo quedan para el CI.
- **Revisión:** la primera la hizo la misma sesión que implementó. Después la miraron dos revisores en contexto limpio, y se corrigió lo que encontraron.
- REQ-BIE-006 ya estaba en `hecho`: no se tocó.

## Para la revisión final

- **Tema:** 1. Actas, inventario inicial y escudo del 9.6.7
- **Prioridad:** alta
- **Qué cambió:** en la carga de datos de prueba, si la red de una línea ya confirmó su Acta de Toma de Posesión, el inventario inicial de bienes solo se congela con la misma fecha y la misma referencia, igual que en la aplicación (T1-454). Además, si una persona registró o confirmó el acta de la red de Belgrano antes de que la carga congele los bienes, la carga no cierra el informe conjunto ni congela con su acta inventada: lo avisa al terminar y carga lo demás. Si después una persona congela ese inventario, repetir la carga no le sube un acta inventada ni lo comunica. Eso cambia también para una base donde nadie tocó el acta de la red: si una persona congeló el inventario de Belgrano con el usuario de la carga y otra referencia de acta, la carga antes lo seguía como propio y ahora lo deja. En lo demás, sin un acta registrada en la red, la carga hace lo mismo que antes. No se cambió ningún assert de los tests que ya existían.
- **Por qué es sensible:** va en la cadena de la primera toma de posesión: T1-458 hace obligatoria esta conexión para congelar los bienes. No toca datos reales: la carga solo admite una base sin migrar o una marcada como de pruebas.
- **Qué mirar:** si en una base de pruebas alguien ya registró o confirmó el acta de la red de Belgrano, la carga deja el inventario inicial de esa línea sin congelar y lo avisa. ¿Está bien que lo siga esa persona, o conviene que la carga lo congele con el acta de la red?
- **Si está mal:** si frena de más, la base de pruebas queda sin el informe conjunto cerrado ni el inventario inicial de Belgrano, y se pueden hacer a mano por la aplicación. Si deja pasar un acta distinta, en esa base de pruebas la red y los bienes de la línea quedan congelados con actas distintas; la base rechaza cambiar o borrar cualquiera de los dos y hay que empezar con una base nueva. En los dos casos, la aplicación no cambia: tiene su propia conexión.
