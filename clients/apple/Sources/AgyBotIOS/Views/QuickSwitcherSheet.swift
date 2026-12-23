import SwiftUI
import AgyBotCore

/// Half-sheet triggered by the top capsule: active Bot context window & model switcher.
struct QuickSwitcherSheet: View {
    @Bindable var store: AppStore
    let imageCache: IOSImageCache

    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        NavigationStack {
            List {
                if let entity = store.selectedEntity {
                    // Read-only Context Usage (for non-group bots)
                    if let ctx = store.contextUsage(for: entity) {
                        Section(store.t(.iosReadOnlyContext)) {
                            VStack(alignment: .leading, spacing: 6) {
                                HStack {
                                    Text("\(formatTokens(ctx.used)) / \(formatTokens(ctx.windowSize))")
                                        .font(.system(size: 14, weight: .semibold, design: .monospaced))
                                    Spacer()
                                    Text("\(Int(ctx.percent.rounded()))%")
                                        .font(.system(size: 13, weight: .semibold))
                                        .foregroundStyle(ctx.percent > 85 ? .orange : IOSTheme.accent(colorScheme))
                                }
                                ProgressView(value: min(1.0, max(0.0, ctx.percent / 100.0)))
                                    .tint(ctx.percent > 85 ? .orange : IOSTheme.accent(colorScheme))
                                if !entity.role.isEmpty {
                                    Text(entity.role)
                                        .font(.system(size: 12))
                                        .foregroundStyle(.secondary)
                                }
                            }
                            .padding(.vertical, 4)
                        }
                    } else if entity.kind == .group {
                        Section(entity.name) {
                            if !entity.subtitle.isEmpty {
                                Text(entity.subtitle)
                                    .font(.system(size: 13))
                                    .foregroundStyle(.secondary)
                            }
                            let names = entity.members.compactMap { store.entity(for: $0)?.name }.joined(separator: ", ")
                            if !names.isEmpty {
                                Text("\(store.t(.fieldMembers)): \(names)")
                                    .font(.system(size: 13))
                            }
                        }
                    }

                    // Model Switcher (DM / Chief bots)
                    if entity.kind != .group {
                        let acpChoices: [AcpModelInfo] = {
                            if !store.acpModels.isEmpty {
                                return store.acpModels
                            }
                            return AcpModelCatalog.groups
                                .filter { $0.id != "aliases" }
                                .flatMap(\.options)
                                .map { AcpModelInfo(modelId: $0.value, name: $0.label) }
                        }()

                        if !acpChoices.isEmpty {
                            Section(store.t(.acpCloudModels)) {
                                ForEach(acpChoices) { model in
                                    let selected = entity.engine == .acp && entity.model == model.modelId
                                    Button {
                                        IOSHaptics.impact(.light)
                                        Task { await store.switchModel(for: entity.id, engine: .acp, model: model.modelId) }
                                        dismiss()
                                    } label: {
                                        HStack {
                                            Text(model.name)
                                                .foregroundStyle(.primary)
                                            Spacer()
                                            if selected {
                                                Image(systemName: "checkmark")
                                                    .foregroundStyle(IOSTheme.accent(colorScheme))
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        if !store.localModels.isEmpty {
                            Section {
                                ForEach(store.localModels) { model in
                                    let selected = entity.engine == .local && entity.model == model.id
                                    Button {
                                        IOSHaptics.impact(.light)
                                        Task { await store.switchModel(for: entity.id, engine: .local, model: model.id) }
                                        dismiss()
                                    } label: {
                                        HStack {
                                            VStack(alignment: .leading, spacing: 1) {
                                                Text(model.displayName)
                                                    .foregroundStyle(.primary)
                                                if let pName = model.providerName, !pName.isEmpty {
                                                    Text(pName)
                                                        .font(.system(size: 11))
                                                        .foregroundStyle(.secondary)
                                                }
                                            }
                                            Spacer()
                                            if selected {
                                                Image(systemName: "checkmark")
                                                    .foregroundStyle(IOSTheme.accent(colorScheme))
                                            }
                                        }
                                    }
                                }
                            } header: {
                                Text(store.t(.localOpenAIModels))
                            } footer: {
                                Text(store.t(.localModelLimitShort))
                                    .font(.system(size: 11.5))
                            }
                        }

                        if acpChoices.isEmpty && store.localModels.isEmpty {
                            Section(store.t(.iosQuickSwitchModel)) {
                                Text(store.t(.iosModelsEmptyHint))
                                    .font(.system(size: 13))
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                }

                Section {
                    HStack(spacing: 8) {
                        Image(systemName: "laptopcomputer")
                            .foregroundStyle(.secondary)
                        Text(store.t(.iosManageOnMacHint))
                            .font(.system(size: 12.5))
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle(store.selectedEntity?.name ?? store.t(.iosQuickSwitchModel))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button(store.t(.close)) { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func formatTokens(_ count: Int) -> String {
        if count >= 1_000_000 {
            return String(format: "%.1fM", Double(count) / 1_000_000.0)
        }
        if count >= 1_000 {
            return "\(count / 1_000)k"
        }
        return "\(count)"
    }
}
