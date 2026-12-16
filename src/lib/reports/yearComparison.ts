// Comparación mes a mes de los informes de predicación: año de servicio anterior contra el actual (Informes → Gráficos, solo web).
import { calendarYearForServiceMonth, getServiceYear, SERVICE_YEAR_MONTHS } from "@/lib/serviceYear";

export type PublisherCategory = "regular" | "auxiliary" | "publisher";

export interface ComparisonReport {
	userId: string;
	year: number;
	month: number;
	participated: boolean;
	auxiliary: boolean;
	hours: number | null;
	projectHours: number | null;
	studies: number | null;
}

/** Nombramiento de precursor (vigente o terminado). `startDate`/`endDate` en AAAA-MM-DD; `endDate` null = vigente. */
export interface PioneerSpan {
	userId: string;
	type: string;
	startDate: string;
	endDate: string | null;
}

export interface MonthTotals {
	/** Cuántos participaron en la predicación. */
	reports: number;
	/** Servicio + proyectos, como en Precursorado. */
	hours: number;
	studies: number;
}

export interface ComparisonMonth {
	month: number;
	/** null = ese mes no hay ningún informe guardado (no es lo mismo que cero). */
	previous: MonthTotals | null;
	current: MonthTotals | null;
}

/**
 * Cómo contó la persona ESE mes. El nombramiento manda si cubría el mes. Como al migrar los datos los nombramientos quedan con la fecha
 * de la importación, un mes anterior también cuenta como precursor regular si la persona lo es (o lo fue) e informó horas sin ser
 * auxiliar: los publicadores no informan horas.
 */
export function categoryOf(report: ComparisonReport, spans: PioneerSpan[]): PublisherCategory {
	const month = `${report.year}-${String(report.month).padStart(2, "0")}`;
	const covers = (s: PioneerSpan) => s.startDate.slice(0, 7) <= month && (s.endDate === null || s.endDate.slice(0, 7) >= month);
	const fullTime = spans.filter((s) => s.type !== "auxiliary_pioneer");
	if (fullTime.some(covers)) return "regular";
	if (report.auxiliary || spans.some((s) => s.type === "auxiliary_pioneer" && covers(s))) return "auxiliary";
	if (fullTime.length > 0 && (report.hours ?? 0) > 0) return "regular";
	return "publisher";
}

export function buildYearComparison(
	reports: ComparisonReport[],
	spans: PioneerSpan[],
	serviceYear: number,
): Record<PublisherCategory, ComparisonMonth[]> {
	const spansByUser = new Map<string, PioneerSpan[]>();
	for (const s of spans) spansByUser.set(s.userId, [...(spansByUser.get(s.userId) ?? []), s]);

	const empty = (): MonthTotals => ({ reports: 0, hours: 0, studies: 0 });
	const totals = new Map<string, Record<PublisherCategory, MonthTotals>>();
	for (const r of reports) {
		const key = `${r.year}-${r.month}`;
		const bucket = totals.get(key) ?? { regular: empty(), auxiliary: empty(), publisher: empty() };
		const t = bucket[categoryOf(r, spansByUser.get(r.userId) ?? [])];
		if (r.participated) t.reports += 1;
		t.hours = Math.round((t.hours + (r.hours ?? 0) + (r.projectHours ?? 0)) * 100) / 100;
		t.studies += r.studies ?? 0;
		totals.set(key, bucket);
	}

	const series = (category: PublisherCategory): ComparisonMonth[] =>
		SERVICE_YEAR_MONTHS.map(({ month }) => ({
			month,
			previous: totals.get(`${calendarYearForServiceMonth(serviceYear - 1, month)}-${month}`)?.[category] ?? null,
			current: totals.get(`${calendarYearForServiceMonth(serviceYear, month)}-${month}`)?.[category] ?? null,
		}));
	return { regular: series("regular"), auxiliary: series("auxiliary"), publisher: series("publisher") };
}

/** Reparte valores por mes calendario («AAAA-MM») en los dos años de servicio; los meses de otros años no entran. */
export function compareMonths(values: { month: string; value: number | null }[], serviceYear: number) {
	const of = (year: number, month: number) =>
		values.find((v) => {
			const [y, m] = v.month.split("-").map(Number);
			return m === month && getServiceYear(y, m) === year;
		})?.value ?? null;
	return SERVICE_YEAR_MONTHS.map(({ month }) => ({ month, previous: of(serviceYear - 1, month), current: of(serviceYear, month) }));
}

/** Tope «redondo» del eje, elegido para que la mitad también sea un número claro (con valores chicos, un entero). */
export function niceTop(max: number): number {
	if (max <= 10) return Math.max(2, Math.ceil(max / 2) * 2);
	const pow = 10 ** Math.floor(Math.log10(max));
	const step = [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].find((n) => Math.round(n * pow) >= max) ?? 10;
	return Math.round(step * pow);
}
