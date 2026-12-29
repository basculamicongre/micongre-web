"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PlannerModule } from "@/lib/planner/month";
import { createWeekStore } from "@/lib/planner/weekStore";
import { addDays, toISODate } from "@/lib/mwb/dates";

const store = createWeekStore(async (query) => {
	const res = await fetch(`/api/planner/week?${query}`);
	return res.ok && res.status !== 204 ? await res.json() : null;
});

export function weekQuery(module: PlannerModule, weekStart: string): string {
	return `module=${module}&from=${weekStart}&to=${toISODate(addDays(new Date(`${weekStart}T00:00:00Z`), 6))}`;
}

export const nextWeek = (weekStart: string) => toISODate(addDays(new Date(`${weekStart}T00:00:00Z`), 7));

/** Datos de un planificador semanal. Lo ya visto sale al instante y se refresca por detrás; `next` se trae por adelantado. */
export function usePlannerWeek<T>(query: string, next?: string) {
	const [, render] = useState(0);
	const [failed, setFailed] = useState<string | null>(null);
	// La semana recordada se lee al montar: se espera a ese primer render para no pedir una semana que no se va a ver.
	const [ready, setReady] = useState(false);
	const current = useRef(query);
	current.current = query;

	const load = useCallback(async (q: string) => {
		const ok = await store.load(q);
		if (current.current !== q) return;
		// Si se guardó mientras se leía, esa lectura se descartó: lo que hay en pantalla ya es lo guardado.
		if (ok && !store.get(q)) await store.load(q);
		setFailed(ok || store.get(q) ? null : q);
		render((n) => n + 1);
	}, []);

	useEffect(() => {
		setReady(true);
		return () => store.markStale();
	}, []);

	useEffect(() => {
		if (!ready) return;
		let cancelled = false;
		(async () => {
			if (!store.isFresh(query)) await load(query);
			if (!cancelled && next && !store.get(next)) await store.load(next, true);
		})();
		return () => {
			cancelled = true;
		};
	}, [ready, query, next, load]);

	/** Aplica a la pantalla lo que devolvió un guardado, sin volver a pedir nada. */
	const update = useCallback(
		(change: (data: T) => T) => {
			store.update(query, (d) => change(d as T));
			render((n) => n + 1);
		},
		[query],
	);

	/** Vuelve a pedir la semana. Sin `keep`, lo cargado se olvida (cambió mucho: importación, vista mensual). */
	const reload = useCallback(
		(keep = false) => {
			if (keep) store.invalidate();
			else store.clear();
			render((n) => n + 1);
			return load(query);
		},
		[query, load],
	);

	return { data: (ready ? store.get(query) : null) as T | null, failed: failed === query, update, reload };
}
