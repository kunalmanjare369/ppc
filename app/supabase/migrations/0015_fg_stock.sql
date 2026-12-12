-- FG stock (finished, ready) and WIP (in production, from the assembly manager): latest qty per FG.
create table fg_stock (
  product_id uuid not null references products on delete cascade,
  kind text not null check (kind in ('fg', 'wip')),
  qty numeric not null default 0,
  as_on date not null,
  updated_at timestamptz not null default now(),
  primary key (product_id, kind)
);
alter table fg_stock enable row level security;
create policy "signed-in full access" on fg_stock for all to authenticated using (true) with check (true);
grant select, insert, update, delete on fg_stock to authenticated, service_role;
