-- Customer's own part number per FG (e.g. TM "E2TV-19089" for our FG-TM-E2TV19089).
-- Learned the first time a pasted schedule is confirmed; used to match every later schedule.
alter table products add column if not exists customer_part_no text;
create index if not exists products_customer_part_no on products (upper(customer_part_no));
