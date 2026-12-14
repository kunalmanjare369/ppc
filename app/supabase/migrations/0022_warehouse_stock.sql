-- Warehouse stock (Excel from the warehouse people) on the Monthly FG stock page: kind mwh
alter table fg_stock drop constraint fg_stock_kind_check;
alter table fg_stock add constraint fg_stock_kind_check check (kind in ('fg', 'wip', 'disp', 'mfg', 'mwip', 'mwh'));
