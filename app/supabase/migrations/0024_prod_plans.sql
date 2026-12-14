-- Monthly production plan: settings and the PPC head's changes; the numbers are worked out on the page
-- (schedule + safety stock - monthly FG stock, rounded up to the pack size)
create table prod_plans (
  month date primary key,                       -- the month planned (1st of the month)
  working_days int not null,                    -- working days of the month planned
  next_working_days int not null,               -- of the month after (safety stock per day)
  safety_days numeric not null default 10,      -- for all FGs; overrides per FG in changes
  rest_days int,                                -- planning the next month from a ~20th stock: working days left in the stock's month
  changes jsonb not null default '{}',          -- product_id -> { sd?, sched?, fc? } typed by the PPC head
  result jsonb not null default '{}',           -- product_id -> production qty, as saved (for the next month's estimate)
  updated_at timestamptz not null default now()
);
alter table prod_plans enable row level security;
create policy "signed-in full access" on prod_plans for all to authenticated using (true) with check (true);
grant select, insert, update, delete on prod_plans to authenticated, service_role;
