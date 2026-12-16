import SwiftUI
import UIKit
import AgyBotCore

/// Grok-style root shell: full-screen chat canvas + swipeable left drawer + keyboard-aware bottom composer.
struct RootDrawerShellView: View {
    @Bindable var store: AppStore
    @Bindable var speech: IOSSpeechManager
    let imageCache: IOSImageCache

    @Environment(\.colorScheme) private var colorScheme
    @FocusState private var isInputFocused: Bool
    @State private var isDrawerOpen = false
    @State private var dragTranslation: CGFloat = 0
    @State private var showQuickSwitcher = false
    @State private var showSettings = false

    private var activeThreadId: String {
        store.selectedThreadId ?? store.selectedEntity?.id ?? "chief"
    }

    var body: some View {
        GeometryReader { geo in
            let drawerWidth = min(geo.size.width * 0.82, 328)
            let rawOffset = isDrawerOpen
                ? max(-drawerWidth, min(0, dragTranslation))
                : max(-drawerWidth, min(0, -drawerWidth + max(0, dragTranslation)))
            let openProgress = max(0, min(1, (drawerWidth + rawOffset) / drawerWidth))

            ZStack(alignment: .leading) {
                // Primary full-screen chat canvas
                VStack(spacing: 0) {
                    TopBarView(
                        store: store,
                        imageCache: imageCache,
                        onToggleDrawer: { toggleDrawer() },
                        onOpenQuickSwitcher: {
                            dismissKeyboard()
                            showQuickSwitcher = true
                        }
                    )

                    IOSChatView(
                        store: store,
                        imageCache: imageCache,
                        onStarterPrompt: { prompt in
                            store.composerDrafts[activeThreadId] = prompt
                            Task { await store.sendCurrentMessage(mode: .queue) }
                        },
                        onOpenPairing: {
                            dismissKeyboard()
                            store.showOnboardingSheet = true
                        }
                    )
                }
                .background(IOSTheme.canvasBackground(colorScheme))
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    if store.activeProfile != nil || !store.entities.isEmpty {
                        VStack(spacing: 0) {
                            IOSPermissionBannerStack(store: store, threadId: activeThreadId)
                            IOSComposerView(
                                store: store,
                                speech: speech,
                                isInputFocused: $isInputFocused
                            )
                        }
                        .background(
                            LinearGradient(
                                colors: [
                                    IOSTheme.canvasBackground(colorScheme).opacity(0),
                                    IOSTheme.canvasBackground(colorScheme).opacity(0.82),
                                    IOSTheme.canvasBackground(colorScheme),
                                ],
                                startPoint: .top,
                                endPoint: .bottom
                            )
                            .ignoresSafeArea(edges: .bottom)
                        )
                    }
                }
                .offset(x: openProgress * drawerWidth * 0.25)

                // Dimmed scrim when drawer is open or dragging
                if openProgress > 0.01 {
                    Color.black
                        .opacity(0.38 * openProgress)
                        .ignoresSafeArea()
                        .onTapGesture {
                            closeDrawer()
                        }
                }

                // Left slide-out drawer
                DrawerSidebarView(
                    store: store,
                    imageCache: imageCache,
                    onCloseDrawer: { closeDrawer() },
                    onOpenSettings: {
                        closeDrawer()
                        showSettings = true
                    },
                    onOpenPairing: {
                        closeDrawer()
                        store.showOnboardingSheet = true
                    }
                )
                .frame(width: drawerWidth)
                .offset(x: rawOffset)
                .shadow(color: .black.opacity(0.28 * openProgress), radius: 14, x: 4)
            }
            .gesture(
                DragGesture(minimumDistance: 16, coordinateSpace: .local)
                    .onChanged { value in
                        let horizontal = abs(value.translation.width) > abs(value.translation.height) * 1.2
                        guard horizontal else { return }
                        if isDrawerOpen {
                            dragTranslation = value.translation.width
                        } else if value.startLocation.x <= 34 && value.translation.width > 0 {
                            dismissKeyboard()
                            dragTranslation = value.translation.width
                        }
                    }
                    .onEnded { value in
                        if isDrawerOpen {
                            let shouldClose = value.translation.width < -drawerWidth * 0.32 || value.predictedEndTranslation.width < -drawerWidth * 0.55
                            withAnimation(.spring(response: 0.28, dampingFraction: 0.88)) {
                                isDrawerOpen = !shouldClose
                                dragTranslation = 0
                            }
                        } else if value.startLocation.x <= 34 {
                            let shouldOpen = value.translation.width > drawerWidth * 0.28 || value.predictedEndTranslation.width > drawerWidth * 0.55
                            withAnimation(.spring(response: 0.28, dampingFraction: 0.88)) {
                                isDrawerOpen = shouldOpen
                                dragTranslation = 0
                            }
                        } else {
                            dragTranslation = 0
                        }
                    }
            )
            .overlay(alignment: .top) {
                if let toast = store.toastMessage, !toast.isEmpty {
                    Text(toast)
                        .font(.system(size: 13, weight: .medium))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Capsule().fill(Color.black.opacity(0.82)))
                        .padding(.top, 64)
                        .transition(.move(edge: .top).combined(with: .opacity))
                        .allowsHitTesting(false)
                }
            }
        }
        .sheet(isPresented: $store.showOnboardingSheet) {
            IOSPairingSheet(store: store)
        }
        .sheet(isPresented: $showQuickSwitcher) {
            QuickSwitcherSheet(store: store, imageCache: imageCache)
        }
        .sheet(isPresented: $showSettings) {
            IOSSettingsSheet(
                store: store,
                onOpenPairing: { store.showOnboardingSheet = true }
            )
        }
        .fullScreenCover(
            isPresented: Binding(
                get: { store.lightboxImagePath != nil },
                set: { if !$0 { store.lightboxImagePath = nil } }
            )
        ) {
            if let path = store.lightboxImagePath {
                IOSImageLightbox(
                    absPath: path,
                    client: store.currentAPIClient(),
                    imageCache: imageCache,
                    onClose: { store.lightboxImagePath = nil }
                )
            }
        }
    }

    private func toggleDrawer() {
        dismissKeyboard()
        withAnimation(.spring(response: 0.28, dampingFraction: 0.88)) {
            isDrawerOpen.toggle()
            dragTranslation = 0
        }
    }

    private func closeDrawer() {
        withAnimation(.spring(response: 0.26, dampingFraction: 0.9)) {
            isDrawerOpen = false
            dragTranslation = 0
        }
    }

    private func dismissKeyboard() {
        isInputFocused = false
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }
}
