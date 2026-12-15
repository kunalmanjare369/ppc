-- Plan vs actual per day, line and model: the plan typed for that day and the countermeasure when the plan was not followed
create table day_checks (
  prod_date date not null,
  line_id uuid not null references lines(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  plan_qty numeric check (plan_qty >= 0),  -- null = month's production plan / working days
  reason text,                             -- why the plan was not followed
  action text,                             -- countermeasure
  primary key (prod_date, line_id, product_id)
);
alter table day_checks enable row level security;
create policy "signed-in full access" on day_checks for all to authenticated using (true) with check (true);
grant select, insert, update, delete on day_checks to authenticated, service_role;

-- how far production may be from the plan: 3,800 planned, 4,000 made (+5.3%) is accepted, 3,500 (-7.9%) is not
alter table lines add column under_pct numeric not null default 5 check (under_pct >= 0 and under_pct <= 100);
alter table lines add column over_pct numeric not null default 10 check (over_pct >= 0 and over_pct <= 100);
