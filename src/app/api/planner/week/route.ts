import { NextResponse } from "next/server";
import { getDb } from "@/db/client";
import { errorResponse } from "@/lib/api/errors";
import { getSession } from "@/lib/auth/session";
import { loadMidweekWeek, loadOperationalWeek, loadWeekendWeek, type PlannerTarget } from "@/lib/planner/week";
import { assertCanAccessMidweekModule, assertCanAccessOperationalModule, assertCanAccessWeekendModule } from "@/lib/rbac/guards";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Todo lo que necesita un planificador semanal, en una petición: `?module=midweek|weekend|operational&from=&to=` (lunes y domingo) o,
 * en entre semana y fin de semana, `&meetingId=`. Con `peek=1` (precarga de la semana siguiente) nunca escribe: si la reunión de
 * acomodadores aún no tiene puestos responde 204. */
export async function GET(request: Request) {
	try {
		const session = await getSession();
		const { searchParams } = new URL(request.url);
		const module = searchParams.get("module");
		if (module !== "midweek" && module !== "weekend" && module !== "operational") {
			return NextResponse.json({ error: "invalid_module" }, { status: 400 });
		}
		if (module === "midweek") assertCanAccessMidweekModule(session);
		else if (module === "weekend") assertCanAccessWeekendModule(session);
		else assertCanAccessOperationalModule(session);

		const meetingId = searchParams.get("meetingId");
		const from = searchParams.get("from") ?? "";
		const to = searchParams.get("to") ?? "";
		const db = getDb();

		if (module === "operational") {
			if (!ISO_DATE.test(from) || !ISO_DATE.test(to)) return NextResponse.json({ error: "invalid_date" }, { status: 400 });
			const data = await loadOperationalWeek(db, { from, to }, searchParams.get("peek") === "1");
			return data ? NextResponse.json(data) : new NextResponse(null, { status: 204 });
		}
		if (!meetingId && (!ISO_DATE.test(from) || !ISO_DATE.test(to))) return NextResponse.json({ error: "invalid_date" }, { status: 400 });
		const target: PlannerTarget = meetingId ? { meetingId } : { from, to };
		return NextResponse.json(module === "midweek" ? await loadMidweekWeek(db, target) : await loadWeekendWeek(db, target, session!.userId));
	} catch (error) {
		return errorResponse(error);
	}
}
