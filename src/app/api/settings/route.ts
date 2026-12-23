import { NextRequest, NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { collegeSettingsSchema } from "@/lib/validation/settings.schema";
import { handleApiError, ApiError } from "@/lib/errors/api-error";
import { getAuthContext } from "@/lib/auth/supabase-server";
import { assertRole } from "@/lib/auth/roles";

export async function GET() {
  try {
    const settings = await dataStore.getSettings();
    return NextResponse.json(settings);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const auth = await getAuthContext(req);
    const roleCheck = assertRole(auth, ["ADMIN", "PRINCIPAL"]);
    if (!roleCheck.allowed) {
      throw new ApiError(roleCheck.reason || "Forbidden: Only administrators and the Principal can update settings", 403);
    }

    const body = await req.json();
    let validated = collegeSettingsSchema.partial().parse(body);

    // The Principal manages their own signature and seal, nothing else
    if (auth?.role === "PRINCIPAL") {
      validated = Object.fromEntries(
        Object.entries(validated).filter(([key]) => /^(principal|seal)/.test(key))
      );
    }

    const updated = await dataStore.updateSettings(validated);
    return NextResponse.json(updated);
  } catch (error) {
    return handleApiError(error);
  }
}

