import { and, eq, inArray } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import type { z } from "zod";
import type { Database } from "@/db/client";
import { midweekAssignments, midweekMeetings, operationalSchedules, users } from "@/db/schema";
import { chunked } from "@/lib/cleaning/meetings";
import { meetingById, operationalAssignments } from "@/lib/collision";
import { loadOperationalMeeting } from "@/lib/operational/meeting";
import { loadTemplates, type OperationalMeetingType } from "@/lib/operational/template";
import { eligibleFromContext, loadEligibilityContext, type EligibilityContext } from "@/lib/rbac/eligibility";
import { updateAssignmentSchema, type updateMidweekMeetingSchema } from "@/lib/validation/midweek";
import { assignOperationalSlotSchema } from "@/lib/validation/operational";
import { checkAssignmentPatch, NOT_ELIGIBLE, peopleInPatch, type AssignmentPatch, type PatchPerson } from "./assignmentPatch";
import { midweekPartsQuery } from "./details";

// Guardado de un planificador en UNA petición: una sola carga de elegibles para validar todo y las escrituras agrupadas en un solo viaje.
// Lo que no es válido se devuelve en `failed` y lo demás se guarda, igual que cuando cada parte era una petición.

export interface SaveFailure {
	status: number;
	error: string;
}
export type SaveFailures = Record<string, SaveFailure>;

/** «¿Puede esta persona…?» sobre un contexto ya cargado, recordando cada privilegio. */
export function eligibilityChecker(ctx: EligibilityContext): (privilegeId: string, userId: string) => boolean {
	const cache = new Map<string, Set<string>>();
	return (privilegeId, userId) => {
		let ids = cache.get(privilegeId);
		if (!ids) cache.set(privilegeId, (ids = new Set(eligibleFromContext(ctx, privilegeId).map((u) => u.id))));
		return ids.has(userId);
	};
}

/** Sexo y hogar de las personas: del contexto y, si alguna no está ahí (inactiva u oculta), de la base. */
export async function peopleLookup(db: Database, ctx: EligibilityContext, ids: string[]): Promise<(userId: string) => PatchPerson | undefined> {
	const missing = [...new Set(ids)].filter((id) => !ctx.users.has(id));
	const extra = new Map<string, PatchPerson>();
	for (const part of chunked(missing)) {
		const rows = await db.select({ id: users.id, gender: users.gender, householdId: users.householdId }).from(users).where(inArray(users.id, part));
		for (const r of rows) extra.set(r.id, r);
	}
	return (id) => ctx.users.get(id) ?? extra.get(id);
}

/** Escribe todo en un solo viaje. El lote es todo o nada: si algo lo tumba, se escribe uno por uno para que solo falle lo que falla. */
async function writeAll(db: Database, writes: { key: string; statement: BatchItem<"sqlite"> }[], failed: SaveFailures): Promise<void> {
	if (writes.length === 0) return;
	try {
		await db.batch(writes.map((w) => w.statement) as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
	} catch (error) {
		console.error(error);
		for (const w of writes) {
			try {
				await db.batch([w.statement]);
			} catch (e) {
				console.error(e);
				failed[w.key] = { status: 500, error: "internal_error" };
			}
		}
	}
}

/** Clave de los datos de la reunión (presidente, oración, canciones…) en `failed`. */
export const MEETING_KEY = "meeting";

export async function saveMidweek(
	db: Database,
	meetingId: string,
	input: { meeting?: z.infer<typeof updateMidweekMeetingSchema>; assignments: Record<string, unknown> },
) {
	const failed: SaveFailures = {};
	const patches = new Map<string, AssignmentPatch>();
	for (const [id, raw] of Object.entries(input.assignments)) {
		const parsed = updateAssignmentSchema.safeParse(raw);
		if (parsed.success) patches.set(id, parsed.data);
		else failed[id] = { status: 400, error: "invalid_body" };
	}

	const [ctx, current] = await Promise.all([
		loadEligibilityContext(db),
		db.select().from(midweekAssignments).where(eq(midweekAssignments.meetingId, meetingId)),
	]);
	const byId = new Map(current.map((a) => [a.id, a]));
	const isEligible = eligibilityChecker(ctx);
	const person = await peopleLookup(
		db,
		ctx,
		[...patches].flatMap(([id, patch]) => (byId.has(id) ? peopleInPatch(byId.get(id)!, patch) : [])),
	);

	const writes: { key: string; statement: BatchItem<"sqlite"> }[] = [];
	if (input.meeting && Object.keys(input.meeting).length > 0) {
		writes.push({ key: MEETING_KEY, statement: db.update(midweekMeetings).set(input.meeting).where(eq(midweekMeetings.id, meetingId)) });
	}
	for (const [id, patch] of patches) {
		const assignment = byId.get(id);
		if (!assignment) {
			failed[id] = { status: 404, error: "not_found" };
			continue;
		}
		const result = checkAssignmentPatch(assignment, patch, isEligible, person);
		if ("rejected" in result) failed[id] = result.rejected;
		else if (Object.keys(result.update).length > 0) {
			writes.push({ key: id, statement: db.update(midweekAssignments).set(result.update).where(eq(midweekAssignments.id, id)) });
		}
	}
	await writeAll(db, writes, failed);
	return { failed, ...(await readMidweek(db, meetingId)) };
}

/** Lo guardado de una reunión de entre semana, para refrescar la pantalla sin volver a cargarla entera. */
export async function readMidweek(db: Database, meetingId: string) {
	const where = meetingById("midweek", meetingId);
	const [[meeting], assignments, tasks] = await Promise.all([
		db.select().from(midweekMeetings).where(where).limit(1),
		midweekPartsQuery(db, where),
		operationalAssignments(db, "midweek", where),
	]);
	return { meeting: meeting ?? null, assignments, opAssignments: tasks.map(({ userId, label }) => ({ userId, label })) };
}

export async function saveOperational(db: Database, meetingType: OperationalMeetingType, meetingId: string, assignments: Record<string, unknown>) {
	const failed: SaveFailures = {};
	const templates = loadTemplates(db);
	const [ctx, slots] = await Promise.all([
		loadEligibilityContext(db),
		db
			.select({ id: operationalSchedules.id, privilegeId: operationalSchedules.privilegeId })
			.from(operationalSchedules)
			.where(and(eq(operationalSchedules.meetingType, meetingType), eq(operationalSchedules.meetingId, meetingId))),
		templates,
	]);
	const byId = new Map(slots.map((s) => [s.id, s]));
	const isEligible = eligibilityChecker(ctx);
	const writes: { key: string; statement: BatchItem<"sqlite"> }[] = [];
	for (const [id, assignedUserId] of Object.entries(assignments)) {
		const parsed = assignOperationalSlotSchema.safeParse({ assignedUserId });
		const slot = byId.get(id);
		if (!parsed.success) failed[id] = { status: 400, error: "invalid_body" };
		else if (!slot) failed[id] = { status: 404, error: "not_found" };
		else if (parsed.data.assignedUserId && !isEligible(slot.privilegeId, parsed.data.assignedUserId)) failed[id] = { status: 403, error: NOT_ELIGIBLE };
		else writes.push({ key: id, statement: db.update(operationalSchedules).set(parsed.data).where(eq(operationalSchedules.id, id)) });
	}
	await writeAll(db, writes, failed);
	const { items, program } = await loadOperationalMeeting(db, meetingType, meetingById(meetingType, meetingId), templates);
	return { failed, items, program };
}
