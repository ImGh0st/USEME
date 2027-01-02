import { createCipheriv, createHash, createHmac, randomUUID } from 'node:crypto';
import { withTransaction } from '../../db/database.mjs';

const now = () => new Date().toISOString();
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const VEHICLES = new Set(['MOTORCYCLE','SCOOTER','AUTO_RICKSHAW','CAR','SUV','ELECTRIC_CAR','VAN','MINIBUS','BUS','PICKUP','TRUCK','TRACTOR','AGRICULTURAL_MACHINE','CONSTRUCTION_MACHINE','OTHER']);
const PASSENGER = new Set(['MOTORCYCLE','SCOOTER','AUTO_RICKSHAW','CAR','SUV','ELECTRIC_CAR','VAN','MINIBUS','BUS']);
const GOODS = new Set(['VAN','PICKUP','TRUCK','TRACTOR','AGRICULTURAL_MACHINE','CONSTRUCTION_MACHINE','OTHER']);
const USAGE = new Set(['PRIVATE_NON_TRANSPORT','COMMERCIAL_TRANSPORT','AGRICULTURAL','CONSTRUCTION']);
const DOCS = new Set(['DRIVER_LICENCE','REGISTRATION','MOTOR_INSURANCE','PERMIT','FITNESS','PUC','STATE_POOL_AUTHORIZATION','GOODS_CARRIAGE_PERMIT','GOODS_IN_TRANSIT_INSURANCE']);
const KINDS = new Set(['PASSENGER','GOODS']);
const str = (v, label, max, optional = false) => { const s = String(v ?? '').trim(); if (!optional && !s) throw fail(`${label} is required.`); if (s.length > max) throw fail(`${label} is too long.`); return s; };
const int = (v, label, max) => { const n = Number(v); if (!Number.isSafeInteger(n) || n < 1 || n > max) throw fail(`${label} must be a whole number between 1 and ${max}.`); return n; };
const future = (v) => { const d = new Date(v ?? ''); if (!Number.isFinite(d.getTime()) || d.getTime() <= Date.now()) throw fail('Departure must be a valid future date and time.'); return d.toISOString(); };
const norm = (v) => String(v ?? '').trim().toLocaleLowerCase('en-IN');

export function createPoolingService(db, { sensitiveDataKey = 'DEVELOPMENT-ONLY-KEY-CHANGE-BEFORE-PRODUCTION' } = {}) {
  const configuredKey = String(sensitiveDataKey ?? '');
  if (Buffer.byteLength(configuredKey, 'utf8') < 32 || /(?:development[_\\s-]?only|change[_\\s-]?before[_\\s-]?production|change[_\\s-]?me|replace[_\\s-]?me|placeholder|example|your[_\\s-]?secret)/i.test(configuredKey)) {
    throw new Error('A real non-placeholder SENSITIVE_DATA_KEY of at least 32 UTF-8 bytes is required for pooling records.');
  }
  const key = createHash('sha256').update(configuredKey, 'utf8').digest();
  const seal = (plain) => { const iv = Buffer.from(randomUUID().replaceAll('-', '').slice(0, 24), 'hex'); const c = createCipheriv('aes-256-gcm', key, iv); const body = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]); return `${iv.toString('base64url')}.${c.getAuthTag().toString('base64url')}.${body.toString('base64url')}`; };
  const fingerprint = (plain) => createHmac('sha256', key).update(String(plain)).digest('hex');

  const listRules = (region = 'IN-AP') => db.prepare(`SELECT pool_kind AS poolKind,vehicle_class AS vehicleClass,status,
    CASE WHEN status='ACTIVE' THEN 1 ELSE 0 END AS available FROM pool_market_rules WHERE region_code=? ORDER BY pool_kind,vehicle_class`).all(region.toUpperCase());
  const listAdminRules = () => db.prepare(`SELECT region_code AS regionCode,pool_kind AS poolKind,vehicle_class AS vehicleClass,operating_mode AS operatingMode,status,
    legal_review_reference AS legalReviewReference,transport_authority_reference AS transportAuthorityReference,aggregator_licence_reference AS aggregatorLicenceReference,
    insurance_review_reference AS insuranceReviewReference,review_note AS reviewNote,updated_at AS updatedAt FROM pool_market_rules ORDER BY region_code,pool_kind,vehicle_class`).all();

  function updateRule(adminId, regionIn, kindIn, classIn, input) {
    const region = str(regionIn, 'Region', 12).toUpperCase(), kind = String(kindIn).toUpperCase(), vehicleClass = String(classIn).toUpperCase();
    if (!KINDS.has(kind) || !VEHICLES.has(vehicleClass)) throw fail('Invalid pooling type or vehicle class.');
    const status = String(input.status ?? '').toUpperCase();
    if (!['DISABLED','PENDING_LEGAL_REVIEW','PENDING_AUTHORIZATION','ACTIVE','SUSPENDED'].includes(status)) throw fail('Invalid market status.');
    const operatingMode = String(input.operatingMode ?? 'DIRECT_AGGREGATOR').toUpperCase();
    if (!['DIRECT_AGGREGATOR','INTEROPERABLE_NETWORK'].includes(operatingMode)) throw fail('Invalid operating mode.');
    const legal = str(input.legalReviewReference, 'Legal review reference', 160, true), authority = str(input.transportAuthorityReference, 'Transport authority reference', 160, true);
    const licence = str(input.aggregatorLicenceReference, 'Aggregator licence reference', 160, true), insurance = str(input.insuranceReviewReference, 'Insurance review reference', 160, true);
    const note = str(input.reviewNote, 'Review note', 1000, true);
    if (status === 'ACTIVE' && (!legal || !authority || !insurance || note.length < 40 || !licence)) {
      throw fail('Activation requires legal review, transport-authority authorization, insurance review, a reasoned note and a valid State aggregator licence or written authorization for this operating model.');
    }
    const ts = now();
    const result = db.prepare(`UPDATE pool_market_rules SET operating_mode=?,status=?,legal_review_reference=?,transport_authority_reference=?,aggregator_licence_reference=?,insurance_review_reference=?,review_note=?,updated_at=? WHERE region_code=? AND pool_kind=? AND vehicle_class=?`)
      .run(operatingMode,status,legal,authority,licence,insurance,note,ts,region,kind,vehicleClass);
    if (!result.changes) throw fail('Pooling market rule not found.',404);
    db.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,resource_type,resource_id,metadata_json,created_at) VALUES(?,?,'POOL_MARKET_RULE_UPDATED','pool_market_rule',?,?,?)`)
      .run(randomUUID(),adminId,`${region}:${kind}:${vehicleClass}`,JSON.stringify({status,operatingMode,legal,authority,licence,insurance,note}),ts);
    return { regionCode:region,poolKind:kind,vehicleClass,operatingMode,status,updatedAt:ts };
  }

  function createVehicle(userId, input) {
    const vehicleClass = String(input.vehicleClass ?? '').toUpperCase(), usageType = String(input.usageType ?? '').toUpperCase();
    if (!VEHICLES.has(vehicleClass)) throw fail('Choose a supported vehicle class.');
    if (!USAGE.has(usageType)) throw fail('Choose the registered vehicle-use type.');
    const registration = str(input.registrationNumber,'Registration number',16).replace(/[\s-]/g,'').toUpperCase();
    if (!/^[A-Z]{2}[0-9]{1,2}[A-Z0-9]{1,3}[0-9]{1,4}$/.test(registration)) throw fail('Enter a valid vehicle registration format.');
    const seats = input.seatCapacity === undefined || input.seatCapacity === '' ? null : Number(input.seatCapacity);
    const payload = input.payloadCapacityKg === undefined || input.payloadCapacityKg === '' ? null : Number(input.payloadCapacityKg);
    if (seats !== null && (!Number.isSafeInteger(seats) || seats < 1 || seats > 80)) throw fail('Seat capacity must be between 1 and 80.');
    if (payload !== null && (!Number.isSafeInteger(payload) || payload < 1 || payload > 100000)) throw fail('Payload capacity must be between 1 and 100000 kg.');
    if (PASSENGER.has(vehicleClass) && (!seats || seats < 2)) throw fail('Passenger vehicle capacity must include at least the driver and one passenger.');
    if (GOODS.has(vehicleClass) && !payload) throw fail('Payload capacity in kilograms is required for this vehicle class.');
    const id = randomUUID(), ts = now();
    try {
      db.prepare(`INSERT INTO pool_vehicles(id,owner_user_id,vehicle_class,usage_type,registration_encrypted,registration_fingerprint,registration_last4,seat_capacity,payload_capacity_kg,verification_status,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,'PENDING_REVIEW',?,?)`).run(id,userId,vehicleClass,usageType,seal(registration),fingerprint(registration),registration.slice(-4),seats,payload,ts,ts);
    } catch (e) { if (String(e.message).includes('UNIQUE')) throw fail('This vehicle is already registered on USEME.',409); throw e; }
    return getVehicleForOwner(id,userId);
  }
  function getVehicleForOwner(id,userId) {
    const v = db.prepare(`SELECT id,vehicle_class AS vehicleClass,usage_type AS usageType,registration_last4 AS registrationLast4,seat_capacity AS seatCapacity,payload_capacity_kg AS payloadCapacityKg,verification_status AS verificationStatus,created_at AS createdAt FROM pool_vehicles WHERE id=? AND owner_user_id=?`).get(id,userId);
    if (!v) return null;
    v.documents = db.prepare(`SELECT id,document_type AS documentType,status,review_note AS reviewNote,expires_at AS expiresAt,created_at AS createdAt FROM pool_vehicle_documents WHERE vehicle_id=? ORDER BY document_type`).all(id);
    return v;
  }
  const listMyVehicles = (userId) => db.prepare(`SELECT id,vehicle_class AS vehicleClass,usage_type AS usageType,registration_last4 AS registrationLast4,seat_capacity AS seatCapacity,payload_capacity_kg AS payloadCapacityKg,verification_status AS verificationStatus,created_at AS createdAt FROM pool_vehicles WHERE owner_user_id=? ORDER BY created_at DESC`).all(userId);

  function submitVehicleDocument(userId, vehicleId, input) {
    if (!db.prepare('SELECT id FROM pool_vehicles WHERE id=? AND owner_user_id=?').get(vehicleId,userId)) throw fail('Vehicle not found.',404);
    const type = String(input.documentType ?? '').toUpperCase(); if (!DOCS.has(type)) throw fail('Unsupported vehicle document type.');
    const ref = str(input.privateVaultReference,'Private vault reference',160);
    if (/^https?:\/\//i.test(ref) || /\b\d{10,}\b/.test(ref)) throw fail('Do not submit public URLs or raw document numbers. Use a private vault object reference.');
    const expiry = input.expiresAt ? new Date(input.expiresAt) : null;
    if (expiry && (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now())) throw fail('Document expiry must be a future date.');
    const id = randomUUID(), ts = now();
    db.prepare(`INSERT INTO pool_vehicle_documents(id,vehicle_id,document_type,status,provider_reference,expires_at,created_at,updated_at)
      VALUES(?,?,?,'PENDING_REVIEW',?,?,?,?) ON CONFLICT(vehicle_id,document_type) DO UPDATE SET status='PENDING_REVIEW',provider_reference=excluded.provider_reference,expires_at=excluded.expires_at,review_note='',reviewed_by=NULL,updated_at=excluded.updated_at`)
      .run(id,vehicleId,type,ref,expiry?.toISOString() ?? null,ts,ts);
    db.prepare("UPDATE pool_vehicles SET verification_status='PENDING_REVIEW',updated_at=? WHERE id=?").run(ts,vehicleId);
    return db.prepare(`SELECT id,document_type AS documentType,status,expires_at AS expiresAt FROM pool_vehicle_documents WHERE vehicle_id=? AND document_type=?`).get(vehicleId,type);
  }
  function requiredDocuments(vehicle,kind) {
    const docs = ['DRIVER_LICENCE','REGISTRATION','MOTOR_INSURANCE'];
    if (vehicle.usage_type === 'PRIVATE_NON_TRANSPORT') return [...docs,'STATE_POOL_AUTHORIZATION'];
    const commercial = [...docs,'PERMIT','FITNESS','PUC'];
    if (kind === 'GOODS') commercial.push('GOODS_CARRIAGE_PERMIT','GOODS_IN_TRANSIT_INSURANCE');
    return commercial;
  }
  function vehicleReady(vehicleId,kind) {
    const vehicle = db.prepare('SELECT * FROM pool_vehicles WHERE id=?').get(vehicleId);
    if (!vehicle) return {ready:false,reason:'Vehicle not found.'};
    const rows = db.prepare('SELECT document_type,status,expires_at FROM pool_vehicle_documents WHERE vehicle_id=?').all(vehicleId), docs = new Map(rows.map(d=>[d.document_type,d]));
    const missing = requiredDocuments(vehicle,kind).filter(t=>{const d=docs.get(t);return !d || d.status!=='VERIFIED' || (d.expires_at && Date.parse(d.expires_at)<=Date.now());});
    return {ready:missing.length===0,reason:missing.length?`Vehicle verification pending: ${missing.join(', ')}.`:'',missing};
  }
  function reviewVehicleDocument(adminId,vehicleId,documentId,input) {
    const status = String(input.status??'').toUpperCase(); if (!['VERIFIED','REJECTED','EXPIRED'].includes(status)) throw fail('Review status must be VERIFIED, REJECTED or EXPIRED.');
    const note = str(input.reviewNote,'Review note',1000);
    if (!db.prepare('SELECT id FROM pool_vehicle_documents WHERE id=? AND vehicle_id=?').get(documentId,vehicleId)) throw fail('Vehicle document not found.',404);
    const ts=now(); db.prepare('UPDATE pool_vehicle_documents SET status=?,review_note=?,reviewed_by=?,updated_at=? WHERE id=?').run(status,note,adminId,ts,documentId);
    const rejected=db.prepare("SELECT COUNT(*) AS n FROM pool_vehicle_documents WHERE vehicle_id=? AND status='REJECTED'").get(vehicleId).n;
    const vehicle=db.prepare('SELECT * FROM pool_vehicles WHERE id=?').get(vehicleId);
    const candidateKinds=PASSENGER.has(vehicle.vehicle_class)&&GOODS.has(vehicle.vehicle_class)?['PASSENGER','GOODS']:PASSENGER.has(vehicle.vehicle_class)?['PASSENGER']:['GOODS'];
    const anyModeVerified=candidateKinds.some((kind)=>vehicleReady(vehicleId,kind).ready);
    db.prepare('UPDATE pool_vehicles SET verification_status=?,updated_at=? WHERE id=?').run(rejected?'REJECTED':anyModeVerified?'VERIFIED':'PENDING_REVIEW',ts,vehicleId);
    db.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,resource_type,resource_id,metadata_json,created_at) VALUES(?,?,'POOL_VEHICLE_DOCUMENT_REVIEWED','pool_vehicle_document',?,?,?)`).run(randomUUID(),adminId,documentId,JSON.stringify({vehicleId,status,note}),ts);
    return db.prepare(`SELECT id,document_type AS documentType,status,review_note AS reviewNote,updated_at AS updatedAt FROM pool_vehicle_documents WHERE id=?`).get(documentId);
  }
  const adminListVehicles = () => db.prepare(`SELECT v.id,v.owner_user_id AS ownerUserId,u.display_name AS ownerName,v.vehicle_class AS vehicleClass,v.usage_type AS usageType,v.registration_last4 AS registrationLast4,v.verification_status AS verificationStatus,v.created_at AS createdAt FROM pool_vehicles v JOIN users u ON u.id=v.owner_user_id ORDER BY v.created_at DESC LIMIT 200`).all();
  const adminListDocuments = (vehicleId) => db.prepare(`SELECT id,document_type AS documentType,status,review_note AS reviewNote,expires_at AS expiresAt,created_at AS createdAt FROM pool_vehicle_documents WHERE vehicle_id=? ORDER BY document_type`).all(vehicleId);

  function createTrip(userId,input) {
    const kind=String(input.poolKind??'').toUpperCase(); if(!KINDS.has(kind)) throw fail('Choose passenger or goods pooling.');
    const vehicleId=str(input.vehicleId,'Vehicle',64), vehicle=db.prepare('SELECT * FROM pool_vehicles WHERE id=? AND owner_user_id=?').get(vehicleId,userId);
    if(!vehicle) throw fail('Select a vehicle registered to your account.',404);
    if(kind==='PASSENGER'&&!PASSENGER.has(vehicle.vehicle_class)) throw fail('This vehicle class is not available for passenger pooling.');
    if(kind==='GOODS'&&!GOODS.has(vehicle.vehicle_class)) throw fail('This vehicle class is not available for load pooling.');
    if(kind==='GOODS'&&vehicle.usage_type!=='COMMERCIAL_TRANSPORT') throw fail('Goods pooling is limited to vehicles registered for commercial transport until a separate agricultural/construction legal pathway is approved.');
    const region=String(input.regionCode??'IN-AP').toUpperCase(); if(!/^[A-Z]{2}-[A-Z0-9]{2,5}$/.test(region)) throw fail('Region code is invalid.');
    const rule=db.prepare('SELECT status FROM pool_market_rules WHERE region_code=? AND pool_kind=? AND vehicle_class=?').get(region,kind,vehicle.vehicle_class);
    const verified=vehicleReady(vehicleId,kind), origin=str(input.originArea,'Origin area',140), destination=str(input.destinationArea,'Destination area',140);
    if(norm(origin)===norm(destination)) throw fail('Origin and destination must be different.');
    const departure=future(input.departureAt), notes=str(input.notes,'Trip notes',500,true), mode=String(input.contributionMode??'COST_SHARE').toUpperCase();
    if(!['COST_SHARE','REGULATED_FARE','COMMERCIAL_QUOTE'].includes(mode)) throw fail('Invalid contribution mode.');
    const amount=Number(input.contributionAmountPaise??0), cost=Number(input.estimatedTripCostPaise??0);
    for(const [n,v] of [['Contribution',amount],['Trip cost',cost]]) if(!Number.isSafeInteger(v)||v<0||v>10000000000) throw fail(`${n} must be a valid amount in paise.`);
    if(amount<100) throw fail('Contribution or quote must be at least ₹1.');
    if(mode==='COST_SHARE'&&cost<=0) throw fail('Cost-sharing trips must disclose an estimated total trip cost.');
    if(mode!=='COST_SHARE'&&vehicle.usage_type!=='COMMERCIAL_TRANSPORT') throw fail('Only commercial vehicles may publish regulated fares or commercial quotes.');
    let seats=null,cargo=null;
    if(kind==='PASSENGER') { seats=int(input.seatsOffered,'Seats offered',80); if(seats>=Number(vehicle.seat_capacity??0)) throw fail('Seats offered cannot include the driver or exceed vehicle capacity.'); if(mode==='COST_SHARE'&&amount*seats>cost) throw fail('Passenger contributions cannot exceed the declared estimated trip cost.'); }
    else { cargo=int(input.cargoCapacityKg,'Cargo capacity offered',Number(vehicle.payload_capacity_kg??0)||100000); if(cargo>Number(vehicle.payload_capacity_kg??0)) throw fail('Cargo offered exceeds registered payload capacity.'); if(mode==='COST_SHARE'&&amount*Math.ceil(cargo/100)>cost) throw fail('Shared goods contributions cannot exceed the disclosed trip cost.'); }
    const publishable=Boolean(rule?.status==='ACTIVE'&&verified.ready), status=publishable?'PUBLISHED':'DRAFT';
    const reason=!rule||rule.status!=='ACTIVE'?'This region and vehicle pooling mode is not legally enabled yet.':!verified.ready?verified.reason:'';
    const id=randomUUID(),ts=now();
    db.prepare(`INSERT INTO pool_trips(id,host_user_id,vehicle_id,region_code,pool_kind,vehicle_class,origin_area,destination_area,departure_at,notes,contribution_mode,contribution_amount_paise,estimated_trip_cost_paise,seats_offered,seats_remaining,cargo_capacity_kg,cargo_remaining_kg,status,publication_reason,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,userId,vehicleId,region,kind,vehicle.vehicle_class,origin,destination,departure,notes,mode,amount,cost||null,seats,seats,cargo,cargo,status,reason,ts,ts);
    db.prepare(`INSERT INTO pool_trip_events(id,pool_trip_id,actor_user_id,event_type,metadata_json,created_at) VALUES(?,?,?,'TRIP_CREATED',?,?)`).run(randomUUID(),id,userId,JSON.stringify({status,kind,vehicleClass:vehicle.vehicle_class,region}),ts);
    return getTrip(id,userId,true);
  }
  const tripRow = (id) => db.prepare(`SELECT t.*,u.display_name AS host_name FROM pool_trips t JOIN users u ON u.id=t.host_user_id WHERE t.id=?`).get(id);
  function project(row) { return {id:row.id,hostUserId:row.host_user_id,hostName:row.host_name,vehicleId:row.vehicle_id,regionCode:row.region_code,poolKind:row.pool_kind,vehicleClass:row.vehicle_class,originArea:row.origin_area,destinationArea:row.destination_area,departureAt:row.departure_at,notes:row.notes,contributionMode:row.contribution_mode,contributionAmountPaise:row.contribution_amount_paise,estimatedTripCostPaise:row.estimated_trip_cost_paise,seatsOffered:row.seats_offered,seatsRemaining:row.seats_remaining,cargoCapacityKg:row.cargo_capacity_kg,cargoRemainingKg:row.cargo_remaining_kg,status:row.status,publicationReason:row.publication_reason,createdAt:row.created_at,updatedAt:row.updated_at}; }
  function getTrip(id,viewerId,includeRequests=false) { const row=tripRow(id); if(!row)return null; const trip=project(row); if(includeRequests&&viewerId===row.host_user_id) trip.requests=db.prepare(`SELECT r.id,r.requester_user_id AS requesterUserId,u.display_name AS requesterName,r.quantity,r.message,r.amount_paise AS amountPaise,r.status,r.created_at AS createdAt FROM pool_join_requests r JOIN users u ON u.id=r.requester_user_id WHERE r.pool_trip_id=? ORDER BY r.created_at DESC`).all(id); else if(viewerId) trip.myRequests=db.prepare(`SELECT id,quantity,message,amount_paise AS amountPaise,status,created_at AS createdAt FROM pool_join_requests WHERE pool_trip_id=? AND requester_user_id=? ORDER BY created_at DESC`).all(id,viewerId); return trip; }
  function listTrips({origin='',destination='',date='',kind='',regionCode='IN-AP'}={}) {
    const region = str(regionCode, 'Region', 12).toUpperCase();
    if (!/^[A-Z]{2}-[A-Z0-9]{2,5}$/.test(region)) throw fail('Region code is invalid.');
    const from = str(origin, 'Origin search', 140, true), to = str(destination, 'Destination search', 140, true);
    const filters=["t.status='PUBLISHED'",'t.region_code=?','t.departure_at>?'],args=[region,now()];
    if(from){filters.push('LOWER(t.origin_area) LIKE ?');args.push(`%${norm(from)}%`);}
    if(to){filters.push('LOWER(t.destination_area) LIKE ?');args.push(`%${norm(to)}%`);}
    if(date){if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw fail('Search date must use YYYY-MM-DD.');filters.push('substr(t.departure_at,1,10)=?');args.push(date);}
    if(kind){const k=kind.toUpperCase();if(!KINDS.has(k))throw fail('Invalid pooling kind.');filters.push('t.pool_kind=?');args.push(k);}
    return db.prepare(`SELECT t.*,u.display_name AS host_name FROM pool_trips t JOIN users u ON u.id=t.host_user_id WHERE ${filters.join(' AND ')} ORDER BY t.departure_at LIMIT 100`).all(...args).map(project);
  }
  function listMine(userId) {
    const hosted=db.prepare(`SELECT t.*,u.display_name AS host_name FROM pool_trips t JOIN users u ON u.id=t.host_user_id WHERE t.host_user_id=? ORDER BY t.departure_at DESC LIMIT 100`).all(userId).map((row)=>{
      const trip=project(row);
      trip.requests=db.prepare(`SELECT r.id,r.requester_user_id AS requesterUserId,u.display_name AS requesterName,r.quantity,r.message,r.amount_paise AS amountPaise,r.status,r.created_at AS createdAt FROM pool_join_requests r JOIN users u ON u.id=r.requester_user_id WHERE r.pool_trip_id=? ORDER BY r.created_at DESC`).all(row.id);
      return trip;
    });
    const joined=db.prepare(`SELECT t.*,u.display_name AS host_name,r.id AS req_id,r.quantity AS req_quantity,r.amount_paise AS req_amount,r.status AS req_status FROM pool_join_requests r JOIN pool_trips t ON t.id=r.pool_trip_id JOIN users u ON u.id=t.host_user_id WHERE r.requester_user_id=? ORDER BY r.created_at DESC LIMIT 100`).all(userId).map(r=>({...project(r),myRequest:{id:r.req_id,quantity:r.req_quantity,amountPaise:r.req_amount,status:r.req_status}}));
    return {hosted,joined};
  }
  function requestJoin(userId,tripId,input) { const t=db.prepare('SELECT * FROM pool_trips WHERE id=?').get(tripId); if(!t||t.status!=='PUBLISHED') throw fail('This trip is not accepting pooling requests.',409); if(t.host_user_id===userId) throw fail('You cannot request your own trip.'); const q=int(input.quantity,t.pool_kind==='PASSENGER'?'Seats requested':'Cargo weight in kg',t.pool_kind==='PASSENGER'?12:100000); if(t.pool_kind==='PASSENGER'&&q>t.seats_remaining) throw fail('Not enough seats remain.'); if(t.pool_kind==='GOODS'&&q>t.cargo_remaining_kg) throw fail('Not enough cargo capacity remains.'); const message=str(input.message,'Request message',500,true),amount=t.pool_kind==='PASSENGER'?t.contribution_amount_paise*q:Math.ceil(t.contribution_amount_paise*q/100),id=randomUUID(),ts=now(); try { db.prepare(`INSERT INTO pool_join_requests(id,pool_trip_id,requester_user_id,quantity,message,amount_paise,status,created_at,updated_at) VALUES(?,?,?,?,?,?,'PENDING',?,?)`).run(id,tripId,userId,q,message,amount,ts,ts); } catch(e) { if(String(e.message).includes('UNIQUE'))throw fail('You already requested this trip.',409);throw e;} db.prepare(`INSERT INTO pool_trip_events(id,pool_trip_id,actor_user_id,event_type,metadata_json,created_at) VALUES(?,?,?,'JOIN_REQUESTED',?,?)`).run(randomUUID(),tripId,userId,JSON.stringify({joinRequestId:id,quantity:q}),ts); return {id,tripId,quantity:q,amountPaise:amount,currency:'INR',status:'PENDING',message:'Request sent. No payment is collected and no seat/capacity is reserved until the host accepts and a compliant payment flow is enabled.'}; }
  function respond(userId,tripId,requestId,decision) { const action=String(decision??'').toUpperCase(); if(!['ACCEPT','REJECT'].includes(action)) throw fail('Choose ACCEPT or REJECT.'); return withTransaction(db,()=>{const t=db.prepare('SELECT * FROM pool_trips WHERE id=? AND host_user_id=?').get(tripId,userId);if(!t)throw fail('Trip not found.',404);const r=db.prepare("SELECT * FROM pool_join_requests WHERE id=? AND pool_trip_id=? AND status='PENDING'").get(requestId,tripId);if(!r)throw fail('Pending request not found.',404);const ts=now();if(action==='REJECT')db.prepare("UPDATE pool_join_requests SET status='REJECTED',updated_at=? WHERE id=?").run(ts,requestId);else{if(t.status!=='PUBLISHED')throw fail('Trip has no capacity.',409);if(t.pool_kind==='PASSENGER'){if(r.quantity>t.seats_remaining)throw fail('Not enough seats remain.',409);const n=t.seats_remaining-r.quantity;db.prepare('UPDATE pool_trips SET seats_remaining=?,status=?,updated_at=? WHERE id=?').run(n,n===0?'FULL':'PUBLISHED',ts,tripId);}else{if(r.quantity>t.cargo_remaining_kg)throw fail('Not enough cargo capacity remains.',409);const n=t.cargo_remaining_kg-r.quantity;db.prepare('UPDATE pool_trips SET cargo_remaining_kg=?,status=?,updated_at=? WHERE id=?').run(n,n===0?'FULL':'PUBLISHED',ts,tripId);}db.prepare("UPDATE pool_join_requests SET status='ACCEPTED',updated_at=? WHERE id=?").run(ts,requestId);} db.prepare(`INSERT INTO pool_trip_events(id,pool_trip_id,actor_user_id,event_type,metadata_json,created_at) VALUES(?,?,?,?,?,?)`).run(randomUUID(),tripId,userId,action==='ACCEPT'?'JOIN_ACCEPTED':'JOIN_REJECTED',JSON.stringify({joinRequestId:requestId}),ts);return getTrip(tripId,userId,true);}); }
  function cancel(userId,tripId,reason) { const t=db.prepare('SELECT * FROM pool_trips WHERE id=? AND host_user_id=?').get(tripId,userId);if(!t)throw fail('Trip not found.',404);if(!['DRAFT','PUBLISHED','FULL'].includes(t.status))throw fail('Trip cannot be cancelled.',409);const why=str(reason,'Cancellation reason',300),ts=now();db.prepare("UPDATE pool_trips SET status='CANCELLED',publication_reason=?,updated_at=? WHERE id=?").run(why,ts,tripId);db.prepare("UPDATE pool_join_requests SET status='CANCELLED',updated_at=? WHERE pool_trip_id=? AND status IN ('PENDING','ACCEPTED')").run(ts,tripId);db.prepare(`INSERT INTO pool_trip_events(id,pool_trip_id,actor_user_id,event_type,metadata_json,created_at) VALUES(?,?,?,'TRIP_CANCELLED',?,?)`).run(randomUUID(),tripId,userId,JSON.stringify({reason:why}),ts);return getTrip(tripId,userId,true); }

  return {listRules,listAdminRules,updateRule,createVehicle,getVehicleForOwner,listMyVehicles,submitVehicleDocument,reviewVehicleDocument,adminListVehicles,adminListDocuments,createTrip,getTrip,listTrips,listMine,requestJoin,respond,cancel};
}
