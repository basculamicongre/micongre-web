import { and, asc, eq, gte, lte, type SQL } from "drizzle-orm";
import type { Database } from "@/db/client";
import { midweekMeetings, publicTalkOutlines, weekendMeetings } from "@/db/schema";
import { operationalAssignments } from "@/lib/collision";
import { mondayOf, parseISODate, toISODate } from "@/lib/mwb/dates";
import { loadOperationalMeeting, openOperationalMeeting, type OperationalMeeting } from "@/lib/operational/meeting";
import { loadTemplates } from "@/lib/operational/template";
import { eligibleByPrivilege, eligibleFromContext, loadEligibilityContext, type EligibilityContext, type EligibleUser } from "@/lib/rbac/eligibility";
import { NON_MEETING_OPERATIONAL_IDS, PRIVILEGE_IDS } from "@/lib/rbac/roles";
import { arrangedCongregations, assignableSpeakers, bySpeakerName, listSpeakers, speakerFilterFor } from "@/lib/weekend/speakers";
import { loadMidweekDetail, loadWeekendDetail } from "./details";

// Todo lo que necesita un planificador semanal al abrirse, en UNA petición y (salvo casos raros) un solo viaje a la base: las consultas
// van en paralelo y ninguna espera a conocer antes el id de la reunión.

/** Qué reunión: por id, o la de una semana (`from` = lunes, `to` = domingo). */
export type PlannerTarget = { meetingId: string } | { from: string; to: string };

const MIDWEEK_PRIVILEGE_IDS: string[] = [
	PRIVILEGE_IDS.MIDWEEK_CHAIRMAN,
	PRIVILEGE_IDS.TREASURES_TALK,
	PRIVILEGE_IDS.SPIRITUAL_GEMS,
	PRIVILEGE_IDS.BIBLE_READING,
	PRIVILEGE_IDS.STUDENT_ASSIGNMENT,
	PRIVILEGE_IDS.CHRISTIAN_LIVING,
	PRIVILEGE_IDS.CONGREGATION_NEEDS,
	PRIVILEGE_IDS.CBS_CONDUCTOR,
	PRIVILEGE_IDS.CBS_READER,
	PRIVILEGE_IDS.CONGREGATION_PRAYER,
];

const WEEKEND_PRIVILEGE_IDS: string[] = [
	PRIVILEGE_IDS.WEEKEND_CHAIRMAN,
	PRIVILEGE_IDS.WATCHTOWER_CONDUCTOR,
	PRIVILEGE_IDS.WATCHTOWER_READER,
	PRIVILEGE_IDS.CONGREGATION_PRAYER,
];

function whereFor(type: "midweek" | "weekend", target: PlannerTarget): SQL {
	const table = type === "midweek" ? midweekMeetings : weekendMeetings;
	if ("meetingId" in target) return eq(table.id, target.meetingId);
	return and(gte(table.meetingDate, target.from), lte(table.meetingDate, target.to)) as SQL;
}

const weekOf = (target: PlannerTarget) => ("from" in target ? toISODate(mondayOf(parseISODate(target.from))) : undefined);

const operationalOnly = (items: { userId: string; label: string }[]) => items.map(({ userId, label }) => ({ userId, label }));

export async function loadMidweekWeek(db: Database, target: PlannerTarget) {
	const where = whereFor("midweek", target);
	const [detail, ctx, tasks] = await Promise.all([
		loadMidweekDetail(db, where, weekOf(target)),
		loadEligibilityContext(db),
		operationalAssignments(db, "midweek", where),
	]);
	if (!detail) return { meetingId: null };
	return { meetingId: detail.meeting.id, detail, eligible: eligibleByPrivilege(ctx, MIDWEEK_PRIVILEGE_IDS), opAssignments: operationalOnly(tasks) };
}

const eligibleSpeakerIds = (ctx: EligibilityContext) => new Set(eligibleFromContext(ctx, PRIVILEGE_IDS.PUBLIC_TALK_SPEAKER).map((u) => u.id));

export async function loadWeekendWeek(db: Database, target: PlannerTarget, userId: string) {
	const where = whereFor("weekend", target);
	const week = weekOf(target);
	const [detail, ctx, tasks, speakerRows, outlines, filter] = await Promise.all([
		loadWeekendDetail(db, where, { userId, canSeeNotes: true }, week),
		loadEligibilityContext(db),
		operationalAssignments(db, "weekend", where),
		listSpeakers(db),
		db
			.select({ id: publicTalkOutlines.id, number: publicTalkOutlines.number, title: publicTalkOutlines.title, active: publicTalkOutlines.active })
			.from(publicTalkOutlines)
			.orderBy(asc(publicTalkOutlines.category), asc(publicTalkOutlines.number)),
		"meetingId" in target
			? speakerFilterFor(db, target.meetingId)
			: arrangedCongregations(db, week as string).then((arranged) => ({ speakerId: null as string | null, arranged })),
	]);
	if (!detail) return { meetingId: null };
	const speakers = assignableSpeakers(
		speakerRows,
		eligibleSpeakerIds(ctx),
		true,
		filter && { speakerId: detail.meeting.speakerId, arranged: filter.arranged },
	).sort(bySpeakerName);
	return {
		meetingId: detail.meeting.id,
		detail,
		eligible: eligibleByPrivilege(ctx, WEEKEND_PRIVILEGE_IDS),
		opAssignments: operationalOnly(tasks),
		speakers,
		outlines,
	};
}

/** Oradores que se ofrecen para una reunión ya guardada (al guardar otro orador, el anterior puede dejar de ofrecerse). */
export async function loadAssignableSpeakers(db: Database, meetingId: string, ctx: EligibilityContext) {
	const [rows, filter] = await Promise.all([listSpeakers(db), speakerFilterFor(db, meetingId)]);
	return assignableSpeakers(rows, eligibleSpeakerIds(ctx), true, filter).sort(bySpeakerName);
}

export interface OperationalWeekMeeting {
	id: string;
	meetingDate: string;
	items: OperationalMeeting["items"];
	program: OperationalMeeting["program"];
}

/** Las dos reuniones de la semana con sus puestos. Una que aún no tiene ninguno se arma con la plantilla, salvo con `peek` (precarga:
 * no debe escribir nada), que entonces devuelve null. */
export async function loadOperationalWeek(db: Database, target: { from: string; to: string }, peek = false) {
	const templates = loadTemplates(db);
	const load = async (type: "midweek" | "weekend"): Promise<{ meeting: OperationalWeekMeeting | null; pending: boolean }> => {
		const where = whereFor(type, target);
		const table = type === "midweek" ? midweekMeetings : weekendMeetings;
		const [[row], first] = await Promise.all([
			db.select({ id: table.id, meetingDate: table.meetingDate }).from(table).where(where).orderBy(asc(table.meetingDate)).limit(1),
			loadOperationalMeeting(db, type, where, templates),
		]);
		if (!row) return { meeting: null, pending: false };
		if (first.unseeded && peek) return { meeting: null, pending: true };
		const { items, program } = first.unseeded ? await openOperationalMeeting(db, type, row.id) : first;
		return { meeting: { ...row, items, program }, pending: false };
	};
	const [midweek, weekend, ctx] = await Promise.all([load("midweek"), load("weekend"), loadEligibilityContext(db)]);
	if (midweek.pending || weekend.pending) return null;

	// "Tareas operativas" es el privilegio de acceso al módulo, no una tarea asignable: no se ofrece.
	const catalog = [...ctx.privileges.values()]
		.filter((p) => p.active && p.category === "operational" && !NON_MEETING_OPERATIONAL_IDS.includes(p.id))
		.map(({ id, name }) => ({ id, name }))
		.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	const privilegeIds = new Set([
		...catalog.map((c) => c.id),
		...[midweek.meeting, weekend.meeting].flatMap((m) => m?.items.map((i) => i.privilegeId) ?? []),
	]);
	return { midweek: midweek.meeting, weekend: weekend.meeting, catalog, eligible: eligibleByPrivilege(ctx, [...privilegeIds]) };
}

export type { EligibleUser };
