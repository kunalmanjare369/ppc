-- Trial parts from marketing: kept apart from regular schedules (not in totals / plan sales).
alter table schedules add column kind text not null default 'schedule' check (kind in ('schedule', 'trial'));
-- the day the customer part no. was handed to R&D to create our part no.
alter table customer_parts add column rnd_sent_on date;
