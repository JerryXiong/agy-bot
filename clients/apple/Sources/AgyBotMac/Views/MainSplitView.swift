import SwiftUI
import AppKit
import AgyBotCore

struct MainSplitView: View {
    @Bindable var store: AppStore
    @Environment(\.colorScheme) private var colorScheme
    @State private var columnVisibility: NavigationSplitViewVisibility = .all

    private func toggleSidebar() {
        withAnimation(.easeInOut(duration: 0.2)) {
            columnVisibility = (columnVisibility == .detailOnly) ? .all : .detailOnly
        }
    }

    var body: some View {
        ZStack(alignment: .bottom) {
            NavigationSplitView(columnVisibility: $columnVisibility) {
                RosterSidebarView(store: store, toggleSidebar: toggleSidebar)
                    .navigationSplitViewColumnWidth(min: 230, ideal: 268, max: 340)
            } detail: {
                if let entity = store.selectedEntity {
                    ChatPaneView(
                        store: store,
                        entity: entity,
                        isSidebarCollapsed: columnVisibility == .detailOnly,
                        toggleSidebar: toggleSidebar
                    )
                    .inspector(isPresented: $store.showInspector) {
                        BotInspectorView(store: store, entity: entity)
                            .inspectorColumnWidth(min: 270, ideal: 310, max: 380)
                    }
                } else {
                    emptyDetailView
                        .ignoresSafeArea(.container, edges: .top)
                }
            }
            .toolbar(removing: .sidebarToggle)
            .toolbar(.hidden, for: .windowToolbar)
            .background(MainWindowChromeConfigurator())

            if let toast = store.toastMessage {
                Text(toast)
                    .font(.system(size: 12.5, weight: .medium))
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 8)
                    .background(Capsule().fill(Color.black.opacity(0.82)))
                    .padding(.bottom, 22)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(.easeInOut(duration: 0.2), value: store.toastMessage)
        .sheet(isPresented: $store.showOnboardingSheet) {
            ConnectionOnboardingSheet(store: store)
        }
        .sheet(isPresented: $store.showCreateSheet) {
            CreateEntitySheet(store: store)
        }
        .sheet(
            isPresented: Binding(
                get: { store.lightboxImagePath != nil },
                set: { if !$0 { store.lightboxImagePath = nil } }
            )
        ) {
            if let path = store.lightboxImagePath {
                ImageLightboxSheet(absPath: path, client: store.currentAPIClient(), store: store)
            }
        }
    }

    private var emptyDetailView: some View {
        VStack(spacing: 14) {
            AgyBrandMarkView(size: 58)
            Text(store.t(.appName))
                .font(.title2.weight(.semibold))
            switch store.connectionStatus {
            case .probing, .connecting:
                ProgressView(
                    store.isStartingManagedSidecar
                        ? store.t(.startingManagedSidecar)
                        : store.t(.probingLocal)
                )
            case .authRequired(let reason):
                Text(reason ?? store.t(.authRevokedNotice))
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: 360)
                Button(store.t(.pairAndConnect)) {
                    store.showOnboardingSheet = true
                }
                .buttonStyle(.borderedProminent)
            case .offline(let reason):
                Text(reason)
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: 360)
                Button(store.t(.addServer)) {
                    store.showOnboardingSheet = true
                }
                .buttonStyle(.borderedProminent)
            default:
                EmptyView()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(AgyTheme.canvasBackground(colorScheme))
    }
}

struct WindowDragArea: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView {
        DragHandleNSView()
    }

    func updateNSView(_ nsView: NSView, context: Context) {}

    private final class DragHandleNSView: NSView {
        override var mouseDownCanMoveWindow: Bool { true }
        override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
        override func mouseDown(with event: NSEvent) {
            window?.performDrag(with: event)
        }
    }
}

private struct MainWindowChromeConfigurator: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView {
        ChromeObserverView()
    }

    func updateNSView(_ nsView: NSView, context: Context) {
        (nsView as? ChromeObserverView)?.applyChrome()
    }

    private final class ChromeObserverView: NSView {
        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            applyChrome()
            Task { @MainActor [weak self] in
                self?.applyChrome()
            }
        }

        func applyChrome() {
            guard let window else { return }
            let isMainWindow = window.identifier?.rawValue == "main"
                || (window.styleMask.contains(.fullSizeContentView) && !window.isSheet)
            guard isMainWindow else { return }
            window.titlebarAppearsTransparent = true
            window.titlebarSeparatorStyle = .none
            if window.toolbar != nil {
                window.toolbar = nil
            }
        }
    }
}
