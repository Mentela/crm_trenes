# 0003. Eventos con outbox en PostgreSQL y cola pg-boss

Estado: Aceptada · Fecha: 2026-11-26 · Decide: Lorenzo

## Contexto

Los módulos no se llaman entre sí: se avisan por eventos (un suceso dispara el hecho relevante en regulatorio, lo circulado alimenta el peaje). Los relojes de plazos, los informes programados y las entregas a sistemas externos son trabajo asíncrono con reintentos. La demo ya probó el patrón outbox con webhooks firmados.

## Opciones consideradas

| Opción                                      | A favor                                                          | En contra                           | Costo de operar |
| ------------------------------------------- | ---------------------------------------------------------------- | ----------------------------------- | --------------- |
| A. Outbox en la misma transacción + pg-boss | Sin otro sistema; el evento existe si y solo si el cambio existe | Throughput menor que un broker      | Ninguno extra   |
| B. Kafka o RabbitMQ                         | Escala alta                                                      | Otro sistema que operar y respaldar | Alto            |

## Decisión

Opción A. `plataforma/eventos` expone `publicar(trx, evento)`, que inserta en `eventos.outbox` dentro de la transacción del caso de uso. El worker despacha a los suscriptores internos (handlers de otros módulos, idempotentes) y a las suscripciones externas (webhooks con firma HMAC, como en la demo).

## Consecuencias

- Todo handler es idempotente por `evento.id`.
- Los tipos de evento de un módulo viven en su `contratos.ts`.
- Cuándo revisar: más de 200 eventos por segundo sostenidos.
