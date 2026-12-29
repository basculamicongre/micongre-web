"use client";

import { useEffect, useState } from "react";
import { Plus, Save, Send } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { IconButton, List, SectionLabel } from "@/components/ui/Layout";
import { Input, Select } from "@/components/ui/Input";
import type { EligibleUser } from "@/lib/rbac/eligibility";
import { PRIVILEGE_IDS } from "@/lib/rbac/roles";
import { TaskCell, type OperationalSlot } from "./TaskCell";
import { AutoAssignButton } from "@/components/assignments/AutoAssignButton";
import { useUnsavedChanges } from "@/lib/useUnsavedChanges";

// Las tareas se agrupan en 2 bloques: audio y video (consola y Zoom), y
// acomodadores (todo lo demás: entrada, auditorio, estacionamiento, baños,
// micrófonos, plataforma…).
const AUDIO_VIDEO_PRIVILEGES: string[] = [PRIVILEGE_IDS.AUDIO_CONSOLE, PRIVILEGE_IDS.VIDEO_ZOOM];

/** Respuesta de guardar: cómo quedó la reunión y, por asignación, lo que no se pudo guardar. */
interface SavedOperational {
	items: OperationalSlot[];
	program: { userId: string; label: string }[];
	failed: Record<string, { status: number; error: string }>;
}

function failureReason(status: number, error?: string): string {
	if (status === 404) return "ya no existe; vuelve a elegirla";
	if (status === 403 && error) return error;
	return status === 401 ? "la sesión se cerró; vuelve a entrar" : "error del servidor";
}

interface PrivilegeOption {
	id: string;
	name: string;
}

export interface OperationalPlannerMeeting {
	id: string;
	meetingDate: string;
	items: OperationalSlot[];
	/** Asignaciones del programa de la reunión, para los avisos de doble asignación. */
	program: { userId: string; label: string }[];
}

export interface OperationalPlannerData {
	midweek: OperationalPlannerMeeting | null;
	weekend: OperationalPlannerMeeting | null;
	catalog: PrivilegeOption[];
	eligible: Record<string, EligibleUser[]>;
}

export function WeeklyMatrix({
	meetingType,
	meeting,
	catalog,
	eligibleByPrivilege,
	onMeeting,
	onReload,
}: {
	meetingType: "midweek" | "weekend";
	meeting: OperationalPlannerMeeting;
	catalog: PrivilegeOption[];
	eligibleByPrivilege: Record<string, EligibleUser[]>;
	/** Lo que devolvió el servidor al guardar, agregar o quitar. */
	onMeeting: (change: Partial<OperationalPlannerMeeting>) => void;
	onReload: () => void;
}) {
	const { id: meetingId, items: slots, program } = meeting;
	const [newPrivilegeId, setNewPrivilegeId] = useState(catalog[0]?.id ?? "");
	const [newPosition, setNewPosition] = useState("");
	const [sending, setSending] = useState(false);
	const [sentMessage, setSentMessage] = useState<string | null>(null);
	// Asignaciones sin guardar (slotId → persona); se envían juntas con "Guardar".
	const [drafts, setDrafts] = useState<Record<string, string | null>>({});
	const [saving, setSaving] = useState(false);
	const [saveError, setSaveError] = useState<string | null>(null);

	// Lo elegido sin guardar en asignaciones que ya no existen (cambió la plantilla) se quita, avisando.
	useEffect(() => {
		const ids = new Set(slots.map((s) => s.id));
		const gone = Object.keys(drafts).filter((id) => !ids.has(id));
		if (gone.length === 0) return;
		setSaveError(`Cambió la plantilla: ${gone.length} ${gone.length === 1 ? "asignación elegida ya no existe" : "asignaciones elegidas ya no existen"}; vuelve a elegirlas.`);
		setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id]) => ids.has(id))));
	}, [slots, drafts]);

	/** Agrega o quita una asignación; la respuesta trae las de la reunión como quedaron. */
	async function changeSlots(url: string, init: RequestInit): Promise<OperationalSlot[] | null> {
		const response = await fetch(url, init).catch(() => null);
		const body = response?.ok ? ((await response.json().catch(() => null)) as { items?: OperationalSlot[] } | null) : null;
		if (!body?.items) onReload();
		return body?.items ?? null;
	}

	async function addTask() {
		if (!newPrivilegeId) return;
		const items = await changeSlots("/api/operational", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ meetingType, meetingId, privilegeId: newPrivilegeId, position: newPosition || null }),
		});
		setNewPosition("");
		if (items) onMeeting({ items });
	}

	function assignSlot(slotId: string, userId: string | null) {
		setDrafts((d) => ({ ...d, [slotId]: userId }));
	}

	async function saveAll() {
		setSaving(true);
		setSaveError(null);
		const sent = drafts;
		const reasons: Record<string, string> = {};
		let saved: SavedOperational | null = null;
		// Todo en una petición; la respuesta trae las asignaciones como quedaron y las que no se pudieron guardar.
		try {
			const response = await fetch("/api/operational", {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ meetingType, meetingId, assignments: sent }),
			});
			const body = (await response.json().catch(() => null)) as (SavedOperational & { error?: string }) | null;
			if (response.ok && body) {
				saved = body;
				for (const [id, failure] of Object.entries(body.failed)) reasons[id] = failureReason(failure.status, failure.error);
			} else for (const id of Object.keys(sent)) reasons[id] = failureReason(response.status, body?.error);
		} catch {
			for (const id of Object.keys(sent)) reasons[id] = "sin conexión";
		}
		const failed = Object.entries(reasons).map(([id, reason]) => {
			const slot = slots.find((s) => s.id === id);
			return `${slot ? slot.position || slot.privilegeName : "una asignación"} (${reason})`;
		});
		if (saved) {
			const { items, program: savedProgram } = saved;
			const exists = new Set(items.map((s) => s.id));
			// Lo que falló, o se cambió mientras se guardaba, sigue sin guardar; lo que ya no existe se quita (el aviso lo dice).
			setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id, userId]) => exists.has(id) && (id in reasons || userId !== sent[id]))));
			onMeeting({ items, program: savedProgram });
		}
		if (failed.length > 0) setSaveError(`No se guardaron: ${failed.join("; ")}.${saved ? " Lo demás sí quedó guardado." : ""}`);
		setSaving(false);
	}

	async function removeSlot(slotId: string) {
		const items = await changeSlots(`/api/operational/${slotId}`, { method: "DELETE" });
		if (!items) return;
		setDrafts(({ [slotId]: _removed, ...rest }) => rest);
		onMeeting({ items });
	}

	async function sendReminders() {
		setSending(true);
		setSentMessage(null);
		const response = await fetch("/api/operational/notify", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ meetingType, meetingId }),
		});
		if (response.ok) {
			const body = (await response.json()) as { sent: number };
			setSentMessage(
				body.sent === 0
					? "Todavía no hay nadie asignado en esta reunión."
					: `Aviso enviado a ${body.sent} publicador(es).`,
			);
		} else {
			setSentMessage("No se pudo enviar el aviso.");
		}
		setSending(false);
	}

	useUnsavedChanges(Object.keys(drafts).length > 0);

	const assignedCount = slots.filter((s) => s.assignedUserId).length;
	const dirty = Object.keys(drafts).length > 0;
	const shownUserId = (slot: OperationalSlot) => (slot.id in drafts ? drafts[slot.id] : slot.assignedUserId);
	// Aviso no bloqueante: la persona ya tiene otra asignación en esta reunión.
	function warningsFor(slot: OperationalSlot): string[] {
		const userId = shownUserId(slot);
		if (!userId) return [];
		const labels = [
			...program.filter((p) => p.userId === userId).map((p) => p.label),
			...slots
				.filter((s) => s.id !== slot.id && shownUserId(s) === userId)
				.map((s) => s.position || s.privilegeName),
		];
		return labels.length ? [`Ya está asignado este día como: ${[...new Set(labels)].join(", ")}.`] : [];
	}

	return (
		<div className="flex flex-col gap-5">
			<div className="flex flex-wrap items-center justify-end gap-2">
				{sentMessage && <span className="mr-auto text-xs text-ink-soft">{sentMessage}</span>}
				<AutoAssignButton
					module={meetingType === "midweek" ? "operational-midweek" : "operational-weekend"}
					meetingId={meetingId}
					onApply={(picks) => {
						for (const [key, userId] of Object.entries(picks)) if (key.startsWith("o:")) assignSlot(key.slice(2), userId);
					}}
					disabled={dirty}
				/>
				<Button onClick={saveAll} disabled={!dirty || saving}>
					<Save size={16} />
					{saving ? "Guardando..." : "Guardar"}
				</Button>
				<IconButton
					label={sending ? "Enviando..." : "Enviar avisos a los asignados"}
					icon={Send}
					onClick={sendReminders}
					disabled={sending || assignedCount === 0}
					tone="accent"
				/>
			</div>

			{saveError && <p className="text-sm text-warn">{saveError}</p>}

			{slots.length === 0 && (
				<Card>
					<p className="text-sm text-ink-soft">Todavía no hay tareas agregadas para esta reunión.</p>
				</Card>
			)}

			{[
				{
					key: "ushers",
					title: "Acomodadores",
					items: slots.filter((s) => !AUDIO_VIDEO_PRIVILEGES.includes(s.privilegeId)),
				},
				{
					key: "audio-video",
					title: "Audio / Video",
					items: slots.filter((s) => AUDIO_VIDEO_PRIVILEGES.includes(s.privilegeId)),
				},
			].map(
				(group) =>
					group.items.length > 0 && (
						<section key={group.key}>
							<SectionLabel>{group.title}</SectionLabel>
							<List>
								{group.items.map((slot) => (
									<TaskCell
										key={slot.id}
										slot={{ ...slot, assignedUserId: shownUserId(slot), warnings: warningsFor(slot) }}
										options={eligibleByPrivilege[slot.privilegeId] ?? []}
										onAssign={(userId) => assignSlot(slot.id, userId)}
										onRemove={() => removeSlot(slot.id)}
									/>
								))}
							</List>
						</section>
					),
			)}

			<section>
				<SectionLabel>Agregar una asignación solo a esta reunión</SectionLabel>
				<Card>
					<p className="mb-3 text-xs text-ink-soft">
						Las asignaciones de cada reunión salen de la pestaña «Plantilla». Si la que agregas aquí queda sin nadie, el job
						diario la quita para dejar la reunión igual que la plantilla.
					</p>
					<div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
						<Select label="Privilegio" value={newPrivilegeId} onChange={(e) => setNewPrivilegeId(e.target.value)}>
							{catalog.map((c) => (
								<option key={c.id} value={c.id}>
									{c.name}
								</option>
							))}
						</Select>
						<Input
							label="Nombre (opcional)"
							placeholder='p. ej. "Puerta izquierda"'
							value={newPosition}
							onChange={(e) => setNewPosition(e.target.value)}
						/>
						<Button onClick={addTask} disabled={!newPrivilegeId} variant="secondary">
							<Plus size={16} />
							Agregar
						</Button>
					</div>
				</Card>
			</section>
		</div>
	);
}
