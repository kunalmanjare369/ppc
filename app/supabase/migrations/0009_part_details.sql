-- Part details entered when a part no. is linked by hand (or from the EBOM): description, manufacturer part no., date added.
alter table products add column description text, add column mfr_part_no text, add column added_on date default current_date;
