import { eq } from "drizzle-orm";
import type { Database } from "@/db/client";
import { CONGREGATION_ROW_ID, congregations } from "@/db/schema";

/** Congregación → Configuración → «Enviar avisos de predicación». Apagado: las salidas no avisan a nadie (feed ni push). */
export async function preachingNotificationsEnabled(db: Database): Promise<boolean> {
	const [row] = await db
		.select({ on: congregations.preachingNotificationsEnabled })
		.from(congregations)
		.where(eq(congregations.id, CONGREGATION_ROW_ID))
		.limit(1);
	return row ? row.on : true;
}

