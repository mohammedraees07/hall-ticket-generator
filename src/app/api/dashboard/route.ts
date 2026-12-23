import { NextRequest, NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { getAuthContext } from "@/lib/auth/supabase-server";
import { assertRole } from "@/lib/auth/roles";
import { ApiError, handleApiError } from "@/lib/errors/api-error";

export async function GET(req: NextRequest) {
  try {
    const access = assertRole(await getAuthContext(req), ["ADMIN", "STAFF"]);
    if (!access.allowed) throw new ApiError(access.reason || "Forbidden", 403);
    const summary = await dataStore.getDashboardSummary();
    return NextResponse.json(summary);
  } catch (error) {
    return handleApiError(error);
  }
}
