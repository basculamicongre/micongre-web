import { and, eq, gte, inArray, lte, ne, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { serviceReports, theocraticAppointments, users } from "@/db/schema";
import { errorResponse } from "@/lib/api/errors";
import { getSession } from "@/lib/auth/session";
import { RbacError } from "@/lib/rbac/errors";
import { getReportsGroupIds } from "@/lib/rbac/guards";
import { notHiddenAdminOnly } from "@/lib/rbac/visibility";
import { buildYearComparison } from "@/lib/reports/yearComparison";
import { getCurrentServiceYear } from "@/lib/serviceYear";

/** Informes de predicación mes a mes: año de servicio anterior y actual, por precursores regulares, auxiliares y publicadores. Mismo
 * alcance que «Grupos» (quien solo ve un grupo, solo compara ese; sin grupos a cargo → 403). Cuenta a quien ya no está activo: informó entonces. */
export async function GET() {
	try {
		const session = await getSession();
		if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

		const db = getDb();
		const groupIds = await getReportsGroupIds(db, session);
		if (groupIds !== null && groupIds.length === 0) throw new RbacError("No supervisas ningún grupo de servicio.");

		const serviceYear = getCurrentServiceYear();
		const [reports, spans] = await Promise.all([
			db
				.select({
					userId: serviceReports.userId,
					year: serviceReports.periodYear,
					month: serviceReports.periodMonth,
					participated: serviceReports.participatedInMinistry,
					auxiliary: serviceReports.isAuxiliaryPioneerThisMonth,
					hours: serviceReports.hours,
					projectHours: serviceReports.projectHours,
					studies: serviceReports.bibleStudiesCount,
				})
				.from(serviceReports)
				.innerJoin(users, eq(users.id, serviceReports.userId))
				.where(
					and(
						notHiddenAdminOnly,
						ne(serviceReports.status, "not_submitted"),
						or(
							and(eq(serviceReports.periodYear, serviceYear - 1), gte(serviceReports.periodMonth, 9)),
							eq(serviceReports.periodYear, serviceYear),
							and(eq(serviceReports.periodYear, serviceYear + 1), lte(serviceReports.periodMonth, 8)),
						),
						groupIds !== null ? inArray(users.fieldServiceGroupId, groupIds) : undefined,
					),
				),
			db
				.select({
					userId: theocraticAppointments.userId,
					type: theocraticAppointments.appointmentType,
					startDate: theocraticAppointments.startDate,
					endDate: theocraticAppointments.endDate,
				})
				.from(theocraticAppointments)
				.where(inArray(theocraticAppointments.appointmentType, ["regular_pioneer", "special_pioneer", "missionary", "auxiliary_pioneer"])),
		]);

		return NextResponse.json({ serviceYear, categories: buildYearComparison(reports, spans, serviceYear) }, { headers: { "Cache-Control": "no-store" } });
	} catch (error) {
		return errorResponse(error);
	}
}
