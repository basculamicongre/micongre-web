import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import type { Database } from "@/db/client";
import {
	CONGREGATION_ROW_ID,
	congregations,
	midweekAssignments,
	midweekMeetings,
	publicTalkOutlines,
	songs,
	speakerCongregations,
	speakerOutlines,
	speakers,
	users,
	weekendMeetings,
} from "@/db/schema";
import { meetingIdQuery } from "@/lib/collision";
import { meetingContext, meetingContextRows } from "@/lib/events/service";
import { jwLibraryLink, mwbPartLink, outlineLink } from "@/lib/jw/library";
import { isElderOrMinisterialServant } from "@/lib/rbac/guards";

// Detalle de una reunión tal como lo devuelven GET /api/midweek/[id] y GET /api/weekend/[id] (web y app) y los planificadores.
// Los nombres y los títulos de las canciones salen de la misma consulta (joins) y todo lo demás va en paralelo: cada viaje a la base
// que se encadena se nota en pantalla. Con `week` (lunes) también el contexto de la semana se pide a la vez.

const main = alias(users, "main_user");
const assistant = alias(users, "assistant_user");

/** Partes de una reunión, en su orden y con los nombres. */
export function midweekPartsQuery(db: Database, where: SQL) {
	return db
		.select({
			id: midweekAssignments.id,
			sectionType: midweekAssignments.sectionType,
			sectionTitle: midweekAssignments.sectionTitle,
			description: midweekAssignments.description,
			sequenceOrder: midweekAssignments.sequenceOrder,
			partNumber: midweekAssignments.partNumber,
			room: midweekAssignments.room,
			durationMinutes: midweekAssignments.durationMinutes,
			privilegeId: midweekAssignments.privilegeId,
			mainAssigneeId: midweekAssignments.mainAssigneeId,
			assistantAssigneeId: midweekAssignments.assistantAssigneeId,
			mainAssigneeName: main.fullName,
			assistantAssigneeName: assistant.fullName,
		})
		.from(midweekAssignments)
		.leftJoin(main, eq(main.id, midweekAssignments.mainAssigneeId))
		.leftJoin(assistant, eq(assistant.id, midweekAssignments.assistantAssigneeId))
		.where(inArray(midweekAssignments.meetingId, meetingIdQuery(db, "midweek", where)))
		.orderBy(asc(midweekAssignments.sequenceOrder));
}

export async function loadMidweekDetail(db: Database, where: SQL, week?: string) {
	const chairman = alias(users, "chairman_user");
	const prayer = alias(users, "prayer_user");
	const opening = alias(songs, "opening_song");
	const middle = alias(songs, "middle_song");
	const closing = alias(songs, "closing_song");
	const [[row], parts, [cong], contextRows] = await Promise.all([
		db
			.select({
				meeting: midweekMeetings,
				openingSongTitle: opening.title,
				middleSongTitle: middle.title,
				closingSongTitle: closing.title,
				chairmanName: chairman.fullName,
				openingPrayerName: prayer.fullName,
			})
			.from(midweekMeetings)
			.leftJoin(opening, eq(opening.number, midweekMeetings.openingSongNumber))
			.leftJoin(middle, eq(middle.number, midweekMeetings.middleSongNumber))
			.leftJoin(closing, eq(closing.number, midweekMeetings.closingSongNumber))
			.leftJoin(chairman, eq(chairman.id, midweekMeetings.chairmanUserId))
			.leftJoin(prayer, eq(prayer.id, midweekMeetings.openingPrayerUserId))
			.where(where)
			.orderBy(asc(midweekMeetings.meetingDate))
			.limit(1),
		midweekPartsQuery(db, where),
		db.select({ skip: congregations.skipOpeningPrayer }).from(congregations).where(eq(congregations.id, CONGREGATION_ROW_ID)).limit(1),
		week ? meetingContextRows(db, week) : null,
	]);
	if (!row) return null;

	const { meeting, ...names } = row;
	return {
		meeting: { ...meeting, ...names },
		assignments: parts.map((p) => ({
			...p,
			// Abre la parte (solo las numeradas) en la guía de actividades de JW Library.
			jwLink: mwbPartLink(meeting.mwbDocId, meeting.mwbPars, p.partNumber),
		})),
		skipOpeningPrayer: !!cong?.skip,
		// Evento que cancela o mueve esta reunión, visita del superintendente de esa semana y la fecha y hora reales.
		...(await meetingContext(db, meeting.meetingDate, "midweek", week && contextRows ? { week, rows: contextRows } : null)),
	};
}

export async function loadWeekendDetail(db: Database, where: SQL, viewer: { userId: string; canSeeNotes: boolean }, week?: string) {
	const chairman = alias(users, "chairman_user");
	const conductor = alias(users, "conductor_user");
	const reader = alias(users, "reader_user");
	const prayer = alias(users, "prayer_user");
	const talkSong = alias(songs, "talk_song");
	const watchtowerSong = alias(songs, "watchtower_song");
	const closingSong = alias(songs, "closing_song");
	const [[meeting], showOutline, contextRows] = await Promise.all([
		db
			.select({
				id: weekendMeetings.id,
				meetingDate: weekendMeetings.meetingDate,
				chairmanUserId: weekendMeetings.chairmanUserId,
				speakerId: weekendMeetings.speakerId,
				// El orador local (con cuenta): el cronómetro personal de su discurso.
				speakerUserId: speakers.userId,
				talkOutlineId: weekendMeetings.talkOutlineId,
				watchtowerConductorId: weekendMeetings.watchtowerConductorId,
				watchtowerReaderId: weekendMeetings.watchtowerReaderId,
				prayerUserId: weekendMeetings.prayerUserId,
				watchtowerFirst: weekendMeetings.watchtowerFirst,
				watchtowerTitle: weekendMeetings.watchtowerTitle,
				watchtowerDocId: weekendMeetings.watchtowerDocId,
				watchtowerSongNumber: weekendMeetings.watchtowerSongNumber,
				closingSongNumber: weekendMeetings.closingSongNumber,
				status: weekendMeetings.status,
				notes: weekendMeetings.notes,
				speakerName: sql<string | null>`coalesce(${users.fullName}, ${speakers.fullName})`,
				speakerCongregationName: speakerCongregations.name,
				talkOutlineNumber: publicTalkOutlines.number,
				talkOutlineTitle: publicTalkOutlines.title,
				talkSongNumber: speakerOutlines.songNumber,
				talkSongTitle: talkSong.title,
				watchtowerSongTitle: watchtowerSong.title,
				closingSongTitle: closingSong.title,
				chairmanName: chairman.fullName,
				watchtowerConductorName: conductor.fullName,
				watchtowerReaderName: reader.fullName,
				prayerName: prayer.fullName,
			})
			.from(weekendMeetings)
			.leftJoin(speakers, eq(speakers.id, weekendMeetings.speakerId))
			.leftJoin(users, eq(users.id, speakers.userId))
			.leftJoin(speakerCongregations, eq(speakerCongregations.id, speakers.congregationId))
			.leftJoin(publicTalkOutlines, eq(publicTalkOutlines.id, weekendMeetings.talkOutlineId))
			.leftJoin(
				speakerOutlines,
				and(eq(speakerOutlines.speakerId, weekendMeetings.speakerId), eq(speakerOutlines.outlineId, weekendMeetings.talkOutlineId)),
			)
			.leftJoin(talkSong, eq(talkSong.number, speakerOutlines.songNumber))
			.leftJoin(watchtowerSong, eq(watchtowerSong.number, weekendMeetings.watchtowerSongNumber))
			.leftJoin(closingSong, eq(closingSong.number, weekendMeetings.closingSongNumber))
			.leftJoin(chairman, eq(chairman.id, weekendMeetings.chairmanUserId))
			.leftJoin(conductor, eq(conductor.id, weekendMeetings.watchtowerConductorId))
			.leftJoin(reader, eq(reader.id, weekendMeetings.watchtowerReaderId))
			.leftJoin(prayer, eq(prayer.id, weekendMeetings.prayerUserId))
			.where(where)
			.orderBy(asc(weekendMeetings.meetingDate))
			.limit(1),
		isElderOrMinisterialServant(db, viewer.userId),
		week ? meetingContextRows(db, week) : null,
	]);
	if (!meeting) return null;

	return {
		meeting: {
			...meeting,
			notes: viewer.canSeeNotes ? meeting.notes : null,
			// Abren JW Library: el artículo completo de La Atalaya y, solo para ancianos y siervos ministeriales, el bosquejo (S-34) por su número.
			// El número del bosquejo solo lo ven ancianos y siervos ministeriales (y quien arma el programa de fin de semana).
			talkOutlineNumber: showOutline || viewer.canSeeNotes ? meeting.talkOutlineNumber : null,
			watchtowerLink: meeting.watchtowerDocId ? jwLibraryLink(meeting.watchtowerDocId) : null,
			talkOutlineLink: showOutline ? outlineLink(meeting.talkOutlineNumber) : null,
		},
		// Evento que cancela o mueve esta reunión, visita del superintendente de esa semana y la fecha y hora reales.
		...(await meetingContext(db, meeting.meetingDate, "weekend", week && contextRows ? { week, rows: contextRows } : null)),
	};
}
