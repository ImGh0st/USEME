-- Keep each booking's transaction currency stable and require every worker
-- quotation to use that exact currency. The application may choose the currency
-- at booking creation, but later profile changes cannot re-denominate a job.

-- Repair any historical quote-currency drift before enabling the constraints.
UPDATE booking_offers AS offer
SET currency = booking.currency
FROM bookings AS booking
WHERE booking.id = offer.booking_id
  AND offer.currency IS DISTINCT FROM booking.currency;

CREATE OR REPLACE FUNCTION useme_reject_booking_currency_change()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'Booking currency is immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_booking_currency_immutable ON bookings;
CREATE TRIGGER trg_booking_currency_immutable
BEFORE UPDATE OF currency ON bookings
FOR EACH ROW
EXECUTE FUNCTION useme_reject_booking_currency_change();

CREATE OR REPLACE FUNCTION useme_require_offer_booking_currency()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  booking_currency char(3);
BEGIN
  SELECT currency INTO booking_currency
  FROM bookings
  WHERE id = NEW.booking_id
  FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent booking does not exist'
      USING ERRCODE = '23503';
  END IF;

  IF NEW.currency IS DISTINCT FROM booking_currency THEN
    RAISE EXCEPTION 'Booking offer currency must match parent booking currency'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_booking_offer_currency_matches_booking ON booking_offers;
CREATE TRIGGER trg_booking_offer_currency_matches_booking
BEFORE INSERT ON booking_offers
FOR EACH ROW
EXECUTE FUNCTION useme_require_offer_booking_currency();

DROP TRIGGER IF EXISTS trg_booking_offer_currency_update_matches_booking ON booking_offers;
CREATE TRIGGER trg_booking_offer_currency_update_matches_booking
BEFORE UPDATE OF booking_id, currency ON booking_offers
FOR EACH ROW
EXECUTE FUNCTION useme_require_offer_booking_currency();
