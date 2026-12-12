import SwiftUI
import AgyBotCore

struct MainSplitView: View {
    @Bindable var store: AppStore
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        ZStack(alignment: .bottom) {
            NavigationSplitView {
                RosterSidebarView(store: store)
                    .navigationSplitViewColumnWidth(min: 230, ideal: 268, max: 340)
            } detail: {
                if let entity = store.selectedEntity {
                    ChatPaneView(store: store, entity: entity)
                        .inspector(isPresented: $store.showInspector) {
                            BotInspectorView(store: store, entity: entity)
                                .inspectorColumnWidth(min: 270, ideal: 310, max: 380)
                        }
                } else {
                    emptyDetailView
                }
            }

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
