begin;

create table public.instruments (
  provider text not null,
  symbol text not null check (symbol ~ '^[A-Z0-9][A-Z0-9.^/-]{0,19}$'),
  name text,
  asset_class text,
  sector text,
  currency text,
  exchange text,
  metadata jsonb not null default '{}',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (provider, symbol)
);

create table public.market_quotes (
  provider text not null,
  symbol text not null,
  observed_at timestamptz not null,
  retrieved_at timestamptz not null check (retrieved_at >= observed_at),
  price double precision not null check (price > 0 and price < 'Infinity'::float8),
  previous_close double precision not null check (previous_close > 0 and previous_close < 'Infinity'::float8),
  open double precision,
  high double precision,
  low double precision,
  volume double precision check (volume >= 0),
  change double precision not null,
  change_percent double precision not null,
  freshness text not null check (freshness in ('LIVE', 'DELAYED', 'DAILY', 'STALE')),
  primary key (provider, symbol, observed_at),
  foreign key (provider, symbol) references public.instruments(provider, symbol)
);
create index market_quotes_symbol_time on public.market_quotes (symbol, observed_at desc);
create index market_quotes_retention on public.market_quotes (retrieved_at);

create table public.historical_prices (
  provider text not null,
  symbol text not null,
  interval text not null,
  observed_at timestamptz not null,
  retrieved_at timestamptz not null default now(),
  open double precision,
  high double precision,
  low double precision,
  close double precision not null check (close > 0 and close < 'Infinity'::float8),
  adjusted_close double precision check (adjusted_close > 0 and adjusted_close < 'Infinity'::float8),
  volume double precision check (volume >= 0),
  primary key (provider, symbol, interval, observed_at),
  foreign key (provider, symbol) references public.instruments(provider, symbol)
);
create index historical_prices_symbol_time on public.historical_prices (symbol, interval, observed_at desc);

create table public.macro_series (
  provider text not null,
  code text not null,
  name text,
  units text,
  frequency text,
  metadata jsonb not null default '{}',
  primary key (provider, code)
);

create table public.macro_observations (
  provider text not null,
  code text not null,
  observation_date date not null,
  publication_date date,
  vintage_date date,
  value double precision not null check (value > '-Infinity'::float8 and value < 'Infinity'::float8),
  retrieved_at timestamptz not null,
  foreign key (provider, code) references public.macro_series(provider, code),
  unique nulls not distinct (provider, code, observation_date, vintage_date)
);
create index macro_observations_published on public.macro_observations (provider, code, publication_date);

create table public.provider_health (
  provider text primary key,
  state text not null check (state in ('ok', 'partial', 'unconfigured', 'unavailable', 'idle')),
  checked_at timestamptz not null,
  last_success_at timestamptz,
  request_count integer not null default 0 check (request_count >= 0),
  failed_requests integer not null default 0 check (failed_requests >= 0),
  remaining_minute_budget integer check (remaining_minute_budget >= 0)
);

create table public.ingestion_runs (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null check (status in ('running', 'ok', 'partial', 'error')),
  rows_written integer not null default 0 check (rows_written >= 0),
  check (ended_at is null or ended_at >= started_at)
);
create index ingestion_runs_started on public.ingestion_runs (started_at);

create table public.ingestion_errors (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.ingestion_runs(id) on delete cascade,
  error_code text not null,
  occurred_at timestamptz not null default now()
);
create index ingestion_errors_run on public.ingestion_errors (run_id);

alter table public.instruments enable row level security;
alter table public.market_quotes enable row level security;
alter table public.historical_prices enable row level security;
alter table public.macro_series enable row level security;
alter table public.macro_observations enable row level security;
alter table public.provider_health enable row level security;
alter table public.ingestion_runs enable row level security;
alter table public.ingestion_errors enable row level security;

revoke all on table public.instruments, public.market_quotes, public.historical_prices,
  public.macro_series, public.macro_observations, public.provider_health,
  public.ingestion_runs, public.ingestion_errors from public, anon, authenticated;
grant select on table public.instruments, public.market_quotes, public.historical_prices,
  public.macro_series, public.macro_observations, public.provider_health to authenticated;
grant select, insert, update, delete on table public.instruments, public.market_quotes,
  public.historical_prices, public.macro_series, public.macro_observations, public.provider_health,
  public.ingestion_runs, public.ingestion_errors to service_role;
grant usage on sequence public.ingestion_errors_id_seq to service_role;

create policy "Authenticated reads instruments" on public.instruments for select to authenticated using (true);
create policy "Authenticated reads quotes" on public.market_quotes for select to authenticated using (true);
create policy "Authenticated reads prices" on public.historical_prices for select to authenticated using (true);
create policy "Authenticated reads series metadata" on public.macro_series for select to authenticated using (true);
create policy "Authenticated reads observations" on public.macro_observations for select to authenticated using (true);
create policy "Authenticated reads provider health" on public.provider_health for select to authenticated using (true);

create function public.latest_market_quotes(p_symbols text[])
returns setof public.market_quotes
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct on (symbol) q.*
  from public.market_quotes q
  where symbol = any(p_symbols)
  order by symbol, observed_at desc, retrieved_at desc, provider;
$$;
revoke all on function public.latest_market_quotes(text[]) from public, anon;
grant execute on function public.latest_market_quotes(text[]) to authenticated, service_role;

create function public.store_market_quotes(quotes jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  written integer;
begin
  insert into public.instruments (provider, symbol)
    select distinct document ->> 'provider', document ->> 'symbol'
    from jsonb_array_elements(quotes) as document
    on conflict (provider, symbol) do nothing;

  insert into public.market_quotes as current_quote (
    provider, symbol, observed_at, retrieved_at, price, previous_close,
    open, high, low, change, change_percent, freshness
  )
    select provider, symbol, observed_at, retrieved_at, price, previous_close,
      open, high, low, change, change_percent, freshness
    from jsonb_to_recordset(quotes) as quote(
      provider text, symbol text, observed_at timestamptz, retrieved_at timestamptz, price double precision,
      previous_close double precision, open double precision, high double precision, low double precision,
      change double precision, change_percent double precision, freshness text
    )
    on conflict (provider, symbol, observed_at) do update set
      retrieved_at = excluded.retrieved_at, price = excluded.price,
      previous_close = excluded.previous_close, open = excluded.open, high = excluded.high,
      low = excluded.low, change = excluded.change, change_percent = excluded.change_percent,
      freshness = excluded.freshness
    where current_quote.retrieved_at < excluded.retrieved_at;
  get diagnostics written = row_count;
  return written;
end;
$$;
revoke all on function public.store_market_quotes(jsonb) from public, anon, authenticated;
grant execute on function public.store_market_quotes(jsonb) to service_role;

create function public.store_macro_batch(
  p_provider text, p_code text, p_name text, p_units text, p_frequency text,
  p_retrieved_at timestamptz, observations jsonb
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  written integer;
begin
  insert into public.macro_series (provider, code, name, units, frequency)
    values (p_provider, p_code, p_name, p_units, p_frequency)
    on conflict (provider, code) do update set
      name = coalesce(excluded.name, macro_series.name),
      units = coalesce(excluded.units, macro_series.units),
      frequency = coalesce(excluded.frequency, macro_series.frequency);

  insert into public.macro_observations as current_observation (
    provider, code, observation_date, publication_date, vintage_date, value, retrieved_at
  )
    select p_provider, p_code, observation_date, publication_date, vintage_date, value, p_retrieved_at
    from jsonb_to_recordset(observations) as observation(
      observation_date date, publication_date date, vintage_date date, value double precision
    )
    on conflict (provider, code, observation_date, vintage_date) do update set
      publication_date = coalesce(excluded.publication_date, current_observation.publication_date),
      value = excluded.value, retrieved_at = excluded.retrieved_at
    where current_observation.retrieved_at < excluded.retrieved_at;
  get diagnostics written = row_count;
  return written;
end;
$$;
revoke all on function public.store_macro_batch(text, text, text, text, text, timestamptz, jsonb)
  from public, anon, authenticated;
grant execute on function public.store_macro_batch(text, text, text, text, text, timestamptz, jsonb)
  to service_role;

create function public.record_provider_health(
  p_provider text, p_state text, p_checked_at timestamptz, p_last_success_at timestamptz,
  p_request_count integer, p_failed_requests integer, p_remaining_minute_budget integer
)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.provider_health as current_health (
    provider, state, checked_at, last_success_at, request_count, failed_requests, remaining_minute_budget
  )
    values (p_provider, p_state, p_checked_at, p_last_success_at, p_request_count, p_failed_requests, p_remaining_minute_budget)
    on conflict (provider) do update set
      state = excluded.state,
      checked_at = excluded.checked_at,
      last_success_at = greatest(current_health.last_success_at, excluded.last_success_at),
      request_count = excluded.request_count,
      failed_requests = excluded.failed_requests,
      remaining_minute_budget = excluded.remaining_minute_budget
    where current_health.checked_at <= excluded.checked_at;
$$;
revoke all on function public.record_provider_health(text, text, timestamptz, timestamptz, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.record_provider_health(text, text, timestamptz, timestamptz, integer, integer, integer)
  to service_role;

create function public.prune_marketpulse_data()
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.market_quotes where retrieved_at < now() - interval '180 days';
  delete from public.ingestion_runs where started_at < now() - interval '30 days';
$$;
revoke all on function public.prune_marketpulse_data() from public, anon, authenticated;
grant execute on function public.prune_marketpulse_data() to service_role;

commit;
