import { fetchSupabase, fetchSupabaseJson, json, requireAdmin, type Env, type PagesFunction } from "../_lib/cloudflare";

type State = { companies: string[]; groups: string[] };
type Member = { user_id: string | null; company_id: string | null; group_id: string | null };

const handle: PagesFunction<Env> = async ({ env, request }) => {
  const access = await requireAdmin(env, request);
  if (access instanceof Response) return access;
  const section = request.method === "POST" ? (await request.json().catch(() => null) as { section?: string } | null)?.section : null;
  if (request.method === "POST" && section !== "companies" && section !== "groups") return json({ error: "Invalid section" }, { status: 400 });
  try {
    const members = await fetchSupabaseJson<Member[]>(env, "AppUsers?select=user_id,company_id,group_id");
    const companyIds = new Set<string>();
    const groupIds = new Set<string>();
    for (const member of members) {
      if (!member.user_id) continue;
      if (member.group_id) groupIds.add(`${member.group_id}:${member.user_id}`);
      else if (member.company_id) companyIds.add(`${member.company_id}:${member.user_id}`);
    }
    const current: State = { companies: [...companyIds], groups: [...groupIds] };
    const path = `admin_member_notification_state?admin_id=eq.${encodeURIComponent(access.userId)}&select=companies,groups`;
    let seen = (await fetchSupabaseJson<State[]>(env, path))[0];
    if (!seen) {
      const response = await fetchSupabase(env, "admin_member_notification_state?on_conflict=admin_id", {
        method: "POST", headers: { "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates" },
        body: JSON.stringify({ admin_id: access.userId, ...current })
      });
      if (!response.ok) throw new Error(await response.text());
      seen = (await fetchSupabaseJson<State[]>(env, path))[0] ?? current;
    }
    if (section === "companies" || section === "groups") {
      const response = await fetchSupabase(env, `admin_member_notification_state?admin_id=eq.${encodeURIComponent(access.userId)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [section]: current[section], updated_at: new Date().toISOString() })
      });
      if (!response.ok) throw new Error(await response.text());
      seen = { ...seen, [section]: current[section] };
    }
    return json({
      companies: current.companies.filter((id) => !seen.companies.includes(id)).length,
      groups: current.groups.filter((id) => !seen.groups.includes(id)).length
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Failed to load members" }, { status: 500 });
  }
};

export const onRequestGet = handle;
export const onRequestPost = handle;
