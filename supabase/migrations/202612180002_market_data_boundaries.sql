-- The application checks provider retention rights before serving saved data.
-- Only the service role reads those tables and their convenience functions.
revoke select on table public.market_quotes, public.historical_prices,
  public.macro_series, public.macro_observations from authenticated;
revoke execute on function public.latest_market_quotes(text[]) from authenticated;
revoke execute on function public.latest_macro_observations(text, text, date, date, date, integer) from authenticated;

-- All new records pass through the authenticated CSV parser before service insertion.
-- Authenticated users retain owner-scoped reads of their imported records.
revoke insert on table public.cds_transactions from authenticated;
drop policy cds_import_owner on public.cds_transactions;
