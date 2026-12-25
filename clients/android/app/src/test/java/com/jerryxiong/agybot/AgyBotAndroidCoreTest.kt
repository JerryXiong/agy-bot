package com.jerryxiong.agybot

import com.jerryxiong.agybot.data.api.AgyBotApiClient
import com.jerryxiong.agybot.data.api.AgyJson
import com.jerryxiong.agybot.data.api.ApiException
import com.jerryxiong.agybot.data.api.ChatMessage
import com.jerryxiong.agybot.data.api.Entity
import com.jerryxiong.agybot.data.api.PairingUriParser
import com.jerryxiong.agybot.data.api.SseFrameParser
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
}
