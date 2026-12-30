import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { operationalSchedules } from "@/db/schema";
import { loadOperationalMeeting, openOperationalMeeting } from "@/lib/operational/meeting";
import { errorResponse } from "@/lib/api/errors";
import { meetingById } from "@/lib/collision";
import { getSession } from "@/lib/auth/session";
import { assertCanAccessOperationalModule } from "@/lib/rbac/guards";
import { saveOperational } from "@/lib/planner/save";
import { createOperationalSlotSchema, saveOperationalSchema } from "@/lib/validation/operational";

export async function GET(request: Request) {
	try {
		const session = await getSession();
		assertCanAccessOperationalModule(session);

		const { searchParams } = new URL(request.url);
		const meetingTypeParam = searchParams.get("meetingType");
		const meetingId = searchParams.get("meetingId");
		if ((meetingTypeParam !== "midweek" && meetingTypeParam !== "weekend") || !meetingId) {
			return NextResponse.json({ error: "missing_meeting" }, { status: 400 });
		}
		const meetingType: "midweek" | "weekend" = meetingTypeParam;

		const db = getDb();

		const { items } = await openOperationalMeeting(db, meetingType, meetingId);
		return NextResponse.json({ items });
	} catch (error) {
		return errorResponse(error);
	}
}

export async function POST(request: Request) {
	try {
		const session = await getSession();
		assertCanAccessOperationalModule(session);

		const parsed = createOperationalSlotSchema.safeParse(await request.json().catch(() => null));
		if (!parsed.success) {
			return NextResponse.json({ error: "invalid_body", details: parsed.error.flatten() }, { status: 400 });
		}

		const db = getDb();
		const [created] = await db
			.insert(operationalSchedules)
			.values(parsed.data)
			.returning({ id: operationalSchedules.id });

		const { meetingType, meetingId } = parsed.data;
		const { items } = await loadOperationalMeeting(db, meetingType, meetingById(meetingType, meetingId));
		return NextResponse.json({ id: created.id, items }, { status: 201 });
	} catch (error) {
		return errorResponse(error);
	}
}

/** Guarda de una vez las asignaciones de una reunión: `{meetingType, meetingId, assignments: {puesto: persona|null}}`. Lo que no es válido
 * vuelve en `failed` y lo demás queda guardado; la respuesta trae los puestos como quedaron. */
export async function PATCH(request: Request) {
	try {
		const session = await getSession();
		assertCanAccessOperationalModule(session);

		const parsed = saveOperationalSchema.safeParse(await request.json().catch(() => null));
		if (!parsed.success) return NextResponse.json({ error: "invalid_body", details: parsed.error.flatten() }, { status: 400 });

		return NextResponse.json(await saveOperational(getDb(), parsed.data.meetingType, parsed.data.meetingId, parsed.data.assignments));
	} catch (error) {
		return errorResponse(error);
	}
}
