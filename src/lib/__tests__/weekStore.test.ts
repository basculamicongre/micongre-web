import { describe, expect, it } from "vitest";
import { createWeekStore } from "@/lib/planner/weekStore";

function deferred() {
	let resolve!: (v: unknown) => void;
	const promise = new Promise<unknown>((r) => (resolve = r));
	return { promise, resolve };
}

describe("lo ya cargado de los planificadores", () => {
	it("una lectura que empezó antes de guardar no pisa lo guardado", async () => {
		const answers = [Promise.resolve<unknown>("viejo")];
		const slow = deferred();
		answers.push(slow.promise);
		const store = createWeekStore(() => answers.shift()!);
		await store.load("a");
		const reading = store.load("a");
		store.update("a", () => "guardado");
		slow.resolve("viejo");
		await reading;
		expect(store.get("a")).toBe("guardado");
	});

	it("dos pedidos a la vez de la misma semana son una sola petición", async () => {
		let calls = 0;
		const store = createWeekStore(async () => ++calls);
		await Promise.all([store.load("a"), store.load("a")]);
		expect(calls).toBe(1);
	});

	it("si la precarga no trae nada, quien abre la semana la pide de verdad", async () => {
		const queries: string[] = [];
		const store = createWeekStore(async (q) => (queries.push(q), q.includes("peek") ? null : "datos"));
		const [, opened] = await Promise.all([store.load("a", true), store.load("a")]);
		expect(opened).toBe(true);
		expect(store.get("a")).toBe("datos");
		expect(queries).toEqual(["a&peek=1", "a"]);
	});

	it("guardar en una semana obliga a refrescar las demás, y lo viejo deja de enseñarse", async () => {
		let time = 0;
		const store = createWeekStore(async (q) => q, () => time);
		await store.load("a");
		await store.load("b");
		expect(store.isFresh("b")).toBe(true);
		store.update("a", (d) => d);
		expect([store.isFresh("a"), store.isFresh("b")]).toEqual([true, false]);
		expect(store.get("b")).toBe("b");
		time = 6 * 60_000;
		expect(store.get("b")).toBeNull();
	});

	it("un fallo no borra lo que había", async () => {
		let fail = false;
		const store = createWeekStore(async () => {
			if (fail) throw new Error("sin conexión");
			return "datos";
		});
		await store.load("a");
		fail = true;
		expect(await store.load("a")).toBe(false);
		expect(store.get("a")).toBe("datos");
	});
});
