---
id: T1-679
titulo: Eventos: ninguna entrega agotada se pierde al arrancar ni sale dos veces
etapa: 1
modulo: plataforma/eventos
estado: lista
depende: [T1-656]
requisitos: []
requiere_humano: true
---

## Objetivo

[T1-656](T1-656-eventos-una-entrega-agotada-queda-a-la-vista-y-se-puede-reencolar.md) registra las entregas que agotaron sus intentos. Al probarla con cortes, demoras y tablas bloqueadas, la revisión encontró casos poco comunes en que una se pierde sin registro, el arranque o el cierre se demoran de más, o un envío externo sale dos veces.

## Criterio de aceptación

Tests con PostgreSQL y pg-boss reales, vistos en rojo antes.

- **Un envío externo no sale dos veces.** En una secuencia al azar con cortes del worker salió uno doble, y no se sabe la causa. Se reproduce el corte con la externa `fallida` y su trabajo todavía vivo: mientras viva no se registra como agotada, y un reenvío no deja dos trabajos. Si la causa es otra, se dice.
- **La limpieza de pg-boss se aplaza antes de la primera revisión,** no después. Con el worker parado más de siete días y la base muy lenta, pg-boss borró una entrega sin registrarla.
- **El tope de diez segundos del arranque es total,** y no por consulta. Con tablas bloqueadas, `iniciar` tardó 16 segundos sin avisar.
- **La revisión periódica tiene un tope.** Con estadísticas viejas la consulta pasó los 40 segundos y `detener()` gastó sus 30. Se revisa también la consulta, con volumen.
- **Si el candado queda tomado, avisa** pasado un tiempo, sin repetirlo en cada pasada. Hoy no se registra ni se reenvía nada, y nadie se entera.
- Tienen test propio cuatro reglas que hoy se pueden sacar con todo en verde: `devolverLasPerdidas` mira `retry` y `active`; `devolverLasPerdidas` mira `recepciones`; `atenderReenvios` filtra el estado de la entrega; `externasSinTrabajo` excluye la que tiene otro trabajo vivo.
- El `SPEC.md` dice lo que de verdad cubren los diez segundos, y que va un solo `pedirReenvio` por transacción: dos pueden bloquearse con otro pedido (`40P01`).
- Los asserts existentes no se aflojan. `pnpm verificar` en verde.

## Fuentes

- REQ-PLA-004
- `plataforma/eventos/src/revisionDeAgotadas.ts` y `despachador.ts`

## Notas

- **Sensible, prioridad media, antes de producción y antes de la primera suscripción externa.** Al cerrarla lleva la sección «Para la revisión final»: tema 6 (Auditoría encadenada y anclas).
- Pedida por la sesión de revisión al leer la PR #663, 2026-12-31. No la frenó.
- El resto va en [T1-680](T1-680-eventos-ajustes-de-la-lista-de-entregas-agotadas.md). Que la señal de apagado corte la primera revisión va en [T1-657](T1-657-worker-avisar-a-quien-opera-que-una-entrega-se-agoto.md) si pide tocar el worker.
