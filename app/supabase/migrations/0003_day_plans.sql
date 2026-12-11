-- Today's plan: one row per production day. data = {
--   present: operators present per shift,
--   lines:   { [line_id]: { shifts, men } }            men = operators per shift on that line
--   qty:     { [product_id]: planned pcs }             only where the planner changed the suggestion
--   short:   { [part_id]: { qty, note } }              stock usable today for parts the supplier did not send
-- }
create table if not exists day_plans (
  prod_date date primary key,
  plan_id uuid references plans on delete set null,
  data jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table day_plans enable row level security;
drop policy if exists "signed-in full access" on day_plans;
create policy "signed-in full access" on day_plans for all to authenticated using (true) with check (true);
grant select, insert, update, delete on day_plans to authenticated, service_role;
