import SwiftUI
import AppKit
import AgyBotCore

enum AgyTheme {
    // Grok / Linear minimalist adaptive palette
    static func canvasBackground(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: "#0C1017") : Color(hex: "#FFFFFF")
    }

    static func elevatedSurface(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: "#151C28") : Color(hex: "#F5F7FA")
    }

    static func composerSurface(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: "#141B26") : Color(hex: "#F7F8FA")
    }

    /// Grok-inspired refined neutral user bubble (snug, readable, never loud)
    static func userBubble(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: "#1E2A3D") : Color(hex: "#EEF2F7")
    }

    static func userBubbleText(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: "#F1F5F9") : Color(hex: "#0F172A")
    }

    static func userBubbleBorder(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color.white.opacity(0.08) : Color.black.opacity(0.06)
    }

    static func codeBackground(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: "#090D14") : Color(hex: "#F8FAFC")
    }

    static func codeHeader(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: "#121824") : Color(hex: "#EEF2F6")
    }

    static func hairline(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color.white.opacity(0.08) : Color.black.opacity(0.08)
    }

    static func accent(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color(hex: "#38BDF8") : Color(hex: "#2563EB")
    }

    static func subtleText(_ scheme: ColorScheme) -> Color {
        scheme == .dark ? Color.white.opacity(0.5) : Color.black.opacity(0.46)
    }

    static func syntaxColor(for kind: SyntaxTokenKind, scheme: ColorScheme) -> Color {
        if scheme == .dark {
            switch kind {
            case .plain: return Color(hex: "#E6EDF3")
            case .keyword: return Color(hex: "#FF7B72")
            case .string: return Color(hex: "#A5D6FF")
            case .comment: return Color(hex: "#8B949E")
            case .number: return Color(hex: "#79C0FF")
            case .typeName: return Color(hex: "#FFA657")
            case .property: return Color(hex: "#7EE787")
            }
        } else {
            switch kind {
            case .plain: return Color(hex: "#1F2328")
            case .keyword: return Color(hex: "#CF222E")
            case .string: return Color(hex: "#0A3069")
            case .comment: return Color(hex: "#6E7781")
            case .number: return Color(hex: "#0550AE")
            case .typeName: return Color(hex: "#953800")
            case .property: return Color(hex: "#116329")
            }
        }
    }
}

/// Custom vector Agy Bot brand mark (Antigravity floating "A" prism + orbital ring, zero paper plane).
struct AgyBrandMarkView: View {
    var size: CGFloat = 44
    var monochrome: Bool = false

    var body: some View {
        Canvas { ctx, canvasSize in
            let s = min(canvasSize.width, canvasSize.height)
            let scale = s / 512.0

            func pt(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
                CGPoint(x: x * scale, y: y * scale)
            }

            if !monochrome {
                let bgRect = CGRect(x: 36 * scale, y: 36 * scale, width: 440 * scale, height: 440 * scale)
                let bgPath = Path(roundedRect: bgRect, cornerRadius: 108 * scale)
                ctx.fill(
                    bgPath,
                    with: .linearGradient(
                        Gradient(colors: [Color(hex: "#1B2947"), Color(hex: "#070B14")]),
                        startPoint: pt(120, 60),
                        endPoint: pt(420, 460)
                    )
                )
                ctx.stroke(
                    bgPath,
                    with: .linearGradient(
                        Gradient(colors: [Color(hex: "#7DD3FC").opacity(0.65), Color(hex: "#2DD4BF").opacity(0.5)]),
                        startPoint: pt(56, 44),
                        endPoint: pt(456, 468)
                    ),
                    lineWidth: max(1, 4 * scale)
                )
            }

            // Left & right A-prism wings
            var leftWing = Path()
            leftWing.move(to: pt(256, 106))
            leftWing.addLine(to: pt(144, 382))
            leftWing.addLine(to: pt(208, 382))
            leftWing.addLine(to: pt(256, 266))
            leftWing.closeSubpath()

            var rightWing = Path()
            rightWing.move(to: pt(256, 106))
            rightWing.addLine(to: pt(368, 382))
            rightWing.addLine(to: pt(304, 382))
            rightWing.addLine(to: pt(256, 266))
            rightWing.closeSubpath()

            var diamond = Path()
            diamond.move(to: pt(256, 312))
            diamond.addLine(to: pt(282, 344))
            diamond.addLine(to: pt(256, 376))
            diamond.addLine(to: pt(230, 344))
            diamond.closeSubpath()

            if monochrome {
                ctx.fill(leftWing, with: .foreground)
                var shaded = ctx
                shaded.opacity = 0.75
                shaded.fill(rightWing, with: .foreground)
                ctx.fill(diamond, with: .foreground)
            } else {
                ctx.fill(
                    leftWing,
                    with: .linearGradient(
                        Gradient(colors: [Color(hex: "#E0F2FE"), Color(hex: "#38BDF8"), Color(hex: "#2563EB")]),
                        startPoint: pt(256, 106),
                        endPoint: pt(180, 382)
                    )
                )
                ctx.fill(
                    rightWing,
                    with: .linearGradient(
                        Gradient(colors: [Color(hex: "#C7D2FE"), Color(hex: "#6366F1"), Color(hex: "#3730A3")]),
                        startPoint: pt(256, 106),
                        endPoint: pt(340, 382)
                    )
                )
                ctx.fill(
                    diamond,
                    with: .linearGradient(
                        Gradient(colors: [Color(hex: "#67E8F9"), Color(hex: "#2DD4BF")]),
                        startPoint: pt(256, 312),
                        endPoint: pt(256, 376)
                    )
                )

                // Front orbital arc & nodes
                var orbit = Path()
                orbit.addEllipse(in: CGRect(x: 92 * scale, y: 196 * scale, width: 328 * scale, height: 120 * scale))
                let rotatedOrbit = orbit.applying(
                    CGAffineTransform(translationX: -256 * scale, y: -256 * scale)
                        .concatenating(CGAffineTransform(rotationAngle: -22 * .pi / 180))
                        .concatenating(CGAffineTransform(translationX: 256 * scale, y: 256 * scale))
                )
                ctx.stroke(
                    rotatedOrbit,
                    with: .linearGradient(
                        Gradient(colors: [Color(hex: "#38BDF8").opacity(0.6), Color(hex: "#34D399").opacity(0.9)]),
                        startPoint: pt(104, 318),
                        endPoint: pt(408, 194)
                    ),
                    lineWidth: max(1.2, 8 * scale)
                )

                let n1 = CGRect(x: (404 - 16) * scale, y: (197 - 16) * scale, width: 32 * scale, height: 32 * scale)
                let n2 = CGRect(x: (109 - 13) * scale, y: (315 - 13) * scale, width: 26 * scale, height: 26 * scale)
                ctx.fill(Path(ellipseIn: n1), with: .color(Color(hex: "#34D399")))
                ctx.fill(Path(ellipseIn: n2), with: .color(Color(hex: "#38BDF8")))
            }
        }
        .frame(width: size, height: size)
    }
}

extension Color {
    init(hex: String) {
        let cleaned = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int: UInt64 = 0
        Scanner(string: cleaned).scanHexInt64(&int)
        let r, g, b: Double
        if cleaned.count == 6 {
            r = Double((int >> 16) & 0xFF) / 255.0
            g = Double((int >> 8) & 0xFF) / 255.0
            b = Double(int & 0xFF) / 255.0
        } else {
            r = 0.37; g = 0.71; b = 0.97
        }
        self.init(.sRGB, red: r, green: g, blue: b, opacity: 1.0)
    }
}

extension AppAppearance {
    var preferredColorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}
