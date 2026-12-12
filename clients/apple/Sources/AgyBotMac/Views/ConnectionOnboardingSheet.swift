import SwiftUI
import AgyBotCore

struct ConnectionOnboardingSheet: View {
    @Bindable var store: AppStore
    @Environment(\.dismiss) private var dismiss

    enum Tab: Int, CaseIterable {
        case pairingURI
        case pairingCode
        case accessToken
        case localhost
    }

    @State private var tab: Tab = .pairingCode
    @State private var pairingURI = ""
    @State private var serverURL = ""
    @State private var pairingCode = ""
    @State private var deviceName = Host.current().localizedName ?? "Mac"
    @State private var accessToken = ""
    @State private var profileName = ""
    @State private var localURL = "http://127.0.0.1:8790"
    @State private var isConnecting = false
    @State private var errorMsg: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Image(systemName: "link.circle.fill")
                    .font(.system(size: 28))
                    .foregroundStyle(.blue)
                VStack(alignment: .leading, spacing: 2) {
                    Text(store.t(.connectTitle))
                        .font(.headline)
                    Text(store.t(.connectSubtitle))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                Spacer()
                if !store.profiles.isEmpty {
                    Button(store.t(.close)) { dismiss() }
                        .buttonStyle(.plain)
                        .foregroundStyle(.secondary)
                }
            }

            if case .authRequired(let reason) = store.connectionStatus {
                Text(reason ?? store.t(.authRevokedNotice))
                    .font(.caption)
                    .foregroundStyle(.orange)
                    .padding(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(RoundedRectangle(cornerRadius: 8).fill(Color.orange.opacity(0.12)))
            }

            Picker("", selection: $tab) {
                Text(store.t(.connectTabCode)).tag(Tab.pairingCode)
                Text(store.t(.connectTabUri)).tag(Tab.pairingURI)
                Text(store.t(.connectTabToken)).tag(Tab.accessToken)
                Text(store.t(.connectTabLocal)).tag(Tab.localhost)
            }
            .pickerStyle(.segmented)

            Group {
                switch tab {
                case .pairingURI:
                    VStack(alignment: .leading, spacing: 8) {
                        Text(store.t(.fieldPairingUri)).font(.caption).foregroundStyle(.secondary)
                        TextField("agybot://pair?v=1&url=...&code=...", text: $pairingURI)
                            .textFieldStyle(.roundedBorder)
                            .font(.system(size: 12, design: .monospaced))
                        Text(store.t(.fieldDeviceName)).font(.caption).foregroundStyle(.secondary)
                        TextField("", text: $deviceName).textFieldStyle(.roundedBorder)
                    }

                case .pairingCode:
                    VStack(alignment: .leading, spacing: 8) {
                        Text(store.t(.fieldServerUrl)).font(.caption).foregroundStyle(.secondary)
                        TextField("https://your-mac.ts.net:8790", text: $serverURL)
                            .textFieldStyle(.roundedBorder)
                            .font(.system(size: 12, design: .monospaced))
                        Text(store.t(.fieldPairingCode)).font(.caption).foregroundStyle(.secondary)
                        TextField("XXXX-XXXX-XXXX", text: $pairingCode)
                            .textFieldStyle(.roundedBorder)
                            .font(.system(size: 13, weight: .semibold, design: .monospaced))
                        Text(store.t(.fieldDeviceName)).font(.caption).foregroundStyle(.secondary)
                        TextField("", text: $deviceName).textFieldStyle(.roundedBorder)
                    }

                case .accessToken:
                    VStack(alignment: .leading, spacing: 8) {
                        Text(store.t(.fieldProfileName)).font(.caption).foregroundStyle(.secondary)
                        TextField("Mac Studio (Tailscale)", text: $profileName).textFieldStyle(.roundedBorder)
                        Text(store.t(.fieldServerUrl)).font(.caption).foregroundStyle(.secondary)
                        TextField("https://your-mac.ts.net:8790", text: $serverURL)
                            .textFieldStyle(.roundedBorder)
                            .font(.system(size: 12, design: .monospaced))
                        Text(store.t(.fieldAccessToken)).font(.caption).foregroundStyle(.secondary)
                        SecureField("agy_tok_...", text: $accessToken)
                            .textFieldStyle(.roundedBorder)
                            .font(.system(size: 12, design: .monospaced))
                    }

                case .localhost:
                    VStack(alignment: .leading, spacing: 8) {
                        Text(store.t(.fieldServerUrl)).font(.caption).foregroundStyle(.secondary)
                        TextField("http://127.0.0.1:8790", text: $localURL)
                            .textFieldStyle(.roundedBorder)
                            .font(.system(size: 12, design: .monospaced))
                    }
                }
            }

            if let errorMsg {
                Text(errorMsg)
                    .font(.caption)
                    .foregroundStyle(.red)
                    .fixedSize(horizontal: false, vertical: true)
            }

            HStack {
                Spacer()
                if isConnecting {
                    ProgressView().controlSize(.small)
                }
                Button(tab == .pairingCode || tab == .pairingURI ? store.t(.pairAndConnect) : store.t(.connectNow)) {
                    Task { await submit() }
                }
                .buttonStyle(.borderedProminent)
                .keyboardShortcut(.defaultAction)
                .disabled(isConnecting)
            }
        }
        .padding(20)
        .frame(width: 460)
        .onAppear {
            if let incoming = store.onboardingInitialURI {
                tab = .pairingCode
                serverURL = incoming.baseURL
                pairingCode = incoming.code
                if let h = incoming.hostName { profileName = h }
            }
        }
    }

    private func submit() async {
        errorMsg = nil
        isConnecting = true
        defer { isConnecting = false }

        do {
            switch tab {
            case .pairingURI:
                let parsed = try PairingURIParser.parse(pairingURI)
                _ = try await store.pairAndAddProfile(
                    baseURLString: parsed.baseURL,
                    pairingCode: parsed.code,
                    deviceName: deviceName,
                    profileName: parsed.hostName
                )
            case .pairingCode:
                _ = try await store.pairAndAddProfile(
                    baseURLString: serverURL,
                    pairingCode: pairingCode,
                    deviceName: deviceName,
                    profileName: profileName.isEmpty ? nil : profileName
                )
            case .accessToken:
                _ = try await store.addManualProfile(
                    name: profileName,
                    baseURLString: serverURL,
                    token: accessToken
                )
            case .localhost:
                _ = try await store.addManualProfile(
                    name: store.t(.connectLocalTitle),
                    baseURLString: localURL,
                    token: nil
                )
            }
            dismiss()
        } catch {
            errorMsg = error.localizedDescription
        }
    }
}
