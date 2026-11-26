-- Eventos entre módulos y con sistemas externos (ADR 0003; técnico 9.2.1 inc. 4 y 9.3.1).
-- El outbox se escribe en la misma transacción que el cambio: el evento existe si y solo si el cambio existe.

create table outbox (
  seq bigint generated always as identity primary key,
  id text not null unique,
  tipo text not null,
  version integer not null check (version > 0),
  ocurrido timestamptz not null,
  datos jsonb not null,
  -- Rutas de `datos` con información reservada (Ley 25.326): nunca salen en una entrega externa.
  reservados text[] not null default '{}',
  publicado_en timestamptz not null default now(),
  despachado_en timestamptz
);

create index outbox_pendientes on outbox (seq) where despachado_en is null;

-- Un handler interno procesa cada evento una sola vez: la fila se inserta en la misma transacción que el handler.
create table recepciones (
  suscriptor text not null,
  evento_id text not null references outbox (id),
  recibido_en timestamptz not null default now(),
  primary key (suscriptor, evento_id)
);

-- Sistemas externos que reciben eventos por webhook firmado con HMAC.
create table suscripciones (
  id text primary key,
  nombre text not null,
  url text not null,
  secreto text not null,
  tipos text[] not null check (cardinality(tipos) > 0),
  activa boolean not null default true,
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now()
);

create table entregas (
  id text primary key,
  suscripcion_id text not null references suscripciones (id),
  evento_id text not null references outbox (id),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'entregada', 'fallida')),
  intentos integer not null default 0,
  ultimo_codigo integer,
  ultimo_error text,
  creada_en timestamptz not null default now(),
  actualizada_en timestamptz not null default now(),
  unique (suscripcion_id, evento_id)
);

create index entregas_por_estado on entregas (estado, actualizada_en);
