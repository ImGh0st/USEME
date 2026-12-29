import { randomUUID } from 'node:crypto';
import { recordAudit } from '../../db/database.mjs';
import { AuthError } from '../auth/service.mjs';

const now = () => new Date().toISOString();

export function createAdminService(db) {
  function listCategories() {
    return db.prepare(`SELECT sc.id, sc.slug, sc.name, sc.description, sc.icon, sc.active,
      sc.parent_id AS parentId, parent.name AS parentName, sc.sort_order AS sortOrder,
      sc.launch_status AS launchStatus, sc.eligibility_note AS eligibilityNote
      FROM service_categories sc LEFT JOIN service_categories parent ON parent.id=sc.parent_id
      ORDER BY COALESCE(parent.sort_order,sc.sort_order), CASE WHEN sc.parent_id IS NULL THEN 0 ELSE 1 END, sc.sort_order, sc.name`).all();
  }

  function listCategoryInterests() {
    return db.prepare(`SELECT i.id, i.status, i.note, i.created_at AS createdAt, i.updated_at AS updatedAt,
      u.display_name AS customerName, u.email AS customerEmail, c.name AS categoryName, c.slug AS categorySlug,
      c.launch_status AS launchStatus, parent.name AS parentName
      FROM category_interest_requests i JOIN users u ON u.id=i.user_id
      JOIN service_categories c ON c.id=i.category_id LEFT JOIN service_categories parent ON parent.id=c.parent_id
      ORDER BY CASE i.status WHEN 'OPEN' THEN 0 WHEN 'CONTACTED' THEN 1 ELSE 2 END, i.created_at DESC LIMIT 500`).all();
  }

  function updateCategoryInterest(adminId, interestId, input) {
    const status = String(input.status ?? '').toUpperCase();
    const note = String(input.note ?? '').trim();
    if (!['OPEN','CONTACTED','RESOLVED'].includes(status)) throw new AuthError('Choose a valid interest status.');
    if (note.length < 8 || note.length > 500) throw new AuthError('Add a review note between 8 and 500 characters.');
    const result = db.prepare('UPDATE category_interest_requests SET status=?, updated_at=? WHERE id=?').run(status, now(), interestId);
    if (!result.changes) throw new AuthError('Service interest request not found.',404);
    recordAudit(db,{actorUserId:adminId,action:'CATEGORY_INTEREST_REVIEWED',resourceType:'category_interest',resourceId:interestId,metadata:{status,note}});
    return db.prepare('SELECT id,status,updated_at AS updatedAt FROM category_interest_requests WHERE id=?').get(interestId);
  }

  function overview() {
    return {
      users: db.prepare("SELECT COUNT(*) AS count FROM users WHERE status = 'ACTIVE'").get().count,
      workers: db.prepare("SELECT COUNT(*) AS count FROM worker_profiles").get().count,
      businesses: db.prepare("SELECT COUNT(*) AS count FROM businesses").get().count,
      openBookings: db.prepare("SELECT COUNT(*) AS count FROM bookings WHERE status NOT IN ('COMPLETED','CANCELLED')").get().count,
      completedBookings: db.prepare("SELECT COUNT(*) AS count FROM bookings WHERE status = 'COMPLETED'").get().count,
      pendingVerifications: db.prepare("SELECT COUNT(*) AS count FROM worker_profiles WHERE verification_status IN ('PENDING','UNVERIFIED')").get().count,
      categories: db.prepare('SELECT COUNT(*) AS count FROM service_categories WHERE active = 1').get().count,
      recentBookings: db.prepare(`SELECT b.id, b.title, b.status, b.urgency, b.created_at AS createdAt,
        u.display_name AS customerName, sc.name AS categoryName FROM bookings b
        JOIN users u ON u.id = b.customer_user_id JOIN service_categories sc ON sc.id = b.category_id
        ORDER BY b.created_at DESC LIMIT 8`).all(),
    };
  }

  function listUsers() {
    return db.prepare(`SELECT u.id, u.display_name AS displayName, u.email, u.status, u.created_at AS createdAt,
      GROUP_CONCAT(ur.role) AS roles FROM users u LEFT JOIN user_roles ur ON ur.user_id = u.id
      GROUP BY u.id ORDER BY u.created_at DESC LIMIT 200`).all();
  }

  function listReviews() {
    return db.prepare(`SELECT r.id, r.overall_rating AS overallRating, r.comment, r.status,
      r.created_at AS createdAt, reviewer.display_name AS reviewerName,
      reviewee.display_name AS revieweeName, b.title AS bookingTitle
      FROM reviews r JOIN users reviewer ON reviewer.id = r.reviewer_user_id
      JOIN users reviewee ON reviewee.id = r.reviewee_user_id
      JOIN bookings b ON b.id = r.booking_id ORDER BY r.created_at DESC LIMIT 200`).all();
  }

  function setReviewStatus(adminId, reviewId, status) {
    if (!['PUBLISHED','HIDDEN','PENDING'].includes(status)) throw new AuthError('Choose a valid moderation status.');
    const result = db.prepare('UPDATE reviews SET status = ? WHERE id = ?').run(status, reviewId);
    if (!result.changes) throw new AuthError('Review not found.', 404);
    recordAudit(db, { actorUserId: adminId, action: 'REVIEW_MODERATED', resourceType: 'review', resourceId: reviewId, metadata: { status } });
    return db.prepare('SELECT id, status FROM reviews WHERE id = ?').get(reviewId);
  }

  function listBookings() {
    return db.prepare(`SELECT b.id, b.title, b.status, b.urgency, b.created_at AS createdAt,
      customer.display_name AS customerName, worker.display_name AS workerName, sc.name AS categoryName
      FROM bookings b JOIN users customer ON customer.id = b.customer_user_id
      LEFT JOIN users worker ON worker.id = b.worker_user_id JOIN service_categories sc ON sc.id = b.category_id
      ORDER BY b.created_at DESC LIMIT 200`).all();
  }

  function createCategory(adminId, input) {
    const name = String(input.name ?? '').trim();
    const description = String(input.description ?? '').trim();
    const icon = String(input.icon ?? '✦').trim().slice(0, 8);
    const slug = String(input.slug ?? name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).trim();
    if (name.length < 2 || name.length > 80 || !/^[a-z0-9-]{2,80}$/.test(slug)) throw new AuthError('Enter a valid category name and slug.');
    const id = randomUUID();
    const timestamp = now();
    try {
      db.prepare(`INSERT INTO service_categories (id, slug, name, description, icon, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, slug, name, description.slice(0, 300), icon, Number(input.sortOrder ?? 500), timestamp, timestamp);
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) throw new AuthError('A category with that slug already exists.', 409);
      throw error;
    }
    recordAudit(db, { actorUserId: adminId, action: 'CATEGORY_CREATED', resourceType: 'service_category', resourceId: id });
    return db.prepare('SELECT id, slug, name, description, icon, active FROM service_categories WHERE id = ?').get(id);
  }

  function setCategoryActive(adminId, categoryId, active) {
    const result = db.prepare('UPDATE service_categories SET active = ?, updated_at = ? WHERE id = ?').run(active ? 1 : 0, now(), categoryId);
    if (!result.changes) throw new AuthError('Category not found.', 404);
    recordAudit(db, { actorUserId: adminId, action: active ? 'CATEGORY_ENABLED' : 'CATEGORY_DISABLED', resourceType: 'service_category', resourceId: categoryId });
    return db.prepare('SELECT id, slug, name, description, icon, active FROM service_categories WHERE id = ?').get(categoryId);
  }

  function setCategoryLaunchStatus(adminId, categoryId, input) {
    const launchStatus = String(input.launchStatus ?? '').toUpperCase();
    const reviewNote = String(input.reviewNote ?? '').trim();
    const allowed = new Set(['AVAILABLE','VERIFICATION_REQUIRED','LICENSE_REQUIRED','PARTNER_REQUIRED','REGION_REVIEW_REQUIRED','CATEGORY','DISABLED']);
    if (!allowed.has(launchStatus)) throw new AuthError('Choose a valid service activation status.');
    if (reviewNote.length < 20 || reviewNote.length > 1000) throw new AuthError('Record a review note between 20 and 1,000 characters.');
    const category = db.prepare('SELECT id,parent_id AS parentId FROM service_categories WHERE id=?').get(categoryId);
    if (!category) throw new AuthError('Category not found.',404);
    if (category.parentId && launchStatus === 'CATEGORY') throw new AuthError('Only a division/group may use CATEGORY status.');
    if (!category.parentId && launchStatus !== 'CATEGORY' && launchStatus !== 'DISABLED') throw new AuthError('A division/group cannot be directly bookable. Change the status of its individual services.');
    db.prepare('UPDATE service_categories SET launch_status=?, eligibility_note=?, updated_at=? WHERE id=?').run(launchStatus,reviewNote,now(),categoryId);
    recordAudit(db,{actorUserId:adminId,action:'CATEGORY_LAUNCH_STATUS_CHANGED',resourceType:'service_category',resourceId:categoryId,metadata:{launchStatus,reviewNote}});
    return db.prepare(`SELECT id,slug,name,launch_status AS launchStatus,eligibility_note AS eligibilityNote FROM service_categories WHERE id=?`).get(categoryId);
  }

  return { overview, listUsers, listBookings, listCategories, listCategoryInterests, updateCategoryInterest, listReviews, setReviewStatus, createCategory, setCategoryActive, setCategoryLaunchStatus };
}
