import SwiftUI
import AppKit
import AgyBotCore

struct BotInspectorView: View {
    @Bindable var store: AppStore
    let entity: Entity
    @Environment(\.openSettings) private var openSettings

    @State private var name: String = ""
    @State private var role: String = ""
    @State private var tone: String = ""
    @State private var engine: EngineKind = .acp
    @State private var model: String = ""
    @State private var keywords: String = ""
    @State private var sandbox: Bool = true
    @State private var selectedMembers: Set<String> = []
    @State private var showCustomModelField = false
    @State private var isSaving = false

    private var nonGroupEntities: [Entity] {
        store.entities.filter { $0.kind != .group }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 12) {
                    EntityAvatarView(
                        entity: entity,
                        allEntities: store.entities,
                        client: store.currentAPIClient(),
                        size: 46
                    )
                    VStack(alignment: .leading, spacing: 2) {
                        Text(entity.name)
                            .font(.system(size: 14.5, weight: .semibold))
                        Text(entity.role.isEmpty ? entity.subtitle : entity.role)
                            .font(.system(size: 11.5))
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                }

                Divider()

                if entity.kind == .group {
                    groupEditor
                } else {
                    botEditor
                }

                Divider()

                VStack(alignment: .leading, spacing: 8) {
                    Text(store.t(.inspectorHistory))
                        .font(.system(size: 11.5, weight: .semibold))
                        .foregroundStyle(.secondary)
                    Button(role: .destructive) {
                        Task { await store.clearThreadHistory(id: entity.id) }
                    } label: {
                        Label(store.t(.clearHistory), systemImage: "trash")
                            .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                }

                if entity.kind != .chief {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(store.t(.inspectorDanger))
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundStyle(.secondary)
                        Button(role: .destructive) {
                            Task {
                                await store.deleteBot(id: entity.id)
                                store.showInspector = false
                            }
                        } label: {
                            Label(store.t(.deleteEntity), systemImage: "minus.circle")
                                .frame(maxWidth: .infinity)
                        }
                        .buttonStyle(.borderedProminent)
                        .tint(.red)
                    }
                }
            }
            .padding(14)
        }
        .onAppear {
            syncFromEntity()
            Task { await store.refreshLocalModels() }
        }
        .onChange(of: entity.id) { _, _ in
            showCustomModelField = false
            syncFromEntity()
        }
        .onChange(of: entity) { _, _ in syncFromEntity() }
    }

    private var botEditor: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(store.t(.inspectorProfile))
                .font(.system(size: 11.5, weight: .semibold))
                .foregroundStyle(.secondary)

            labeledField(store.t(.fieldName)) {
                TextField("", text: $name).textFieldStyle(.roundedBorder)
            }
            labeledField(store.t(.fieldRole)) {
                TextField("", text: $role).textFieldStyle(.roundedBorder)
            }
            labeledField(store.t(.fieldTone)) {
                TextEditor(text: $tone)
                    .font(.system(size: 12.5))
                    .frame(height: 68)
                    .padding(4)
                    .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Color.primary.opacity(0.14)))
            }

            if entity.kind != .chief {
                labeledField(store.t(.fieldEngine)) {
                    Picker("", selection: $engine) {
                        Text(store.t(.engineAcp)).tag(EngineKind.acp)
                        Text(store.t(.engineLocal)).tag(EngineKind.local)
                    }
                    .labelsHidden()
                    .pickerStyle(.segmented)
                    .onChange(of: engine) { _, next in
                        if next == .local {
                            let validLocalIds = Set(store.localModels.map(\.id))
                            if model.isEmpty || (!validLocalIds.isEmpty && !validLocalIds.contains(model)) {
                                model = store.localModels.first?.id ?? ""
                            }
                        } else {
                            let acpValues = AcpModelCatalog.knownModelIds.union(store.acpModels.map(\.modelId))
                            if model.isEmpty || !acpValues.contains(model) {
                                model = "gemini-4-hydrogen-medium"
                            }
                        }
                    }
                }
            }

            labeledField(store.t(.fieldModel)) {
                ModelSelectionPickerView(
                    store: store,
                    engine: entity.kind == .chief ? .acp : engine,
                    selectedModel: $model,
                    showCustomInput: $showCustomModelField,
                    onConfigureGroups: {
                        store.settingsTab = .models
                        NSApp.activate(ignoringOtherApps: true)
                        openSettings()
                    }
                )
            }

            labeledField(store.t(.fieldKeywords)) {
                TextField("", text: $keywords).textFieldStyle(.roundedBorder)
            }

            Toggle(store.t(.fieldSandbox), isOn: $sandbox)
                .font(.system(size: 12.5))

            Button {
                Task { await saveBot() }
            } label: {
                Text(store.t(.save))
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .disabled(isSaving)

            Divider()

            VStack(alignment: .leading, spacing: 6) {
                Text(store.t(.inspectorSession))
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundStyle(.secondary)
                Text(entity.agyConversationId ?? store.t(.sessionUnbound))
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .textSelection(.enabled)
                Button {
                    Task { await store.resetBotSession(id: entity.id) }
                } label: {
                    Label(store.t(.resetSession), systemImage: "arrow.counterclockwise")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.bordered)
            }
        }
    }

    private var groupEditor: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(store.t(.fieldMembers))
                .font(.system(size: 11.5, weight: .semibold))
                .foregroundStyle(.secondary)

            ForEach(nonGroupEntities) { member in
                Toggle(
                    isOn: Binding(
                        get: { selectedMembers.contains(member.id) },
                        set: { checked in
                            if checked { selectedMembers.insert(member.id) }
                            else { selectedMembers.remove(member.id) }
                        }
                    )
                ) {
                    HStack(spacing: 8) {
                        EntityAvatarView(
                            entity: member,
                            allEntities: store.entities,
                            client: store.currentAPIClient(),
                            size: 22
                        )
                        Text(member.name)
                            .font(.system(size: 12.5))
                    }
                }
            }

            Button {
                Task {
                    isSaving = true
                    defer { isSaving = false }
                    await store.updateBot(id: entity.id, patch: BotUpdatePatch(members: Array(selectedMembers)))
                }
            } label: {
                Text(store.t(.save))
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .disabled(selectedMembers.isEmpty || isSaving)
        }
    }

    private func labeledField<Content: View>(_ label: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.system(size: 11.5, weight: .medium))
                .foregroundStyle(.secondary)
            content()
        }
    }

    private func syncFromEntity() {
        name = entity.name
        role = entity.role
        tone = entity.tone
        engine = entity.kind == .chief ? .acp : entity.engine
        model = entity.model
        keywords = entity.keywords
        sandbox = entity.sandbox
        selectedMembers = Set(entity.members)
    }

    private func saveBot() async {
        isSaving = true
        defer { isSaving = false }
        await store.updateBot(
            id: entity.id,
            patch: BotUpdatePatch(
                name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                role: role.trimmingCharacters(in: .whitespacesAndNewlines),
                tone: tone.trimmingCharacters(in: .whitespacesAndNewlines),
                engine: entity.kind == .chief ? .acp : engine,
                model: model.trimmingCharacters(in: .whitespacesAndNewlines),
                keywords: keywords.trimmingCharacters(in: .whitespacesAndNewlines),
                sandbox: sandbox
            )
        )
    }
}

/// Reusable grouped model picker for both Bot Inspector and Create Bot Sheet.
struct ModelSelectionPickerView: View {
    @Bindable var store: AppStore
    let engine: EngineKind
    @Binding var selectedModel: String
    @Binding var showCustomInput: Bool
    var onConfigureGroups: (() -> Void)? = nil

    @Environment(\.colorScheme) private var colorScheme

    private var currentDisplayLabel: String {
        let trimmed = selectedModel.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return store.t(.modelsSelectModelPlaceholder) }
        if engine == .acp {
            return AcpModelCatalog.displayLabel(for: trimmed, discovered: store.acpModels)
        }
        return store.displayLabelForLocalModel(trimmed)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Menu {
                if engine == .acp {
                    ForEach(AcpModelCatalog.groups) { grp in
                        Section(grp.label) {
                            ForEach(grp.options) { opt in
                                Button {
                                    selectedModel = opt.value
                                    showCustomInput = false
                                } label: {
                                    HStack {
                                        Text(opt.label)
                                        if selectedModel == opt.value {
                                            Image(systemName: "checkmark")
                                        }
                                    }
                                }
                            }
                        }
                    }

                    let extraAcpModels = store.acpModels.filter { !AcpModelCatalog.knownModelIds.contains($0.modelId) }
                    if !extraAcpModels.isEmpty {
                        Section(store.t(.acpDiscoveredModels)) {
                            ForEach(extraAcpModels) { item in
                                Button {
                                    selectedModel = item.modelId
                                    showCustomInput = false
                                } label: {
                                    HStack {
                                        Text(item.name)
                                        if selectedModel == item.modelId {
                                            Image(systemName: "checkmark")
                                        }
                                    }
                                }
                            }
                        }
                    }
                } else {
                    let groups = store.groupedLocalModels()
                    if groups.isEmpty {
                        Text(store.t(.noLocalModels))
                    } else {
                        ForEach(groups, id: \.providerId) { group in
                            Section(group.providerName) {
                                ForEach(group.models) { item in
                                    Button {
                                        selectedModel = item.id
                                        showCustomInput = false
                                    } label: {
                                        HStack {
                                            if let ctx = item.maxModelLen, ctx >= 2048 {
                                                Text("\(item.displayName) (\(ContextUsageInfo.formatTokens(ctx)))")
                                            } else {
                                                Text(item.displayName)
                                            }
                                            if selectedModel == item.id {
                                                Image(systemName: "checkmark")
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    Divider()

                    Button {
                        showCustomInput.toggle()
                    } label: {
                        Label(store.t(.modelsCustomModelIdToggle), systemImage: "keyboard")
                    }

                    if let onConfigureGroups {
                        Button {
                            onConfigureGroups()
                        } label: {
                            Label(store.t(.modelsConfigureGroupsBtn), systemImage: "slider.horizontal.3")
                        }
                    }
                }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: engine == .local ? "cpu" : "cloud")
                        .font(.system(size: 11))
                        .foregroundStyle(AgyTheme.accent(colorScheme))
                    Text(currentDisplayLabel)
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(selectedModel.isEmpty ? .secondary : .primary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.system(size: 9.5, weight: .semibold))
                        .foregroundStyle(.secondary)
                }
                .padding(.horizontal, 9)
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity)
                .background(
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(Color.primary.opacity(colorScheme == .dark ? 0.06 : 0.04))
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .strokeBorder(Color.primary.opacity(0.14), lineWidth: 0.7)
                )
            }
            .menuStyle(.borderlessButton)

            if showCustomInput || (engine == .local && store.localModels.isEmpty) {
                TextField(
                    engine == .acp ? "e.g. gemini-4-neon-medium" : "e.g. deepseek-chat",
                    text: $selectedModel
                )
                .textFieldStyle(.roundedBorder)
                .font(.system(size: 11.5, design: .monospaced))
            }
        }
    }
}
