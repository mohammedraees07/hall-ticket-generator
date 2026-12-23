"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Session, User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "./supabase-client";
import { UserRole } from "./roles";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  usn?: string;
  studentId?: number;
}

interface AuthContextType {
  user: AuthUser | null;
  role?: UserRole;
  loading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  isStudent: boolean;
  isAccounts: boolean;
  isPrincipal: boolean;
  login: (email: string, pass: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  role: undefined,
  loading: false,
  isAuthenticated: false,
  isAdmin: false,
  isStaff: false,
  isStudent: false,
  isAccounts: false,
  isPrincipal: false,
  login: async () => ({ success: true }),
  logout: async () => {},
});

const VALID_ROLES: UserRole[] = ["ADMIN", "STAFF", "STUDENT", "ACCOUNTS", "PRINCIPAL"];

// Pages that work without signing in
const isPublicPath = (pathname: string) => pathname === "/login" || pathname.startsWith("/verify");

// Mirrors the server: only administrator-controlled app_metadata decides the role
function toAuthUser(account: User): AuthUser | null {
  const meta = account.app_metadata || {};
  const role = meta.role as UserRole | undefined;
  if (!role || !VALID_ROLES.includes(role)) return null;

  const rawName = meta.name || account.user_metadata?.name || account.email?.split("@")[0] || role;
  return {
    id: account.id,
    email: account.email || "",
    name: String(rawName).replace(/\s*\(.*?\)\s*/g, "").trim(),
    role,
    usn: meta.usn,
    studentId: meta.studentId ? Number(meta.studentId) : undefined,
  };
}

// API routes read the access token from this cookie
const setTokenCookie = (token: string) => {
  document.cookie = `sb-access-token=${token}; path=/; max-age=604800; SameSite=Lax`;
};

const clearAuthCookies = () => {
  // sb-role, sb-usn and sb-student-id are no longer used; clear old copies
  for (const name of ["sb-access-token", "sb-role", "sb-usn", "sb-student-id"]) {
    document.cookie = `${name}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  }
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionReady, setSessionReady] = useState(false);
  const router = useRouter();
  const pathname = usePathname();

  const applySession = (session: Session | null): AuthUser | null => {
    const nextUser = session?.user ? toAuthUser(session.user) : null;
    if (session && nextUser) {
      setTokenCookie(session.access_token);
    } else {
      clearAuthCookies();
    }
    // Token refreshes must not look like a new user, or pages reload their data
    setUser((prev) => (JSON.stringify(prev) === JSON.stringify(nextUser) ? prev : nextUser));
    return nextUser;
  };

  useEffect(() => {
    const finish = () => {
      setLoading(false);
      setSessionReady(true);
    };

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      finish();
      return;
    }

    supabase.auth
      .getSession()
      .then(({ data }) => applySession(data.session))
      .catch(() => applySession(null))
      .finally(finish);

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      applySession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  const login = async (email: string, pass: string): Promise<{ success: boolean; error?: string }> => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      return { success: false, error: "Sign-in is not configured. Set the Supabase URL and anon key." };
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password: pass,
      });
      if (error || !data.session) {
        return { success: false, error: error?.message || "Invalid email or password." };
      }

      const signedIn = applySession(data.session);
      if (!signedIn) {
        await supabase.auth.signOut();
        return { success: false, error: "This account has no portal role assigned. Contact the administrator." };
      }

      if (signedIn.role === "ACCOUNTS") router.push("/accounts");
      else if (signedIn.role === "PRINCIPAL") router.push("/principal");
      else if (signedIn.role === "STUDENT") router.push("/student-portal");
      else router.push("/dashboard");
      return { success: true };
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    // 1. Immediately wipe client credentials & session cookies
    if (typeof window !== "undefined") {
      try {
        sessionStorage.clear();
      } catch {}
    }
    clearAuthCookies();
    setUser(null);

    // 2. Revoke Supabase session
    const supabase = getSupabaseBrowserClient();
    if (supabase) {
      // Wait, or the page navigates away and the stored session signs back in
      await supabase.auth.signOut().catch(() => {});
    }

    // 3. Immediately hard-navigate directly to /login
    if (typeof window !== "undefined") {
      window.location.replace("/login");
    } else {
      router.replace("/login");
    }
  };

  const role = user?.role;

  return (
    <AuthContext.Provider
      value={{
        user,
        role,
        loading,
        isAuthenticated: Boolean(user),
        isAdmin: role === "ADMIN",
        isStaff: role === "STAFF",
        isStudent: role === "STUDENT",
        isAccounts: role === "ACCOUNTS",
        isPrincipal: role === "PRINCIPAL",
        login,
        logout,
      }}
    >
      {/* Protected pages fetch on mount, so hold them until the token cookie is fresh */}
      {sessionReady || isPublicPath(pathname) ? (
        children
      ) : (
        <div className="min-h-screen flex items-center justify-center">
          <p className="text-xs font-mono text-[var(--muted-foreground)] animate-pulse">Checking credentials...</p>
        </div>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
