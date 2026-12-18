begin;

create table public.watchlists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name),
  unique (id, user_id)
);

create table public.watchlist_items (
  watchlist_id uuid not null,
  user_id uuid not null,
  symbol text not null check (symbol ~ '^[A-Z0-9][A-Z0-9.^/-]{0,19}$'),
  position smallint not null check (position between 1 and 50),
  primary key (watchlist_id, symbol),
  unique (watchlist_id, position),
  foreign key (watchlist_id, user_id) references public.watchlists(id, user_id) on delete cascade
);

create table public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'dark' check (theme in ('dark', 'light', 'system')),
  settings jsonb not null default '{}' check (jsonb_typeof(settings) = 'object'),
  updated_at timestamptz not null default now()
);

create table public.alert_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 120),
  indicator text not null check (indicator ~ '^[A-Za-z0-9:_./-]{1,50}$'),
  operator text not null check (operator in ('gt', 'gte', 'lt', 'lte')),
  threshold double precision not null check (threshold > '-Infinity'::float8 and threshold < 'Infinity'::float8),
  severity text not null default 'warning' check (severity in ('info', 'warning', 'critical')),
  cooldown_minutes integer not null default 60 check (cooldown_minutes between 0 and 10080),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);
create index alert_rules_owner on public.alert_rules (user_id, created_at desc);
create index alert_rules_indicator on public.alert_rules (indicator) where enabled;

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  rule_id uuid not null,
  severity text not null check (severity in ('info', 'warning', 'critical')),
  title text not null,
  message text not null,
  triggered_at timestamptz not null default now(),
  observed_at timestamptz not null,
  observation_key text not null check (length(observation_key) between 1 and 200),
  source_data jsonb not null default '{}',
  acknowledged_at timestamptz,
  foreign key (rule_id, user_id) references public.alert_rules(id, user_id) on delete cascade,
  unique (rule_id, observation_key)
);
create index alerts_owner_time on public.alerts (user_id, triggered_at desc);
create index alerts_rule_time on public.alerts (rule_id, triggered_at desc);

alter table public.watchlists enable row level security;
alter table public.watchlist_items enable row level security;
alter table public.user_preferences enable row level security;
alter table public.alert_rules enable row level security;
alter table public.alerts enable row level security;

revoke all on table public.watchlists, public.watchlist_items, public.user_preferences, public.alert_rules, public.alerts
  from public, anon, authenticated;
grant select, insert, update, delete on table public.watchlists, public.watchlist_items, public.user_preferences,
  public.alert_rules to authenticated;
grant select on table public.alerts to authenticated;
grant update (acknowledged_at) on public.alerts to authenticated;
grant select, insert, update, delete on table public.watchlists, public.watchlist_items, public.user_preferences,
  public.alert_rules, public.alerts to service_role;

create policy watchlists_owner on public.watchlists for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy watchlist_items_owner on public.watchlist_items for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy preferences_owner on public.user_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy rules_owner on public.alert_rules for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy alerts_owner_read on public.alerts for select to authenticated
  using (user_id = (select auth.uid()));
create policy alerts_owner_acknowledge on public.alerts for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create function public.replace_watchlist(p_name text, p_symbols text[])
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner uuid := auth.uid();
  list_id uuid;
begin
  if owner is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_name is null or length(trim(p_name)) not between 1 and 60
     or p_symbols is null or cardinality(p_symbols) not between 1 and 50
     or exists (
       select from unnest(p_symbols) as items(symbol)
       where symbol is null or symbol !~ '^[A-Z0-9][A-Z0-9.^/-]{0,19}$'
     ) then
    raise exception 'Invalid watchlist' using errcode = '22023';
  end if;

  insert into public.watchlists (user_id, name) values (owner, trim(p_name))
    on conflict (user_id, name) do update set updated_at = now()
    returning id into list_id;

  delete from public.watchlist_items where watchlist_id = list_id;
  insert into public.watchlist_items (watchlist_id, user_id, symbol, position)
    select list_id, owner, symbol, min(position)
    from unnest(p_symbols) with ordinality as items(symbol, position)
    group by symbol;

  return list_id;
end;
$$;
revoke all on function public.replace_watchlist(text, text[]) from public, anon;
grant execute on function public.replace_watchlist(text, text[]) to authenticated;

create function public.evaluate_alert_rules(
  p_indicator text, p_value double precision, p_observed_at timestamptz,
  p_observation_key text, p_source_data jsonb
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  rule public.alert_rules%rowtype;
  written integer := 0;
  inserted integer;
  evaluated_at timestamptz := statement_timestamp();
begin
  if p_value is null or p_value in ('NaN'::float8, 'Infinity'::float8, '-Infinity'::float8) then
    return 0;
  end if;

  for rule in
    select * from public.alert_rules r
    where r.enabled and r.indicator = p_indicator and case r.operator
      when 'gt' then p_value > r.threshold when 'gte' then p_value >= r.threshold
      when 'lt' then p_value < r.threshold when 'lte' then p_value <= r.threshold
      else false
    end
    order by r.id
    for update
  loop
    if not exists (
      select 1 from public.alerts a
      where a.rule_id = rule.id
        and a.triggered_at > evaluated_at - make_interval(mins => rule.cooldown_minutes)
    ) then
      insert into public.alerts (user_id, rule_id, severity, title, message, observed_at, observation_key, source_data, triggered_at)
        values (rule.user_id, rule.id, rule.severity, rule.name,
          format('%s reported %s against a threshold of %s.', p_indicator, p_value, rule.threshold),
          p_observed_at, p_observation_key, p_source_data, evaluated_at)
        on conflict (rule_id, observation_key) do nothing;
      get diagnostics inserted = row_count;
      written := written + inserted;
    end if;
  end loop;

  return written;
end;
$$;
revoke all on function public.evaluate_alert_rules(text, double precision, timestamptz, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.evaluate_alert_rules(text, double precision, timestamptz, text, jsonb)
  to service_role;

commit;
