import SwiftUI
import AppKit
import UniformTypeIdentifiers
import AgyBotCore

private struct AvatarColorPreset: Identifiable {
    let color: String
    let bg1: String
    let bg2: String
    var id: String { color }

    static let all: [AvatarColorPreset] = [
        .init(color: "#5EB5F7", bg1: "#1E3A5F", bg2: "#0F223A"),
        .init(color: "#10B981", bg1: "#133A2E", bg2: "#0A211A"),
        .init(color: "#F59E0B", bg1: "#422C10", bg2: "#271908"),
        .init(color: "#F472B6", bg1: "#461C36", bg2: "#291020"),
        .init(color: "#A78BFA", bg1: "#2E1F4F", bg2: "#1A112C"),
        .init(color: "#2DD4BF", bg1: "#123A36", bg2: "#09201E"),
    ]
}

struct BotInspectorView: View {
    @Bindable var store: AppStore
    let entity: Entity
    @Environment(\.openSettings) private var openSettings
    @Environment(\.colorScheme) private var colorScheme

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
    @State private var isUploadingAvatar = false

    private var nonGroupEntities: [Entity] {
        store.entities.filter { $0.kind != .group }
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .center, spacing: 12) {
                        Button {
                            pickAndUploadAvatar()
                        } label: {
                            ZStack(alignment: .bottomTrailing) {
                                EntityAvatarView(
                                    entity: entity,
                                    allEntities: store.entities,
                                    client: store.currentAPIClient(),
                                    size: 52
                                )
                                .overlay(
                                    Circle()
                                        .strokeBorder(Color(hex: entity.color).opacity(0.65), lineWidth: 1.5)
                                )
                                Circle()
                                    .fill(Color(hex: entity.color))
                                    .frame(width: 20, height: 20)
                                    .overlay(
                                        Image(systemName: "camera.fill")
                                            .font(.system(size: 9.5, weight: .semibold))
                                            .foregroundStyle(.white)
                                    )
                                    .overlay(
                                        Circle()
                                            .strokeBorder(Color(nsColor: .windowBackgroundColor), lineWidth: 1.5)
                                    )
                                    .offset(x: 2, y: 2)
                            }
                            .contentShape(Circle())
                        }
                        .buttonStyle(.plain)
                        .disabled(isUploadingAvatar)
                        .help(store.t(.avatarUploadBtn))

                        VStack(alignment: .leading, spacing: 3) {
                            Text(entity.name)
                                .font(.system(size: 14.5, weight: .semibold))
                                .lineLimit(1)
                            Text(entity.role.isEmpty ? entity.subtitle : entity.role)
                                .font(.system(size: 11.5))
                                .foregroundStyle(.secondary)
                                .lineLimit(2)
                            HStack(spacing: 6) {
                                Button {
                                    pickAndUploadAvatar()
                                } label: {
                                    HStack(spacing: 4) {
                                        if isUploadingAvatar {
                                            ProgressView()
                                                .controlSize(.mini)
                                        }
                                        Text(isUploadingAvatar ? store.t(.avatarUploading) : store.t(.avatarUploadBtn))
                                            .font(.system(size: 11, weight: .medium))
                                    }
                                }
                                .buttonStyle(.bordered)
                                .controlSize(.small)
                                .disabled(isUploadingAvatar)

                                if !entity.avatarUrl.isEmpty {
                                    Button {
                                        Task {
                                            isUploadingAvatar = true
                                            defer { isUploadingAvatar = false }
                                            await store.deleteBotAvatar(id: entity.id)
                                        }
                                    } label: {
                                        Text(store.t(.avatarResetBtn))
                                            .font(.system(size: 11, weight: .medium))
                                    }
                                    .buttonStyle(.bordered)
                                    .controlSize(.small)
                                    .disabled(isUploadingAvatar)
                                }
                            }
                            .padding(.top, 2)
                        }
                        Spacer(minLength: 0)
                    }

                    HStack(spacing: 8) {
                        Text(store.t(.avatarColorLabel))
                            .font(.system(size: 11))
                            .foregroundStyle(.secondary)
                        Spacer(minLength: 4)
                        HStack(spacing: 6) {
                            ForEach(AvatarColorPreset.all) { preset in
                                let active = entity.color.uppercased() == preset.color.uppercased()
                                Button {
                                    Task {
                                        await store.updateBot(
                                            id: entity.id,
                                            patch: BotUpdatePatch(
                                                color: preset.color,
                                                bg1: preset.bg1,
                                                bg2: preset.bg2
                                            )
                                        )
                                    }
                                } label: {
                                    ZStack {
                                        Circle()
                                            .fill(Color(hex: preset.color))
                                            .frame(width: 17, height: 17)
                                        if active {
                                            Image(systemName: "checkmark")
                                                .font(.system(size: 8.5, weight: .bold))
                                                .foregroundStyle(.white)
                                        }
                                    }
                                    .overlay(
                                        Circle()
                                            .strokeBorder(
                                                active ? Color.primary : Color.primary.opacity(0.18),
                                                lineWidth: active ? 1.8 : 1
                                            )
                                            .padding(active ? -2.5 : 0)
                                    )
                                    .frame(width: 22, height: 22)
                                    .contentShape(Circle())
                                }
                                .buttonStyle(.plain)
                                .help(store.t(.avatarColorLabel))
                            }
                        }
                    }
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

    private func pickAndUploadAvatar() {
        guard !isUploadingAvatar else { return }
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.allowedContentTypes = [.png, .jpeg, .webP, .gif, .heic, .tiff, .bmp]
        guard panel.runModal() == .OK, let url = panel.url else { return }

        let targetId = entity.id
        isUploadingAvatar = true
        Task {
            defer { isUploadingAvatar = false }
            do {
                let dataUrl = try prepareAvatarDataURL(from: url)
                await store.uploadBotAvatar(id: targetId, dataUrl: dataUrl)
            } catch let err as AvatarPreparationError {
                let msg: String
                switch err {
                case .invalidImage:
                    msg = store.t(.avatarInvalidType)
                case .tooLarge:
                    msg = store.t(.avatarTooLarge)
                }
                store.showToast(store.t(.avatarUploadFailed, vars: ["msg": msg]))
            } catch {
                store.showToast(store.t(.avatarUploadFailed, vars: ["msg": error.localizedDescription]))
            }
        }
    }

    private enum AvatarPreparationError: Error {
        case invalidImage
        case tooLarge
    }

    /// Reads an image from disk, preserves small GIFs directly, or center-crops & resizes
    /// static images to at most 512x512 PNG/JPEG under the backend's 1MB avatar limit.
    private func prepareAvatarDataURL(from url: URL) throws -> String {
        let maxBytes = 1024 * 1024
        let rawData = try Data(contentsOf: url)
        guard !rawData.isEmpty else { throw AvatarPreparationError.invalidImage }

        // Preserve animated GIFs verbatim if within the 1MB limit
        if rawData.count <= maxBytes,
           rawData.count >= 6,
           (rawData.starts(with: [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
            || rawData.starts(with: [0x47, 0x49, 0x46, 0x38, 0x37, 0x61])) {
            return "data:image/gif;base64,\(rawData.base64EncodedString())"
        }

        guard let sourceImage = NSImage(data: rawData) else {
            throw AvatarPreparationError.invalidImage
        }

        let srcSize = sourceImage.size
        guard srcSize.width > 0, srcSize.height > 0 else { throw AvatarPreparationError.invalidImage }

        let cropSide = min(srcSize.width, srcSize.height)
        let cropRect = NSRect(
            x: (srcSize.width - cropSide) / 2.0,
            y: (srcSize.height - cropSide) / 2.0,
            width: cropSide,
            height: cropSide
        )
        let pixelSide: Int = {
            if let cg = sourceImage.cgImage(forProposedRect: nil, context: nil, hints: nil) {
                return min(512, max(1, min(cg.width, cg.height)))
            }
            return min(512, max(1, Int(cropSide.rounded())))
        }()

        guard let bitmap = NSBitmapImageRep(
            bitmapDataPlanes: nil,
            pixelsWide: pixelSide,
            pixelsHigh: pixelSide,
            bitsPerSample: 8,
            samplesPerPixel: 4,
            hasAlpha: true,
            isPlanar: false,
            colorSpaceName: .deviceRGB,
            bytesPerRow: 0,
            bitsPerPixel: 0
        ) else {
            throw AvatarPreparationError.invalidImage
        }
        bitmap.size = NSSize(width: pixelSide, height: pixelSide)

        NSGraphicsContext.saveGraphicsState()
        if let ctx = NSGraphicsContext(bitmapImageRep: bitmap) {
            NSGraphicsContext.current = ctx
            ctx.imageInterpolation = .high
            sourceImage.draw(
                in: NSRect(x: 0, y: 0, width: pixelSide, height: pixelSide),
                from: cropRect,
                operation: .copy,
                fraction: 1.0
            )
        }
        NSGraphicsContext.restoreGraphicsState()

        if let pngData = bitmap.representation(using: .png, properties: [:]),
           pngData.count <= maxBytes {
            return "data:image/png;base64,\(pngData.base64EncodedString())"
        }

        for quality in [0.88, 0.76, 0.62, 0.45] {
            if let jpegData = bitmap.representation(using: .jpeg, properties: [.compressionFactor: quality]),
               jpegData.count <= maxBytes {
                return "data:image/jpeg;base64,\(jpegData.base64EncodedString())"
            }
        }
        throw AvatarPreparationError.tooLarge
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
