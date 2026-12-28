import SwiftUI
import AgyBotCore

struct ScheduledJobsView: View {
    @Bindable var store: AppStore
    @Environment(\.colorScheme) private var colorScheme

    @State private var editorMode: JobEditorMode?
    @State private var selectedJobIdForHistory: String?

    private enum JobEditorMode: Identifiable {
        case create
        case edit(ScheduledJob)

        var id: String {
            switch self {
            case .create: return "create_job"
            case .edit(let job): return "edit_\(job.id)"
            }
        }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if store.currentAPIClient() == nil {
                    VStack(spacing: 12) {
                        Image(systemName: "clock.badge.checkmark")
                            .font(.system(size: 30))
                            .foregroundStyle(.secondary)
                        Text(store.t(.modelsOfflineHint))
                            .font(.system(size: 12.5))
                            .foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 48)
                } else {
                    headerCard
                    if !store.scheduledJobApprovals.isEmpty {
                        approvalsCard
                    }
                    jobsListCard
                    runHistoryCard
                }
            }
            .padding(.vertical, 4)
            .padding(.horizontal, 2)
        }
        .task(id: store.activeProfileId) {
            await store.refreshScheduledJobs()
        }
        .sheet(item: $editorMode) { mode in
            ScheduledJobEditorSheet(
                store: store,
                existing: {
                    if case .edit(let j) = mode { return j }
                    return nil
                }()
            )
        }
    }

    private var headerCard: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(store.t(.jobsTitle))
                    .font(.system(size: 14, weight: .semibold))
                Text(store.t(.jobsSubtitle))
                    .font(.system(size: 11.5))
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer()
            Button {
                Task { await store.refreshScheduledJobs() }
            } label: {
                Image(systemName: "arrow.clockwise")
                    .font(.system(size: 12, weight: .medium))
            }
            .buttonStyle(.bordered)
            .controlSize(.small)

            Button {
                editorMode = .create
            } label: {
                Label(store.t(.jobsNewBtn), systemImage: "plus")
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.small)
        }
        .padding(14)
        .background(cardBackground)
        .overlay(cardBorder)
    }

    private var approvalsCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 6) {
                Image(systemName: "exclamationmark.shield.fill")
                    .foregroundStyle(.orange)
                Text("\(store.t(.jobsPendingApprovals)) (\(store.scheduledJobApprovals.count))")
                    .font(.system(size: 13, weight: .semibold))
            }
            ForEach(store.scheduledJobApprovals) { appr in
                HStack(alignment: .center, spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(botName(appr.botId))
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(.secondary)
                        Text(appr.summary)
                            .font(.system(size: 12.5))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    Spacer()
                    Button(store.t(.jobsRejectBtn), role: .destructive) {
                        Task { await store.resolveScheduledJobApproval(id: appr.id, approve: false) }
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)

                    Button(store.t(.jobsApproveBtn)) {
                        Task { await store.resolveScheduledJobApproval(id: appr.id, approve: true) }
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                }
                .padding(10)
                .background(
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(Color.orange.opacity(colorScheme == .dark ? 0.14 : 0.09))
                )
            }
        }
        .padding(14)
        .background(cardBackground)
        .overlay(cardBorder)
    }

    private var jobsListCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            if store.scheduledJobs.isEmpty {
                Text(store.t(.jobsEmptyHint))
                    .font(.system(size: 12.5))
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 24)
            } else {
                ForEach(store.scheduledJobs) { job in
                    jobRow(job)
                }
            }
        }
        .padding(14)
        .background(cardBackground)
        .overlay(cardBorder)
    }

    private func jobRow(_ job: ScheduledJob) -> some View {
        let isRunning = job.lastStatus == "running"
        return VStack(alignment: .leading, spacing: 7) {
            HStack(alignment: .center, spacing: 8) {
                Toggle("", isOn: Binding(
                    get: { job.enabled },
                    set: { newVal in
                        Task {
                            _ = try? await store.updateScheduledJob(
                                id: job.id,
                                patch: ScheduledJobInput(enabled: newVal)
                            )
                        }
                    }
                ))
                .toggleStyle(.switch)
                .controlSize(.small)
                .labelsHidden()

                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(job.title)
                            .font(.system(size: 13, weight: .semibold))
                            .lineLimit(1)
                        Text(botName(job.botId))
                            .font(.system(size: 10.5, weight: .medium))
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 1.5)
                            .background(Capsule().fill(Color.primary.opacity(0.07)))
                        if job.source == "grok_import" {
                            Text(store.t(.jobsSourceGrok))
                                .font(.system(size: 10, weight: .medium))
                                .foregroundStyle(.purple)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 1.5)
                                .background(Capsule().fill(Color.purple.opacity(0.14)))
                        }
                        if !job.lastStatus.isEmpty {
                            statusBadge(job.lastStatus)
                        }
                    }
                    HStack(spacing: 8) {
                        Label("\(job.scheduleKind) · \(job.scheduleExpr)", systemImage: "clock")
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundStyle(.secondary)
                        if job.notifyPolicy == "silent_if_nothing_to_report" {
                            Text("Silent")
                                .font(.system(size: 10))
                                .foregroundStyle(.secondary)
                        }
                        if job.escalateToChief && job.targetThreadId != "chief" {
                            Text("CC Chief")
                                .font(.system(size: 10, weight: .medium))
                                .foregroundStyle(.blue)
                        }
                        if let nextRun = job.nextRunAt, job.enabled {
                            Text("Next: \(shortIso(nextRun))")
                                .font(.system(size: 10.5, design: .monospaced))
                                .foregroundStyle(.tertiary)
                        }
                    }
                }

                Spacer(minLength: 4)

                Button {
                    Task { await store.runScheduledJobNow(id: job.id) }
                } label: {
                    Label(store.t(.jobsRunNowBtn), systemImage: "play.fill")
                        .font(.system(size: 11))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .disabled(isRunning)

                Button {
                    editorMode = .edit(job)
                } label: {
                    Image(systemName: "pencil")
                        .font(.system(size: 11.5))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
                .help(store.t(.jobsEditBtn))

                Button(role: .destructive) {
                    Task { await store.deleteScheduledJob(id: job.id) }
                } label: {
                    Image(systemName: "trash")
                        .font(.system(size: 11.5))
                }
                .buttonStyle(.plain)
                .foregroundStyle(.red)
                .help(store.t(.delete))
            }

            Text(job.prompt)
                .font(.system(size: 11.5))
                .foregroundStyle(.secondary)
                .lineLimit(2)

            if !job.lastError.isEmpty {
                Label(job.lastError, systemImage: "exclamationmark.triangle.fill")
                    .font(.system(size: 11))
                    .foregroundStyle(.red)
                    .lineLimit(2)
            }
        }
        .padding(11)
        .background(
            RoundedRectangle(cornerRadius: 9, style: .continuous)
                .fill(AgyTheme.canvasBackground(colorScheme).opacity(colorScheme == .dark ? 0.45 : 0.72))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 9, style: .continuous)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.7)
        )
    }

    private var runHistoryCard: some View {
        let filteredRuns = selectedJobIdForHistory == nil
            ? store.scheduledJobRuns
            : store.scheduledJobRuns.filter { $0.jobId == selectedJobIdForHistory }

        return VStack(alignment: .leading, spacing: 9) {
            HStack {
                Text(store.t(.jobsHistoryTitle))
                    .font(.system(size: 13, weight: .semibold))
                Spacer()
                if selectedJobIdForHistory != nil {
                    Button(store.t(.close)) { selectedJobIdForHistory = nil }
                        .buttonStyle(.link)
                        .font(.system(size: 11))
                }
            }
            if filteredRuns.isEmpty {
                Text(store.t(.jobsHistoryEmpty))
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .padding(.vertical, 8)
            } else {
                ForEach(filteredRuns.prefix(15)) { run in
                    HStack(alignment: .top, spacing: 8) {
                        statusBadge(run.suppressedSilent ? "suppressed_silent" : run.status)
                        VStack(alignment: .leading, spacing: 2) {
                            HStack(spacing: 6) {
                                Text(jobTitle(run.jobId))
                                    .font(.system(size: 12, weight: .medium))
                                Text("· \(run.triggerType)")
                                    .font(.system(size: 10.5))
                                    .foregroundStyle(.secondary)
                                if run.durationMs > 0 {
                                    Text(String(format: "%.1fs", Double(run.durationMs) / 1000.0))
                                        .font(.system(size: 10.5, design: .monospaced))
                                        .foregroundStyle(.tertiary)
                                }
                            }
                            if !run.outputPreview.isEmpty {
                                Text(run.outputPreview)
                                    .font(.system(size: 11))
                                    .foregroundStyle(.secondary)
                                    .lineLimit(2)
                            } else if !run.error.isEmpty {
                                Text(run.error)
                                    .font(.system(size: 11))
                                    .foregroundStyle(.red)
                                    .lineLimit(2)
                            }
                        }
                        Spacer()
                        Text(shortIso(run.startedAt))
                            .font(.system(size: 10.5, design: .monospaced))
                            .foregroundStyle(.tertiary)
                    }
                    .padding(.vertical, 3)
                }
            }
        }
        .padding(14)
        .background(cardBackground)
        .overlay(cardBorder)
    }

    private func statusBadge(_ status: String) -> some View {
        let (label, color): (String, Color) = {
            switch status {
            case "running": return (store.t(.jobsStatusRunning), .blue)
            case "succeeded": return (store.t(.jobsStatusSucceeded), .green)
            case "suppressed_silent": return (store.t(.jobsStatusSilent), .secondary)
            case "waiting_approval": return (store.t(.jobsStatusWaitingApproval), .orange)
            default: return (store.t(.jobsStatusFailed), .red)
            }
        }()
        return Text(label)
            .font(.system(size: 10, weight: .semibold))
            .foregroundStyle(color)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(Capsule().fill(color.opacity(0.14)))
    }

    private func botName(_ id: String) -> String {
        store.entity(for: id)?.name ?? id
    }

    private func jobTitle(_ id: String) -> String {
        store.scheduledJobs.first(where: { $0.id == id })?.title ?? id
    }

    private func shortIso(_ iso: String) -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = f.date(from: iso) ?? ISO8601DateFormatter().date(from: iso)
        guard let date else { return String(iso.prefix(16)) }
        let out = DateFormatter()
        out.dateFormat = "MM-dd HH:mm"
        return out.string(from: date)
    }

    private var cardBackground: some View {
        RoundedRectangle(cornerRadius: 11, style: .continuous)
            .fill(Color.primary.opacity(colorScheme == .dark ? 0.05 : 0.035))
    }

    private var cardBorder: some View {
        RoundedRectangle(cornerRadius: 11, style: .continuous)
            .strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.7)
    }
}

private struct ScheduledJobEditorSheet: View {
    @Bindable var store: AppStore
    let existing: ScheduledJob?
    @Environment(\.dismiss) private var dismiss

    @State private var title: String
    @State private var botId: String
    @State private var targetThreadId: String
    @State private var prompt: String
    @State private var scheduleKind: String
    @State private var scheduleExpr: String
    @State private var enabled: Bool
    @State private var silentIfNothing: Bool
    @State private var escalateToChief: Bool
    @State private var missedPolicy: String
    @State private var timeoutMinutes: Int
    @State private var errorMsg: String?
    @State private var isSaving = false

    init(store: AppStore, existing: ScheduledJob?) {
        self.store = store
        self.existing = existing
        let activeBotId: String? = {
            guard let selId = store.selectedThreadId,
                  let ent = store.entity(for: selId),
                  ent.kind != .group else { return nil }
            return ent.id
        }()
        let defaultBot = existing?.botId ?? activeBotId ?? store.entities.first(where: { $0.kind != .group })?.id ?? "chief"
        _title = State(initialValue: existing?.title ?? "")
        _botId = State(initialValue: defaultBot)
        _targetThreadId = State(initialValue: existing?.targetThreadId ?? defaultBot)
        _prompt = State(initialValue: existing?.prompt ?? "")
        _scheduleKind = State(initialValue: existing?.scheduleKind ?? "daily")
        _scheduleExpr = State(initialValue: existing?.scheduleExpr ?? "09:00")
        _enabled = State(initialValue: existing?.enabled ?? true)
        _silentIfNothing = State(initialValue: existing?.notifyPolicy == "silent_if_nothing_to_report")
        _escalateToChief = State(initialValue: existing?.escalateToChief ?? false)
        _missedPolicy = State(initialValue: existing?.missedPolicy ?? "skip")
        _timeoutMinutes = State(initialValue: max(1, (existing?.timeoutMs ?? 600_000) / 60_000))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(existing == nil ? store.t(.jobsNewBtn) : store.t(.jobsEditBtn))
                .font(.system(size: 16, weight: .semibold))

            Form {
                TextField(store.t(.jobsFieldTitle), text: $title)

                Picker(store.t(.jobsFieldBot), selection: $botId) {
                    ForEach(store.entities.filter { $0.kind != .group }) { bot in
                        Text(bot.name).tag(bot.id)
                    }
                }
                .onChange(of: botId) { oldVal, newVal in
                    if targetThreadId == oldVal { targetThreadId = newVal }
                }

                Picker(store.t(.jobsFieldTarget), selection: $targetThreadId) {
                    ForEach(store.entities) { ent in
                        Text(ent.kind == .group ? "# \(ent.name)" : ent.name).tag(ent.id)
                    }
                }

                Picker(store.t(.jobsFieldScheduleKind), selection: $scheduleKind) {
                    Text(store.t(.jobsKindDaily)).tag("daily")
                    Text(store.t(.jobsKindWeekly)).tag("weekly")
                    Text(store.t(.jobsKindInterval)).tag("interval")
                    Text(store.t(.jobsKindCron)).tag("cron")
                }

                TextField(store.t(.jobsFieldScheduleExpr), text: $scheduleExpr)
                    .font(.system(size: 12.5, design: .monospaced))

                VStack(alignment: .leading, spacing: 4) {
                    Text(store.t(.jobsFieldPrompt))
                        .font(.system(size: 11.5, weight: .medium))
                        .foregroundStyle(.secondary)
                    TextEditor(text: $prompt)
                        .font(.system(size: 12.5))
                        .frame(height: 96)
                        .overlay(
                            RoundedRectangle(cornerRadius: 6)
                                .strokeBorder(Color.primary.opacity(0.14), lineWidth: 0.7)
                        )
                }

                Toggle(store.t(.jobsSilentToggle), isOn: $silentIfNothing)
                if targetThreadId != "chief" {
                    Toggle(store.t(.jobsEscalateToggle), isOn: $escalateToChief)
                }

                Picker(store.t(.jobsMissedPolicyLabel), selection: $missedPolicy) {
                    Text(store.t(.jobsMissedSkip)).tag("skip")
                    Text(store.t(.jobsMissedCoalesce)).tag("coalesce_one")
                }

                Stepper("\(store.t(.jobsTimeoutMinutes)): \(timeoutMinutes)", value: $timeoutMinutes, in: 1...60)
            }
            .formStyle(.grouped)

            if let errorMsg {
                Text(errorMsg)
                    .font(.system(size: 11.5))
                    .foregroundStyle(.red)
            }

            HStack {
                Spacer()
                Button(store.t(.cancel)) { dismiss() }
                Button(store.t(.save)) {
                    Task { await save() }
                }
                .buttonStyle(.borderedProminent)
                .disabled(title.trimmingCharacters(in: .whitespaces).isEmpty || prompt.trimmingCharacters(in: .whitespaces).isEmpty || isSaving)
            }
        }
        .padding(18)
        .frame(width: 500, height: 540)
    }

    private func save() async {
        isSaving = true
        errorMsg = nil
        defer { isSaving = false }
        let input = ScheduledJobInput(
            botId: botId,
            targetThreadId: targetThreadId,
            title: title.trimmingCharacters(in: .whitespacesAndNewlines),
            prompt: prompt.trimmingCharacters(in: .whitespacesAndNewlines),
            scheduleKind: scheduleKind,
            scheduleExpr: scheduleExpr.trimmingCharacters(in: .whitespacesAndNewlines),
            enabled: enabled,
            missedPolicy: missedPolicy,
            notifyPolicy: silentIfNothing ? "silent_if_nothing_to_report" : "always",
            escalateToChief: targetThreadId == "chief" ? false : escalateToChief,
            timeoutMs: timeoutMinutes * 60_000
        )
        do {
            if let existing {
                _ = try await store.updateScheduledJob(id: existing.id, patch: input)
            } else {
                _ = try await store.createScheduledJob(input)
            }
            dismiss()
        } catch {
            errorMsg = error.localizedDescription
        }
    }
}
