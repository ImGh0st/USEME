-- Razorpay order references and one active/captured payment per booking.
BEGIN;
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS provider_order_id text;
ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS checkout_verified_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_provider_order
  ON payments(provider, provider_order_id)
  WHERE provider_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_booking_status
  ON payments(booking_id, status, created_at DESC);

-- Prevent duplicate checkout attempts from producing multiple payable orders
-- for the same booking. Failed and cancelled attempts remain auditable.
DROP INDEX IF EXISTS uq_payments_one_live_order_per_booking;
CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_one_live_order_per_booking
  ON payments(booking_id)
  WHERE status IN ('ORDER_CREATING', 'ORDER_CREATED', 'AUTHORIZED');
COMMIT;
