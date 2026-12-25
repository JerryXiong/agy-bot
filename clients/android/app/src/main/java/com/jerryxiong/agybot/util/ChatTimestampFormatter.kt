package com.jerryxiong.agybot.util

import com.jerryxiong.agybot.data.api.ChatMessage
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

data class AnnotatedMessage(
    val message: ChatMessage,
    val dayDividerLabel: String?,
    val displayTime: String,
)

object ChatTimestampFormatter {
    private val hhmmFmt: DateTimeFormatter = DateTimeFormatter.ofPattern("HH:mm", Locale.US)

    fun parseInstant(iso: String?): Instant? {
        val raw = iso?.trim().orEmpty()
        if (raw.isEmpty()) return null
        return runCatching { Instant.parse(raw) }.getOrNull()
    }

    fun formatTime(iso: String?, fallback: String = "", zone: ZoneId = ZoneId.systemDefault()): String {
        val inst = parseInstant(iso) ?: return fallback
        return inst.atZone(zone).format(hhmmFmt)
    }

    fun formatDayLabel(
        date: LocalDate,
        today: LocalDate,
        isZh: Boolean,
    ): String = when {
        date == today -> if (isZh) "今天" else "Today"
        date == today.minusDays(1) -> if (isZh) "昨天" else "Yesterday"
        date.year == today.year -> {
            if (isZh) {
                "${date.monthValue}月${date.dayOfMonth}日"
            } else {
                date.format(DateTimeFormatter.ofPattern("MMM d", Locale.ENGLISH))
            }
        }
        else -> {
            if (isZh) {
                "${date.year}年${date.monthValue}月${date.dayOfMonth}日"
            } else {
                date.format(DateTimeFormatter.ofPattern("yyyy/MM/dd", Locale.US))
            }
        }
    }

    fun formatRosterTime(
        iso: String?,
        fallback: String = "",
        isZh: Boolean = false,
        now: Instant = Instant.now(),
        zone: ZoneId = ZoneId.systemDefault(),
    ): String {
        val inst = parseInstant(iso) ?: return fallback
        val zdt = inst.atZone(zone)
        val today = now.atZone(zone).toLocalDate()
        val date = zdt.toLocalDate()
        return when {
            date == today -> zdt.format(hhmmFmt)
            date == today.minusDays(1) -> if (isZh) "昨天" else "Yesterday"
            date.year == today.year -> if (isZh) "${date.monthValue}/${date.dayOfMonth}" else zdt.format(DateTimeFormatter.ofPattern("MMM d", Locale.ENGLISH))
            else -> zdt.format(DateTimeFormatter.ofPattern("yyyy/MM/dd", Locale.US))
        }
    }

    fun annotateDayDividers(
        messages: List<ChatMessage>,
        isZh: Boolean,
        now: Instant = Instant.now(),
        zone: ZoneId = ZoneId.systemDefault(),
    ): List<AnnotatedMessage> {
        if (messages.isEmpty()) return emptyList()
        val today = now.atZone(zone).toLocalDate()
        var lastDate: LocalDate? = null
        return messages.map { msg ->
            val inst = parseInstant(msg.createdAt)
            val localDate = inst?.atZone(zone)?.toLocalDate()
            val divider = if (localDate != null && localDate != lastDate) {
                lastDate = localDate
                formatDayLabel(localDate, today, isZh)
            } else {
                null
            }
            val displayTime = inst?.atZone(zone)?.format(hhmmFmt) ?: msg.time
            AnnotatedMessage(message = msg, dayDividerLabel = divider, displayTime = displayTime)
        }
    }
}
