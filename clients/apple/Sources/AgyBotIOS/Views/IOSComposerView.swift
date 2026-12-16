import SwiftUI
import UIKit
import PhotosUI
import UniformTypeIdentifiers
import AgyBotCore

/// Grok-style floating rounded bottom composer with attachments, @mention, /slash, tap-to-dictate mic, and send/stop.
struct IOSComposerView: View {
    @Bindable var store: AppStore
    @Bindable var speech: IOSSpeechManager
    @FocusState.Binding var isInputFocused: Bool

    @Environment(\.colorScheme) private var colorScheme
    @State private var selectedPhotoItems: [PhotosPickerItem] = []
    @State private var showPhotoPicker = false
    @State private var showCameraPicker = false
    @State private var showFileImporter = false

    private var threadId: String {
        store.selectedThreadId ?? store.selectedEntity?.id ?? "chief"
    }

    private var draftBinding: Binding<String> {
        Binding(
            get: { store.composerDrafts[threadId] ?? "" },
            set: { store.composerDrafts[threadId] = $0 }
        )
    }

    private var currentDraft: String {
        store.composerDrafts[threadId] ?? ""
    }

    private var hasActiveRun: Bool {
        store.runningThreadIds.contains(threadId)
    }

    private var isRecordingHere: Bool {
        speech.isRecording && speech.recordingThreadId == threadId
    }

    private var canSend: Bool {
        let hasText = !currentDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return (hasText || !store.pendingAttachments.isEmpty) && store.currentAPIClient() != nil
    }

    private var slashSuggestions: [SlashCommand] {
        let trimmed = currentDraft.trimmingCharacters(in: .whitespaces)
        guard trimmed.hasPrefix("/"), !trimmed.contains("\n"), !trimmed.contains(" ") else { return [] }
        let kind = store.selectedEntity?.kind ?? .chief
        return SlashCommandCatalog.matching(query: trimmed, entityKind: kind, hasActiveRun: hasActiveRun)
    }

    private var mentionSuggestions: [Entity] {
        guard let selected = store.selectedEntity, selected.kind == .group else { return [] }
        guard let atRange = currentDraft.range(of: "@", options: .backwards) else { return [] }
        let afterAt = String(currentDraft[atRange.upperBound...])
        guard !afterAt.contains(" ") && !afterAt.contains("\n") else { return [] }
        let q = afterAt.lowercased()
        let members = selected.members.compactMap { store.entity(for: $0) }
        return q.isEmpty ? members : members.filter { $0.name.lowercased().contains(q) }
    }

    var body: some View {
        VStack(spacing: 8) {
            if !store.pendingAttachments.isEmpty {
                pendingAttachmentsStrip
            }

            if !mentionSuggestions.isEmpty {
                mentionStrip
            } else if !slashSuggestions.isEmpty {
                slashStrip
            }

            if isRecordingHere {
                HStack(spacing: 8) {
                    Circle()
                        .fill(Color.red)
                        .frame(width: 8, height: 8)
                        .scaleEffect(1.0 + CGFloat(speech.audioLevel) * 0.6)
                    Text("\(store.t(.iosVoiceListening)) \(speech.formattedDuration)")
                        .font(.system(size: 12, weight: .semibold, design: .monospaced))
                        .foregroundStyle(.red)
                    Spacer()
                    Text(store.t(.iosVoiceTapToStop))
                        .font(.system(size: 11.5))
                        .foregroundStyle(IOSTheme.subtleText(colorScheme))
                }
                .padding(.horizontal, 16)
            }

            // Grok Bot detached circular "+" + floating pill input capsule
            HStack(alignment: .bottom, spacing: 10) {
                Menu {
                    if UIImagePickerController.isSourceTypeAvailable(.camera) {
                        Button {
                            showCameraPicker = true
                        } label: {
                            Label(store.t(.iosAttachCamera), systemImage: "camera")
                        }
                    }
                    Button {
                        showPhotoPicker = true
                    } label: {
                        Label(store.t(.iosAttachPhotos), systemImage: "photo.on.rectangle")
                    }
                    Button {
                        showFileImporter = true
                    } label: {
                        Label(store.t(.iosAttachFiles), systemImage: "doc")
                    }
                } label: {
                    Group {
                        if store.isUploadingAttachment {
                            ProgressView().scaleEffect(0.8)
                        } else {
                            Image(systemName: "plus")
                                .font(.system(size: 18, weight: .medium))
                        }
                    }
                    .foregroundStyle(.primary)
                    .frame(width: 42, height: 42)
                    .background(
                        Circle()
                            .fill(IOSTheme.floatingControlBg(colorScheme))
                            .shadow(color: IOSTheme.floatingControlShadow(colorScheme), radius: 8, y: 2)
                    )
                    .overlay(
                        Circle()
                            .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 0.75)
                    )
                }
                .disabled(store.currentAPIClient() == nil || store.isUploadingAttachment)

                HStack(alignment: .bottom, spacing: 6) {
                    TextField(placeholderText, text: draftBinding, axis: .vertical)
                        .font(.system(size: 16))
                        .lineLimit(1...6)
                        .focused($isInputFocused)
                        .padding(.leading, 16)
                        .padding(.vertical, 9)

                    // Tap-to-dictate Mic button
                    Button {
                        IOSHaptics.impact(.light)
                        let locale = store.speechLocale.resolvedLocaleIdentifier(uiLanguage: store.language)
                        speech.toggle(
                            threadId: threadId,
                            currentDraft: currentDraft,
                            localeIdentifier: locale,
                            localeUnavailableMessage: store.t(.voiceLocaleUnavailable, vars: ["locale": locale]),
                            permissionDeniedMessage: store.t(.voicePermissionDenied),
                            noMicrophoneMessage: store.t(.iosVoiceNoMic),
                            onDraftUpdated: { updated in
                                store.composerDrafts[threadId] = updated
                            },
                            onError: { err in
                                store.showToast(err)
                            }
                        )
                    } label: {
                        Image(systemName: isRecordingHere ? "waveform" : "mic.fill")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(isRecordingHere ? .white : IOSTheme.subtleText(colorScheme))
                            .frame(width: 34, height: 34)
                            .background(
                                Circle()
                                    .fill(isRecordingHere ? Color.red : IOSTheme.elevatedSurface(colorScheme))
                                    .scaleEffect(isRecordingHere ? 1.0 + CGFloat(speech.audioLevel) * 0.18 : 1.0)
                            )
                    }
                    .buttonStyle(.plain)

                    // Send / Stop action button (appears cleanly when ready or active)
                    if hasActiveRun && !canSend {
                        Button {
                            IOSHaptics.impact(.medium)
                            if let active = store.activeRuns(for: threadId).first {
                                Task { await store.cancelRun(active.runId) }
                            }
                        } label: {
                            Image(systemName: "stop.fill")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(Circle().fill(Color.primary))
                        }
                        .buttonStyle(.plain)
                    } else if canSend {
                        Button {
                            send(mode: .queue)
                        } label: {
                            Image(systemName: "arrow.up")
                                .font(.system(size: 15, weight: .bold))
                                .foregroundStyle(.white)
                                .frame(width: 34, height: 34)
                                .background(Circle().fill(IOSTheme.accent(colorScheme)))
                        }
                        .buttonStyle(.plain)
                        .disabled(store.isSending)
                        .contextMenu {
                            if hasActiveRun {
                                Button {
                                    send(mode: .interrupt)
                                } label: {
                                    Label(store.t(.iosInterruptSend), systemImage: "bolt.fill")
                                }
                            }
                        }
                    }
                }
                .padding(.trailing, 5)
                .padding(.vertical, 4)
                .frame(minHeight: 44)
                .background(
                    RoundedRectangle(cornerRadius: 24, style: .continuous)
                        .fill(IOSTheme.floatingControlBg(colorScheme))
                        .shadow(color: IOSTheme.floatingControlShadow(colorScheme), radius: 10, y: 2)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 24, style: .continuous)
                        .strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 0.75)
                )
            }
            .padding(.horizontal, 14)
            .padding(.top, 6)
            .padding(.bottom, 10)
        }
        .photosPicker(isPresented: $showPhotoPicker, selection: $selectedPhotoItems, maxSelectionCount: 5, matching: .images)
        .onChange(of: selectedPhotoItems) { _, newItems in
            guard !newItems.isEmpty else { return }
            let items = newItems
            selectedPhotoItems = []
            Task {
                for item in items {
                    if let data = try? await item.loadTransferable(type: Data.self) {
                        let name = "photo_\(Int(Date().timeIntervalSince1970)).jpg"
                        await store.uploadAttachment(data: data, filename: name, mimeType: "image/jpeg")
                    }
                }
            }
        }
        .sheet(isPresented: $showCameraPicker) {
            IOSCameraPicker { image in
                if let data = image.jpegData(compressionQuality: 0.85) {
                    let name = "camera_\(Int(Date().timeIntervalSince1970)).jpg"
                    Task { await store.uploadAttachment(data: data, filename: name, mimeType: "image/jpeg") }
                }
            }
            .ignoresSafeArea()
        }
        .fileImporter(
            isPresented: $showFileImporter,
            allowedContentTypes: [.item],
            allowsMultipleSelection: true
        ) { result in
            guard case .success(let urls) = result else { return }
            Task {
                for url in urls.prefix(5) {
                    let accessed = url.startAccessingSecurityScopedResource()
                    defer { if accessed { url.stopAccessingSecurityScopedResource() } }
                    if let data = try? Data(contentsOf: url) {
                        let mime = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
                        await store.uploadAttachment(data: data, filename: url.lastPathComponent, mimeType: mime)
                    }
                }
            }
        }
    }

    private func send(mode: MessageSendMode) {
        if isRecordingHere {
            speech.stop()
        }
        IOSHaptics.impact(.light)
        Task { await store.sendCurrentMessage(mode: mode) }
    }

    private var placeholderText: String {
        guard let entity = store.selectedEntity else { return store.t(.composerChiefPlaceholder) }
        switch entity.kind {
        case .chief: return store.t(.composerChiefPlaceholder)
        case .group: return store.t(.composerGroupPlaceholder, vars: ["name": entity.name])
        case .bot: return store.t(.composerBotPlaceholder, vars: ["name": entity.name])
        }
    }

    private var pendingAttachmentsStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(store.pendingAttachments) { att in
                    HStack(spacing: 6) {
                        Image(systemName: att.isImage ? "photo" : "doc.fill")
                            .font(.system(size: 12))
                            .foregroundStyle(IOSTheme.accent(colorScheme))
                        Text(att.name)
                            .font(.system(size: 12, weight: .medium))
                            .lineLimit(1)
                        Button {
                            store.removePendingAttachment(id: att.id)
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.system(size: 14))
                                .foregroundStyle(IOSTheme.subtleText(colorScheme))
                        }
                        .buttonStyle(.plain)
                    }
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(
                        Capsule().fill(IOSTheme.elevatedSurface(colorScheme))
                    )
                    .overlay(
                        Capsule().strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 1)
                    )
                }
            }
            .padding(.horizontal, 14)
        }
    }

    private var mentionStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(mentionSuggestions) { member in
                    Button {
                        if let atRange = currentDraft.range(of: "@", options: .backwards) {
                            let prefix = String(currentDraft[..<atRange.lowerBound])
                            store.composerDrafts[threadId] = "\(prefix)@\(member.name) "
                        }
                    } label: {
                        Text("@\(member.name)")
                            .font(.system(size: 13, weight: .semibold))
                            .padding(.horizontal, 11)
                            .padding(.vertical, 6)
                            .background(Capsule().fill(IOSTheme.elevatedSurface(colorScheme)))
                            .overlay(Capsule().strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 14)
        }
    }

    private var slashStrip: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(slashSuggestions) { cmd in
                    Button {
                        IOSHaptics.impact(.light)
                        store.composerDrafts[threadId] = ""
                        Task { await store.executeSlashCommand(cmd, in: threadId) }
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: cmd.iconName)
                                .font(.system(size: 12))
                            Text(cmd.trigger)
                                .font(.system(size: 13, weight: .semibold, design: .monospaced))
                        }
                        .padding(.horizontal, 11)
                        .padding(.vertical, 6)
                        .background(Capsule().fill(IOSTheme.elevatedSurface(colorScheme)))
                        .overlay(Capsule().strokeBorder(IOSTheme.hairline(colorScheme), lineWidth: 1))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 14)
        }
    }
}

private struct IOSCameraPicker: UIViewControllerRepresentable {
    let onImage: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ uiViewController: UIImagePickerController, context: Context) {}

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: IOSCameraPicker
        init(_ parent: IOSCameraPicker) { self.parent = parent }

        func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            if let img = info[.originalImage] as? UIImage {
                parent.onImage(img)
            }
            parent.dismiss()
        }

        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            parent.dismiss()
        }
    }
}
