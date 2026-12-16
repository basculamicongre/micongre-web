import { ReportsCharts } from "@/components/reports/ReportsCharts";
import { ReportsTabs } from "@/components/reports/ReportsTabs";
import { PageHeader } from "@/components/ui/Layout";
import { getSession } from "@/lib/auth/session";
import { PRIVILEGE_CODES } from "@/lib/rbac/roles";

export default async function ReportsChartsPage() {
	const session = await getSession();
	const canRecordAttendance =
		session?.role === "admin" || !!session?.privilegeCodes.includes(PRIVILEGE_CODES.MEETING_ATTENDANCE_RECORDER);

	return (
		<div className="flex flex-col gap-5">
			<PageHeader title="Informes" />
			<ReportsTabs active="charts" showAttendance={canRecordAttendance} />
			<ReportsCharts />
		</div>
	);
}
