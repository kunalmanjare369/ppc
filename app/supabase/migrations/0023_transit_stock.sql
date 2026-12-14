-- In-transit stock on the Monthly FG stock page (SAP MB52 "Stock in Transit"): kind mtr
alter table fg_stock drop constraint fg_stock_kind_check;
alter table fg_stock add constraint fg_stock_kind_check check (kind in ('fg', 'wip', 'disp', 'mfg', 'mwip', 'mwh', 'mtr'));
