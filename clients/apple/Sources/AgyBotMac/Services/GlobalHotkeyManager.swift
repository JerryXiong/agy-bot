import Foundation
import Carbon
import AgyBotCore

/// System-wide global hotkey via Carbon RegisterEventHotKey (zero Accessibility permissions required).
@MainActor
final class GlobalHotkeyManager {
    static let shared = GlobalHotkeyManager()

    private var hotKeyRef: EventHotKeyRef?
    private var eventHandlerRef: EventHandlerRef?
    private var onTrigger: (@MainActor () -> Void)?

    private static let hotKeySignature: OSType = 0x41475942 // 'AGYB'
    private static let hotKeyId: UInt32 = 1

    private init() {}

    func configure(preset: HotkeyPreset, onTrigger: @escaping @MainActor () -> Void) {
        self.onTrigger = onTrigger
        unregister()

        let keyCode: UInt32
        let modifiers: UInt32
        switch preset {
        case .optionSpace:
            keyCode = UInt32(kVK_Space)
            modifiers = UInt32(optionKey)
        case .commandShiftA:
            keyCode = UInt32(kVK_ANSI_A)
            modifiers = UInt32(cmdKey | shiftKey)
        case .disabled:
            return
        }

        ensureEventHandlerInstalled()
        let hkId = EventHotKeyID(signature: Self.hotKeySignature, id: Self.hotKeyId)
        var ref: EventHotKeyRef?
        let status = RegisterEventHotKey(
            keyCode,
            modifiers,
            hkId,
            GetEventDispatcherTarget(),
            0,
            &ref
        )
        if status == noErr {
            hotKeyRef = ref
        }
    }

    func unregister() {
        if let ref = hotKeyRef {
            UnregisterEventHotKey(ref)
            hotKeyRef = nil
        }
    }

    private func ensureEventHandlerInstalled() {
        guard eventHandlerRef == nil else { return }
        var eventSpec = EventTypeSpec(
            eventClass: OSType(kEventClassKeyboard),
            eventKind: UInt32(kEventHotKeyPressed)
        )
        let selfPtr = Unmanaged.passUnretained(self).toOpaque()
        var handlerRef: EventHandlerRef?
        let status = InstallEventHandler(
            GetEventDispatcherTarget(),
            { _, eventRef, userData -> OSStatus in
                guard let eventRef, let userData else { return OSStatus(eventNotHandledErr) }
                var hkId = EventHotKeyID()
                let err = GetEventParameter(
                    eventRef,
                    EventParamName(kEventParamDirectObject),
                    EventParamType(typeEventHotKeyID),
                    nil,
                    MemoryLayout<EventHotKeyID>.size,
                    nil,
                    &hkId
                )
                guard err == noErr, hkId.signature == GlobalHotkeyManager.hotKeySignature else {
                    return OSStatus(eventNotHandledErr)
                }
                let manager = Unmanaged<GlobalHotkeyManager>.fromOpaque(userData).takeUnretainedValue()
                Task { @MainActor in
                    manager.onTrigger?()
                }
                return noErr
            },
            1,
            &eventSpec,
            selfPtr,
            &handlerRef
        )
        if status == noErr {
            eventHandlerRef = handlerRef
        }
    }
}
