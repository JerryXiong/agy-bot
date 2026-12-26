import SwiftUI
import AppKit
import UniformTypeIdentifiers
import AgyBotCore

struct BotInspectorView: View {
    @Bindable var store: AppStore
    let entity: Entity
    @Environment(\.openSettings) private var openSettings
    @Environment(\.colorScheme) private var colorScheme

    @State private var name: String = ""
    @State private var role: String = ""
    @State private var tone: String = ""
    @State private var instructions: String = ""
    @State private var memory: String = ""
    @State private var engine: EngineKind = .acp
    @State private var model: String = ""
    @State private var keywords: String = ""
    @State private var sandbox: Bool = true
    @State private var selectedMembers: Set<String> = []
    @State private var showCustomModelField = false
    @State private var isSaving = false
    @State private var isUploadingAvatar = false

    private var liveEntity: Entity {
        store.entity(for: entity.id) ?? entity
    }

    private struct ProfileSyncSignature: Equatable {
        let id: String
        let name: String
        let role: String
        let tone: String
        let instructions: String
        let memory: String
        let engine: EngineKind
        let model: String
        let keywords: String
        let sandbox: Bool
        let members: [String]
    }

    private var profileSyncSignature: ProfileSyncSignature {
        let e = liveEntity
        return ProfileSyncSignature(
            id: e.id,
            name: e.name,
            role: e.role,
            tone: e.tone,
            instructions: e.instructions,
            memory: e.memory,
            engine: e.engine,
            model: e.model,
            keywords: e.keywords,
            sandbox: e.sandbox,
            members: e.members
        )
    }

    private var nonGroupEntities: [Entity] {
        store.entities.filter { $0.kind != .group }
    }

    var body: some View {
        let current = liveEntity
        ScrollView(.vertical) {
            VStack(alignment: .leading, spacing: 16) {
                HStack(alignment: .center, spacing: 12) {
                    Button {
                        pickAndUploadAvatar()
                    } label: {
                        ZStack(alignment: .bottomTrailing) {
                            EntityAvatarView(
                                entity: current,
                                allEntities: store.entities,
                                client: store.currentAPIClient(),
                                size: 52
                            )
                            Circle()
                                .fill(AgyTheme.accent(colorScheme))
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
                        Text(current.name)
                            .font(.system(size: 14.5, weight: .semibold))
                            .lineLimit(1)
                        Text(current.role.isEmpty ? current.subtitle : current.role)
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

                            if !current.avatarUrl.isEmpty {
                                Button {
                                    Task {
                                        isUploadingAvatar = true
                                        defer { isUploadingAvatar = false }
                                        await store.deleteBotAvatar(id: current.id)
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
            .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
        }
        .clipped()
        .onAppear {
            syncFromEntity()
            Task { await store.refreshLocalModels() }
        }
        .onChange(of: entity.id) { _, _ in
            showCustomModelField = false
            syncFromEntity()
        }
        .onChange(of: profileSyncSignature) { _, _ in syncFromEntity() }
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
            labeledField(store.t(.fieldInstructions)) {
                TextEditor(text: $instructions)
                    .font(.system(size: 12))
                    .frame(height: 92)
                    .padding(4)
                    .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(Color.primary.opacity(0.14)))
            }
            labeledField(store.t(.fieldMemory)) {
                TextEditor(text: $memory)
                    .font(.system(size: 12))
                    .frame(height: 74)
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

            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 5) {
                    Text(store.t(.fieldModel))
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.secondary)
                    if entity.kind != .chief && engine == .local {
                        LocalModelWarningBadge(text: store.t(.localModelLimitHint))
                    }
                }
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

            NativeCheckboxToggle(title: store.t(.fieldSandbox), isOn: $sandbox)
                .frame(height: 22)

            ActiveToolsPreviewCard(
                store: store,
                engine: entity.kind == .chief ? .acp : engine,
                model: model,
                sandbox: sandbox
            )

            Button {
                Task { await saveBot() }
            } label: {
                Text(store.t(.save))
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .disabled(isSaving)

            if !liveEntity.pausedRoutines.isEmpty {
                Divider()
                VStack(alignment: .leading, spacing: 6) {
                    Text(store.t(.inspectorPausedRoutines))
                        .font(.system(size: 11.5, weight: .semibold))
                        .foregroundStyle(.secondary)
                    Text(store.t(.inspectorPausedRoutinesHint))
                        .font(.system(size: 11))
                        .foregroundStyle(.tertiary)
                    HStack(spacing: 8) {
                        Button {
                            Task { await store.convertBotRoutinesToJobs(botId: liveEntity.id) }
                        } label: {
                            Label(store.t(.jobsConvertRoutinesBtn), systemImage: "clock.arrow.circlepath")
                                .font(.system(size: 11))
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .disabled(store.isMutatingJob)
                    }
                    ForEach(liveEntity.pausedRoutines) { routine in
                        VStack(alignment: .leading, spacing: 3) {
                            HStack(spacing: 6) {
                                Text(routine.title.isEmpty ? "Routine" : routine.title)
                                    .font(.system(size: 12, weight: .semibold))
                                    .lineLimit(1)
                                Spacer(minLength: 4)
                                Text(routine.schedule.isEmpty ? store.t(.inspectorPausedBadge) : routine.schedule)
                                    .font(.system(size: 10.5, weight: .medium))
                                    .foregroundStyle(.secondary)
                                    .padding(.horizontal, 6)
                                    .padding(.vertical, 2)
                                    .background(Color.primary.opacity(0.07))
                                    .clipShape(Capsule())
                            }
                            if !routine.description.isEmpty {
                                Text(routine.description)
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(.secondary)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        .padding(8)
                        .background(Color.primary.opacity(0.04))
                        .clipShape(RoundedRectangle(cornerRadius: 7))
                        .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(Color.primary.opacity(0.09)))
                    }
                }
            }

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
                let isMemberSelected = Binding<Bool>(
                    get: { selectedMembers.contains(member.id) },
                    set: { checked in
                        if checked { selectedMembers.insert(member.id) }
                        else { selectedMembers.remove(member.id) }
                    }
                )
                HStack(spacing: 8) {
                    NativeCheckboxToggle(title: "", isOn: isMemberSelected)
                        .frame(width: 18, height: 22)
                    EntityAvatarView(
                        entity: member,
                        allEntities: store.entities,
                        client: store.currentAPIClient(),
                        size: 22
                    )
                    Text(member.name)
                        .font(.system(size: 12.5))
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
                .onTapGesture {
                    isMemberSelected.wrappedValue.toggle()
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
        let e = liveEntity
        name = e.name
        role = e.role
        tone = e.tone
        instructions = e.instructions
        memory = e.memory
        engine = e.kind == .chief ? .acp : e.engine
        model = e.model
        keywords = e.keywords
        sandbox = e.sandbox
        selectedMembers = Set(e.members)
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
                instructions: instructions.trimmingCharacters(in: .whitespacesAndNewlines),
                memory: memory.trimmingCharacters(in: .whitespacesAndNewlines),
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

/// AppKit-backed checkbox for reliable mouse hit-testing inside macOS `.inspector` ScrollViews.
struct NativeCheckboxToggle: NSViewRepresentable {
    let title: String
    @Binding var isOn: Bool

    func makeCoordinator() -> Coordinator {
        Coordinator(isOn: $isOn)
    }

    func makeNSView(context: Context) -> NSButton {
        let btn = NSButton(checkboxWithTitle: title, target: context.coordinator, action: #selector(Coordinator.toggled(_:)))
        btn.font = .systemFont(ofSize: 12.5)
        btn.state = isOn ? .on : .off
        btn.setContentHuggingPriority(.defaultLow, for: .horizontal)
        btn.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        return btn
    }

    func updateNSView(_ nsView: NSButton, context: Context) {
        context.coordinator.isOn = $isOn
        if nsView.title != title {
            nsView.title = title
        }
        let expected: NSControl.StateValue = isOn ? .on : .off
        if nsView.state != expected {
            nsView.state = expected
        }
    }

    @MainActor
    final class Coordinator: NSObject {
        var isOn: Binding<Bool>

        init(isOn: Binding<Bool>) {
            self.isOn = isOn
        }

        @objc func toggled(_ sender: NSButton) {
            let next = sender.state == .on
            if isOn.wrappedValue != next {
                isOn.wrappedValue = next
            }
        }
    }
}

/// Reusable grouped model picker for both Bot Inspector and Create Bot Sheet.
struct LocalModelWarningBadge: View {
    let text: String

    var body: some View {
        WarningBadgeRepresentable(text: text)
            .frame(width: 18, height: 18)
    }
}

/// AppKit-backed warning badge for reliable hover/click popover hit-testing inside macOS `.inspector` ScrollViews.
private struct WarningBadgeRepresentable: NSViewRepresentable {
    let text: String

    func makeNSView(context: Context) -> WarningBadgeNSButton {
        let btn = WarningBadgeNSButton(message: text)
        return btn
    }

    func updateNSView(_ nsView: WarningBadgeNSButton, context: Context) {
        nsView.updateMessage(text)
    }
}

@MainActor
private final class WarningBadgeNSButton: NSButton, NSPopoverDelegate {
    private var message: String
    private var trackingAreaRef: NSTrackingArea?
    private let popover = NSPopover()
    private var isPinnedByClick = false

    init(message: String) {
        self.message = message
        super.init(frame: NSRect(x: 0, y: 0, width: 18, height: 18))
        isBordered = false
        bezelStyle = .inline
        imagePosition = .imageOnly
        title = ""
        focusRingType = .none
        let cfg = NSImage.SymbolConfiguration(pointSize: 11, weight: .semibold)
        if let sym = NSImage(systemSymbolName: "exclamationmark.triangle.fill", accessibilityDescription: message)?
            .withSymbolConfiguration(cfg) {
            image = sym
        }
        contentTintColor = .systemOrange
        target = self
        action = #selector(handleClick)
        setContentHuggingPriority(.required, for: .horizontal)
        setContentHuggingPriority(.required, for: .vertical)
        popover.behavior = .transient
        popover.animates = true
        popover.delegate = self
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override var intrinsicContentSize: NSSize {
        NSSize(width: 18, height: 18)
    }

    func updateMessage(_ next: String) {
        guard next != message else { return }
        message = next
        if popover.isShown {
            popover.contentViewController = makeContentViewController()
        }
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let existing = trackingAreaRef {
            removeTrackingArea(existing)
        }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeInActiveApp, .inVisibleRect],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        trackingAreaRef = area
    }

    private func makeContentViewController() -> NSViewController {
        let vc = NSViewController()
        let padding: CGFloat = 10
        let maxTextWidth: CGFloat = 240
        let label = NSTextField(wrappingLabelWithString: message)
        label.font = .systemFont(ofSize: 11.5)
        label.textColor = .labelColor
        label.preferredMaxLayoutWidth = maxTextWidth
        label.translatesAutoresizingMaskIntoConstraints = false

        let container = NSView()
        container.addSubview(label)
        NSLayoutConstraint.activate([
            label.topAnchor.constraint(equalTo: container.topAnchor, constant: padding),
            label.bottomAnchor.constraint(equalTo: container.bottomAnchor, constant: -padding),
            label.leadingAnchor.constraint(equalTo: container.leadingAnchor, constant: padding),
            label.trailingAnchor.constraint(equalTo: container.trailingAnchor, constant: -padding),
            label.widthAnchor.constraint(lessThanOrEqualToConstant: maxTextWidth),
        ])
        let fitting = container.fittingSize
        container.frame = NSRect(origin: .zero, size: NSSize(width: max(120, fitting.width), height: max(28, fitting.height)))
        vc.view = container
        vc.preferredContentSize = container.frame.size
        return vc
    }

    private func presentPopover() {
        guard window != nil else { return }
        popover.contentViewController = makeContentViewController()
        popover.show(relativeTo: bounds, of: self, preferredEdge: .maxY)
    }

    override func mouseEntered(with event: NSEvent) {
        super.mouseEntered(with: event)
        if !popover.isShown {
            presentPopover()
        }
    }

    override func mouseExited(with event: NSEvent) {
        super.mouseExited(with: event)
        if !isPinnedByClick && popover.isShown {
            popover.performClose(self)
        }
    }

    @objc private func handleClick() {
        if isPinnedByClick && popover.isShown {
            isPinnedByClick = false
            popover.performClose(self)
        } else {
            isPinnedByClick = true
            if !popover.isShown {
                presentPopover()
            }
        }
    }

    func popoverDidClose(_ notification: Notification) {
        isPinnedByClick = false
    }
}

struct ActiveToolsPreviewCard: View {
    @Bindable var store: AppStore
    let engine: EngineKind
    let model: String
    let sandbox: Bool

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let catalog = store.effectiveLocalToolsCatalog
        let isLocal = engine == .local
        let unsupported = isLocal && store.isLocalModelToolsUnsupported(storedModel: model)
        let activeCount = catalog.readOnly.count + (sandbox ? 0 : catalog.engineering.count)

        VStack(alignment: .leading, spacing: 7) {
            HStack(spacing: 6) {
                Image(systemName: "wrench.and.screwdriver")
                    .font(.system(size: 10.5))
                    .foregroundStyle(.secondary)
                Text(store.t(.inspectorActiveTools))
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                badgePill(
                    text: !isLocal
                        ? store.t(.toolsAcpBadge)
                        : unsupported
                            ? store.t(.toolsChatOnlyBadge)
                            : store.t(.toolsCountBadge, vars: ["n": "\(activeCount)"]),
                    tint: !isLocal
                        ? AgyTheme.accent(colorScheme)
                        : unsupported
                            ? .orange
                            : .secondary
                )
            }

            if !isLocal {
                HStack(alignment: .top, spacing: 6) {
                    Image(systemName: "cloud")
                        .font(.system(size: 11))
                        .foregroundStyle(AgyTheme.accent(colorScheme))
                        .padding(.top, 1)
                    Text(store.t(.toolsAcpManaged))
                        .font(.system(size: 11))
                        .foregroundStyle(.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            } else if unsupported {
                HStack(alignment: .top, spacing: 6) {
                    Image(systemName: "exclamationmark.triangle")
                        .font(.system(size: 11))
                        .foregroundStyle(.orange)
                        .padding(.top, 1)
                    Text(store.t(.toolsModelUnsupportedWarn))
                        .font(.system(size: 11))
                        .foregroundStyle(.orange)
                        .fixedSize(horizontal: false, vertical: true)
                }
            } else {
                FlowLayout(spacing: 5, fallbackWidth: 220) {
                    ForEach(catalog.readOnly) { tool in
                        toolChip(name: tool.name, icon: iconName(for: tool.name), isApprovalRequired: false)
                    }
                    if !sandbox {
                        ForEach(catalog.engineering) { tool in
                            toolChip(name: tool.name, icon: "lock.shield", isApprovalRequired: true)
                        }
                    }
                }

                Text(sandbox ? store.t(.toolsSandboxLockedHint) : store.t(.toolsApprovalCaption))
                    .font(.system(size: 10.5))
                    .foregroundStyle(sandbox ? Color.secondary : Color.orange.opacity(0.9))
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(9)
        .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: 8)
                .fill(Color.primary.opacity(0.035))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 1)
        )
    }

    private func badgePill(text: String, tint: Color) -> some View {
        Text(text)
            .font(.system(size: 10, weight: .semibold))
            .foregroundStyle(tint)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(Capsule().fill(tint.opacity(0.14)))
    }

    private func toolChip(name: String, icon: String, isApprovalRequired: Bool) -> some View {
        HStack(spacing: 3.5) {
            Image(systemName: icon)
                .font(.system(size: 9))
                .foregroundStyle(isApprovalRequired ? .orange : .secondary)
            Text(name)
                .font(.system(size: 10.5, weight: .medium, design: .monospaced))
                .foregroundStyle(isApprovalRequired ? .orange : .primary.opacity(0.86))
                .lineLimit(1)
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 3)
        .background(
            RoundedRectangle(cornerRadius: 5)
                .fill(isApprovalRequired ? Color.orange.opacity(0.12) : Color.primary.opacity(0.06))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 5)
                .strokeBorder(
                    isApprovalRequired ? Color.orange.opacity(0.30) : Color.primary.opacity(0.10),
                    lineWidth: 0.75
                )
        )
    }

    private func iconName(for toolName: String) -> String {
        switch toolName {
        case "read_file": return "doc.text"
        case "list_dir": return "folder"
        case "find_by_name", "grep_search": return "magnifyingglass"
        case "web_search", "web_fetch_detail": return "globe"
        default: return "wrench"
        }
    }
}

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
