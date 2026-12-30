import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { midweekMeetings } from "@/db/schema";
import { errorResponse } from "@/lib/api/errors";
import { getSession } from "@/lib/auth/session";
import { assertCanAccessMidweekModule } from "@/lib/rbac/guards";
import { PRIVILEGE_CODES } from "@/lib/rbac/roles";
import { updateMidweekMeetingSchema } from "@/lib/validation/midweek";
import { loadMidweekDetail } from "@/lib/planner/details";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	try {
		// Lectura abierta a toda persona con sesión (la app móvil muestra el programa a todos); solo las notas internas
		// quedan reservadas a quien administra el módulo. Escribir sigue exigiendo el privilegio.
		const session = await getSession();
		if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
		const canSeeNotes = session.role === "admin" || session.privilegeCodes.includes(PRIVILEGE_CODES.MIDWEEK_ACCESS);
		const { id } = await params;

		const db = getDb();
		const result = await loadMidweekDetail(db, eq(midweekMeetings.id, id));
		if (!result) return NextResponse.json({ error: "not_found" }, { status: 404 });
		if (!canSeeNotes) result.meeting.notes = null;

		return NextResponse.json(result);
	} catch (error) {
		return errorResponse(error);
	}
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
	try {
		const session = await getSession();
		assertCanAccessMidweekModule(session);
		const { id } = await params;

		const parsed = updateMidweekMeetingSchema.safeParse(await request.json().catch(() => null));
		if (!parsed.success) {
			return NextResponse.json({ error: "invalid_body", details: parsed.error.flatten() }, { status: 400 });
		}

		const db = getDb();
		await db.update(midweekMeetings).set(parsed.data).where(eq(midweekMeetings.id, id));

		return NextResponse.json({ ok: true });
	} catch (error) {
		return errorResponse(error);
	}
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	try {
		const session = await getSession();
		assertCanAccessMidweekModule(session);
		const { id } = await params;

		const db = getDb();
		await db.delete(midweekMeetings).where(eq(midweekMeetings.id, id));

		return NextResponse.json({ ok: true });
	} catch (error) {
		return errorResponse(error);
	}
}
