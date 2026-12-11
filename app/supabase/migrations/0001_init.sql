-- PPC Management: schema
-- One planner, many plan revisions (e.g. "Dec-26 Rev00"). Calculations are not
-- stored: the app recomputes the MPS / capacity / MRP from these inputs.

-- ---------- Masters ----------
create table lines (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  per_shift_capacity numeric not null default 0,   -- pcs per shift ("Per Shift Line Capacity")
  man_per_shift numeric not null default 0,        -- "Manpower Std."
  cycle_time_sec numeric,
  shift_minutes numeric not null default 378,      -- net productive minutes per shift
  sort int not null default 0
);

create table products (                            -- finished goods (FG)
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  customer text,
  line_id uuid references lines on delete set null,
  safety_days numeric not null default 10,
  active boolean not null default true,
  sort int not null default 0
);

create table parts (                               -- child parts / raw material
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  supplier text,
  unit_rate numeric not null default 0,
  pack_std numeric not null default 1,
  safety_days_first numeric not null default 15,   -- current month
  safety_days numeric not null default 6,          -- following months
  source text default 'Local',                     -- Local / Import
  lead_time_days int not null default 0,
  uom text not null default 'Nos'
);

create table bom (
  product_id uuid not null references products on delete cascade,
  part_id uuid not null references parts on delete cascade,
  qty numeric not null check (qty > 0),
  primary key (product_id, part_id)
);

-- ---------- Plan revisions ----------
create table plans (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  start_month date not null,                       -- first of month
  working_days int[] not null,                     -- one per month; length = horizon
  stock_date date,                                 -- "Opening stock as on"
  available_manpower numeric not null default 0,
  absenteeism_men numeric not null default 0,
  status text not null default 'draft' check (status in ('draft', 'released', 'archived')),
  notes text,
  created_at timestamptz not null default now()
);

create table plan_products (                       -- sales plan + FG stock
  plan_id uuid not null references plans on delete cascade,
  product_id uuid not null references products on delete cascade,
  sales numeric[] not null,
  safety_days numeric not null default 10,
  fg_stock numeric not null default 0,
  wip numeric not null default 0,
  line_stock numeric not null default 0,
  primary key (plan_id, product_id)
);

create table plan_lines (                          -- planned shifts (null = auto)
  plan_id uuid not null references plans on delete cascade,
  line_id uuid not null references lines on delete cascade,
  shifts numeric[] not null,
  primary key (plan_id, line_id)
);

create table plan_parts (                          -- child part stock + MRP inputs
  plan_id uuid not null references plans on delete cascade,
  part_id uuid not null references parts on delete cascade,
  store numeric not null default 0,
  quality numeric not null default 0,
  npd numeric not null default 0,
  rw numeric not null default 0,
  line_stock numeric not null default 0,
  grn_pending numeric not null default 0,
  balance_mrp numeric not null default 0,          -- open PO / last MRP not yet received
  git numeric not null default 0,                  -- goods in transit
  balance_prod numeric not null default 0,         -- still to be consumed by current month's balance production
  additional_purchase numeric not null default 0,
  tentative numeric[] not null default '{}',       -- MRP last sent to supplier, for the diff
  safety_days_first numeric,
  safety_days numeric,
  primary key (plan_id, part_id)
);

-- ---------- Execution ----------
create table daily_production (
  id uuid primary key default gen_random_uuid(),
  prod_date date not null,
  shift text not null default 'A',
  line_id uuid references lines on delete set null,
  product_id uuid not null references products on delete cascade,
  actual_qty numeric not null default 0,
  rejected_qty numeric not null default 0,
  downtime_min numeric not null default 0,
  reason text,
  created_at timestamptz not null default now()
);
create index on daily_production (prod_date);

-- ---------- Security: only signed-in users ----------
do $$
declare t text;
begin
  foreach t in array array['lines','products','parts','bom','plans','plan_products','plan_lines','plan_parts','daily_production'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "signed-in full access" on %I for all to authenticated using (true) with check (true)', t);
  end loop;
end $$;

-- Newer Supabase projects do not grant API roles access to SQL-created tables.
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
