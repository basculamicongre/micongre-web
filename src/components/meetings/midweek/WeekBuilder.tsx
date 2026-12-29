"use client";

import { useState } from "react";
import { FileText, Plus, Save, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { IconButton, List, SectionLabel } from "@/components/ui/Layout";
import { BrotherSelector } from "@/components/shared/BrotherSelector";
import { SongSelect } from "@/components/shared/SongSelect";
import { usePlannerWeek } from "@/components/planner/usePlannerWeek";
import { AutoAssignButton } from "@/components/assignments/AutoAssignButton";
import { SendAssignmentsButton } from "@/components/shared/SendAssignmentsButton";
import { formatLongDate } from "@/lib/dateFormat";
import type { EligibleUser } from "@/lib/rbac/eligibility";
import { PRIVILEGE_IDS, SECTION_GROUP_BY_TYPE, SECTION_GROUP_LABELS, SECTION_LABELS } from "@/lib/rbac/roles";
import { getStudentPartRule, STUDENT_PART_TITLES } from "@/lib/rbac/studentParts";
import { PageLoader } from "@/components/ui/Spinner";
import { SectionBar, type SectionIconName } from "@/components/meetings/program/SectionIcon";
import { useUnsavedChanges } from "@/lib/useUnsavedChanges";
import { CancelledByEvent, CoVisitBanner, MovedByEvent, type MeetingContext } from "@/components/events/MeetingEventBanner";

interface Assignment {
	id: string;
	sectionType: string;
	sectionTitle: string | null;
	description: string | null;
	sequenceOrder: number;
	partNumber: number | null;
	room: "main" | "auxiliary";
	durationMinutes: number | null;
	privilegeId: string | null;
	mainAssigneeId: string | null;
	assistantAssigneeId: string | null;
	mainAssigneeName: string | null;
	assistantAssigneeName: string | null;
}

interface Meeting {
	id: string;
	meetingDate: string;
	weekLabel: string | null;
	status: string;
	chairmanUserId: string | null;
	openingSongNumber: number | null;
	closingSongNumber: number | null;
	middleSongNumber: number | null;
	openingPrayerUserId: string | null;
	studyLessonReference: string | null;
	hasAuxRoom: boolean;
	notes: string | null;
}

export interface MidweekPlannerData {
	meetingId: string | null;
	detail: { meeting: Meeting; assignments: Assignment[]; skipOpeningPrayer?: boolean } & MeetingContext;
	eligible: Record<string, EligibleUser[]>;
	/** Tareas operativas ya guardadas de esta reunión (solo para los avisos de doble asignación). */
	opAssignments: { userId: string; label: string }[];
}

/** Respuesta de guardar: lo que quedó en la reunión y, por parte (o «meeting»), lo que no se pudo guardar. */
interface SavedMidweek {
	meeting: Meeting;
	assignments: Assignment[];
	opAssignments: { userId: string; label: string }[];
	failed: Record<string, { status: number; error: string }>;
}

type UpdateData = (change: (data: MidweekPlannerData) => MidweekPlannerData) => void;

const GONE = "Esta parte ya no existe; vuelve a elegirla.";

const GROUP_ORDER = ["treasures", "ministry", "living"] as const;
const REMOVABLE_SECTION_TYPES = ["student_assignment", "living_custom"];

// Clases escritas completas (no interpoladas) para que el scanner de
// contenido de Tailwind las detecte — ver tailwind.config.ts / globals.css.
// Mismos colores e íconos que Reuniones (`MeetingsProgram`) y la app Android.
const GROUP_STYLES: Record<(typeof GROUP_ORDER)[number], { bar: string; icon: SectionIconName; text: string; soft: string }> = {
	treasures: { bar: "bg-meeting-treasures text-white", icon: "treasures", text: "text-meeting-treasures", soft: "bg-meeting-treasures-soft" },
	ministry: { bar: "bg-meeting-ministry text-white", icon: "ministry", text: "text-meeting-ministry", soft: "bg-meeting-ministry-soft" },
	living: { bar: "bg-meeting-living text-white", icon: "living", text: "text-meeting-living", soft: "bg-meeting-living-soft" },
};

// Encabezado de una parte: nunca el nombre de la sección. El título de la parte
// (el discurso de Tesoros, “¿Quién me tocó?”) o, en "Seamos mejores maestros",
// el tipo de asignación.
function titleIsHeader(row: Assignment): boolean {
	return (
		row.sectionType === "living_custom" ||
		(row.sectionType === "treasures_talk" && !!row.sectionTitle) ||
		(row.sectionType === "christian_living" && !!row.sectionTitle) ||
		(row.sectionType === "student_assignment" && !!row.sectionTitle)
	);
}

function headerLabel(row: Assignment): string {
	if (titleIsHeader(row)) return row.sectionTitle as string;
	if (row.sectionType === "treasures_talk") return "Discurso";
	return SECTION_LABELS[row.sectionType] ?? row.sectionType;
}

/** Una reunión abierta por su enlace. En la vista semanal los datos los trae MidweekList. */
export function WeekBuilder({ meetingId }: { meetingId: string }) {
	const { data, failed, update, reload } = usePlannerWeek<MidweekPlannerData>(`module=midweek&meetingId=${encodeURIComponent(meetingId)}`);
	if (failed) return <p className="text-sm text-warn">No se pudo cargar. Revisa la conexión y recarga la página.</p>;
	if (!data?.meetingId) return <PageLoader />;
	return <WeekEditor key={data.meetingId} data={data} onData={update} onReload={reload} />;
}

export function WeekEditor({ data, onData, onReload }: { data: MidweekPlannerData; onData: UpdateData; onReload: (keep?: boolean) => void }) {
	const { meeting: savedMeeting, assignments: savedAssignments, skipOpeningPrayer } = data.detail;
	const { eligible: eligibleByPrivilege, opAssignments } = data;
	const meetingId = savedMeeting.id;
	// Evento de esa semana (cancela o mueve la reunión) y visita del superintendente.
	const ctx: MeetingContext = data.detail;
	// Cambios sin guardar: se envían todos juntos con el botón "Guardar".
	const [meetingDraft, setMeetingDraft] = useState<Partial<Meeting>>({});
	const [assignmentDrafts, setAssignmentDrafts] = useState<Record<string, Record<string, unknown>>>({});
	const [saving, setSaving] = useState(false);
	const [sendMessage, setSendMessage] = useState<string | null>(null);
	const [rowError, setRowError] = useState<Record<string, string>>({});
	const [editingTitleId, setEditingTitleId] = useState<string | null>(null);
	const [customModalOpen, setCustomModalOpen] = useState(false);
	const [customTitle, setCustomTitle] = useState("");
	const [customDescription, setCustomDescription] = useState("");
	const [customPosition, setCustomPosition] = useState("");

	const setAssignments = (assignments: Assignment[]) => onData((d) => ({ ...d, detail: { ...d.detail, assignments } }));

	function patchMeeting(patch: Partial<Meeting>) {
		setMeetingDraft((d) => ({ ...d, ...patch }));
	}

	function patchAssignment(assignmentId: string, patch: Record<string, unknown>) {
		setRowError((prev) => ({ ...prev, [assignmentId]: "" }));
		setAssignmentDrafts((d) => ({ ...d, [assignmentId]: { ...d[assignmentId], ...patch } }));
		setEditingTitleId(null);
	}

	/** Vuelca la propuesta de «Asignar automáticamente» al borrador (clave de casilla → persona); se guarda con «Guardar». */
	function applyAutoAssign(picks: Record<string, string>) {
		for (const [key, userId] of Object.entries(picks)) {
			if (key === "chairman") patchMeeting({ chairmanUserId: userId });
			else if (key === "openingPrayer") patchMeeting({ openingPrayerUserId: userId });
			else {
				const [, assignmentId, role] = key.split(":");
				if (role === "main") patchAssignment(assignmentId, { mainAssigneeId: userId });
				else if (role === "assistant") patchAssignment(assignmentId, { assistantAssigneeId: userId });
			}
		}
	}

	/** Guarda todo en una petición. La respuesta trae la reunión como quedó: la pantalla se actualiza con eso, sin volver a cargar. */
	async function handleSave() {
		setSaving(true);
		setSendMessage(null);
		const sentMeeting = meetingDraft;
		const sent = assignmentDrafts;
		let failedAll: string | null = null;
		let saved: SavedMidweek | null = null;
		try {
			const response = await fetch(`/api/midweek/${meetingId}/assignments`, {
				method: "PATCH",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({ meeting: sentMeeting, assignments: sent }),
			});
			const body = (await response.json().catch(() => null)) as (SavedMidweek & { error?: string }) | null;
			if (response.ok && body) saved = body;
			else failedAll = response.status === 403 && body?.error ? body.error : "No se pudo guardar.";
		} catch {
			failedAll = "Sin conexión: no se guardó.";
		}

		const failed = saved?.failed ?? {};
		const errors: Record<string, string> = {};
		for (const id of Object.keys(sent)) {
			const failure = failed[id];
			if (failedAll) errors[id] = failedAll;
			else if (failure) errors[id] = failure.status === 404 ? GONE : failure.status === 403 ? failure.error : "No se pudo guardar.";
		}
		if (saved) {
			const { meeting, assignments, opAssignments: tasks } = saved;
			onData((d) => ({ ...d, opAssignments: tasks, detail: { ...d.detail, meeting: { ...d.detail.meeting, ...meeting }, assignments } }));
			// Se quita del borrador lo guardado y lo de partes que ya no existen; lo que falló, o se cambió mientras tanto, se conserva.
			const exists = new Set(assignments.map((a) => a.id));
			setAssignmentDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id, patch]) => exists.has(id) && (id in failed || patch !== sent[id]))));
			if (!failed.meeting) setMeetingDraft((d) => (d === sentMeeting ? {} : d));
		}
		// Ni los datos de la reunión ni una parte que ya no existe tienen una fila donde mostrar su error.
		const lost = Object.values(failed).some((f) => f.status === 404);
		if (failedAll || failed.meeting) setSendMessage(failedAll ?? "No se pudo guardar.");
		else if (lost) setSendMessage(GONE);
		setRowError(errors);
		setSaving(false);
	}

	/** Agrega o quita una parte; la respuesta trae las partes como quedaron. */
	async function changeParts(url: string, init: RequestInit): Promise<boolean> {
		const response = await fetch(url, init).catch(() => null);
		const body = response?.ok ? ((await response.json().catch(() => null)) as { assignments?: Assignment[] } | null) : null;
		if (body?.assignments) setAssignments(body.assignments);
		else onReload(true);
		return !!response?.ok;
	}

	const addPart = (part: Record<string, unknown>) =>
		changeParts(`/api/midweek/${meetingId}/assignments`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(part),
		});

	const addStudentPart = () => addPart({ sectionType: "student_assignment" });

	async function addCustomLivingPart() {
		await addPart({
			sectionType: "living_custom",
			sectionTitle: customTitle,
			description: customDescription || null,
			position: customPosition ? Number(customPosition) : undefined,
		});
		setCustomModalOpen(false);
		setCustomTitle("");
		setCustomDescription("");
		setCustomPosition("");
	}

	async function removeAssignment(assignmentId: string) {
		if (!(await changeParts(`/api/midweek/${meetingId}/assignments/${assignmentId}`, { method: "DELETE" }))) return;
		setAssignmentDrafts(({ [assignmentId]: _removed, ...rest }) => rest);
	}

	useUnsavedChanges(Object.keys(meetingDraft).length > 0 || Object.keys(assignmentDrafts).length > 0);

	const meeting: Meeting = { ...savedMeeting, ...meetingDraft };
	const assignments = savedAssignments.map((a) => ({ ...a, ...assignmentDrafts[a.id] }) as Assignment);
	const dirty = Object.keys(meetingDraft).length > 0 || Object.keys(assignmentDrafts).length > 0;

	// Aviso no bloqueante: la persona ya tiene otra parte en esta misma reunión.
	const slots: { key: string; label: string; userId: string | null }[] = [
		{ key: "chairman", label: "Presidente", userId: meeting.chairmanUserId },
		...(skipOpeningPrayer ? [] : [{ key: "openingPrayer", label: "Oración inicial", userId: meeting.openingPrayerUserId }]),
	];
	for (const a of assignments) {
		const label = a.sectionType === "living_custom" ? (a.sectionTitle ?? "Asignación") : (SECTION_LABELS[a.sectionType] ?? a.sectionType);
		slots.push({ key: `${a.id}:main`, label, userId: a.mainAssigneeId });
		slots.push({ key: `${a.id}:assistant`, label: `${label} (ayudante)`, userId: a.assistantAssigneeId });
	}
	opAssignments.forEach((o, i) => slots.push({ key: `op:${i}`, label: o.label, userId: o.userId }));
	function warningFor(key: string, userId: string | null): string | null {
		if (!userId) return null;
		const others = slots.filter((s) => s.key !== key && s.userId === userId).map((s) => s.label);
		return others.length ? `Ya está asignado este día como: ${[...new Set(others)].join(", ")}.` : null;
	}

	const groups: Record<(typeof GROUP_ORDER)[number], Assignment[]> = { treasures: [], ministry: [], living: [] };
	// La oración es una tarea fija que se asigna en "Datos de la reunión", no en un bloque de la guía.
	const prayerRow = assignments.find((a) => a.sectionType === "prayer") ?? null;
	for (const row of assignments) {
		if (row.sectionType === "prayer") continue;
		const group = SECTION_GROUP_BY_TYPE[row.sectionType] ?? "living";
		groups[group].push(row);
	}
	const livingCount = groups.living.length;

	// Cancelada por un evento: solo el evento, sin campos de asignación.
	if (ctx.event?.action === "cancel") {
		return (
			<div className="flex flex-col gap-5">
				<h2 className="font-display text-[22px] font-medium leading-tight text-ink">{formatLongDate(ctx.date ?? meeting.meetingDate)}</h2>
				<CancelledByEvent event={ctx.event} />
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-5">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2 className="font-display text-[22px] font-medium leading-tight text-ink">{formatLongDate(ctx.date ?? meeting.meetingDate)}</h2>
				<div className="flex flex-wrap items-center gap-1">
					{sendMessage && <span className="text-xs text-ink-soft">{sendMessage}</span>}
					<AutoAssignButton module="midweek" meetingId={meetingId} onApply={applyAutoAssign} disabled={dirty} />
					<IconButton label="Ver hojas de asignación" icon={FileText} href={`/meetings/midweek/${meetingId}/notify`} />
					<SendAssignmentsButton endpoint={`/api/midweek/${meetingId}/notify`} onMessage={setSendMessage} />
					<Button onClick={handleSave} disabled={!dirty || saving}>
						<Save size={16} />
						{saving ? "Guardando..." : "Guardar"}
					</Button>
				</div>
			</div>

			{ctx.event?.action === "move" && <MovedByEvent event={ctx.event} date={ctx.date} time={ctx.time} />}
			{ctx.coVisit && <CoVisitBanner visit={ctx.coVisit} which="midweek" />}

			<section>
				<SectionLabel>Datos de la reunión</SectionLabel>
				<Card>
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
						<BrotherSelector
							label="Presidente"
							value={meeting.chairmanUserId}
							options={eligibleByPrivilege[PRIVILEGE_IDS.MIDWEEK_CHAIRMAN] ?? []}
							warning={warningFor("chairman", meeting.chairmanUserId)}
							onChange={(userId) => patchMeeting({ chairmanUserId: userId })}
						/>
						{!skipOpeningPrayer && (
							<BrotherSelector
								label="Oración inicial"
								value={meeting.openingPrayerUserId}
								options={eligibleByPrivilege[PRIVILEGE_IDS.CONGREGATION_PRAYER] ?? []}
								warning={warningFor("openingPrayer", meeting.openingPrayerUserId)}
								onChange={(userId) => patchMeeting({ openingPrayerUserId: userId })}
							/>
						)}
						{prayerRow && (
							<BrotherSelector
								label="Oración final"
								value={prayerRow.mainAssigneeId}
								options={eligibleByPrivilege[PRIVILEGE_IDS.CONGREGATION_PRAYER] ?? []}
								warning={warningFor(`${prayerRow.id}:main`, prayerRow.mainAssigneeId)}
								onChange={(userId) => patchAssignment(prayerRow.id, { mainAssigneeId: userId })}
							/>
						)}
						<Select
							label="Estado"
							value={meeting.status}
							onChange={(e) => patchMeeting({ status: e.target.value as Meeting["status"] })}
						>
							<option value="scheduled">Programada</option>
							<option value="cancelled_assembly">Cancelada (asamblea)</option>
							<option value="cancelled_memorial">Cancelada (conmemoración)</option>
							<option value="adjusted_co_visit">Ajustada (visita SC)</option>
						</Select>
						<label className="flex min-h-12 items-center gap-2 self-end text-sm text-ink">
							<input
								type="checkbox"
								checked={meeting.hasAuxRoom}
								onChange={(e) => patchMeeting({ hasAuxRoom: e.target.checked })}
							/>
							Usar sala auxiliar (S-38 párr. 27)
						</label>
					</div>
				</Card>
			</section>

			{/* Cada canción va en su lugar del programa: inicial antes de Tesoros, intermedia en Nuestra vida cristiana y final al cierre. */}
			<Card>
				<SongSelect label="Canción" value={meeting.openingSongNumber} onChange={(n) => patchMeeting({ openingSongNumber: n })} />
			</Card>

			{GROUP_ORDER.map((group) => {
				const rows = groups[group];
				// "Seamos mejores maestros" se muestra aunque no tenga partes, porque
				// el botón para agregar una asignación estudiantil vive ahí.
				if (rows.length === 0 && group !== "ministry") return null;
				const style = GROUP_STYLES[group];
				return (
					<section key={group}>
						<SectionBar title={SECTION_GROUP_LABELS[group]} icon={style.icon} bar={style.bar} className="mb-2 rounded-[14px]" />
						{group === "living" && (
							<div className="mb-2">
								<SongSelect label="Canción" value={meeting.middleSongNumber} onChange={(n) => patchMeeting({ middleSongNumber: n })} />
							</div>
						)}
						<List>
							{rows.map((row) => {
								// Estudio bíblico de la congregación: una sola fila con Conductor y Lector.
								if (row.sectionType === "cbs") {
									const cbsRows = rows.filter((r) => r.sectionType === "cbs");
									if (cbsRows[0].id !== row.id) return null;
									// Semana de la visita: en su lugar va el discurso de servicio del superintendente.
									if (ctx.coVisit) {
										const t = ctx.coVisit.midweekTalk;
										return (
											<div key={row.id} className="flex flex-col gap-1 px-4 py-4">
												<p className="text-base font-semibold text-ink">
													Discurso de servicio
													<span className="ml-1.5 text-[13px] font-normal text-ink-soft">(30 mins.)</span>
												</p>
												<p className="text-sm text-ink">
													{t.title || "(sin título)"} · {ctx.coVisit.overseerName}
													{t.song ? ` · Canción ${t.song}` : ""}
												</p>
											</div>
										);
									}
									const conductor = cbsRows.find((r) => r.sectionTitle === "Conductor") ?? cbsRows[0];
									const reader = cbsRows.find((r) => r.sectionTitle === "Lector") ?? cbsRows[1];
									const cbsParts = [{ part: conductor, label: "Conductor" }, ...(reader ? [{ part: reader, label: "Lector" }] : [])];
									return (
										<div key={row.id} className="flex flex-col gap-3 px-4 py-4">
											<p className="text-base font-semibold text-ink">
												{conductor.partNumber ? `${conductor.partNumber}. ` : ""}
												{SECTION_LABELS.cbs}
												{conductor.durationMinutes ? (
													<span className="ml-1.5 text-[13px] font-normal text-ink-soft">({conductor.durationMinutes} mins.)</span>
												) : null}
											</p>
											<div className="grid grid-cols-1 gap-3 md:grid-cols-2">
												{cbsParts.map(({ part, label }) => (
													<BrotherSelector
														key={part.id}
														label={label}
														value={part.mainAssigneeId}
														options={part.privilegeId ? (eligibleByPrivilege[part.privilegeId] ?? []) : []}
														warning={warningFor(`${part.id}:main`, part.mainAssigneeId)}
														onChange={(userId) => patchAssignment(part.id, { mainAssigneeId: userId })}
													/>
												))}
											</div>
											{cbsParts.map(({ part }) =>
												rowError[part.id] ? (
													<p key={part.id} className="text-xs text-red-600">
														{rowError[part.id]}
													</p>
												) : null,
											)}
										</div>
									);
								}

								const isStudentPart = row.sectionType === "student_assignment";
								const isRemovable = REMOVABLE_SECTION_TYPES.includes(row.sectionType);
								const rule = isStudentPart ? getStudentPartRule(row.sectionTitle, row.description) : null;
								const baseOptions = row.privilegeId ? (eligibleByPrivilege[row.privilegeId] ?? []) : [];
								const options = rule?.requiresMale ? baseOptions.filter((o) => o.gender === "male") : baseOptions;
								const showTitleSelect = isStudentPart && (!row.sectionTitle || editingTitleId === row.id);

								return (
									<div key={row.id} className="flex flex-col gap-3 px-4 py-4">
										<div className="flex items-start justify-between gap-2">
											<p className="min-w-0 text-base font-semibold text-ink">
												{row.partNumber ? `${row.partNumber}. ` : ""}
												{headerLabel(row)}
												{!titleIsHeader(row) && row.sectionTitle && (
													<span className="ml-1.5 text-[13px] font-normal text-ink-soft">— {row.sectionTitle}</span>
												)}
												{row.durationMinutes ? (
													<span className="ml-1.5 text-[13px] font-normal text-ink-soft">({row.durationMinutes} mins.)</span>
												) : null}
												{isStudentPart && row.sectionTitle && !showTitleSelect && (
													<button
														type="button"
														onClick={() => setEditingTitleId(row.id)}
														className="ml-2 text-[13px] font-medium text-accent hover:underline"
													>
														Cambiar
													</button>
												)}
											</p>
											{isRemovable && (
												<div className="-my-2 -mr-2">
													<IconButton label="Quitar asignación" icon={Trash2} tone="danger" onClick={() => removeAssignment(row.id)} />
												</div>
											)}
										</div>

										{row.description && (
											<div className="text-sm text-ink-soft">
												{row.description.split("\n\n").map((paragraph, i) => (
													<p key={i} className={i > 0 ? "mt-1.5" : undefined}>
														{paragraph}
													</p>
												))}
											</div>
										)}

										{showTitleSelect && (
											<Select
												label="Tipo de asignación"
												value={row.sectionTitle ?? ""}
												onChange={(e) => patchAssignment(row.id, { sectionTitle: e.target.value || null })}
											>
												<option value="">Selecciona el tipo de asignación</option>
												{STUDENT_PART_TITLES.map((title) => (
													<option key={title} value={title}>
														{title}
													</option>
												))}
											</Select>
										)}

										<div className="grid grid-cols-1 gap-3 md:grid-cols-2">
											<BrotherSelector
												label="Asignado"
												value={row.mainAssigneeId}
												options={options}
												warning={warningFor(`${row.id}:main`, row.mainAssigneeId)}
												onChange={(userId) => patchAssignment(row.id, { mainAssigneeId: userId })}
											/>
											{isStudentPart && rule?.hasHelper && (
												<BrotherSelector
													label="Ayudante"
													value={row.assistantAssigneeId}
													options={options}
													excludeUserId={row.mainAssigneeId}
													warning={warningFor(`${row.id}:assistant`, row.assistantAssigneeId)}
													onChange={(userId) => patchAssignment(row.id, { assistantAssigneeId: userId })}
												/>
											)}
											{/* La sala auxiliar solo aplica a la lectura de la Biblia y a las partes de estudiante. */}
											{meeting.hasAuxRoom && (isStudentPart || row.sectionType === "bible_reading") && (
												<Select
													label="Sala"
													value={row.room}
													onChange={(e) => patchAssignment(row.id, { room: e.target.value })}
												>
													<option value="main">Principal</option>
													<option value="auxiliary">Auxiliar</option>
												</Select>
											)}
										</div>
										{rowError[row.id] && <p className="text-xs text-red-600">{rowError[row.id]}</p>}
									</div>
								);
							})}
							{group === "ministry" && (
								<button
									type="button"
									onClick={addStudentPart}
									className={`flex min-h-12 w-full items-center gap-2 px-4 text-sm font-semibold hover:opacity-80 ${style.text} ${style.soft}`}
								>
									<Plus size={16} />
									Agregar asignación estudiantil
								</button>
							)}
							{group === "living" && (
								<button
									type="button"
									onClick={() => setCustomModalOpen(true)}
									className={`flex min-h-12 w-full items-center gap-2 px-4 text-sm font-semibold hover:opacity-80 ${style.text} ${style.soft}`}
								>
									<Plus size={16} />
									Agregar asignación personalizada
								</button>
							)}
						</List>
					</section>
				);
			})}

			<Card>
				{ctx.coVisit?.midweekTalk.song ? (
					// Semana de la visita: la canción final es la que eligió el superintendente (se cambia en «Visita del SC»).
					<p className="px-1 py-2 text-sm text-ink">
						Canción {ctx.coVisit.midweekTalk.song} <span className="text-ink-soft">· del superintendente de circuito</span>
					</p>
				) : (
					<SongSelect label="Canción" value={meeting.closingSongNumber} onChange={(n) => patchMeeting({ closingSongNumber: n })} />
				)}
			</Card>

			<Modal open={customModalOpen} onClose={() => setCustomModalOpen(false)} title="Asignación personalizada">
				<div className="flex flex-col gap-3">
					<Input
						label="Título de la asignación"
						value={customTitle}
						onChange={(e) => setCustomTitle(e.target.value)}
						required
					/>
					<label className="flex flex-col gap-1 text-sm">
						<span className="font-medium text-ink">Instrucciones (opcional)</span>
						<textarea
							value={customDescription}
							onChange={(e) => setCustomDescription(e.target.value)}
							rows={3}
							className="rounded-2xl border border-border bg-surface px-4 py-3 text-base text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent sm:text-sm"
						/>
					</label>
					<Select label="Posición dentro de Nuestra vida cristiana" value={customPosition} onChange={(e) => setCustomPosition(e.target.value)}>
						<option value="">Al final</option>
						{Array.from({ length: livingCount + 1 }, (_, i) => i + 1).map((pos) => (
							<option key={pos} value={pos}>
								{pos}ª
							</option>
						))}
					</Select>
					<Button onClick={addCustomLivingPart} disabled={!customTitle} className="mt-2">
						Agregar
					</Button>
				</div>
			</Modal>
		</div>
	);
}
