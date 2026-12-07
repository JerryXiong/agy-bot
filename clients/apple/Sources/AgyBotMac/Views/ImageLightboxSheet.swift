import SwiftUI
import AppKit
import AgyBotCore

struct ImageLightboxSheet: View {
    let absPath: String
    let client: AgyBotAPIClient?
    @Bindable var store: AppStore

    @Environment(\.dismiss) private var dismiss
    @State private var image: NSImage?
    @State private var failed = false

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 10) {
                Text(URL(fileURLWithPath: absPath).lastPathComponent)
                    .font(.system(size: 13, weight: .semibold))
                    .lineLimit(1)
                if let img = image {
                    Text("\(Int(img.size.width)) × \(Int(img.size.height))")
                        .font(.system(size: 11, design: .monospaced))
                        .foregroundStyle(.secondary)
                }
                Spacer()
                Button(store.t(.copyPath)) {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(absPath, forType: .string)
                    store.showToast(store.t(.copied))
                }
                .buttonStyle(.bordered)
                .controlSize(.small)

                if FileManager.default.fileExists(atPath: absPath) {
                    Button(store.t(.revealInFinder)) {
                        NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: absPath)])
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }

                Button(store.t(.close)) { dismiss() }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                    .keyboardShortcut(.cancelAction)
            }
            .padding(12)

            Divider()

            ZStack {
                Color.black.opacity(0.88)
                if let image {
                    Image(nsImage: image)
                        .resizable()
                        .scaledToFit()
                        .padding(18)
                } else if failed {
                    Text("Failed to load image")
                        .foregroundStyle(.secondary)
                } else {
                    ProgressView()
                }
            }
            .frame(minWidth: 640, minHeight: 460)
        }
        .task(id: absPath) {
            let loaded = await AuthenticatedImageCache.shared.loadMedia(absPath: absPath, client: client)
            image = loaded
            failed = loaded == nil
        }
    }
}
