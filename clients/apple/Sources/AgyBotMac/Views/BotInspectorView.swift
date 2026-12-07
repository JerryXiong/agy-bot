import SwiftUI
import AgyBotCore

struct BotInspectorView: View {
    @Bindable var store: AppStore
    let entity: Entity

    @State private var name: String = ""
    @State private var role: String = ""
    @State private var tone: String = ""
    @State private var engine: EngineKind = .acp
    @State private var model: String = ""
    @State private var keywords: String = ""
    @State private var sandbox: Bool = true
    @State private var selectedMembers: Set<String> = []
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
        .onAppear { syncFromEntity() }
        .onChange(of: entity.id) { _, _ in syncFromEntity() }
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
                }
            }

            labeledField(store.t(.fieldModel)) {
                TextField("e.g. gemini-4-neon-high", text: $model)
                    .textFieldStyle(.roundedBorder)
                    .font(.system(size: 12, design: .monospaced))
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
