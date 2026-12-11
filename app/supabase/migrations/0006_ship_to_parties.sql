-- Dispatch-to companies (consignees): a location can ship to several companies, each with its own address.
-- Bill to = the customer; ship to = one of these (or the location itself when none is chosen).
create table ship_to_parties (
  id uuid primary key default gen_random_uuid(),
  location_id uuid not null references customer_locations on delete cascade,
  company text not null,
  address text,
  gstin text,
  created_at timestamptz not null default now()
);
alter table ship_to_parties enable row level security;
create policy "signed-in full access" on ship_to_parties for all to authenticated using (true) with check (true);
grant select, insert, update, delete on ship_to_parties to authenticated, service_role;

-- the names typed so far ("Lear; IASC") become rows, then the text column goes
insert into ship_to_parties (location_id, company)
select l.id, trim(x) from customer_locations l, unnest(string_to_array(l.ship_to, ';')) x
where coalesce(l.ship_to, '') <> '' and trim(x) <> '';
alter table customer_locations drop column ship_to;

alter table schedule_lines add column ship_to_id uuid references ship_to_parties on delete set null;
