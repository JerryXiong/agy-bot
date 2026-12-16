import Foundation
@preconcurrency import AVFoundation
import Speech
import Observation
import os

/// Native iOS real-time tap-to-dictate manager powered by Apple Speech + AVAudioSession.
@MainActor
@Observable
final class IOSSpeechManager {
    private(set) var isRecording: Bool = false
    private(set) var recordingThreadId: String?
    private(set) var elapsedSeconds: Int = 0
    private(set) var audioLevel: Float = 0

    private var captureBridge: IOSSpeechCaptureBridge?
    private var timerTask: Task<Void, Never>?
    private var sessionToken: UInt64 = 0
    private var baseDraft: String = ""

    init() {}

    func toggle(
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

        sessionToken &+= 1
        let activeToken = sessionToken
        baseDraft = currentDraft

        Task { @MainActor [weak self] in
            guard let self, self.sessionToken == activeToken else { return }

            let micOK = await IOSSpeechCaptureBridge.ensureMicrophonePermission()
            guard self.sessionToken == activeToken else { return }
            guard micOK else {
                onError(permissionDeniedMessage)
                return
            }

            let speechOK = await IOSSpeechCaptureBridge.ensureSpeechPermission()
            guard self.sessionToken == activeToken else { return }
            guard speechOK else {
                onError(permissionDeniedMessage)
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

    func stop() {
        sessionToken &+= 1
        timerTask?.cancel()
        timerTask = nil

        captureBridge?.stop()
        captureBridge = nil

        isRecording = false
        recordingThreadId = nil
        elapsedSeconds = 0
        audioLevel = 0
    }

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
        let bridge = IOSSpeechCaptureBridge()

        let startResult = bridge.start(
            localeIdentifier: localeIdentifier,
            localeUnavailableMessage: localeUnavailableMessage,
            noMicrophoneMessage: noMicrophoneMessage,
            onAudioLevel: { [weak self] level in
                Task { @MainActor [weak self] in
                    guard let self, self.sessionToken == token, self.isRecording else { return }
                    self.audioLevel = (self.audioLevel * 0.55) + (level * 0.45)
                }
            },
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
            self.audioLevel = 0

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

    static func mergeDraft(base: String, transcript: String) -> String {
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

    var formattedDuration: String {
        let mins = elapsedSeconds / 60
        let secs = elapsedSeconds % 60
        return String(format: "%d:%02d", mins, secs)
    }
}

private enum IOSSpeechStartError: LocalizedError {
    case message(String)

    var errorDescription: String? {
        switch self {
        case .message(let msg): return msg
        }
    }
}

private final class IOSSpeechCaptureBridge: @unchecked Sendable {
    private static let speechQueue: OperationQueue = {
        let q = OperationQueue()
        q.name = "com.jerryxiong.agybot.ios.speech"
        q.maxConcurrentOperationCount = 1
        q.qualityOfService = .userInitiated
        return q
    }()

    private let stoppedLock = OSAllocatedUnfairLock(initialState: false)
    private var audioEngine: AVAudioEngine?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var speechRecognizer: SFSpeechRecognizer?

    static func ensureMicrophonePermission() async -> Bool {
        switch AVAudioApplication.shared.recordPermission {
        case .granted:
            return true
        case .undetermined:
            return await withCheckedContinuation { continuation in
                AVAudioApplication.requestRecordPermission { granted in
                    continuation.resume(returning: granted)
                }
            }
        case .denied:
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
        onAudioLevel: @escaping @Sendable (Float) -> Void,
        onTranscript: @escaping @Sendable (String) -> Void,
        onFinished: @escaping @Sendable (String?) -> Void
    ) -> Result<Void, IOSSpeechStartError> {
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: localeIdentifier)),
              recognizer.isAvailable else {
            return .failure(.message(localeUnavailableMessage))
        }
        recognizer.queue = Self.speechQueue

        let audioSession = AVAudioSession.sharedInstance()
        do {
            try audioSession.setCategory(
                .playAndRecord,
                mode: .measurement,
                options: [.duckOthers, .defaultToSpeaker, .allowBluetoothHFP]
            )
            try audioSession.setActive(true, options: .notifyOthersOnDeactivation)
        } catch {
            return .failure(.message("Audio session error: \(error.localizedDescription)"))
        }

        let engine = AVAudioEngine()
        let inputNode = engine.inputNode
        let hwInputFormat = inputNode.inputFormat(forBus: 0)
        guard hwInputFormat.sampleRate > 0, hwInputFormat.channelCount > 0 else {
            try? audioSession.setActive(false, options: .notifyOthersOnDeactivation)
            return .failure(.message(noMicrophoneMessage))
        }

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        request.taskHint = .dictation

        stoppedLock.withLock { $0 = false }

        inputNode.removeTap(onBus: 0)
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: nil) { [weak self, request] buffer, _ in
            guard let self else { return }
            let isStopped = self.stoppedLock.withLock { $0 }
            guard !isStopped else { return }
            request.append(buffer)

            if let channelData = buffer.floatChannelData?[0] {
                let frameLength = Int(buffer.frameLength)
                if frameLength > 0 {
                    var sum: Float = 0
                    for i in stride(from: 0, to: frameLength, by: 4) {
                        let sample = channelData[i]
                        sum += sample * sample
                    }
                    let count = Float(max(1, (frameLength + 3) / 4))
                    let rms = sqrt(sum / count)
                    let normalized = min(1.0, max(0.0, rms * 14.0))
                    onAudioLevel(normalized)
                }
            }
        }

        engine.prepare()
        do {
            try engine.start()
        } catch {
            stoppedLock.withLock { $0 = true }
            inputNode.removeTap(onBus: 0)
            try? audioSession.setActive(false, options: .notifyOthersOnDeactivation)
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

        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
