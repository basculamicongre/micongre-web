import { describe, expect, it } from "vitest";
import { checkAssignmentPatch, NOT_ELIGIBLE, peopleInPatch, type PatchableAssignment } from "@/lib/planner/assignmentPatch";

const people: Record<string, { gender: string; householdId: string | null }> = {
	ana: { gender: "female", householdId: "h1" },
	eva: { gender: "female", householdId: null },
	luis: { gender: "male", householdId: "h1" },
	juan: { gender: "male", householdId: null },
};
const part = (over: Partial<PatchableAssignment> = {}): PatchableAssignment => ({
	sectionType: "student_assignment",
	sectionTitle: "Empecemos conversaciones",
	description: null,
	privilegeId: "p",
	mainAssigneeId: null,
	assistantAssigneeId: null,
	...over,
});
const check = (a: PatchableAssignment, patch: Parameters<typeof checkAssignmentPatch>[1], eligible = true) =>
	checkAssignmentPatch(a, patch, () => eligible, (id) => people[id]);

describe("cambio de una parte de entre semana", () => {
	it("acepta una pareja válida y a familiares de distinto sexo", () => {
		expect(check(part(), { mainAssigneeId: "ana", assistantAssigneeId: "eva" })).toHaveProperty("update");
		expect(check(part(), { mainAssigneeId: "ana", assistantAssigneeId: "luis" })).toHaveProperty("update");
	});

	it("rechaza la pareja que no es del mismo sexo ni familiar, también contra lo ya guardado", () => {
		const error = "El ayudante debe ser del mismo sexo o familiar (S-38 párr. 7,8,10).";
		expect(check(part({ assistantAssigneeId: "eva" }), { mainAssigneeId: "juan" })).toEqual({ rejected: { status: 403, error } });
	});

	it("rechaza a quien no es elegible, y no lo revisa en una parte sin privilegio", () => {
		expect(check(part(), { mainAssigneeId: "ana" }, false)).toEqual({ rejected: { status: 403, error: NOT_ELIGIBLE } });
		expect(check(part({ privilegeId: null }), { mainAssigneeId: "ana" }, false)).toHaveProperty("update");
	});

	it("«Discurso»: solo varones y sin ayudante; al cambiar a ese tipo el ayudante guardado se quita", () => {
		const talk = part({ sectionTitle: "Discurso" });
		expect(check(talk, { mainAssigneeId: "ana" })).toMatchObject({ rejected: { status: 403, error: expect.stringContaining("varón") } });
		expect(check(talk, { assistantAssigneeId: "juan" })).toMatchObject({ rejected: { error: expect.stringContaining("no admite ayudante") } });
		expect(check(part({ mainAssigneeId: "juan", assistantAssigneeId: "luis" }), { sectionTitle: "Discurso" })).toEqual({
			update: { sectionTitle: "Discurso", assistantAssigneeId: null },
		});
	});

	it("una persona que ya no existe es 404; quitar a alguien siempre se puede", () => {
		expect(check(part({ mainAssigneeId: "ana" }), { assistantAssigneeId: "nadie" })).toEqual({ rejected: { status: 404, error: "not_found" } });
		expect(check(part({ mainAssigneeId: "ana" }), { mainAssigneeId: null }, false)).toHaveProperty("update");
		expect(peopleInPatch(part({ mainAssigneeId: "ana", assistantAssigneeId: "eva" }), { mainAssigneeId: null })).toEqual(["eva"]);
	});
});
