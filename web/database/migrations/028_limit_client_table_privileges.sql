-- Older Supabase defaults included table administration rights for browser roles.
-- Keep application reads, writes, RPCs, service grants and row policies intact.
REVOKE TRUNCATE, TRIGGER, REFERENCES ON TABLE
  public.account_export_jobs,
  public.artifacts,
  public.billing_receipts,
  public.cases,
  public.passes,
  public.reports,
  public.saved_jobs,
  public.user_profiles,
  public.user_usage
FROM anon, authenticated;
