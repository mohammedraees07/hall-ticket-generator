import { NextRequest, NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { getAuthContext } from "@/lib/auth/supabase-server";
import { assertResourceAccess } from "@/lib/auth/roles";
import { ApiError, handleApiError } from "@/lib/errors/api-error";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await getAuthContext(req);
    if (!auth) throw new ApiError("Authentication is required.", 401);
    const { id } = await params;
    const ticket = await dataStore.getHallTicketById(Number(id));
    if (!ticket) {
      return NextResponse.json({ error: "Hall ticket not found" }, { status: 404 });
    }
    const access = assertResourceAccess(auth, ticket.studentId);
    if (!access.allowed) throw new ApiError(access.reason || "Forbidden", 403);
    return NextResponse.json(ticket);
  } catch (error) {
    return handleApiError(error);
  }
}
