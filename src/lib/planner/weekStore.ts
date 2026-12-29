// Lo que ya cargaron los planificadores semanales, en memoria de la pestaña: al volver a una semana se ve al instante y se refresca por
// detrás. Cambiar de cuenta recarga la página, así que nunca pasa de una persona a otra. Solo guarda lo que confirmó el servidor (los
// cambios sin guardar viven en cada pantalla).

const MAX_ENTRIES = 24;
/** Más vieja que esto ya no se enseña mientras se refresca: se espera a la nueva. */
const MAX_AGE_MS = 5 * 60_000;
/** Recién traída (p. ej. la semana siguiente, por adelantado): no hace falta volver a pedirla. */
const FRESH_MS = 20_000;

interface Entry {
	data: unknown;
	at: number;
	fresh: boolean;
}

export type FetchWeek = (query: string) => Promise<unknown | null>;

export function createWeekStore(fetchWeek: FetchWeek, now: () => number = Date.now) {
	const entries = new Map<string, Entry>();
	const inFlight = new Map<string, Promise<boolean>>();
	// Sube con cada guardado o borrado: una lectura que empezó antes ya no vale (traería lo de antes de guardar).
	let version = 0;

	function put(query: string, data: unknown) {
		entries.delete(query);
		entries.set(query, { data, at: now(), fresh: true });
		if (entries.size > MAX_ENTRIES) entries.delete(entries.keys().next().value as string);
	}

	return {
		get(query: string): unknown | null {
			const entry = entries.get(query);
			return entry && now() - entry.at < MAX_AGE_MS ? entry.data : null;
		},
		isFresh(query: string): boolean {
			const entry = entries.get(query);
			return !!entry && entry.fresh && now() - entry.at < FRESH_MS;
		},
		/** Trae la semana (una sola petición aunque la pidan dos a la vez). false = no se pudo. */
		load(query: string, peek = false): Promise<boolean> {
			const key = `${version}|${query}`;
			const running = inFlight.get(key);
			if (running) return running.then((ok) => ok || (peek ? false : this.load(query)));
			const startedAt = version;
			const run = fetchWeek(peek ? `${query}&peek=1` : query)
				.then((data) => {
					if (data === null) return false;
					if (startedAt === version) put(query, data);
					return true;
				})
				.catch(() => false)
				.finally(() => inFlight.delete(key));
			inFlight.set(key, run);
			return run;
		},
		/** Aplica lo que devolvió un guardado. Lo demás cargado puede depender de ello: se vuelve a pedir al abrirlo. */
		update(query: string, change: (data: unknown) => unknown) {
			version++;
			for (const [key, entry] of entries) if (key !== query) entry.fresh = false;
			const entry = entries.get(query);
			if (entry) put(query, change(entry.data));
		},
		/** Al salir de la pantalla: lo cargado se puede enseñar al volver, pero refrescándolo. */
		markStale() {
			for (const entry of entries.values()) entry.fresh = false;
		},
		/** Cambió algo que afecta a lo cargado: las lecturas en curso ya no valen y todo se vuelve a pedir. */
		invalidate() {
			version++;
			this.markStale();
		},
		clear() {
			version++;
			entries.clear();
		},
	};
}
