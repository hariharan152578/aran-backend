import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const PRESERVE_COLLECTIONS = new Set([
  // CRM Customers & Suppliers
  'customers',
  // Auth & Admin Settings
  'users',
  'roles',
  'companysettings',
  // Configuration & Templates
  'categories',
  'graphedges',
  'graphnodes',
  'importlogs',
  'recognitionrules',
  'templates',
  'templateboms',
  'templateextractionreviews',
  'templatefeatures',
  'templateformulas',
  'templatehardwares',
  'templatemeasurements',
  'templatepricings',
  'templatesheetstructures',
  'templateversions',
  'workbookscans',
  'quotationcategories',
  'quotationsettings',
  'profiledescriptions',
  'mastercardsettings'
]);

async function purge() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('MONGODB_URI is not set in .env');

  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  const collections = await db.listCollections().toArray();

  console.log(`Connected to DB: ${db.databaseName}`);
  console.log('--- Preserved Collections ---');
  const cleared = [];

  for (const col of collections) {
    const name = col.name;
    if (name.startsWith('system.')) continue;

    if (PRESERVE_COLLECTIONS.has(name.toLowerCase())) {
      const count = await db.collection(name).countDocuments();
      console.log(`  [KEEP] ${name}: ${count} doc(s)`);
    } else {
      const res = await db.collection(name).deleteMany({});
      cleared.push({ name, deleted: res.deletedCount });
    }
  }

  console.log('--- Cleared Operational / Mock Collections ---');
  for (const c of cleared) {
    console.log(`  [PURGED] ${c.name}: deleted ${c.deleted} doc(s)`);
  }

  await mongoose.disconnect();
  console.log('Done.');
}

purge().catch((err) => {
  console.error('Purge failed:', err.message);
  process.exit(1);
});
