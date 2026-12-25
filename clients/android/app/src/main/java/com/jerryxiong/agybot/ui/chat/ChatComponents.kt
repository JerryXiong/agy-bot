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
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ExpandLess
import androidx.compose.material.icons.rounded.ExpandMore
import androidx.compose.material.icons.rounded.Security
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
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
import com.jerryxiong.agybot.data.api.AgyBotApiClient
import com.jerryxiong.agybot.data.api.AttachmentItem
import com.jerryxiong.agybot.data.api.ChatMessage
import com.jerryxiong.agybot.data.api.Entity
import com.jerryxiong.agybot.data.api.PendingPermission
import com.jerryxiong.agybot.ui.theme.AgyTheme
import com.jerryxiong.agybot.ui.theme.EntityAvatar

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
                val hasThinking = !meta?.thinking.isNullOrBlank() || !meta?.steps.isNullOrEmpty()
                if (hasThinking) {
                    ThinkingStepsCard(
                        thinking = meta?.thinking.orEmpty(),
                        steps = meta?.steps.orEmpty(),
                        isStreaming = meta?.streaming == true,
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

@Composable
private fun ThinkingStepsCard(
    thinking: String,
    steps: List<com.jerryxiong.agybot.data.api.ThinkingStep>,
    isStreaming: Boolean,
) {
    val colors = AgyTheme.colors
    var expanded by remember { mutableStateOf(false) }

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
            Box(
                modifier = Modifier
                    .size(7.dp)
                    .clip(CircleShape)
                    .background(if (isStreaming) colors.accent else colors.success)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = if (isStreaming) stringResource(R.string.thinking_live) else stringResource(R.string.thinking_done),
                color = colors.textSecondary,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.weight(1f),
            )
            if (steps.isNotEmpty()) {
                Text(
                    text = "${steps.size}",
                    color = colors.subtleText,
                    fontSize = 11.5.sp,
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
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                HorizontalDivider(color = colors.hairline)
                if (thinking.isNotBlank()) {
                    Text(
                        text = thinking.take(2000),
                        color = colors.textSecondary,
                        fontSize = 12.sp,
                        lineHeight = 17.sp,
                    )
                }
                for (step in steps) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(7.dp))
                            .background(colors.codeBackground)
                            .padding(8.dp),
                    ) {
                        Text(
                            text = step.title.ifBlank { step.kind },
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

@Composable
private fun RoutingTraceCard(message: ChatMessage) {
    val colors = AgyTheme.colors
    val tasks = message.meta?.tasks.orEmpty()
    val isRunning = message.meta?.status == "running"
    var expanded by remember { mutableStateOf(false) }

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
                    .background(if (isRunning) colors.accent else colors.success)
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = message.meta?.summary?.takeIf { it.isNotBlank() }
                    ?: if (isRunning) stringResource(R.string.routing_running) else stringResource(R.string.routing_done),
                color = colors.textPrimary,
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Medium,
                modifier = Modifier.weight(1f),
            )
            Icon(
                imageVector = if (expanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                contentDescription = null,
                tint = colors.subtleText,
                modifier = Modifier.size(18.dp),
            )
        }
        AnimatedVisibility(visible = expanded && tasks.isNotEmpty()) {
            Column(
                modifier = Modifier.padding(start = 12.dp, end = 12.dp, bottom = 10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                HorizontalDivider(color = colors.hairline)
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
            val isImg = att.isImage || att.mimeType.startsWith("image/")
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
    val allowOption = permission.options.firstOrNull {
        it.kind.contains("allow", ignoreCase = true) || it.name.contains("allow", ignoreCase = true)
    } ?: permission.options.firstOrNull()
    val rejectOption = permission.options.firstOrNull {
        it.kind.contains("reject", ignoreCase = true) || it.kind.contains("deny", ignoreCase = true)
    }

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
                if (permission.botName.isNotBlank() || permission.toolName.isNotBlank()) {
                    Text(
                        text = listOf(permission.botName, permission.toolName).filter { it.isNotBlank() }.joinToString(" · "),
                        color = colors.textSecondary,
                        fontSize = 11.5.sp,
                    )
                }
            }
        }
        val detailText = permission.detail.ifBlank { permission.title }
        if (detailText.isNotBlank()) {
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
                onClick = { onResolve(rejectOption?.optionId, false, true) },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(10.dp),
            ) {
                Text(stringResource(R.string.perm_reject), color = colors.danger, fontSize = 12.5.sp)
            }
            Button(
                onClick = { onResolve(allowOption?.optionId, false, false) },
                modifier = Modifier.weight(1f),
                shape = RoundedCornerShape(10.dp),
                colors = ButtonDefaults.buttonColors(containerColor = colors.accent),
            ) {
                Text(stringResource(R.string.perm_allow_once), fontSize = 12.5.sp)
            }
        }
        if (!permission.signature.isNullOrBlank()) {
            OutlinedButton(
                onClick = { onResolve(allowOption?.optionId, true, false) },
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(10.dp),
            ) {
                Text(
                    text = permission.alwaysAllowLabel?.takeIf { it.isNotBlank() }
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
