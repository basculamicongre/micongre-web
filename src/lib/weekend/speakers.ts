import { and, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "@/db/client";
import { speakerCongregations, speakerOutlines, speakers, talkArrangements, users, weekendMeetings } from "@/db/schema";
import { mondayOf, parseISODate, toISODate } from "@/lib/mwb/dates";

export async function listSpeakers(db: Database) {
	const [rows, outlineRows] = await Promise.all([
		db
			.select({
				id: speakers.id,
				kind: speakers.kind,
				userId: speakers.userId,
				fullName: sql<string>`coalesce(${users.fullName}, ${speakers.fullName})`,
				phone: sql<string | null>`coalesce(${users.phone}, ${speakers.phone})`,
				congregationId: speakers.congregationId,
				congregationName: speakerCongregations.name,
				active: speakers.active,
			})
			.from(speakers)
			.leftJoin(users, eq(users.id, speakers.userId))
			.leftJoin(speakerCongregations, eq(speakerCongregations.id, speakers.congregationId)),
		db
			.select({ speakerId: speakerOutlines.speakerId, outlineId: speakerOutlines.outlineId, songNumber: speakerOutlines.songNumber })
			.from(speakerOutlines),
	]);

	const outlineIdsBySpeaker = new Map<string, string[]>();
	const songsBySpeaker = new Map<string, Record<string, number>>();
	for (const row of outlineRows) {
		const list = outlineIdsBySpeaker.get(row.speakerId) ?? [];
		list.push(row.outlineId);
		outlineIdsBySpeaker.set(row.speakerId, list);
		if (row.songNumber != null) {
			const map = songsBySpeaker.get(row.speakerId) ?? {};
			map[row.outlineId] = row.songNumber;
			songsBySpeaker.set(row.speakerId, map);
		}
	}
	return rows.map((row) => ({ ...row, outlineIds: outlineIdsBySpeaker.get(row.id) ?? [], outlineSongs: songsBySpeaker.get(row.id) ?? {} }));
}

export type SpeakerItem = Awaited<ReturnType<typeof listSpeakers>>[number];

/** Congregaciones con un arreglo de discursos (los rechazados o con otro mes propuesto no cuentan) en el mes del lunes de esa semana. */
export async function arrangedCongregations(db: Database, date: string): Promise<Set<string>> {
	// El mes es el del primer día (lunes) de la semana que se está preparando, no el del sábado.
	const monday = toISODate(mondayOf(parseISODate(date)));
	const rows = await db
		.select({ congregationId: talkArrangements.congregationId })
		.from(talkArrangements)
		.where(
			and(
				eq(talkArrangements.year, Number(monday.slice(0, 4))),
				eq(talkArrangements.month, Number(monday.slice(5, 7))),
				inArray(talkArrangements.status, ["planned", "pending", "accepted"]),
			),
		);
	return new Set(rows.map((a) => a.congregationId));
}

export const bySpeakerName = (a: SpeakerItem, b: SpeakerItem) => (a.fullName ?? "").localeCompare(b.fullName ?? "");

/** Oradores que se pueden asignar (puro). La marca de activo es de los discursos que SALEN: al preparar la reunión propia (`meeting`), un
 * orador local siempre se considera activo. Con `meeting`, los visitantes son solo los de las congregaciones con arreglo ese mes (los
 * locales siempre); sin ningún arreglo, se ofrecen todos. El orador ya asignado se conserva en la lista. */
export function assignableSpeakers(
	items: SpeakerItem[],
	eligibleLocalIds: Set<string>,
	forMeeting: boolean,
	meeting: { speakerId: string | null; arranged: Set<string> } | null,
): SpeakerItem[] {
	const usable = items.filter((s) => (s.active || (forMeeting && s.kind === "local")) && (s.kind === "visiting" || (s.userId && eligibleLocalIds.has(s.userId))));
	if (!meeting || meeting.arranged.size === 0) return usable;
	return usable.filter((s) => s.kind === "local" || s.id === meeting.speakerId || (s.congregationId != null && meeting.arranged.has(s.congregationId)));
}

/** Reunión y congregaciones con arreglo, para filtrar los oradores que se ofrecen. */
export async function speakerFilterFor(db: Database, meetingId: string): Promise<{ speakerId: string | null; arranged: Set<string> } | null> {
	const [meeting] = await db
		.select({ date: weekendMeetings.meetingDate, speakerId: weekendMeetings.speakerId })
		.from(weekendMeetings)
		.where(eq(weekendMeetings.id, meetingId))
		.limit(1);
	return meeting ? { speakerId: meeting.speakerId, arranged: await arrangedCongregations(db, meeting.date) } : null;
}
