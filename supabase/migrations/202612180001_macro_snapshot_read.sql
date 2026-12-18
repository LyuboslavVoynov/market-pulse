create function public.latest_macro_observations(
  p_provider text, p_code text, p_start date default null, p_end date default null,
  p_as_of date default null, p_limit integer default 252
)
returns table (
  observation_date date, publication_date date, vintage_date date, value double precision,
  retrieved_at timestamptz, units text, frequency text
)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct on (observation.observation_date)
    observation.observation_date, observation.publication_date, observation.vintage_date,
    observation.value, observation.retrieved_at, series.units, series.frequency
  from public.macro_observations as observation
  join public.macro_series as series using (provider, code)
  where observation.provider = p_provider and observation.code = p_code
    and (p_start is null or observation.observation_date >= p_start)
    and (p_end is null or observation.observation_date <= p_end)
    and (
      p_as_of is null or (
        observation.observation_date <= p_as_of
        and observation.publication_date <= p_as_of and observation.vintage_date <= p_as_of
      )
    )
  order by observation.observation_date desc,
    (p_as_of is null and observation.vintage_date is null) desc,
    observation.vintage_date desc nulls last, observation.retrieved_at desc
  limit greatest(1, least(coalesce(p_limit, 252), 1000));
$$;

revoke all on function public.latest_macro_observations(text, text, date, date, date, integer) from public, anon;
grant execute on function public.latest_macro_observations(text, text, date, date, date, integer) to authenticated, service_role;
