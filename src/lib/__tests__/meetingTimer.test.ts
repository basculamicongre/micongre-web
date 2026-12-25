import { describe, expect, it } from "vitest";
import {
	begin,
	canTimeMeeting,
	changeAfter,
	clockText,
	diffText,
	endOf,
	finish,
	meetingWhen,
	midweekTimerPlan,
	ownMidweekKeys,
	ownWeekendKeys,
	personalTimerPlan,
	overtimeMs,
	parseRun,
	phase,
	plannedStarts,
	runningKey,
	startOf,
	startRun,
	timerDisplay,
	undo,
	weekendTimerPlan,
	type TimedItem,
} from "@/lib/meetings/timer";

const min = 60_000;
const plan: TimedItem[] = [
	{ key: "song:opening", title: "Canción", minutes: 7, isSong: true },
	{ key: "intro", title: "Introducción", minutes: 1 },
	{ key: "a", title: "Discurso", minutes: 10 },
	{ key: "song:middle", title: "Canción", minutes: 5, isSong: true },
	{ key: "b", title: "Estudio", minutes: 30 },
];

describe("cronómetro de la reunión", () => {
	it("el cambio entre dos elementos: en curso y ya hecho", () => {
		let run = startRun(plan, 0);
		expect(changeAfter(run, plan, 0, 1 * min)).toBeNull(); // aún corre la canción
		run = finish(run, plan, 7 * min);
		expect(changeAfter(run, plan, 0, 7.5 * min)).toEqual({ live: true, ms: 0.5 * min, over: false });
		expect(changeAfter(run, plan, 0, 9 * min)).toEqual({ live: true, ms: 2 * min, over: true });
		run = begin(run, plan, 8.25 * min);
		expect(changeAfter(run, plan, 0, 20 * min)).toEqual({ live: false, ms: 1.25 * min, over: true });
		expect(changeAfter(run, plan, 1, 20 * min)).toBeNull(); // la introducción aún corre
		expect(changeAfter(run, plan, plan.length - 1, 20 * min)).toBeNull(); // después del último no hay cambio
	});

	it("horas del plan con un minuto de cambio entre todo (canciones incluidas)", () => {
		// canción 7 (+1) → intro 1 (+1) → discurso 10 (+1) → canción 5 (+1) → estudio
		expect(plannedStarts(plan, 0)).toEqual([0, 8 * min, 10 * min, 21 * min, 27 * min]);
	});

	it("terminar y empezar", () => {
		let run = startRun(plan, 0);
		expect(phase(run, plan)).toEqual({ kind: "running", index: 0 });
		// También después de una canción queda el cambio hasta «Empezar».
		run = finish(run, plan, 7 * min);
		expect(phase(run, plan)).toEqual({ kind: "change", next: 1 });
		run = begin(run, plan, 7 * min);
		expect(phase(run, plan)).toEqual({ kind: "running", index: 1 });
		// Entre dos asignaciones queda el cambio hasta «Empezar».
		run = finish(run, plan, 8 * min);
		expect(phase(run, plan)).toEqual({ kind: "change", next: 2 });
		expect(runningKey(run, plan)).toBeNull();
		// «Terminó» en un cambio no hace nada; «Empezar» corriendo tampoco.
		expect(finish(run, plan, 8.5 * min)).toBe(run);
		run = begin(run, plan, 9 * min);
		expect(begin(run, plan, 9.5 * min)).toBe(run);
		expect(startOf(run, 2)).toBe(9 * min);
		expect(runningKey(run, plan)).toBe("a");
		// Antes de una canción también hay cambio.
		run = finish(run, plan, 21 * min);
		expect(phase(run, plan)).toEqual({ kind: "change", next: 3 });
		expect(overtimeMs(plan[2], endOf(run, 2)! - startOf(run, 2)!)).toBe(2 * min);
		run = begin(run, plan, 21 * min);
		run = finish(begin(finish(run, plan, 26 * min), plan, 26 * min), plan, 55 * min);
		expect(phase(run, plan)).toEqual({ kind: "finished" });
		expect(overtimeMs(plan[4], endOf(run, 4)! - startOf(run, 4)!)).toBe(0);
		expect(timerDisplay(run, plan, 99 * min)).toMatchObject({ label: "Reunión terminada", clock: "55:00", over: false });
	});

	it("deshacer quita el último toque completo", () => {
		const run = begin(finish(startRun(plan, 0), plan, 7 * min), plan, 7 * min);
		const back = undo(run)!;
		expect(phase(back, plan)).toEqual({ kind: "change", next: 1 });
		expect(startOf(back, 1)).toBeNull();
		expect(undo(startRun(plan, 0))).toBeNull();
	});

	it("sin tiempo fijo no se pasa; textos del reloj", () => {
		expect(overtimeMs({ key: "x", title: "x", minutes: 0 }, 99 * min)).toBe(0);
		expect(clockText(65_000)).toBe("1:05");
		expect(clockText(-5)).toBe("0:00");
		expect(clockText(3_723_000)).toBe("1:02:03");
		expect(diffText(75_000)).toBe("+1m 15s");
		expect(diffText(-20_400)).toBe("-20s");
		expect(diffText(120_000)).toBe("+2m");
		expect(diffText(300)).toBe("0s");
	});

	it("lo que muestra: en curso, cambio y si se pasó", () => {
		let run = startRun(plan, 0);
		expect(timerDisplay(run, plan, 8 * min)).toMatchObject({ label: "Ahora", clock: "8:00", goal: "7:00", over: true });
		run = finish(begin(finish(run, plan, 7 * min), plan, 7 * min), plan, 8 * min);
		expect(timerDisplay(run, plan, 8 * min + 30_000)).toMatchObject({ label: "Cambio · sigue", title: "Discurso", clock: "0:30", goal: "1:00", over: false });
		expect(timerDisplay(run, plan, 9 * min + 1000).over).toBe(true);
	});

	it("fin de semana en orden", () => {
		expect(weekendTimerPlan({}).map((i) => i.key)).toEqual([
			"song:talk", "prayer:opening", "intro", "talk", "song:watchtower", "watchtower", "conclusion", "song:closing", "prayer:closing",
		]);
		expect(weekendTimerPlan({ watchtowerFirst: true }).map((i) => i.key)).toEqual([
			"song:watchtower", "prayer:opening", "intro", "watchtower", "song:closing", "talk", "conclusion", "song:talk", "prayer:closing",
		]);
		// Las palabras del presidente tienen tiempo libre.
		expect(weekendTimerPlan({}).find((i) => i.key === "intro")!.minutes).toBe(0);
		const normal = weekendTimerPlan({ closingSongNumber: 12, closingSongTitle: "Gran Dios" });
		expect(normal.at(-2)!).toMatchObject({ title: "Canción 12: Gran Dios", minutes: 5 });
		expect(normal.at(-1)!).toMatchObject({ title: "Oración", minutes: 2 });
		// 5 + 2 + 0 + 30 + 5 + 60 + 0 + 5 + 2 = 109 minutos y 8 cambios de 1 minuto.
		const starts = plannedStarts(normal, 0);
		expect(starts.at(-1)! + 2 * min).toBe(117 * min);
		expect(normal.find((i) => i.key === "watchtower")!.minutes).toBe(60);
		const co = { overseerName: "SC", midweekTalk: { title: null, song: null }, publicTalk: { title: null, song: null }, finalTalk: { title: "Final", song: 3 } };
		const visit = weekendTimerPlan({}, co);
		expect(visit.map((i) => i.key)).toEqual([
			"song:talk", "prayer:opening", "intro", "talk", "song:watchtower", "watchtower", "co:final", "conclusion", "song:closing", "prayer:closing",
		]);
		expect(visit.find((i) => i.key === "watchtower")!.minutes).toBe(30);
	});

	it("entre semana sin sala auxiliar ni oración", () => {
		const d = {
			meeting: {},
			assignments: [
				{ id: "t", sectionType: "treasures_talk", sequenceOrder: 1 },
				{ id: "s1", sectionType: "student_assignment", sequenceOrder: 4, durationMinutes: 3 },
				{ id: "s1x", sectionType: "student_assignment", sequenceOrder: 4, durationMinutes: 3, room: "auxiliary" },
				{ id: "c", sectionType: "cbs", sectionTitle: "Conductor", sequenceOrder: 7 },
				{ id: "r", sectionType: "cbs", sectionTitle: "Lector", sequenceOrder: 8 },
				{ id: "p", sectionType: "prayer", sequenceOrder: 9 },
			],
		};
		const p = midweekTimerPlan(d, (a) => a.sectionType);
		expect(p.map((i) => i.key)).toEqual(["song:opening", "prayer:opening", "intro", "t", "s1", "song:middle", "c", "conclusion", "song:closing", "prayer:closing"]);
		expect(p[0]).toMatchObject({ minutes: 5, title: "Canción" });
		expect(p[1]).toMatchObject({ minutes: 2, title: "Oración" });
		expect(p[3].minutes).toBe(10);
		expect(p[6]).toMatchObject({ minutes: 30, title: "Estudio bíblico de la congregación" });
		// Cada paso con su minuto de cambio: 5+2+1+10+3+5+30+3+5+2 = 66 y 9 cambios.
		expect(plannedStarts(p, 0).at(-1)! + 2 * min).toBe(75 * min);
		// Sin oración inicial: no hay esa oración.
		expect(midweekTimerPlan({ ...d, skipOpeningPrayer: true }, (a) => a.id).map((i) => i.key)).toContain("prayer:opening"); // se hace igual, sin asignado
		// Visita: el discurso de servicio reemplaza al estudio y la canción final es la del superintendente.
		const co = { overseerName: "SC", midweekTalk: { title: "Servicio", song: 44 }, publicTalk: { title: null, song: null }, finalTalk: { title: null, song: null } };
		const v = midweekTimerPlan({ ...d, coVisit: co }, (a) => a.id);
		expect(v.map((i) => i.key)).toEqual(["song:opening", "prayer:opening", "intro", "t", "s1", "song:middle", "co:service", "conclusion", "song:closing", "prayer:closing"]);
		expect(v.at(-2)!.title).toBe("Canción 44");
	});

	it("quién puede usarlo", () => {
		const base = { id: "u1", privilegeCodes: [], appointmentTypes: [] };
		expect(canTimeMeeting(base, "otro")).toBe(false);
		expect(canTimeMeeting(base, null)).toBe(false);
		expect(canTimeMeeting(base, "u1")).toBe(true);
		expect(canTimeMeeting({ ...base, privilegeCodes: ["meeting_timer"] }, null)).toBe(true);
		expect(canTimeMeeting({ ...base, appointmentTypes: ["auxiliary_counselor"] }, null)).toBe(true);
	});

	it("cronómetro personal: solo las partes propias, sin cambio entre ellas", () => {
		const min = 60_000;
		expect(personalTimerPlan(weekendTimerPlan({}), ownWeekendKeys({ speakerUserId: "u1", watchtowerConductorId: "u2" }, "u1")).map((i) => i.key)).toEqual([
			"talk",
		]);
		expect(ownWeekendKeys({ speakerUserId: null, watchtowerConductorId: null }, "u1").size).toBe(0);
		const keys = ownMidweekKeys(
			[
				{ id: "a", mainAssigneeId: "u1" },
				{ id: "b", assistantAssigneeId: "u1" },
				{ id: "c", mainAssigneeId: "u2" },
			],
			"u1",
		);
		const mine = personalTimerPlan(
			[
				{ key: "song:opening", title: "Canción", minutes: 5, isSong: true },
				{ key: "prayer:opening", title: "Oración", minutes: 2 },
				{ key: "a", title: "A", minutes: 10 },
				{ key: "c", title: "C", minutes: 4 },
				{ key: "b", title: "B", minutes: 5 },
			],
			new Set([...keys, "prayer:opening", "song:opening"]),
		);
		expect(mine.map((i) => i.key)).toEqual(["a", "b"]);
		let run = startRun(mine, 0);
		run = finish(run, mine, 9 * min);
		// Se espera a «Empezar», sin minuto de cambio ni hora planeada.
		expect(phase(run, mine)).toEqual({ kind: "change", next: 1 });
		expect(changeAfter(run, mine, 0, 30 * min)).toBeNull();
		expect(timerDisplay(run, mine, 30 * min)).toMatchObject({ label: "Sigue", title: "B", over: false });
		expect(Number.isNaN(plannedStarts(mine, 0)[1])).toBe(true);
		run = begin(run, mine, 40 * min);
		run = finish(run, mine, 46 * min);
		expect(timerDisplay(run, mine, 50 * min)).toMatchObject({ label: "Terminado", clock: "15:00" });
	});

	it("lee lo guardado solo si es válido", () => {
		const run = startRun(plan, 5);
		expect(parseRun(JSON.stringify(run))).toEqual(run);
		expect(parseRun("{")).toBeNull();
		expect(parseRun('{"taps":[]}')).toBeNull();
		expect(parseRun(null)).toBeNull();
	});

	it("día y hora de la reunión debajo de la pestaña", () => {
		expect(meetingWhen({ day: "Jueves", time: "19:00" })).toBe("jue, 07:00 p. m.");
		expect(meetingWhen({ day: "miércoles", time: "9:30" })).toBe("mié, 09:30 a. m.");
		expect(meetingWhen({ day: "Sábado", time: null })).toBe("sáb");
		expect(meetingWhen({ day: null, time: "12:15", cancelledBy: "Asamblea" })).toBe("Asamblea");
		expect(meetingWhen(null)).toBeNull();
	});
});
