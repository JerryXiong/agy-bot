package com.jerryxiong.agybot.data.api

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import okhttp3.Call
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit

data class SseEvent(
    val id: String? = null,
    val event: String = "message",
    val data: String = "",
)

@Serializable
data class SseReadyPayload(
    val ok: Boolean = true,
    val serverInstanceId: String? = null,
    val latestEventId: Int? = null,
    val replayed: Int = 0,
    val syncRequired: Boolean = false,
)

@Serializable
private data class SseSupersededPayload(
    val reason: String? = null,
)

/**
 * Pure Kotlin stateful SSE frame parser following the WHATWG EventSource specification.
 */
class SseFrameParser {
    private var currentId: String? = null
    private var currentEvent: String? = null
    private val dataLines = mutableListOf<String>()

    fun feedLine(rawLine: String): SseEvent? {
        val line = rawLine.trimEnd('\r')
        if (line.isEmpty()) {
            return flush()
        }
        if (line.startsWith(":")) {
            return null // SSE comment / keepalive
        }
        val colonIdx = line.indexOf(':')
        val field: String
        val value: String
        if (colonIdx == -1) {
            field = line
            value = ""
        } else {
            field = line.substring(0, colonIdx)
            val afterColon = line.substring(colonIdx + 1)
            value = if (afterColon.startsWith(" ")) afterColon.substring(1) else afterColon
        }
        when (field) {
            "id" -> if (!value.contains('\u0000')) currentId = value
            "event" -> currentEvent = value
            "data" -> dataLines.add(value)
        }
        return null
    }

    fun flush(): SseEvent? {
        if (dataLines.isEmpty() && currentEvent == null) {
            return null
        }
        val event = SseEvent(
            id = currentId,
            event = currentEvent?.ifBlank { "message" } ?: "message",
            data = dataLines.joinToString("\n"),
        )
        currentEvent = null
        dataLines.clear()
        return event
    }
}

class SseClient(
    private val baseUrl: String,
    private val token: String?,
    private val clientId: String = "android_${UUID.randomUUID().toString().take(8)}",
) {
    enum class State { CONNECTING, LIVE, RECONNECTING, AUTH_REVOKED, STOPPED }

    private val streamHttpClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .build()

    @Volatile
    private var activeCall: Call? = null
    private var job: Job? = null
    private var lastEventId: String? = null

    fun start(
        scope: CoroutineScope,
        onState: (State) -> Unit,
        onEvent: (SseEvent) -> Unit,
        onReconnected: () -> Unit,
    ) {
        stop()
        job = scope.launch(Dispatchers.IO) {
            var attempt = 0
            var hasConnectedOnce = false
            while (isActive) {
                onState(if (attempt == 0) State.CONNECTING else State.RECONNECTING)
                var stopLoop = false
                try {
                    val urlBuilder = "${baseUrl.trimEnd('/')}/api/events".toHttpUrl().newBuilder()
                        .addQueryParameter("clientId", clientId)
                    lastEventId?.let { urlBuilder.addQueryParameter("lastEventId", it) }

                    // Accept-Encoding: identity disables OkHttp transparent gzip so reverse proxies
                    // (Tailscale Serve / Nginx) flush every SSE frame immediately without block buffering.
                    val reqBuilder = Request.Builder()
                        .url(urlBuilder.build())
                        .header("Accept", "text/event-stream")
                        .header("Accept-Encoding", "identity")
                        .header("Cache-Control", "no-cache")
                        .header("Origin", baseUrl.trimEnd('/'))
                    if (!token.isNullOrBlank()) {
                        reqBuilder.header("Authorization", "Bearer $token")
                        reqBuilder.header("X-Agy-Bot-Token", token)
                    }
                    lastEventId?.let { reqBuilder.header("Last-Event-ID", it) }

                    val call = streamHttpClient.newCall(reqBuilder.build())
                    activeCall = call
                    call.execute().use { resp ->
                        if (resp.code == 401 || resp.code == 403) {
                            stopLoop = true
                            onState(State.AUTH_REVOKED)
                            return@launch
                        }
                        if (!resp.isSuccessful) {
                            throw IOException("SSE HTTP ${resp.code}")
                        }
                        val source = resp.body?.source() ?: throw IOException("Empty SSE body")
                        attempt = 0
                        onState(State.LIVE)
                        if (hasConnectedOnce) {
                            onReconnected()
                        }
                        hasConnectedOnce = true

                        val parser = SseFrameParser()
                        while (isActive) {
                            val line = source.readUtf8Line() ?: break
                            val ev = parser.feedLine(line) ?: continue
                            if (!ev.id.isNullOrBlank()) lastEventId = ev.id
                            if (ev.event == "ready" && ev.data.isNotBlank()) {
                                val ready = runCatching { AgyJson.decodeFromString<SseReadyPayload>(ev.data) }.getOrNull()
                                val latest = ready?.latestEventId
                                if (latest != null && latest > (lastEventId?.toIntOrNull() ?: 0)) {
                                    lastEventId = latest.toString()
                                }
                            }
                            if (ev.event == "auth_revoked") {
                                stopLoop = true
                                onEvent(ev)
                                onState(State.AUTH_REVOKED)
                                return@launch
                            }
                            if (ev.event == "superseded") {
                                val payload = runCatching { AgyJson.decodeFromString<SseSupersededPayload>(ev.data) }.getOrNull()
                                if (payload?.reason != "replaced") {
                                    stopLoop = true
                                    onState(State.STOPPED)
                                    return@launch
                                }
                            }
                            onEvent(ev)
                        }
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    // Transient network drop; backoff and retry below.
                } finally {
                    activeCall = null
                }
                if (stopLoop || !isActive) break
                attempt += 1
                val backoffMs = minOf(15_000L, 1000L * (1L shl minOf(attempt - 1, 4)))
                delay(backoffMs)
            }
        }
    }

    fun stop() {
        activeCall?.cancel()
        activeCall = null
        job?.cancel()
        job = null
    }
}
