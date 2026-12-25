import SwiftUI
import AppKit
import UniformTypeIdentifiers
import AgyBotCore

struct GrokImportView: View {
    @Bindable var store: AppStore

    @State private var step: Int = 1
    @State private var promptLang: String = "zh"
    @State private var promptText: String = ""
    @State private var promptsCache: [String: String] = [:]
    @State private var rawInput: String = ""
    @State private var loadedFilename: String?
    @State private var isLoadingPrompt = false
    @State private var isParsing = false
    @State private var isCommitting = false
    @State private var errorMessage: String?
    @State private var copiedPrompt = false
    @State private var copyResetTask: Task<Void, Never>?

    @State private var previewFormat: String = ""
    @State private var previewWarnings: [String] = []
    @State private var previewItems: [GrokImportItem] = []

    private var isConnected: Bool {
        store.currentAPIClient() != nil
    }

    private var selectedImportCount: Int {
        previewItems.filter { $0.selected && $0.conflictAction != "skip" }.count
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            headerBar

            if !isConnected {
                offlineBanner
            }

            if let errorMessage, !errorMessage.isEmpty {
                HStack(spacing: 8) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .foregroundStyle(.red)
                    Text(errorMessage)
                        .font(.system(size: 12))
                        .foregroundStyle(.red)
                    Spacer()
                }
                .padding(10)
                .background(Color.red.opacity(0.08))
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Color.red.opacity(0.25)))
            }

            if step == 1 {
                stepOneView
            } else {
                stepTwoView
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .onAppear {
            promptLang = store.language.resolvedCode == "zh" ? "zh" : "en"
            Task { await loadPrompt(for: promptLang) }
        }
    }

    private var headerBar: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(store.t(.grokImportTitle))
                        .font(.system(size: 15, weight: .semibold))
                    Text(store.t(.grokImportSubtitle))
                        .font(.system(size: 12))
                        .foregroundStyle(.secondary)
                }
                Spacer()
            }

            HStack(spacing: 8) {
                stepPill(store.t(.grokImportStep1), active: step == 1)
                stepPill(store.t(.grokImportStep2), active: step == 2)
                Spacer()
            }
        }
    }

    private func stepPill(_ title: String, active: Bool) -> some View {
        Text(title)
            .font(.system(size: 11.5, weight: .medium))
            .foregroundStyle(active ? Color.accentColor : Color.secondary)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(active ? Color.accentColor.opacity(0.12) : Color.primary.opacity(0.05))
            .clipShape(Capsule())
            .overlay(
                Capsule().strokeBorder(active ? Color.accentColor.opacity(0.35) : Color.primary.opacity(0.10))
            )
    }

    private var offlineBanner: some View {
        HStack(spacing: 8) {
            Image(systemName: "wifi.slash")
                .foregroundStyle(.orange)
            Text(store.t(.grokImportOfflineHint))
                .font(.system(size: 12))
                .foregroundStyle(.secondary)
            Spacer()
        }
        .padding(10)
        .background(Color.orange.opacity(0.08))
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }

    private var stepOneView: some View {
        VStack(alignment: .leading, spacing: 10) {
            ScrollView(.vertical) {
                VStack(alignment: .leading, spacing: 10) {
                    // Export Prompt Box
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(alignment: .top, spacing: 8) {
                            VStack(alignment: .leading, spacing: 2) {
                                Text(store.t(.grokImportPromptHeading))
                                    .font(.system(size: 12.5, weight: .semibold))
                                Text(store.t(.grokImportPromptHint))
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(.secondary)
                            }
                            Spacer(minLength: 8)
                            Picker("", selection: $promptLang) {
                                Text(store.t(.grokImportPromptLangZh)).tag("zh")
                                Text(store.t(.grokImportPromptLangEn)).tag("en")
                            }
                            .labelsHidden()
                            .pickerStyle(.segmented)
                            .frame(width: 170)
                            .onChange(of: promptLang) { _, next in
                                Task { await loadPrompt(for: next) }
                            }
                        }

                        ScrollView(.vertical) {
                            Text(promptText.isEmpty && isLoadingPrompt ? "Loading..." : promptText)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(.secondary)
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(8)
                        }
                        .frame(height: 98)
                        .background(Color(nsColor: .textBackgroundColor))
                        .clipShape(RoundedRectangle(cornerRadius: 7))
                        .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(Color.primary.opacity(0.12)))

                        HStack {
                            Spacer()
                            Button {
                                copyExportPrompt()
                            } label: {
                                Label(
                                    copiedPrompt ? store.t(.grokImportPromptCopied) : store.t(.grokImportCopyPrompt),
                                    systemImage: copiedPrompt ? "checkmark" : "doc.on.doc"
                                )
                            }
                            .buttonStyle(.borderedProminent)
                            .controlSize(.small)
                            .disabled(promptText.isEmpty)
                        }
                    }
                    .padding(10)
                    .background(Color.primary.opacity(0.035))
                    .clipShape(RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Color.primary.opacity(0.09)))

                    // Paste or File Upload Box
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(alignment: .center, spacing: 8) {
                            Text(store.t(.grokImportInputLabel))
                                .font(.system(size: 12.5, weight: .semibold))
                            Spacer()
                            if let loadedFilename, !loadedFilename.isEmpty {
                                Text(store.t(.grokImportFileLoaded, vars: ["name": loadedFilename]))
                                    .font(.system(size: 11))
                                    .foregroundStyle(Color.accentColor)
                                    .lineLimit(1)
                                    .truncationMode(.middle)
                                    .frame(maxWidth: 180, alignment: .trailing)
                            }
                            Button {
                                pickImportFile()
                            } label: {
                                Label(store.t(.grokImportChooseFile), systemImage: "doc.badge.plus")
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        }

                        ZStack(alignment: .topLeading) {
                            TextEditor(text: $rawInput)
                                .font(.system(size: 11.5, design: .monospaced))
                                .frame(height: 104)
                                .padding(4)
                            if rawInput.isEmpty {
                                Text(store.t(.grokImportInputPlaceholder))
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(.tertiary)
                                    .padding(.horizontal, 10)
                                    .padding(.vertical, 10)
                                    .allowsHitTesting(false)
                            }
                        }
                        .background(Color(nsColor: .textBackgroundColor))
                        .clipShape(RoundedRectangle(cornerRadius: 7))
                        .overlay(RoundedRectangle(cornerRadius: 7).strokeBorder(Color.primary.opacity(0.14)))
                    }
                }
                .padding(.bottom, 4)
            }

            Divider()

            HStack {
                Spacer()
                Button {
                    Task { await runPreview() }
                } label: {
                    HStack(spacing: 6) {
                        if isParsing {
                            ProgressView().controlSize(.small)
                        }
                        Text(isParsing ? store.t(.grokImportParsing) : store.t(.grokImportParsePreview))
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(isParsing || !isConnected)
            }
        }
    }

    private var stepTwoView: some View {
        VStack(alignment: .leading, spacing: 10) {
            if !previewWarnings.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(previewWarnings, id: \.self) { warning in
                        HStack(alignment: .top, spacing: 6) {
                            Image(systemName: "info.circle.fill")
                                .font(.system(size: 11.5))
                                .foregroundStyle(.orange)
                                .padding(.top, 1)
                            Text(warning)
                                .font(.system(size: 11.5))
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .padding(10)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color.orange.opacity(0.09))
                .clipShape(RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(Color.orange.opacity(0.28)))
            }

            ScrollView(.vertical) {
                VStack(alignment: .leading, spacing: 10) {
                    ForEach($previewItems) { $item in
                        previewItemCard(item: $item)
                    }
                }
                .padding(.bottom, 6)
            }

            Divider()

            HStack {
                Button(store.t(.grokImportBack)) {
                    errorMessage = nil
                    step = 1
                }
                .buttonStyle(.bordered)
                .disabled(isCommitting)

                Spacer()

                Button {
                    Task { await commitImport() }
                } label: {
                    HStack(spacing: 6) {
                        if isCommitting {
                            ProgressView().controlSize(.small)
                        }
                        Text(
                            isCommitting
                                ? store.t(.grokImportCommitting)
                                : store.t(.grokImportCommit, vars: ["count": "\(selectedImportCount)"])
                        )
                    }
                }
                .buttonStyle(.borderedProminent)
                .disabled(isCommitting || selectedImportCount == 0 || !isConnected)
            }
        }
    }

    private func previewItemCard(item: Binding<GrokImportItem>) -> some View {
        let current = item.wrappedValue
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 8) {
                NativeCheckboxToggle(title: current.name.isEmpty ? "Bot" : current.name, isOn: item.selected)
                    .frame(height: 22)

                Spacer()

                if !previewFormat.isEmpty {
                    badgePill(
                        store.t(.grokImportFormatBadge, vars: ["format": previewFormat.uppercased()]),
                        tint: .secondary
                    )
                }
                if current.redactedCount > 0 {
                    badgePill(
                        store.t(.grokImportRedactedBadge, vars: ["count": "\(current.redactedCount)"]),
                        tint: .orange
                    )
                }
                if !current.pausedRoutines.isEmpty {
                    badgePill(
                        store.t(.grokImportRoutinesBadge, vars: ["count": "\(current.pausedRoutines.count)"]),
                        tint: .secondary
                    )
                }
            }

            if current.conflict.exists {
                HStack(spacing: 8) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 11.5))
                        .foregroundStyle(.orange)
                    Text(
                        current.conflict.isChiefName
                            ? store.t(.grokImportConflictChief)
                            : store.t(.grokImportConflictExists, vars: ["name": current.conflict.existingName ?? current.name])
                    )
                    .font(.system(size: 11.5))
                    Spacer()
                    Picker("", selection: item.conflictAction) {
                        Text(store.t(.grokImportConflictCopy)).tag("create_copy")
                        if current.conflict.canOverwrite {
                            Text(store.t(.grokImportConflictOverwrite)).tag("overwrite")
                        }
                        Text(store.t(.grokImportConflictSkip)).tag("skip")
                    }
                    .labelsHidden()
                    .frame(width: 150)
                }
                .padding(8)
                .background(Color.orange.opacity(0.08))
                .clipShape(RoundedRectangle(cornerRadius: 7))
            }

            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(store.t(.fieldName))
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.secondary)
                    TextField("", text: item.name)
                        .textFieldStyle(.roundedBorder)
                }
                VStack(alignment: .leading, spacing: 3) {
                    Text(store.t(.fieldRole))
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.secondary)
                    TextField("", text: item.role)
                        .textFieldStyle(.roundedBorder)
                }
            }

            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(store.t(.fieldEngine))
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.secondary)
                    Picker("", selection: item.engine) {
                        Text(store.t(.engineAcp)).tag(EngineKind.acp)
                        Text(store.t(.engineLocal)).tag(EngineKind.local)
                    }
                    .labelsHidden()
                    .pickerStyle(.segmented)
                    .onChange(of: current.engine) { _, next in
                        if next == .local {
                            item.wrappedValue.model = store.localModels.first?.id ?? ""
                        } else if !AcpModelCatalog.knownModelIds.contains(item.wrappedValue.model) {
                            item.wrappedValue.model = "gemini-4-hydrogen-medium"
                        }
                    }
                }
                VStack(alignment: .leading, spacing: 3) {
                    Text(store.t(.fieldModel))
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(.secondary)
                    modelPicker(for: item)
                }
            }

            NativeCheckboxToggle(title: store.t(.grokImportSandboxLabel), isOn: item.sandbox)
                .frame(height: 22)

            if !current.instructions.isEmpty || !current.memory.isEmpty || !current.skills.isEmpty {
                DisclosureGroup(store.t(.grokImportDetailsToggle)) {
                    VStack(alignment: .leading, spacing: 8) {
                        if !current.instructions.isEmpty {
                            Text(store.t(.fieldInstructions))
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(.secondary)
                            Text(current.instructions)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(.secondary)
                                .lineLimit(8)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(6)
                                .background(Color(nsColor: .textBackgroundColor))
                                .clipShape(RoundedRectangle(cornerRadius: 6))
                        }
                        if !current.memory.isEmpty {
                            Text(store.t(.fieldMemory))
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(.secondary)
                            Text(current.memory)
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(.secondary)
                                .lineLimit(6)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .padding(6)
                                .background(Color(nsColor: .textBackgroundColor))
                                .clipShape(RoundedRectangle(cornerRadius: 6))
                        }
                        if !current.skills.isEmpty {
                            Text(current.skills.joined(separator: " · "))
                                .font(.system(size: 11))
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.top, 6)
                }
                .font(.system(size: 11.5, weight: .medium))
            }
        }
        .padding(12)
        .background(Color.primary.opacity(0.035))
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(Color.primary.opacity(0.10)))
        .opacity(current.selected ? 1.0 : 0.55)
    }

    @ViewBuilder
    private func modelPicker(for item: Binding<GrokImportItem>) -> some View {
        if item.wrappedValue.engine == .local {
            if store.localModels.isEmpty {
                TextField("qwen3-coder-next", text: item.model)
                    .textFieldStyle(.roundedBorder)
            } else {
                Picker("", selection: item.model) {
                    ForEach(store.localModels) { m in
                        Text(m.label ?? m.modelId ?? m.id).tag(m.id)
                    }
                    if !item.wrappedValue.model.isEmpty && !store.localModels.contains(where: { $0.id == item.wrappedValue.model }) {
                        Text(item.wrappedValue.model).tag(item.wrappedValue.model)
                    }
                }
                .labelsHidden()
            }
        } else {
            let acpChoices: [(id: String, label: String)] = {
                var list: [(String, String)] = []
                for group in AcpModelCatalog.groups {
                    for opt in group.options {
                        list.append((opt.id, opt.label))
                    }
                }
                let known = Set(list.map(\.0))
                for discovered in store.acpModels where !known.contains(discovered.modelId) {
                    list.append((discovered.modelId, discovered.name.isEmpty ? discovered.modelId : discovered.name))
                }
                return list
            }()
            Picker("", selection: item.model) {
                ForEach(acpChoices, id: \.id) { choice in
                    Text(choice.label).tag(choice.id)
                }
                if !acpChoices.contains(where: { $0.id == item.wrappedValue.model }) && !item.wrappedValue.model.isEmpty {
                    Text(item.wrappedValue.model).tag(item.wrappedValue.model)
                }
            }
            .labelsHidden()
        }
    }

    private func badgePill(_ text: String, tint: Color) -> some View {
        Text(text)
            .font(.system(size: 10.5, weight: .medium))
            .foregroundStyle(tint)
            .padding(.horizontal, 7)
            .padding(.vertical, 2)
            .background(tint.opacity(0.12))
            .clipShape(Capsule())
    }

    private static func fallbackExportPrompt(for lang: String) -> String {
        if lang == "zh" {
            return """
            请把你当前的完整人设与工作配置整理成一个标准 JSON 代码块导出，方便我迁移到 Agy Bot。

            导出要求：
            1. 只输出一个 ```json ... ``` 代码块，尽量不要附加多余解释。
            2. 绝对不要包含任何密码、API Key、Access Token、Cookie 或个人隐私凭证；如遇到敏感项请直接省略或写 [REDACTED]。
            3. 如果你背后还管理了多个子 Bot / 专员，请一并列入 bots 数组。
            4. 严格参考以下结构（如某项为空可留空字符串或空数组）：

            ```json
            {
              "version": 1,
              "source": "grok-bot",
              "bots": [
                {
                  "name": "你的名字",
                  "role": "一句话概括你的核心职责",
                  "tone": "你的语气、表达风格与回答偏好",
                  "instructions": "你的完整人设、系统指令、行为规范、工作流与边界要求",
                  "memory": "你记住的关于我的偏好、背景信息与长期项目上下文",
                  "skills": ["核心技能1", "核心技能2"],
                  "keywords": "触发路由关键词1, 关键词2",
                  "routines": [
                    { "title": "例程名称", "schedule": "例如 每天 09:00", "description": "例程具体要做什么" }
                  ]
                }
              ]
            }
            ```
            """
        }
        return """
        Please export your complete persona and working configuration as a single clean JSON code block so I can migrate you into Agy Bot.

        Requirements:
        1. Reply with a single ```json ... ``` fenced block and keep extra prose to a minimum.
        2. NEVER include passwords, API keys, OAuth/access tokens, cookies, or private credentials; omit them or write [REDACTED].
        3. If you coordinate multiple sub-bots or specialists, include each of them in the "bots" array.
        4. Follow this exact structure (use empty strings or empty arrays for fields that do not apply):

        ```json
        {
          "version": 1,
          "source": "grok-bot",
          "bots": [
            {
              "name": "Your bot name",
              "role": "One-sentence summary of your core responsibility",
              "tone": "Your communication style, tone, and formatting preferences",
              "instructions": "Your full persona, system instructions, rules, workflows, and guardrails",
              "memory": "Important facts, user preferences, and ongoing project context you remember",
              "skills": ["skill-1", "skill-2"],
              "keywords": "routing, keywords, comma, separated",
              "routines": [
                { "title": "Routine title", "schedule": "e.g. Daily 09:00", "description": "What this routine does" }
              ]
            }
          ]
        }
        ```
        """
    }

    private func mapErrorMessage(_ error: Error) -> String {
        if case APIError.httpError(let status, _, _) = error, status == 404 {
            return store.t(.grokImportHostUpgradeHint)
        }
        return error.localizedDescription
    }

    private func loadPrompt(for lang: String) async {
        if let cached = promptsCache[lang] {
            promptText = cached
            return
        }
        // Populate bundled prompt immediately so Step 1 is always usable even on older hosts
        promptText = Self.fallbackExportPrompt(for: lang)
        guard isConnected else { return }
        isLoadingPrompt = true
        defer { isLoadingPrompt = false }
        do {
            let res = try await store.fetchGrokImportPrompt(lang: lang)
            promptsCache[lang] = res.prompt
            if promptLang == lang {
                promptText = res.prompt
                errorMessage = nil
            }
        } catch {
            errorMessage = mapErrorMessage(error)
        }
    }

    private func copyExportPrompt() {
        guard !promptText.isEmpty else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(promptText, forType: .string)
        copiedPrompt = true
        copyResetTask?.cancel()
        copyResetTask = Task {
            try? await Task.sleep(nanoseconds: 1_800_000_000)
            if !Task.isCancelled {
                copiedPrompt = false
            }
        }
    }

    private func pickImportFile() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        var allowed: [UTType] = [.json, .plainText]
        if let mdType = UTType(filenameExtension: "md") {
            allowed.append(mdType)
        }
        panel.allowedContentTypes = allowed
        guard panel.runModal() == .OK, let url = panel.url else { return }
        do {
            let data = try Data(contentsOf: url)
            if data.count > 2 * 1024 * 1024 {
                errorMessage = "File exceeds 2MB limit"
                return
            }
            guard let text = String(data: data, encoding: .utf8) else {
                errorMessage = "File must be UTF-8 encoded text (.json or .md)"
                return
            }
            rawInput = text
            loadedFilename = url.lastPathComponent
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    private func runPreview() async {
        let trimmed = rawInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            errorMessage = store.t(.grokImportEmptyInputError)
            return
        }
        errorMessage = nil
        isParsing = true
        defer { isParsing = false }
        do {
            let res = try await store.previewGrokImport(rawText: trimmed, filename: loadedFilename)
            previewFormat = res.format
            previewWarnings = res.warnings
            previewItems = res.items
            step = 2
        } catch {
            errorMessage = mapErrorMessage(error)
        }
    }

    private func commitImport() async {
        guard selectedImportCount > 0 else {
            errorMessage = store.t(.grokImportNoSelectionError)
            return
        }
        errorMessage = nil
        isCommitting = true
        defer { isCommitting = false }
        do {
            _ = try await store.commitGrokImport(items: previewItems)
            rawInput = ""
            loadedFilename = nil
            previewItems = []
            previewWarnings = []
            step = 1
        } catch {
            errorMessage = mapErrorMessage(error)
        }
    }
}
