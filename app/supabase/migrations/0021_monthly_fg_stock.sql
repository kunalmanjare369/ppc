-- Monthly FG stock (opening stock for the customer requirement calculation, uploaded ~1st and ~20th): kinds mfg / mwip, apart from the daily fg / wip
alter table fg_stock drop constraint fg_stock_kind_check;
alter table fg_stock add constraint fg_stock_kind_check check (kind in ('fg', 'wip', 'disp', 'mfg', 'mwip'));
