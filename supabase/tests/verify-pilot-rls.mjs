import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const envText = await readFile(new URL('../../admin-web/.env.local', import.meta.url), 'utf8');
const env = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && line.includes('='))
    .map((line) => {
      const index = line.indexOf('=');
      return [line.slice(0, index), line.slice(index + 1).replace(/^['"]|['"]$/g, '')];
    })
);

const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL;
const anonKey = env.VITE_SUPABASE_ANON_KEY;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey) throw new Error('Missing Supabase test credentials.');

const serviceHeaders = {
  apikey: serviceKey,
  Authorization: `Bearer ${serviceKey}`,
  'Content-Type': 'application/json',
};
const createdUsers = [];
let defaultCompanyId = null;

const request = async (path, options = {}) => {
  const response = await fetch(`${url}${path}`, options);
  const text = await response.text();
  let body = text;
  try { body = text ? JSON.parse(text) : null; } catch {}
  return { response, body };
};

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const createUser = async (label) => {
  if (!defaultCompanyId) {
    const company = await request('/rest/v1/companies?select=id&group_type=eq.domain&limit=1', {
      headers: serviceHeaders,
    });
    defaultCompanyId = company.body?.[0]?.id ?? null;
    assert(defaultCompanyId, 'No domain company is available for the isolated test profile.');
  }
  const email = `rls-${label}-${Date.now()}-${Math.random().toString(36).slice(2)}@security.test`;
  const password = `Pilot-${randomUUID()}-Aa1!`;
  const created = await request('/auth/v1/admin/users', {
    method: 'POST',
    headers: serviceHeaders,
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  assert(created.response.ok && created.body?.id, `Failed to create ${label} test user.`);
  createdUsers.push(created.body.id);
  const existingProfile = await request(
    `/rest/v1/AppUsers?select=user_id&user_id=eq.${created.body.id}`,
    { headers: serviceHeaders }
  );
  if (!Array.isArray(existingProfile.body) || existingProfile.body.length === 0) {
    const profile = await request('/rest/v1/AppUsers', {
      method: 'POST',
      headers: { ...serviceHeaders, Prefer: 'return=minimal' },
      body: JSON.stringify({ user_id: created.body.id, email, company_id: defaultCompanyId }),
    });
    assert(
      profile.response.ok,
      `Failed to create ${label} test profile: ${JSON.stringify(profile.body)}`
    );
  }
  const signedIn = await request('/auth/v1/token?grant_type=password', {
    method: 'POST',
    headers: { apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert(signedIn.response.ok && signedIn.body?.access_token, `Failed to sign in ${label}.`);
  return { id: created.body.id, token: signedIn.body.access_token };
};

try {
  const [userA, userB] = await Promise.all([createUser('a'), createUser('b')]);
  const authHeaders = {
    apikey: anonKey,
    Authorization: `Bearer ${userA.token}`,
    'Content-Type': 'application/json',
  };

  const otherProfile = await request(
    `/rest/v1/AppUsers?select=user_id,email,group_id,company_id&user_id=eq.${userB.id}`,
    { headers: authHeaders }
  );
  assert(otherProfile.response.ok && Array.isArray(otherProfile.body) && otherProfile.body.length === 0,
    'An ordinary user can read an unrelated profile.');

  const otherUpdate = await request(`/rest/v1/AppUsers?user_id=eq.${userB.id}`, {
    method: 'PATCH',
    headers: { ...authHeaders, Prefer: 'return=representation' },
    body: JSON.stringify({ order_vendor_override: 'Wolt' }),
  });
  assert(otherUpdate.response.ok && Array.isArray(otherUpdate.body) && otherUpdate.body.length === 0,
    'An ordinary user can modify an unrelated profile.');

  const unrelatedGroups = await request('/rest/v1/companies?select=id,name,group_type&group_type=eq.code', {
    headers: authHeaders,
  });
  assert(unrelatedGroups.response.ok && Array.isArray(unrelatedGroups.body) && unrelatedGroups.body.length === 0,
    'An ordinary user can list unrelated code groups.');

  const adminRows = await request('/rest/v1/admin_users?select=id,role,status', { headers: authHeaders });
  assert(adminRows.response.ok && Array.isArray(adminRows.body) && adminRows.body.length === 0,
    'An ordinary user can read admin records.');

  const errorRows = await request('/rest/v1/app_errors?select=id&limit=1', { headers: authHeaders });
  assert(!errorRows.response.ok || (Array.isArray(errorRows.body) && errorRows.body.length === 0),
    'An ordinary user can read application error records.');

  const context = await request('/rest/v1/rpc/get_my_user_context', {
    method: 'POST',
    headers: authHeaders,
    body: '{}',
  });
  assert(context.response.ok && context.body?.[0]?.user_id === userA.id,
    'The user-context RPC did not remain scoped to the caller.');

  const page = await request('/rest/v1/rpc/get_my_visible_dishes_page', {
    method: 'POST',
    headers: authHeaders,
    body: JSON.stringify({ p_limit: 1, p_offset: 0 }),
  });
  assert(page.response.ok && Array.isArray(page.body) && page.body.length <= 1,
    'The paginated feed RPC did not enforce its requested page size.');

  console.log('PASS: RLS isolation, scoped user context, and feed pagination verified.');
} finally {
  for (const userId of createdUsers) {
    await request(`/rest/v1/AppUsers?user_id=eq.${userId}`, {
      method: 'DELETE',
      headers: serviceHeaders,
    }).catch(() => {});
    await request(`/auth/v1/admin/users/${userId}`, {
      method: 'DELETE',
      headers: serviceHeaders,
    }).catch(() => {});
  }
}
