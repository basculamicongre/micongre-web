import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { speakers, weekendMeetings } from "@/db/schema";
import { errorResponse } from "@/lib/api/errors";
import { getSession } from "@/lib/auth/session";
import { NOT_ELIGIBLE } from "@/lib/planner/assignmentPatch";
import { eligibilityChecker } from "@/lib/planner/save";
import { loadAssignableSpeakers } from "@/lib/planner/week";
import { loadEligibilityContext } from "@/lib/rbac/eligibility";
import { RbacError } from "@/lib/rbac/errors";
import { assertCanAccessWeekendModule } from "@/lib/rbac/guards";
import { PRIVILEGE_CODES, PRIVILEGE_IDS } from "@/lib/rbac/roles";
import { updateWeekendMeetingSchema } from "@/lib/validation/weekend";
import { loadWeekendDetail } from "@/lib/planner/details";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	try {
		// Lectura abierta a toda persona con sesión; las notas internas solo para quien administra el módulo.
		const session = await getSession();
		if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
		const canSeeNotes = session.role === "admin" || session.privilegeCodes.includes(PRIVILEGE_CODES.WEEKEND_ACCESS);
		const { id } = await params;

		const db = getDb();
		const result = await loadWeekendDetail(db, eq(weekendMeetings.id, id), { userId: session.userId, canSeeNotes });
		if (!result) return NextResponse.json({ error: "not_found" }, { status: 404 });
		return NextResponse.json(result);
	} catch (error) {
		return errorResponse(error);
	}
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
	try {
		const session = await getSession();
		assertCanAccessWeekendModule(session);
		const { id } = await params;

		const parsed = updateWeekendMeetingSchema.safeParse(await request.json().catch(() => null));
		if (!parsed.success) {
			return NextResponse.json({ error: "invalid_body", details: parsed.error.flatten() }, { status: 400 });
		}

		const db = getDb();
		const patch = { ...parsed.data };

		const [[existing], ctx, [speaker]] = await Promise.all([
			db.select({ id: weekendMeetings.id }).from(weekendMeetings).where(eq(weekendMeetings.id, id)).limit(1),
			loadEligibilityContext(db),
			patch.speakerId ? db.select().from(speakers).where(eq(speakers.id, patch.speakerId)).limit(1) : [],
		]);
		if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });

		// Revalida elegibilidad en el servidor para cada rol que se está fijando
		// — nunca confía en que la opción vino realmente del selector filtrado.
		const isEligible = eligibilityChecker(ctx);
		const eligibilityChecks: Array<[string | null | undefined, string]> = [
			[patch.chairmanUserId, PRIVILEGE_IDS.WEEKEND_CHAIRMAN],
			[patch.watchtowerConductorId, PRIVILEGE_IDS.WATCHTOWER_CONDUCTOR],
			[patch.watchtowerReaderId, PRIVILEGE_IDS.WATCHTOWER_READER],
			[patch.prayerUserId, PRIVILEGE_IDS.CONGREGATION_PRAYER],
		];
		for (const [userId, privilegeId] of eligibilityChecks) {
			if (userId && !isEligible(privilegeId, userId)) throw new RbacError(NOT_ELIGIBLE);
		}

		// Un orador visitante no tiene privilegios que revalidar; uno local debe
		// seguir siendo elegible para el privilegio de orador de discurso público.
		if (patch.speakerId) {
			if (!speaker) return NextResponse.json({ error: "speaker_not_found" }, { status: 400 });
			if (speaker.kind === "local" && speaker.userId && !isEligible(PRIVILEGE_IDS.PUBLIC_TALK_SPEAKER, speaker.userId)) {
				throw new RbacError(NOT_ELIGIBLE);
			}
		}

		// Asignar no notifica: el push sale solo al presionar "Enviar" (ver
		// ./notify/route.ts).
		const [meeting] = await db.update(weekendMeetings).set(patch).where(eq(weekendMeetings.id, id)).returning();

		// La pantalla se actualiza con esto, sin volver a cargar todo. Al cambiar de orador, el anterior puede dejar de ofrecerse.
		const offered = patch.speakerId !== undefined ? await loadAssignableSpeakers(db, id, ctx) : undefined;
		return NextResponse.json({ ok: true, meeting, speakers: offered });
	} catch (error) {
		return errorResponse(error);
	}
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
	try {
		const session = await getSession();
		assertCanAccessWeekendModule(session);
		const { id } = await params;

		const db = getDb();
		await db.delete(weekendMeetings).where(eq(weekendMeetings.id, id));

		return NextResponse.json({ ok: true });
	} catch (error) {
		return errorResponse(error);
	}
}
