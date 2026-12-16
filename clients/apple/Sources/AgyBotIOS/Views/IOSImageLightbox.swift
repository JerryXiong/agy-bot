import SwiftUI
import UIKit
import AgyBotCore

/// Full-screen pinch-to-zoom lightbox with native ShareLink export.
struct IOSImageLightbox: View {
    let absPath: String
    let client: AgyBotAPIClient?
    let imageCache: IOSImageCache
    let onClose: () -> Void

    @State private var image: UIImage?
    @State private var isLoading = true
    @State private var scale: CGFloat = 1.0
    @State private var lastScale: CGFloat = 1.0

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            if let image {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .scaleEffect(scale)
                    .gesture(
                        MagnifyGesture()
                            .onChanged { value in
                                let next = lastScale * value.magnification
                                scale = min(max(1.0, next), 5.0)
                            }
                            .onEnded { _ in
                                lastScale = scale
                                if scale < 1.05 {
                                    withAnimation(.spring(duration: 0.25)) {
                                        scale = 1.0
                                        lastScale = 1.0
                                    }
                                }
                            }
                    )
                    .onTapGesture(count: 2) {
                        withAnimation(.spring(duration: 0.25)) {
                            if scale > 1.2 {
                                scale = 1.0
                                lastScale = 1.0
                            } else {
                                scale = 2.4
                                lastScale = 2.4
                            }
                        }
                    }
                    .padding(.horizontal, 8)
            } else if isLoading {
                ProgressView()
                    .tint(.white)
                    .scaleEffect(1.2)
            } else {
                VStack(spacing: 10) {
                    Image(systemName: "photo.badge.exclamationmark")
                        .font(.system(size: 36))
                        .foregroundStyle(.white.opacity(0.7))
                    Text(URL(fileURLWithPath: absPath).lastPathComponent)
                        .font(.caption)
                        .foregroundStyle(.white.opacity(0.6))
                }
            }

            VStack {
                HStack {
                    Button {
                        onClose()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(.white)
                            .frame(width: 36, height: 36)
                            .background(Circle().fill(.white.opacity(0.16)))
                    }
                    Spacer()
                    if let image {
                        ShareLink(item: Image(uiImage: image), preview: SharePreview("Agy Bot Image", image: Image(uiImage: image))) {
                            Image(systemName: "square.and.arrow.up")
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(.white)
                                .frame(width: 36, height: 36)
                                .background(Circle().fill(.white.opacity(0.16)))
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 12)
                Spacer()
            }
        }
        .task(id: absPath) {
            isLoading = true
            if let cached = imageCache.cachedMedia(absPath: absPath) {
                image = cached
            } else {
                image = await imageCache.loadMedia(absPath: absPath, client: client)
            }
            isLoading = false
        }
    }
}
