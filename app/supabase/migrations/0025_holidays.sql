-- Holidays (besides Sundays): working days of a month = days - Sundays - holidays. Editable on the Production planning page.
create table holidays (
  day date primary key,
  name text not null
);
alter table holidays enable row level security;
create policy "signed-in full access" on holidays for all to authenticated using (true) with check (true);
grant select, insert, update, delete on holidays to authenticated, service_role;
-- fixed-date ones only; festivals that follow the moon (Holi, Eid, Mahashivratri, Diwali ...) are added from the company list
insert into holidays (day, name) values
  ('2026-12-25', 'Christmas'),
  ('2027-01-26', 'Republic Day'),
  ('2027-03-26', 'Good Friday'),
  ('2027-04-07', 'Gudi Padwa'),
  ('2027-05-01', 'Maharashtra Day'),
  ('2027-08-15', 'Independence Day'),
  ('2027-10-02', 'Gandhi Jayanti');
