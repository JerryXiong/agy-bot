import SwiftUI
import AppKit
import AgyBotCore

struct CreateEntitySheet: View {
    @Bindable var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openSettings) private var openSettings

    @State private var tab: Int = 0 // 0 = Bot, 1 = Group
    @State private var botName = ""
    @State private var botRole = ""
    @State private var botTone = ""
    @State private var botEngine: EngineKind = .acp
    @State private var botModel = "gemini-4-hydrogen-medium"
    @State private var botKeywords = ""
    @State private var botSandbox = true
    @State private var showCustomModelInput = false

    @State private var groupName = ""
    @State private var groupDesc = ""
    @State private var selectedMembers: Set<String> = ["chief"]
    @State private var isSubmitting = false
    @State private var errorMsg: String?

    private var nonGroupEntities: [Entity] {
        store.entities.filter { $0.kind != .group }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(store.t(.createTitle))
                    .font(.headline)
                Spacer()
                Button(store.t(.close)) { dismiss() }
                    .buttonStyle(.plain)
                    .foregroundStyle(.secondary)
            }

            Picker("", selection: $tab) {
                Text(store.t(.createTabBot)).tag(0)
                Text(store.t(.createTabGroup)).tag(1)
            }
            .pickerStyle(.segmented)

            if tab == 0 {
                botForm
            } else {
                groupForm
            }

            if let errorMsg {
                Text(errorMsg)
                    .font(.caption)
                    .foregroundStyle(.red)
            }

            HStack {
                Spacer()
                Button(store.t(.cancel)) { dismiss() }
                    .keyboardShortcut(.cancelAction)
                Button(tab == 0 ? store.t(.createBotBtn) : store.t(.createGroupBtn)) {
                    Task { await submit() }
                }
                .buttonStyle(.borderedProminent)
                .keyboardShortcut(.defaultAction)
                .disabled(isSubmitting || !isValid)
            }
        }
        .padding(20)
        .frame(width: 440)
        .task { await store.refreshLocalModels() }
    }

    private var isValid: Bool {
        if tab == 0 {
            return !botName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                && !botRole.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
        return !groupName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !selectedMembers.isEmpty
    }

    private var botForm: some View {
        VStack(alignment: .leading, spacing: 10) {
            TextField(store.t(.fieldName), text: $botName).textFieldStyle(.roundedBorder)
            TextField(store.t(.fieldRole), text: $botRole).textFieldStyle(.roundedBorder)
            TextField(store.t(.fieldTone), text: $botTone).textFieldStyle(.roundedBorder)

            Picker(store.t(.fieldEngine), selection: $botEngine) {
                Text(store.t(.engineAcp)).tag(EngineKind.acp)
                Text(store.t(.engineLocal)).tag(EngineKind.local)
            }
            .pickerStyle(.segmented)
            .onChange(of: botEngine) { _, next in
                if next == .local {
                    botModel = store.localModels.first?.id ?? ""
                } else if botModel.isEmpty {
                    botModel = "gemini-4-hydrogen-medium"
                }
            }

            HStack(spacing: 6) {
                ModelSelectionPickerView(
                    store: store,
                    engine: botEngine,
                    selectedModel: $botModel,
                    showCustomInput: $showCustomModelInput,
                    onConfigureGroups: {
                        dismiss()
                        store.settingsTab = .models
                        NSApp.activate(ignoringOtherApps: true)
                        openSettings()
                    }
                )
                if botEngine == .local {
                    LocalModelWarningBadge(text: store.t(.localModelLimitHint))
                }
            }

            TextField(store.t(.fieldKeywords), text: $botKeywords).textFieldStyle(.roundedBorder)
            Toggle(store.t(.fieldSandbox), isOn: $botSandbox)
            ActiveToolsPreviewCard(
                store: store,
                engine: botEngine,
                model: botModel,
                sandbox: botSandbox
            )
        }
    }

    private var groupForm: some View {
        VStack(alignment: .leading, spacing: 10) {
            TextField(store.t(.fieldName), text: $groupName).textFieldStyle(.roundedBorder)
            TextField(store.t(.fieldDescription), text: $groupDesc).textFieldStyle(.roundedBorder)

            Text(store.t(.fieldMembers))
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)

            ScrollView {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(nonGroupEntities) { ent in
                        Toggle(
                            ent.name,
                            isOn: Binding(
                                get: { selectedMembers.contains(ent.id) },
                                set: { on in
                                    if on { selectedMembers.insert(ent.id) }
                                    else { selectedMembers.remove(ent.id) }
                                }
                            )
                        )
                    }
                }
            }
            .frame(maxHeight: 150)
        }
    }

    private func submit() async {
        errorMsg = nil
        isSubmitting = true
        defer { isSubmitting = false }
        do {
            if tab == 0 {
                try await store.createBot(
                    BotCreateRequest(
                        name: botName.trimmingCharacters(in: .whitespacesAndNewlines),
                        role: botRole.trimmingCharacters(in: .whitespacesAndNewlines),
                        tone: botTone.trimmingCharacters(in: .whitespacesAndNewlines),
                        engine: botEngine,
                        model: botModel.trimmingCharacters(in: .whitespacesAndNewlines),
                        keywords: botKeywords.trimmingCharacters(in: .whitespacesAndNewlines),
                        sandbox: botSandbox
                    )
                )
            } else {
                try await store.createGroup(
                    GroupCreateRequest(
                        name: groupName.trimmingCharacters(in: .whitespacesAndNewlines),
                        subtitle: groupDesc.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : groupDesc,
                        members: Array(selectedMembers)
                    )
                )
            }
            dismiss()
        } catch {
            errorMsg = error.localizedDescription
        }
    }
}
