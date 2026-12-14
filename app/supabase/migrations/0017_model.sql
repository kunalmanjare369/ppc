-- Vehicle / project model (Sierra, Harrier, Q501 ...) of a customer part and of our FG: R&D page filter.
alter table customer_parts add column model text;
alter table products add column model text;
