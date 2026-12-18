-- The catalog page saves master_items.metadata (AI preview, supplier links, new supplier
-- products) and deletes catalog items, but earlier migrations only granted the five
-- editor columns and no DELETE. Row-level security still limits every write to catalog admins.
-- Safe to re-run: grants are idempotent and the policy is replaced.
grant insert (metadata), update (metadata) on public.master_items to authenticated;
grant delete on public.master_items to authenticated;
drop policy if exists "Catalog admins delete items" on public.master_items;
create policy "Catalog admins delete items" on public.master_items for delete to authenticated
using ((select auth.jwt()->'app_metadata'->>'catalog_admin') = 'true');
