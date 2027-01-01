import { randomUUID } from 'node:crypto';
import { recordAudit } from '../../db/database.mjs';
import { AuthError } from '../auth/service.mjs';

const now = () => new Date().toISOString();

export function createMarketplaceService(db) {
  function listCategories() {
    return db.prepare(`SELECT sc.id, sc.slug, sc.name, sc.description, sc.icon, sc.parent_id AS parentId,
      parent.name AS parentName, sc.launch_status AS availabilityStatus, sc.eligibility_note AS eligibilityNote,
      sc.search_keywords AS searchKeywords
      FROM service_categories sc LEFT JOIN service_categories parent ON parent.id = sc.parent_id
      WHERE sc.active = 1 AND (sc.parent_id IS NULL OR parent.active = 1)
      ORDER BY COALESCE(parent.sort_order, sc.sort_order), CASE WHEN sc.parent_id IS NULL THEN 0 ELSE 1 END, sc.sort_order, sc.name`).all();
  }

  function createCategoryInterest(userId, input) {
    const categoryId = String(input.categoryId ?? '');
    const category = db.prepare(`SELECT sc.id, sc.slug, sc.name, sc.launch_status AS launchStatus FROM service_categories sc LEFT JOIN service_categories parent ON parent.id=sc.parent_id WHERE sc.id=? AND sc.active=1 AND (sc.parent_id IS NULL OR parent.active=1)`).get(categoryId);
    if (!category) throw new AuthError('Select an available catalogue service.');
    if (category.launchStatus === 'AVAILABLE') throw new AuthError('This service is available for booking. Select it from the service catalogue instead.', 409);
    if (category.launchStatus === 'CATEGORY') throw new AuthError('Select a specific service within this division.');
    const note = String(input.note ?? '').trim().slice(0, 500);
    const timestamp = now();
    db.prepare(`INSERT INTO category_interest_requests(id,user_id,category_id,note,status,created_at,updated_at)
      VALUES(?,?,?,?,'OPEN',?,?) ON CONFLICT(user_id,category_id) DO UPDATE SET note=excluded.note, status='OPEN', updated_at=excluded.updated_at`).run(randomUUID(), userId, categoryId, note, timestamp, timestamp);
    recordAudit(db, { actorUserId: userId, action: 'CATEGORY_INTEREST_REGISTERED', resourceType: 'service_category', resourceId: categoryId, metadata: { categorySlug: category.slug, launchStatus: category.launchStatus } });
    const interest = db.prepare(`SELECT id, category_id AS categoryId, status, created_at AS createdAt
      FROM category_interest_requests WHERE user_id=? AND category_id=?`).get(userId, categoryId);
    return { ...interest, categoryName: category.name };
  }

  function listProviders(categoryId = null) {
    const query = `SELECT u.id, u.display_name AS displayName, wp.headline, wp.bio,
      wp.experience_years AS experienceYears, wp.qualification_level AS qualificationLevel,
      wp.verification_status AS verificationStatus, wp.availability,
      ROUND(AVG(r.overall_rating), 1) AS averageRating, COUNT(DISTINCT r.id) AS reviewCount,
      GROUP_CONCAT(DISTINCT sc.name) AS serviceNames
      FROM worker_profiles wp JOIN users u ON u.id = wp.user_id
      LEFT JOIN worker_services ws ON ws.worker_user_id = u.id
      LEFT JOIN service_categories sc ON sc.id = ws.category_id AND sc.active=1 AND sc.launch_status='AVAILABLE' AND (sc.parent_id IS NULL OR EXISTS (SELECT 1 FROM service_categories parent WHERE parent.id=sc.parent_id AND parent.active=1))
      LEFT JOIN reviews r ON r.reviewee_user_id = u.id AND r.status = 'PUBLISHED'
      WHERE u.status = 'ACTIVE' AND wp.availability != 'OFFLINE'
      AND EXISTS (SELECT 1 FROM worker_services w3 JOIN service_categories c3 ON c3.id=w3.category_id WHERE w3.worker_user_id=u.id AND c3.active=1 AND c3.launch_status='AVAILABLE' AND (c3.parent_id IS NULL OR EXISTS (SELECT 1 FROM service_categories p3 WHERE p3.id=c3.parent_id AND p3.active=1)))
      ${categoryId ? "AND EXISTS (SELECT 1 FROM worker_services w2 JOIN service_categories c2 ON c2.id=w2.category_id WHERE w2.worker_user_id = u.id AND w2.category_id = ? AND c2.active=1 AND c2.launch_status='AVAILABLE' AND (c2.parent_id IS NULL OR EXISTS (SELECT 1 FROM service_categories p2 WHERE p2.id=c2.parent_id AND p2.active=1)))" : ''}
      GROUP BY u.id ORDER BY CASE wp.verification_status WHEN 'VERIFIED' THEN 0 WHEN 'IDENTITY_VERIFIED' THEN 1 ELSE 2 END,
      wp.experience_years DESC LIMIT 40`;
    return categoryId ? db.prepare(query).all(categoryId) : db.prepare(query).all();
  }

  function registerWorkerServices(userId, categoryIds = []) {
    const uniqueIds = [...new Set(categoryIds)].slice(0, 20);
    for (const categoryId of uniqueIds) {
      const exists = db.prepare(`SELECT sc.id, sc.launch_status AS launchStatus FROM service_categories sc LEFT JOIN service_categories parent ON parent.id=sc.parent_id WHERE sc.id=? AND sc.active=1 AND (sc.parent_id IS NULL OR parent.active=1)`).get(categoryId);
      if (!exists || exists.launchStatus !== 'AVAILABLE') throw new AuthError('Only active, approved individual services can be added to a worker profile.');
    }
    db.prepare('DELETE FROM worker_services WHERE worker_user_id = ?').run(userId);
    const insert = db.prepare('INSERT INTO worker_services (worker_user_id, category_id, created_at) VALUES (?, ?, ?)');
    uniqueIds.forEach((id) => insert.run(userId, id, now()));
    recordAudit(db, { actorUserId: userId, action: 'WORKER_SERVICES_UPDATED', resourceType: 'worker_profile', resourceId: userId, metadata: { categoryCount: uniqueIds.length } });
    return listProviders().find((p) => p.id === userId) ?? null;
  }

  function updateWorkerProfile(userId, input) {
    const headline = String(input.headline ?? '').trim().slice(0, 100);
    const bio = String(input.bio ?? '').trim().slice(0, 1000);
    const years = Number(input.experienceYears ?? 0);
    if (!Number.isInteger(years) || years < 0 || years > 80) throw new AuthError('Experience must be between 0 and 80 years.');
    db.prepare(`UPDATE worker_profiles SET headline = ?, bio = ?, experience_years = ?, updated_at = ? WHERE user_id = ?`)
      .run(headline, bio, years, now(), userId);
    registerWorkerServices(userId, input.categoryIds ?? []);
    return db.prepare(`SELECT user_id AS userId, headline, bio, experience_years AS experienceYears,
      qualification_level AS qualificationLevel, verification_status AS verificationStatus, availability
      FROM worker_profiles WHERE user_id = ?`).get(userId);
  }

  function listOpportunities(userId) {
    return db.prepare(`SELECT b.id, b.title, b.description, b.urgency, b.currency,
      b.created_at AS createdAt, sc.name AS categoryName,
      'Exact location shared after provider assignment' AS serviceAddress,
      (SELECT COUNT(*) FROM booking_offers bo WHERE bo.booking_id = b.id) AS offerCount
      FROM bookings b JOIN service_categories sc ON sc.id = b.category_id
      JOIN worker_services ws ON ws.category_id = b.category_id AND ws.worker_user_id = ?
      WHERE b.status IN ('REQUESTED','MATCHING','OFFERS_RECEIVED') AND b.customer_user_id != ?
      AND sc.active = 1 AND sc.launch_status = 'AVAILABLE'
      AND (sc.parent_id IS NULL OR EXISTS (SELECT 1 FROM service_categories parent WHERE parent.id=sc.parent_id AND parent.active=1))
      AND NOT EXISTS (SELECT 1 FROM booking_offers mine WHERE mine.booking_id = b.id AND mine.worker_user_id = ?)
      ORDER BY CASE b.urgency WHEN 'EMERGENCY' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END, b.created_at DESC LIMIT 50`).all(userId, userId, userId);
  }

  return { listCategories, createCategoryInterest, listProviders, registerWorkerServices, updateWorkerProfile, listOpportunities };
}
