// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Parkis Utama

import type { DependencyType } from "@jaeungkim/gantt-chart";
import type { IncompleteReason } from "../../core/gantt/criticalPath";
import type {
	ScheduleEditError,
	ScheduleField,
	SchedulePrompt,
} from "../../core/gantt/scheduleEvidence";
import type { HealthState, ScheduleHealth } from "../../core/gantt/scheduleHealth";
import type { ReportCode, ReportLine } from "../../core/gantt/scheduleTracking";
import type { ShiftBlock } from "../../core/gantt/shiftPlan";
import type { MissingReason } from "../../core/gantt/taskFacts";
import type { ShiftConfirmText } from "./shiftConfirm";

type TextPair = readonly [en: string, idText: string];
type Language = "en" | "id";
type LinkError = "create-disabled" | "delete-disabled" | "view-stale" | "no-existing";
type LinkDisabledReason = "unmapped" | "calculated" | "shared" | "not-present";

export type ScheduleLabel =
	| "scheduleTracking"
	| "linkAdd"
	| "linkRemove"
	| "linkCancel"
	| "baseline"
	| "currentPlan"
	| "plan"
	| "actual"
	| "forecast"
	| "finishDelta"
	| "dependsOn"
	| "schedule"
	| "start"
	| "finish"
	| "actualStart"
	| "actualFinish"
	| "forecastFinish"
	| "duration"
	| "progress"
	| "locked"
	| "health"
	| "vsBaseline"
	| "startVariance"
	| "finishVariance"
	| "forecastVariance"
	| "statusDate"
	| "performance"
	| "dependencies"
	| "otherProperties"
	| "blocks"
	| "removeDependency"
	| "waiting"
	| "close"
	| "openNote"
	| "localTime"
	| "milestoneNoShift"
	| "criticalHeading"
	| "criticalPath";

export type ScheduleEditReason =
	| "read-only"
	| "toggle-off"
	| "status-date"
	| "unmapped"
	| "conflict"
	| "no-grant";

export interface ScheduleText {
	locale: "en-GB" | "id-ID";
	linkMeaning(type: DependencyType): string;
	linkOnlyMapped(type: DependencyType): string;
	linkError(reason: LinkError): string;
	linkDisabledReason(reason: LinkDisabledReason): string;
	health(health: ScheduleHealth): string;
	labels: Readonly<Record<ScheduleLabel, string>>;
	prompts: Readonly<Record<SchedulePrompt, string>>;
	conflicts(count: number): string;
	dependencyConflict(count: number): string;
	dependencyWaiting(count: number): string;
	dependencyViolation(type: DependencyType, shortfall: number): string;
	dependencyMissing(reason: MissingReason): string;
	dependencySatisfied: string;
	criticalFloat(date: string): string;
	criticalReserve(name: string): string;
	criticalPushed(milliseconds: number): string;
	criticalReason(reason: IncompleteReason, name: (id: string) => string): string;
	criticalOutOfSequence(type: DependencyType, predecessor: string, successor: string): string;
	criticalOutdated(names: readonly string[]): string;
	durationHelp(dateOnly: boolean): string;
	line(line: ReportLine): string;
	variance(value: number, unit: "day" | "minute", signed?: boolean): string;
	editError(error: ScheduleEditError): string;
	scheduleField(field: ScheduleField): string;
	invalidStoredDate: string;
	editReason(reason: ScheduleEditReason): string;
	shift: ShiftConfirmText & {
		blocked(reason: ShiftBlock, shortfall: number): string;
		incomplete: string;
		reserve(name: string, before: number | undefined, after: number | undefined): string;
		newlyCritical(names: readonly string[]): string;
	};
}

const HEALTH: Readonly<Record<HealthState, string>> = {
	unknown: "Schedule unavailable",
	deadline: "Deadline milestone",
	"no-baseline": "No baseline finish",
	delayed: "Late finish",
	recovered: "Late start, finish on or before baseline",
	ahead: "Early finish",
	"on-schedule": "On-time finish",
	"at-risk": "Late start",
	"in-progress": "Start recorded",
	awaiting: "Actual dates unconfirmed",
	upcoming: "Upcoming",
};

const MISSING: Record<Language, Readonly<Record<MissingReason, string>>> = {
	en: {
		hidden: "outside this view",
		unscheduled: "no planned start",
		unresolved: "unresolved link",
	},
	id: {
		hidden: "di luar tampilan ini",
		unscheduled: "belum dijadwalkan",
		unresolved: "tautan tidak ditemukan",
	},
};

/** Why a network has no critical path figures. */
const INCOMPLETE: Record<Language, Readonly<Record<IncompleteReason["kind"], string>>> = {
	en: {
		cycle: "Incomplete · cycle",
		"phase-link": "Incomplete · phase link cannot be measured",
		missing: "Incomplete · missing predecessor",
		"undated-successor": "Incomplete · successor without dates",
		"undated-child": "Incomplete · phase task without dates",
		"unreadable-date": "Incomplete · unreadable date",
	},
	id: {
		cycle: "Tidak lengkap · hubungan melingkar",
		"phase-link": "Tidak lengkap · hubungan fase tidak bisa diukur",
		missing: "Tidak lengkap · pendahulu tidak tersedia",
		"undated-successor": "Tidak lengkap · penerus tanpa tanggal",
		"undated-child": "Tidak lengkap · pekerjaan fase tanpa tanggal",
		"unreadable-date": "Tidak lengkap · tanggal tidak terbaca",
	},
};

/** Why a successor stays where it is during a shift. */
const SHIFT_BLOCKS: Record<ShiftBlock, TextPair> = {
	"no-start": ["No start date", "Tanpa tanggal mulai"],
	"no-finish": ["No finish date", "Tanpa tanggal selesai"],
	calculated: ["Calculated date", "Tanggal hasil perhitungan"],
	phase: ["Phase dates follow their tasks", "Tanggal fase mengikuti pekerjaannya"],
	deadline: ["Fixed deadline", "Tenggat tetap"],
	finished: ["Finished", "Sudah selesai"],
	cycle: ["Circular dependency", "Hubungan melingkar"],
};

/** Finishes are exclusive, so one at midnight belongs to the day before. */
export function formatBoundary(
	instant: number,
	boundary: "start" | "end",
	locale: ScheduleText["locale"],
): string {
	const day = 86_400_000;
	const wholeDay = instant % day === 0;
	return new Intl.DateTimeFormat(locale, {
		day: "numeric",
		month: "short",
		...(wholeDay ? {} : { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
		timeZone: "UTC",
	}).format(wholeDay && boundary === "end" ? instant - day : instant);
}

export function formatShift(milliseconds: number, indonesian: boolean): string {
	if (milliseconds < 0) return `−${formatShift(-milliseconds, indonesian)}`;
	const day = 86_400_000;
	const hour = 3_600_000;
	const minute = 60_000;
	if (milliseconds % day === 0) {
		const count = milliseconds / day;
		return indonesian ? `${count} hari` : `${count} day${count === 1 ? "" : "s"}`;
	}
	if (milliseconds % hour === 0) {
		const count = milliseconds / hour;
		return indonesian ? `${count} jam` : `${count} h`;
	}
	const hours = Math.floor(milliseconds / hour);
	const minutes = Math.round((milliseconds % hour) / minute);
	if (hours === 0) return indonesian ? `${minutes} mnt` : `${minutes} min`;
	return indonesian ? `${hours} jam ${minutes} mnt` : `${hours} h ${minutes} min`;
}

function performanceLabel(health: ScheduleHealth): string {
	if (health.state === "delayed" && health.finishVariance === undefined)
		return "Baseline finish passed, finish unconfirmed";
	if (health.state === "at-risk" && health.forecastVariance !== undefined)
		return "Forecast finish after baseline";
	return HEALTH[health.state];
}

const LABELS: Record<Language, Readonly<Record<ScheduleLabel, string>>> = {
	en: {
		linkAdd: "Add relation",
		linkRemove: "Remove relation",
		linkCancel: "Cancel",
		scheduleTracking: "Schedule tracking",
		baseline: "Baseline",
		currentPlan: "Current plan",
		plan: "Plan",
		actual: "Actual",
		forecast: "Forecast",
		finishDelta: "Finish Δ vs",
		dependsOn: "Depends on",
		schedule: "Schedule",
		start: "Start",
		finish: "Finish",
		actualStart: "Actual start",
		actualFinish: "Actual finish",
		forecastFinish: "Forecast finish",
		duration: "Duration",
		progress: "Progress",
		locked: "locked",
		health: "Schedule health",
		vsBaseline: "vs baseline",
		startVariance: "start",
		finishVariance: "finish",
		forecastVariance: "forecast",
		statusDate: "Status date",
		performance: "Schedule performance",
		dependencies: "Dependencies",
		otherProperties: "Other properties",
		blocks: "Blocks",
		removeDependency: "Remove dependency",
		waiting: "waiting",
		close: "Close details",
		openNote: "Open note",
		localTime: "Local time",
		milestoneNoShift: "Successors will not shift when this finish changes.",
		criticalHeading: "Critical",
		criticalPath: "Critical path (in this view)",
	},
	id: {
		linkAdd: "Tambah hubungan",
		linkRemove: "Hapus hubungan",
		linkCancel: "Batal",
		scheduleTracking: "Pelacakan jadwal",
		baseline: "Baseline",
		currentPlan: "Rencana saat ini",
		plan: "Rencana",
		actual: "Aktual",
		forecast: "Prakiraan",
		finishDelta: "Δ selesai vs",
		dependsOn: "Bergantung pada",
		schedule: "Jadwal",
		start: "Mulai",
		finish: "Selesai",
		actualStart: "Mulai aktual",
		actualFinish: "Selesai aktual",
		forecastFinish: "Prakiraan selesai",
		duration: "Durasi",
		progress: "Progres",
		locked: "terkunci",
		health: "Kesehatan jadwal",
		vsBaseline: "dibanding baseline",
		startVariance: "mulai",
		finishVariance: "selesai",
		forecastVariance: "prakiraan",
		statusDate: "Tanggal status",
		performance: "Schedule performance",
		dependencies: "Dependensi",
		otherProperties: "Properti lainnya",
		blocks: "Memblokir",
		removeDependency: "Hapus dependensi",
		waiting: "menunggu",
		close: "Tutup detail",
		openNote: "Buka catatan",
		localTime: "Waktu lokal",
		milestoneNoShift: "Penerus tidak akan bergeser saat tanggal selesai ini diubah.",
		criticalHeading: "Kritis",
		criticalPath: "Jalur kritis (di tampilan ini)",
	},
};

const PROMPTS: Record<Language, Readonly<Record<SchedulePrompt, string>>> = {
	en: {
		"no-actual-start": "No actual start",
		"no-actual-finish": "No actual finish",
		"progress-below-100": "Progress is below 100%",
		"confirm-finish": "Confirm the actual finish",
		"no-forecast": "No forecast finish",
		"stale-forecast": "Forecast is out of date",
	},
	id: {
		"no-actual-start": "Belum ada mulai aktual",
		"no-actual-finish": "Belum ada selesai aktual",
		"progress-below-100": "Progres di bawah 100%",
		"confirm-finish": "Konfirmasi selesai aktual",
		"no-forecast": "Tidak ada prakiraan selesai",
		"stale-forecast": "Prakiraan sudah kedaluwarsa",
	},
};

const EDIT_REASONS: Record<ScheduleEditReason, TextPair> = {
	"read-only": ["This view is read-only.", "Tampilan ini hanya-baca."],
	"toggle-off": [
		"Turn on Edit actual and forecast dates to edit this field.",
		"Aktifkan Edit tanggal aktual dan prakiraan untuk mengedit kolom ini.",
	],
	"status-date": [
		"Clear Status date to edit this field.",
		"Hapus Tanggal status untuk mengedit kolom ini.",
	],
	unmapped: [
		"Map this field to a writable note property.",
		"Petakan kolom ini ke properti catatan yang dapat ditulis.",
	],
	conflict: [
		"This property is shared with another mapped field.",
		"Properti ini dipakai bersama kolom lain yang dipetakan.",
	],
	"no-grant": ["Date write access is unavailable.", "Akses tulis tanggal tidak tersedia."],
};

const LINK_ERRORS: Record<LinkError, TextPair> = {
	"create-disabled": [
		"Could not add relation: this view does not allow drawing links.",
		"Tidak dapat menambah hubungan: tampilan ini tidak mengizinkan pembuatan hubungan.",
	],
	"delete-disabled": [
		"Could not remove relation: this view does not allow removing links.",
		"Tidak dapat menghapus hubungan: tampilan ini tidak mengizinkan penghapusan hubungan.",
	],
	"view-stale": [
		"Could not change relation: the view is still updating. Try again.",
		"Tidak dapat mengubah hubungan: tampilan masih diperbarui. Coba lagi.",
	],
	"no-existing": [
		"Could not remove relation: these notes are no longer linked.",
		"Tidak dapat menghapus hubungan: kedua catatan sudah tidak terhubung.",
	],
};

const LINK_DISABLED: Record<LinkDisabledReason, TextPair> = {
	unmapped: [
		"No property is mapped for this type in the view options.",
		"Belum ada properti untuk jenis ini di setelan tampilan.",
	],
	calculated: ["This property cannot be written.", "Properti ini tidak dapat ditulis."],
	shared: [
		"Another relation type uses the same property.",
		"Jenis hubungan lain memakai properti yang sama.",
	],
	"not-present": [
		"These notes have no relation of this type.",
		"Kedua catatan tidak punya hubungan jenis ini.",
	],
};

const LINK_MEANINGS: Record<DependencyType, TextPair> = {
	FS: ["starts after the predecessor finishes", "mulai setelah pendahulu selesai"],
	SS: ["starts after the predecessor starts", "mulai setelah pendahulu mulai"],
	FF: ["finishes after the predecessor finishes", "selesai setelah pendahulu selesai"],
	SF: ["finishes after the predecessor starts", "selesai setelah pendahulu mulai"],
};

const DATE_LABELS = {
	"baseline-start": ["Baseline start", "Mulai baseline"],
	"baseline-start-malformed": ["Baseline start", "Mulai baseline"],
	"baseline-end": ["Baseline end", "Selesai baseline"],
	"baseline-end-malformed": ["Baseline end", "Selesai baseline"],
	"planned-start": ["Planned start", "Mulai rencana"],
	"planned-start-malformed": ["Planned start", "Mulai rencana"],
	"planned-end": ["Planned end", "Selesai rencana"],
	"planned-end-malformed": ["Planned end", "Selesai rencana"],
	"status-date": ["Status date", "Tanggal status"],
	"status-date-malformed": ["Status date", "Tanggal status"],
	"actual-start": ["Actual start", "Mulai aktual"],
	"actual-start-malformed": ["Actual start", "Mulai aktual"],
	"actual-end": ["Actual end", "Selesai aktual"],
	"actual-end-malformed": ["Actual end", "Selesai aktual"],
	"forecast-end": ["Forecast end", "Prakiraan selesai"],
	"forecast-end-malformed": ["Forecast end", "Prakiraan selesai"],
} satisfies Partial<Record<ReportCode, TextPair>>;

const PERIOD_TEXT = {
	"baseline-duration-mixed": [
		"Baseline duration — mixed precision",
		"Durasi baseline — presisi campur",
	],
	"plan-duration-mixed": [
		"Current plan duration — mixed precision",
		"Durasi rencana saat ini — presisi campur",
	],
	"actual-duration-mixed": ["Actual duration — mixed precision", "Durasi aktual — presisi campur"],
	"baseline-range-reversed": ["Baseline — reversed range", "Baseline — rentang terbalik"],
	"plan-range-reversed": ["Current plan — reversed range", "Rencana saat ini — rentang terbalik"],
	"actual-range-reversed": ["Actual — reversed range", "Aktual — rentang terbalik"],
} satisfies Partial<Record<ReportCode, TextPair>>;

type VarianceKind =
	| "start-variance"
	| "finish-variance"
	| "forecast-variance"
	| "plan-drift-start"
	| "plan-drift-finish";

const VARIANCE_KINDS: readonly VarianceKind[] = [
	"start-variance",
	"finish-variance",
	"forecast-variance",
	"plan-drift-start",
	"plan-drift-finish",
];

const VARIANCE_LABELS: Record<VarianceKind, TextPair> = {
	"start-variance": ["Start variance", "Selisih mulai"],
	"finish-variance": ["Finish variance", "Selisih selesai"],
	"forecast-variance": ["Forecast variance", "Selisih prakiraan"],
	"plan-drift-start": ["Plan drift from baseline start", "Pergeseran rencana dari mulai baseline"],
	"plan-drift-finish": [
		"Plan drift from baseline finish",
		"Pergeseran rencana dari selesai baseline",
	],
};

/** Every code without its own rendering below, so a new code without wording fails to compile. */
type StaticCode = Exclude<
	ReportCode,
	| keyof typeof DATE_LABELS
	| `${VarianceKind}${"" | "-missing-reference" | "-unavailable-endpoint" | "-mixed-precision"}`
	| "completion"
	| "duration"
	| "actual-duration"
	| "elapsed-duration"
	| "duration-variance"
	| "overdue"
	| "progress"
>;

const STATIC_TEXT: Readonly<Record<StaticCode, TextPair>> = {
	...PERIOD_TEXT,
	"finish-early": ["Early finish", "Selesai lebih awal"],
	"finish-on-time": ["On-time finish", "Selesai tepat waktu"],
	"finish-late": ["Late finish", "Selesai terlambat"],
	"contract-milestone": ["Contract milestone", "Batas kontrak"],
	"start-unknown": ["Start unknown", "Mulai belum diketahui"],
	"finish-state-mixed-precision": [
		"Finish state — mixed precision with status date",
		"Status selesai — presisi campur dengan tanggal status",
	],
	"start-state-mixed-precision": [
		"Start state — mixed precision with status date",
		"Status mulai — presisi campur dengan tanggal status",
	],
	"deadline-passed": [
		"Deadline passed · actuals unconfirmed",
		"Tenggat lewat · aktual belum dikonfirmasi",
	],
	"due-today": ["Due today", "Jatuh tempo hari ini"],
	"due-now": ["Due now", "Jatuh tempo sekarang"],
	"in-progress": ["In progress", "Sedang berjalan"],
	upcoming: ["Upcoming", "Akan datang"],
	"actuals-missing": ["Actuals missing", "Aktual belum diisi"],
	"due-to-start": ["Due to start", "Jadwal mulai tiba"],
	"start-missing-reference": [
		"Start — missing or invalid reference",
		"Mulai — referensi hilang atau tidak valid",
	],
	"finish-missing-reference": [
		"Finish — missing or invalid reference",
		"Selesai — referensi hilang atau tidak valid",
	],
	"schedule-unavailable": ["Schedule state unavailable", "Status jadwal tidak tersedia"],
	"missing-status-date": ["Missing status date", "Tanggal status tidak ada"],
	"forecast-stale": ["Forecast is stale", "Prakiraan kedaluwarsa"],
	"progress-100-without-finish": [
		"Progress is 100% without a recorded finish",
		"Progres 100% tanpa selesai tercatat",
	],
	"progress-below-100-with-finish": [
		"Progress is below 100% with a recorded finish",
		"Progres di bawah 100% dengan selesai tercatat",
	],
	"plan-equals-baseline": ["Plan = baseline", "Rencana = baseline"],
};

export function scheduleText(indonesian: boolean): ScheduleText {
	const locale = indonesian ? "id-ID" : "en-GB";
	const language = indonesian ? "id" : "en";
	const pick = ([en, idText]: TextPair) => (indonesian ? idText : en);
	const variance = (value: number, unit: "day" | "minute", signed = true) => {
		const sign = value < 0 ? "−" : value > 0 && signed ? "+" : "";
		const magnitude = Math.abs(value);
		if (unit === "minute") return `${sign}${magnitude} min`;
		return indonesian ? `${sign}${magnitude} hari` : `${sign}${magnitude}d`;
	};
	function line(input: ReportLine): string {
		const code = input.code;
		const dateLabel = (DATE_LABELS as Partial<Record<ReportCode, TextPair>>)[code];
		if (dateLabel) {
			const suffix = code.endsWith("-malformed")
				? pick([" — malformed date", " — tanggal tidak valid"])
				: "";
			return pick(dateLabel) + " " + (input.raw ?? "") + suffix;
		}
		for (const kind of VARIANCE_KINDS) {
			const label = pick(VARIANCE_LABELS[kind]);
			if (code === kind) return `${label} ${variance(input.value ?? 0, input.unit ?? "day")}`;
			if (code === `${kind}-missing-reference`)
				return (
					label + pick([" — missing or invalid reference", " — referensi hilang atau tidak valid"])
				);
			if (code === `${kind}-unavailable-endpoint`)
				return label + pick([" — unavailable endpoint", " — titik akhir tidak tersedia"]);
			if (code === `${kind}-mixed-precision`)
				return label + pick([" — mixed precision", " — presisi campur"]);
		}
		if (code === "completion") {
			const start = input.start ?? "on-time";
			const finish = input.finish ?? "on-time";
			if (start === "on-time" && finish === "on-time") return pick(["On schedule", "Tepat waktu"]);
			const recovered = input.recovered ? pick([" (recovered)", " (terkejar)"]) : "";
			if (indonesian) {
				const starts = { early: "Lebih awal", "on-time": "Tepat waktu", late: "Terlambat" };
				const finishes = { early: "lebih awal", "on-time": "tepat waktu", late: "terlambat" };
				return `${starts[start]} mulai, ${finishes[finish]} selesai${recovered}`;
			}
			const starts = { early: "Early", "on-time": "On-time", late: "Late" };
			return `${starts[start]} start, ${finish} finish${recovered}`;
		}
		if (code === "duration" || code === "actual-duration" || code === "elapsed-duration") {
			const label = pick(
				code === "duration"
					? ["Duration", "Durasi"]
					: code === "actual-duration"
						? ["Actual duration", "Durasi aktual"]
						: ["Elapsed duration", "Durasi berjalan"],
			);
			return `${label} ${variance(input.value ?? 0, input.unit ?? "day", false)}`;
		}
		if (code === "duration-variance")
			return `${pick(["Duration variance", "Selisih durasi"])} ${variance(
				input.value ?? 0,
				input.unit ?? "day",
			)}`;
		if (code === "overdue")
			return `${pick(["Overdue by", "Terlambat"])} ${variance(
				input.value ?? 0,
				input.unit ?? "day",
				false,
			)}`;
		if (code === "progress") return `${pick(["Progress", "Progres"])} ${input.value ?? 0}%`;
		return pick(STATIC_TEXT[code as StaticCode]);
	}
	return {
		locale,
		linkMeaning: (type) => pick(LINK_MEANINGS[type]),
		linkOnlyMapped: (type) =>
			pick([
				`This view maps only ${type} relations.`,
				`Tampilan ini hanya memetakan hubungan ${type}.`,
			]),
		linkError: (reason) => pick(LINK_ERRORS[reason]),
		linkDisabledReason: (reason) => pick(LINK_DISABLED[reason]),
		health: performanceLabel,
		labels: LABELS[language],
		prompts: PROMPTS[language],
		conflicts: (count) =>
			indonesian ? `${count} konflik` : `${count} conflict${count === 1 ? "" : "s"}`,
		dependencyConflict: (count) =>
			indonesian
				? `Mulai sebelum ${count} pendahulu selesai.`
				: `Starts before ${count} predecessor${count === 1 ? " finishes" : "s finish"}.`,
		dependencyWaiting: (count) =>
			indonesian
				? `Menunggu ${count} pendahulu yang belum selesai.`
				: `Waiting on ${count} unfinished predecessor${count === 1 ? "" : "s"}.`,
		dependencyViolation: (type, shortfall) => {
			const action = type === "FS" || type === "SS" ? "start" : "finish";
			const localizedAction = indonesian
				? action === "start"
					? "Mulai"
					: "Selesai"
				: action === "start"
					? "Starts"
					: "Finishes";
			const shift = formatShift(shortfall, indonesian);
			return indonesian
				? `${localizedAction} ${shift} terlalu awal`
				: `${localizedAction} ${shift} too early`;
		},
		dependencyMissing: (reason) =>
			`${indonesian ? "Tidak diperiksa" : "Not checked"} · ${MISSING[language][reason]}`,
		dependencySatisfied: indonesian ? "Terpenuhi" : "Satisfied",
		criticalFloat: (date) => (indonesian ? `Kelonggaran ke ${date}` : `Float to ${date}`),
		criticalReserve: (name) => (indonesian ? `Cadangan ke ${name}` : `Reserve to ${name}`),
		criticalPushed: (milliseconds) =>
			indonesian
				? `Didorong ${formatShift(milliseconds, true)} oleh pekerjaan sebelumnya`
				: `Pushed ${formatShift(milliseconds, false)} by earlier work`,
		criticalReason: (reason, name) => {
			const title = INCOMPLETE[language][reason.kind];
			switch (reason.kind) {
				case "cycle":
					return `${title}: ${reason.taskIds.map(name).join(", ")}`;
				case "phase-link":
					return `${title}: ${reason.type} ${name(reason.predecessorId)} → ${name(reason.taskId)}`;
				case "missing":
					return `${title}: ${name(reason.target)} · ${MISSING[language][reason.reason]}`;
				case "unreadable-date":
					return `${title}: ${name(reason.taskId)}`;
				default:
					return `${title}: ${name(reason.target)}`;
			}
		},
		criticalOutOfSequence: (type, predecessor, successor) =>
			`${indonesian ? "Di luar urutan" : "Out of sequence"}: ${type} ${predecessor} → ${successor}`,
		criticalOutdated: (names) =>
			`${indonesian ? "Beberapa tanggal telah lewat" : "Some dates have passed"}: ${names.join(", ")}`,
		durationHelp: (dateOnly) =>
			indonesian
				? dateOnly
					? "Gunakan hari penuh, misalnya 2d."
					: "Gunakan menit, jam, atau hari, misalnya 90m, 2h, atau 1d."
				: dateOnly
					? "Use whole days, for example 2d."
					: "Use minutes, hours, or days, for example 90m, 2h, or 1d.",
		line,
		variance,
		scheduleField: (field) =>
			field === "actualStart"
				? LABELS[language].actualStart
				: field === "actualEnd"
					? LABELS[language].actualFinish
					: LABELS[language].forecastFinish,
		editError: (error) =>
			pick(
				error === "invalid"
					? ["Enter a valid date.", "Masukkan tanggal yang valid."]
					: error === "future"
						? ["Actual dates cannot be in the future.", "Tanggal aktual tidak boleh di masa depan."]
						: [
								"Actual finish must not be before actual start.",
								"Selesai aktual tidak boleh sebelum mulai aktual.",
							],
			),
		invalidStoredDate: pick([
			"This stored value cannot be edited as a floating date.",
			"Nilai tersimpan ini tidak dapat diedit sebagai tanggal lokal.",
		]),
		editReason: (reason) => pick(EDIT_REASONS[reason]),
		shift: {
			reviewTitle: pick(["Review impact", "Tinjau dampak"]),
			confirmTitle: pick(["Confirm", "Konfirmasi"]),
			notMoved: pick(["Not moved", "Tidak digeser"]),
			hiddenNotes: pick([
				"Notes hidden by the filter are not included.",
				"Catatan yang tersembunyi oleh filter tidak disertakan.",
			]),
			cancel: pick(["Cancel", "Batal"]),
			next: pick(["Continue", "Lanjut"]),
			back: pick(["Back", "Kembali"]),
			moveOnly: ({ directCount, rows }) =>
				directCount === 1 && rows[0]
					? pick([`Move only ${rows[0].name}`, `Geser ${rows[0].name} saja`])
					: pick([
							`Move only the edited tasks (${directCount})`,
							`Geser pekerjaan yang diedit saja (${directCount})`,
						]),
			question: (count) =>
				pick([
					`Change planned dates in ${count} ${count === 1 ? "note" : "notes"}?`,
					`Ubah tanggal rencana di ${count} catatan?`,
				]),
			apply: (count) =>
				pick([`Shift ${count} ${count === 1 ? "note" : "notes"}`, `Geser ${count} catatan`]),
			blocked: (reason, shortfall) => {
				const title = pick(SHIFT_BLOCKS[reason]);
				if (reason !== "deadline" || shortfall <= 0) return title;
				const amount = formatShift(shortfall, indonesian);
				return `${title}, ${pick([`${amount} over`, `terlewati ${amount}`])}`;
			},
			incomplete: pick([
				"Critical path impact is unknown: the network is incomplete.",
				"Dampak pada jalur kritis tidak diketahui: datanya tidak lengkap.",
			]),
			reserve: (name, before, after) => {
				const amount = (value: number | undefined) =>
					value === undefined ? "—" : formatShift(value, indonesian);
				return `${pick(["Reserve to", "Cadangan ke"])} ${name}: ${amount(before)} → ${amount(after)}`;
			},
			newlyCritical: (names) =>
				`${pick(["Newly critical", "Menjadi kritis"])}: ${names.join(", ")}`,
		},
	};
}
