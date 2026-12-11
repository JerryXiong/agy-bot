import Foundation
import AVFoundation
import Speech
import Observation
import os

/// Native macOS real-time dictation manager powered by Apple Speech (`SFSpeechRecognizer` + `AVAudioEngine`).
/// All Objective-C callbacks (`requestAuthorization`, `installTap`, `recognitionTask`) are isolated inside
/// non-MainActor `SpeechCaptureBridge` so Swift 6 never injects `@MainActor` executor traps on background queues,
/// and hardware input devices are verified before touching `AVAudioEngine.inputNode` (critical on Mac Studio / Mac mini
/// without a built-in microphone).
@MainActor
@Observable
public final class SpeechInputManager {
    public private(set) var isRecording: Bool = false
    public private(set) var recordingThreadId: String?
    public private(set) var elapsedSeconds: Int = 0

    private var captureBridge: SpeechCaptureBridge?
    private var timerTask: Task<Void, Never>?
    private var sessionToken: UInt64 = 0
    private var baseDraft: String = ""

    public init() {}

    public func toggle(
        threadId: String,
        currentDraft: String,
        localeIdentifier: String,
        localeUnavailableMessage: String,
        permissionDeniedMessage: String,
        noMicrophoneMessage: String,
        onDraftUpdated: @escaping @MainActor (String) -> Void,
        onError: @escaping @MainActor (String) -> Void
    ) {
        if isRecording && recordingThreadId == threadId {
            stop()
            return
        }
        stop()

        // 1. Pre-flight hardware check BEFORE touching AVAudioEngine (Mac Studio / Mac mini have no built-in mic;
        //    calling installTap on a 0-channel hardware inputNode throws an uncatchable ObjC NSException).
        guard SpeechCaptureBridge.hasAvailableAudioInputDevice() else {
            onError(noMicrophoneMessage)
            return
        }

        sessionToken &+= 1
        let activeToken = sessionToken
        baseDraft = currentDraft

        Task { @MainActor [weak self] in
            guard let self, self.sessionToken == activeToken else { return }

            let micOK = await SpeechCaptureBridge.ensureMicrophonePermission()
            guard self.sessionToken == activeToken else { return }
            guard micOK else {
                onError(permissionDeniedMessage)
                return
            }

            let speechOK = await SpeechCaptureBridge.ensureSpeechPermission()
            guard self.sessionToken == activeToken else { return }
            guard speechOK else {
                onError(permissionDeniedMessage)
                return
            }

            // Re-verify hardware input right before starting capture (e.g. headset unplugged during prompt)
            guard SpeechCaptureBridge.hasAvailableAudioInputDevice() else {
                onError(noMicrophoneMessage)
                return
            }

            self.startCapture(
                token: activeToken,
                threadId: threadId,
                localeIdentifier: localeIdentifier,
                localeUnavailableMessage: localeUnavailableMessage,
                noMicrophoneMessage: noMicrophoneMessage,
                onDraftUpdated: onDraftUpdated,
                onError: onError
            )
        }
    }

    public func stop() {
        sessionToken &+= 1
        timerTask?.cancel()
        timerTask = nil

        captureBridge?.stop()
        captureBridge = nil

        isRecording = false
        recordingThreadId = nil
        elapsedSeconds = 0
    }

    // MARK: - Capture Setup

    private func startCapture(
        token: UInt64,
        threadId: String,
        localeIdentifier: String,
        localeUnavailableMessage: String,
        noMicrophoneMessage: String,
        onDraftUpdated: @escaping @MainActor (String) -> Void,
        onError: @escaping @MainActor (String) -> Void
    ) {
        let baseSnapshot = self.baseDraft
        let bridge = SpeechCaptureBridge()

        let startResult = bridge.start(
            localeIdentifier: localeIdentifier,
            localeUnavailableMessage: localeUnavailableMessage,
            noMicrophoneMessage: noMicrophoneMessage,
            onTranscript: { [weak self] transcript in
                Task { @MainActor [weak self] in
                    guard let self, self.sessionToken == token, self.isRecording else { return }
                    let merged = Self.mergeDraft(base: baseSnapshot, transcript: transcript)
                    onDraftUpdated(merged)
                }
            },
            onFinished: { [weak self] errorMessage in
                Task { @MainActor [weak self] in
                    guard let self, self.sessionToken == token else { return }
                    let wasRecording = self.isRecording
                    self.stop()
                    if wasRecording, let errorMessage, !errorMessage.isEmpty {
                        onError(errorMessage)
                    }
                }
            }
        )

        switch startResult {
        case .success:
            self.captureBridge = bridge
            self.isRecording = true
            self.recordingThreadId = threadId
            self.elapsedSeconds = 0

            self.timerTask = Task { @MainActor [weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(1))
                    guard let self, !Task.isCancelled, self.sessionToken == token, self.isRecording else { break }
                    self.elapsedSeconds += 1
                }
            }
        case .failure(let err):
            bridge.stop()
            onError(err.localizedDescription)
        }
    }

    // MARK: - Helpers

    public static func mergeDraft(base: String, transcript: String) -> String {
        let trimmedTranscript = transcript.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedTranscript.isEmpty else { return base }
        guard !base.isEmpty else { return trimmedTranscript }
        if base.hasSuffix(" ") || base.hasSuffix("\n") || base.hasSuffix("\t") {
            return base + trimmedTranscript
        }
        if let lastScalar = base.unicodeScalars.last,
           let firstScalar = trimmedTranscript.unicodeScalars.first,
           lastScalar.isASCII, firstScalar.isASCII,
           CharacterSet.alphanumerics.contains(lastScalar),
           CharacterSet.alphanumerics.contains(firstScalar) {
            return base + " " + trimmedTranscript
        }
        return base + trimmedTranscript
    }

    public var formattedDuration: String {
        let mins = elapsedSeconds / 60
        let secs = elapsedSeconds % 60
        return String(format: "%d:%02d", mins, secs)
    }
}

private enum SpeechStartError: LocalizedError {
    case message(String)

    var errorDescription: String? {
        switch self {
        case .message(let msg): return msg
        }
    }
}

/// Strictly non-MainActor bridge owning `AVAudioEngine`, `SFSpeechRecognizer`, and all Objective-C callbacks.
/// Keeping these registrations outside `@MainActor` guarantees Swift 6 never emits main-actor executor assertions
/// on background TCC, Speech, or CoreAudio threads.
private final class SpeechCaptureBridge: @unchecked Sendable {
    private static let speechQueue: OperationQueue = {
        let q = OperationQueue()
        q.name = "com.jerryxiong.agybot.speech"
        q.maxConcurrentOperationCount = 1
        q.qualityOfService = .userInitiated
        return q
    }()

    private let stoppedLock = OSAllocatedUnfairLock(initialState: false)
    private var audioEngine: AVAudioEngine?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var speechRecognizer: SFSpeechRecognizer?

    static func hasAvailableAudioInputDevice() -> Bool {
        if AVCaptureDevice.default(for: .audio) != nil {
            return true
        }
        let session = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.microphone, .external],
            mediaType: .audio,
            position: .unspecified
        )
        return !session.devices.isEmpty
    }

    static func ensureMicrophonePermission() async -> Bool {
        switch AVCaptureDevice.authorizationStatus(for: .audio) {
        case .authorized:
            return true
        case .notDetermined:
            return await AVCaptureDevice.requestAccess(for: .audio)
        case .denied, .restricted:
            return false
        @unknown default:
            return false
        }
    }

    static func ensureSpeechPermission() async -> Bool {
        switch SFSpeechRecognizer.authorizationStatus() {
        case .authorized:
            return true
        case .notDetermined:
            return await withCheckedContinuation { continuation in
                SFSpeechRecognizer.requestAuthorization { status in
                    continuation.resume(returning: status == .authorized)
                }
            }
        case .denied, .restricted:
            return false
        @unknown default:
            return false
        }
    }

    func start(
        localeIdentifier: String,
        localeUnavailableMessage: String,
        noMicrophoneMessage: String,
        onTranscript: @escaping @Sendable (String) -> Void,
        onFinished: @escaping @Sendable (String?) -> Void
    ) -> Result<Void, SpeechStartError> {
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeIdentifier)) else {
            return .failure(.message(localeUnavailableMessage))
        }
        guard recognizer.isAvailable else {
            return .failure(.message(localeUnavailableMessage))
        }
        recognizer.queue = Self.speechQueue

        let engine = AVAudioEngine()
        let inputNode = engine.inputNode

        // Check HARDWARE inputFormat (not just outputFormat, which returns a dummy 44.1kHz/2ch format when no mic exists!)
        let hwInputFormat = inputNode.inputFormat(forBus: 0)
        let nodeOutputFormat = inputNode.outputFormat(forBus: 0)
        guard hwInputFormat.sampleRate > 0, hwInputFormat.channelCount > 0,
              nodeOutputFormat.sampleRate > 0, nodeOutputFormat.channelCount > 0 else {
            return .failure(.message(noMicrophoneMessage))
        }

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        request.taskHint = .dictation

        stoppedLock.withLock { $0 = false }

        inputNode.removeTap(onBus: 0)
        // Passing format: nil lets AVAudioEngine match the live hardware node format safely
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: nil) { [weak self, request] buffer, _ in
            guard let self else { return }
            let isStopped = self.stoppedLock.withLock { $0 }
            guard !isStopped else { return }
            request.append(buffer)
        }

        engine.prepare()
        do {
            try engine.start()
        } catch {
            stoppedLock.withLock { $0 = true }
            inputNode.removeTap(onBus: 0)
            return .failure(.message("Microphone capture failed: \(error.localizedDescription)"))
        }

        self.speechRecognizer = recognizer
        self.audioEngine = engine
        self.recognitionRequest = request

        self.recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
            guard let self else { return }
            let isStopped = self.stoppedLock.withLock { $0 }
            guard !isStopped else { return }

            if let text = result?.bestTranscription.formattedString, !text.isEmpty {
                onTranscript(text)
            }
            if result?.isFinal == true {
                onFinished(nil)
            } else if let error {
                let nsErr = error as NSError
                // Ignore benign cancellation / silence timeout codes
                let isBenign = nsErr.code == 216 || nsErr.code == 203 || nsErr.code == 1110
                onFinished(isBenign ? nil : error.localizedDescription)
            }
        }

        return .success(())
    }

    func stop() {
        let alreadyStopped = stoppedLock.withLock { state -> Bool in
            let prev = state
            state = true
            return prev
        }
        if alreadyStopped && audioEngine == nil && recognitionTask == nil {
            return
        }

        if let engine = audioEngine {
            engine.inputNode.removeTap(onBus: 0)
            if engine.isRunning {
                engine.stop()
            }
        }
        audioEngine = nil

        recognitionRequest?.endAudio()
        recognitionRequest = nil

        recognitionTask?.cancel()
        recognitionTask = nil
        speechRecognizer = nil
    }
}
