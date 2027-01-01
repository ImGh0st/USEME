import { randomUUID } from 'node:crypto';
import { recordAudit, withTransaction } from '../../db/database.mjs';
import { AuthError } from '../auth/service.mjs';
import { getCurrencyMinorUnits, parseAmountToMinorUnits } from '../global-markets/money.mjs';
import { normalizeCurrencyCode } from '../global-markets/regional-preferences.mjs';

const now = () => new Date().toISOString();
const ACTIVE_REQUEST_STATES = new Set(['REQUESTED', 'MATCHING', 'OFFERS_RECEIVED']);
const TRANSITIONS = {
  CONFIRMED: new Set(['EN_ROUTE', 'CANCELLED']),
  EN_ROUTE: new Set(['ARRIVED', 'CANCELLED']),
  ARRIVED: new Set(['INSPECTION', 'IN_PROGRESS', 'CANCELLED']),
  INSPECTION: new Set(['AWAITING_APPROVAL', 'IN_PROGRESS', 'CANCELLED']),
  IN_PROGRESS: new Set(['COMPLETED', 'CANCELLED']),
};
const CANCELABLE_STATES = new Set(['REQUESTED','MATCHING','OFFERS_RECEIVED','CONFIRMED','EN_ROUTE','ARRIVED','INSPECTION','AWAITING_APPROVAL','IN_PROGRESS']);

const MAX_QUOTE_MAJOR_UNITS = 1_000_000;

function readMinorAmount(input, currency, legacyField, label) {
  const normalizedCurrency = normalizeCurrencyCode(currency);
  const parseIntegerMinor = (value) => {
    if (typeof value === 'number' && Number.isSafeInteger(value)) return value;
    if (typeof value === 'string' && /^(?:0|[1-9][0-9]*)$/.test(value)) {
      const parsed = Number(value);
      if (Number.isSafeInteger(parsed)) return parsed;
    }
    throw new AuthError(label + ' must be a safe integer number of minor units.');
  };
  let amount;
  if (input.amountMinor !== undefined) {
    amount = parseIntegerMinor(input.amountMinor);
  } else if (input.amount !== undefined) {
    try { amount = parseAmountToMinorUnits(input.amount, normalizedCurrency); }
    catch (error) { throw new AuthError(error.message); }
  } else if (input[legacyField] !== undefined && normalizedCurrency === 'INR') {
    amount = parseIntegerMinor(input[legacyField]);
  } else {
    throw new AuthError('Provide ' + label + ' as amountMinor or a decimal amount in ' + normalizedCurrency + '.');
  }
  const maximum = MAX_QUOTE_MAJOR_UNITS * (10 ** getCurrencyMinorUnits(normalizedCurrency));
  if (!Number.isSafeInteger(amount) || amount < 1 || amount > maximum) {
    throw new AuthError(label + ' must be a positive integer number of ' + normalizedCurrency + ' minor units within the allowed limit.');
  }
  if (input.currency !== undefined) {
    let declaredCurrency;
    try { declaredCurrency = normalizeCurrencyCode(input.currency); }
    catch { throw new AuthError('Quotation currency must be a supported ISO 4217 code.'); }
    if (declaredCurrency !== normalizedCurrency) throw new AuthError('Quotation currency must match the booking currency (' + normalizedCurrency + ').');
  }
  return amount;
}


export function createBookingService(db) {
  function createBooking(customerId, input) {
    const categoryId = String(input.categoryId ?? '');
    const title = String(input.title ?? '').trim();
    const description = String(input.description ?? '').trim();
    const serviceAddress = String(input.serviceAddress ?? '').trim();
    const urgency = String(input.urgency ?? 'NORMAL').toUpperCase();
    if (title.length < 5 || title.length > 120) throw new AuthError('Describe the service in 5–120 characters.');
    if (description.length > 2000) throw new AuthError('Description must be 2,000 characters or less.');
    if (serviceAddress.length < 5 || serviceAddress.length > 300) throw new AuthError('Enter a service address between 5 and 300 characters.');
    if (!['LOW', 'NORMAL', 'HIGH', 'EMERGENCY'].includes(urgency)) throw new AuthError('Choose a valid urgency.');
    const category = db.prepare(`SELECT sc.id, sc.slug, sc.launch_status AS launchStatus, sc.eligibility_note AS eligibilityNote
      FROM service_categories sc LEFT JOIN service_categories parent ON parent.id=sc.parent_id
      WHERE sc.id = ? AND sc.active = 1 AND (sc.parent_id IS NULL OR parent.active=1)`).get(categoryId);
    if (!category) throw new AuthError('Select an available service category.');
    if (category.launchStatus !== 'AVAILABLE') {
      const guidance = category.eligibilityNote ? ` ${category.eligibilityNote}` : '';
      throw new AuthError(`Bookings for this service are not open yet (${category.launchStatus.replaceAll('_',' ').toLowerCase()}).${guidance} Use “Notify me” to register your interest.`, 409);
    }
    const latitude = input.latitude == null || input.latitude === '' ? null : Number(input.latitude);
    const longitude = input.longitude == null || input.longitude === '' ? null : Number(input.longitude);
    if ((latitude === null) !== (longitude === null) || (latitude !== null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180))) {
      throw new AuthError('Location coordinates are invalid.');
    }
    const id = randomUUID();
    const timestamp = now();
    let currency = 'INR';
    const regional = db.prepare('SELECT currency FROM regional_preferences WHERE user_id = ?').get(customerId);
    try { currency = normalizeCurrencyCode(regional?.currency ?? 'INR'); }
    catch { throw new AuthError('Your preferred transaction currency is invalid. Update regional preferences before booking.'); }
    withTransaction(db, () => {
      db.prepare(`INSERT INTO bookings (id, customer_user_id, category_id, title, description, service_address,
        latitude, longitude, urgency, status, currency, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'REQUESTED', ?, ?, ?)`)
        .run(id, customerId, categoryId, title, description, serviceAddress, latitude, longitude, urgency, currency, timestamp, timestamp);
      db.prepare(`INSERT INTO booking_events (id, booking_id, actor_user_id, event_type, to_status, note, created_at)
        VALUES (?, ?, ?, 'BOOKING_CREATED', 'REQUESTED', '', ?)`).run(randomUUID(), id, customerId, timestamp);
      recordAudit(db, { actorUserId: customerId, action: 'BOOKING_CREATED', resourceType: 'booking', resourceId: id, metadata: { categoryId, urgency } });
    });
    return getBooking(id, customerId, true);
  }

  function getBooking(id, viewerId, includePrivate = false) {
    const booking = db.prepare(`SELECT b.id, b.customer_user_id AS customerUserId, b.worker_user_id AS workerUserId,
      b.category_id AS categoryId, b.title, b.description, b.service_address AS serviceAddress, b.latitude, b.longitude,
      b.urgency, b.status, b.agreed_amount_minor AS agreedAmountMinor,
      CASE WHEN b.currency = 'INR' THEN b.agreed_amount_minor ELSE NULL END AS agreedAmountPaise, b.currency,
      b.created_at AS createdAt, b.updated_at AS updatedAt, sc.name AS categoryName,
      customer.display_name AS customerName, worker.display_name AS workerName
      FROM bookings b JOIN service_categories sc ON sc.id = b.category_id
      JOIN users customer ON customer.id = b.customer_user_id
      LEFT JOIN users worker ON worker.id = b.worker_user_id WHERE b.id = ?`).get(id);
    if (!booking) return null;
    const isOwner = booking.customerUserId === viewerId;
    const isAssignedWorker = booking.workerUserId === viewerId;
    const hasOffer = !!db.prepare('SELECT id FROM booking_offers WHERE booking_id = ? AND worker_user_id = ?').get(id, viewerId);
    const isWorker = isAssignedWorker || hasOffer;
    if (!isOwner && !isWorker && !includePrivate) throw new AuthError('You do not have access to this booking.', 403);
    booking.offers = db.prepare(`SELECT bo.id, bo.worker_user_id AS workerUserId, u.display_name AS workerName,
      bo.message, bo.amount_minor AS amountMinor,
      CASE WHEN bo.currency = 'INR' THEN bo.amount_minor ELSE NULL END AS amountPaise,
      bo.currency, bo.estimated_minutes AS estimatedMinutes,
      bo.estimated_min_minutes AS estimatedMinMinutes, bo.estimated_max_minutes AS estimatedMaxMinutes, bo.status, bo.created_at AS createdAt
      FROM booking_offers bo JOIN users u ON u.id = bo.worker_user_id WHERE bo.booking_id = ? ORDER BY bo.created_at`).all(id)
      .map((offer) => ({ ...offer, lineItems: db.prepare(`SELECT id, item_type AS itemType, description,
        amount_minor AS amountMinor, sort_order AS sortOrder FROM booking_offer_line_items WHERE offer_id = ? ORDER BY sort_order`).all(offer.id)
        .map((item) => ({ ...item, amountPaise: offer.currency === 'INR' ? item.amountMinor : null, currency: offer.currency })) }));
    booking.events = db.prepare(`SELECT event_type AS eventType, from_status AS fromStatus, to_status AS toStatus,
      note, created_at AS createdAt FROM booking_events WHERE booking_id = ? ORDER BY created_at`).all(id);
    booking.changeRequests = db.prepare(`SELECT cr.id, cr.worker_user_id AS workerUserId, cr.description,
      cr.additional_amount_minor AS additionalAmountMinor,
      CASE WHEN b.currency = 'INR' THEN cr.additional_amount_minor ELSE NULL END AS additionalAmountPaise,
      b.currency, cr.resume_status AS resumeStatus, cr.status,
      cr.created_at AS createdAt, cr.responded_at AS respondedAt
      FROM booking_change_requests cr JOIN bookings b ON b.id = cr.booking_id
      WHERE cr.booking_id = ? ORDER BY cr.created_at`).all(id);
    booking.reviews = db.prepare(`SELECT r.id, r.reviewer_user_id AS reviewerUserId,
      r.reviewee_user_id AS revieweeUserId, r.overall_rating AS overallRating,
      r.comment, r.status, r.created_at AS createdAt, reviewer.display_name AS reviewerName,
      reviewee.display_name AS revieweeName FROM reviews r
      JOIN users reviewer ON reviewer.id = r.reviewer_user_id
      JOIN users reviewee ON reviewee.id = r.reviewee_user_id
      WHERE r.booking_id = ? AND r.status = 'PUBLISHED' ORDER BY r.created_at`).all(id);
    if (!isOwner && !includePrivate) {
      delete booking.customerUserId;
      if (!isAssignedWorker) {
        booking.serviceAddress = 'Exact location shared after provider assignment.';
        booking.customerName = 'Customer';
        delete booking.latitude;
        delete booking.longitude;
      }
      booking.offers = booking.offers
        .filter((offer) => offer.workerUserId === viewerId)
        .map(({ workerUserId, ...offer }) => offer);
    }
    return booking;
  }

  function listForUser(userId) {
    return db.prepare(`SELECT b.id, b.title, b.description, b.status, b.urgency,
      CASE WHEN b.customer_user_id = ? OR b.worker_user_id = ? THEN b.service_address ELSE 'Exact location shared after provider assignment.' END AS serviceAddress,
      b.agreed_amount_minor AS agreedAmountMinor, CASE WHEN b.currency = 'INR' THEN b.agreed_amount_minor ELSE NULL END AS agreedAmountPaise, b.currency, b.created_at AS createdAt,
      sc.name AS categoryName,
      CASE WHEN b.customer_user_id = ? OR b.worker_user_id = ? THEN customer.display_name ELSE 'Customer' END AS customerName,
      worker.display_name AS workerName,
      CASE WHEN b.customer_user_id = ? THEN 'CUSTOMER' ELSE 'WORKER' END AS relation
      FROM bookings b JOIN service_categories sc ON sc.id = b.category_id
      JOIN users customer ON customer.id = b.customer_user_id
      LEFT JOIN users worker ON worker.id = b.worker_user_id
      WHERE b.customer_user_id = ? OR b.worker_user_id = ? OR EXISTS
        (SELECT 1 FROM booking_offers bo WHERE bo.booking_id = b.id AND bo.worker_user_id = ?)
      ORDER BY b.created_at DESC LIMIT 100`).all(userId, userId, userId, userId, userId, userId, userId, userId);
  }

  function submitOffer(workerId, bookingId, input) {
    const booking = db.prepare('SELECT id, category_id AS categoryId, status, currency, customer_user_id AS customerId FROM bookings WHERE id = ?').get(bookingId);
    if (!booking) throw new AuthError('Booking not found.', 404);
    if (!ACTIVE_REQUEST_STATES.has(booking.status)) throw new AuthError('This request is no longer accepting quotations.', 409);
    if (booking.customerId === workerId) throw new AuthError('You cannot quote on your own request.', 403);
    if (!db.prepare('SELECT 1 FROM worker_services WHERE worker_user_id = ? AND category_id = ?').get(workerId, booking.categoryId)) {
      throw new AuthError('Add this service to your worker profile before quoting.', 403);
    }
    if (input.currency !== undefined) {
      let quotationCurrency;
      try { quotationCurrency = normalizeCurrencyCode(input.currency); }
      catch { throw new AuthError('Quotation currency must be a supported ISO 4217 code.'); }
      if (quotationCurrency !== booking.currency) throw new AuthError('Quotation currency must match the booking currency (' + booking.currency + ').');
    }
    const allowedLineTypes = new Set(['INSPECTION','LABOUR','PARTS','TRAVEL','TAX','OTHER']);
    if (!Array.isArray(input.lineItems) || input.lineItems.length < 1 || input.lineItems.length > 8) {
      throw new AuthError('Provide between one and eight itemised quotation lines.');
    }
    const lineItems = input.lineItems.map((item) => {
      const itemType = String(item.itemType ?? '').toUpperCase();
      const description = String(item.description ?? '').trim().slice(0, 160);
      if (!allowedLineTypes.has(itemType)) throw new AuthError('Each quotation line needs a valid type.');
      if (description.length < 3) throw new AuthError('Describe every quotation line in at least three characters.');
      const amountMinor = readMinorAmount(item, booking.currency, 'amountPaise', 'Each quotation line');
      return { itemType, description, amountMinor, amountPaise: amountMinor };
    });
    const amountMinor = lineItems.reduce((sum, item) => sum + item.amountMinor, 0);
    const maximum = MAX_QUOTE_MAJOR_UNITS * (10 ** getCurrencyMinorUnits(booking.currency));
    if (!Number.isSafeInteger(amountMinor) || amountMinor > maximum) throw new AuthError('Quotation total is above the allowed limit.');
    const legacyMinutes = input.estimatedMinutes == null || input.estimatedMinutes === '' ? null : Number(input.estimatedMinutes);
    const minInput = input.estimatedMinMinutes == null || input.estimatedMinMinutes === '' ? legacyMinutes : Number(input.estimatedMinMinutes);
    const maxInput = input.estimatedMaxMinutes == null || input.estimatedMaxMinutes === '' ? legacyMinutes : Number(input.estimatedMaxMinutes);
    const estimatedMinMinutes = minInput;
    const estimatedMaxMinutes = maxInput;
    const estimatedMinutes = estimatedMinMinutes !== null && estimatedMaxMinutes !== null && estimatedMinMinutes === estimatedMaxMinutes ? estimatedMinMinutes : null;
    const message = String(input.message ?? '').trim().slice(0, 1000);
    for (const [label, value] of [['minimum', estimatedMinMinutes], ['maximum', estimatedMaxMinutes]]) {
      if (value !== null && (!Number.isInteger(value) || value < 1 || value > 10080)) throw new AuthError(`Estimated ${label} time must be between 1 minute and 7 days.`);
    }
    if ((estimatedMinMinutes === null) !== (estimatedMaxMinutes === null)) throw new AuthError('Provide both ends of the estimated time range, or leave both blank.');
    if (estimatedMinMinutes !== null && estimatedMaxMinutes < estimatedMinMinutes) throw new AuthError('Maximum estimated time must be greater than or equal to the minimum.');
    if (db.prepare('SELECT id FROM booking_offers WHERE booking_id = ? AND worker_user_id = ?').get(bookingId, workerId)) throw new AuthError('You have already submitted a quotation for this request.', 409);
    const offerId = randomUUID();
    const timestamp = now();
    withTransaction(db, () => {
      const legacyAmountPaise = booking.currency === 'INR' ? amountMinor : 0;
      db.prepare(`INSERT INTO booking_offers (id, booking_id, worker_user_id, message, amount_paise, amount_minor, currency, estimated_minutes, estimated_min_minutes, estimated_max_minutes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(offerId, bookingId, workerId, message, legacyAmountPaise, amountMinor, booking.currency, estimatedMinutes, estimatedMinMinutes, estimatedMaxMinutes, timestamp);
      const insertLine = db.prepare(`INSERT INTO booking_offer_line_items
        (id, offer_id, item_type, description, amount_paise, amount_minor, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
      lineItems.forEach((item, index) => insertLine.run(randomUUID(), offerId, item.itemType, item.description,
        booking.currency === 'INR' ? item.amountMinor : 0, item.amountMinor, index, timestamp));
      db.prepare(`UPDATE bookings SET status = 'OFFERS_RECEIVED', updated_at = ? WHERE id = ? AND status IN ('REQUESTED','MATCHING','OFFERS_RECEIVED')`)
        .run(timestamp, bookingId);
      db.prepare(`INSERT INTO booking_events (id, booking_id, actor_user_id, event_type, from_status, to_status, created_at)
        VALUES (?, ?, ?, 'OFFER_SUBMITTED', ?, 'OFFERS_RECEIVED', ?)`).run(randomUUID(), bookingId, workerId, booking.status, timestamp);
      recordAudit(db, { actorUserId: workerId, action: 'BOOKING_OFFER_SUBMITTED', resourceType: 'booking', resourceId: bookingId, metadata: { offerId, amountMinor, currency: booking.currency, lineItemCount: lineItems.length } });
    });
    const offer = db.prepare(`SELECT id, booking_id AS bookingId, amount_minor AS amountMinor,
      CASE WHEN currency = 'INR' THEN amount_minor ELSE NULL END AS amountPaise, currency,
      estimated_minutes AS estimatedMinutes, estimated_min_minutes AS estimatedMinMinutes,
      estimated_max_minutes AS estimatedMaxMinutes, status, created_at AS createdAt FROM booking_offers WHERE id = ?`).get(offerId);
    offer.lineItems = db.prepare('SELECT id, item_type AS itemType, description, amount_minor AS amountMinor, sort_order AS sortOrder FROM booking_offer_line_items WHERE offer_id = ? ORDER BY sort_order')
      .all(offerId).map((item) => ({ ...item, amountPaise: offer.currency === 'INR' ? item.amountMinor : null, currency: offer.currency }));
    return offer;
  }

  function selectOffer(customerId, bookingId, offerId) {
    const booking = db.prepare('SELECT customer_user_id AS customerId, status, currency FROM bookings WHERE id = ?').get(bookingId);
    if (!booking) throw new AuthError('Booking not found.', 404);
    if (booking.customerId !== customerId) throw new AuthError('Only the customer who created this request can select an offer.', 403);
    if (!ACTIVE_REQUEST_STATES.has(booking.status)) throw new AuthError('This request cannot accept an offer in its current state.', 409);
    const offer = db.prepare('SELECT id, worker_user_id AS workerId, amount_minor AS amountMinor FROM booking_offers WHERE id = ? AND booking_id = ? AND status = ?').get(offerId, bookingId, 'PENDING');
    if (!offer) throw new AuthError('Quotation not found or no longer available.', 404);
    const timestamp = now();
    withTransaction(db, () => {
      db.prepare("UPDATE booking_offers SET status = 'REJECTED' WHERE booking_id = ? AND status = 'PENDING'").run(bookingId);
      db.prepare("UPDATE booking_offers SET status = 'SELECTED' WHERE id = ?").run(offerId);
      db.prepare(`UPDATE bookings SET worker_user_id = ?, selected_offer_id = ?,
        agreed_amount_paise = CASE WHEN currency = 'INR' THEN ? ELSE NULL END, agreed_amount_minor = ?,
        status = 'CONFIRMED', updated_at = ? WHERE id = ?`)
        .run(offer.workerId, offer.id, offer.amountMinor, offer.amountMinor, timestamp, bookingId);
      db.prepare(`INSERT INTO booking_events (id, booking_id, actor_user_id, event_type, from_status, to_status, note, created_at)
        VALUES (?, ?, ?, 'OFFER_ACCEPTED', ?, 'CONFIRMED', 'Customer selected a quotation.', ?)`)
        .run(randomUUID(), bookingId, customerId, booking.status, timestamp);
      recordAudit(db, { actorUserId: customerId, action: 'BOOKING_OFFER_SELECTED', resourceType: 'booking', resourceId: bookingId, metadata: { offerId, workerId: offer.workerId } });
    });
    return getBooking(bookingId, customerId, true);
  }

  function submitChangeRequest(workerId, bookingId, input) {
    const booking = db.prepare(`SELECT worker_user_id AS workerId, status, currency FROM bookings WHERE id = ?`).get(bookingId);
    if (!booking) throw new AuthError('Booking not found.', 404);
    if (booking.workerId !== workerId) throw new AuthError('Only the assigned worker can request an additional charge.', 403);
    if (!['ARRIVED','INSPECTION','IN_PROGRESS'].includes(booking.status)) throw new AuthError('Additional work can only be proposed after arrival.');
    if (db.prepare("SELECT id FROM booking_change_requests WHERE booking_id = ? AND status = 'PENDING'").get(bookingId)) {
      throw new AuthError('There is already an additional-work request awaiting customer approval.', 409);
    }
    const description = String(input.description ?? '').trim();
    const amount = readMinorAmount({ ...input, amountMinor: input.additionalAmountMinor }, booking.currency, 'additionalAmountPaise', 'Additional-work amount');
    if (description.length < 8 || description.length > 1000) throw new AuthError('Describe the additional work in 8–1,000 characters.');
    
    const id = randomUUID();
    const timestamp = now();
    withTransaction(db, () => {
      db.prepare(`INSERT INTO booking_change_requests (id, booking_id, worker_user_id, description,
        additional_amount_paise, additional_amount_minor, resume_status, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING', ?)`)
        .run(id, bookingId, workerId, description, booking.currency === 'INR' ? amount : 0, amount, booking.status, timestamp);
      db.prepare("UPDATE bookings SET status = 'AWAITING_APPROVAL', updated_at = ? WHERE id = ?").run(timestamp, bookingId);
      db.prepare(`INSERT INTO booking_events (id, booking_id, actor_user_id, event_type, from_status, to_status, note, created_at)
        VALUES (?, ?, ?, 'ADDITIONAL_WORK_REQUESTED', ?, 'AWAITING_APPROVAL', ?, ?)`)
        .run(randomUUID(), bookingId, workerId, booking.status, description, timestamp);
      recordAudit(db, { actorUserId: workerId, action: 'ADDITIONAL_WORK_REQUESTED', resourceType: 'booking', resourceId: bookingId, metadata: { changeRequestId: id, additionalAmountMinor: amount, currency: booking.currency } });
    });
    return {
      ...db.prepare(`SELECT id, booking_id AS bookingId, description,
        additional_amount_minor AS additionalAmountMinor, resume_status AS resumeStatus, status, created_at AS createdAt
        FROM booking_change_requests WHERE id = ?`).get(id),
      additionalAmountPaise: booking.currency === 'INR' ? amount : null,
      currency: booking.currency
    };
  }

  function respondChangeRequest(customerId, bookingId, changeRequestId, decision) {
    const booking = db.prepare('SELECT customer_user_id AS customerId, status, agreed_amount_minor AS agreedAmountMinor, currency FROM bookings WHERE id = ?').get(bookingId);
    if (!booking) throw new AuthError('Booking not found.', 404);
    if (booking.customerId !== customerId) throw new AuthError('Only the customer can approve or reject additional work.', 403);
    if (booking.status !== 'AWAITING_APPROVAL') throw new AuthError('This booking is not awaiting additional-work approval.', 409);
    const request = db.prepare(`SELECT id, additional_amount_minor AS amountMinor, resume_status AS resumeStatus, status
      FROM booking_change_requests WHERE id = ? AND booking_id = ?`).get(changeRequestId, bookingId);
    if (!request || request.status !== 'PENDING') throw new AuthError('Pending additional-work request not found.', 404);
    const normalizedDecision = String(decision).toUpperCase();
    if (!['APPROVE','REJECT'].includes(normalizedDecision)) throw new AuthError('Choose approve or reject.');
    const timestamp = now();
    const nextStatus = normalizedDecision === 'APPROVE' ? 'IN_PROGRESS' : request.resumeStatus;
    const agreedAmountMinor = normalizedDecision === 'APPROVE' ? Number(booking.agreedAmountMinor ?? 0) + request.amountMinor : booking.agreedAmountMinor;
    withTransaction(db, () => {
      db.prepare(`UPDATE booking_change_requests SET status = ?, responded_by = ?, responded_at = ? WHERE id = ?`)
        .run(normalizedDecision === 'APPROVE' ? 'APPROVED' : 'REJECTED', customerId, timestamp, changeRequestId);
      db.prepare(`UPDATE bookings SET status = ?, agreed_amount_paise = CASE WHEN currency = 'INR' THEN ? ELSE NULL END, agreed_amount_minor = ?, updated_at = ? WHERE id = ?`)
        .run(nextStatus, agreedAmountMinor, agreedAmountMinor, timestamp, bookingId);
      db.prepare(`INSERT INTO booking_events (id, booking_id, actor_user_id, event_type, from_status, to_status, note, created_at)
        VALUES (?, ?, ?, ?, 'AWAITING_APPROVAL', ?, ?, ?)`)
        .run(randomUUID(), bookingId, customerId, normalizedDecision === 'APPROVE' ? 'ADDITIONAL_WORK_APPROVED' : 'ADDITIONAL_WORK_REJECTED', nextStatus, `Customer ${normalizedDecision.toLowerCase()}d proposed additional work.`, timestamp);
      recordAudit(db, { actorUserId: customerId, action: `ADDITIONAL_WORK_${normalizedDecision}D`, resourceType: 'booking', resourceId: bookingId, metadata: { changeRequestId, additionalAmountMinor: request.amountMinor, currency: booking.currency } });
    });
    return getBooking(bookingId, customerId, true);
  }

  function submitReview(reviewerId, bookingId, input) {
    const booking = db.prepare(`SELECT customer_user_id AS customerId, worker_user_id AS workerId, status FROM bookings WHERE id = ?`).get(bookingId);
    if (!booking) throw new AuthError('Booking not found.', 404);
    if (booking.status !== 'COMPLETED') throw new AuthError('Reviews are available after the booking is completed.', 409);
    let revieweeId;
    if (reviewerId === booking.customerId) revieweeId = booking.workerId;
    else if (reviewerId === booking.workerId) revieweeId = booking.customerId;
    else throw new AuthError('Only a booking participant can leave a review.', 403);
    if (!revieweeId) throw new AuthError('This booking has no assigned review recipient.', 409);
    if (db.prepare('SELECT id FROM reviews WHERE booking_id = ? AND reviewer_user_id = ?').get(bookingId, reviewerId)) {
      throw new AuthError('You have already reviewed this booking.', 409);
    }
    const rating = Number(input.overallRating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new AuthError('Choose an overall rating from 1 to 5.');
    const comment = String(input.comment ?? '').trim().slice(0, 2000);
    const id = randomUUID();
    const timestamp = now();
    db.prepare(`INSERT INTO reviews (id, booking_id, reviewer_user_id, reviewee_user_id, overall_rating, comment, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 'PUBLISHED', ?)`).run(id, bookingId, reviewerId, revieweeId, rating, comment, timestamp);
    recordAudit(db, { actorUserId: reviewerId, action: 'REVIEW_CREATED', resourceType: 'review', resourceId: id, metadata: { bookingId, overallRating: rating } });
    return db.prepare(`SELECT id, booking_id AS bookingId, overall_rating AS overallRating, comment, status, created_at AS createdAt
      FROM reviews WHERE id = ?`).get(id);
  }

  function transition(userId, bookingId, nextStatus, note = '') {
    const booking = db.prepare('SELECT customer_user_id AS customerId, worker_user_id AS workerId, status FROM bookings WHERE id = ?').get(bookingId);
    if (!booking) throw new AuthError('Booking not found.', 404);
    const validTransition = nextStatus === 'CANCELLED'
      ? CANCELABLE_STATES.has(booking.status)
      : TRANSITIONS[booking.status]?.has(nextStatus);
    if (!validTransition) throw new AuthError(`Transition from ${booking.status} to ${nextStatus} is not allowed.`, 409);
    if (nextStatus === 'CANCELLED') {
      if (userId !== booking.customerId && userId !== booking.workerId) throw new AuthError('Only the booking participants can cancel this request.', 403);
    } else if (userId !== booking.workerId) {
      throw new AuthError('Only the assigned worker can update job progress.', 403);
    }
    const timestamp = now();
    withTransaction(db, () => {
      db.prepare('UPDATE bookings SET status = ?, updated_at = ? WHERE id = ?').run(nextStatus, timestamp, bookingId);
      db.prepare(`INSERT INTO booking_events (id, booking_id, actor_user_id, event_type, from_status, to_status, note, created_at)
        VALUES (?, ?, ?, 'STATUS_CHANGED', ?, ?, ?, ?)`)
        .run(randomUUID(), bookingId, userId, booking.status, nextStatus, String(note).slice(0, 500), timestamp);
      recordAudit(db, { actorUserId: userId, action: 'BOOKING_STATUS_CHANGED', resourceType: 'booking', resourceId: bookingId, metadata: { from: booking.status, to: nextStatus } });
    });
    return getBooking(bookingId, userId, true);
  }

  return { createBooking, getBooking, listForUser, submitOffer, selectOffer, submitChangeRequest, respondChangeRequest, submitReview, transition };
}
