-- Daily per-account cap for Ask the Grimoire. The workspace-chat edge function calls
-- claim_chat_turn with the signed-in user's token before calling OpenAI.
create table if not exists public.chat_usage (
  owner_id uuid not null references auth.users(id) on delete cascade,
  usage_date date not null default (now() at time zone 'utc')::date,
  turns integer not null default 0 check (turns >= 0),
  primary key (owner_id, usage_date)
);
alter table public.chat_usage enable row level security;
revoke all on public.chat_usage from anon, authenticated;
grant select on public.chat_usage to authenticated;
drop policy if exists "Owners read their chat usage" on public.chat_usage;
create policy "Owners read their chat usage" on public.chat_usage for select to authenticated
using (owner_id = (select auth.uid()));

create or replace function public.claim_chat_turn(daily_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  claimed integer;
begin
  if auth.uid() is null or daily_limit is null or daily_limit < 1 then
    return false;
  end if;
  insert into public.chat_usage as usage (owner_id, usage_date, turns)
  values (auth.uid(), (now() at time zone 'utc')::date, 1)
  on conflict (owner_id, usage_date)
  do update set turns = usage.turns + 1
  where usage.turns < daily_limit
  returning turns into claimed;
  return claimed is not null;
end;
$$;
revoke all on function public.claim_chat_turn(integer) from public, anon;
grant execute on function public.claim_chat_turn(integer) to authenticated;
