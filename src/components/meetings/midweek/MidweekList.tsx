"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { IconButton, PageHeader } from "@/components/ui/Layout";
import { ExportButton } from "@/components/export/ExportButton";
import { MwbImportDialog } from "./MwbImportDialog";
import { WeekEditor, type MidweekPlannerData } from "./WeekBuilder";
import { PageLoader } from "@/components/ui/Spinner";
import { nextWeek, usePlannerWeek, weekQuery } from "@/components/planner/usePlannerWeek";
import { MonthPlannerButton } from "@/components/planner/MonthPlanner";
import { WeekNav, useStoredWeek } from "@/components/shared/WeekNav";

export function MidweekList() {
	const [weekStart, setWeekStart] = useStoredWeek("midweek");
	// Sube al cerrar la vista mensual: la semana se vuelve a leer con lo que se guardó allí.
	const [monthVersion, setMonthVersion] = useState(0);
	const { data, failed, update, reload } = usePlannerWeek<MidweekPlannerData>(weekQuery("midweek", weekStart), weekQuery("midweek", nextWeek(weekStart)));
	const [importOpen, setImportOpen] = useState(false);

	return (
		<div className="flex flex-col gap-4">
			<PageHeader
				title="Entre semana"
				subtitle="Reunión Vida y Ministerio Cristianos"
				actions={
					<>
						<ExportButton
							kind="midweek"
							params={{ date: weekStart }}
							variants={[
								{ label: "Esta semana", kind: "s140", params: { scope: "week" } },
								{ label: "Todo el mes", kind: "s140", params: { scope: "month" } },
								{ label: "Rango de fechas", kind: "s140", params: {}, range: true },
								{ label: "Hojas de asignación", kind: "s89", params: { scope: "week" } },
							]}
							label="Descargar reporte"
							title="Reporte de entre semana"
						/>
						<MonthPlannerButton module="midweek" date={weekStart} onClosed={() => {
							setMonthVersion((v) => v + 1);
							reload();
						}} />
						<IconButton label="Importar de JW.ORG" icon={Download} tone="accent" onClick={() => setImportOpen(true)} />
					</>
				}
			/>

			<WeekNav weekStart={weekStart} onChange={setWeekStart} />

			{failed && <p className="text-sm text-warn">No se pudo cargar. Revisa la conexión y recarga la página.</p>}
			{!failed && !data && <PageLoader />}

			{!failed && data && !data.meetingId && (
				<Card>
					<p className="text-sm text-ink-soft">
						No hay reunión programada para esta semana. Usa el ícono de descarga para importarla de JW.ORG.
					</p>
				</Card>
			)}

			{!failed && data?.meetingId && <WeekEditor key={`${data.meetingId}:${monthVersion}`} data={data} onData={update} onReload={reload} />}

			<MwbImportDialog
				open={importOpen}
				onClose={() => setImportOpen(false)}
				weekStart={weekStart}
				onImported={() => reload()}
			/>
		</div>
	);
}
