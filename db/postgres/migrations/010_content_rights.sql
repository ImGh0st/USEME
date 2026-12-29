-- Content-rights intake and counter-notice records. Sensitive claimant content is encrypted by the application.
CREATE TABLE IF NOT EXISTS content_rights_reports (
  id UUID PRIMARY KEY,
  reference_code TEXT NOT NULL UNIQUE,
  report_type TEXT NOT NULL CHECK (report_type IN ('COPYRIGHT','TRADEMARK','OTHER_IP')),
  claimant_name_encrypted TEXT NOT NULL,
  claimant_email_encrypted TEXT NOT NULL,
  claimant_phone_encrypted TEXT NOT NULL DEFAULT '',
  work_description_encrypted TEXT NOT NULL,
  reported_content_url_encrypted TEXT NOT NULL,
  original_work_url_encrypted TEXT NOT NULL DEFAULT '',
  rights_basis_encrypted TEXT NOT NULL,
  agent_relationship_encrypted TEXT NOT NULL DEFAULT '',
  reference_evidence_encrypted TEXT NOT NULL DEFAULT '',
  is_authorized_agent BOOLEAN NOT NULL DEFAULT FALSE,
  authority_confirmed BOOLEAN NOT NULL,
  good_faith_confirmed BOOLEAN NOT NULL,
  accuracy_confirmed BOOLEAN NOT NULL,
  status TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED','UNDER_REVIEW','INFO_REQUESTED','ACTION_TAKEN','NO_ACTION','WITHDRAWN','CLOSED')),
  action_taken TEXT NOT NULL DEFAULT 'NONE' CHECK (action_taken IN ('NONE','TEMPORARY_RESTRICTION','CONTENT_REMOVED','CONTENT_RESTORED','REQUEST_MORE_INFORMATION','REFERRED_FOR_LEGAL_REVIEW')),
  review_note_encrypted TEXT NOT NULL DEFAULT '',
  reviewed_by UUID REFERENCES users(id),
  reviewed_at TIMESTAMPTZ,
  source_ip_hash TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_content_rights_queue ON content_rights_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_content_rights_ref ON content_rights_reports(reference_code);
