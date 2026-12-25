import XCTest
import Foundation
@testable import AgyBotCore

final class AgyBotCoreTests: XCTestCase {

    // MARK: - Pairing URI Parser

    func testPairingURIParserValidAndErrors() throws {
        let uri = "agybot://pair?v=1&url=https%3A%2F%2Fmy-mac.tail1234.ts.net%3A8790%2F&code=AB3K-9PQ2-MN7X&host=Mac-Studio"
        let parsed = try PairingURIParser.parse(uri)
        XCTAssertEqual(parsed.version, 1)
        XCTAssertEqual(parsed.baseURL, "https://my-mac.tail1234.ts.net:8790")
        XCTAssertEqual(parsed.code, "AB3K-9PQ2-MN7X")
        XCTAssertEqual(parsed.hostName, "Mac-Studio")

        XCTAssertThrowsError(try PairingURIParser.parse("https://example.com/pair")) { err in
            XCTAssertEqual(err as? PairingURIError, .invalidScheme)
        }
        XCTAssertThrowsError(try PairingURIParser.parse("agybot://pair?v=99&url=http://127.0.0.1:8790&code=AB3K-9PQ2-MN7X")) { err in
            XCTAssertEqual(err as? PairingURIError, .unsupportedVersion(99))
        }
        XCTAssertThrowsError(try PairingURIParser.parse("agybot://pair?v=1&url=ftp://bad&code=AB3K-9PQ2-MN7X")) { err in
            XCTAssertEqual(err as? PairingURIError, .missingOrInvalidURL)
        }
        XCTAssertThrowsError(try PairingURIParser.parse("agybot://pair?v=1&url=http://127.0.0.1:8790&code=123")) { err in
            XCTAssertEqual(err as? PairingURIError, .missingCode)
        }
    }

    // MARK: - L10n Parity

    func testLocalizationParityAllKeysCovered() {
        for key in L10nKey.allCases {
            XCTAssertNotNil(L10n.en[key], "Missing EN string for \(key.rawValue)")
            XCTAssertNotNil(L10n.zh[key], "Missing ZH string for \(key.rawValue)")
            XCTAssertFalse((L10n.en[key] ?? "").isEmpty, "Empty EN string for \(key.rawValue)")
            XCTAssertFalse((L10n.zh[key] ?? "").isEmpty, "Empty ZH string for \(key.rawValue)")
        }
    }

    func testBootstrapDecodesLiveObjectAcpModelsAndLocalModels() throws {
        let json = """
        {
          "entities": [
            {
              "id": "chief",
              "kind": "chief",
              "name": "Chief",
              "short": "CE",
              "pinned": true,
              "unread": 0,
              "engine": "acp",
              "model": "gemini-4-neon-high",
              "sandbox": true,
              "skills": [],
              "members": [],
              "custom": false,
              "createdAt": "2026-12-06T00:00:00.000Z"
            }
          ],
          "messagesByThread": {
            "chief": []
          },
          "acpAvailable": true,
          "acpModels": [
            { "modelId": "gemini-4-neon-high", "name": "Gemini 4 Neon (High)" },
            "flash"
          ],
          "localLlm": {
            "ok": true,
            "models": [
              { "id": "demo-local-vlm", "modelType": "vlm", "maxModelLen": 1048576 }
            ]
          }
        }
        """
        let decoded = try JSONDecoder().decode(BootstrapResponse.self, from: Data(json.utf8))
        XCTAssertEqual(decoded.entities.count, 1)
        XCTAssertEqual(decoded.acpModels?.count, 2)
        XCTAssertEqual(decoded.acpModels?[0].modelId, "gemini-4-neon-high")
        XCTAssertEqual(decoded.acpModels?[0].name, "Gemini 4 Neon (High)")
        XCTAssertEqual(decoded.acpModels?[1].modelId, "flash")
        XCTAssertEqual(decoded.localLlm?.models?.first?.id, "demo-local-vlm")
        XCTAssertEqual(decoded.localLlm?.models?.first?.modelType, "vlm")
    }

    // MARK: - Slash Commands & Font Size Levels

    func testSlashCommandCatalogMatchingAndAliases() {
        let botIdle = SlashCommandCatalog.matching(query: "/", entityKind: .bot, hasActiveRun: false)
        XCTAssertEqual(botIdle.map(\.trigger), ["/new", "/reset"])

        let botRunning = SlashCommandCatalog.matching(query: "/", entityKind: .bot, hasActiveRun: true)
        XCTAssertEqual(botRunning.map(\.trigger), ["/new", "/reset", "/stop"])

        let groupIdle = SlashCommandCatalog.matching(query: "/", entityKind: .group, hasActiveRun: false)
        XCTAssertEqual(groupIdle.map(\.trigger), ["/reset"])

        let filtered = SlashCommandCatalog.matching(query: "/re", entityKind: .chief, hasActiveRun: false)
        XCTAssertEqual(filtered.map(\.trigger), ["/reset"])

        XCTAssertEqual(SlashCommandCatalog.exactMatch(for: "/new")?.action, .newSession)
        XCTAssertEqual(SlashCommandCatalog.exactMatch(for: "  /new session ")?.action, .newSession)
        XCTAssertEqual(SlashCommandCatalog.exactMatch(for: "/new-session")?.action, .newSession)
        XCTAssertEqual(SlashCommandCatalog.exactMatch(for: "/reset")?.action, .resetThread)
        XCTAssertEqual(SlashCommandCatalog.exactMatch(for: "/clear")?.action, .resetThread)
        XCTAssertEqual(SlashCommandCatalog.exactMatch(for: "/stop")?.action, .stopRun)
        XCTAssertNil(SlashCommandCatalog.exactMatch(for: "/unknown"))
    }

    func testFontSizeLevelSteppingAndScaling() {
        XCTAssertEqual(FontSizeLevel.compact.stepped(by: -1), .compact)
        XCTAssertEqual(FontSizeLevel.compact.stepped(by: 1), .standard)
        XCTAssertEqual(FontSizeLevel.standard.stepped(by: 1), .comfortable)
        XCTAssertEqual(FontSizeLevel.comfortable.stepped(by: 1), .large)
        XCTAssertEqual(FontSizeLevel.large.stepped(by: 1), .large)
        XCTAssertGreaterThan(FontSizeLevel.large.bodySize, FontSizeLevel.standard.bodySize)
        XCTAssertLessThan(FontSizeLevel.compact.codeSize, FontSizeLevel.standard.codeSize)
    }

    @MainActor
    func testHostProtocolCompatibilityRejectsLegacyAndAcceptsV032() throws {
        let legacyJson = #"{"ok":true,"version":"0.2.3","acpAvailable":true}"#
        let legacyHealth = try JSONDecoder().decode(HealthResponse.self, from: Data(legacyJson.utf8))
        XCTAssertFalse(AppStore.isCompatibleHost(legacyHealth))

        let partialJson = #"{"ok":true,"version":"0.3.1","protocolVersion":1,"capabilities":["binary_uploads","cursor_sync"]}"#
        let partialHealth = try JSONDecoder().decode(HealthResponse.self, from: Data(partialJson.utf8))
        XCTAssertFalse(AppStore.isCompatibleHost(partialHealth))

        let fullJson = #"{"ok":true,"version":"0.3.2","protocolVersion":1,"capabilities":["binary_uploads","bot_sessions","interrupt_send","context_usage"]}"#
        let fullHealth = try JSONDecoder().decode(HealthResponse.self, from: Data(fullJson.utf8))
        XCTAssertTrue(AppStore.isCompatibleHost(fullHealth))
        XCTAssertEqual(ContextUsageInfo.formatTokens(191_652), "192K")
        XCTAssertEqual(ContextUsageInfo.formatTokens(1_000_000), "1.0M")
    }

    // MARK: - Markdown Block Parser & Syntax Highlighter

    func testMarkdownParserHandlesGFMTableCodeBlocksAndCaching() {
        let md = """
        # Architecture Overview

        Here is a **bold** summary with `inlineCode` and a [link](https://example.com).

        | Column A | Column B |
        | :--- | ---: |
        | Alpha | 42 |
        | Beta | 99 |

        ```swift
        // Sample Swift code
        struct Demo {
            let count = 123
            let label = "hello"
        }
        ```

        - [x] Done task
        - [ ] Pending task

        Image path: `/Users/demo/output/chart.png`
        """

        let cache = MarkdownBlockCache(capacity: 16)
        let blocks = cache.blocks(for: md)
        let cachedBlocks = cache.blocks(for: md)
        XCTAssertEqual(blocks, cachedBlocks)
        XCTAssertTrue(blocks.contains(where: { if case .heading(1, _) = $0.kind { return true }; return false }))
        XCTAssertTrue(blocks.contains(where: {
            if case .table(let headers, let aligns, let rows) = $0.kind {
                return headers.count == 2 && aligns == [.leading, .trailing] && rows.count == 2
            }
            return false
        }))
        XCTAssertTrue(blocks.contains(where: {
            if case .codeBlock(let lang, _, let tokens) = $0.kind {
                return lang == "swift"
                    && tokens.contains(where: { $0.kind == .keyword && $0.text == "struct" })
                    && tokens.contains(where: { $0.kind == .comment })
                    && tokens.contains(where: { $0.kind == .string && $0.text == "\"hello\"" })
                    && tokens.contains(where: { $0.kind == .number && $0.text == "123" })
            }
            return false
        }))

        let extracted = MarkdownBlockParser.extractLocalImagePaths(from: md)
        XCTAssertEqual(extracted, ["/Users/demo/output/chart.png"])
        XCTAssertEqual(cache.localImagePaths(for: md), ["/Users/demo/output/chart.png"])
        XCTAssertEqual(cache.localImagePaths(for: "Plain message without paths"), [])
    }

    func testMarkdownParserNormalizesHTMLBreaksAndTightTableBoundaries() {
        let md = """
        两套可行方案对比：
        | 维度 | 方案 A | 方案 B |
        | :--- | :---: | ---: |
        | 交通 | TSN <-> SZX<br>地铁 11 号线<br/>步行 5 分钟 | PKX <-> HKG<br />机场巴士 |
        | 备选 | `a<br>b` 保留 | **加粗** |

        ```markdown
        无空行代码块内的假表格：
        | A | B |
        | --- | --- |
        | 1 | 2 |
        ```
        """

        let blocks = MarkdownBlockParser.parse(md)
        XCTAssertEqual(blocks.count, 3)

        if case .paragraph(let intro) = blocks[0].kind {
            XCTAssertEqual(String(intro.characters), "两套可行方案对比：")
        } else {
            XCTFail("Expected leading paragraph before tight table")
        }

        if case .table(let headers, let aligns, let rows) = blocks[1].kind {
            XCTAssertEqual(headers.map { String($0.characters) }, ["维度", "方案 A", "方案 B"])
            XCTAssertEqual(aligns, [.leading, .center, .trailing])
            XCTAssertEqual(rows.count, 2)
            XCTAssertEqual(String(rows[0][1].characters), "TSN <-> SZX\n地铁 11 号线\n步行 5 分钟")
            XCTAssertEqual(String(rows[0][2].characters), "PKX <-> HKG\n机场巴士")
            XCTAssertEqual(String(rows[1][1].characters), "a<br>b 保留")
            XCTAssertFalse(String(rows[0][1].characters).contains("<br"))
        } else {
            XCTFail("Expected parsed GFM table")
        }

        if case .codeBlock(let lang, let code, _) = blocks[2].kind {
            XCTAssertEqual(lang, "markdown")
            XCTAssertTrue(code.contains("| --- | --- |"))
            XCTAssertFalse(code.contains("\n\n| A | B |"))
        } else {
            XCTFail("Expected fenced code block untouched")
        }
    }

    func testMarkdownParserPreservesLeadingAtMentions() {
        let cjkMention = "@行程官 我主要感觉自己一个人住香港不太熟悉，而且香港住宿起码500多。还是想从深圳步行过关。"
        let cjkBlocks = MarkdownBlockParser.parse(cjkMention)
        XCTAssertEqual(cjkBlocks.count, 1)
        if case .paragraph(let attr) = cjkBlocks[0].kind {
            XCTAssertEqual(String(attr.characters), cjkMention)
        } else {
            XCTFail("Expected leading CJK @mention to parse as a full paragraph")
        }

        let inlineMention = "@Chief please check **this** and @param foo"
        let inlineBlocks = MarkdownBlockParser.parse(inlineMention)
        XCTAssertEqual(inlineBlocks.count, 1)
        if case .paragraph(let attr) = inlineBlocks[0].kind {
            XCTAssertEqual(String(attr.characters), "@Chief please check this and @param foo")
        } else {
            XCTFail("Expected leading @Chief with inline formatting and @param to parse as a paragraph")
        }

        let multiBlock = """
        @行程官 帮我看下这两个方案：

        - 方案一：住福田口岸
        - 方案二：住南山
        """
        let multiBlocks = MarkdownBlockParser.parse(multiBlock)
        XCTAssertEqual(multiBlocks.count, 2)
        if case .paragraph(let intro) = multiBlocks[0].kind {
            XCTAssertEqual(String(intro.characters), "@行程官 帮我看下这两个方案：")
        } else {
            XCTFail("Expected first block to preserve @mention and prompt text")
        }
        if case .unorderedList(let items) = multiBlocks[1].kind {
            XCTAssertEqual(items.count, 2)
        } else {
            XCTFail("Expected trailing list block")
        }
    }

    // MARK: - SSE Frame Parser

    func testSSEFrameParserDecodesMultilineAndTypedEvents() {
        var parser = SSEFrameParser()
        XCTAssertNil(parser.feedLine("id: 7"))
        XCTAssertNil(parser.feedLine("event: ready"))
        XCTAssertNil(parser.feedLine("data: {\"ok\":true,\"serverInstanceId\":\"inst-1\",\"latestEventId\":7,\"replayed\":2,\"syncRequired\":false}"))
        let readyFrame = parser.feedLine("")
        XCTAssertEqual(readyFrame?.id, 7)
        if case .ready(let payload) = SSEFrameParser.decodeEvent(from: readyFrame!) {
            XCTAssertEqual(payload.serverInstanceId, "inst-1")
            XCTAssertEqual(payload.replayed, 2)
            XCTAssertEqual(payload.syncRequired, false)
        } else {
            XCTFail("Expected .ready event")
        }

        XCTAssertNil(parser.feedLine("event: auth_revoked"))
        XCTAssertNil(parser.feedLine("data: {\"reason\":\"token_revoked\"}"))
        let revokedFrame = parser.feedLine("")
        XCTAssertEqual(SSEFrameParser.decodeEvent(from: revokedFrame!), .authRevoked)

        XCTAssertNil(parser.feedLine("event: auth_tokens_updated"))
        XCTAssertNil(parser.feedLine("data: {\"reason\":\"paired\",\"deviceId\":\"dev_1\"}"))
        let tokensFrame = parser.feedLine("")
        XCTAssertEqual(SSEFrameParser.decodeEvent(from: tokensFrame!), .authTokensUpdated)

        XCTAssertNil(parser.feedLine("event: acp_proxy_updated"))
        XCTAssertNil(parser.feedLine("data: {\"mode\":\"direct\",\"effectiveUrl\":\"\",\"source\":\"direct\",\"reachable\":true}"))
        let proxyFrame = parser.feedLine("")
        if case .acpProxyUpdated(let proxy) = SSEFrameParser.decodeEvent(from: proxyFrame!) {
            XCTAssertEqual(proxy.mode, "direct")
            XCTAssertEqual(proxy.reachable, true)
        } else {
            XCTFail("Expected .acpProxyUpdated event")
        }
    }

    // MARK: - GRDB LocalCacheStore

    func testLocalCacheStoreBootstrapSyncDeltaAndClear() async throws {
        let store = try LocalCacheStore(inMemory: true)
        let chief = Entity(id: "chief", kind: .chief, name: "Chief", pinned: true, lastMessageAt: "2026-12-06T01:00:00Z")
        let m1 = ChatMessage(id: "m1", seq: 1, updatedSeq: 1, threadId: "chief", role: "bot", senderId: "chief", text: "Hello", time: "10:00")
        let m2 = ChatMessage(id: "m2", seq: 2, updatedSeq: 2, threadId: "chief", role: "user", text: "Draft question", time: "10:01")

        let boot = BootstrapResponse(
            version: "0.3.1",
            protocolVersion: 1,
            serverInstanceId: "inst-abc",
            syncCursor: 2,
            entities: [chief],
            messagesByThread: ["chief": [m1, m2]],
            threadMeta: ["chief": ThreadMeta(totalCount: 2, hasMoreBefore: false, oldestCursor: "1", newestCursor: "2", latestSeq: 2)],
            auth: nil,
            cloudEngine: "acp",
            acpAvailable: true,
            acpModels: nil,
            localLlm: nil,
            mockEngine: true,
            activeRuns: [],
            pendingPermissions: []
        )
        try await store.saveBootstrap(boot)

        let snap1 = try await store.loadSnapshot()
        XCTAssertEqual(snap1.syncCursor, 2)
        XCTAssertEqual(snap1.serverInstanceId, "inst-abc")
        XCTAssertEqual(snap1.entities.map(\.id), ["chief"])
        XCTAssertEqual(snap1.messagesByThread["chief"]?.map(\.text), ["Hello", "Draft question"])

        // Apply incremental sync delta: edit m2 + add m3
        let m2Updated = ChatMessage(id: "m2", seq: 2, updatedSeq: 4, threadId: "chief", role: "user", text: "Edited question", time: "10:01")
        let m3 = ChatMessage(id: "m3", seq: 3, updatedSeq: 3, threadId: "chief", role: "bot", senderId: "chief", text: "Answer", time: "10:02")
        let delta = SyncResponse(
            serverInstanceId: "inst-abc",
            latestEventId: 10,
            syncCursor: 4,
            nextCursor: 4,
            hasMore: false,
            messages: [m3, m2Updated],
            clearedThreads: [],
            entities: [chief],
            activeRuns: [],
            pendingPermissions: []
        )
        try await store.applySyncDelta(delta)

        let snap2 = try await store.loadSnapshot()
        XCTAssertEqual(snap2.syncCursor, 4)
        XCTAssertEqual(snap2.lastEventId, 10)
        XCTAssertEqual(snap2.messagesByThread["chief"]?.map(\.text), ["Hello", "Edited question", "Answer"])

        // Clear thread via clearedThreads delta
        let clearDelta = SyncResponse(
            serverInstanceId: "inst-abc",
            latestEventId: 11,
            syncCursor: 5,
            nextCursor: 5,
            hasMore: false,
            messages: [],
            clearedThreads: [ClearedThreadDelta(threadId: "chief", clearedSeq: 5)],
            entities: [chief],
            activeRuns: [],
            pendingPermissions: []
        )
        try await store.applySyncDelta(clearDelta)
        let snap3 = try await store.loadSnapshot()
        XCTAssertEqual(snap3.messagesByThread["chief"]?.count, 0)
    }

    // MARK: - Live E2E Against Real Node v0.3.1 Sidecar

    func testLiveSidecarEndToEndProtocol() async throws {
        // Locate sidecars/client/main.mjs relative to this test file
        let thisFile = URL(fileURLWithPath: #filePath)
        let repoRoot = thisFile
            .deletingLastPathComponent() // AgyBotCoreTests
            .deletingLastPathComponent() // Tests
            .deletingLastPathComponent() // apple
            .deletingLastPathComponent() // clients
            .deletingLastPathComponent() // agy-bot
        let mainMjs = repoRoot.appendingPathComponent("sidecars/client/main.mjs")
        guard FileManager.default.fileExists(atPath: mainMjs.path) else {
            throw XCTSkip("Sidecar main.mjs not found at \(mainMjs.path)")
        }

        let tmpDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("agy-swift-e2e-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: tmpDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tmpDir) }

        let port = Int.random(in: 24000...29999)
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: "/usr/bin/env")
        proc.arguments = ["node", mainMjs.path]
        var env = ProcessInfo.processInfo.environment
        env["AGY_BOT_STANDALONE_PORT"] = String(port)
        env["AGY_BOT_DATA_DIR"] = tmpDir.path
        env["AGY_BOT_MOCK_ENGINE"] = "1"
        env.removeValue(forKey: "ANTIGRAVITY_SIDECAR_WEB_PORT")
        proc.environment = env
        let pipe = Pipe()
        proc.standardOutput = pipe
        proc.standardError = pipe
        try proc.run()
        defer {
            if proc.isRunning { proc.terminate() }
            proc.waitUntilExit()
        }

        let baseURL = URL(string: "http://127.0.0.1:\(port)")!
        let hostClient = AgyBotAPIClient(baseURL: baseURL)

        // Wait up to 5s for Node sidecar to listen
        var healthy: HealthResponse?
        for _ in 0..<50 {
            if let h = try? await hostClient.health(timeout: 1), h.ok {
                healthy = h
                break
            }
            try await Task.sleep(nanoseconds: 100_000_000)
        }
        let health = try XCTUnwrap(healthy, "Sidecar failed to start on port \(port)")
        XCTAssertEqual(health.protocolVersion, 1)
        XCTAssertTrue((health.capabilities ?? []).contains("binary_uploads"))
        XCTAssertTrue((health.capabilities ?? []).contains("interrupt_send"))
        XCTAssertTrue((health.capabilities ?? []).contains("bot_sessions"))
        XCTAssertTrue((health.capabilities ?? []).contains("context_usage"))

        // 1. Fetch host pairing info, mint pairing code via native client API, parse URI, exchange for Bearer token
        let pairInfo = try await hostClient.fetchPairingInfo()
        XCTAssertFalse(pairInfo.hostName.isEmpty)
        XCTAssertEqual(pairInfo.protocolVersion, 1)

        let pairRes = try await hostClient.createPairingCode(label: "Swift E2E Mac")
        XCTAssertTrue(pairRes.ok)
        XCTAssertNotNil(pairRes.expiresAtDate)
        let parsedURI = try PairingURIParser.parse(pairRes.uri)
        XCTAssertEqual(parsedURI.code, pairRes.code)

        let exchanged = try await hostClient.exchangePairingCode(
            code: parsedURI.code,
            deviceName: "Swift E2E Mac",
            platform: "macos"
        )
        XCTAssertTrue(exchanged.token.hasPrefix("agy_tok_"))
        XCTAssertEqual(exchanged.device.name, "Swift E2E Mac")

        let devicesBeforeRevoke = try await hostClient.listPairedDevices()
        XCTAssertTrue(devicesBeforeRevoke.contains(where: { $0.id == exchanged.device.id && $0.active }))

        // 2. Authenticated native client bootstrap, binary upload, media download, send & SSE stream
        let authedClient = AgyBotAPIClient(baseURL: baseURL, token: exchanged.token)
        let boot = try await authedClient.bootstrap(messagesLimit: 20)
        XCTAssertEqual(boot.auth?.authenticated, true)
        XCTAssertTrue(boot.entities.contains(where: { $0.id == "chief" }))
        let initialCursor = boot.syncCursor ?? 0

        // Upload real PNG binary
        let pngBytes = Data([
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
            0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
            0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
            0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4, 0x89,
        ])
        let att = try await authedClient.uploadBinary(data: pngBytes, filename: "e2e-shot.png", mimeType: "image/png")
        XCTAssertEqual(att.kind, "image")
        XCTAssertEqual(att.size, pngBytes.count)

        let downloadedMedia = try await authedClient.fetchMediaData(absPath: att.path)
        XCTAssertEqual(downloadedMedia, pngBytes)

        // Upload & reset custom bot avatar via native client API
        let avatarDataUrl = "data:image/png;base64,\(pngBytes.base64EncodedString())"
        let avatarRes = try await authedClient.uploadBotAvatar(id: "chief", dataUrl: avatarDataUrl)
        let updatedAvatarUrl = avatarRes.resolvedEntity?.avatarUrl ?? ""
        XCTAssertTrue(updatedAvatarUrl.hasPrefix("/api/avatars/chief-"))
        let downloadedAvatar = try await authedClient.fetchAvatarData(avatarPath: updatedAvatarUrl)
        XCTAssertEqual(downloadedAvatar, pngBytes)
        let resetAvatarRes = try await authedClient.deleteBotAvatar(id: "chief")
        XCTAssertEqual(resetAvatarRes.resolvedEntity?.avatarUrl, "")

        // Update accent color via BotUpdatePatch (color/bg1/bg2)
        let colorRes = try await authedClient.updateBot(
            id: "chief",
            patch: BotUpdatePatch(color: "#10B981", bg1: "#133A2E", bg2: "#0A211A")
        )
        XCTAssertEqual(colorRes.resolvedEntity?.color, "#10B981")
        XCTAssertEqual(colorRes.resolvedEntity?.bg1, "#133A2E")
        XCTAssertEqual(colorRes.resolvedEntity?.bg2, "#0A211A")

        // Open native URLSession.bytes SSE stream & send a message
        let sse = SSEClient()
        let stream = sse.stream(baseURL: baseURL, token: exchanged.token, clientId: "swift-e2e")
        let sseWaitTask = Task<Bool, Never> {
            var sawReady = false
            var sawBotReply = false
            for await pkt in stream {
                switch pkt.event {
                case .ready:
                    sawReady = true
                case .messageAdded(let tid, let msg):
                    if tid == "chief" && !msg.isUser && msg.seq > 1 {
                        sawBotReply = true
                        return sawReady && sawBotReply
                    }
                default:
                    break
                }
            }
            return false
        }

        try await Task.sleep(nanoseconds: 150_000_000)
        let sent = try await authedClient.sendMessage(
            threadId: "chief",
            text: "Hello from SwiftUI E2E",
            attachments: [att],
            mode: .interrupt
        )
        XCTAssertNotNil(sent.userMessage)
        XCTAssertEqual(sent.mode, "interrupt")

        let receivedLive = await withTaskGroup(of: Bool.self) { group in
            group.addTask { await sseWaitTask.value }
            group.addTask {
                try? await Task.sleep(nanoseconds: 4_000_000_000)
                return false
            }
            let first = await group.next() ?? false
            group.cancelAll()
            return first
        }
        sseWaitTask.cancel()
        XCTAssertTrue(receivedLive, "SSEClient should receive ready + live bot reply over URLSession.bytes")

        // Incremental /api/sync picks up new messages cleanly
        let sync = try await authedClient.sync(since: initialCursor, limit: 50)
        XCTAssertGreaterThan(sync.syncCursor, initialCursor)
        XCTAssertTrue(sync.messages.contains(where: { $0.text.contains("Hello from SwiftUI E2E") }))

        // Multi-session archive, new blank canvas, and restore
        let newSessRes = try await authedClient.createNewBotSession(botId: "chief")
        XCTAssertEqual(newSessRes.reusedEmpty, false)
        let sessionsList = try await authedClient.listBotSessions(botId: "chief")
        XCTAssertGreaterThanOrEqual(sessionsList.count, 2)
        if let archived = sessionsList.first(where: { !$0.isActive }) {
            let restored = try await authedClient.activateBotSession(botId: "chief", sessionId: archived.id)
            XCTAssertTrue((restored.messages ?? []).contains(where: { $0.text.contains("Hello from SwiftUI E2E") }))
        }

        // Engine settings endpoints (OpenAI-compatible Local/Custom + ACP Proxy)
        let localCfgBefore = try await authedClient.fetchLocalSettings()
        XCTAssertFalse(localCfgBefore.presets.isEmpty)
        let localCfgAfter = try await authedClient.updateLocalSettings(
            preset: "custom",
            baseUrl: "http://127.0.0.1:19999/v1",
            apiKey: "test-key-1234"
        )
        XCTAssertEqual(localCfgAfter.preset, "custom")
        XCTAssertEqual(localCfgAfter.baseUrl, "http://127.0.0.1:19999")
        XCTAssertTrue(localCfgAfter.hasApiKey)
        let proxyAfter = try await authedClient.updateAcpProxySettings(mode: "direct", customUrl: nil)
        XCTAssertEqual(proxyAfter.mode, "direct")

        // Custom Model Groups CRUD (multi-provider OpenAI-compatible routing)
        let provBefore = try await authedClient.fetchModelProviders()
        XCTAssertGreaterThanOrEqual(provBefore.providers.count, 1)
        let createdProv = try await authedClient.createModelProvider(
            name: "DeepSeek Cloud",
            preset: "deepseek",
            baseUrl: "https://api.deepseek.com/v1",
            apiKey: "ds-test-key",
            manualModels: ["deepseek-chat", "deepseek-reasoner"]
        )
        let newProvId = try XCTUnwrap(createdProv.provider?.id)
        XCTAssertEqual(createdProv.provider?.name, "DeepSeek Cloud")
        XCTAssertTrue(createdProv.localLlm?.models?.contains(where: { $0.id == "\(newProvId)::deepseek-chat" }) == true)
        let updatedProv = try await authedClient.updateModelProvider(
            id: newProvId,
            name: "DeepSeek Prod",
            preset: "deepseek",
            baseUrl: "https://api.deepseek.com",
            apiKey: nil,
            clearApiKey: false,
            enabled: true,
            manualModels: ["deepseek-reasoner"]
        )
        XCTAssertEqual(updatedProv.provider?.name, "DeepSeek Prod")
        _ = try await authedClient.deleteModelProvider(id: newProvId)

        // Bot create / update / delete lifecycle
        let created = try await authedClient.createBot(BotCreateRequest(name: "SwiftQA", role: "QA Specialist"))
        let botId = try XCTUnwrap(created.resolvedEntity?.id)
        let updated = try await authedClient.updateBot(
            id: botId,
            patch: BotUpdatePatch(
                role: "Lead QA",
                instructions: "Verify invariants thoroughly.",
                memory: "Uses Swift 6 strict concurrency."
            )
        )
        XCTAssertEqual(updated.resolvedEntity?.role, "Lead QA")
        XCTAssertEqual(updated.resolvedEntity?.instructions, "Verify invariants thoroughly.")
        XCTAssertEqual(updated.resolvedEntity?.memory, "Uses Swift 6 strict concurrency.")
        try await authedClient.deleteBot(id: botId)

        // Grok Bot guided import E2E (prompt -> preview -> commit -> conflict overwrite)
        let grokPrompt = try await authedClient.fetchGrokImportPrompt(lang: "zh")
        XCTAssertTrue(grokPrompt.prompt.contains("Agy Bot"))
        let grokRaw = """
        {
          "format": "grok-bot-export",
          "version": 1,
          "bots": [
            {
              "name": "SwiftNova",
              "title": "",
              "instructions": "Profile description: Swift E2E teammate. Token: sk-1234567890abcdefghij",
              "memories": ["Prefers crisp answers"],
              "user_facts": ["Runs macOS 15"],
              "skills": [{ "name": "swift-review", "description": "Code review", "instructions": "Check Sendable." }],
              "routines": [{ "title": "Daily Check", "schedule": "09:00", "description": "Verify builds" }]
            }
          ]
        }
        """
        let previewRes = try await authedClient.previewGrokImport(rawText: grokRaw, filename: "grok-bot-export.json", lang: "zh")
        XCTAssertEqual(previewRes.format, "grok-bot-export")
        XCTAssertEqual(previewRes.totalRedactions, 1)
        XCTAssertEqual(previewRes.items.count, 1)
        XCTAssertEqual(previewRes.items[0].name, "SwiftNova")
        XCTAssertTrue(previewRes.items[0].sandbox)
        XCTAssertTrue(previewRes.items[0].memory.contains("Prefers crisp answers"))
        XCTAssertTrue(previewRes.items[0].memory.contains("Runs macOS 15"))

        let commitRes = try await authedClient.commitGrokImport(items: previewRes.items)
        XCTAssertEqual(commitRes.created.count, 1)
        let importedId = commitRes.created[0].id
        XCTAssertEqual(commitRes.created[0].pausedRoutines.count, 1)
        XCTAssertFalse(commitRes.created[0].instructions.contains("sk-1234567890abcdefghij"))

        var previewAgain = try await authedClient.previewGrokImport(rawText: grokRaw, filename: "grok-bot-export.json", lang: "zh")
        XCTAssertTrue(previewAgain.items[0].conflict.exists)
        XCTAssertEqual(previewAgain.items[0].conflict.existingId, importedId)
        previewAgain.items[0].conflictAction = "overwrite"
        let overwriteRes = try await authedClient.commitGrokImport(items: previewAgain.items)
        XCTAssertEqual(overwriteRes.created.count, 0)
        XCTAssertEqual(overwriteRes.updated.count, 1)
        XCTAssertEqual(overwriteRes.updated[0].id, importedId)
        try await authedClient.deleteBot(id: importedId)

        // Revoke paired device via host API
        try await hostClient.revokePairedDevice(id: exchanged.device.id)
        let devicesAfterRevoke = try await hostClient.listPairedDevices()
        XCTAssertFalse(devicesAfterRevoke.contains(where: { $0.id == exchanged.device.id && $0.active }))
    }

    func testPermissionGrantsModelsAndSSEDecoding() throws {
        let permJson = """
        {
          "id": "perm_123",
          "runId": "run_1",
          "threadId": "grp_hk",
          "botId": "bot_travel",
          "botName": "行程官",
          "toolCall": {
            "title": "Run CLI",
            "name": "run_command",
            "kind": "execute",
            "rawInput": { "CommandLine": "gcalendar events list" }
          },
          "options": [
            { "optionId": "allow_once", "name": "Allow once", "kind": "allow_once" },
            { "optionId": "allow_always", "name": "Allow always", "kind": "allow" },
            { "optionId": "reject_once", "name": "Reject", "kind": "reject_once" }
          ],
          "grantPreview": {
            "signature": "cmd:gcalendar",
            "displayLabel": "gcalendar",
            "matchKind": "cmd"
          },
          "createdAt": 1733640000000
        }
        """
        let perm = try JSONDecoder().decode(PendingPermission.self, from: Data(permJson.utf8))
        XCTAssertEqual(perm.grantPreview?.signature, "cmd:gcalendar")
        XCTAssertEqual(perm.grantPreview?.displayLabel, "gcalendar")
        XCTAssertEqual(perm.options[0].isAlwaysAllow, false)
        XCTAssertEqual(perm.options[1].isAlwaysAllow, true)
        XCTAssertEqual(perm.options[2].isDestructiveOrReject, true)

        let grantsPayload = """
        {
          "grants": [
            {
              "id": "grant_1",
              "signature": "cmd:gcalendar",
              "scope": "global",
              "scopeId": "",
              "toolName": "run_command",
              "displayLabel": "gcalendar",
              "matchKind": "cmd",
              "sampleDetail": "gcalendar events list",
              "hitCount": 3,
              "createdAt": "2026-12-08T07:00:00.000Z",
              "lastUsedAt": "2026-12-08T07:05:00.000Z"
            }
          ]
        }
        """
        let grantsEvent = SSEFrameParser.decodeEvent(
            from: RawSSEFrame(id: 42, event: "permission_grants_changed", data: grantsPayload)
        )
        guard case .permissionGrantsChanged(let decodedGrants) = grantsEvent else {
            return XCTFail("Expected .permissionGrantsChanged")
        }
        XCTAssertEqual(decodedGrants.count, 1)
        XCTAssertEqual(decodedGrants[0].signature, "cmd:gcalendar")
        XCTAssertEqual(decodedGrants[0].hitCount, 3)

        let autoGrantPayload = """
        {
          "runId": "run_2",
          "threadId": "grp_hk",
          "grantId": "grant_1",
          "signature": "cmd:gcalendar",
          "displayLabel": "gcalendar",
          "optionId": "allow_once",
          "hitCount": 4,
          "lastUsedAt": "2026-12-08T07:10:00.000Z"
        }
        """
        let autoEvent = SSEFrameParser.decodeEvent(
            from: RawSSEFrame(id: 43, event: "permission_auto_granted", data: autoGrantPayload)
        )
        guard case .permissionAutoGranted(let autoPayload) = autoEvent else {
            return XCTFail("Expected .permissionAutoGranted")
        }
        XCTAssertEqual(autoPayload.grantId, "grant_1")
        XCTAssertEqual(autoPayload.hitCount, 4)

        let syncJson = """
        {
          "serverInstanceId": "inst-1",
          "latestEventId": 43,
          "syncCursor": 12,
          "nextCursor": 12,
          "hasMore": false,
          "messages": [],
          "clearedThreads": [],
          "entities": [],
          "activeRuns": [],
          "pendingPermissions": [],
          "permissionGrants": [
            {
              "id": "grant_1",
              "signature": "cmd:gcalendar",
              "scope": "global",
              "scopeId": "",
              "toolName": "run_command",
              "displayLabel": "gcalendar",
              "matchKind": "cmd",
              "sampleDetail": "gcalendar events list",
              "hitCount": 4,
              "createdAt": "2026-12-08T07:00:00.000Z"
            }
          ]
        }
        """
        let syncDecoded = try JSONDecoder().decode(SyncResponse.self, from: Data(syncJson.utf8))
        XCTAssertEqual(syncDecoded.permissionGrants?.count, 1)
        XCTAssertEqual(syncDecoded.permissionGrants?.first?.signature, "cmd:gcalendar")
    }

    func testSpeechLocaleResolutionAndBadges() {
        // Smart Auto resolves to zh-CN when preferredLanguages contains Chinese even with English UI
        XCTAssertEqual(
            SpeechLocale.auto.resolvedLocaleIdentifier(
                uiLanguage: .en,
                preferredLanguages: ["en-US", "zh-Hans-CN"]
            ),
            "zh-CN"
        )
        XCTAssertEqual(
            SpeechLocale.auto.shortBadge(
                uiLanguage: .en,
                preferredLanguages: ["en-US", "zh-Hans-CN"]
            ),
            "中"
        )

        // Pure English system + English UI resolves to en-US
        XCTAssertEqual(
            SpeechLocale.auto.resolvedLocaleIdentifier(
                uiLanguage: .en,
                preferredLanguages: ["en-US"]
            ),
            "en-US"
        )
        XCTAssertEqual(
            SpeechLocale.auto.shortBadge(
                uiLanguage: .en,
                preferredLanguages: ["en-US"]
            ),
            "EN"
        )

        // Chinese UI always resolves Auto to zh-CN
        XCTAssertEqual(
            SpeechLocale.auto.resolvedLocaleIdentifier(
                uiLanguage: .zh,
                preferredLanguages: ["en-US"]
            ),
            "zh-CN"
        )

        // Explicit overrides ignore UI language & preferredLanguages
        XCTAssertEqual(
            SpeechLocale.zhCN.resolvedLocaleIdentifier(uiLanguage: .en, preferredLanguages: ["en-US"]),
            "zh-CN"
        )
        XCTAssertEqual(
            SpeechLocale.enUS.resolvedLocaleIdentifier(uiLanguage: .zh, preferredLanguages: ["zh-Hans-CN"]),
            "en-US"
        )
        XCTAssertEqual(
            SpeechLocale.zhHK.shortBadge(uiLanguage: .en, preferredLanguages: ["en-US"]),
            "粵"
        )
        XCTAssertEqual(
            SpeechLocale.zhTW.shortBadge(uiLanguage: .en, preferredLanguages: ["en-US"]),
            "繁"
        )
        XCTAssertEqual(
            SpeechLocale.jaJP.shortBadge(uiLanguage: .en, preferredLanguages: ["en-US"]),
            "日"
        )
    }

    func testChatTimestampFormatterCoversRelativeDatesWeekdaysCrossYearAndTimezones() {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(secondsFromGMT: 8 * 3600)!
        let now = ChatTimestampFormatter.parseISO("2026-12-16T09:00:00Z")! // 2026-12-16 17:00:00 +0800 (Wednesday)

        // Today (same local day, formatted in +08:00 rather than UTC)
        let todayISO = "2026-12-16T03:42:15.123Z" // 11:42:15 +0800
        XCTAssertEqual(ChatTimestampFormatter.localDayKey(iso: todayISO, calendar: cal), "2026-12-16")
        XCTAssertEqual(ChatTimestampFormatter.formatMessageTime(iso: todayISO, language: .zh, now: now, calendar: cal), "11:42")
        XCTAssertEqual(ChatTimestampFormatter.formatFullTimestamp(iso: todayISO, calendar: cal), "2026-12-16 11:42:15")
        XCTAssertEqual(ChatTimestampFormatter.formatDayDivider(iso: todayISO, language: .zh, now: now, calendar: cal), "今天")
        XCTAssertEqual(ChatTimestampFormatter.formatDayDivider(iso: todayISO, language: .en, now: now, calendar: cal), "Today")
        XCTAssertEqual(ChatTimestampFormatter.formatRosterTime(iso: todayISO, language: .zh, now: now, calendar: cal), "11:42")

        // Yesterday across UTC midnight boundary: 2026-12-15T14:12:00Z == 2026-12-15 22:12:00 +0800
        // and 2026-12-14T16:30:00Z == 2026-12-15 00:30:00 +0800 (still yesterday in +08:00!)
        let yesterdayCrossMidnightISO = "2026-12-14T16:30:00Z"
        XCTAssertEqual(ChatTimestampFormatter.localDayKey(iso: yesterdayCrossMidnightISO, calendar: cal), "2026-12-15")
        XCTAssertEqual(ChatTimestampFormatter.formatMessageTime(iso: yesterdayCrossMidnightISO, language: .zh, now: now, calendar: cal), "昨天 00:30")
        XCTAssertEqual(ChatTimestampFormatter.formatMessageTime(iso: yesterdayCrossMidnightISO, language: .en, now: now, calendar: cal), "Yesterday 00:30")
        XCTAssertEqual(ChatTimestampFormatter.formatDayDivider(iso: yesterdayCrossMidnightISO, language: .zh, now: now, calendar: cal), "昨天")
        XCTAssertEqual(ChatTimestampFormatter.formatDayDivider(iso: yesterdayCrossMidnightISO, language: .en, now: now, calendar: cal), "Yesterday")
        XCTAssertEqual(ChatTimestampFormatter.formatRosterTime(iso: yesterdayCrossMidnightISO, language: .zh, now: now, calendar: cal), "昨天")
        XCTAssertEqual(ChatTimestampFormatter.formatRosterTime(iso: yesterdayCrossMidnightISO, language: .en, now: now, calendar: cal), "Yesterday")

        // 3 days ago (2026-12-13 Sunday): divider shows date, roster shows weekday
        let threeDaysAgoISO = "2026-12-13T14:13:00Z" // 22:13 +0800 on 2026-12-13
        XCTAssertEqual(ChatTimestampFormatter.formatMessageTime(iso: threeDaysAgoISO, language: .zh, now: now, calendar: cal), "12/13 22:13")
        XCTAssertEqual(ChatTimestampFormatter.formatDayDivider(iso: threeDaysAgoISO, language: .zh, now: now, calendar: cal), "12月13日")
        XCTAssertEqual(ChatTimestampFormatter.formatDayDivider(iso: threeDaysAgoISO, language: .en, now: now, calendar: cal), "Dec 13")
        XCTAssertEqual(ChatTimestampFormatter.formatRosterTime(iso: threeDaysAgoISO, language: .zh, now: now, calendar: cal), "周日")
        XCTAssertEqual(ChatTimestampFormatter.formatRosterTime(iso: threeDaysAgoISO, language: .en, now: now, calendar: cal), "Sun")

        // 10 days ago (same year, outside 7-day window): 2026-12-06
        let tenDaysAgoISO = "2026-12-06T01:05:00Z" // 09:05 +0800
        XCTAssertEqual(ChatTimestampFormatter.formatDayDivider(iso: tenDaysAgoISO, language: .zh, now: now, calendar: cal), "12月6日")
        XCTAssertEqual(ChatTimestampFormatter.formatDayDivider(iso: tenDaysAgoISO, language: .en, now: now, calendar: cal), "Dec 6")
        XCTAssertEqual(ChatTimestampFormatter.formatRosterTime(iso: tenDaysAgoISO, language: .zh, now: now, calendar: cal), "12/06")

        // Cross-year: 2025-12-13
        let lastYearISO = "2025-12-13T05:00:00Z"
        XCTAssertEqual(ChatTimestampFormatter.formatMessageTime(iso: lastYearISO, language: .en, now: now, calendar: cal), "2025/12/13 13:00")
        XCTAssertEqual(ChatTimestampFormatter.formatDayDivider(iso: lastYearISO, language: .zh, now: now, calendar: cal), "2025年12月13日")
        XCTAssertEqual(ChatTimestampFormatter.formatDayDivider(iso: lastYearISO, language: .en, now: now, calendar: cal), "Dec 13, 2025")
        XCTAssertEqual(ChatTimestampFormatter.formatRosterTime(iso: lastYearISO, language: .en, now: now, calendar: cal), "2025/12/13")

        // Empty / invalid ISO falls back cleanly
        XCTAssertEqual(ChatTimestampFormatter.formatRosterTime(iso: "", fallback: "22:13", language: .zh, now: now, calendar: cal), "22:13")
        XCTAssertEqual(ChatTimestampFormatter.formatMessageTime(iso: "not-a-date", fallback: "22:13", language: .zh, now: now, calendar: cal), "22:13")
        XCTAssertNil(ChatTimestampFormatter.localDayKey(iso: "", calendar: cal))
    }

    @MainActor
    func testSuspendAndResumeLifecycle() async {
        let suiteName = "AgyBotCoreTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suiteName)!
        defaults.removePersistentDomain(forName: suiteName)
        let store = AppStore(secretStore: InMemorySecretStore(), defaults: defaults)

        store.entities = [Entity(id: "chief", kind: .chief, name: "Chief")]
        store.suspendForBackground()
        XCTAssertEqual(store.entities.count, 1)

        await store.resumeFromBackground()
        XCTAssertEqual(store.entities.count, 1)
        defaults.removePersistentDomain(forName: suiteName)
    }

    func testPairingURIParserTailscaleAndEncodedHost() throws {
        let raw = "agybot://pair?v=1&url=https%3A%2F%2Fmac.tail1234.ts.net%3A8790&code=ABCD-EFGH-1234&host=Mac%20Studio"
        let parsed = try PairingURIParser.parse(raw)
        XCTAssertEqual(parsed.version, 1)
        XCTAssertEqual(parsed.baseURL, "https://mac.tail1234.ts.net:8790")
        XCTAssertEqual(parsed.code, "ABCD-EFGH-1234")
        XCTAssertEqual(parsed.hostName, "Mac Studio")
    }

    func testAnnotateDayDividersGroupsDaysAndHandlesEmptyAndInvalidTimestamps() {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(secondsFromGMT: 8 * 3600)!
        let now = ChatTimestampFormatter.parseISO("2026-12-19T09:00:00Z")! // 2026-12-19 17:00 +0800

        // Empty array
        XCTAssertTrue(
            ChatTimestampFormatter.annotateDayDividers([], language: .zh, now: now, calendar: cal).isEmpty
        )

        let msgs = [
            ChatMessage(id: "m1", threadId: "t1", role: "user", text: "a", createdAt: "2026-12-15T13:56:00Z"), // 2026-12-15 21:56 +0800
            ChatMessage(id: "m2", threadId: "t1", role: "bot", text: "b", createdAt: "invalid-date"),
            ChatMessage(id: "m3", threadId: "t1", role: "user", text: "c", createdAt: "2026-12-15T14:10:00Z"), // same day as m1 -> no duplicate divider
            ChatMessage(id: "m4", threadId: "t1", role: "user", text: "d", createdAt: "2026-12-18T02:00:00Z"), // yesterday
            ChatMessage(id: "m5", threadId: "t1", role: "bot", text: "e", createdAt: "2026-12-19T05:00:00Z"),  // today
        ]

        let annotated = ChatTimestampFormatter.annotateDayDividers(msgs, language: .zh, now: now, calendar: cal)
        XCTAssertEqual(annotated.map(\.id), ["m1", "m2", "m3", "m4", "m5"])
        XCTAssertEqual(annotated.map(\.dayDividerLabel), ["12月15日", nil, nil, "昨天", "今天"])
    }

    func testAcpModelCatalogIncludesGeminiHeliumFamily() {
        let heliumIds = [
            "gemini-helium-medium",
            "gemini-helium-low",
            "gemini-helium-high",
            "gemini-helium-xhigh",
        ]
        for id in heliumIds {
            XCTAssertTrue(AcpModelCatalog.knownModelIds.contains(id), "Missing \(id) in AcpModelCatalog")
        }
        XCTAssertEqual(AcpModelCatalog.displayLabel(for: "gemini-helium-high"), "Gemini Helium (High)")
        XCTAssertEqual(AcpModelCatalog.displayLabel(for: "gemini-helium-xhigh"), "Gemini Helium (XHigh)")
    }

    func testEntityDecodesPersonaInstructionsMemoryAndPausedRoutines() throws {
        let json = """
        {
          "id": "custom_grok_1",
          "kind": "bot",
          "name": "Grok Analyst",
          "role": "Research",
          "tone": "Concise",
          "instructions": "Verify every claim with sources.",
          "memory": "User runs Mac Studio M3 Ultra.",
          "pausedRoutines": [
            { "title": "Daily Brief", "schedule": "09:00", "description": "Summarize news", "status": "paused" }
          ],
          "sandbox": 1,
          "engine": "acp",
          "model": "gemini-4-hydrogen-medium"
        }
        """
        let decoded = try JSONDecoder().decode(Entity.self, from: Data(json.utf8))
        XCTAssertEqual(decoded.instructions, "Verify every claim with sources.")
        XCTAssertEqual(decoded.memory, "User runs Mac Studio M3 Ultra.")
        XCTAssertEqual(decoded.pausedRoutines.count, 1)
        XCTAssertEqual(decoded.pausedRoutines[0].title, "Daily Brief")
        XCTAssertEqual(decoded.pausedRoutines[0].status, "paused")

        // Backward compatibility: legacy payload without new fields decodes with safe defaults
        let legacyJson = """
        { "id": "legacy_1", "kind": "bot", "name": "Legacy Bot" }
        """
        let legacy = try JSONDecoder().decode(Entity.self, from: Data(legacyJson.utf8))
        XCTAssertEqual(legacy.instructions, "")
        XCTAssertEqual(legacy.memory, "")
        XCTAssertTrue(legacy.pausedRoutines.isEmpty)
    }

    func testGrokImportPreviewResponseDecoding() throws {
        let json = """
        {
          "ok": true,
          "format": "json",
          "warnings": ["Redacted 1 secret"],
          "totalRedactions": 1,
          "totalPausedRoutines": 1,
          "items": [
            {
              "tempId": "grok_1",
              "selected": true,
              "name": "Alpha",
              "role": "Analyst",
              "tone": "Direct",
              "instructions": "Check sources [REDACTED]",
              "memory": "Prefers bullets",
              "skills": ["research"],
              "keywords": "alpha, research",
              "pausedRoutines": [{ "title": "Weekly", "schedule": "Mon", "description": "Sync", "status": "paused" }],
              "engine": "acp",
              "model": "gemini-4-hydrogen-medium",
              "sandbox": true,
              "redactedCount": 1,
              "redactedLabels": ["api_token_prefix"],
              "conflict": { "exists": true, "existingId": "custom_1", "existingName": "Alpha", "canOverwrite": true, "isChiefName": false, "suggestedName": "Alpha (Imported)" },
              "conflictAction": "create_copy"
            }
          ]
        }
        """
        let preview = try JSONDecoder().decode(GrokImportPreviewResponse.self, from: Data(json.utf8))
        XCTAssertEqual(preview.format, "json")
        XCTAssertEqual(preview.totalRedactions, 1)
        XCTAssertEqual(preview.items.count, 1)
        XCTAssertEqual(preview.items[0].name, "Alpha")
        XCTAssertTrue(preview.items[0].conflict.exists)
        XCTAssertTrue(preview.items[0].conflict.canOverwrite)
        XCTAssertEqual(preview.items[0].pausedRoutines.count, 1)
    }
}
