-- Our selling price per pc of an FG, for the value of FG / WIP / dispatched stock (blank: the latest customer PO rate is used)
alter table products add column price numeric check (price >= 0);
