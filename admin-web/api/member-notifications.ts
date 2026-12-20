import type { VercelRequest, VercelResponse } from "@vercel/node";
import { requireAdmin } from "./_auth";

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || "";
const SERVICE_ROLE = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
type State = { companies: string[]; groups: string[] };
type Member = { user_id: string | null; company_id: string | null; group_id: string | null };

async function query<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init, headers: { apikey: SERVICE_ROLE, Authorization: `Bearer ${SERVICE_ROLE}`, ...init.headers }
  });
  if (!response.ok) throw new Error(await response.text());
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const access = await requireAdmin(req, res);
  if (!access) return;
  if (!SUPABASE_URL || !SERVICE_ROLE) return res.status(500).json({ error: "Missing Supabase settings" });
  const section = req.method === "POST" ? (req.body as { section?: string } | null)?.section : null;
  if (req.method === "POST" && section !== "companies" && section !== "groups") return res.status(400).json({ error: "Invalid section" });
  try {
    const members = await query<Member[]>("AppUsers?select=user_id,company_id,group_id");
    const companyIds = new Set<string>();
    const groupIds = new Set<string>();
    for (const member of members) {
      if (!member.user_id) continue;
      if (member.group_id) groupIds.add(`${member.group_id}:${member.user_id}`);
      else if (member.company_id) companyIds.add(`${member.company_id}:${member.user_id}`);
    }
    const current: State = { companies: [...companyIds], groups: [...groupIds] };
    const path = `admin_member_notification_state?admin_id=eq.${encodeURIComponent(access.userId)}&select=companies,groups`;
    let seen = (await query<State[]>(path))[0];
    if (!seen) {
      await query("admin_member_notification_state?on_conflict=admin_id", {
        method: "POST", headers: { "Content-Type": "application/json", Prefer: "resolution=ignore-duplicates" },
        body: JSON.stringify({ admin_id: access.userId, ...current })
      });
      seen = (await query<State[]>(path))[0] ?? current;
    }
    if (section === "companies" || section === "groups") {
      await query(`admin_member_notification_state?admin_id=eq.${encodeURIComponent(access.userId)}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [section]: current[section], updated_at: new Date().toISOString() })
      });
      seen = { ...seen, [section]: current[section] };
    }
    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).json({
      companies: current.companies.filter((id) => !seen.companies.includes(id)).length,
      groups: current.groups.filter((id) => !seen.groups.includes(id)).length
    });
  } catch (error) {
    return res.status(500).json({ error: error instanceof Error ? error.message : "Failed to load members" });
  }
}
