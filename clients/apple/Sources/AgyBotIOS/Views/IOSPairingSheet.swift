import SwiftUI
import UIKit
@preconcurrency import AVFoundation
import AgyBotCore

/// iPhone onboarding & pairing sheet: primary QR scanner + deep-link confirm + collapsible manual entry.
struct IOSPairingSheet: View {
    @Bindable var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var colorScheme

    enum ManualTab: Int, CaseIterable {
        case pairingCode
        case pairingURI
        case accessToken
    }

    @State private var showScanner = false
    @State private var showManual = false
    @State private var manualTab: ManualTab = .pairingCode

    @State private var pairingURI = ""
    @State private var serverURL = ""
    @State private var pairingCode = ""
    @State private var deviceName = UIDevice.current.name
    @State private var profileName = ""
    @State private var accessToken = ""
    @State private var isConnecting = false
    @State private var errorMsg: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 18) {
                    if case .authRequired(let reason) = store.connectionStatus {
                        Text(reason ?? store.t(.authRevokedNotice))
                            .font(.system(size: 13))
                            .foregroundStyle(.orange)
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(RoundedRectangle(cornerRadius: 12).fill(Color.orange.opacity(0.12)))
                    }

                    // Deep-linked or scanned URI confirmation card
                    if let initial = store.onboardingInitialURI {
                        VStack(alignment: .leading, spacing: 10) {
                            HStack(spacing: 8) {
                                Image(systemName: "checkmark.seal.fill")
                                    .foregroundStyle(.green)
                                Text(initial.hostName ?? initial.baseURL)
                                    .font(.system(size: 15, weight: .semibold))
                            }
                            Text(initial.baseURL)
                                .font(.system(size: 12, design: .monospaced))
                                .foregroundStyle(.secondary)
                            TextField(store.t(.fieldDeviceName), text: $deviceName)
                                .textFieldStyle(.roundedBorder)

                            Button {
                                pairWithParsed(initial)
                            } label: {
                                HStack {
                                    if isConnecting { ProgressView().tint(.white) }
                                    Text(store.t(.iosConfirmPairBtn))
                                        .font(.system(size: 15, weight: .semibold))
                                }
                                .foregroundStyle(.white)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 12)
                                .background(Capsule().fill(IOSTheme.accent(colorScheme)))
                            }
                            .buttonStyle(.plain)
                            .disabled(isConnecting)
                        }
                        .padding(16)
                        .background(RoundedRectangle(cornerRadius: 16).fill(IOSTheme.elevatedSurface(colorScheme)))
                    } else {
                        // Hero QR Scanner CTA
                        VStack(spacing: 14) {
                            IOSBrandMarkView(size: 52)
                            Text(store.t(.iosScanQrTitle))
                                .font(.system(size: 18, weight: .bold))
                            Text(store.t(.iosScanQrHint))
                                .font(.system(size: 13.5))
                                .foregroundStyle(IOSTheme.subtleText(colorScheme))
                                .multilineTextAlignment(.center)

                            Button {
                                IOSHaptics.impact(.medium)
                                errorMsg = nil
                                showScanner = true
                            } label: {
                                Label(store.t(.iosScanQrTitle), systemImage: "qrcode.viewfinder")
                                    .font(.system(size: 15.5, weight: .semibold))
                                    .foregroundStyle(.white)
                                    .frame(maxWidth: .infinity)
                                    .padding(.vertical, 13)
                                    .background(Capsule().fill(IOSTheme.accent(colorScheme)))
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(20)
                        .background(
                            RoundedRectangle(cornerRadius: 20, style: .continuous)
                                .fill(IOSTheme.elevatedSurface(colorScheme))
                        )
                    }

                    // Collapsible manual entry
                    DisclosureGroup(store.t(.iosManualConnectToggle), isExpanded: $showManual) {
                        VStack(alignment: .leading, spacing: 12) {
                            Picker("", selection: $manualTab) {
                                Text(store.t(.connectTabCode)).tag(ManualTab.pairingCode)
                                Text(store.t(.connectTabUri)).tag(ManualTab.pairingURI)
                                Text(store.t(.connectTabToken)).tag(ManualTab.accessToken)
                            }
                            .pickerStyle(.segmented)
                            .padding(.top, 8)

                            switch manualTab {
                            case .pairingCode:
                                TextField("https://your-mac.ts.net:8790", text: $serverURL)
                                    .textFieldStyle(.roundedBorder)
                                    .keyboardType(.URL)
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled()
                                TextField("XXXX-XXXX-XXXX", text: $pairingCode)
                                    .textFieldStyle(.roundedBorder)
                                    .textInputAutocapitalization(.characters)
                                    .autocorrectionDisabled()
                                TextField(store.t(.fieldDeviceName), text: $deviceName)
                                    .textFieldStyle(.roundedBorder)

                            case .pairingURI:
                                TextField("agybot://pair?v=1&url=...&code=...", text: $pairingURI)
                                    .textFieldStyle(.roundedBorder)
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled()
                                TextField(store.t(.fieldDeviceName), text: $deviceName)
                                    .textFieldStyle(.roundedBorder)

                            case .accessToken:
                                TextField("Mac Studio (Tailscale)", text: $profileName)
                                    .textFieldStyle(.roundedBorder)
                                TextField("https://your-mac.ts.net:8790", text: $serverURL)
                                    .textFieldStyle(.roundedBorder)
                                    .keyboardType(.URL)
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled()
                                SecureField("agy_tok_...", text: $accessToken)
                                    .textFieldStyle(.roundedBorder)
                                    .textInputAutocapitalization(.never)
                                    .autocorrectionDisabled()
                            }

                            Button {
                                submitManual()
                            } label: {
                                HStack {
                                    if isConnecting { ProgressView().tint(.white) }
                                    Text(manualTab == .accessToken ? store.t(.connectNow) : store.t(.pairAndConnect))
                                        .font(.system(size: 14.5, weight: .semibold))
                                }
                                .foregroundStyle(.white)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 11)
                                .background(Capsule().fill(IOSTheme.accent(colorScheme)))
                            }
                            .buttonStyle(.plain)
                            .disabled(isConnecting)
                        }
                    }
                    .padding(16)
                    .background(
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .fill(IOSTheme.elevatedSurface(colorScheme))
                    )

                    if let errorMsg {
                        Text(errorMsg)
                            .font(.system(size: 13))
                            .foregroundStyle(.red)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .padding(16)
            }
            .navigationTitle(store.t(.connectTitle))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if !store.profiles.isEmpty {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(store.t(.close)) {
                            store.onboardingInitialURI = nil
                            dismiss()
                        }
                    }
                }
            }
        }
        .fullScreenCover(isPresented: $showScanner) {
            QRScannerModalView(
                deniedMessage: store.t(.iosScanQrCameraDenied),
                closeLabel: store.t(.close),
                hintLabel: store.t(.iosScanQrHint),
                onScanned: { code in
                    showScanner = false
                    handleScannedString(code)
                }
            )
        }
    }

    private func handleScannedString(_ raw: String) {
        do {
            let parsed = try PairingURIParser.parse(raw)
            IOSHaptics.notify(.success)
            pairWithParsed(parsed)
        } catch {
            IOSHaptics.notify(.error)
            errorMsg = error.localizedDescription
        }
    }

    private func pairWithParsed(_ parsed: ParsedPairingURI) {
        isConnecting = true
        errorMsg = nil
        Task {
            do {
                _ = try await store.pairAndAddProfile(
                    baseURLString: parsed.baseURL,
                    pairingCode: parsed.code,
                    deviceName: deviceName,
                    profileName: parsed.hostName
                )
                IOSHaptics.notify(.success)
                dismiss()
            } catch {
                IOSHaptics.notify(.error)
                errorMsg = error.localizedDescription
            }
            isConnecting = false
        }
    }

    private func submitManual() {
        isConnecting = true
        errorMsg = nil
        Task {
            do {
                switch manualTab {
                case .pairingCode:
                    _ = try await store.pairAndAddProfile(
                        baseURLString: serverURL,
                        pairingCode: pairingCode,
                        deviceName: deviceName
                    )
                case .pairingURI:
                    let parsed = try PairingURIParser.parse(pairingURI)
                    _ = try await store.pairAndAddProfile(
                        baseURLString: parsed.baseURL,
                        pairingCode: parsed.code,
                        deviceName: deviceName,
                        profileName: parsed.hostName
                    )
                case .accessToken:
                    _ = try await store.addManualProfile(
                        name: profileName,
                        baseURLString: serverURL,
                        token: accessToken
                    )
                }
                IOSHaptics.notify(.success)
                dismiss()
            } catch {
                IOSHaptics.notify(.error)
                errorMsg = error.localizedDescription
            }
            isConnecting = false
        }
    }
}

private struct QRScannerModalView: View {
    let deniedMessage: String
    let closeLabel: String
    let hintLabel: String
    let onScanned: (String) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var authGranted: Bool?
    @State private var torchOn = false
    @State private var cameraError: String?

    init(
        deniedMessage: String,
        closeLabel: String,
        hintLabel: String,
        onScanned: @escaping (String) -> Void
    ) {
        self.deniedMessage = deniedMessage
        self.closeLabel = closeLabel
        self.hintLabel = hintLabel
        self.onScanned = onScanned
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            _authGranted = State(initialValue: true)
        case .denied, .restricted:
            _authGranted = State(initialValue: false)
        case .notDetermined:
            _authGranted = State(initialValue: nil)
        @unknown default:
            _authGranted = State(initialValue: false)
        }
    }

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()

            if authGranted == true {
                if let cameraError {
                    VStack(spacing: 14) {
                        Image(systemName: "video.slash.fill")
                            .font(.system(size: 38))
                            .foregroundStyle(.white.opacity(0.75))
                        Text(cameraError)
                            .font(.system(size: 14))
                            .foregroundStyle(.white)
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 32)
                    }
                } else {
                    AVQRScannerRepresentable(
                        torchOn: torchOn,
                        onCode: onScanned,
                        onError: { err in
                            cameraError = err
                        }
                    )
                    .ignoresSafeArea()

                    // Subtle dim cutout + crisp viewfinder frame
                    ZStack {
                        Color.black.opacity(0.35)
                            .ignoresSafeArea()
                            .mask(
                                ZStack {
                                    Rectangle()
                                    RoundedRectangle(cornerRadius: 24, style: .continuous)
                                        .frame(width: 244, height: 244)
                                        .blendMode(.destinationOut)
                                }
                                .compositingGroup()
                            )

                        RoundedRectangle(cornerRadius: 24, style: .continuous)
                            .strokeBorder(Color.white.opacity(0.92), lineWidth: 2.5)
                            .frame(width: 244, height: 244)
                    }
                    .allowsHitTesting(false)
                }
            } else if authGranted == false {
                VStack(spacing: 14) {
                    Image(systemName: "camera.fill")
                        .font(.system(size: 38))
                        .foregroundStyle(.white.opacity(0.75))
                    Text(deniedMessage)
                        .font(.system(size: 14))
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 32)
                }
            } else {
                ProgressView().tint(.white)
            }

            VStack {
                HStack {
                    Button {
                        dismiss()
                    } label: {
                        Text(closeLabel)
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 14)
                            .padding(.vertical, 8)
                            .background(Capsule().fill(.black.opacity(0.55)))
                    }
                    Spacer()
                    if authGranted == true && cameraError == nil {
                        Button {
                            torchOn.toggle()
                        } label: {
                            Image(systemName: torchOn ? "flashlight.on.fill" : "flashlight.off.fill")
                                .font(.system(size: 16))
                                .foregroundStyle(.white)
                                .frame(width: 38, height: 38)
                                .background(Circle().fill(.black.opacity(0.55)))
                        }
                    }
                }
                .padding(.horizontal, 16)
                .padding(.top, 14)

                Spacer()

                Text(hintLabel)
                    .font(.system(size: 13))
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 24)
                    .padding(.vertical, 10)
                    .background(RoundedRectangle(cornerRadius: 14).fill(.black.opacity(0.55)))
                    .padding(.horizontal, 24)
                    .padding(.bottom, 32)
            }
        }
        .task {
            if authGranted == nil {
                authGranted = await AVCaptureDevice.requestAccess(for: .video)
            }
        }
    }
}

private struct AVQRScannerRepresentable: UIViewRepresentable {
    let torchOn: Bool
    let onCode: (String) -> Void
    let onError: (String?) -> Void

    func makeUIView(context: Context) -> CameraScannerUIView {
        let view = CameraScannerUIView()
        view.configure(onCode: onCode, onError: onError)
        return view
    }

    func updateUIView(_ uiView: CameraScannerUIView, context: Context) {
        uiView.setTorch(torchOn)
    }

    static func dismantleUIView(_ uiView: CameraScannerUIView, coordinator: ()) {
        uiView.stop()
    }
}

private final class CameraScannerUIView: UIView {
    override class var layerClass: AnyClass {
        AVCaptureVideoPreviewLayer.self
    }

    private var videoPreviewLayer: AVCaptureVideoPreviewLayer {
        layer as! AVCaptureVideoPreviewLayer
    }

    private let runner = QRSessionRunner()
    private var lastTorchOn = false

    func configure(
        onCode: @escaping @MainActor (String) -> Void,
        onError: @escaping @MainActor (String?) -> Void
    ) {
        backgroundColor = .black
        videoPreviewLayer.session = runner.session
        videoPreviewLayer.videoGravity = .resizeAspectFill
        runner.onCode = onCode
        runner.onError = onError
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window != nil {
            runner.startIfNeeded()
        } else {
            runner.stop()
        }
    }

    func setTorch(_ on: Bool) {
        guard on != lastTorchOn else { return }
        lastTorchOn = on
        runner.setTorch(on)
    }

    func stop() {
        runner.stop()
    }
}

private final class QRSessionRunner: NSObject, AVCaptureMetadataOutputObjectsDelegate, @unchecked Sendable {
    let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "com.jerryxiong.agybot.qrscanner")
    private var didConfigure = false
    private var didEmitCode = false
    private var observerTokens: [NSObjectProtocol] = []

    var onCode: (@MainActor (String) -> Void)?
    var onError: (@MainActor (String?) -> Void)?

    func startIfNeeded() {
        installObserversIfNeeded()
        sessionQueue.async { [weak self] in
            guard let self else { return }
            if !self.didConfigure {
                self.didConfigure = true
                if let err = self.configureSession() {
                    let callback = self.onError
                    Task { @MainActor in
                        callback?(err)
                    }
                    return
                }
            }
            if !self.session.isRunning {
                self.session.startRunning()
            }
            if self.session.isInterrupted {
                let callback = self.onError
                Task { @MainActor in
                    callback?("Camera is currently in use (e.g. Continuity Camera or iPhone Mirroring).")
                }
            }
        }
    }

    func stop() {
        removeObservers()
        sessionQueue.async { [weak self] in
            guard let self else { return }
            if self.session.isRunning {
                self.session.stopRunning()
            }
        }
    }

    func setTorch(_ on: Bool) {
        sessionQueue.async {
            guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
                ?? AVCaptureDevice.default(for: .video),
                  device.hasTorch else { return }
            try? device.lockForConfiguration()
            device.torchMode = on ? .on : .off
            device.unlockForConfiguration()
        }
    }

    private func configureSession() -> String? {
        session.beginConfiguration()
        defer { session.commitConfiguration() }

        if session.canSetSessionPreset(.high) {
            session.sessionPreset = .high
        }

        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
            ?? AVCaptureDevice.default(for: .video) else {
            return "Camera unavailable on this device or session."
        }
        guard let input = try? AVCaptureDeviceInput(device: device),
              session.canAddInput(input) else {
            return "Unable to access camera input."
        }
        session.addInput(input)

        let output = AVCaptureMetadataOutput()
        guard session.canAddOutput(output) else {
            return "Unable to configure QR metadata output."
        }
        session.addOutput(output)
        output.setMetadataObjectsDelegate(self, queue: DispatchQueue.main)
        if output.availableMetadataObjectTypes.contains(.qr) {
            output.metadataObjectTypes = [.qr]
        }
        return nil
    }

    private func installObserversIfNeeded() {
        guard observerTokens.isEmpty else { return }
        let nc = NotificationCenter.default

        let runtimeErr = nc.addObserver(
            forName: AVCaptureSession.runtimeErrorNotification,
            object: session,
            queue: .main
        ) { [weak self] note in
            guard let self else { return }
            let err = (note.userInfo?[AVCaptureSessionErrorKey] as? NSError)?.localizedDescription
                ?? "Camera session encountered a runtime error."
            let callback = self.onError
            Task { @MainActor in
                callback?(err)
            }
        }

        let interrupted = nc.addObserver(
            forName: AVCaptureSession.wasInterruptedNotification,
            object: session,
            queue: .main
        ) { [weak self] note in
            guard let self else { return }
            let reason = note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int
            let msg: String
            if reason == AVCaptureSession.InterruptionReason.videoDeviceInUseByAnotherClient.rawValue {
                msg = "Camera is in use by another app or iPhone Mirroring."
            } else {
                msg = "Camera session interrupted. Close and retry."
            }
            let callback = self.onError
            Task { @MainActor in
                callback?(msg)
            }
        }

        let ended = nc.addObserver(
            forName: AVCaptureSession.interruptionEndedNotification,
            object: session,
            queue: .main
        ) { [weak self] _ in
            guard let self else { return }
            let callback = self.onError
            Task { @MainActor in
                callback?(nil)
            }
        }

        observerTokens = [runtimeErr, interrupted, ended]
    }

    private func removeObservers() {
        let nc = NotificationCenter.default
        for token in observerTokens {
            nc.removeObserver(token)
        }
        observerTokens.removeAll()
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        guard !didEmitCode,
              let obj = metadataObjects.first as? AVMetadataMachineReadableCodeObject,
              let value = obj.stringValue, !value.isEmpty else { return }
        didEmitCode = true
        stop()
        let callback = onCode
        Task { @MainActor in
            callback?(value)
        }
    }
}
