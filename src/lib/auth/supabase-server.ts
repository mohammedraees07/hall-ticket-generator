import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { AuthContext, UserRole } from "./roles";

let supabaseServerClient: SupabaseClient | null = null;

export function getSupabaseServer(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    return null;
  }

  if (!supabaseServerClient) {
    supabaseServerClient = createClient(url, key, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
  }

  return supabaseServerClient;
}

const VALID_ROLES: UserRole[] = ["ADMIN", "STAFF", "STUDENT", "ACCOUNTS", "PRINCIPAL"];

/**
 * Resolves the caller from a Supabase access token (Authorization header or
 * sb-access-token cookie). The role comes only from app_metadata or the
 * user_profiles table: other cookies, user_metadata and the email address can
 * all be set by the user and must never grant access.
 */
export async function getAuthContext(req: NextRequest): Promise<AuthContext | null> {
  const supabase = getSupabaseServer();
  if (!supabase) return null;

  // 1. Try Authorization header
  const authHeader = req.headers.get("authorization");
  let token = authHeader?.startsWith("Bearer ") ? authHeader.substring(7) : null;

  // 2. Try cookie
  if (!token) {
    token = req.cookies.get("sb-access-token")?.value || null;
  }

  if (!token) return null;

  try {
    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) return null;

    const appMeta = data.user.app_metadata || {};
    let role = appMeta.role as UserRole | undefined;
    let studentId = appMeta.studentId ? Number(appMeta.studentId) : undefined;

    if (!role || !VALID_ROLES.includes(role)) {
      const { data: profile } = await supabase
        .from("user_profiles")
        .select("role, student_id")
        .eq("id", data.user.id)
        .maybeSingle();

      if (!profile?.role || !VALID_ROLES.includes(profile.role)) return null;
      role = profile.role as UserRole;
      if (profile.student_id) studentId = Number(profile.student_id);
    }

    return {
      id: data.user.id,
      email: data.user.email || "",
      role,
      studentId,
      usn: appMeta.usn,
    };
  } catch (err) {
    console.error("Auth context resolution error:", err);
    return null;
  }
}
