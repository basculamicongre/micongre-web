import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import type { Database } from "@/db/client";
import { midweekAssignments, midweekMeetings, operationalSchedules, privileges, speakers, weekendMeetings } from "@/db/schema";
import { SECTION_LABELS } from "@/lib/rbac/roles";

/**
 * Alertas de colisión no bloqueantes (spec: "alerta de colisiones", no un
 * bloqueo duro) — avisa si la persona ya tiene otra asignación el mismo día
 * (programa de la reunión o tareas operativas). El admin puede seguir
 * guardando; solo se le avisa.
 */

export interface MeetingAssignment {
	userId: string;
	label: string;
	operationalId?: string;
}

/** Subconsulta con el id de la reunión que cumple `where`: por id, o la primera de una semana. */
export function meetingIdQuery(db: Database, meetingType: "midweek" | "weekend", where: SQL) {
	const table = meetingType === "midweek" ? midweekMeetings : weekendMeetings;
	return db.select({ id: table.id }).from(table).where(where).orderBy(asc(table.meetingDate)).limit(1);
}

/** Asignaciones del programa (sin tareas operativas) de las reuniones que cumplan `where` (sobre la tabla de reuniones de ese tipo).
 * `where` permite pedir una reunión por id o por semana, sin saber antes su id. */
export async function programAssignments(db: Database, meetingType: "midweek" | "weekend", where: SQL): Promise<MeetingAssignment[]> {
	const out: MeetingAssignment[] = [];
	if (meetingType === "midweek") {
		const [meetings, rows] = await Promise.all([
			db.select({ chairmanUserId: midweekMeetings.chairmanUserId }).from(midweekMeetings).where(where).orderBy(asc(midweekMeetings.meetingDate)).limit(1),
			db
				.select({
					sectionType: midweekAssignments.sectionType,
					sectionTitle: midweekAssignments.sectionTitle,
					mainAssigneeId: midweekAssignments.mainAssigneeId,
					assistantAssigneeId: midweekAssignments.assistantAssigneeId,
				})
				.from(midweekAssignments)
				.where(inArray(midweekAssignments.meetingId, meetingIdQuery(db, "midweek", where))),
		]);
		if (meetings[0]?.chairmanUserId) out.push({ userId: meetings[0].chairmanUserId, label: "Presidente" });
		for (const r of rows) {
			const label =
				r.sectionType === "living_custom"
					? (r.sectionTitle ?? "Asignación")
					: (SECTION_LABELS[r.sectionType] ?? r.sectionType);
			if (r.mainAssigneeId) out.push({ userId: r.mainAssigneeId, label });
			if (r.assistantAssigneeId) out.push({ userId: r.assistantAssigneeId, label: `${label} (ayudante)` });
		}
		return out;
	}
	const [meeting] = await db
		.select({
			chairmanUserId: weekendMeetings.chairmanUserId,
			speakerUserId: speakers.userId,
			watchtowerConductorId: weekendMeetings.watchtowerConductorId,
			watchtowerReaderId: weekendMeetings.watchtowerReaderId,
			prayerUserId: weekendMeetings.prayerUserId,
		})
		.from(weekendMeetings)
		.leftJoin(speakers, eq(speakers.id, weekendMeetings.speakerId))
		.where(where)
		.orderBy(asc(weekendMeetings.meetingDate))
		.limit(1);
	const roles: [string, string | null | undefined][] = [
		["Presidente", meeting?.chairmanUserId],
		["Orador", meeting?.speakerUserId],
		["Conductor de La Atalaya", meeting?.watchtowerConductorId],
		["Lector de La Atalaya", meeting?.watchtowerReaderId],
		["Oración", meeting?.prayerUserId],
	];
	for (const [label, userId] of roles) if (userId) out.push({ userId, label });
	return out;
}

/** Tareas operativas ya asignadas de la reunión que cumpla `where`. */
export async function operationalAssignments(db: Database, meetingType: "midweek" | "weekend", where: SQL): Promise<MeetingAssignment[]> {
	const tasks = await db
		.select({
			id: operationalSchedules.id,
			userId: operationalSchedules.assignedUserId,
			name: privileges.name,
			position: operationalSchedules.position,
		})
		.from(operationalSchedules)
		.innerJoin(privileges, eq(privileges.id, operationalSchedules.privilegeId))
		.where(
			and(
				eq(operationalSchedules.meetingType, meetingType),
				inArray(operationalSchedules.meetingId, meetingIdQuery(db, meetingType, where)),
			),
		);
	return tasks.flatMap((t) => (t.userId ? [{ userId: t.userId, label: taskLabel(t.name, t.position), operationalId: t.id }] : []));
}

export function taskLabel(name: string, position: string | null): string {
	return `${name}${position ? ` (${position})` : ""}`;
}

/** Condición «esta reunión» para las funciones de arriba. */
export function meetingById(meetingType: "midweek" | "weekend", meetingId: string): SQL {
	return eq(meetingType === "midweek" ? midweekMeetings.id : weekendMeetings.id, meetingId);
}

/** Asignaciones de la reunión (programa + tareas operativas) por persona. */
export async function listMeetingAssignments(
	db: Database,
	meetingType: "midweek" | "weekend",
	meetingId: string,
): Promise<MeetingAssignment[]> {
	const where = meetingById(meetingType, meetingId);
	const [program, tasks] = await Promise.all([programAssignments(db, meetingType, where), operationalAssignments(db, meetingType, where)]);
	return [...program, ...tasks];
}

/** Aviso de una persona sobre la lista ya cargada de la reunión (puro: se carga una vez para todos los puestos). */
export function collisionWarnings(all: MeetingAssignment[], assignedUserId: string, excludeScheduleId?: string): string[] {
	const others = all
		.filter((a) => a.userId === assignedUserId && (!excludeScheduleId || a.operationalId !== excludeScheduleId))
		.map((a) => a.label);
	return others.length > 0 ? [`Ya está asignado este día como: ${[...new Set(others)].join(", ")}.`] : [];
}

export async function checkOperationalCollisions(
	db: Database,
	meetingType: "midweek" | "weekend",
	meetingId: string,
	assignedUserId: string,
	excludeScheduleId?: string,
): Promise<string[]> {
	return collisionWarnings(await listMeetingAssignments(db, meetingType, meetingId), assignedUserId, excludeScheduleId);
}
