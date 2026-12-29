import { randomUUID } from 'node:crypto';
const now=()=>new Date().toISOString();
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
const required=(v,label,max=120)=>{const s=String(v??'').trim();if(!s)throw fail(`${label} is required.`);if(s.length>max)throw fail(`${label} is too long.`);return s;};
const dateOnly=(v,label)=>{const s=String(v??'');if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw fail(`${label} must use YYYY-MM-DD.`);const d=new Date(`${s}T00:00:00Z`);if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==s)throw fail(`${label} is invalid.`);return s;};

export function createTravelService(db){
  function listPartners(){return db.prepare(`SELECT code,name,travel_mode AS travelMode,integration_mode AS integrationMode,status,last_checked_at AS lastCheckedAt,status_note AS statusNote FROM travel_partners ORDER BY travel_mode,name`).all();}
  function createRequest(userId,input){
    const mode=String(input.travelMode??'').toUpperCase();if(!['TRAIN','BUS','FLIGHT'].includes(mode))throw fail('Choose train, bus or flight.');
    const origin=required(input.origin,'Origin'),destination=required(input.destination,'Destination');if(origin.toLowerCase()===destination.toLowerCase())throw fail('Origin and destination must be different.');
    const departure=dateOnly(input.departureDate,'Departure date');if(departure<now().slice(0,10))throw fail('Departure date cannot be in the past.');
    const ret=input.returnDate?dateOnly(input.returnDate,'Return date'):null;if(ret&&ret<departure)throw fail('Return date cannot be before departure.');
    const adults=Number(input.adults??1),children=Number(input.children??0);if(!Number.isInteger(adults)||adults<1||adults>9||!Number.isInteger(children)||children<0||children>8||adults+children>9)throw fail('Passenger count must be between 1 and 9.');
    const notes=String(input.notes??'').trim();if(notes.length>800)throw fail('Travel notes are too long.');
    if(input.shareWithVerifiedAgencies!==true)throw fail('You must explicitly consent before your route, dates, passenger count and notes are shared with verified travel agencies.');
    const id=randomUUID(),ts=now();db.prepare(`INSERT INTO travel_requests(id,requester_user_id,travel_mode,origin,destination,departure_date,return_date,adults,children,notes,share_with_verified_agencies,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,1,'OPEN',?,?)`).run(id,userId,mode,origin,destination,departure,ret,adults,children,notes,ts,ts);
    db.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,resource_type,resource_id,metadata_json,created_at) VALUES(?,?,'TRAVEL_REQUEST_CREATED','travel_request',?,?,?)`).run(randomUUID(),userId,id,JSON.stringify({travelMode:mode,origin,destination}),ts);
    return getRequestForUser(id,userId);
  }
  function getRequestForUser(id,userId){
    const row=db.prepare(`SELECT id,requester_user_id AS requesterUserId,travel_mode AS travelMode,origin,destination,departure_date AS departureDate,return_date AS returnDate,adults,children,notes,status,selected_offer_id AS selectedOfferId,created_at AS createdAt,updated_at AS updatedAt FROM travel_requests WHERE id=? AND requester_user_id=?`).get(id,userId);
    if(!row)return null;
    row.offers=db.prepare(`SELECT o.id,o.partner_code AS partnerCode,p.name AS partnerName,o.summary,o.fare_paise AS farePaise,o.taxes_paise AS taxesPaise,o.service_fee_paise AS serviceFeePaise,o.total_paise AS totalPaise,o.currency,o.valid_until AS validUntil,o.availability_checked_at AS availabilityCheckedAt,o.cancellation_summary AS cancellationSummary,o.status,o.booking_reference_masked AS bookingReferenceMasked,o.created_at AS createdAt FROM travel_offers o JOIN travel_partners p ON p.code=o.partner_code WHERE o.travel_request_id=? ORDER BY o.total_paise,o.created_at`).all(id);
    row.supportCases=db.prepare(`SELECT id,case_type AS caseType,status,description,resolution_note AS resolutionNote,created_at AS createdAt,updated_at AS updatedAt FROM travel_support_cases WHERE travel_request_id=? AND requester_user_id=? ORDER BY created_at DESC`).all(id,userId);
    return row;
  }
  function listForUser(userId){return db.prepare(`SELECT id,travel_mode AS travelMode,origin,destination,departure_date AS departureDate,return_date AS returnDate,adults,children,status,created_at AS createdAt FROM travel_requests WHERE requester_user_id=? ORDER BY created_at DESC LIMIT 50`).all(userId);}
  function registerAgency(userId,input){
    const name=required(input.agencyName,'Agency name',140),kind=required(input.registrationType,'Registration type',80),ref=required(input.licenseReference,'License or accreditation reference',100);
    const old=db.prepare('SELECT id FROM travel_agencies WHERE user_id=?').get(userId),id=old?.id??randomUUID(),ts=now();
    db.prepare(`INSERT INTO travel_agencies(id,user_id,agency_name,registration_type,license_reference,verification_status,created_at,updated_at) VALUES(?,?,?,?,?,'PENDING_REVIEW',?,?) ON CONFLICT(user_id) DO UPDATE SET agency_name=excluded.agency_name,registration_type=excluded.registration_type,license_reference=excluded.license_reference,verification_status='PENDING_REVIEW',updated_at=excluded.updated_at`).run(id,userId,name,kind,ref,ts,ts);
    return db.prepare(`SELECT id,agency_name AS agencyName,registration_type AS registrationType,verification_status AS verificationStatus,created_at AS createdAt FROM travel_agencies WHERE user_id=?`).get(userId);
  }
  function listAgentRequests(userId){const agency=db.prepare('SELECT verification_status FROM travel_agencies WHERE user_id=?').get(userId);if(!agency||agency.verification_status!=='VERIFIED')throw fail('A verified travel-agent profile is required.',403);return db.prepare(`SELECT id,travel_mode AS travelMode,origin,destination,departure_date AS departureDate,return_date AS returnDate,adults,children,notes,status,created_at AS createdAt FROM travel_requests WHERE share_with_verified_agencies=1 AND status IN ('OPEN','QUOTES_AVAILABLE') ORDER BY departure_date ASC LIMIT 100`).all();}
  function submitOffer(userId,requestId,input){
    const agency=db.prepare('SELECT id FROM travel_agencies WHERE user_id=? AND verification_status=\'VERIFIED\'').get(userId);if(!agency)throw fail('A verified travel-agent profile is required.',403);
    const request=db.prepare('SELECT * FROM travel_requests WHERE id=?').get(requestId);if(!request||request.share_with_verified_agencies!==1||!['OPEN','QUOTES_AVAILABLE'].includes(request.status))throw fail('This travel request is not accepting offers.',409);
    const code=required(input.partnerCode,'Booking partner',60).toUpperCase(),partner=db.prepare('SELECT * FROM travel_partners WHERE code=? AND travel_mode=?').get(code,request.travel_mode);if(!partner||partner.status!=='ACTIVE')throw fail('This booking partner has not completed USEME onboarding and authorization.',409);
    const summary=required(input.summary,'Itinerary summary',1000),fare=Number(input.farePaise),tax=Number(input.taxesPaise??0),fee=Number(input.serviceFeePaise??0);
    for(const [label,value] of [['Fare',fare],['Taxes',tax],['Service fee',fee]])if(!Number.isSafeInteger(value)||value<0||value>10000000000)throw fail(`${label} is invalid.`);
    if(fare<=0)throw fail('Fare must be greater than zero.');
    const checked=new Date(input.availabilityCheckedAt??''),expiry=new Date(input.validUntil??'');if(!Number.isFinite(checked.getTime())||checked.getTime()>Date.now()+60000)throw fail('A valid availability-check time is required.');if(!Number.isFinite(expiry.getTime())||expiry.getTime()<=Date.now()||expiry.getTime()>Date.now()+86400000)throw fail('Offer expiry must be within the next 24 hours.');
    const cancellation=required(input.cancellationSummary,'Cancellation and refund conditions',1000),total=fare+tax+fee,id=randomUUID(),ts=now();
    db.prepare(`INSERT INTO travel_offers(id,travel_request_id,agency_id,partner_code,summary,fare_paise,taxes_paise,service_fee_paise,total_paise,currency,availability_checked_at,valid_until,cancellation_summary,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'INR',?,?,?,'OFFERED',?,?)`).run(id,requestId,agency.id,code,summary,fare,tax,fee,total,checked.toISOString(),expiry.toISOString(),cancellation,ts,ts);
    db.prepare("UPDATE travel_requests SET status='QUOTES_AVAILABLE',updated_at=? WHERE id=?").run(ts,requestId);
    return {id,requestId,partnerCode:code,summary,farePaise:fare,taxesPaise:tax,serviceFeePaise:fee,totalPaise:total,currency:'INR',availabilityCheckedAt:checked.toISOString(),validUntil:expiry.toISOString(),cancellationSummary:cancellation,status:'OFFERED'};
  }
  function selectOffer(userId,requestId,offerId){
    const request=db.prepare('SELECT * FROM travel_requests WHERE id=? AND requester_user_id=?').get(requestId,userId);if(!request)throw fail('Travel request not found.',404);
    const offer=db.prepare('SELECT * FROM travel_offers WHERE id=? AND travel_request_id=?').get(offerId,requestId);if(!offer||offer.status!=='OFFERED')throw fail('Travel offer is not available.',404);if(new Date(offer.valid_until).getTime()<=Date.now())throw fail('This fare quote has expired. Ask the agent to recheck availability.',409);
    const ts=now();db.prepare("UPDATE travel_offers SET status=CASE WHEN id=? THEN 'SELECTED' ELSE 'NOT_SELECTED' END,updated_at=? WHERE travel_request_id=? AND status='OFFERED'").run(offerId,ts,requestId);
    db.prepare("UPDATE travel_requests SET selected_offer_id=?,status='BOOKING_IN_PROGRESS',updated_at=? WHERE id=?").run(offerId,ts,requestId);return getRequestForUser(requestId,userId);
  }
  function confirmExternalBooking(userId,requestId,input){
    const agency=db.prepare("SELECT id FROM travel_agencies WHERE user_id=? AND verification_status='VERIFIED'").get(userId);if(!agency)throw fail('A verified travel-agent profile is required.',403);
    const req=db.prepare('SELECT * FROM travel_requests WHERE id=?').get(requestId);if(!req||!req.selected_offer_id)throw fail('No offer has been selected for this request.',409);
    const offer=db.prepare("SELECT * FROM travel_offers WHERE id=? AND agency_id=? AND status='SELECTED'").get(req.selected_offer_id,agency.id);if(!offer)throw fail('This booking is not assigned to your agency.',403);
    const ref=required(input.bookingReference,'Provider booking reference',100),masked=ref.length>5?`${ref.slice(0,2)}•••${ref.slice(-3)}`:'•••••',ts=now();
    db.prepare("UPDATE travel_offers SET status='AGENT_REPORTED',booking_reference_masked=?,updated_at=? WHERE id=?").run(masked,ts,offer.id);db.prepare("UPDATE travel_requests SET status='BOOKING_REPORTED',updated_at=? WHERE id=?").run(ts,requestId);
    return {requestId,status:'BOOKING_REPORTED',bookingReferenceMasked:masked,message:'The agent reported that they booked through the external partner. USEME has not independently validated ticket issuance; check the official provider confirmation.'};
  }
  function openSupportCase(userId,requestId,input){
    const request=db.prepare('SELECT id,status FROM travel_requests WHERE id=? AND requester_user_id=?').get(requestId,userId);
    if(!request)throw fail('Travel request not found.',404);
    const type=String(input.caseType??'').toUpperCase();if(!['CHANGE','CANCELLATION','REFUND','TICKET_CORRECTION','OTHER'].includes(type))throw fail('Choose a valid travel support case type.');
    const description=required(input.description,'Case details',1000),id=randomUUID(),ts=now();
    db.prepare(`INSERT INTO travel_support_cases(id,travel_request_id,requester_user_id,case_type,description,status,created_at,updated_at) VALUES(?,?,?,?,?,'OPEN',?,?)`).run(id,requestId,userId,type,description,ts,ts);
    if(['CANCELLATION','REFUND'].includes(type))db.prepare("UPDATE travel_requests SET status='REFUND_SUPPORT',updated_at=? WHERE id=?").run(ts,requestId);
    db.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,resource_type,resource_id,metadata_json,created_at) VALUES(?,?,'TRAVEL_SUPPORT_CASE_OPENED','travel_support_case',?,?,?)`).run(randomUUID(),userId,id,JSON.stringify({caseType:type}),ts);
    return {id,requestId,caseType:type,status:'OPEN',message:'Travel support case opened. Ticket cancellation/refund is not submitted to the provider until an authorized agent processes it.'};
  }
  function adminListSupportCases(){return db.prepare(`SELECT c.id,c.travel_request_id AS travelRequestId,c.requester_user_id AS requesterUserId,u.display_name AS requesterName,c.case_type AS caseType,c.description,c.status,c.resolution_note AS resolutionNote,c.created_at AS createdAt FROM travel_support_cases c JOIN users u ON u.id=c.requester_user_id ORDER BY c.created_at DESC LIMIT 200`).all();}
  function adminUpdateSupportCase(adminId,id,status,note=''){
    if(!['OPEN','IN_REVIEW','WAITING_FOR_PARTNER','RESOLVED','REJECTED'].includes(status))throw fail('Invalid support case status.');
    if(!db.prepare('SELECT id FROM travel_support_cases WHERE id=?').get(id))throw fail('Travel support case not found.',404);
    const ts=now();db.prepare('UPDATE travel_support_cases SET status=?,resolution_note=?,updated_at=? WHERE id=?').run(status,String(note).slice(0,1200),ts,id);
    db.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,resource_type,resource_id,metadata_json,created_at) VALUES(?,?,'TRAVEL_SUPPORT_CASE_UPDATED','travel_support_case',?,?,?)`).run(randomUUID(),adminId,id,JSON.stringify({status}),ts);return {id,status};
  }
  function adminListAgencies(){return db.prepare(`SELECT id,user_id AS userId,agency_name AS agencyName,registration_type AS registrationType,license_reference AS licenseReference,verification_status AS verificationStatus,created_at AS createdAt FROM travel_agencies ORDER BY created_at DESC`).all();}
  function adminVerifyAgency(adminId,id,status,verificationNote=''){if(!['PENDING_REVIEW','VERIFIED','REJECTED','SUSPENDED'].includes(status))throw fail('Invalid travel agency status.');if(!db.prepare('SELECT id FROM travel_agencies WHERE id=?').get(id))throw fail('Travel agency not found.',404);const note=String(verificationNote??'').trim().slice(0,1000);if(status!=='PENDING_REVIEW'&&note.length<12)throw fail('A meaningful verification decision note is required.');const ts=now();db.prepare('UPDATE travel_agencies SET verification_status=?,verification_note=?,updated_at=? WHERE id=?').run(status,note,ts,id);db.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,resource_type,resource_id,metadata_json,created_at) VALUES(?,?,'TRAVEL_AGENCY_STATUS_UPDATED','travel_agency',?,?,?)`).run(randomUUID(),adminId,id,JSON.stringify({status,verificationNote:note}),ts);return {id,verificationStatus:status,verificationNote:note};}
  function adminUpdatePartner(adminId,code,input){const status=String(input.status??'').toUpperCase();if(!['PARTNER_REQUIRED','PENDING_REVIEW','ACTIVE','SUSPENDED'].includes(status))throw fail('Invalid partner status.');if(!db.prepare('SELECT code FROM travel_partners WHERE code=?').get(code))throw fail('Travel partner not found.',404);const note=String(input.statusNote??'').trim().slice(0,500);if(status==='ACTIVE'&&(input.authorizationConfirmed!==true||note.length<12))throw fail('Activation requires explicit authority confirmation and a meaningful contract/credential review note.');const ts=now();db.prepare('UPDATE travel_partners SET status=?,status_note=?,last_checked_at=?,updated_at=? WHERE code=?').run(status,note,ts,ts,code);db.prepare(`INSERT INTO audit_logs(id,actor_user_id,action,resource_type,resource_id,metadata_json,created_at) VALUES(?,?,'TRAVEL_PARTNER_STATUS_UPDATED','travel_partner',?,?,?)`).run(randomUUID(),adminId,code,JSON.stringify({status,statusNote:note}),ts);return {code,status,statusNote:note};}
  return {listPartners,createRequest,getRequestForUser,listForUser,registerAgency,listAgentRequests,submitOffer,selectOffer,confirmExternalBooking,openSupportCase,adminListSupportCases,adminUpdateSupportCase,adminListAgencies,adminVerifyAgency,adminUpdatePartner};
}
