"use client";

import { useState } from "react";
import { ExportButton } from "@/components/export/ExportButton";
import { Card } from "@/components/ui/Card";
import { PageHeader, SectionLabel, Segmented } from "@/components/ui/Layout";
import { WeekNav, useStoredWeek } from "@/components/shared/WeekNav";
import { nextWeek, usePlannerWeek, weekQuery } from "@/components/planner/usePlannerWeek";
import { PageLoader } from "@/components/ui/Spinner";
import { OperationalTemplate } from "./OperationalTemplate";
import { WeeklyMatrix, type OperationalPlannerData } from "./WeeklyMatrix";
import { MonthPlannerButton } from "@/components/planner/MonthPlanner";

const TABS: { value: "midweek" | "weekend"; label: string }[] = [
	{ value: "midweek", label: "Entre semana" },
	{ value: "weekend", label: "Fin de semana" },
];

// "mar 6 oct"
function shortDateEs(iso: string): string {
	return new Intl.DateTimeFormat("es-MX", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })
		.format(new Date(`${iso}T00:00:00Z`))
		.replace(/\./g, "")
		.replace(",", "");
}

export function OperationalWeek() {
	const [weekStart, setWeekStart] = useStoredWeek("operational");
	const { data, failed, update, reload } = usePlannerWeek<OperationalPlannerData>(weekQuery("operational", weekStart), weekQuery("operational", nextWeek(weekStart)));
	const [tab, setTab] = useState<"midweek" | "weekend" | "template">("midweek");
	// Al guardar la plantilla o cerrar la vista mensual, los programas abiertos se vuelven a leer sin perder lo elegido sin guardar.
	const refresh = () => reload(true);

	return (
		<div className="flex flex-col gap-5">
			<PageHeader
				title="Acomodadores"
				actions={
					<>
					<MonthPlannerButton module="operational" date={weekStart} onClosed={refresh} />
					<ExportButton
						kind="operational"
						params={{ date: weekStart }}
						variants={[
							{ label: "Esta semana", params: { scope: "week" } },
							{ label: "Todo el mes", params: { scope: "month" } },
							{ label: "Rango de fechas", params: {}, range: true },
						]}
						label="Descargar reporte de acomodadores"
					/>
					</>
				}
			/>

			<Segmented value={tab} onChange={setTab} options={[...TABS, { value: "template" as const, label: "Plantilla" }]} label="Reunión" />

			{tab === "template" ? <OperationalTemplate onChanged={refresh} /> : <WeekNav weekStart={weekStart} onChange={setWeekStart} />}

			{/* Ambas matrices quedan montadas para no perder lo que se haya elegido sin guardar al cambiar de pestaña. */}
			{failed && <p className="text-sm text-warn">No se pudo cargar. Revisa la conexión y recarga la página.</p>}
			{!failed && !data && tab !== "template" && <PageLoader />}
			{!failed && data &&
				TABS.map((t) => {
					const row = data[t.value];
					return (
						<div key={t.value} hidden={tab !== t.value} className={tab !== t.value ? "hidden" : "flex flex-col gap-2"}>
							{row && <SectionLabel>{`${t.label} · ${shortDateEs(row.meetingDate)}`}</SectionLabel>}
							{row ? (
								<WeeklyMatrix
									key={row.id}
									meetingType={t.value}
									meeting={row}
									catalog={data.catalog}
									eligibleByPrivilege={data.eligible}
									onMeeting={(change) => update((d) => ({ ...d, [t.value]: { ...(d[t.value] ?? row), ...change } }))}
									onReload={refresh}
								/>
							) : (
								<Card>
									<p className="text-sm text-ink-soft">No hay reunión programada para esta semana.</p>
								</Card>
							)}
						</div>
					);
				})}
		</div>
	);
}
