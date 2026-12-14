-- Remarks on material codes from a stock file that are not in our system (e.g. FG-ADT-6153370-LH, ours is RFG-…).
create table stock_remarks (
  code text primary key,
  remark text not null,
  updated_at timestamptz not null default now()
);
alter table stock_remarks enable row level security;
create policy "signed-in full access" on stock_remarks for all to authenticated using (true) with check (true);
grant select, insert, update, delete on stock_remarks to authenticated, service_role;
