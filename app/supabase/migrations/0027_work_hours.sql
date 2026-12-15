-- Net minutes per shift = work hours x 60 x efficiency % (7 h x 60 x 90% = 378). The two inputs are edited; shift_minutes always follows them.
alter table lines add column work_hours numeric not null default 7 check (work_hours > 0 and work_hours <= 12);
alter table lines add column efficiency_pct numeric not null default 90 check (efficiency_pct > 0 and efficiency_pct <= 100);
update lines set efficiency_pct = round(shift_minutes / (work_hours * 60) * 100, 4) where shift_minutes <> 378 and shift_minutes between 1 and 420;
create function set_shift_minutes() returns trigger language plpgsql as $$
begin
  new.shift_minutes := round(new.work_hours * 60 * new.efficiency_pct / 100, 4);
  return new;
end $$;
create trigger lines_shift_minutes before insert or update on lines for each row execute function set_shift_minutes();
