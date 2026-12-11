-- New parts from R&D: the FG created from their EBOM keeps its development / production numbers
-- and which EBOM (document, revision, date) its BOM came from. Code RFG… = development, FG… = mass production.
alter table products add column dev_no text, add column prod_no text, add column ebom_ref text;
