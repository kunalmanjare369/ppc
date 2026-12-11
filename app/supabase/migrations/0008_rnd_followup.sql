-- Daily follow-up of parts with R&D until our part no. comes: last follow-up date, how many times, R&D's last reply.
alter table customer_parts add column rnd_followup_on date, add column rnd_followups int not null default 0, add column rnd_note text;
