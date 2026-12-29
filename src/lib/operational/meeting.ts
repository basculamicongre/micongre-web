import { and, asc, eq, inArray, type SQL } from "drizzle-orm";
import type { Database } from "@/db/client";
import { operationalSchedules, privileges, users } from "@/db/schema";
import { collisionWarnings, meetingById, meetingIdQuery, programAssignments, taskLabel, type MeetingAssignment } from "@/lib/collision";
import { NON_MEETING_OPERATIONAL_IDS } from "@/lib/rbac/roles";
import { loadTemplates, slotDisplayName, sortByTemplate, syncMeetingsToTemplate, type OperationalMeetingType, type TemplateSlot } from "./template";

export interface OperationalItem {
	id: string;
	privilegeId: string;
	privilegeName: string;
	position: string | null;
	assignedUserId: string | null;
	assignedUserName: string | null;
	warnings: string[];
}

export interface OperationalMeeting {
	items: OperationalItem[];
	/** Asignaciones del programa de la reunión, para los avisos de doble asignación. */
	program: { userId: string; label: string }[];
	/** La reunión todavía no tiene ningún puesto: hay que armarla con la plantilla. */
	unseeded: boolean;
}

/** Puestos de una reunión en el orden de la plantilla, con sus avisos (calculados una sola vez para todos) y su programa. */
export async function loadOperationalMeeting(
	db: Database,
	meetingType: OperationalMeetingType,
	where: SQL,
	templates: Promise<Record<OperationalMeetingType, TemplateSlot[]>> = loadTemplates(db),
): Promise<OperationalMeeting> {
	const [rows, program, template] = await Promise.all([
		db
			.select({
				id: operationalSchedules.id,
				privilegeId: operationalSchedules.privilegeId,
				privilegeName: privileges.name,
				position: operationalSchedules.position,
				assignedUserId: operationalSchedules.assignedUserId,
				assignedUserName: users.fullName,
			})
			.from(operationalSchedules)
			.innerJoin(privileges, eq(privileges.id, operationalSchedules.privilegeId))
			.leftJoin(users, eq(users.id, operationalSchedules.assignedUserId))
			.where(
				and(eq(operationalSchedules.meetingType, meetingType), inArray(operationalSchedules.meetingId, meetingIdQuery(db, meetingType, where))),
			)
			.orderBy(asc(privileges.name)),
		programAssignments(db, meetingType, where),
		templates,
	]);
	const all: MeetingAssignment[] = [
		...program,
		...rows.flatMap((r) => (r.assignedUserId ? [{ userId: r.assignedUserId, label: taskLabel(r.privilegeName, r.position), operationalId: r.id }] : [])),
	];
	// Puestos sembrados antes con privilegios que no son de reunión (predicación, territorios): ya no se muestran.
	const visible = rows.filter((r) => !NON_MEETING_OPERATIONAL_IDS.includes(r.privilegeId));
	return {
		items: sortByTemplate(visible, template[meetingType], (r) => slotDisplayName(r.privilegeName, r.position)).map((r) => ({
			...r,
			warnings: r.assignedUserId ? collisionWarnings(all, r.assignedUserId, r.id) : [],
		})),
		program: program.map(({ userId, label }) => ({ userId, label })),
		unseeded: rows.length === 0,
	};
}

/** Igual, por id y armándola con la plantilla la primera vez que se abre. Después la mantienen al día el guardado de la plantilla y el
 * job diario. */
export async function openOperationalMeeting(db: Database, meetingType: OperationalMeetingType, meetingId: string): Promise<OperationalMeeting> {
	const templates = loadTemplates(db);
	const where = meetingById(meetingType, meetingId);
	const loaded = await loadOperationalMeeting(db, meetingType, where, templates);
	if (!loaded.unseeded) return loaded;
	await syncMeetingsToTemplate(db, meetingType, [meetingId], (await templates)[meetingType]);
	return loadOperationalMeeting(db, meetingType, where, templates);
}
