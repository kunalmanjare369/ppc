-- 6-month shift plan: one number of shifts / day per line for all 6 months (people are taken on a 6-month contract)
alter table lines add column now_shifts numeric check (now_shifts >= 0 and now_shifts <= 3);    -- what the line runs today
alter table lines add column plan_shifts numeric check (plan_shifts >= 0 and plan_shifts <= 3); -- typed by the planner; null = the calculated one
-- start from the first month of the newest S&OP plan
update lines l set now_shifts = least(3, (pl.shifts)[1])
  from plan_lines pl where pl.line_id = l.id and pl.plan_id = (select id from plans order by created_at desc limit 1);
