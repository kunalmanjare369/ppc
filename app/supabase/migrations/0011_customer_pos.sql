-- Customer purchase orders per customer part: every PO PDF is kept (proto → development → mass production),
-- the newest one is the current PO no. and basic price.
create table customer_pos (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers on delete cascade,
  customer_part_no text not null,
  po_no text not null,
  po_date date,
  rate numeric,
  currency text not null default 'INR',
  stage text not null default 'mass', -- proto | dev | mass
  file_path text,
  file_name text,
  created_at timestamptz not null default now()
);
create index customer_pos_part on customer_pos (customer_id, customer_part_no, created_at desc);
alter table customer_pos enable row level security;
create policy "signed-in full access" on customer_pos for all to authenticated using (true) with check (true);
grant select, insert, update, delete on customer_pos to authenticated, service_role;

-- the PDFs themselves (private: opened through the app)
insert into storage.buckets (id, name, public) values ('po-files', 'po-files', false) on conflict (id) do nothing;
create policy "signed-in po files" on storage.objects for all to authenticated using (bucket_id = 'po-files') with check (bucket_id = 'po-files');
