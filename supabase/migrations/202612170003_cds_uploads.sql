begin;

create table public.cds_transactions (
  user_id uuid not null references auth.users(id) on delete cascade,
  dissemination_id text not null check (length(dissemination_id) between 1 and 128),
  original_dissemination_id text,
  action text not null check (length(action) between 1 and 64),
  event_type text,
  execution_at timestamptz,
  event_at timestamptz,
  disseminated_at timestamptz,
  effective_date date,
  maturity_date date,
  reference_entity text,
  reference_id text,
  reference_id_source text,
  product_id text,
  product_label text,
  currency text,
  notional numeric,
  notional_capped boolean not null,
  reported_price numeric,
  price_notation text,
  fixed_coupon numeric,
  upfront_payment numeric,
  cleared text,
  seniority text,
  restructuring text,
  spread_bps numeric,
  spread_methodology text not null check (spread_methodology in ('explicit market spread', 'unavailable')),
  raw jsonb not null check (jsonb_typeof(raw) = 'object'),
  imported_at timestamptz not null default now(),
  primary key (user_id, dissemination_id),
  check ((spread_bps is null) = (spread_methodology = 'unavailable'))
);

create index cds_transactions_user_time on public.cds_transactions (user_id, event_at desc nulls last, dissemination_id);
create index cds_transactions_original on public.cds_transactions (user_id, original_dissemination_id)
  where original_dissemination_id is not null;

alter table public.cds_transactions enable row level security;
revoke all on table public.cds_transactions from public, anon, authenticated;
grant select, insert on table public.cds_transactions to authenticated;
grant select, insert, update, delete on table public.cds_transactions to service_role;
create policy cds_read_owner on public.cds_transactions for select to authenticated
  using (user_id = (select auth.uid()));
create policy cds_import_owner on public.cds_transactions for insert to authenticated
  with check (user_id = (select auth.uid()));

commit;
