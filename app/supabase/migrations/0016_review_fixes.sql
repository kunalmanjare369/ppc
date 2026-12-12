-- PPC review fixes.
-- 1. Current month: what was already dispatched this month (balance to dispatch = schedule - dispatched).
alter table plan_products add column dispatched numeric not null default 0;
alter table fg_stock drop constraint fg_stock_kind_check;
alter table fg_stock add constraint fg_stock_kind_check check (kind in ('fg', 'wip', 'disp'));

-- 8. Pack / batch size: production plan rounded up to it.
alter table products add column pack_size numeric not null default 1;

-- 6. BOM revisions: a snapshot each time an FG's BOM really changes (Rev 0, 1, 2 ...).
create table bom_revisions (
  product_id uuid not null references products on delete cascade,
  rev int not null,
  lines jsonb not null, -- { part_id: qty }
  created_at timestamptz not null default now(),
  primary key (product_id, rev)
);
alter table bom_revisions enable row level security;
create policy "signed-in full access" on bom_revisions for all to authenticated using (true) with check (true);
grant select, insert, update, delete on bom_revisions to authenticated, service_role;

-- called after every BOM write: adds a revision only when the BOM differs from the last one (an empty BOM is not a revision)
create function snap_bom(ids uuid[]) returns void language sql as $$
  insert into bom_revisions (product_id, rev, lines)
  select c.product_id, coalesce(l.rev, -1) + 1, c.lines
  from (select p as product_id, coalesce((select jsonb_object_agg(part_id, qty) from bom where product_id = p), '{}'::jsonb) as lines
        from unnest(ids) p where exists (select 1 from products where id = p)) c
  left join lateral (select rev, lines from bom_revisions r where r.product_id = c.product_id order by rev desc limit 1) l on true
  where l.lines is distinct from c.lines and (c.lines <> '{}'::jsonb or l.rev is not null);
$$;
grant execute on function snap_bom(uuid[]) to authenticated, service_role;

-- today's BOMs are Rev 0
select snap_bom(array(select id from products));
