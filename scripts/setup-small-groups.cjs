/**
 * COH-021: set who may use the Small Groups Hub, and what it reads.
 * The repo is public, so nothing church-specific is stored here: pass it in.
 *
 *   node scripts/setup-small-groups.cjs --emails=a@x.org,b@x.org \
 *     --type="Group type name" --list=<Planning Center list id> --exclude=<group id>,<group id>
 *   Add --apply to write. Without it, prints what would change.
 *   --emails alone changes only the access list. The list given replaces the old one,
 *   so leaving someone out removes them, including from a page they have open.
 *
 * Every email must already be a verified, active account of the church.
 */
const admin = require('firebase-admin');
const key = require('./serviceAccountKey.json');
const FXCC = '6cksNI9Uv8h0jXptdTESnXTXFgF3-church';
const arg = n => process.argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3);
const list = v => (v || '').split(',').map(x => x.trim()).filter(Boolean);
admin.initializeApp({ credential: admin.credential.cert(key) });
const db = admin.firestore();

(async () => {
  if (key.project_id !== 'church-inventory-9615c') throw new Error('wrong project');
  const emails = [...new Set(list(arg('emails')).map(e => e.toLowerCase()))].sort();
  if (!emails.length) throw new Error('--emails is required');
  for (const e of emails) {
    const u = await admin.auth().getUserByEmail(e);
    const p = (await db.doc(`users/${u.uid}`).get()).data();
    if (!u.emailVerified || u.disabled || p?.churchId !== FXCC || p.active === false) throw new Error(`${e} is not a verified, active account of this church`);
  }
  const accessRef = db.doc(`churches/${FXCC}/config/smallGroupsAccess`), syncRef = db.doc(`churches/${FXCC}/config/smallGroupsSync`);
  const [access, sync] = await Promise.all([accessRef.get(), syncRef.get()]);
  const settings = arg('type') || arg('list') ? { groupType: arg('type'), listId: arg('list'), excludeGroupIds: list(arg('exclude')) } : null;
  if (settings && (!settings.groupType || !settings.listId)) throw new Error('--type and --list go together');
  if (!settings && !sync.exists) throw new Error('first run needs --type and --list');
  console.log('access now:', access.get('emails') || 'none', '-> will be:', emails);
  if (settings) console.log('settings will be:', settings);
  if (!process.argv.includes('--apply')) return console.log('Dry run. Add --apply to write.');
  const batch = db.batch();
  batch.set(accessRef, { emails, updatedAt: admin.firestore.FieldValue.serverTimestamp() });
  if (settings) batch.set(syncRef, settings, { merge: true });
  await batch.commit();
  console.log('Written.');
})().then(() => process.exit(0), e => { console.error(e.message); process.exit(1); });
