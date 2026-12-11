-- Customer requirements: who orders, where it is delivered, their part no = our FG,
-- and every schedule mail / file uploaded (kept as history; the latest one wins).

create table customers (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,                       -- who gives the PO and pays (e.g. Mahindra)
  mail_domains text,                               -- "tmseating.com, lear.com": recognises their mails
  notes text,
  created_at timestamptz not null default now()
);

create table customer_locations (                  -- one customer, many plants / warehouses
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers on delete cascade,
  city text not null,                              -- Pune, Chennai, Sanand ...
  state text,
  plant text,                                      -- sub-location: "Chakan Plant", "Bhiwadi WH"
  ship_to text,                                    -- company the goods go to, if not the customer (Mahindra pays, ship to Lear)
  address text,
  gstin text,
  created_at timestamptz not null default now()
);

create table customer_parts (                      -- their part no = our FG (product null = new part, R&D to create)
  customer_id uuid not null references customers on delete cascade,
  customer_part_no text not null,
  product_id uuid references products on delete set null,
  description text,
  primary key (customer_id, customer_part_no)
);

create table schedules (                           -- one uploaded mail / file
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers on delete cascade,
  received_on date not null default current_date,
  subject text,
  created_at timestamptz not null default now()
);

create table schedule_lines (
  schedule_id uuid not null references schedules on delete cascade,
  location_id uuid not null references customer_locations on delete cascade,
  customer_part_no text not null,
  description text,
  month date not null,                             -- first of month
  qty numeric not null default 0,
  firm boolean not null default false,             -- first month of the schedule = confirmed
  cutoff boolean not null default false,           -- "Cutoff" written in the mail
  primary key (schedule_id, location_id, customer_part_no, month)
);
create index on schedule_lines (location_id, month);

do $$
declare t text;
begin
  foreach t in array array['customers','customer_locations','customer_parts','schedules','schedule_lines'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "signed-in full access" on %I for all to authenticated using (true) with check (true)', t);
    execute format('grant select, insert, update, delete on %I to authenticated, service_role', t);
  end loop;
end $$;
