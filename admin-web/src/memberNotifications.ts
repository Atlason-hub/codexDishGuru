import { apiFetch } from "./apiClient";

export type MemberSection = "companies" | "groups";
export type MemberCounts = Record<MemberSection, number>;

export async function fetchMemberCounts(): Promise<MemberCounts> {
  const response = await apiFetch("/api/member-notifications", { cache: "no-store" });
  if (!response.ok) throw new Error("Could not load new-member counts.");
  return response.json() as Promise<MemberCounts>;
}

export async function reviewMembers(section: MemberSection): Promise<MemberCounts> {
  const response = await apiFetch("/api/member-notifications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ section })
  });
  if (!response.ok) throw new Error("Could not mark members as reviewed.");
  return response.json() as Promise<MemberCounts>;
}
