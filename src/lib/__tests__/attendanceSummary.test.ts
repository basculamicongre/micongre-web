import { describe, expect, it } from "vitest";
import { summarizeAttendance } from "@/lib/attendance/summary";

describe("resumen mensual de asistencia", () => {
	it("suma salón y Zoom por tipo de reunión, en el mes en que se celebra", () => {
		const months = summarizeAttendance(
			[
				{ meetingType: "midweek", meetingDate: "2026-11-02", inPersonCount: 80, zoomCount: 10 },
				{ meetingType: "midweek", meetingDate: "2026-11-09", inPersonCount: 85, zoomCount: 0 },
				{ meetingType: "weekend", meetingDate: "2026-11-07", inPersonCount: 100, zoomCount: 5 },
				// Semana del lunes 30 de noviembre: la reunión es el jueves 3 de diciembre.
				{ meetingType: "midweek", meetingDate: "2026-11-30", inPersonCount: 70, zoomCount: 3 },
			],
			{ midweek: { day: "Jueves" }, weekend: { day: "Sábado" } },
		);
		expect(months.map((m) => m.month)).toEqual(["2026-11", "2026-12"]);
		expect(months[0].midweek).toMatchObject({ meetings: 2, total: 175, average: 87.5 });
		expect(months[0].weekend).toMatchObject({ meetings: 1, total: 105 });
		expect(months[1]).toMatchObject({ midweek: { total: 73 }, weekend: null });
	});
});
