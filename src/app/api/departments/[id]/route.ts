import { NextRequest, NextResponse } from "next/server";
import { dataStore } from "@/lib/data-store";
import { getAuthContext } from "@/lib/auth/supabase-server";
import { assertRole } from "@/lib/auth/roles";
import { ApiError, handleApiError } from "@/lib/errors/api-error";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = assertRole(await getAuthContext(req), ["ADMIN"]);
    if (!access.allowed) throw new ApiError(access.reason || "Forbidden", 403);
    const { id } = await params;
    const body = await req.json();
    const updated = await dataStore.updateDepartment(Number(id), body);
    if (!updated) {
      return NextResponse.json({ error: "Department not found" }, { status: 404 });
    }
    return NextResponse.json(updated);
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const access = assertRole(await getAuthContext(req), ["ADMIN"]);
    if (!access.allowed) throw new ApiError(access.reason || "Forbidden", 403);
    const { id } = await params;
    const deleted = await dataStore.deleteDepartment(Number(id));
    if (!deleted) {
      return NextResponse.json({ error: "Department not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return handleApiError(error);
  }
}
