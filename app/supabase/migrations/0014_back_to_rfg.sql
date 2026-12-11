-- FG moved back to development (RFG…): the FG code it had, the date and PPC's reason.
alter table products add column fg_code text, add column back_to_rfg_on date, add column back_to_rfg_reason text;
