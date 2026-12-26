package com.jerryxiong.agybot.ui.chat

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AttachFile
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.Build
import androidx.compose.material.icons.rounded.CheckCircle
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ErrorOutline
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Schedule
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material.icons.rounded.Stop
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil3.compose.AsyncImage
import com.jerryxiong.agybot.R
import com.jerryxiong.agybot.data.api.ActiveRunInfo
import com.jerryxiong.agybot.data.api.AgyBotApiClient
import com.jerryxiong.agybot.data.api.AttachmentItem
import com.jerryxiong.agybot.data.api.ChatMessage
import com.jerryxiong.agybot.data.api.Entity
import com.jerryxiong.agybot.data.api.PendingPermission
import com.jerryxiong.agybot.data.api.ThinkingStep
import com.jerryxiong.agybot.data.api.ToolCallSummary
import com.jerryxiong.agybot.ui.theme.AgyTheme
import com.jerryxiong.agybot.ui.theme.EntityAvatar
import kotlinx.coroutines.delay

@Composable
fun DayDividerPill(label: String) {
    val colors = AgyTheme.colors
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 10.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = label,
            color = colors.subtleText,
            fontSize = 11.5.sp,
            fontWeight = FontWeight.Medium,
            modifier = Modifier
                .clip(CircleShape)
                .background(colors.elevatedSurface)
                .border(1.dp, colors.hairline, CircleShape)
                .padding(horizontal = 12.dp, vertical = 4.dp),
        )
    }
}

/**
 * Mac/iOS-parity live streaming run bubble rendered in the chat stream while a bot is
 * thinking, executing tools, or streaming partial Markdown tokens — before final completion.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun LiveRunBubbleCard(
    run: ActiveRunInfo,
    botEntity: Entity?,
    apiClient: AgyBotApiClient?,
    onStop: () -> Unit,
    onCopied: () -> Unit,
) {
    val colors = AgyTheme.colors
    var expandFullThinking by remember(run.runId) { mutableStateOf(false) }
    var elapsedSec by remember(run.runId, run.startedAt) { mutableLongStateOf(0L) }

    LaunchedEffect(run.runId, run.startedAt) {
        val started = run.startedAt
        if (started == null || started <= 0.0) {
            elapsedSec = 0L
            return@LaunchedEffect
        }
        while (true) {
            val sec = ((System.currentTimeMillis() - started.toLong()) / 1000L).coerceAtLeast(0L)
            elapsedSec = sec
            delay(1000L)
        }
    }

    val statusText = run.label?.takeIf { it.isNotBlank() }
        ?: if (run.status.equals("tool_calling", ignoreCase = true)) {
            stringResource(R.string.tool_running)
        } else {
            stringResource(R.string.thinking_live)
        }
    val recentTools = run.toolCalls.takeLast(8)
    val trimmedThinking = run.thinking.trim()
    val thinkingPreview = remember(trimmedThinking) { stableTailParagraph(trimmedThinking) }
    val hasPartialText = run.partialText.isNotBlank()

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 6.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(colors.elevatedSurface)
            .border(1.dp, colors.accent.copy(alpha = 0.35f), RoundedCornerShape(14.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        // Header: Avatar + Bot Name + Live Spinner + Status Label + Step Count + Elapsed Timer
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (botEntity != null) {
                EntityAvatar(entity = botEntity, apiClient = apiClient, size = 22.dp)
                Spacer(modifier = Modifier.width(8.dp))
            }
            CircularProgressIndicator(
                modifier = Modifier.size(13.dp),
                strokeWidth = 2.dp,
                color = colors.accent,
            )
            Spacer(modifier = Modifier.width(7.dp))
            Text(
                text = statusText,
                color = colors.accent,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            if (run.toolCalls.isNotEmpty()) {
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = stringResource(R.string.steps_count, run.toolCalls.size),
                    color = colors.accent,
                    fontSize = 10.5.sp,
                    fontFamily = FontFamily.Monospace,
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(colors.accent.copy(alpha = 0.14f))
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                )
            }
            if (elapsedSec > 0L) {
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = "${elapsedSec}s",
                    color = colors.subtleText,
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                )
            }
            Spacer(modifier = Modifier.width(6.dp))
            Box(
                modifier = Modifier
                    .size(24.dp)
                    .clip(CircleShape)
                    .background(colors.danger.copy(alpha = 0.12f))
                    .clickable(onClick = onStop),
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Stop,
                    contentDescription = stringResource(R.string.stop),
                    tint = colors.danger,
                    modifier = Modifier.size(13.dp),
                )
            }
        }

        // Live Tool Execution Chips (always visible in real time, matching Mac LiveRunStreamSection)
        if (recentTools.isNotEmpty()) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                for (tc in recentTools) {
                    ToolCallChip(tool = tc)
                }
            }
        }

        // Live Thinking Stream Preview (visible immediately while reasoning; tap to toggle full text)
        if (trimmedThinking.isNotEmpty()) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(colors.codeBackground)
                    .clickable { expandFullThinking = !expandFullThinking }
                    .padding(horizontal = 9.dp, vertical = 7.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(
                        imageVector = Icons.Rounded.AutoAwesome,
                        contentDescription = null,
                        tint = colors.accent,
                        modifier = Modifier.size(12.dp),
                    )
                    Spacer(modifier = Modifier.width(5.dp))
                    Text(
                        text = stringResource(R.string.thinking_live),
                        color = colors.subtleText,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.weight(1f),
                    )
                    if (trimmedThinking.length > thinkingPreview.length) {
                        Icon(
                            imageVector = if (expandFullThinking) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                            contentDescription = null,
                            tint = colors.subtleText,
                            modifier = Modifier.size(15.dp),
                        )
                    }
                }
                Text(
                    text = if (expandFullThinking) trimmedThinking.take(4000) else thinkingPreview,
                    color = colors.textSecondary,
                    fontSize = 12.sp,
                    lineHeight = 17.sp,
                    maxLines = if (expandFullThinking) Int.MAX_VALUE else 4,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        // Live Streaming Assistant Reply Markdown
        if (hasPartialText) {
            HorizontalDivider(color = colors.hairline)
            MarkdownContent(
                text = run.partialText,
                textColor = colors.textPrimary,
                onCopied = onCopied,
            )
        }
    }
}

@Composable
fun QueuedRunsBar(
    queuedRuns: List<ActiveRunInfo>,
    onPromoteRun: (String) -> Unit,
    onCancelRun: (String) -> Unit,
) {
    if (queuedRuns.isEmpty()) return
    val colors = AgyTheme.colors
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(
            text = stringResource(R.string.queued_messages_header, queuedRuns.size),
            color = colors.subtleText,
            fontSize = 11.5.sp,
            fontWeight = FontWeight.SemiBold,
        )
        for (qRun in queuedRuns) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(colors.elevatedSurface)
                    .border(1.dp, colors.hairline, RoundedCornerShape(10.dp))
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    imageVector = Icons.Rounded.Schedule,
                    contentDescription = null,
                    tint = colors.warning,
                    modifier = Modifier.size(14.dp),
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = qRun.promptPreview?.takeIf { it.isNotBlank() } ?: qRun.label.orEmpty().ifBlank { "Queued" },
                    color = colors.textPrimary,
                    fontSize = 12.5.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    text = stringResource(R.string.send_immediately),
                    color = colors.accent,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .clickable { onPromoteRun(qRun.runId) }
                        .padding(horizontal = 6.dp, vertical = 3.dp),
                )
                IconButton(
                    onClick = { onCancelRun(qRun.runId) },
                    modifier = Modifier.size(26.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Close,
                        contentDescription = stringResource(R.string.cancel),
                        tint = colors.subtleText,
                        modifier = Modifier.size(15.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun ToolCallChip(tool: ToolCallSummary) {
    val colors = AgyTheme.colors
    val tint = when {
        tool.isError -> colors.danger
        tool.isRunning -> colors.accent
        else -> colors.success
    }
    Row(
        modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(colors.codeBackground)
            .border(1.dp, colors.hairline, RoundedCornerShape(6.dp))
            .padding(horizontal = 7.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        when {
            tool.isRunning -> CircularProgressIndicator(
                modifier = Modifier.size(10.dp),
                strokeWidth = 1.6.dp,
                color = colors.accent,
            )
            tool.isError -> Icon(
                imageVector = Icons.Rounded.ErrorOutline,
                contentDescription = null,
                tint = colors.danger,
                modifier = Modifier.size(12.dp),
            )
            else -> Icon(
                imageVector = Icons.Rounded.CheckCircle,
                contentDescription = null,
                tint = colors.success,
                modifier = Modifier.size(12.dp),
            )
        }
        Text(
            text = tool.displayLabel,
            color = if (tool.isError) colors.danger else if (tool.isRunning) colors.accent else colors.textSecondary,
            fontSize = 11.sp,
            fontFamily = FontFamily.Monospace,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun MessageBubbleRow(
    message: ChatMessage,
    displayTime: String,
    senderEntity: Entity?,
    showSenderHeader: Boolean,
    apiClient: AgyBotApiClient?,
    onImageClick: (String, String) -> Unit,
    onCopied: () -> Unit,
) {
    val colors = AgyTheme.colors
    val isUser = message.role == "user"
    val meta = message.meta

    if (message.type == "routing_trace") {
        RoutingTraceCard(message = message)
        return
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 5.dp),
        horizontalAlignment = if (isUser) Alignment.End else Alignment.Start,
    ) {
        if (!isUser && showSenderHeader && senderEntity != null) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(bottom = 4.dp),
            ) {
                EntityAvatar(entity = senderEntity, apiClient = apiClient, size = 20.dp)
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                    text = senderEntity.name,
                    color = colors.textSecondary,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                )
            }
        }

        if (isUser) {
            Column(
                modifier = Modifier
                    .widthIn(max = 310.dp)
                    .clip(RoundedCornerShape(18.dp, 18.dp, 4.dp, 18.dp))
                    .background(colors.userBubble)
                    .border(1.dp, colors.userBubbleBorder, RoundedCornerShape(18.dp, 18.dp, 4.dp, 18.dp))
                    .padding(horizontal = 14.dp, vertical = 10.dp),
            ) {
                if (!meta?.attachments.isNullOrEmpty()) {
                    AttachmentStrip(
                        attachments = meta!!.attachments,
                        apiClient = apiClient,
                        onImageClick = onImageClick,
                    )
                    if (message.text.isNotBlank()) Spacer(modifier = Modifier.height(6.dp))
                }
                if (message.text.isNotBlank()) {
                    Text(
                        text = message.text,
                        color = colors.userBubbleText,
                        fontSize = 15.sp,
                        lineHeight = 21.sp,
                    )
                }
            }
        } else {
            // Grok-style clean full-width assistant response
            Column(modifier = Modifier.fillMaxWidth()) {
                if (meta?.hasReasoningDetails == true) {
                    ThinkingStepsCard(
                        thinking = meta.effectiveThinking,
                        toolCalls = meta.effectiveToolCalls,
                        legacySteps = meta.steps,
                        durationMs = meta.effectiveDurationMs,
                        isStreaming = meta.streaming,
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                }

                if (!meta?.attachments.isNullOrEmpty()) {
                    AttachmentStrip(
                        attachments = meta!!.attachments,
                        apiClient = apiClient,
                        onImageClick = onImageClick,
                    )
                    Spacer(modifier = Modifier.height(6.dp))
                }

                if (message.text.isNotBlank()) {
                    MarkdownContent(
                        text = message.text,
                        textColor = colors.textPrimary,
                        onCopied = onCopied,
                    )
                }

                if (!meta?.error.isNullOrBlank()) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = meta!!.error!!,
                        color = colors.danger,
                        fontSize = 12.5.sp,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(colors.danger.copy(alpha = 0.1f))
                            .padding(8.dp),
                    )
                }
            }
        }

        if (displayTime.isNotBlank()) {
            Spacer(modifier = Modifier.height(3.dp))
            Text(
                text = displayTime,
                color = colors.subtleText,
                fontSize = 10.5.sp,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ThinkingStepsCard(
    thinking: String,
    toolCalls: List<ToolCallSummary>,
    legacySteps: List<ThinkingStep>,
    durationMs: Long?,
    isStreaming: Boolean,
) {
    val colors = AgyTheme.colors
    var expanded by remember { mutableStateOf(false) }
    val toolCount = if (toolCalls.isNotEmpty()) toolCalls.size else legacySteps.size
    val durationLabel = durationMs?.takeIf { it > 0L }?.let { String.format("%.1fs", it / 1000.0) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(colors.elevatedSurface)
            .border(1.dp, colors.hairline, RoundedCornerShape(10.dp)),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { expanded = !expanded }
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = if (toolCalls.isNotEmpty()) Icons.Rounded.Build else Icons.Rounded.AutoAwesome,
                contentDescription = null,
                tint = if (isStreaming) colors.accent else colors.accent.copy(alpha = 0.85f),
                modifier = Modifier.size(13.dp),
            )
            Spacer(modifier = Modifier.width(7.dp))
            Text(
                text = if (isStreaming) stringResource(R.string.thinking_live) else stringResource(R.string.thinking_done),
                color = colors.textSecondary,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.weight(1f),
            )
            if (toolCount > 0) {
                Text(
                    text = stringResource(R.string.steps_count, toolCount),
                    color = colors.accent,
                    fontSize = 10.5.sp,
                    fontFamily = FontFamily.Monospace,
                    modifier = Modifier
                        .clip(CircleShape)
                        .background(colors.accent.copy(alpha = 0.14f))
                        .padding(horizontal = 6.dp, vertical = 1.5.dp),
                )
                Spacer(modifier = Modifier.width(6.dp))
            }
            if (!durationLabel.isNullOrBlank()) {
                Text(
                    text = durationLabel,
                    color = colors.subtleText,
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    modifier = Modifier.padding(end = 4.dp),
                )
            }
            Icon(
                imageVector = if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                contentDescription = null,
                tint = colors.subtleText,
                modifier = Modifier.size(16.dp),
            )
        }
        AnimatedVisibility(visible = expanded) {
            Column(
                modifier = Modifier.padding(start = 10.dp, end = 10.dp, bottom = 10.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                HorizontalDivider(color = colors.hairline)
                if (thinking.isNotBlank()) {
                    Text(
                        text = thinking.take(4000),
                        color = colors.textSecondary,
                        fontSize = 12.sp,
                        lineHeight = 17.sp,
                    )
                }
                if (toolCalls.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        for (tc in toolCalls.take(24)) {
                            ToolCallChip(tool = tc)
                        }
                    }
                } else if (legacySteps.isNotEmpty()) {
                    for (step in legacySteps) {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(7.dp))
                                .background(colors.codeBackground)
                                .padding(8.dp),
                        ) {
                            Text(
                                text = step.effectiveLabel,
                                color = colors.textPrimary,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                            )
                            if (step.detail.isNotBlank()) {
                                Text(
                                    text = step.detail.take(400),
                                    color = colors.textSecondary,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    maxLines = 4,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun RoutingTraceCard(message: ChatMessage) {
    val colors = AgyTheme.colors
    val steps = message.meta?.steps.orEmpty()
    val tasks = message.meta?.tasks.orEmpty()
    val finishedCount = steps.count { it.isDone || it.isError }
    val hasError = steps.any { it.isError }
    val isRunning = message.meta?.status == "running" || (steps.isNotEmpty() && finishedCount < steps.count())
    var expanded by remember { mutableStateOf(false) }

    val baseTitle = message.meta?.effectiveRoutingSummary
        ?: message.text.takeIf { it.isNotBlank() }
        ?: if (isRunning) stringResource(R.string.routing_running) else stringResource(R.string.routing_done)
    val headerText = if (isRunning && steps.isNotEmpty()) "$baseTitle ($finishedCount/${steps.size})" else baseTitle

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 6.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(colors.elevatedSurface)
            .border(1.dp, colors.hairline, RoundedCornerShape(12.dp)),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { expanded = !expanded }
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(if (isRunning) colors.accent else if (hasError) colors.warning else colors.success)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = headerText,
                color = colors.textPrimary,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Icon(
                imageVector = if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                contentDescription = null,
                tint = colors.subtleText,
                modifier = Modifier.size(18.dp),
            )
        }
        AnimatedVisibility(visible = expanded && (steps.isNotEmpty() || tasks.isNotEmpty())) {
            Column(
                modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                HorizontalDivider(color = colors.hairline)
                if (steps.isNotEmpty()) {
                    for (step in steps) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(7.dp),
                        ) {
                            Icon(
                                imageVector = when {
                                    step.isError -> Icons.Rounded.ErrorOutline
                                    step.isDone -> Icons.Rounded.CheckCircle
                                    else -> Icons.Rounded.Schedule
                                },
                                contentDescription = null,
                                tint = when {
                                    step.isError -> colors.danger
                                    step.isDone -> colors.success
                                    else -> colors.accent
                                },
                                modifier = Modifier.size(13.dp),
                            )
                            Text(
                                text = step.effectiveLabel,
                                color = colors.textSecondary,
                                fontSize = 12.sp,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                } else {
                    for (task in tasks) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.Top,
                        ) {
                            Text(
                                text = task.botName.ifBlank { task.botId },
                                color = colors.accent,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(end = 8.dp),
                            )
                            Text(
                                text = task.brief.ifBlank { task.preview },
                                color = colors.textSecondary,
                                fontSize = 12.sp,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AttachmentStrip(
    attachments: List<AttachmentItem>,
    apiClient: AgyBotApiClient?,
    onImageClick: (String, String) -> Unit,
) {
    val colors = AgyTheme.colors
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        for (att in attachments) {
            val isImg = att.effectiveIsImage
            val imageUrl = when {
                att.url.isNotBlank() && apiClient != null -> apiClient.resolveAssetUrl(att.url)
                att.path.isNotBlank() && apiClient != null -> apiClient.mediaUrl(att.path)
                else -> ""
            }
            if (isImg && imageUrl.isNotBlank()) {
                AsyncImage(
                    model = imageUrl,
                    contentDescription = att.name,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .size(136.dp)
                        .clip(RoundedCornerShape(10.dp))
                        .background(colors.codeBackground)
                        .clickable { onImageClick(imageUrl, att.name) },
                )
            } else {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(colors.elevatedSurface)
                        .border(1.dp, colors.hairline, RoundedCornerShape(8.dp))
                        .padding(horizontal = 8.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Icon(Icons.Rounded.AttachFile, contentDescription = null, tint = colors.accent, modifier = Modifier.size(14.dp))
                    Spacer(modifier = Modifier.width(4.dp))
                    Text(
                        text = att.name,
                        color = colors.textPrimary,
                        fontSize = 12.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@Composable
fun PermissionApprovalCard(
    permission: PendingPermission,
    onResolve: (optionId: String?, remember: Boolean, cancelled: Boolean) -> Unit,
) {
    val colors = AgyTheme.colors
    val allowOption = permission.options.firstOrNull { !it.isDestructiveOrReject && !it.isAlwaysAllow }
        ?: permission.options.firstOrNull { !it.isDestructiveOrReject }
        ?: permission.options.firstOrNull()
    val rejectOption = permission.options.firstOrNull { it.isDestructiveOrReject }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 6.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(colors.elevatedSurface)
            .border(1.dp, colors.warning.copy(alpha = 0.45f), RoundedCornerShape(14.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Rounded.Security, contentDescription = null, tint = colors.warning, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = stringResource(R.string.perm_title),
                    color = colors.textPrimary,
                    fontSize = 13.5.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                val subtitle = listOf(permission.botName, permission.displayToolKind)
                    .filter { it.isNotBlank() }
                    .joinToString(" · ")
                if (subtitle.isNotBlank()) {
                    Text(
                        text = subtitle,
                        color = colors.textSecondary,
                        fontSize = 11.5.sp,
                    )
                }
            }
        }
        val titleLine = permission.displayTitle
        if (titleLine.isNotBlank()) {
            Text(
                text = titleLine,
                color = colors.textPrimary,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Medium,
            )
        }
        val detailText = permission.displayDetail
        if (detailText.isNotBlank() && detailText != titleLine) {
            Text(
                text = detailText,
                color = colors.textPrimary,
                fontFamily = FontFamily.Monospace,
                fontSize = 12.sp,
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(colors.codeBackground)
                    .padding(8.dp),
                maxLines = 5,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            OutlinedButton(
                onClick = { onResolve(rejectOption?.resolvedOptionId, false, true) },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(10.dp),
            ) {
                Text(stringResource(R.string.perm_reject), color = colors.danger, fontSize = 12.5.sp)
            }
            Button(
                onClick = { onResolve(allowOption?.resolvedOptionId ?: "allow_once", false, false) },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent),
            ) {
                Text(stringResource(R.string.perm_allow_once), fontSize = 12.5.sp)
            }
        }
        if (!permission.effectiveSignature.isNullOrBlank()) {
            OutlinedButton(
                onClick = { onResolve(allowOption?.resolvedOptionId ?: "allow_once", true, false) },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(10.dp),
            ) {
                Text(
                    text = permission.effectiveAlwaysAllowLabel
                        ?: stringResource(R.string.perm_always_allow),
                    color = colors.accent,
                    fontSize = 12.5.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@Composable
fun ImageLightboxDialog(
    imageUrl: String,
    title: String,
    onDismiss: () -> Unit,
) {
    var scale by remember { mutableFloatStateOf(1f) }
    var offset by remember { mutableStateOf(Offset.Zero) }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.94f)),
        ) {
            AsyncImage(
                model = imageUrl,
                contentDescription = title,
                contentScale = ContentScale.Fit,
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(Unit) {
                        detectTransformGestures { _, pan, zoom, _ ->
                            val nextScale = (scale * zoom).coerceIn(1f, 4f)
                            scale = nextScale
                            offset = if (nextScale > 1f) offset + pan else Offset.Zero
                        }
                    }
                    .graphicsLayer(
                        scaleX = scale,
                        scaleY = scale,
                        translationX = offset.x,
                        translationY = offset.y,
                    ),
            )

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .align(Alignment.TopCenter)
                    .padding(horizontal = 16.dp, vertical = 20.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    text = title,
                    color = Color.White,
                    fontSize = 14.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = onDismiss) {
                    Icon(Icons.Rounded.Close, contentDescription = stringResource(R.string.close), tint = Color.White)
                }
            }
        }
    }
}

/**
 * Shows the latest clean paragraph (or bounded tail on word/newline boundaries) without jittering
 * characters off the front on every streamed token — matching Mac ChatPaneView.stableTailParagraph.
 */
internal fun stableTailParagraph(raw: String, maxChars: Int = 320): String {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) return ""
    val paragraphs = trimmed.split("\n\n").map { it.trim() }.filter { it.isNotEmpty() }
    val latest = paragraphs.lastOrNull() ?: trimmed
    if (latest.length <= maxChars) return latest
    val startIdx = latest.length - maxChars
    val boundary = latest.indexOfFirstAfter(startIdx) { it == ' ' || it == '\n' }
    return if (boundary >= 0 && boundary + 1 < latest.length) {
        "…" + latest.substring(boundary + 1)
    } else {
        "…" + latest.substring(startIdx)
    }
}

private inline fun String.indexOfFirstAfter(startIndex: Int, predicate: (Char) -> Boolean): Int {
    for (i in startIndex until length) {
        if (predicate(this[i])) return i
    }
    return -1
}
