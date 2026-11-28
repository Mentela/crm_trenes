-- Decisión del sistema de tráfico de cada línea en la transición y su comunicación a la AC (REQ-TRA-002). Contrato
-- 5.2.1 inc. 7: mantener los sistemas de BCyL con licencias o proponer otro que cumpla el técnico art. 9; contrato
-- 5.2.2 inc. 2: comunicar a la AC el SGCTF que rige desde la TdP; contrato 7.7.2: el sistema alternativo con sus
-- licencias, certificaciones y adecuaciones; PBCG 3.2.11: la transición dura hasta 120 días.
--
-- Por línea queda la transición (firma del contrato y TdP, de las que corre el reloj), la decisión con su fecha, y
-- cada comunicación a la AC con su constancia: el archivo vive en el almacén con bloqueo de objetos (`@crm/archivos`,
-- REQ-PLA-008) y acá quedan su clave, su versión y su huella SHA-256. Los avisos del reloj quedan registrados una vez
-- cada uno.
--
-- Multiempresa (contrato 7.2.10.2): cada fila lleva `empresa_id` y la decisión y el aviso, `linea`, con índice. La
-- decisión es de la línea entera: no tiene ramal. La comunicación se autoriza a través de su decisión.
--
-- Conservación (técnico 9.2.5): ninguna tabla admite DELETE ni TRUNCATE; la empresa de una decisión no cambia, y la
-- comunicación y el aviso no admiten UPDATE.

create table decisiones_de_sistema (
  id text primary key check (id ~ '^dst_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea in ('belgrano', 'san-martin', 'urquiza')),
  firma_del_contrato date not null,
  toma_de_posesion date not null,
  decision text check (decision in ('mantener_bcyl', 'sistema_alternativo')),
  decidida_el date,
  sistema text check (sistema is null or (btrim(sistema) <> '' and length(sistema) <= 200)),
  fundamento text check (fundamento is null or length(fundamento) <= 4000),
  version integer not null default 1 check (version >= 1),
  registrado_por text not null,
  registrado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  -- PBCG 3.2.11: la transición va de la firma a la TdP.
  constraint tdp_despues_de_la_firma check (toma_de_posesion > firma_del_contrato),
  -- La decisión y su fecha van juntas; se decide en la transición, no antes de la firma.
  constraint decision_con_fecha check (
    (decision is null) = (decidida_el is null) and (decidida_el is null or decidida_el >= firma_del_contrato)
  ),
  -- Contrato 7.7.2: el sistema alternativo se identifica.
  constraint alternativo_con_nombre check (decision is distinct from 'sistema_alternativo' or sistema is not null),
  -- Una decisión por línea y empresa: un cambio es una edición auditada.
  constraint una_decision_por_linea unique (empresa_id, linea)
);

-- El índice por alcance (empresa, línea) es el de `una_decision_por_linea`; este sirve al listado por línea.
create index decisiones_de_sistema_por_linea on decisiones_de_sistema (linea);

create table comunicaciones_de_sistema (
  id text primary key check (id ~ '^cst_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  decision_id text not null references decisiones_de_sistema (id),
  -- Lo que se comunicó: la decisión y el sistema a la fecha de la nota (contrato 5.2.2 inc. 2).
  decision text not null check (decision in ('mantener_bcyl', 'sistema_alternativo')),
  sistema text,
  comunicada_el date not null,
  referencia text not null check (btrim(referencia) <> '' and length(referencia) <= 200),
  -- Constancia en el almacén: la clave y la versión identifican el contenido, la huella lo verifica (REQ-PLA-008).
  clave text not null unique,
  version_archivo text not null,
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  tipo text not null,
  tamano integer not null check (tamano > 0),
  registrada_por text not null,
  registrada_en timestamptz not null default now()
);

create index comunicaciones_de_sistema_por_empresa on comunicaciones_de_sistema (empresa_id);
create index comunicaciones_de_sistema_por_decision on comunicaciones_de_sistema (decision_id, comunicada_el);

create table avisos_de_comunicacion (
  id text primary key check (id ~ '^avt_[0-9a-f-]{36}$'),
  empresa_id text not null check (empresa_id <> ''),
  linea text not null check (linea in ('belgrano', 'san-martin', 'urquiza')),
  decision_id text not null references decisiones_de_sistema (id),
  hito text not null check (hito in ('dia-120', 'toma-de-posesion')),
  umbral_dias integer not null check (umbral_dias > 0),
  vence_el date not null,
  emitido_en timestamptz not null default now(),
  -- Cada aviso una sola vez aunque la tarea corra de nuevo; si cambian las fechas, el hito nuevo vuelve a avisar.
  constraint un_aviso_por_umbral unique (decision_id, hito, umbral_dias, vence_el)
);

create index avisos_de_comunicacion_por_alcance on avisos_de_comunicacion (empresa_id, linea);

create trigger rechazar_borrado before delete on decisiones_de_sistema
  for each row execute function trafico.rechazar_borrado();
create trigger rechazar_truncate before truncate on decisiones_de_sistema
  for each statement execute function trafico.rechazar_borrado();
create trigger empresa_inmutable before update on decisiones_de_sistema
  for each row execute function trafico.empresa_inmutable();

create trigger rechazar_borrado before delete on comunicaciones_de_sistema
  for each row execute function trafico.rechazar_borrado();
create trigger rechazar_truncate before truncate on comunicaciones_de_sistema
  for each statement execute function trafico.rechazar_borrado();
create trigger rechazar_cambio before update on comunicaciones_de_sistema
  for each row execute function trafico.rechazar_cambio();

create trigger rechazar_borrado before delete on avisos_de_comunicacion
  for each row execute function trafico.rechazar_borrado();
create trigger rechazar_truncate before truncate on avisos_de_comunicacion
  for each statement execute function trafico.rechazar_borrado();
create trigger rechazar_cambio before update on avisos_de_comunicacion
  for each row execute function trafico.rechazar_cambio();

-- La aplicación (crm_app, ADR 0011) lee, agrega y edita decisiones; comunicaciones y avisos solo se leen y se agregan.
select plataforma.otorgar_a_app('decisiones_de_sistema', array['select', 'insert', 'update']);
select plataforma.otorgar_a_app('comunicaciones_de_sistema', array['select', 'insert']);
select plataforma.otorgar_a_app('avisos_de_comunicacion', array['select', 'insert']);
