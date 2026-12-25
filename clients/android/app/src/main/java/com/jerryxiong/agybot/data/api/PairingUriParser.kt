package com.jerryxiong.agybot.data.api

import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets

data class ParsedPairingUri(
    val version: Int,
    val baseUrl: String,
    val code: String,
    val hostName: String?,
)

object PairingUriParser {
    fun parse(rawInput: String): ParsedPairingUri {
        val trimmed = rawInput.trim()
        require(trimmed.isNotEmpty()) { "Empty pairing URI" }

        val uri = try {
            URI(trimmed)
        } catch (_: Exception) {
            throw IllegalArgumentException("Malformed pairing URI")
        }

        require(uri.scheme.equals("agybot", ignoreCase = true) && uri.host.equals("pair", ignoreCase = true)) {
            "Expected agybot://pair URI"
        }

        val params = parseQuery(uri.rawQuery.orEmpty())
        val version = params["v"]?.toIntOrNull() ?: 1
        val rawUrl = params["url"]?.trim().orEmpty()
        val code = normalizeCode(params["code"].orEmpty())
        val hostName = params["host"]?.trim()?.takeIf { it.isNotEmpty() }

        val normalizedUrl = normalizeBaseUrl(rawUrl)
        require(code.length >= 6) { "Pairing code is missing or too short" }

        return ParsedPairingUri(
            version = version,
            baseUrl = normalizedUrl,
            code = code,
            hostName = hostName,
        )
    }

    fun normalizeBaseUrl(raw: String): String {
        val trimmed = raw.trim().trimEnd('/')
        require(trimmed.isNotEmpty()) { "Host URL is required" }
        val lower = trimmed.lowercase()
        require(lower.startsWith("https://") || lower.startsWith("http://")) {
            "Host URL must start with https:// or http://"
        }
        val uri = try {
            URI(trimmed)
        } catch (_: Exception) {
            throw IllegalArgumentException("Invalid host URL")
        }
        val host = uri.host?.lowercase().orEmpty()
        require(host.isNotEmpty()) { "Host URL is missing hostname" }
        val isLoopback = host == "127.0.0.1" || host == "localhost" || host == "10.0.2.2"
        if (lower.startsWith("http://") && !isLoopback) {
            throw IllegalArgumentException("Remote hosts must use HTTPS (e.g. Tailscale Serve)")
        }
        return trimmed
    }

    fun normalizeCode(raw: String): String =
        raw.trim().uppercase().replace(" ", "")

    private fun parseQuery(rawQuery: String): Map<String, String> {
        if (rawQuery.isBlank()) return emptyMap()
        val result = LinkedHashMap<String, String>()
        for (pair in rawQuery.split('&')) {
            if (pair.isBlank()) continue
            val idx = pair.indexOf('=')
            val key = if (idx >= 0) pair.substring(0, idx) else pair
            val value = if (idx >= 0) pair.substring(idx + 1) else ""
            val decKey = URLDecoder.decode(key, StandardCharsets.UTF_8.name())
            val decVal = URLDecoder.decode(value, StandardCharsets.UTF_8.name())
            result[decKey] = decVal
        }
        return result
    }
}
