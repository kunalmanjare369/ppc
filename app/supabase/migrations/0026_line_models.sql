-- Capacity utilization: which model runs on which assembly line.
-- A model can be on more than one line: 100% on both = it passes through both (VECV / HVAC also load SVL); 60 / 40 = the quantity is split.
create table line_models (
  product_id uuid not null references products(id) on delete cascade,
  line_id uuid not null references lines(id) on delete cascade,
  share_pct numeric not null default 100 check (share_pct > 0 and share_pct <= 100),
  cycle_time_sec numeric check (cycle_time_sec > 0),  -- of this model; null = the line's
  primary key (product_id, line_id)
);
alter table line_models enable row level security;
create policy "signed-in full access" on line_models for all to authenticated using (true) with check (true);
grant select, insert, update, delete on line_models to authenticated, service_role;

alter table lines add column max_shifts numeric not null default 3 check (max_shifts > 0 and max_shifts <= 3);  -- shifts the line can run per day
alter table lines add column fixed_shifts numeric;  -- runs at least this many shifts a day whatever the plan (Pad Printing has no FG of its own)
update lines set fixed_shifts = 1 where name = 'Pad Printing';

insert into line_models (product_id, line_id) select id, line_id from products where line_id is not null;
-- as in the planner's workbook (Shift Calculation, row SVL): VECV and HVAC models also load the SVL line
insert into line_models (product_id, line_id)
  select p.id, s.id from products p join lines l on l.id = p.line_id join lines s on s.name = 'SVL'
  where l.name in ('VECV', 'HVAC') on conflict do nothing;

-- products.line_id (main line, used by Plans S&OP) and line_models stay in step, whichever is edited
create function sync_main_line() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.line_id is not distinct from old.line_id then return null; end if;
    delete from line_models where product_id = new.id and line_id = old.line_id;
  end if;
  if new.line_id is not null then
    insert into line_models (product_id, line_id) values (new.id, new.line_id) on conflict do nothing;
  end if;
  return null;
end $$;
create trigger products_main_line after insert or update of line_id on products for each row execute function sync_main_line();

create function sync_line_models() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    update products set line_id = new.line_id where id = new.product_id and line_id is null;
  else
    update products set line_id = (select line_id from line_models where product_id = old.product_id limit 1)
      where id = old.product_id and line_id = old.line_id;
  end if;
  return null;
end $$;
create trigger line_models_main_line after insert or delete on line_models for each row execute function sync_line_models();
