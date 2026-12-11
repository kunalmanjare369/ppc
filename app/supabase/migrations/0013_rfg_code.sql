-- When PPC moves a part from development (RFG…) to mass production (FG…), the same product gets the FG code
-- (its BOM, links, POs, plans and history stay); the old RFG code and the date are kept here.
alter table products add column rfg_code text, add column moved_to_fg_on date;
