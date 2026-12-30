import type { z } from "zod";
import { isValidAssistantPairing } from "@/lib/rbac/eligibility";
import { getStudentPartRule } from "@/lib/rbac/studentParts";
import type { updateAssignmentSchema } from "@/lib/validation/midweek";

export type AssignmentPatch = z.infer<typeof updateAssignmentSchema>;

export interface PatchableAssignment {
	sectionType: string;
	sectionTitle: string | null;
	description: string | null;
	privilegeId: string | null;
	mainAssigneeId: string | null;
	assistantAssigneeId: string | null;
}

export interface PatchPerson {
	gender: string;
	householdId: string | null;
}

export interface PatchRejection {
	status: 403 | 404;
	error: string;
}

export const NOT_ELIGIBLE = "El publicador seleccionado no es elegible para este privilegio.";

/** Personas cuyos datos hacen falta para validar el cambio. */
export function peopleInPatch(assignment: PatchableAssignment, patch: AssignmentPatch): string[] {
	const next = [
		patch.mainAssigneeId !== undefined ? patch.mainAssigneeId : assignment.mainAssigneeId,
		patch.assistantAssigneeId !== undefined ? patch.assistantAssigneeId : assignment.assistantAssigneeId,
	];
	return next.filter((v): v is string => !!v);
}

/**
 * Valida el cambio de una parte de entre semana (PURO): elegibilidad del titular y reglas S-38 (ayudante, solo varones, misma pareja).
 * Lo usan el guardado de una parte y el de toda la reunión, para que nunca puedan discrepar. Nunca confía en que lo elegido venía del
 * selector.
 */
export function checkAssignmentPatch(
	assignment: PatchableAssignment,
	patch: AssignmentPatch,
	isEligible: (privilegeId: string, userId: string) => boolean,
	person: (userId: string) => PatchPerson | undefined,
): { update: AssignmentPatch } | { rejected: PatchRejection } {
	const forbidden = (error: string) => ({ rejected: { status: 403 as const, error } });
	const notFound = { rejected: { status: 404 as const, error: "not_found" } };

	const nextMainId = patch.mainAssigneeId !== undefined ? patch.mainAssigneeId : assignment.mainAssigneeId;
	let nextAssistantId = patch.assistantAssigneeId !== undefined ? patch.assistantAssigneeId : assignment.assistantAssigneeId;
	const nextTitle = patch.sectionTitle !== undefined ? patch.sectionTitle : assignment.sectionTitle;
	const nextDescription = patch.description !== undefined ? patch.description : assignment.description;

	// Reglas S-38 por título de parte de estudiante (Empecemos conversaciones/Hagamos revisitas/¿Qué dirías?/Hagamos discípulos/
	// Discurso/Expliquemos nuestras creencias) — las demás secciones no tienen esta noción, `rule` queda null para ellas.
	const rule = assignment.sectionType === "student_assignment" ? getStudentPartRule(nextTitle, nextDescription) : null;
	const update: AssignmentPatch = { ...patch };

	if (rule && !rule.hasHelper) {
		if (patch.assistantAssigneeId) return forbidden(`Esta asignación ("${nextTitle}") no admite ayudante (S-38).`);
		if (nextAssistantId) {
			// El título cambió a uno sin ayudante y ya había uno cargado — se limpia solo.
			nextAssistantId = null;
			update.assistantAssigneeId = null;
		}
	}

	if (assignment.privilegeId && nextMainId && !isEligible(assignment.privilegeId, nextMainId)) return forbidden(NOT_ELIGIBLE);

	if (rule?.requiresMale && nextMainId) {
		const main = person(nextMainId);
		if (!main) return notFound;
		if (main.gender !== "male") return forbidden(`Esta asignación ("${nextTitle}") requiere un hermano varón (S-38).`);
	}

	if (nextAssistantId && nextMainId) {
		const main = person(nextMainId);
		const assistant = person(nextAssistantId);
		if (!main || !assistant) return notFound;
		if (!isValidAssistantPairing(main, assistant)) return forbidden("El ayudante debe ser del mismo sexo o familiar (S-38 párr. 7,8,10).");
	}
	return { update };
}
