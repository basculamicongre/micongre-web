import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { midweekAssignments } from "@/db/schema";
import { errorResponse } from "@/lib/api/errors";
import { getSession } from "@/lib/auth/session";
import { checkAssignmentPatch, peopleInPatch } from "@/lib/planner/assignmentPatch";
import { eligibilityChecker, peopleLookup, readMidweek } from "@/lib/planner/save";
import { assertCanAccessMidweekModule } from "@/lib/rbac/guards";
import { loadEligibilityContext } from "@/lib/rbac/eligibility";
import { RbacError } from "@/lib/rbac/errors";
import { updateAssignmentSchema } from "@/lib/validation/midweek";

export async function PATCH(
	request: Request,
	{ params }: { params: Promise<{ id: string; assignmentId: string }> },
) {
	try {
		const session = await getSession();
		assertCanAccessMidweekModule(session);
		const { assignmentId } = await params;

		const parsed = updateAssignmentSchema.safeParse(await request.json().catch(() => null));
		if (!parsed.success) {
			return NextResponse.json({ error: "invalid_body", details: parsed.error.flatten() }, { status: 400 });
		}

		const db = getDb();
		const [[assignment], ctx] = await Promise.all([
			db.select().from(midweekAssignments).where(eq(midweekAssignments.id, assignmentId)).limit(1),
			loadEligibilityContext(db),
		]);
		if (!assignment) return NextResponse.json({ error: "not_found" }, { status: 404 });

		const person = await peopleLookup(db, ctx, peopleInPatch(assignment, parsed.data));
		const result = checkAssignmentPatch(assignment, parsed.data, eligibilityChecker(ctx), person);
		if ("rejected" in result) return NextResponse.json({ error: result.rejected.error }, { status: result.rejected.status });

		await db
			.update(midweekAssignments)
			.set(result.update)
			.where(and(eq(midweekAssignments.id, assignmentId)));

		// Asignar no notifica: el push sale solo al presionar "Enviar" (ver
		// ../../notify/route.ts).
		return NextResponse.json({ ok: true });
	} catch (error) {
		return errorResponse(error);
	}
}

export async function DELETE(
	_request: Request,
	{ params }: { params: Promise<{ id: string; assignmentId: string }> },
) {
	try {
		const session = await getSession();
		assertCanAccessMidweekModule(session);
		const { id: meetingId, assignmentId } = await params;

		const db = getDb();
		const [assignment] = await db
			.select({ sectionType: midweekAssignments.sectionType })
			.from(midweekAssignments)
			.where(eq(midweekAssignments.id, assignmentId))
			.limit(1);

		if (!assignment) return NextResponse.json({ error: "not_found" }, { status: 404 });
		if (!["student_assignment", "living_custom"].includes(assignment.sectionType)) {
			throw new RbacError("Solo se pueden quitar asignaciones estudiantiles o personalizadas — las demás secciones son fijas.");
		}

		await db.delete(midweekAssignments).where(eq(midweekAssignments.id, assignmentId));
		return NextResponse.json({ ok: true, assignments: (await readMidweek(db, meetingId)).assignments });
	} catch (error) {
		return errorResponse(error);
	}
}
