# API

Proceso HTTP del CRM: monta las rutas de cada módulo sobre la plataforma común. Cómo está armado: [docs/arquitectura.md](../../docs/arquitectura.md).

## Cómo se corre en producción

Desde `apps/api`, con este comando directo, sin `pnpm` ni un shell delante:

```sh
node --import tsx src/servidor.ts
```

Es el `start` del paquete, pero `pnpm start` no le pasa a la API el `SIGTERM`. Tampoco sirve el comando `tsx`: corre la API como hija y puede matarla antes de que diga por qué se cierra (T1-655).

**Cuánto esperar antes de matarla:** más de 25 s con los valores por omisión; se recomiendan 60 s. Son los 10 s de `API_APAGADO_MS`, hasta 10 s de los cierres y hasta 5 s para terminar de escribir el log. Si la señal llega durante el arranque, hasta `API_APAGADO_MS` más. Una segunda señal no espera los pedidos en curso.

## La marca de producción

Con `NODE_ENV` en `production`, la API lee la marca de la base (`datos_de_prueba.marca`) antes de mirar las migraciones, evaluar el STC o escuchar. Arranca solo si `entorno` es `produccion`. Sin la marca, con `entorno` en `pruebas` o si no la puede leer, sale con 1 y dice qué falta. Fuera de producción, si la marca dice `produccion`, tampoco arranca ni migra: así un `NODE_ENV` ausente o mal escrito no migra la base de producción ni la abre con la configuración de desarrollo. Sin la marca, con la marca vacía o con `pruebas`, sigue.

**Una marca que `crm_app` no puede leer frena el arranque en cualquier modo.** Fuera de producción tampoco migra: podría ser la base de producción, con la marca creada sin los permisos. Qué hacer, después de revisar `DATABASE_URL`:

- **Base con datos de prueba:** repetir la carga con la misma semilla ([apps/datos-de-prueba](../datos-de-prueba/README.md)), que le da a `crm_app` los dos permisos. Las bases cargadas antes de T1-402 no los tienen: hay que repetir la carga **antes** de actualizar la API.
- **Marca de otro dueño:** la carga no los puede dar. Los da el dueño: `USAGE` del esquema `datos_de_prueba` y `SELECT` de la tabla, con los dos `grant` del SQL de abajo.
- **`NODE_ENV=production` y `entorno` en `pruebas`:** no se dan permisos ni se cambia la marca; se usa otra base.

**Si la base no contesta o la tabla está bloqueada, la API tampoco arranca, en ningún modo, y sale con 1.** La lectura tiene tope: 3 s la consulta en la base, y 5 s conectarse y cada consulta del lado de la API. Ese error no dice que la marca falte: no se crea ni se cambia. Se revisa que la base responda, que nadie tenga bloqueada la tabla y `DATABASE_URL`: si la conexión falló sin dar un código, suele ser la contraseña o el SSL.

**El worker aplica las mismas reglas** ([apps/worker/src/marcaDeProduccion.ts](../worker/src/marcaDeProduccion.ts)). `crm_worker` lee la marca con los permisos de `crm_app`, por ser su miembro ([ADR 0018](../../docs/adr/0018-rol-de-base-del-worker-y-esquema-de-pg-boss.md)): no necesita un `grant` propio.

Protege la auditoría que lee la CNRT de los accidentes ficticios de [apps/datos-de-prueba](../datos-de-prueba/README.md): ese comando no carga en una base marcada `produccion`, y la API de producción no abre una que esté marcada `pruebas`.

**Cuándo se crea:** una sola vez, al crear la base de producción y sus roles, **antes de la primera migración**. Hasta ese momento, el comando de datos de prueba no la distingue de una base local. Si una base de producción ya está migrada y no tiene la marca, se crea con el mismo SQL antes de desplegar.

**Quién:** el administrador de la base, no `crm_app` ni `crm_migrador`. Quien la crea da también los permisos para leerla: ninguna migración los otorga.

<!-- Los tests de la API crean la marca con este bloque (marcarBase en src/pruebas.test-utils.ts). -->

```sql
begin;
create schema datos_de_prueba;
create table datos_de_prueba.marca (
  unica boolean primary key default true check (unica),
  entorno text not null check (entorno in ('pruebas', 'produccion')),
  semilla text not null,
  referencia timestamptz not null,
  creada_en timestamptz not null default now()
);
insert into datos_de_prueba.marca (entorno, semilla, referencia) values ('produccion', 'ninguna', now());
grant usage on schema datos_de_prueba to crm_app;
grant select on table datos_de_prueba.marca to crm_app;
commit;
```

La tabla es la que define `apps/datos-de-prueba/src/base.ts`. `semilla` y `referencia` son de la carga de prueba y en producción no se usan.

**Una base marcada `pruebas` no se convierte en producción cambiando la marca:** tiene sucesos ficticios en una auditoría de la que no se pueden borrar. Se usa otra base.
