-- Remarks on stock-file codes get a kind:
--   note    : a code not in our system
--   move    : SAP has the FG code, ours is still RFG; stock taken into our RFG; promise to change RFG -> FG by due_on
--   rfg_add : RFG stock added to our FG (customer approved / deviation), why in remark
alter table stock_remarks add column kind text not null default 'note' check (kind in ('note', 'move', 'rfg_add'));
alter table stock_remarks add column due_on date;
alter table stock_remarks add column our_code text;
