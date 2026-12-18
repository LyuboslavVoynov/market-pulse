-- Run against a disposable local Supabase database with psql -v ON_ERROR_STOP=1.
begin;

insert into auth.users (id, email) values
  ('60382c7e-d464-45b7-a4e4-65049fe78e2f', 'marketpulse-owner@example.test'),
  ('338c7093-e9c2-4451-b025-8b89127b00eb', 'marketpulse-other@example.test');

set local role authenticated;
select set_config('request.jwt.claim.sub', '60382c7e-d464-45b7-a4e4-65049fe78e2f', true);
select public.replace_watchlist('My watchlist', array['SPY', 'QQQ']);
select public.replace_watchlist('My watchlist', array['QQQ', 'SPY', 'QQQ']);
insert into public.alert_rules (user_id, name, indicator, operator, threshold, cooldown_minutes)
  values (auth.uid(), 'High risk', 'risk', 'gte', 60, 60);
do $$
begin
  assert (select count(*) = 1 from public.watchlists), 'Replacement must reuse the list';
  assert (select array_agg(symbol order by position) = array['QQQ', 'SPY'] from public.watchlist_items),
    'Replacement must deduplicate while keeping order';
  assert not has_table_privilege('authenticated', 'public.market_quotes', 'insert'), 'Quotes are write protected';
  assert not has_function_privilege('authenticated', 'public.store_market_quotes(jsonb)', 'execute'),
    'Quote ingestion RPC is service-only';
  assert not has_function_privilege('authenticated', 'public.evaluate_alert_rules(text,double precision,timestamp with time zone,text,jsonb)', 'execute'),
    'Alert evaluation is service-only';
  assert not has_table_privilege('authenticated', 'public.cds_transactions', 'insert'), 'Imports must pass through the service';
  assert not has_table_privilege('authenticated', 'public.market_quotes', 'select'), 'Saved quotes are served through the app';
  assert not has_table_privilege('authenticated', 'public.macro_observations', 'select'), 'Saved FRED observations are served through the app';
  assert not has_function_privilege('authenticated', 'public.latest_market_quotes(text[])', 'execute'), 'Saved quote reads must pass the rights gate';
  assert not has_function_privilege('authenticated', 'public.latest_macro_observations(text,text,date,date,date,integer)', 'execute'),
    'Saved macro reads must pass the rights gate';
end
$$;

reset role;
set local role service_role;

insert into public.cds_transactions
  (user_id, dissemination_id, original_dissemination_id, action, notional_capped, spread_methodology, raw)
  values
    ('60382c7e-d464-45b7-a4e4-65049fe78e2f', 'fixture-1', null, 'NEWT', false, 'unavailable', '{}'),
    ('60382c7e-d464-45b7-a4e4-65049fe78e2f', 'fixture-2', 'fixture-1', 'CORR', false, 'unavailable', '{}');
insert into public.cds_transactions
  (user_id, dissemination_id, original_dissemination_id, action, notional_capped, spread_methodology, raw)
  values ('60382c7e-d464-45b7-a4e4-65049fe78e2f', 'fixture-2', 'fixture-1', 'CORR', false, 'unavailable', '{}')
  on conflict (user_id, dissemination_id) do nothing;

do $$
declare
  quote jsonb := '[{"provider":"fixture","symbol":"SPY","observed_at":"2026-12-17T15:00:00Z","retrieved_at":"2026-12-17T15:15:00Z","price":500,"previous_close":501,"change":-1,"change_percent":-0.2,"freshness":"DELAYED"}]';
  observations jsonb := '[{"observation_date":"2026-12-16","publication_date":"2026-12-17","value":3.2}]';
  vintages jsonb := '[
    {"observation_date":"2026-12-16","publication_date":"2026-12-17","vintage_date":"2026-12-17","value":3.0},
    {"observation_date":"2026-12-15","publication_date":"2026-12-16","vintage_date":"2026-12-16","value":2.8}
  ]';
begin
  assert public.store_market_quotes(quote) = 1, 'First quote insert';
  assert public.store_market_quotes(quote) = 0, 'Quote insert must be idempotent';
  assert (select price = 500 from public.latest_market_quotes(array['SPY'])), 'Stored quote must be readable';
  assert public.store_macro_batch('fixture', 'HY', 'High yield', 'Percent', 'Daily', '2026-12-17T16:00:00Z', observations) = 1;
  assert public.store_macro_batch('fixture', 'HY', 'High yield', 'Percent', 'Daily', '2026-12-17T16:00:00Z', observations) = 0;
  assert (select count(*) = 1 from public.macro_observations where code = 'HY');
  assert public.store_macro_batch('fixture', 'HY', 'High yield', 'Percent', 'Daily', '2026-12-18T16:00:00Z', vintages) = 2;
  assert (select value = 3.2 and units = 'Percent' from public.latest_macro_observations('fixture', 'HY', p_limit => 1)),
    'A later vintage backfill must not replace a saved current observation';
  assert (select value = 3.0 from public.latest_macro_observations('fixture', 'HY', p_as_of => '2026-12-17', p_limit => 1)),
    'As-of reads must use an eligible dated vintage';
  assert (select count(*) = 2 from public.latest_macro_observations('fixture', 'HY', p_limit => 2)),
    'Observation limits apply after revision deduplication';
  assert public.evaluate_alert_rules('risk', 62, '2026-12-17T16:00:00Z', 'risk:2026-12-17', '{}') = 1;
  assert public.evaluate_alert_rules('risk', 62, '2026-12-17T16:00:00Z', 'risk:2026-12-17', '{}') = 0;
  assert public.evaluate_alert_rules('risk', 66, '2026-12-17T16:10:00Z', 'risk:2026-12-18', '{}') = 0;
end
$$;

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub', '338c7093-e9c2-4451-b025-8b89127b00eb', true);
do $$
begin
  assert (select count(*) = 0 from public.watchlists), 'Someone else cannot see private watchlists';
  assert (select count(*) = 0 from public.watchlist_items), 'Someone else cannot see private watchlist contents';
  assert (select count(*) = 0 from public.alert_rules), 'Someone else cannot see private alert rules';
  assert (select count(*) = 0 from public.alerts), 'Someone else cannot see private alerts';
  assert (select count(*) = 0 from public.cds_transactions), 'Someone else cannot see private CDS imports';
  begin
    insert into public.watchlists (user_id, name)
      values ('60382c7e-d464-45b7-a4e4-65049fe78e2f', 'Other');
    raise exception 'RLS allowed a cross-user insert';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

select set_config('request.jwt.claim.sub', '60382c7e-d464-45b7-a4e4-65049fe78e2f', true);
update public.alerts set acknowledged_at = now();
do $$
begin
  assert (select count(*) = 1 from public.alerts where acknowledged_at is not null), 'Owner can acknowledge alerts';
  assert (select count(*) = 2 from public.cds_transactions), 'Owner can read the original and one distinct correction';
  begin
    update public.alerts set title = 'Changed';
    raise exception 'Users can modify alert content';
  exception when insufficient_privilege then
    null;
  end;
end
$$;

reset role;
set local role anon;
do $$
begin
  assert not has_table_privilege('anon', 'public.market_quotes', 'select'), 'Anonymous quote reads are denied';
  assert not has_table_privilege('anon', 'public.watchlists', 'select'), 'Anonymous watchlist reads are denied';
end
$$;

rollback;
