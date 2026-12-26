package com.jerryxiong.agybot

import com.jerryxiong.agybot.data.api.AcpModelCatalog
import com.jerryxiong.agybot.data.api.AcpModelInfo
import com.jerryxiong.agybot.data.api.ActiveRunInfo
import com.jerryxiong.agybot.data.api.AgyBotApiClient
import com.jerryxiong.agybot.data.api.AgyJson
import com.jerryxiong.agybot.data.api.ApiException
import com.jerryxiong.agybot.data.api.BootstrapResponse
import com.jerryxiong.agybot.data.api.ChatMessage
import com.jerryxiong.agybot.data.api.Entity
import com.jerryxiong.agybot.data.api.LocalModelItem
import com.jerryxiong.agybot.data.api.ModelProviderConfig
import com.jerryxiong.agybot.data.api.PairingUriParser
import com.jerryxiong.agybot.data.api.PendingPermission
import com.jerryxiong.agybot.data.api.SseFrameParser
import com.jerryxiong.agybot.data.api.ToolCallSummary
import com.jerryxiong.agybot.data.api.formatModelDisplay
import com.jerryxiong.agybot.state.AgyBotStore
import com.jerryxiong.agybot.state.AgyBotUiState
import com.jerryxiong.agybot.ui.chat.stableTailParagraph
import com.jerryxiong.agybot.util.ChatTimestampFormatter
import com.jerryxiong.agybot.util.MarkdownBlock
import com.jerryxiong.agybot.util.MarkdownParser
import com.jerryxiong.agybot.util.SyntaxHighlighter
import com.jerryxiong.agybot.util.SyntaxTokenKind
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneOffset

class AgyBotAndroidCoreTest {

    @Test
    fun pairingUriParserHandlesTailscaleLoopbackAndRejectsRemoteHttp() {
        val raw = "agybot://pair?v=1&url=https%3A%2F%2Fmac.tail1234.ts.net%3A8790&code=abcd-efgh-1234&host=Mac%20Studio"
        val parsed = PairingUriParser.parse(raw)
        assertEquals(1, parsed.version)
        assertEquals("https://mac.tail1234.ts.net:8790", parsed.baseUrl)
        assertEquals("ABCD-EFGH-1234", parsed.code)
        assertEquals("Mac Studio", parsed.hostName)

        // Loopback HTTP allowed for local ADB reverse / emulator testing
        assertEquals("http://127.0.0.1:8790", PairingUriParser.normalizeBaseUrl("http://127.0.0.1:8790/"))
        assertEquals("http://10.0.2.2:8790", PairingUriParser.normalizeBaseUrl("http://10.0.2.2:8790"))

        // Remote plain HTTP rejected
        val remoteErr = runCatching { PairingUriParser.normalizeBaseUrl("http://example.com:8790") }.exceptionOrNull()
        assertNotNull(remoteErr)
    }

    @Test
    fun sseFrameParserHandlesMultilineEventsCommentsAndIds() {
        val parser = SseFrameParser()
        assertNull(parser.feedLine(": keepalive"))
        assertNull(parser.feedLine("id: 42"))
        assertNull(parser.feedLine("event: message_updated"))
        assertNull(parser.feedLine("data: {\"line\":1}"))
        assertNull(parser.feedLine("data: {\"line\":2}"))
        val ev = parser.feedLine("")
        assertNotNull(ev)
        assertEquals("42", ev!!.id)
        assertEquals("message_updated", ev.event)
        assertEquals("{\"line\":1}\n{\"line\":2}", ev.data)
    }

    @Test
    fun markdownParserAndHighlighterHandleStreamingFencesTablesAndLists() {
        val md = """
            # Release Notes
            > Always verify invariants.
            - Item A
            - Item B

            | Col1 | Col2 |
            | --- | --- |
            | Val1 | Val2 |

            ```kotlin
            val count = 42 // answer
            fun greet() = "hello"
        """.trimIndent()

        val blocks = MarkdownParser.parse(md)
        assertTrue(blocks.any { it is MarkdownBlock.Heading && it.level == 1 && it.text == "Release Notes" })
        assertTrue(blocks.any { it is MarkdownBlock.Quote })
        assertTrue(blocks.any { it is MarkdownBlock.BulletList && it.items.size == 2 })
        assertTrue(blocks.any { it is MarkdownBlock.Table && it.headers == listOf("Col1", "Col2") && it.rows.size == 1 })
        val codeBlock = blocks.filterIsInstance<MarkdownBlock.CodeBlock>().firstOrNull()
        assertNotNull(codeBlock)
        assertEquals("kotlin", codeBlock!!.language)

        val tokens = SyntaxHighlighter.tokenize(codeBlock.code)
        assertTrue(tokens.any { it.kind == SyntaxTokenKind.KEYWORD && it.text == "val" })
        assertTrue(tokens.any { it.kind == SyntaxTokenKind.NUMBER && it.text == "42" })
        assertTrue(tokens.any { it.kind == SyntaxTokenKind.COMMENT })
        assertTrue(tokens.any { it.kind == SyntaxTokenKind.STRING && it.text == "\"hello\"" })
    }

    @Test
    fun timestampFormatterAnnotatesLocalDayDividersInZhAndEn() {
        val zone = ZoneOffset.ofHours(8)
        val now = Instant.parse("2026-12-25T08:00:00Z") // 2026-12-25 16:00 +08
        val msgs = listOf(
            ChatMessage(id = "1", seq = 1, role = "user", text = "old", createdAt = "2026-12-20T04:00:00Z"),
            ChatMessage(id = "2", seq = 2, role = "bot", text = "same day", createdAt = "2026-12-20T06:00:00Z"),
            ChatMessage(id = "3", seq = 3, role = "user", text = "yesterday", createdAt = "2026-12-24T05:00:00Z"),
            ChatMessage(id = "4", seq = 4, role = "bot", text = "today", createdAt = "2026-12-25T07:30:00Z"),
        )
        val zh = ChatTimestampFormatter.annotateDayDividers(msgs, isZh = true, now = now, zone = zone)
        assertEquals(listOf("12月20日", null, "昨天", "今天"), zh.map { it.dayDividerLabel })
        assertEquals("15:30", zh.last().displayTime)

        val en = ChatTimestampFormatter.annotateDayDividers(msgs, isZh = false, now = now, zone = zone)
        assertEquals(listOf("Dec 20", null, "Yesterday", "Today"), en.map { it.dayDividerLabel })
    }

    @Test
    fun entityDecodingHandlesFlexibleSqliteBooleansAndExtendedFields() {
        val raw = """
            {
              "id": "custom_1",
              "kind": "bot",
              "name": "Nova",
              "pinned": 1,
              "sandbox": 0,
              "custom": 1,
              "engine": "local",
              "model": "omlx::qwen3",
              "instructions": "Be concise",
              "memory": "Prefers Kotlin",
              "pausedRoutines": [{"title":"Daily","schedule":"09:00","description":"Check","status":"paused"}]
            }
        """.trimIndent()
        val entity = AgyJson.decodeFromString<Entity>(raw)
        assertTrue(entity.pinned)
        assertFalse(entity.sandbox)
        assertTrue(entity.custom)
        assertTrue(entity.isLocalEngine)
        assertEquals("Be concise", entity.instructions)
        assertEquals("Prefers Kotlin", entity.memory)
        assertEquals(1, entity.pausedRoutines.size)
    }

    @Test
    fun apiClientHandlesBootstrapUploadAuthErrorAndModelSwitch() = runTest {
        val server = MockWebServer()
        server.start()
        try {
            server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody(
                        """
                        {
                          "ok": true,
                          "version": "0.4.0",
                          "protocolVersion": 1,
                          "syncCursor": 12,
                          "entities": [{"id":"chief","kind":"chief","name":"Chief","pinned":1,"sandbox":1}],
                          "messagesByThread": {},
                          "activeRuns": [],
                          "pendingPermissions": []
                        }
                        """.trimIndent()
                    )
            )
            server.enqueue(
                MockResponse()
                    .setResponseCode(200)
                    .setBody("""{"ok":true,"attachment":{"id":"att_1","name":"test.png","mimeType":"image/png","isImage":true}}""")
            )
            server.enqueue(
                MockResponse()
                    .setResponseCode(401)
                    .setBody("""{"error":"Token revoked","code":"invalid_token"}""")
            )

            val client = AgyBotApiClient(baseUrl = server.url("/").toString(), token = "agy_tok_test")
            val boot = client.bootstrap(messagesLimit = 50)
            assertEquals("0.4.0", boot.version)
            assertEquals(12, boot.syncCursor)
            assertEquals(1, boot.entities.size)

            val req1 = server.takeRequest()
            assertEquals("Bearer agy_tok_test", req1.getHeader("Authorization"))
            assertEquals("agy_tok_test", req1.getHeader("X-Agy-Bot-Token"))

            val upload = client.uploadBinary(byteArrayOf(1, 2, 3), "test.png", "image/png")
            assertEquals("att_1", upload.attachment?.id)
            val req2 = server.takeRequest()
            assertEquals("test.png", req2.getHeader("X-Filename"))

            val authErr = runCatching { client.health() }.exceptionOrNull()
            assertTrue(authErr is ApiException.InvalidToken)
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun apiClientCoversSessionsPermissionsSyncDeltaAndModelSwitch() = runTest {
        val server = MockWebServer()
        server.start()
        try {
            // 1. switchModel PATCH /api/bots/:id
            server.enqueue(
                MockResponse().setResponseCode(200).setBody(
                    """{"ok":true,"entity":{"id":"chief","kind":"chief","name":"Chief","engine":"acp","model":"gemini-helium-high"}}"""
                )
            )
            // 2. listSessions GET /api/bots/:id/sessions
            server.enqueue(
                MockResponse().setResponseCode(200).setBody(
                    """{"ok":true,"botId":"chief","sessions":[{"id":"s1","botId":"chief","title":"First","isActive":1,"messageCount":4},{"id":"s2","botId":"chief","title":"Archived","isActive":0,"messageCount":2}]}"""
                )
            )
            // 3. createNewSession POST /api/bots/:id/sessions
            server.enqueue(
                MockResponse().setResponseCode(201).setBody(
                    """{"ok":true,"session":{"id":"s3","botId":"chief","title":"New","isActive":1},"reusedEmpty":false}"""
                )
            )
            // 4. resolvePermission POST /api/permissions/:id
            server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
            // 5. syncDelta GET /api/sync
            server.enqueue(
                MockResponse().setResponseCode(200).setBody(
                    """{"syncCursor":20,"nextCursor":20,"hasMore":false,"messages":[{"id":"m20","seq":20,"updatedSeq":20,"threadId":"chief","role":"bot","text":"Synced reply"}],"clearedThreads":[],"entities":[]}"""
                )
            )

            val client = AgyBotApiClient(baseUrl = server.url("/").toString(), token = "agy_tok_qa")
            val switched = client.switchModel("chief", "acp", "gemini-helium-high")
            assertEquals("gemini-helium-high", switched.resolvedEntity?.model)
            assertEquals("PATCH", server.takeRequest().method)

            val sessions = client.listSessions("chief")
            assertEquals(2, sessions.sessions.size)
            assertTrue(sessions.sessions[0].isActive)
            assertFalse(sessions.sessions[1].isActive)
            assertEquals("GET", server.takeRequest().method)

            val created = client.createNewSession("chief")
            assertEquals("s3", created.session?.id)
            assertEquals("POST", server.takeRequest().method)

            client.resolvePermission("perm_1", optionId = "allow_once", remember = false, cancelled = false)
            val permReq = server.takeRequest()
            assertEquals("/api/permissions/perm_1", permReq.path)
            assertTrue(permReq.body.readUtf8().contains("allow_once"))

            val delta = client.syncDelta(since = 10)
            assertEquals(20, delta.nextCursor)
            assertEquals(1, delta.messages.size)
            assertEquals("Synced reply", delta.messages[0].text)
            assertTrue(server.takeRequest().path.orEmpty().contains("since=10"))
        } finally {
            server.shutdown()
        }
    }

    @Test
    fun modelCatalogAndPrefixFormattingMatchMacParity() {
        // Full 7-group ACP catalog parity (27 official models including Orchestrator, Claude 5.5, Tier Aliases)
        assertEquals(7, AcpModelCatalog.groups.size)
        assertEquals(27, AcpModelCatalog.presets.size)
        assertEquals("Orchestrator (Neon)", AcpModelCatalog.displayLabel("gemini-pro-orchestrator-neon"))
        assertEquals("Orchestrator (Carbon)", AcpModelCatalog.displayLabel("gemini-pro-orchestrator"))
        assertEquals("Claude Opus 5.5 (High)", AcpModelCatalog.displayLabel("claude-opus-5-5-high"))
        assertEquals("Gemini 4 Neon (XHigh)", AcpModelCatalog.displayLabel("gemini-4-neon-xhigh"))
        assertEquals("Gemini 4 Carbon (Medium)", AcpModelCatalog.displayLabel("gemini-4-carbon-medium"))
        assertEquals("Pro (Auto)", AcpModelCatalog.displayLabel("pro"))

        // Discovered ACP model fallback when not in static catalog
        val discovered = listOf(AcpModelInfo(modelId = "gemini-future-ultra", name = "Gemini Future Ultra"))
        assertEquals("Gemini Future Ultra", AcpModelCatalog.displayLabel("gemini-future-ultra", discovered))

        // Chief / ACP entity formatting matches Mac modelPillLabel
        val chief = Entity(id = "chief", kind = "chief", name = "Chief", engine = "acp", model = "gemini-pro-orchestrator-neon")
        assertEquals("Orchestrator (Neon)", formatModelDisplay(chief, acpModels = discovered))

        // Local/OpenAI multi-provider prefix formatting ("ProviderName · rawModel") matches Mac displayLabelForLocalModel
        val providers = listOf(
            ModelProviderConfig(id = "omlx", name = "oMLX", preset = "omlx"),
            ModelProviderConfig(id = "deepseek", name = "DeepSeek", preset = "deepseek"),
        )
        val localModels = listOf(
            LocalModelItem(
                id = "omlx::qwen3-coder-next-ud",
                modelId = "qwen3-coder-next-ud",
                label = "qwen3-coder-next-ud",
                providerId = "omlx",
                providerName = "oMLX",
                maxModelLen = 131072,
            ),
            LocalModelItem(
                id = "deepseek::deepseek-reasoner",
                modelId = "deepseek-reasoner",
                label = "deepseek-reasoner",
                providerId = "deepseek",
                providerName = "DeepSeek",
            ),
        )
        val coderBot = Entity(
            id = "coder",
            kind = "bot",
            name = "Coder",
            engine = "local",
            model = "omlx::qwen3-coder-next-ud",
        )
        assertEquals(
            "oMLX · qwen3-coder-next-ud",
            formatModelDisplay(coderBot, localModels = localModels, modelProviders = providers),
        )

        val uiState = AgyBotUiState(
            acpModels = discovered,
            localModels = localModels,
            modelProviders = providers,
        )
        assertEquals("oMLX · qwen3-coder-next-ud", uiState.formatModelDisplay(coderBot))
        assertEquals("Orchestrator (Neon)", uiState.formatModelDisplay(chief))
        val grouped = uiState.groupedLocalModels()
        assertEquals(2, grouped.size)
        assertEquals("oMLX", grouped[0].providerName)
        assertEquals("DeepSeek", grouped[1].providerName)
    }

    @Test
    fun bootstrapDecodesSidecarLocalLlmProvidersToolsAndActiveRuns() {
        val raw = """
            {
              "version": "0.4.0",
              "protocolVersion": 1,
              "syncCursor": 55,
              "acpAvailable": true,
              "acpModels": [
                {"modelId": "gemini-4-neon-xhigh", "name": "Gemini 4 Neon (XHigh)"},
                {"modelId": "gemini-custom-preview", "name": "Gemini Custom Preview"}
              ],
              "modelProviders": [
                {"id": "omlx", "name": "oMLX", "preset": "omlx", "baseUrl": "http://127.0.0.1:8000", "enabled": true}
              ],
              "localLlm": {
                "ok": true,
                "baseUrl": "http://127.0.0.1:8000",
                "preset": "omlx",
                "models": [
                  {
                    "id": "omlx::qwen3-coder",
                    "modelId": "qwen3-coder",
                    "label": "qwen3-coder",
                    "providerId": "omlx",
                    "providerName": "oMLX",
                    "maxModelLen": 131072
                  }
                ]
              },
              "localToolsCatalog": {
                "readOnly": [{"name": "read_file", "kind": "read", "requiresApproval": false}],
                "engineering": [{"name": "run_command", "kind": "execute", "requiresApproval": true}],
                "unsupportedModelKeys": []
              },
              "entities": [
                {"id": "chief", "kind": "chief", "name": "Chief", "engine": "acp", "model": "gemini-pro-orchestrator-neon"}
              ],
              "messagesByThread": {},
              "activeRuns": [
                {
                  "runId": "run_1",
                  "threadId": "chief",
                  "botId": "chief",
                  "botName": "Chief",
                  "status": "tool_calling",
                  "label": "Chief running grep_search (step 2)...",
                  "toolCalls": [
                    {"toolCallId": "tc_1", "name": "grep_search", "summary": "grep_search \"run_status\"", "status": "running"}
                  ],
                  "thinking": "Checking SSE payload schema first.",
                  "steps": [
                    {"stepIndex": 1, "thinking": "Step 1", "toolCalls": [{"name": "read_file", "summary": "read_file main.mjs"}], "hasContent": false}
                  ],
                  "partialText": "",
                  "startedAt": 1766723817000,
                  "active": true
                }
              ],
              "pendingPermissions": [
                {
                  "id": "perm_9",
                  "runId": "run_1",
                  "threadId": "chief",
                  "botId": "chief",
                  "botName": "Chief",
                  "toolCall": {"title": "Run shell command", "name": "run_command", "kind": "execute", "rawInput": {"command": "git status"}},
                  "options": [
                    {"optionId": "allow_once", "name": "Allow Once", "kind": "allow_once"},
                    {"optionId": "reject_once", "name": "Reject", "kind": "reject_once"}
                  ],
                  "grantPreview": {"signature": "cmd:git status", "displayLabel": "Always allow git status", "matchKind": "cmd"},
                  "createdAt": 1766723817000
                }
              ]
            }
        """.trimIndent()

        val boot = AgyJson.decodeFromString<BootstrapResponse>(raw)
        assertTrue(boot.resolvedLocalAvailable)
        assertEquals(1, boot.resolvedLocalModels.size)
        assertEquals("omlx::qwen3-coder", boot.resolvedLocalModels[0].id)
        assertEquals(1, boot.modelProviders.size)
        assertEquals("oMLX", boot.modelProviders[0].name)

        // Sidecar localToolsCatalog maps readOnly & engineering cleanly
        assertEquals(listOf("read_file"), boot.localToolsCatalog?.effectiveReadOnlyTools?.map { it.name })
        assertEquals(listOf("run_command"), boot.localToolsCatalog?.effectiveWriteTools?.map { it.name })

        // ActiveRunInfo preserves live thinking, toolCalls, steps, label, startedAt
        assertEquals(1, boot.activeRuns.size)
        val run = boot.activeRuns[0]
        assertFalse(run.isTerminal)
        assertEquals("Chief running grep_search (step 2)...", run.label)
        assertEquals("Chief running grep_search (step 2)...", run.toolName)
        assertEquals("Checking SSE payload schema first.", run.thinking)
        assertEquals(1, run.toolCalls.size)
        assertTrue(run.toolCalls[0].isRunning)
        assertEquals("grep_search \"run_status\"", run.toolCalls[0].displayLabel)

        // PendingPermission decodes numeric createdAt, toolCall.rawInput, and grantPreview
        assertEquals(1, boot.pendingPermissions.size)
        val perm = boot.pendingPermissions[0]
        assertEquals("Run shell command", perm.displayTitle)
        assertTrue(perm.displayDetail.contains("git status"))
        assertEquals("cmd:git status", perm.effectiveSignature)
        assertEquals("Always allow git status", perm.effectiveAlwaysAllowLabel)
        assertEquals("1766723817000", perm.createdAt)
    }

    @Test
    fun sseRunStatusLifecycleAndReasoningMessageMetaDecodeCleanly() {
        val parser = SseFrameParser()
        val frameJson = """
            {
              "runId": "r_live",
              "threadId": "chief",
              "botId": "chief",
              "botName": "Chief",
              "status": "streaming",
              "label": "Chief streaming reply...",
              "toolCalls": [
                {"name": "read_file", "summary": "read_file Models.kt", "status": "done"},
                {"name": "grep_search", "summary": "grep_search SseClient", "status": "running"}
              ],
              "thinking": "First paragraph.\n\nSecond paragraph reasoning.",
              "partialText": "Here is the fix:\n- Item 1",
              "active": true
            }
        """.trimIndent().replace("\n", "")

        assertNull(parser.feedLine("id: 101"))
        assertNull(parser.feedLine("event: run_status"))
        assertNull(parser.feedLine("data: $frameJson"))
        val ev = parser.feedLine("")
        assertNotNull(ev)
        assertEquals("run_status", ev!!.event)

        val liveRun = AgyJson.decodeFromString<ActiveRunInfo>(ev.data)
        assertFalse(liveRun.isTerminal)
        assertFalse(liveRun.isQueued)
        assertEquals(2, liveRun.toolCalls.size)
        assertEquals("Here is the fix:\n- Item 1", liveRun.partialText)
        assertEquals("Second paragraph reasoning.", stableTailParagraph(liveRun.thinking))

        // Verify store merge & transition significance
        val afterStart = AgyBotStore.mergeActiveRunStatus(emptyList(), liveRun)
        assertEquals(1, afterStart.size)
        assertTrue(AgyBotStore.isSignificantRunTransition(null, liveRun))

        // Pure partial text growth is throttled (not significant)
        val deltaRun = liveRun.copy(partialText = liveRun.partialText + " more")
        assertFalse(AgyBotStore.isSignificantRunTransition(liveRun, deltaRun))

        // New tool call IS significant (commits immediately)
        val newToolRun = liveRun.copy(
            toolCalls = liveRun.toolCalls + ToolCallSummary(name = "edit_file", summary = "edit_file Models.kt", status = "running"),
        )
        assertTrue(AgyBotStore.isSignificantRunTransition(liveRun, newToolRun))

        // Terminal run_status removes run cleanly
        val doneRun = liveRun.copy(status = "done", active = false)
        assertTrue(doneRun.isTerminal)
        assertTrue(AgyBotStore.mergeActiveRunStatus(afterStart, doneRun).isEmpty())

        // Persisted assistant message with Sidecar meta.reasoning decodes cleanly
        val msgJson = """
            {
              "id": "m_done",
              "seq": 88,
              "threadId": "chief",
              "role": "bot",
              "text": "All fixed!",
              "meta": {
                "reasoning": {
                  "thinking": "Verified both issues.",
                  "toolCalls": [{"name": "read_file", "summary": "read_file Models.kt"}],
                  "durationMs": 3200,
                  "model": "gemini-pro-orchestrator-neon"
                }
              }
            }
        """.trimIndent()
        val msg = AgyJson.decodeFromString<ChatMessage>(msgJson)
        assertNotNull(msg.meta)
        assertTrue(msg.meta!!.hasReasoningDetails)
        assertEquals("Verified both issues.", msg.meta!!.effectiveThinking)
        assertEquals(1, msg.meta!!.effectiveToolCalls.size)
        assertEquals(3200L, msg.meta!!.effectiveDurationMs)

        // Sidecar routing_trace message decodes summaryTitle and steps
        val traceJson = """
            {
              "id": "m_trace",
              "seq": 89,
              "threadId": "grp_1",
              "role": "bot",
              "type": "routing_trace",
              "text": "",
              "meta": {
                "summaryTitle": "Delegated to Coder & QA",
                "steps": [
                  {"label": "Coder fixing bug", "done": true, "status": "done"},
                  {"label": "QA verifying", "done": false, "status": "running"}
                ]
              }
            }
        """.trimIndent()
        val trace = AgyJson.decodeFromString<ChatMessage>(traceJson)
        assertEquals("Delegated to Coder & QA", trace.meta?.effectiveRoutingSummary)
        assertEquals(2, trace.meta?.steps?.size)
        assertTrue(trace.meta!!.steps[0].isDone)
        assertFalse(trace.meta!!.steps[1].isDone)
    }

    @Test
    fun apiClientFetchLocalModelsDecodesMultiProviderResponse() = runTest {
        val server = MockWebServer()
        server.start()
        try {
            server.enqueue(
                MockResponse().setResponseCode(200).setBody(
                    """
                    {
                      "ok": true,
                      "baseUrl": "http://127.0.0.1:8000",
                      "preset": "omlx",
                      "models": [
                        {"id": "omlx::qwen3", "modelId": "qwen3", "label": "qwen3", "providerId": "omlx", "providerName": "oMLX", "maxModelLen": 131072}
                      ],
                      "providers": [
                        {"providerId": "omlx", "providerName": "oMLX", "preset": "omlx", "enabled": true, "ok": true, "models": []}
                      ]
                    }
                    """.trimIndent()
                )
            )
            val client = AgyBotApiClient(baseUrl = server.url("/").toString(), token = "tok")
            val llm = client.fetchLocalModels()
            assertTrue(llm.ok)
            assertEquals(1, llm.models.size)
            assertEquals("qwen3", llm.models[0].rawModelId)
            assertEquals("/api/local/models", server.takeRequest().path)
        } finally {
            server.shutdown()
        }
    }
}
