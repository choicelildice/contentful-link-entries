import 'dotenv/config';
import fs from 'node:fs';
import { parse } from 'csv-parse/sync';
import contentfulManagement from 'contentful-management';
import { fetch } from 'undici';
import { setTimeout as delay } from 'node:timers/promises';

const env = (k, d) => process.env[k] ?? d;

const CMA = env('CONTENTFUL_MANAGEMENT_TOKEN');
const CDA = env('CONTENTFUL_DELIVERY_TOKEN');
const SPACE_ID = env('SPACE_ID');
const ENV_ID = env('ENVIRONMENT_ID', 'master');
const LOCALE = env('LOCALE', 'en-US');

// Target entry to update (the entry that will receive the links)
const TARGET_ENTRY_SLUG = env('TARGET_ENTRY_SLUG'); // Slug to find the target entry
const TARGET_ENTRY_ID = env('TARGET_ENTRY_ID'); // Or provide entry ID directly
const TARGET_CONTENT_TYPE = env('TARGET_CONTENT_TYPE'); // Content type of target entry
const TARGET_SLUG_FIELD = env('TARGET_SLUG_FIELD', 'slug'); // Field name to match slug against

// Reference field on target entry to populate
const TARGET_FIELD_ID = env('TARGET_FIELD_ID'); // Required: the reference field to update

// Entries to link (the entries that will be referenced)
const RESOLVE_MODE = env('RESOLVE_MODE', 'identifier'); // 'identifier' | 'tag'
const LINKED_CONTENT_TYPE = env('LINKED_CONTENT_TYPE'); // Content type of entries to link
const LINKED_IDENTIFIER_FIELD = env('LINKED_IDENTIFIER_FIELD'); // Field to match identifiers against
const CSV_PATH = env('CSV_PATH', './identifiers.csv'); // Path to CSV with identifiers
const LINKED_TAG_ID = env('LINKED_TAG_ID'); // Tag ID for tag-based resolution

const MODE = env('MODE', 'replace'); // 'replace' | 'merge'
const PUBLISH = String(env('PUBLISH', 'true')).toLowerCase() === 'true';
const DRY_RUN = String(env('DRY_RUN', 'true')).toLowerCase() === 'true';
const BATCH_SIZE = Number(env('BATCH_SIZE', '100'));

const toLink = (id) => ({ sys: { type: 'Link', linkType: 'Entry', id } });

async function cdaGet(path, query) {
  const base = `https://cdn.contentful.com/spaces/${SPACE_ID}/environments/${ENV_ID}`;
  const q = new URLSearchParams({ access_token: CDA, limit: '1000', ...query });
  const res = await fetch(`${base}${path}?${q.toString()}`);
  if (!res.ok) throw new Error(`CDA ${res.status} ${await res.text()}`);
  return res.json();
}

// Resolve target entry ID by slug (or use TARGET_ENTRY_ID directly)
async function resolveTargetEntryId() {
  if (TARGET_ENTRY_ID) return TARGET_ENTRY_ID;
  if (!TARGET_ENTRY_SLUG) throw new Error('Provide TARGET_ENTRY_SLUG or TARGET_ENTRY_ID in .env');
  if (!TARGET_CONTENT_TYPE) throw new Error('TARGET_CONTENT_TYPE is required when using TARGET_ENTRY_SLUG');

  const { items } = await cdaGet('/entries', {
    content_type: TARGET_CONTENT_TYPE,
    [`fields.${TARGET_SLUG_FIELD}`]: TARGET_ENTRY_SLUG,
    limit: '1',
  });
  if (!items.length) throw new Error(`No ${TARGET_CONTENT_TYPE} found with ${TARGET_SLUG_FIELD}=${TARGET_ENTRY_SLUG}`);
  return items[0].sys.id;
}

// Read identifiers from CSV
function readIdentifiers(csvPath) {
  if (!csvPath) throw new Error('CSV_PATH is not set. Add CSV_PATH=./yourfile.csv to .env');
  if (!fs.existsSync(csvPath)) {
    throw new Error(`CSV file not found at ${csvPath}. Check the path and try again.`);
  }
  const buf = fs.readFileSync(csvPath, 'utf8').replace(/\r\n/g, '\n'); // normalize line endings

  // Try header-based parse first (single column named "identifier")
  try {
    const rows = parse(buf, {
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true,
      trim: true,
    });
    const headers = rows.length ? Object.keys(rows[0]) : [];
    if (headers.length === 1 && headers[0] === 'identifier') {
      return rows.map(r => String(r.identifier).trim()).filter(Boolean);
    }
  } catch {
    // fall through to no-header mode
  }

  // Fallback: headerless, first column only
  const rowsNoHeader = parse(buf, {
    columns: false,
    skip_empty_lines: true,
    relax_column_count: true,
    trim: true,
  });
  return rowsNoHeader.map(r => String(r[0]).trim()).filter(Boolean);
}

function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function resolveLinkedEntriesByIdentifiers() {
  // Load values from CSV (single column; with or without a header)
  const identifiers = readIdentifiers(process.env.CSV_PATH || './identifiers.csv');
  if (!identifiers.length) {
    console.warn('No identifiers found from CSV_PATH.');
    return [];
  }

  // Choose Delivery or Preview API
  const host = process.env.USE_PREVIEW === 'true' ? 'preview.contentful.com' : 'cdn.contentful.com';
  const token = process.env.USE_PREVIEW === 'true'
    ? process.env.CONTENTFUL_PREVIEW_TOKEN
    : process.env.CONTENTFUL_DELIVERY_TOKEN;

  const base = `https://${host}/spaces/${SPACE_ID}/environments/${ENV_ID}/entries`;

  // Content type and field to match
  const contentType = process.env.LINKED_CONTENT_TYPE;
  const fieldId = process.env.LINKED_IDENTIFIER_FIELD;

  if (!contentType || !fieldId) {
    throw new Error('LINKED_CONTENT_TYPE and LINKED_IDENTIFIER_FIELD must be set in .env');
  }

  const batchSize = Number(process.env.BATCH_SIZE || 100);
  const resultIds = [];

  // Batch resolve using [in]
  for (let i = 0; i < identifiers.length; i += batchSize) {
    const batch = identifiers.slice(i, i + batchSize);
    const params = new URLSearchParams({
      access_token: token,
      content_type: contentType,
      [`fields.${fieldId}[in]`]: batch.join(','), // exact-match list
      limit: '1000',
    });
    console.log(`Resolving via ${host}: content_type=${contentType} fields.${fieldId}[in]=${batch.join('|')}`);
    const res = await fetch(`${base}?${params.toString()}`);
    if (!res.ok) throw new Error(`CDA ${res.status} ${await res.text()}`);
    const json = await res.json();
    for (const it of (json.items || [])) {
      resultIds.push(it.sys.id);
    }
  }

  // Optional: report unresolved with per-item [eq] checks to pinpoint
  if (resultIds.length < identifiers.length) {
    const tokenParams = new URLSearchParams({ access_token: token, content_type: contentType, limit: '1' });
    const missing = [];
    for (const val of identifiers) {
      // Single-value equality check for precise debugging
      const eqParams = new URLSearchParams(tokenParams);
      eqParams.set(`fields.${fieldId}[eq]`, val);
      const res = await fetch(`${base}?${eqParams.toString()}`);
      const json = await res.json();
      if (!json.items || json.items.length === 0) {
        missing.push(val);
      }
    }
    if (missing.length) {
      console.warn(`Unresolved identifiers (${missing.length}):`, missing);
    }
  }

  return resultIds;
}

async function resolveLinkedEntriesByTag() {
  if (!LINKED_TAG_ID) throw new Error('LINKED_TAG_ID is required for tag mode');
  const { items } = await cdaGet('/entries', {
    content_type: LINKED_CONTENT_TYPE,
    'metadata.tags.sys.id[in]': LINKED_TAG_ID,
  });
  return items.map((it) => it.sys.id);
}

async function run() {
  if (!CMA || !CDA) throw new Error('Missing tokens (CONTENTFUL_MANAGEMENT_TOKEN and CONTENTFUL_DELIVERY_TOKEN)');
  if (!SPACE_ID || !ENV_ID) throw new Error('Missing SPACE_ID/ENVIRONMENT_ID');
  if (!TARGET_FIELD_ID) throw new Error('TARGET_FIELD_ID is required');
  if (!LINKED_CONTENT_TYPE) throw new Error('LINKED_CONTENT_TYPE is required');

  const targetEntryId = await resolveTargetEntryId();
  const linkedEntryIds = RESOLVE_MODE === 'tag'
    ? await resolveLinkedEntriesByTag()
    : await resolveLinkedEntriesByIdentifiers();

  console.log(`Target entry: ${targetEntryId}`);
  console.log(`Resolved linked entries: ${linkedEntryIds.length}`);

  if (DRY_RUN) {
    console.log(`[DRY_RUN] Would set ${TARGET_FIELD_ID} to ${linkedEntryIds.length} links on entry ${targetEntryId}`);
    return;
  }

  const cm = contentfulManagement.createClient({ accessToken: CMA });
  const space = await cm.getSpace(SPACE_ID);
  const env = await space.getEnvironment(ENV_ID);
  const entry = await env.getEntry(targetEntryId);

  const existing = entry.fields?.[TARGET_FIELD_ID]?.[LOCALE] ?? [];
  const existingIds = new Set(existing.map((l) => l?.sys?.id).filter(Boolean));
  const finalIds = MODE === 'merge'
    ? [...existingIds, ...linkedEntryIds.filter((id) => !existingIds.has(id))]
    : linkedEntryIds;

  entry.fields = entry.fields || {};
  entry.fields[TARGET_FIELD_ID] = entry.fields[TARGET_FIELD_ID] || {};
  entry.fields[TARGET_FIELD_ID][LOCALE] = finalIds.map(toLink);

  const updated = await entry.update();
  console.log(`Updated entry ${updated.sys.id}: ${TARGET_FIELD_ID} = ${finalIds.length} links`);
  if (PUBLISH) {
    const pub = await updated.publish();
    console.log(`Published v${pub.sys.version}`);
  } else {
    console.log('Skipped publish (PUBLISH=false)');
  }
}

run().catch((e) => {
  console.error(e?.message || e);
  process.exit(1);
});