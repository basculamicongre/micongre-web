import { describe, expect, it } from "vitest";
import { buildYearComparison, categoryOf, compareMonths, niceTop, type ComparisonReport } from "@/lib/reports/yearComparison";

const report = (userId: string, year: number, month: number, extra: Partial<ComparisonReport> = {}): ComparisonReport => ({
	userId, year, month, participated: true, auxiliary: false, hours: null, projectHours: null, studies: null, ...extra,
});

describe("comparación de años de servicio", () => {
	const regular = [{ userId: "r", type: "regular_pioneer", startDate: "2026-09-12", endDate: null }];

	it("clasifica por lo que la persona era ese mes", () => {
		expect(categoryOf(report("r", 2026, 9), regular)).toBe("regular");
		// Antes de la fecha del nombramiento (datos migrados): con horas es precursor; sin horas, publicador; con la casilla, auxiliar.
		expect(categoryOf(report("r", 2025, 10, { hours: 50 }), regular)).toBe("regular");
		expect(categoryOf(report("r", 2025, 10), regular)).toBe("publisher");
		expect(categoryOf(report("r", 2025, 10, { hours: 30, auxiliary: true }), regular)).toBe("auxiliary");
		const ended = [{ userId: "x", type: "regular_pioneer", startDate: "2025-01-01", endDate: "2026-03-31" }];
		expect(categoryOf(report("x", 2026, 3), ended)).toBe("regular");
		expect(categoryOf(report("x", 2026, 4), ended)).toBe("publisher");
	});

	it("suma cada mes en su año y distingue «sin informes» de cero", () => {
		const out = buildYearComparison(
			[
				report("r", 2025, 10, { hours: 48, studies: 2 }),
				report("r", 2026, 10, { hours: 50, projectHours: 5, studies: 3 }),
				report("p", 2026, 10, { studies: 1 }),
				report("q", 2026, 10, { participated: false }),
				report("p", 2026, 1),
			],
			regular,
			2026,
		);
		expect(out.regular.map((m) => m.month)).toEqual([9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8]);
		expect(out.regular[1]).toEqual({ month: 10, previous: { reports: 1, hours: 48, studies: 2 }, current: { reports: 1, hours: 55, studies: 3 } });
		expect(out.publisher[1].current).toEqual({ reports: 1, hours: 0, studies: 1 });
		expect(out.auxiliary[1].current?.reports).toBe(0);
		expect(out.publisher[2]).toEqual({ month: 11, previous: null, current: null });
		// Enero de 2026 es del año de servicio 2025.
		expect(out.publisher[4].previous?.reports).toBe(1);
		expect(out.publisher[4].current).toBeNull();
	});

	it("reparte meses sueltos y redondea el eje", () => {
		const months = compareMonths([{ month: "2025-09", value: 80 }, { month: "2026-09", value: 90 }, { month: "2024-09", value: 1 }], 2026);
		expect(months[0]).toEqual({ month: 9, previous: 80, current: 90 });
		expect(months[1]).toEqual({ month: 10, previous: null, current: null });
		expect([0, 3, 9, 12, 54, 135, 899].map(niceTop)).toEqual([2, 4, 10, 12, 60, 160, 1000]);
	});
});
