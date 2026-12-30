import { z } from "zod";
import { MEETING_TYPES } from "@/db/schema";

export const createOperationalSlotSchema = z.object({
	meetingType: z.enum(MEETING_TYPES),
	meetingId: z.string().min(1),
	privilegeId: z.string().min(1),
	position: z.string().optional().nullable(),
});

export const assignOperationalSlotSchema = z.object({
	assignedUserId: z.guid().nullable(),
});

export const notifyOperationalSchema = z.object({
	meetingType: z.enum(MEETING_TYPES),
	meetingId: z.string().min(1),
});

/** Guardar las asignaciones de una reunión de una vez (puesto → persona); cada una se valida por separado. */
export const saveOperationalSchema = z.object({
	meetingType: z.enum(MEETING_TYPES),
	meetingId: z.string().min(1),
	assignments: z.record(z.string(), z.unknown()).refine((a) => Object.keys(a).length <= 100),
});
