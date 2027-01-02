-- Encrypted support resolution summaries are longer than their plaintext source.
BEGIN;
ALTER TABLE support_cases ALTER COLUMN resolution_summary TYPE text;
COMMIT;
