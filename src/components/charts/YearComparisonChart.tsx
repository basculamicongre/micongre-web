"use client";

import { useState } from "react";
import { niceTop } from "@/lib/reports/yearComparison";
import { SERVICE_YEAR_MONTHS } from "@/lib/serviceYear";

export interface ComparisonPoint {
	month: number;
	previous: number | null;
	current: number | null;
}

const PREVIOUS = "bg-ink-soft opacity-50";
const CURRENT = "bg-accent";

const num = (n: number) => n.toLocaleString("es", { maximumFractionDigits: 1 });
const yearLabel = (serviceYear: number) => `${serviceYear}–${serviceYear + 1}`;
const monthLabel = (month: number) => SERVICE_YEAR_MONTHS.find((m) => m.month === month)?.label ?? "";

/** Qué color es cada año de servicio; una sola para todas las gráficas de la sección. */
export function YearLegend({ serviceYear, hasPrevious }: { serviceYear: number; hasPrevious: boolean }) {
	return (
		<div className="flex flex-wrap gap-x-4 gap-y-1 px-1 text-[13px] text-ink-soft">
			<span className="inline-flex items-center gap-1.5">
				<span className={`size-2.5 rounded-sm ${PREVIOUS}`} />
				{yearLabel(serviceYear - 1)}
				{!hasPrevious && " (sin datos)"}
			</span>
			<span className="inline-flex items-center gap-1.5">
				<span className={`size-2.5 rounded-sm ${CURRENT}`} />
				{yearLabel(serviceYear)}
			</span>
		</div>
	);
}

/** Barras de los 12 meses del año de servicio, el anterior junto al actual. Al pasar por un mes (o tocarlo) salen los valores y la diferencia. */
export function YearComparisonChart({ title, points, serviceYear }: { title: string; points: ComparisonPoint[]; serviceYear: number }) {
	const [active, setActive] = useState<number | null>(null);
	const top = niceTop(Math.max(0, ...points.flatMap((p) => [p.previous ?? 0, p.current ?? 0])));
	const selected = active === null ? null : points[active];
	const pct = (v: number | null) => `${((v ?? 0) / top) * 100}%`;

	return (
		<div className="rounded-[20px] bg-surface p-4">
			<h3 className="mb-3 text-sm font-semibold text-ink">{title}</h3>
			<div className="relative flex gap-2" onMouseLeave={() => setActive(null)}>
				<div className="relative h-40 w-8 shrink-0 text-right text-[11px] tabular-nums text-ink-soft" aria-hidden>
					{[top, top / 2, 0].map((t, i) => (
						<span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${i * 50}%` }}>
							{num(t)}
						</span>
					))}
				</div>
				<div className="relative min-w-0 flex-1">
					<div className="pointer-events-none absolute inset-x-0 top-0 h-40" aria-hidden>
						{[0, 50, 100].map((t) => (
							<div key={t} className="absolute inset-x-0 border-t border-border" style={{ top: `${t}%` }} />
						))}
					</div>
					<div className="relative flex">
						{points.map((p, i) => (
							<div
								key={p.month}
								tabIndex={0}
								role="img"
								aria-label={`${monthLabel(p.month)}: ${yearLabel(serviceYear - 1)}, ${p.previous === null ? "sin datos" : num(p.previous)}; ${yearLabel(serviceYear)}, ${p.current === null ? "sin datos" : num(p.current)}`}
								onMouseEnter={() => setActive(i)}
								onFocus={() => setActive(i)}
								onBlur={() => setActive(null)}
								onClick={() => setActive(i)}
								className={`min-w-0 flex-1 rounded-md outline-none ${active === i ? "bg-ink/5" : ""}`}
							>
								<div className="flex h-40 items-end justify-center gap-0.5 px-[8%]">
									<div className={`max-w-4 flex-1 rounded-t ${PREVIOUS}`} style={{ height: pct(p.previous) }} />
									<div className={`max-w-4 flex-1 rounded-t ${CURRENT}`} style={{ height: pct(p.current) }} />
								</div>
								<p className="pt-1 text-center text-[11px] text-ink-soft">{monthLabel(p.month).slice(0, 3).toLowerCase()}</p>
							</div>
						))}
					</div>
					{selected && active !== null && (
						<div
							className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-xl border border-border bg-surface px-3 py-2 text-[13px] text-ink shadow-lg"
							style={active < 6 ? { left: `${(active / 12) * 100}%` } : { right: `${((11 - active) / 12) * 100}%` }}
						>
							<p className="mb-1 font-semibold">{monthLabel(selected.month)}</p>
							{[
								{ label: yearLabel(serviceYear - 1), value: selected.previous, color: PREVIOUS },
								{ label: yearLabel(serviceYear), value: selected.current, color: CURRENT },
							].map((r) => (
								<p key={r.label} className="flex items-center gap-2">
									<span className={`size-2 rounded-sm ${r.color}`} />
									<span className="text-ink-soft">{r.label}</span>
									<span className="ml-auto pl-3 font-semibold tabular-nums">{r.value === null ? "—" : num(r.value)}</span>
								</p>
							))}
							{selected.previous !== null && selected.current !== null && (
								<p className="mt-1 flex border-t border-border pt-1">
									<span className="text-ink-soft">Diferencia</span>
									<span className="ml-auto pl-3 font-semibold tabular-nums">
										{selected.current > selected.previous ? "+" : ""}
										{num(selected.current - selected.previous)}
									</span>
								</p>
							)}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
