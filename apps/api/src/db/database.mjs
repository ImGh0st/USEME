import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { SQLITE_SCHEMA } from './schema.mjs';

import { initializeUniversalRepository } from '../modules/universal-needs/repository.mjs';
import { initializeAssignmentEvents } from '../modules/provider-intelligence/assignment-events.mjs';
const now = () => new Date().toISOString();

export function createDatabase(dbPath) {
  mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SQLITE_SCHEMA);
  // Generic ISO-4217 minor-unit columns are additive; legacy *_paise columns stay
  // dual-written for existing clients and are only exposed for INR transactions.
  const bookingMoneyColumns = db.prepare('PRAGMA table_info(bookings)').all().map((column) => column.name);
  if (!bookingMoneyColumns.includes('agreed_amount_minor')) {
    db.exec('ALTER TABLE bookings ADD COLUMN agreed_amount_minor INTEGER');
    db.exec('UPDATE bookings SET agreed_amount_minor = agreed_amount_paise WHERE agreed_amount_paise IS NOT NULL');
  }
  const offerMoneyColumns = db.prepare('PRAGMA table_info(booking_offers)').all().map((column) => column.name);
  if (!offerMoneyColumns.includes('amount_minor')) {
    db.exec('ALTER TABLE booking_offers ADD COLUMN amount_minor INTEGER');
    db.exec('UPDATE booking_offers SET amount_minor = amount_paise');
  }
  if (!offerMoneyColumns.includes('currency')) {
    db.exec("ALTER TABLE booking_offers ADD COLUMN currency TEXT NOT NULL DEFAULT 'INR' CHECK (length(currency) = 3)");
  }
  // A previous version already had offer.currency but did not always snapshot the
  // parent's currency. The booking is authoritative for all existing quotes.
  // The new update trigger is created by SQLITE_SCHEMA above, so temporarily
  // remove only that guard while repairing legacy rows during startup.
  const mismatchedOffers = db.prepare(`SELECT COUNT(*) AS count
    FROM booking_offers AS offer JOIN bookings AS booking ON booking.id = offer.booking_id
    WHERE offer.currency <> booking.currency`).get().count;
  if (mismatchedOffers > 0) {
    db.exec('DROP TRIGGER IF EXISTS trg_booking_offer_currency_update_matches_booking;');
    try {
      db.exec(`UPDATE booking_offers
        SET currency = (SELECT bookings.currency FROM bookings WHERE bookings.id = booking_offers.booking_id)
        WHERE EXISTS (SELECT 1 FROM bookings WHERE bookings.id = booking_offers.booking_id)
          AND currency <> (SELECT bookings.currency FROM bookings WHERE bookings.id = booking_offers.booking_id)`);
    } finally {
      db.exec(`CREATE TRIGGER IF NOT EXISTS trg_booking_offer_currency_update_matches_booking
        BEFORE UPDATE OF booking_id, currency ON booking_offers
        WHEN NOT EXISTS (SELECT 1 FROM bookings WHERE id = NEW.booking_id AND currency = NEW.currency)
        BEGIN SELECT RAISE(ABORT, 'Booking offer currency must match parent booking currency'); END;`);
    }
  }
  const lineMoneyColumns = db.prepare('PRAGMA table_info(booking_offer_line_items)').all().map((column) => column.name);
  if (!lineMoneyColumns.includes('amount_minor')) {
    // Quote line items are immutable. Temporarily replace only the update guard
    // inside one transaction so the one-time schema backfill can complete safely.
    db.exec('BEGIN IMMEDIATE;');
    try {
      db.exec('DROP TRIGGER IF EXISTS trg_offer_line_items_no_update;');
      db.exec('ALTER TABLE booking_offer_line_items ADD COLUMN amount_minor INTEGER');
      db.exec('UPDATE booking_offer_line_items SET amount_minor = amount_paise');
      db.exec(`CREATE TRIGGER IF NOT EXISTS trg_offer_line_items_no_update BEFORE UPDATE ON booking_offer_line_items
        BEGIN SELECT RAISE(ABORT, 'Quote line items are immutable'); END;`);
      db.exec('COMMIT;');
    } catch (error) {
      try { db.exec('ROLLBACK;'); } catch {}
      throw error;
    }
  }
  // Older schemas enforced amount_paise > 0. A non-INR transaction must
  // keep its legacy paise shadow at zero, so rebuild this table instead of
  // storing a misleading INR amount. Preserve rows and restore both guards.
  const lineTableSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='booking_offer_line_items'").get()?.sql ?? '';
  if (lineTableSql.includes('amount_paise > 0')) {
    db.exec(`BEGIN IMMEDIATE;
      DROP TRIGGER IF EXISTS trg_offer_line_items_no_update;
      DROP TRIGGER IF EXISTS trg_offer_line_items_no_delete;
      CREATE TABLE booking_offer_line_items_currency_new (
        id TEXT PRIMARY KEY,
        offer_id TEXT NOT NULL REFERENCES booking_offers(id) ON DELETE CASCADE,
        item_type TEXT NOT NULL CHECK (item_type IN ('INSPECTION','LABOUR','PARTS','TRAVEL','TAX','OTHER')),
        description TEXT NOT NULL,
        amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
        amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      INSERT INTO booking_offer_line_items_currency_new
        (id,offer_id,item_type,description,amount_paise,amount_minor,sort_order,created_at)
      SELECT line.id,line.offer_id,line.item_type,line.description,
        CASE WHEN offer.currency = 'INR' THEN COALESCE(line.amount_minor,line.amount_paise) ELSE 0 END,
        COALESCE(line.amount_minor,line.amount_paise),line.sort_order,line.created_at
      FROM booking_offer_line_items AS line
      JOIN booking_offers AS offer ON offer.id = line.offer_id;
      DROP TABLE booking_offer_line_items;
      ALTER TABLE booking_offer_line_items_currency_new RENAME TO booking_offer_line_items;
      CREATE INDEX IF NOT EXISTS idx_offer_line_items_offer ON booking_offer_line_items(offer_id, sort_order);
      CREATE TRIGGER IF NOT EXISTS trg_offer_line_items_no_update BEFORE UPDATE ON booking_offer_line_items
        BEGIN SELECT RAISE(ABORT, 'Quote line items are immutable'); END;
      CREATE TRIGGER IF NOT EXISTS trg_offer_line_items_no_delete BEFORE DELETE ON booking_offer_line_items
        BEGIN SELECT RAISE(ABORT, 'Quote line items are immutable'); END;
      COMMIT;`);
  }
  const changeMoneyColumns = db.prepare('PRAGMA table_info(booking_change_requests)').all().map((column) => column.name);
  if (!changeMoneyColumns.includes('additional_amount_minor')) {
    db.exec('ALTER TABLE booking_change_requests ADD COLUMN additional_amount_minor INTEGER');
    db.exec('UPDATE booking_change_requests SET additional_amount_minor = additional_amount_paise');
  }
  // Change requests use the same zero-only legacy paise shadow rule.
  const changeTableSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='booking_change_requests'").get()?.sql ?? '';
  if (changeTableSql.includes('additional_amount_paise > 0')) {
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE booking_change_requests_currency_new (
        id TEXT PRIMARY KEY,
        booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
        worker_user_id TEXT NOT NULL REFERENCES users(id),
        description TEXT NOT NULL,
        additional_amount_paise INTEGER NOT NULL CHECK (additional_amount_paise >= 0),
        additional_amount_minor INTEGER NOT NULL CHECK (additional_amount_minor > 0),
        resume_status TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
        responded_by TEXT REFERENCES users(id),
        created_at TEXT NOT NULL,
        responded_at TEXT
      );
      INSERT INTO booking_change_requests_currency_new
        (id,booking_id,worker_user_id,description,additional_amount_paise,additional_amount_minor,resume_status,status,responded_by,created_at,responded_at)
      SELECT request.id,request.booking_id,request.worker_user_id,request.description,
        CASE WHEN booking.currency = 'INR' THEN COALESCE(request.additional_amount_minor,request.additional_amount_paise) ELSE 0 END,
        COALESCE(request.additional_amount_minor,request.additional_amount_paise),
        request.resume_status,request.status,request.responded_by,request.created_at,request.responded_at
      FROM booking_change_requests AS request
      JOIN bookings AS booking ON booking.id = request.booking_id;
      DROP TABLE booking_change_requests;
      ALTER TABLE booking_change_requests_currency_new RENAME TO booking_change_requests;
      CREATE INDEX IF NOT EXISTS idx_change_requests_booking ON booking_change_requests(booking_id, created_at);
      COMMIT;`);
  }
  // Additive compatibility migration for existing development databases.
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map((column) => column.name);
  if (!userColumns.includes('phone_verified_at')) db.exec('ALTER TABLE users ADD COLUMN phone_verified_at TEXT');
  const offerColumns = db.prepare('PRAGMA table_info(booking_offers)').all().map((column) => column.name);
  if (!offerColumns.includes('estimated_min_minutes')) db.exec('ALTER TABLE booking_offers ADD COLUMN estimated_min_minutes INTEGER CHECK (estimated_min_minutes IS NULL OR estimated_min_minutes BETWEEN 1 AND 10080)');
  if (!offerColumns.includes('estimated_max_minutes')) db.exec('ALTER TABLE booking_offers ADD COLUMN estimated_max_minutes INTEGER CHECK (estimated_max_minutes IS NULL OR estimated_max_minutes BETWEEN 1 AND 10080)');
  const callEventColumns = db.prepare('PRAGMA table_info(booking_call_events)').all().map((column) => column.name);
  if (callEventColumns.length && !callEventColumns.includes('provider_event_id')) {
    db.exec('ALTER TABLE booking_call_events ADD COLUMN provider_event_id TEXT');
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_booking_call_events_provider_event ON booking_call_events(provider_event_id) WHERE provider_event_id IS NOT NULL');
  }
  const attachmentColumns = db.prepare('PRAGMA table_info(booking_attachments)').all().map((column) => column.name);
  if (!attachmentColumns.includes('duration_seconds')) db.exec('ALTER TABLE booking_attachments ADD COLUMN duration_seconds INTEGER');
  const agencyColumns = db.prepare('PRAGMA table_info(travel_agencies)').all().map((column) => column.name);
  if (!agencyColumns.includes('verification_note')) db.exec("ALTER TABLE travel_agencies ADD COLUMN verification_note TEXT NOT NULL DEFAULT ''");
  const travelRequestColumns = db.prepare('PRAGMA table_info(travel_requests)').all().map((column) => column.name);
  if (!travelRequestColumns.includes('share_with_verified_agencies')) db.exec('ALTER TABLE travel_requests ADD COLUMN share_with_verified_agencies INTEGER NOT NULL DEFAULT 0 CHECK (share_with_verified_agencies IN (0,1))');
  const safetyColumns = db.prepare('PRAGMA table_info(safety_incidents)').all().map((column) => column.name);
  if (safetyColumns.length && !safetyColumns.includes('review_note_encrypted')) db.exec("ALTER TABLE safety_incidents ADD COLUMN review_note_encrypted TEXT NOT NULL DEFAULT ''");
  const ledgerColumns = db.prepare('PRAGMA table_info(ledger_journals)').all().map((column) => column.name);
  if (ledgerColumns.length && !ledgerColumns.includes('request_hash')) db.exec("ALTER TABLE ledger_journals ADD COLUMN request_hash TEXT NOT NULL DEFAULT ''");
  if (ledgerColumns.length && !ledgerColumns.includes('authorization_note_encrypted')) db.exec("ALTER TABLE ledger_journals ADD COLUMN authorization_note_encrypted TEXT NOT NULL DEFAULT ''");
  if (ledgerColumns.length) db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_journals_source_external ON ledger_journals(source_type,external_reference)');
  const revenueColumns = db.prepare('PRAGMA table_info(revenue_rules)').all().map((column) => column.name);
  if (!revenueColumns.includes('collection_mode')) db.exec("ALTER TABLE revenue_rules ADD COLUMN collection_mode TEXT NOT NULL DEFAULT 'TRANSACTION_COMMISSION'");
  // Rebuild the small configuration table to add new monetization divisions without losing existing rules.
  const revenueTableSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='revenue_rules'").get()?.sql ?? '';
  if (!revenueTableSql.includes('POOL_PASSENGER')) {
    db.exec(`BEGIN IMMEDIATE;
      CREATE TABLE revenue_rules_next (
        id TEXT PRIMARY KEY,
        division TEXT NOT NULL UNIQUE CHECK (division IN ('SERVICE','TRAVEL','BUSINESS_SUBSCRIPTION','FEATURED_LISTING','POOL_PASSENGER','POOL_GOODS','MEMBERSHIP','PAY_PER_USE')),
        provider_commission_bps INTEGER NOT NULL DEFAULT 0 CHECK (provider_commission_bps BETWEEN 0 AND 3000),
        customer_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (customer_fee_paise >= 0),
        collection_mode TEXT NOT NULL DEFAULT 'TRANSACTION_COMMISSION' CHECK (collection_mode IN ('TRANSACTION_COMMISSION','PARTNER_COMMISSION','SUBSCRIPTION','SPONSORED_LISTING','POOL_COMMISSION','PAY_PER_USE')),
        enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
        disclosure TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );
      INSERT INTO revenue_rules_next(id,division,provider_commission_bps,customer_fee_paise,collection_mode,enabled,disclosure,updated_at)
      SELECT id,division,provider_commission_bps,customer_fee_paise,collection_mode,enabled,disclosure,updated_at FROM revenue_rules;
      DROP TABLE revenue_rules;
      ALTER TABLE revenue_rules_next RENAME TO revenue_rules;
      COMMIT;`);
  }
  const categoryColumns = db.prepare('PRAGMA table_info(service_categories)').all().map((column) => column.name);
  if (!categoryColumns.includes('launch_status')) db.exec("ALTER TABLE service_categories ADD COLUMN launch_status TEXT NOT NULL DEFAULT 'AVAILABLE'");
  if (!categoryColumns.includes('eligibility_note')) db.exec("ALTER TABLE service_categories ADD COLUMN eligibility_note TEXT NOT NULL DEFAULT ''");
  if (!categoryColumns.includes('search_keywords')) db.exec("ALTER TABLE service_categories ADD COLUMN search_keywords TEXT NOT NULL DEFAULT ''");
  seedCategories(db);
  seedTravelPartners(db);
  seedRevenueRules(db);
  seedPoolingRules(db);
  initializeUniversalRepository(db);
  initializeAssignmentEvents(db);
  return db;
}

export function seedCategories(db) {
  const timestamp = now();
  const insert = db.prepare(`INSERT INTO service_categories
    (id, slug, name, description, icon, parent_id, sort_order, launch_status, eligibility_note, search_keywords, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(slug) DO NOTHING`);
  const roots = [
    ['home-services','Home services','Repairs and everyday help around your home.','⌂',10,'AVAILABLE'],
    ['automotive','Automotive & roadside','Vehicle repair, puncture assistance, washing and roadside support.','◉',20,'AVAILABLE'],
    ['delivery-logistics','Delivery & logistics','Local pickup, delivery, courier and moving services.','↗',30,'AVAILABLE'],
    ['personal-household','Personal & household','Cooking, cleaning, laundry and day-to-day assistance.','✦',40,'AVAILABLE'],
    ['chefs-catering','Chefs & catering','Personal chefs, event food and catering providers.','♨',50,'AVAILABLE'],
    ['events-venues','Events & functions','Function planning, venues, suppliers and event services.','✧',60,'AVAILABLE'],
    ['industrial-corporate','Industrial & corporate','Facilities, machinery, skilled trades and business services.','▦',70,'AVAILABLE'],
    ['professional-freelance','Professional & freelance','Digital, creative and professional expertise.','⌘',80,'AVAILABLE'],
    ['daily-needs','Daily needs','Errands, shopping and local assistance.','＋',90,'AVAILABLE'],
    ['emergency-assistance','Emergency assistance','Urgent roadside and essential service coordination.','!',100,'AVAILABLE'],
    ['appliance-services','Appliance repair & installation','Home appliance diagnostics, repair, servicing and installation.','⚙',110,'CATEGORY'],
    ['healthcare','Healthcare & medical at home','Home consultations and health services coordinated with qualified, authorized providers.','✚',120,'CATEGORY'],
    ['real-estate','Real estate & rentals','Property listings, rentals, brokerage and property management.','⌂',130,'CATEGORY'],
    ['water-utilities','Water & utilities','Authorized water supply, water systems and utility-related services.','◌',140,'CATEGORY'],
    ['security-access','Locksmith & access services','Locks, keys and access services with ownership/authorization checks.','⚿',150,'CATEGORY'],
    ['personal-care','Personal care & wellness','At-home grooming and wellness services.','✂',160,'CATEGORY'],
    ['gardening-landscaping','Gardening & plantation','Plantation, garden care and outdoor maintenance.','♧',170,'CATEGORY'],
    ['printing-errands','Printing, photocopy & errands','Printing, Xerox, scanning and doorstep document pickup/drop.','▤',180,'CATEGORY'],
    ['education-training','Education & training','Tutoring, skill development and training opportunities.','▣',190,'CATEGORY'],
    ['jobs-recruitment','Jobs & recruitment','Job discovery and verified recruitment services.','▥',200,'CATEGORY'],
    ['matrimony','Matrimony & matchmaking','Consent-led profiles and matchmaking services.','♡',210,'CATEGORY'],
    ['vehicle-marketplace','Vehicle sales & rentals','Vehicle listings, rentals and verified dealers.','🚗',220,'CATEGORY'],
    ['business-suppliers','Business partners & suppliers','Supplier discovery, wholesale, partnerships and B2B services.','▦',230,'CATEGORY'],
  ];
  for (const [slug,name,description,icon,sortOrder,launchStatus] of roots) {
    insert.run(randomUUID(),slug,name,description,icon,null,sortOrder,launchStatus,
      launchStatus === 'CATEGORY' ? 'Browse the services in this division. Individual services have their own activation requirements.' : '',
      '',timestamp,timestamp);
  }
  const rootIds = new Map(db.prepare('SELECT id, slug FROM service_categories WHERE parent_id IS NULL').all().map((row) => [row.slug,row.id]));
  const serviceGroups = {
    'home-services': [
      ['electrician-service','Electrician & electrical repair','Home electrical fault finding and repairs by appropriately qualified technicians.','⚡','VERIFICATION_REQUIRED','Skill and electrical-safety evidence must be reviewed before activation.','electrician electrical wiring switch socket fan light power trip short circuit'],
      ['plumbing-service','Plumber & plumbing repair','Leaking taps, pipes, toilets, sinks, drainage and plumbing installation.','🚿','VERIFICATION_REQUIRED','Provider skill and relevant local requirements must be checked.','plumber plumbing tap leak pipe drainage toilet sink bathroom water'],
      ['carpenter-service','Carpenter & furniture repair','Carpentry, doors, cabinets, furniture assembly and wood repairs.','🪚','VERIFICATION_REQUIRED','Provider identity, skills and work-safety checks required.','carpenter carpentry wood furniture door cupboard cabinet assembly'],
      ['painter-service','Painting & wall repair','Interior/exterior painting, touch-ups, putty and wall repairs.','🖌','AVAILABLE','','painter paint wall painting putty polish'],
      ['welding-service','Welding & metal fabrication','Welding, gates, grills, railings and metal fabrication jobs.','♨','VERIFICATION_REQUIRED','Review welding skill, equipment and job-site safety before activation.','welder welding fabrication metal grill gate railing'],
      ['mechanical-service','Mechanical works & maintenance','Mechanical fitting, repair, installation and maintenance.','⚙','VERIFICATION_REQUIRED','Technical skill and site-safety review required.','mechanic mechanical maintenance fitting machinery'],
      ['handyman-service','General handyman & home repairs','Small repairs, fittings, shelves, fixtures and general maintenance.','🧰','AVAILABLE','','handyman home repair fitting installation small jobs'],
      ['door-window-repair','Door, window & fittings repair','Door/window alignment, hinges, handles, mesh and fittings.','🚪','VERIFICATION_REQUIRED','Provider identity and skill checks required.','door window hinge handle fitting repair'],
      ['gas-connection-service','LPG / gas connection & installation assistance','Connection requests and installation coordination through authorized gas distributors and technicians only.','🔥','PARTNER_REQUIRED','Only authorized LPG/PNG providers and approved channels may fulfil connections or supply gas.','gas connection LPG PNG cylinder pipeline gas stove distributor'],
      ['pest-control-service','Pest control & fumigation','Home and business pest inspection and treatment through authorized providers.','🛡','LICENSE_REQUIRED','Applicable pesticide/operator licensing and product safety checks required.','pest control fumigation termite mosquito pesticide'],
      ['water-tank-cleaning','Water tank cleaning','Overhead and underground water tank cleaning and disinfection.','🛢','AVAILABLE','','water tank cleaning overhead underground sump cleaning'],
      ['bathroom-deep-cleaning','Bathroom & toilet deep cleaning','Deep cleaning of bathrooms, toilets, tiles, fittings and scale.','🧽','AVAILABLE','','bathroom washing toilet wash deep cleaning tiles'],
    ],
    'appliance-services': [
      ['ac-service','AC servicing & repair','Air-conditioner inspection, cleaning, gas-leak checks and repairs.','❄','VERIFICATION_REQUIRED','Technician competence and applicable refrigerant/electrical handling requirements must be checked.','AC air conditioner servicing repair cooling split window'],
      ['ac-installation','AC installation & uninstallation','Installation, relocation and safe removal of split/window AC units.','❄','VERIFICATION_REQUIRED','Qualified technician, electrical and refrigerant handling checks required.','AC installation fitting uninstall relocation'],
      ['washing-machine-service','Washing machine repair','Automatic/semi-automatic washing machine diagnostics and repair.','🫧','VERIFICATION_REQUIRED','Appliance repair skill and electrical safety checks required.','washing machine washer repair service spin drain'],
      ['refrigerator-service','Fridge & refrigerator repair','Refrigerator, freezer and cooling appliance repair.','🧊','VERIFICATION_REQUIRED','Appliance skill and refrigerant handling review required.','fridge refrigerator freezer repair'],
      ['microwave-service','Microwave & kitchen appliance repair','Microwave oven and small kitchen appliance repair.','♨','VERIFICATION_REQUIRED','Electrical/appliance repair qualification required.','microwave oven mixer grinder kitchen appliance repair'],
      ['geyser-service','Geyser & water heater service','Water heater installation, servicing and repair.','🚿','VERIFICATION_REQUIRED','Electrical/plumbing competence and safety checks required.','geyser water heater repair service installation'],
      ['ro-service','RO & water purifier service','RO filter replacement, purifier repair and servicing.','💧','VERIFICATION_REQUIRED','Technician skill and water-quality claims must be checked.','RO purifier water filter service repair'],
    ],
    'automotive': [
      ['puncture-tyre-repair','Puncture & tyre repair (roadside)','Roadside puncture repair, flat tyre assistance, tube and tyre replacement.','🛞','VERIFICATION_REQUIRED','Roadside safety, technician identity and vehicle/workshop checks required.','puncture puncher flat tyre tire tubeless tyre repair roadside air'],
      ['two-wheeler-repair','Bike & scooter repair','Motorcycle and scooter breakdown diagnosis and repair.','🏍','VERIFICATION_REQUIRED','Mechanic skill and safe roadside/workshop practice required.','bike scooter motorcycle mechanic repair service'],
      ['car-repair','Car & four-wheeler repair','Car diagnostics, mechanical repair and maintenance.','🚘','VERIFICATION_REQUIRED','Workshop/provider and technician credentials must be checked.','car vehicle four wheeler repair mechanic garage'],
      ['vehicle-washing','Vehicle washing & detailing','Bike, car and commercial vehicle washing, polishing and detailing.','🚿','AVAILABLE','','vehicle wash car wash bike wash detailing polishing'],
      ['vehicle-towing','Towing & breakdown recovery','Towing, recovery and breakdown assistance.','🚚','PARTNER_REQUIRED','Authorized towing partner, vehicle and applicable transport permissions required.','towing breakdown recovery tow truck roadside'],
      ['battery-jumpstart','Battery, jump-start & tyre assistance','Flat battery jump-start, battery replacement coordination and roadside help.','🔋','VERIFICATION_REQUIRED','Provider identity and roadside safety checks required.','battery jump start dead battery roadside car'],
      ['roadside-fuel','Emergency petrol/diesel delivery','Emergency fuel assistance through authorized fuel-delivery partners.','⛽','PARTNER_REQUIRED','Fuel transport and delivery must be performed only by properly authorized operators.','petrol diesel fuel delivery emergency roadside fuel'],
      ['ev-charging-assist','EV charging assistance','EV charging location and authorized mobile charging assistance.','🔌','PARTNER_REQUIRED','Authorized charging provider and equipment safety review required.','EV electric vehicle charging charge point'],
      ['vehicle-spares','Vehicle spare-parts sourcing & delivery','Find and deliver compatible vehicle parts from verified sellers.','⚙','AVAILABLE','','vehicle spare parts accessories parts delivery'],
    ],
    'delivery-logistics': [
      ['packers-movers','Packers & movers','Home, office and local shifting with packing, loading and transport.','📦','VERIFICATION_REQUIRED','Verify business, goods-carriage permissions, insurance and damage-claims process.','packers movers relocation shifting household goods office move'],
      ['local-courier','Local courier & parcel delivery','Same-city parcel, document and small-goods pickup/drop.','🛵','AVAILABLE','','courier parcel pickup delivery local'],
      ['xerox-delivery','Xerox / photocopy pickup & delivery','Doorstep photocopy, printout, scan and document return.','📄','AVAILABLE','','xerox photocopy copy printout document pickup delivery'],
      ['mini-truck-hire','Mini truck & goods transport','Book verified vans, pickups and goods carriers for local transport.','🚚','PARTNER_REQUIRED','Commercial vehicle permit, insurance and operator checks required.','mini truck goods transport pickup van lorry'],
      ['drinking-water-delivery','Drinking water / water-can delivery','Scheduled drinking-water cans and packaged water from verified suppliers.','💧','PARTNER_REQUIRED','Supplier authorization, applicable food-safety registration and water-quality evidence required.','drinking water can water bottle 20 litre jar delivery'],
      ['document-pickup','Document pickup & drop','Pickup/drop of customer-authorized documents and small errands.','✉','AVAILABLE','','document pickup drop courier errand'],
    ],
    'personal-household': [
      ['laundry-wash-fold','Laundry washing & folding','Wash, dry, fold and return everyday clothes.','👕','AVAILABLE','','laundry washing clothes wash fold laundary cloth washing'],
      ['laundry-ironing','Clothes ironing & pressing','Ironing, steam pressing and garment care pickup/drop.','♨','AVAILABLE','','ironing press clothes steam press laundry'],
      ['house-cleaning','House cleaning & housekeeping','Regular home cleaning, dusting, mopping and housekeeping.','🧹','AVAILABLE','','house cleaning housekeeping cleaner maid domestic cleaning'],
      ['sweeping-sanitation','Sweeping, mopping & sanitation','Sweeping, floor cleaning and sanitation for homes and premises.','🧹','AVAILABLE','','sweeper sweeping mop sanitation cleaner'],
      ['home-cooking','Home cooking & personal chef','Book a home cook or personal chef for household meals.','🍳','LICENSE_REQUIRED','Food preparation and supply must follow applicable food-safety and registration requirements.','cooking cook home chef meal preparation kitchen'],
      ['caretaking-service','Caretaker & home assistance','Non-clinical household support and personal assistance.','🤝','VERIFICATION_REQUIRED','Identity, references, safeguarding and scope-of-care checks required; no unqualified medical care.','caretaker care taking caregiver home assistance attendant'],
      ['babysitting-service','Babysitting & child care','Childcare support by vetted, reference-checked caregivers.','🧸','VERIFICATION_REQUIRED','Enhanced safeguarding, age-appropriate checks and emergency contact procedures required.','babysitter babysitting child care nanny'],
      ['home-haircut','Home haircut & grooming','At-home haircut, beard trim and basic grooming.','✂','AVAILABLE','','home haircut barber hair cutting grooming'],
      ['home-massage','Home massage & wellness','At-home massage and non-medical wellness sessions.','💆','LICENSE_REQUIRED','Only appropriately trained providers; local licensing, safeguarding and scope-of-practice review required.','home massage wellness therapy massage therapist'],
    ],
    'chefs-catering': [
      ['event-catering','Event & function catering','Catering, meals and food service for functions and gatherings.','🍽','LICENSE_REQUIRED','Applicable FSSAI/food-safety and local food-service permissions must be verified.','catering event function food meals buffet'],
      ['tiffin-meals','Tiffin & meal delivery','Daily meal subscriptions and home-style meal delivery.','🥡','LICENSE_REQUIRED','Food-safety registration and supplier verification required.','tiffin lunch dinner meals food delivery'],
    ],
    'events-venues': [
      ['event-planner','Event planner & coordinator','End-to-end planning and vendor coordination for events, function bookings and celebrations.','🎉','VERIFICATION_REQUIRED','Verify experience, vendor contracts, cancellation terms and venue permissions.','event planner events functions function calls function booking function organizer organiser coordinator'],
      ['wedding-planner','Wedding planner & coordination','Wedding planning, schedules, vendors and guest coordination.','💍','VERIFICATION_REQUIRED','Verify portfolio, vendor contracts and transparent payment milestones.','wedding planner marriage coordinator'],
      ['function-hall','Function hall, venue & banquet booking','Discover and request quotes for halls, banquet venues and function spaces.','🏛','VERIFICATION_REQUIRED','Verify venue authority, occupancy and applicable fire/municipal approvals.','function hall marriage hall venue banquet party hall'],
      ['event-decoration','Event decoration & stage setup','Stage, floral, balloon, lighting décor and function setup.','🎈','AVAILABLE','','event decoration stage flower balloon mandap'],
      ['tent-furniture','Tent, chairs & event furniture rental','Tent, shamiana, chairs, tables and event equipment rentals.','⛺','VERIFICATION_REQUIRED','Verify equipment safety, delivery and setup responsibility.','tent shamiana chairs tables rental function'],
      ['event-sound-lighting','Sound, lighting & DJ services','PA systems, event lighting, DJ and audio/video production.','🎧','VERIFICATION_REQUIRED','Verify equipment safety, venue permissions and noise rules.','DJ sound lighting speakers event music'],
      ['event-photo-video','Event photography & videography','Photographers, videographers, editing and event coverage.','📷','AVAILABLE','','event photography videography wedding video'],
      ['event-makeup','Event makeup & styling','Makeup, hairstyling and personal styling for functions.','💄','AVAILABLE','','makeup artist hairstylist function bridal'],
      ['event-invitations','Invitations & event printing','Invitation design, printing, banners and event stationery.','💌','AVAILABLE','','invitation card printing wedding function banner'],
      ['guest-management','Guest support & function assistance','Guest reception, ushering, queue and event-day coordination.','🛎','VERIFICATION_REQUIRED','Identity and event-site safety checks required.','guest management reception usher function helper'],
    ],
    'industrial-corporate': [
      ['industrial-electrician','Industrial electrical works','Industrial electrical installation, repair and planned maintenance.','⚡','LICENSE_REQUIRED','Professional qualifications, electrical safety and facility authorization required.','industrial electrician electrical works panel wiring'],
      ['industrial-welding','Industrial welding & fabrication','Industrial welding, fabrication and structural metal work.','♨','LICENSE_REQUIRED','Certified competence, job safety and site permits required.','industrial welding fabrication structural metal'],
      ['industrial-mechanical','Industrial mechanical maintenance','Machine maintenance, fitting, alignment and breakdown response.','⚙','VERIFICATION_REQUIRED','Technical qualification, site induction and machinery safety checks required.','industrial mechanical machinery maintenance'],
      ['office-housekeeping','Office & commercial housekeeping','Office, shop, apartment and commercial cleaning services.','🧹','AVAILABLE','','office cleaning housekeeping commercial sweeper sanitation'],
      ['facility-maintenance','Facility & building maintenance','Building maintenance, electrical/plumbing coordination and repairs.','🏢','VERIFICATION_REQUIRED','Verify contractor credentials, insurance and site safety requirements.','facility maintenance building maintenance contractor'],
    ],
    'daily-needs': [
      ['local-errands','Local errands & pickup services','Everyday errands, shopping and authorized pickup/drop tasks.','🛍','AVAILABLE','','errands pickup shopping local help'],
      ['daily-water','Daily water supply coordination','Regular water supply through verified local vendors.','💧','PARTNER_REQUIRED','Only verified suppliers with applicable permissions and quality evidence.','water supply tanker water delivery'],
    ],
    'emergency-assistance': [
      ['emergency-roadside','Emergency roadside assistance','Roadside breakdown intake, dispatch and partner coordination.','🆘','PARTNER_REQUIRED','Requires an operational response partner roster and approved dispatch/safety procedures.','emergency roadside breakdown help'],
    ],
    'healthcare': [
      ['doctor-home-consultation','Doctor home consultation','Request a home visit from a registered medical practitioner.','🩺','LICENSE_REQUIRED','Registered medical practitioner credentials, professional rules, patient consent and health-data safeguards required.','doctor home consultation physician doctor visit GP medical'],
      ['physiotherapy-home','Physiotherapy at home','Home physiotherapy sessions and rehabilitation appointments.','🦴','LICENSE_REQUIRED','Professional registration/qualification, scope-of-practice and patient-safety review required.','physiotherapy physiotherapist physical therapy rehabilitation'],
      ['nursing-home','Nursing care at home','Qualified nursing visits and post-hospital care coordination.','🩹','LICENSE_REQUIRED','Nursing qualification/registration, scope-of-care, consent and safeguards required.','nurse nursing home care injection dressing'],
      ['ambulance-service','Ambulance service & emergency transport','Request an ambulance from an authorized ambulance operator.','🚑','PARTNER_REQUIRED','Only verified licensed/authorized ambulance operators with suitable vehicles, staff and live dispatch capability. USEME does not itself provide emergency response.','ambulance emergency medical transport paramedic patient transfer'],
      ['diagnostic-home','Home diagnostics & sample collection','Home collection booking through authorized diagnostic providers.','🧪','PARTNER_REQUIRED','Authorized diagnostic/lab partner and qualified sample-collection staff required.','diagnostics lab blood sample collection test home'],
    ],
    'real-estate': [
      ['house-rentals','House, apartment & flat rentals','Residential house, apartment and flat rental listings.','🏠','VERIFICATION_REQUIRED','Verify owner/authorized-agent identity, listing authority, property details and deposit/refund terms.','house rental rent apartment flat home lease'],
      ['property-sales','Property sale & purchase brokerage','Property discovery and agent-mediated sale/purchase requests.','🏡','LICENSE_REQUIRED','Verify applicable RERA registration and state/local real-estate requirements before brokerage activity.','real estate property sale buy purchase broker RERA'],
      ['rental-brokerage','Rental agent & brokerage services','Connect tenants and landlords through authorized property agents.','🔑','LICENSE_REQUIRED','Verify applicable agent registration/authorization and fee disclosures.','rental agent broker brokerage house rent'],
      ['pg-hostel-rentals','PG, hostel & shared accommodation','Find paying guest, hostel and shared rental accommodation.','🛏','VERIFICATION_REQUIRED','Verify operator/owner authority, safety, occupancy and local registration requirements.','PG paying guest hostel shared room rental'],
      ['commercial-rentals','Shop, office & commercial rentals','Commercial premises, office, shop and warehouse rental listings.','🏬','VERIFICATION_REQUIRED','Verify ownership/mandate, commercial use and applicable property approvals.','commercial shop office warehouse rental lease'],
      ['property-management','Property management & inspections','Rental management, inspections, maintenance coordination and handover.','📝','VERIFICATION_REQUIRED','Owner mandate, privacy, inspection consent and key-handling safeguards required.','property management inspection rent handover maintenance'],
    ],
    'water-utilities': [
      ['water-tanker','Water tanker booking','Coordinate tanker supply through locally authorized water suppliers.','🚛','PARTNER_REQUIRED','Supplier, water source, quality and municipal permissions must be checked.','water tanker booking water lorry supply'],
      ['water-pump-repair','Water pump & motor repair','Water pump, motor and pressure-system repair.','🔧','VERIFICATION_REQUIRED','Electrical/mechanical competence and safe isolation procedures required.','water pump motor repair borewell motor'],
      ['rainwater-harvesting','Rainwater harvesting & recharge','Installation and maintenance of rainwater collection/recharge systems.','🌧','VERIFICATION_REQUIRED','Verify technical design, local permissions and contractor competence.','rainwater harvesting recharge pits'],
    ],
    'security-access': [
      ['locksmith-service','Locksmith & emergency lock opening','Door lock repair, replacement and authorized emergency opening.','🔐','VERIFICATION_REQUIRED','Identity, business and skill verification; customer must prove authority to access the property. No covert entry or bypass of ownership checks.','locksmith lock repair lockout key lost door unlock'],
      ['key-duplication','Key cutting & duplicate keys','Key cutting and duplication for keys presented by an authorized customer.','🗝','VERIFICATION_REQUIRED','Duplicate restricted/security keys only with documented owner authorization.','key duplication duplicate key key cutting spare key'],
      ['lock-installation','Lock, smart-lock & access installation','Install or replace door locks, access hardware and smart locks.','🔒','VERIFICATION_REQUIRED','Installer identity, authorization and safe handling checks required.','lock installation smart lock door lock access control'],
    ],
    'personal-care': [
      ['salon-at-home','Salon services at home','At-home basic salon, grooming and beauty appointments.','💇','VERIFICATION_REQUIRED','Verify provider identity, hygiene practices and any applicable qualifications.','salon home beauty grooming parlour'],
      ['home-nail-care','Home manicure & pedicure','At-home nail-care and basic manicure/pedicure services.','💅','VERIFICATION_REQUIRED','Verify hygiene, sterilization and provider training.','manicure pedicure nail care'],
    ],
    'gardening-landscaping': [
      ['plantation-service','Plantation & tree planting','Plant trees, shrubs and home/community plantation projects.','🌱','AVAILABLE','','plantation tree planting sapling plants'],
      ['gardening-service','Gardening & garden maintenance','Gardener visits, pruning, weeding, watering and garden upkeep.','🌿','AVAILABLE','','gardening gardener garden maintenance pruning plants'],
      ['landscaping-service','Landscaping & lawn setup','Lawn installation, landscaping, terrace and balcony gardens.','🌳','VERIFICATION_REQUIRED','Verify technical scope, materials, worker safety and any chemical use.','landscaping lawn terrace garden balcony setup'],
    ],
    'printing-errands': [
      ['photocopy-printing','Photocopy, Xerox & printing','Print, photocopy, binding and document preparation.','🖨','AVAILABLE','','xerox photocopy print printing copy binding'],
      ['document-scan','Document scanning & digitization','Scan and return customer-authorized documents.','📑','AVAILABLE','','document scan scanning digitization PDF'],
    ],
    'professional-freelance': [
      ['graphic-design','Graphic design & branding','Logos, presentations, marketing artwork and visual design.','🎨','AVAILABLE','','graphic design logo branding designer artwork'],
      ['website-development','Website & software development','Websites, business apps, integrations and software development projects.','💻','VERIFICATION_REQUIRED','Review portfolio, data-security practices, IP ownership and written scope before activation.','website developer web development software app coding programming'],
      ['cybersecurity-services','Cybersecurity assessment & support','Authorized security reviews, hardening and defensive technical support.','🛡','VERIFICATION_REQUIRED','Require documented authorization, scope, data handling and qualified personnel; prohibit unauthorized access or surveillance.','cybersecurity security audit hardening vulnerability assessment authorized'],
      ['writing-translation','Writing, editing & translation','Content writing, editing and language translation services.','✍','AVAILABLE','','writing editing translation proofreading content'],
      ['accounting-bookkeeping','Accounting & bookkeeping support','Bookkeeping, invoicing and accounting administration through qualified providers.','▤','LICENSE_REQUIRED','Verify applicable professional qualification and statutory scope; reserved attestations remain with authorized professionals.','accounting accountant bookkeeping accounts GST taxation'],
      ['legal-professional-referral','Legal consultation referral','Connect customers with qualified advocates and authorized legal professionals.','⚖','LICENSE_REQUIRED','Only appropriately enrolled/authorized legal professionals may provide legal services; verify professional rules and referral model.','legal advocate lawyer consultation legal advice'],
      ['digital-marketing','Digital marketing & social media','Campaign planning, content management and digital marketing services.','📣','AVAILABLE','','digital marketing social media marketing SEO campaigns'],
      ['business-consulting','Business consulting & advisory','Business operations, process and general management consulting.','📊','VERIFICATION_REQUIRED','Verify competence, disclose scope and prohibit guaranteed financial outcomes.','business consultant management advisory operations'],
    ],
    'education-training': [
      ['home-tutoring','Home tutoring & coaching','In-person home tutoring and academic coaching.','📚','VERIFICATION_REQUIRED','Verify educator identity, qualifications and child-safeguarding requirements.','home tutor tuition coaching teacher'],
      ['skill-training','Skill development & vocational training','Practical training, courses and skill-development providers.','🎓','VERIFICATION_REQUIRED','Verify provider, trainer credentials and truthful course/certificate claims.','skill training vocational course academy'],
    ],
    'jobs-recruitment': [
      ['job-listings','Job listings & employment opportunities','Discover local, remote, part-time and full-time jobs.','💼','VERIFICATION_REQUIRED','Verify employer and job legitimacy; prohibit recruitment fees or misleading job promises as applicable.','jobs hiring employment vacancy career recruitment'],
      ['recruitment-agencies','Recruitment & staffing agencies','Connect businesses with verified recruitment and staffing partners.','👥','LICENSE_REQUIRED','Agency identity, applicable labour/recruitment permissions and fee disclosures must be reviewed.','recruitment staffing manpower hiring agency'],
    ],
    'matrimony': [
      ['matrimony-profiles','Matrimony profiles & matchmaking','Consent-led matrimony discovery and introductions.','♡','VERIFICATION_REQUIRED','Separate consent, profile moderation, safety, fraud controls and sensitive-data privacy review required.','matrimony marriage matchmaking bride groom profiles'],
    ],
    'vehicle-marketplace': [
      ['vehicle-sales','Used & new vehicle listings','Discover verified vehicles offered for sale by owners and dealers.','🚗','VERIFICATION_REQUIRED','Verify seller authority, vehicle identity, registration and disclosure of material history.','vehicle sale used car bike scooter buy sell'],
      ['vehicle-rentals','Vehicle rentals & self-drive hire','Request cars, bikes, vans and commercial vehicle rentals.','🚙','LICENSE_REQUIRED','Verify rental operator, vehicle permits, insurance, registration, fitness and driver eligibility where applicable.','vehicle rental car hire bike rent self drive'],
    ],
    'business-suppliers': [
      ['supplier-directory','Suppliers & wholesale marketplace','Discover verified wholesalers, distributors and local suppliers.','🏭','VERIFICATION_REQUIRED','Verify supplier identity, goods authenticity and applicable trade/quality licences.','supplier wholesale distributor vendor materials'],
      ['business-partnerships','Business partnerships & franchise leads','Connect businesses for partnerships, franchises and collaborations.','🤝','VERIFICATION_REQUIRED','Verify businesses and disclose that introductions are not investment/legal advice or a guaranteed opportunity.','business partnership franchise collaboration investor'],
      ['corporate-procurement','Corporate procurement & vendor requests','Businesses can request quotations from approved suppliers and service vendors.','📋','VERIFICATION_REQUIRED','Business registration, procurement authority and vendor due diligence required.','corporate procurement vendor request B2B'],
    ],
  };
  let order = 1000;
  for (const [parentSlug, services] of Object.entries(serviceGroups)) {
    const parentId = rootIds.get(parentSlug);
    if (!parentId) continue;
    for (const [slug,name,description,icon,launchStatus,eligibilityNote,keywords] of services) {
      insert.run(randomUUID(),slug,name,description,icon,parentId,order++,launchStatus,eligibilityNote,keywords,timestamp,timestamp);
    }
  }
  // Legacy root rows remain for compatibility, but any row with children is a division, never a bookable service.
  db.prepare(`UPDATE service_categories SET launch_status='CATEGORY',
    eligibility_note='Choose an individual service in this division. Individual services carry their own activation requirements.', updated_at=?
    WHERE parent_id IS NULL AND launch_status='AVAILABLE'
    AND EXISTS (SELECT 1 FROM service_categories child WHERE child.parent_id=service_categories.id)`).run(timestamp);
}

export function withTransaction(db, callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function recordAudit(db, { actorUserId = null, action, resourceType, resourceId = null, metadata = {} }) {
  db.prepare(`INSERT INTO audit_logs (id, actor_user_id, action, resource_type, resource_id, metadata_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(randomUUID(), actorUserId, action, resourceType, resourceId, JSON.stringify(metadata), now());
}


export function seedTravelPartners(db) {
  const partners = [
    ['IRCTC_PSP', 'IRCTC authorised PSP / RSP channel', 'TRAIN', 'APPROVED_PSP_B2B_API'],
    ['BUS_DISTRIBUTOR', 'Authorised bus operator or ticket distributor', 'BUS', 'PARTNER_DISTRIBUTION_API'],
    ['RED_BUS_PARTNER', 'redBus partner channel', 'BUS', 'PARTNER_DISTRIBUTION_API'],
    ['AIRLINE_NDC_GDS', 'Airline NDC or accredited GDS channel', 'FLIGHT', 'NDC_OR_GDS_API'],
    ['INDIGO_AGENT', 'IndiGo authorised travel-partner channel', 'FLIGHT', 'AIRLINE_AGENT_API'],
  ];
  const insert = db.prepare(`INSERT INTO travel_partners(code,name,travel_mode,integration_mode,status,status_note,created_at,updated_at)
    VALUES(?,?,?,?, 'PARTNER_REQUIRED','Contract and production credentials not configured.',?,?) ON CONFLICT(code) DO NOTHING`);
  const ts = now();
  for (const partner of partners) insert.run(...partner, ts, ts);
}

export function seedRevenueRules(db) {
  const insert = db.prepare(`INSERT INTO revenue_rules(id,division,provider_commission_bps,customer_fee_paise,collection_mode,enabled,disclosure,updated_at)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(division) DO NOTHING`);
  const ts = now();
  for (const [division, collectionMode, disclosure] of [
    ['SERVICE','TRANSACTION_COMMISSION','Commission and any customer fee must be shown before booking confirmation and charged only after a completed, reconciled service. No fee is collected in this development release.'],
    ['TRAVEL','PARTNER_COMMISSION','Travel partner commission requires written partner authority. Any traveller fee must be separately disclosed and permitted by the partner and applicable rules. Ticket fare is paid through the authorized provider unless a compliant collection arrangement exists.'],
    ['BUSINESS_SUBSCRIPTION','SUBSCRIPTION','Business plan price, renewal terms, cancellation, included usage limits and tax invoice must be shown before purchase.'],
    ['FEATURED_LISTING','SPONSORED_LISTING','Paid placements must be clearly labelled as sponsored and must not masquerade as organic recommendations or buy ranking in organic matches.'],
    ['POOL_PASSENGER','POOL_COMMISSION','Passenger pooling commission is disabled until the State model is authorized. Where the Motor Vehicle Aggregator Guidelines apply to driver-owned vehicles, do not reduce the driver share below the required 80 percent of fare.'],
    ['POOL_GOODS','POOL_COMMISSION','Goods-pooling commission is disabled until local freight, permit, insurance, tax, payment and partner obligations are reviewed and contracted.'],
    ['MEMBERSHIP','SUBSCRIPTION','Optional personal membership must list included benefits, recurring price, renewal date, cancellation and refund terms before activation. Basic discovery and account access should remain available without membership.'],
    ['PAY_PER_USE','PAY_PER_USE','Any per-use platform fee must be shown before the customer confirms a specific completed service or booking; never charge for a search click or silently monetize personal data.'],
  ]) insert.run(randomUUID(), division, 0, 0, collectionMode, 0, disclosure, ts);
}


export function seedPoolingRules(db) {
  const passenger = ['MOTORCYCLE','SCOOTER','AUTO_RICKSHAW','CAR','SUV','ELECTRIC_CAR','VAN','MINIBUS','BUS'];
  const goods = ['VAN','PICKUP','TRUCK','TRACTOR','AGRICULTURAL_MACHINE','CONSTRUCTION_MACHINE','OTHER'];
  const insert = db.prepare(`INSERT INTO pool_market_rules(region_code,pool_kind,vehicle_class,operating_mode,status,created_at,updated_at)
    VALUES('IN-AP',?,?, 'DIRECT_AGGREGATOR','PENDING_LEGAL_REVIEW',?,?) ON CONFLICT(region_code,pool_kind,vehicle_class) DO NOTHING`);
  const ts = now();
  for (const vehicleClass of passenger) insert.run('PASSENGER', vehicleClass, ts, ts);
  for (const vehicleClass of goods) insert.run('GOODS', vehicleClass, ts, ts);
}
