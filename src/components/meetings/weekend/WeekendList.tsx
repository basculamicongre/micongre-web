"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { IconButton, PageHeader } from "@/components/ui/Layout";
import { ExportButton } from "@/components/export/ExportButton";
import { WeekendEditor, type WeekendPlannerData } from "./WeekendDetail";
import { PageLoader } from "@/components/ui/Spinner";
import { nextWeek, usePlannerWeek, weekQuery } from "@/components/planner/usePlannerWeek";
import { MonthPlannerButton } from "@/components/planner/MonthPlanner";
import { OutgoingTalksList } from "./OutgoingTalksList";
import { WeekNav, useStoredWeek } from "@/components/shared/WeekNav";
import { addDays, toISODate } from "@/lib/mwb/dates";

export function WeekendList({ tabs }: { tabs: React.ReactNode }) {
	const [weekStart, setWeekStart] = useStoredWeek("weekend");
	// Sube al cerrar la vista mensual: la semana se vuelve a leer con lo que se guardó allí.
	const [monthVersion, setMonthVersion] = useState(0);
	const { data, failed, update, reload } = usePlannerWeek<WeekendPlannerData>(weekQuery("weekend", weekStart), weekQuery("weekend", nextWeek(weekStart)));
	const [generating, setGenerating] = useState(false);
	const [generateError, setGenerateError] = useState(false);

	const weekEnd = toISODate(addDays(new Date(`${weekStart}T00:00:00Z`), 6));

	// Agrega, sin preguntar, las reuniones de todo el mes que no existan todavía.
	async function generateMonth() {
		setGenerating(true);
		setGenerateError(false);
		const response = await fetch("/api/weekend/month", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ weekStart }),
		});
		setGenerating(false);
		if (!response.ok) {
			setGenerateError(true);
			return;
		}
		reload();
	}

	return (
		<div className="flex flex-col gap-4">
			<PageHeader
				title="Fin de semana"
				actions={
					<>
						<ExportButton
							kind="weekend-program"
							params={{ date: weekStart }}
							variants={[
								{ label: "Esta semana", params: { scope: "week" } },
								{ label: "Todo el mes", params: { scope: "month" } },
								{ label: "Rango de fechas", params: {}, range: true },
								{ label: "Oradores salientes (semana)", kind: "outgoing-talks", params: { scope: "week" } },
								{ label: "Oradores salientes (mes)", kind: "outgoing-talks", params: { scope: "month" } },
								{ label: "Invitados (mes)", kind: "incoming-talks", params: { scope: "month" } },
							]}
							label="Descargar reporte"
							title="Reporte de fin de semana"
						/>
						<MonthPlannerButton module="weekend" date={weekStart} onClosed={() => {
							setMonthVersion((v) => v + 1);
							reload();
						}} />
						<IconButton label="Agregar las reuniones del mes" icon={Download} tone="accent" disabled={generating} onClick={generateMonth} />
					</>
				}
			/>
			{tabs}
			<WeekNav weekStart={weekStart} onChange={setWeekStart} />
			{generateError && <p className="text-sm text-red-600">No se pudieron agregar las reuniones del mes.</p>}

			{failed && <p className="text-sm text-warn">No se pudo cargar. Revisa la conexión y recarga la página.</p>}
			{!failed && !data && <PageLoader />}

			{!failed && data && !data.meetingId && (
				<Card>
					<p className="text-sm text-ink-soft">
						No hay reunión programada para esta semana. Usa el ícono de descarga para agregar las del mes.
					</p>
				</Card>
			)}

			{!failed && data?.meetingId && <WeekendEditor key={`${data.meetingId}:${monthVersion}`} data={data} onData={update} />}

			<OutgoingTalksList weekStart={weekStart} weekEnd={weekEnd} />
		</div>
	);
}
