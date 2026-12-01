import { supabase } from './supabase';

const USER_CONTEXT_TTL_MS = 5 * 60 * 1000;

export type UserContext = {
  userId: string;
  email: string | null;
  companyId: string | null;
  groupId: string | null;
  effectiveCompanyId: string | null;
  orderVendorOverride: string | null;
  company: {
    id: string;
    domain: string | null;
    logoUrl: string | null;
    orderVendor: string | null;
    cityId: number | null;
    streetId: number | null;
  } | null;
};

type CacheEntry = {
  value: UserContext;
  expiresAt: number;
};

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<UserContext>>();

const normalizeEmail = (email: string | null | undefined) => email?.trim().toLowerCase() || null;

export const clearUserContextCache = (userId?: string | null) => {
  if (userId) {
    cache.delete(userId);
    inFlight.delete(userId);
    return;
  }
  cache.clear();
  inFlight.clear();
};

export const primeUserContextCompanyId = (userId: string, companyId: string | null) => {
  const existing = cache.get(userId);
  if (!existing) return;
  cache.set(userId, {
    value: {
      ...existing.value,
      effectiveCompanyId: companyId,
    },
    expiresAt: Date.now() + USER_CONTEXT_TTL_MS,
  });
};

export const fetchUserContext = async (
  userId: string,
  email?: string | null,
  options?: { forceRefresh?: boolean }
): Promise<UserContext> => {
  const cached = cache.get(userId);
  if (!options?.forceRefresh && cached && cached.expiresAt > Date.now()) return cached.value;
  if (!options?.forceRefresh) {
    const pending = inFlight.get(userId);
    if (pending) return pending;
  }

  const request = (async () => {
    const normalizedEmail = normalizeEmail(email);
    const { data: rpcData, error: rpcError } = await supabase.rpc('get_my_user_context');
    if (!rpcError) {
      const row = Array.isArray(rpcData) ? rpcData[0] : rpcData;
      if (row) {
        const value: UserContext = {
          userId,
          email: normalizeEmail(row.email) ?? normalizedEmail,
          companyId: row.company_id ?? null,
          groupId: row.group_id ?? null,
          effectiveCompanyId: row.effective_company_id ?? null,
          orderVendorOverride: row.order_vendor_override ?? null,
          company: row.effective_company_id
            ? {
                id: row.effective_company_id,
                domain: row.company_domain ?? null,
                logoUrl: row.logo_url ?? null,
                orderVendor: row.order_vendor ?? null,
                cityId: row.city_id ?? null,
                streetId: row.street_id ?? null,
              }
            : null,
        };
        cache.set(userId, { value, expiresAt: Date.now() + USER_CONTEXT_TTL_MS });
        return value;
      }
    }

    // Compatibility fallback while a newly published app is paired with an
    // older database migration during rollout.
    const { data: profile, error: profileError } = await supabase
      .from('AppUsers')
      .select('email,group_id,company_id,order_vendor_override')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (profileError) throw profileError;

    const resolvedEmail = normalizeEmail(profile?.email) ?? normalizedEmail;
    const groupId = profile?.group_id ?? null;
    const companyId = profile?.company_id ?? null;
    let effectiveCompanyId = groupId ?? companyId;

    if (!effectiveCompanyId && resolvedEmail?.includes('@')) {
      const domain = resolvedEmail.split('@').pop() ?? '';
      const { data: domainCompany, error: domainError } = await supabase
        .from('companies')
        .select('id')
        .ilike('domain', domain)
        .eq('group_type', 'domain')
        .limit(1)
        .maybeSingle();
      if (domainError) throw domainError;
      effectiveCompanyId = domainCompany?.id ?? null;
    }

    let company: UserContext['company'] = null;
    if (effectiveCompanyId) {
      const { data: companyRow, error: companyError } = await supabase
        .from('companies')
        .select('id,domain,logo_url,order_vendor,city_id,street_id')
        .eq('id', effectiveCompanyId)
        .maybeSingle();
      if (companyError) throw companyError;
      if (companyRow) {
        company = {
          id: companyRow.id,
          domain: companyRow.domain ?? null,
          logoUrl: companyRow.logo_url ?? null,
          orderVendor: companyRow.order_vendor ?? null,
          cityId: companyRow.city_id ?? null,
          streetId: companyRow.street_id ?? null,
        };
      }
    }

    const value: UserContext = {
      userId,
      email: resolvedEmail,
      companyId,
      groupId,
      effectiveCompanyId,
      orderVendorOverride: profile?.order_vendor_override ?? null,
      company,
    };
    cache.set(userId, { value, expiresAt: Date.now() + USER_CONTEXT_TTL_MS });
    return value;
  })().finally(() => {
    inFlight.delete(userId);
  });

  inFlight.set(userId, request);
  return request;
};
