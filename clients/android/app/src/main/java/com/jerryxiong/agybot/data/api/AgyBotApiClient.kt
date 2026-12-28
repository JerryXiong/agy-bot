package com.jerryxiong.agybot.data.api

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

sealed class ApiException(message: String) : Exception(message) {
    class AuthRequired : ApiException("Authentication required by remote host")
    class InvalidToken : ApiException("Device token is invalid or revoked")
    class HttpError(val status: Int, message: String) : ApiException(message)
    class NetworkError(message: String) : ApiException(message)
}

@Serializable
private data class ErrorEnvelope(
    val error: String? = null,
    val message: String? = null,
    val code: String? = null,
)

class AgyBotApiClient(
    val baseUrl: String,
    val token: String? = null,
    val okHttpClient: OkHttpClient = defaultHttpClient(),
) {
    private val normalizedBase = baseUrl.trimEnd('/')
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    private fun buildUrl(path: String, query: Map<String, String> = emptyMap()): String {
        val cleanPath = if (path.startsWith("/")) path else "/$path"
        val builder = (normalizedBase + cleanPath).toHttpUrl().newBuilder()
        for ((k, v) in query) {
            builder.addQueryParameter(k, v)
        }
        return builder.build().toString()
    }

    private fun baseRequestBuilder(url: String): Request.Builder {
        val builder = Request.Builder()
            .url(url)
            .header("Accept", "application/json")
            .header("Origin", normalizedBase)
        if (!token.isNullOrBlank()) {
            builder.header("Authorization", "Bearer $token")
            builder.header("X-Agy-Bot-Token", token)
        }
        return builder
    }

    fun mediaUrl(rawPath: String): String =
        buildUrl("/api/media", mapOf("path" to rawPath))

    fun resolveAssetUrl(rawUrl: String): String {
        if (rawUrl.isBlank()) return ""
        if (rawUrl.startsWith("http://") || rawUrl.startsWith("https://")) return rawUrl
        val clean = if (rawUrl.startsWith("/")) rawUrl else "/$rawUrl"
        return normalizedBase + clean
    }

    private suspend inline fun <reified T> executeJson(request: Request): T =
        withContext(Dispatchers.IO) {
            try {
                okHttpClient.newCall(request).execute().use { resp ->
                    val bodyText = resp.body?.string().orEmpty()
                    if (!resp.isSuccessful) {
                        val envelope = runCatching {
                            AgyJson.decodeFromString<ErrorEnvelope>(bodyText)
                        }.getOrNull()
                        val msg = envelope?.error ?: envelope?.message ?: "HTTP ${resp.code}"
                        if (resp.code == 401) {
                            if (envelope?.code == "invalid_token" || msg.contains("revoked", ignoreCase = true)) {
                                throw ApiException.InvalidToken()
                            }
                            throw ApiException.AuthRequired()
                        }
                        throw ApiException.HttpError(resp.code, msg)
                    }
                    AgyJson.decodeFromString<T>(bodyText)
                }
            } catch (e: ApiException) {
                throw e
            } catch (e: IOException) {
                throw ApiException.NetworkError(e.message ?: "Network error")
            }
        }

    suspend fun health(): HealthResponse =
        executeJson(baseRequestBuilder(buildUrl("/api/health")).get().build())

    suspend fun exchangePairingCode(code: String, deviceName: String): PairingExchangeResponse {
        @Serializable
        data class Payload(val code: String, val name: String, val platform: String = "android")
        val body = AgyJson.encodeToString(Payload(code = code, name = deviceName)).toRequestBody(jsonMedia)
        return executeJson(baseRequestBuilder(buildUrl("/api/pairing/exchange")).post(body).build())
    }

    suspend fun bootstrap(messagesLimit: Int = 50): BootstrapResponse =
        executeJson(
            baseRequestBuilder(
                buildUrl("/api/bootstrap", mapOf("messagesLimit" to messagesLimit.toString()))
            ).get().build()
        )

    suspend fun fetchLocalModels(): LocalLlmPayload =
        executeJson(
            baseRequestBuilder(buildUrl("/api/local/models")).get().build()
        )

    suspend fun fetchModelProviders(): ModelProvidersUpdatedPayload =
        executeJson(
            baseRequestBuilder(buildUrl("/api/model-providers")).get().build()
        )

    suspend fun syncDelta(since: Int, limit: Int = 200): SyncDeltaResponse =
        executeJson(
            baseRequestBuilder(
                buildUrl("/api/sync", mapOf("since" to since.toString(), "limit" to limit.toString()))
            ).get().build()
        )

    suspend fun fetchMessagesPage(
        threadId: String,
        before: String? = null,
        after: String? = null,
        limit: Int = 50,
    ): MessagesPageResponse {
        val query = LinkedHashMap<String, String>()
        query["limit"] = limit.toString()
        if (!before.isNullOrBlank()) query["before"] = before
        if (!after.isNullOrBlank()) query["after"] = after
        return executeJson(
            baseRequestBuilder(buildUrl("/api/threads/${encodeSegment(threadId)}/messages", query))
                .get()
                .build()
        )
    }

    suspend fun sendMessage(
        threadId: String,
        text: String,
        attachments: List<AttachmentItem> = emptyList(),
        clientMsgId: String,
        mode: String = "queue",
    ): SendMessageResponse {
        @Serializable
        data class Payload(
            val text: String,
            val attachments: List<AttachmentItem>,
            val clientMsgId: String,
            val mode: String,
        )
        val body = AgyJson.encodeToString(
            Payload(text = text, attachments = attachments, clientMsgId = clientMsgId, mode = mode)
        ).toRequestBody(jsonMedia)
        return executeJson(
            baseRequestBuilder(buildUrl("/api/threads/${encodeSegment(threadId)}/messages"))
                .post(body)
                .build()
        )
    }

    suspend fun uploadBinary(
        bytes: ByteArray,
        filename: String,
        mimeType: String,
    ): UploadResponse {
        val media = runCatching { mimeType.toMediaType() }.getOrElse { "application/octet-stream".toMediaType() }
        val req = baseRequestBuilder(buildUrl("/api/uploads", mapOf("name" to filename)))
            .header("X-Filename", filename)
            .post(bytes.toRequestBody(media))
            .build()
        return executeJson(req)
    }

    suspend fun resolvePermission(
        permissionId: String,
        optionId: String?,
        remember: Boolean = false,
        cancelled: Boolean = false,
    ) {
        @Serializable
        data class Payload(
            val optionId: String? = null,
            val remember: Boolean = false,
            val cancelled: Boolean = false,
        )
        val body = AgyJson.encodeToString(
            Payload(optionId = optionId, remember = remember, cancelled = cancelled)
        ).toRequestBody(jsonMedia)
        withContext(Dispatchers.IO) {
            okHttpClient.newCall(
                baseRequestBuilder(buildUrl("/api/permissions/${encodeSegment(permissionId)}"))
                    .post(body)
                    .build()
            ).execute().use { resp ->
                if (!resp.isSuccessful) {
                    throw ApiException.HttpError(resp.code, "Permission response failed (${resp.code})")
                }
            }
        }
    }

    suspend fun cancelRun(runId: String) {
        val body = "{}".toRequestBody(jsonMedia)
        withContext(Dispatchers.IO) {
            okHttpClient.newCall(
                baseRequestBuilder(buildUrl("/api/runs/${encodeSegment(runId)}/cancel"))
                    .post(body)
                    .build()
            ).execute().close()
        }
    }

    suspend fun promoteRun(runId: String) {
        val body = "{}".toRequestBody(jsonMedia)
        withContext(Dispatchers.IO) {
            okHttpClient.newCall(
                baseRequestBuilder(buildUrl("/api/runs/${encodeSegment(runId)}/promote"))
                    .post(body)
                    .build()
            ).execute().close()
        }
    }

    suspend fun markRead(threadId: String) {
        val body = "{}".toRequestBody(jsonMedia)
        withContext(Dispatchers.IO) {
            okHttpClient.newCall(
                baseRequestBuilder(buildUrl("/api/threads/${encodeSegment(threadId)}/read"))
                    .post(body)
                    .build()
            ).execute().close()
        }
    }

    suspend fun switchModel(botId: String, engine: String, model: String): BotMutationResponse {
        @Serializable
        data class Payload(val engine: String, val model: String)
        val body = AgyJson.encodeToString(Payload(engine = engine, model = model)).toRequestBody(jsonMedia)
        return executeJson(
            baseRequestBuilder(buildUrl("/api/bots/${encodeSegment(botId)}"))
                .patch(body)
                .build()
        )
    }

    suspend fun listSessions(botId: String): SessionsListResponse =
        executeJson(
            baseRequestBuilder(buildUrl("/api/bots/${encodeSegment(botId)}/sessions"))
                .get()
                .build()
        )

    suspend fun createNewSession(botId: String): SessionMutationResponse {
        val body = "{}".toRequestBody(jsonMedia)
        return executeJson(
            baseRequestBuilder(buildUrl("/api/bots/${encodeSegment(botId)}/sessions"))
                .post(body)
                .build()
        )
    }

    suspend fun activateSession(botId: String, sessionId: String): SessionMutationResponse {
        val body = "{}".toRequestBody(jsonMedia)
        return executeJson(
            baseRequestBuilder(
                buildUrl("/api/bots/${encodeSegment(botId)}/sessions/${encodeSegment(sessionId)}/activate")
            ).post(body).build()
        )
    }

    suspend fun deleteSession(botId: String, sessionId: String) {
        withContext(Dispatchers.IO) {
            okHttpClient.newCall(
                baseRequestBuilder(
                    buildUrl("/api/bots/${encodeSegment(botId)}/sessions/${encodeSegment(sessionId)}")
                ).delete().build()
            ).execute().close()
        }
    }

    // === Scheduled Jobs (v0.5.0) ===

    suspend fun listScheduledJobs(): ScheduledJobsListResponse =
        executeJson(
            baseRequestBuilder(buildUrl("/api/jobs"))
                .get()
                .build()
        )

    suspend fun toggleScheduledJob(jobId: String, enabled: Boolean): ScheduledJobMutationResponse {
        @Serializable
        data class Payload(val enabled: Boolean)
        val body = AgyJson.encodeToString(Payload(enabled = enabled)).toRequestBody(jsonMedia)
        return executeJson(
            baseRequestBuilder(buildUrl("/api/jobs/${encodeSegment(jobId)}"))
                .patch(body)
                .build()
        )
    }

    suspend fun runScheduledJobNow(jobId: String): ScheduledJobRunNowResponse {
        val body = "{}".toRequestBody(jsonMedia)
        return executeJson(
            baseRequestBuilder(buildUrl("/api/jobs/${encodeSegment(jobId)}/run"))
                .post(body)
                .build()
        )
    }

    suspend fun resolveScheduledJobApproval(approvalId: String, decision: String) {
        @Serializable
        data class Payload(val decision: String)
        val body = AgyJson.encodeToString(Payload(decision = decision)).toRequestBody(jsonMedia)
        withContext(Dispatchers.IO) {
            okHttpClient.newCall(
                baseRequestBuilder(buildUrl("/api/jobs/approvals/${encodeSegment(approvalId)}/resolve"))
                    .post(body)
                    .build()
            ).execute().close()
        }
    }

    private fun encodeSegment(seg: String): String =
        java.net.URLEncoder.encode(seg, "UTF-8").replace("+", "%20")

    companion object {
        fun defaultHttpClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }
}
