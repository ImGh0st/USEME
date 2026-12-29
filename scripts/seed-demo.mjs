import { loadConfig } from '../apps/api/src/config.mjs';
import { createDatabase } from '../apps/api/src/db/database.mjs';
import { createAuthService } from '../apps/api/src/modules/auth/service.mjs';
import { createMarketplaceService } from '../apps/api/src/modules/marketplace/service.mjs';

const config = loadConfig();
const db = createDatabase(config.dbPath);
const auth = createAuthService(db, config);
const marketplace = createMarketplaceService(db);
const password = 'DemoUSEME!2026';
function create(email, displayName, role, extra = {}) {
  const found = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (found) return found.id;
  return auth.createAccount({ email, displayName, password, role, ...extra }).user.id;
}
const customerId = create('customer.demo@useme.local', 'Aarav Customer', 'customer');
const workerId = create('worker.demo@useme.local', 'Meera Technician', 'worker');
create('business.demo@useme.local', 'USEME Demo Services', 'business', { businessName: 'USEME Demo Services' });
const categories = marketplace.listCategories();
const home = categories.find((c) => c.slug === 'home-services');
const auto = categories.find((c) => c.slug === 'automotive');
marketplace.registerWorkerServices(workerId, [home.id, auto.id]);
marketplace.updateWorkerProfile(workerId, { headline: 'Home repair & automotive technician', bio: 'Demo profile for local workflow testing. Not a real provider.', experienceYears: 5, categoryIds: [home.id, auto.id] });
process.stdout.write(`Demo data ready in ${config.dbPath}\n`);
process.stdout.write(`All demo accounts password: ${password}\n`);
process.stdout.write('Customer: customer.demo@useme.local\nWorker: worker.demo@useme.local\nBusiness owner: business.demo@useme.local\n');
process.stdout.write('Demo data must not be used in production.\n');
db.close();
