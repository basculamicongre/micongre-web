"use client";

import { useEffect, useState } from "react";
import { YearComparisonChart, YearLegend } from "@/components/charts/YearComparisonChart";
import { Card } from "@/components/ui/Card";
import { Segmented } from "@/components/ui/Layout";
import { InlineLoader } from "@/components/ui/Spinner";
import type { ComparisonMonth, MonthTotals, PublisherCategory } from "@/lib/reports/yearComparison";

interface Comparison {
	serviceYear: number;
	categories: Record<PublisherCategory, ComparisonMonth[]>;
}

const CATEGORIES: { key: PublisherCategory; label: string }[] = [
	{ key: "regular", label: "Precursores regulares" },
	{ key: "auxiliary", label: "Precursores auxiliares" },
	{ key: "publisher", label: "Publicadores" },
];

/** Informes → Gráficos: cada mes del año de servicio anterior junto al mismo mes del actual. Los publicadores no informan horas. */
export function ReportsCharts() {
	const [data, setData] = useState<Comparison | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [metric, setMetric] = useState<keyof MonthTotals>("reports");

	useEffect(() => {
		fetch("/api/reports/comparison", { cache: "no-store" })
			.then(async (r) => {
				if (r.ok) setData((await r.json()) as Comparison);
				else setError(r.status === 403 ? "No supervisas ningún grupo de servicio, así que no tienes informes que revisar aquí." : "No se pudieron cargar los gráficos.");
			})
			.catch(() => setError("No se pudieron cargar los gráficos."));
	}, []);

	if (error) {
		return (
			<Card>
				<p className="text-sm text-ink-soft">{error}</p>
			</Card>
		);
	}
	if (!data) return <InlineLoader />;

	return (
		<div className="flex flex-col gap-4">
			<Segmented<keyof MonthTotals>
				value={metric}
				onChange={setMetric}
				label="Dato"
				options={[
					{ value: "reports", label: "Informaron" },
					{ value: "hours", label: "Horas" },
					{ value: "studies", label: "Cursos" },
				]}
			/>
			<YearLegend serviceYear={data.serviceYear} hasPrevious={data.categories.publisher.some((m) => m.previous !== null)} />
			{CATEGORIES.filter((c) => metric !== "hours" || c.key !== "publisher").map((c) => (
				<YearComparisonChart
					key={c.key}
					title={c.label}
					serviceYear={data.serviceYear}
					points={data.categories[c.key].map((m) => ({ month: m.month, previous: m.previous?.[metric] ?? null, current: m.current?.[metric] ?? null }))}
				/>
			))}
		</div>
	);
}
