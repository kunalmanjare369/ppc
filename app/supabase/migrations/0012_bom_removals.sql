-- Child parts removed from an EBOM before saving, with the reason (kept as a record).
create table bom_removals (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products on delete cascade,
  part_code text not null,
  part_name text,
  qty numeric,
  reason text not null,
  ebom_ref text,
  removed_on date not null default current_date,
  created_at timestamptz not null default now()
);
alter table bom_removals enable row level security;
create policy "signed-in full access" on bom_removals for all to authenticated using (true) with check (true);
grant select, insert, update, delete on bom_removals to authenticated, service_role;
