-- Normalized, immutable quote lines so customers and providers can see
-- inspection, labour, parts, travel and tax/other costs separately.
BEGIN;
CREATE TABLE IF NOT EXISTS booking_offer_line_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id uuid NOT NULL REFERENCES booking_offers(id) ON DELETE CASCADE,
  item_type text NOT NULL CHECK (item_type IN ('INSPECTION','LABOUR','PARTS','TRAVEL','TAX','OTHER')),
  description varchar(160) NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_offer_line_items_offer ON booking_offer_line_items(offer_id, sort_order);
CREATE OR REPLACE FUNCTION prevent_quote_line_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Quote line items are immutable';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_quote_line_no_update ON booking_offer_line_items;
CREATE TRIGGER trg_quote_line_no_update BEFORE UPDATE ON booking_offer_line_items
FOR EACH ROW EXECUTE FUNCTION prevent_quote_line_mutation();
DROP TRIGGER IF EXISTS trg_quote_line_no_delete ON booking_offer_line_items;
CREATE TRIGGER trg_quote_line_no_delete BEFORE DELETE ON booking_offer_line_items
FOR EACH ROW EXECUTE FUNCTION prevent_quote_line_mutation();
COMMIT;
