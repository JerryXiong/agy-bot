package com.jerryxiong.agybot.ui.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.EditNote
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Menu
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.SmallFloatingActionButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jerryxiong.agybot.R
import com.jerryxiong.agybot.data.api.AcpModelCatalog
import com.jerryxiong.agybot.state.AgyBotStore
import com.jerryxiong.agybot.state.AgyBotUiState
import com.jerryxiong.agybot.ui.composer.ChatComposer
import com.jerryxiong.agybot.ui.theme.AgyTheme
import com.jerryxiong.agybot.ui.theme.EntityAvatar
import com.jerryxiong.agybot.util.ChatTimestampFormatter
import kotlinx.coroutines.launch

@Composable
fun ChatScreen(
    uiState: AgyBotUiState,
    store: AgyBotStore,
    isZh: Boolean,
    onOpenDrawer: () -> Unit,
    onOpenQuickSwitcher: () -> Unit,
) {
    val colors = AgyTheme.colors
    val entity = uiState.selectedEntity
    val apiClient = store.currentApiClient()
    val listState = rememberLazyListState()
    val coroutineScope = rememberCoroutineScope()

    var lightboxImage by remember { mutableStateOf<Pair<String, String>?>(null) }

    val annotatedMessages = remember(uiState.currentMessages, isZh) {
        ChatTimestampFormatter.annotateDayDividers(uiState.currentMessages, isZh = isZh)
    }
    val entityById = remember(uiState.entities) {
        uiState.entities.associateBy { it.id }
    }

    val isNearBottom by remember {
        derivedStateOf {
            val lastVisible = listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0
            val total = listState.layoutInfo.totalItemsCount
            total == 0 || lastVisible >= total - 3
        }
    }

    LaunchedEffect(uiState.selectedThreadId, annotatedMessages.size) {
        if (annotatedMessages.isNotEmpty() && isNearBottom) {
            listState.scrollToItem(annotatedMessages.lastIndex)
        }
    }

    val threadMeta = uiState.threadMeta[uiState.selectedThreadId]
    val draftText = uiState.draftsByThread[uiState.selectedThreadId].orEmpty()
    val mentionCandidates = remember(entity, uiState.entities) {
        if (entity?.isGroup == true) {
            entity.members.mapNotNull { entityById[it] }
        } else {
            emptyList()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(colors.canvasBackground)
            .statusBarsPadding()
            .imePadding(),
    ) {
        // Minimalist Grok-style Top Bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onOpenDrawer) {
                Icon(Icons.Rounded.Menu, contentDescription = "Menu", tint = colors.textPrimary)
            }

            // Center clickable entity + model capsule
            Row(
                modifier = Modifier
                    .weight(1f)
                    .padding(horizontal = 6.dp)
                    .clip(CircleShape)
                    .background(colors.floatingControlBg)
                    .border(1.dp, colors.hairline, CircleShape)
                    .clickable(onClick = onOpenQuickSwitcher)
                    .padding(horizontal = 12.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
            ) {
                if (entity != null) {
                    EntityAvatar(entity = entity, apiClient = apiClient, size = 22.dp)
                    Spacer(modifier = Modifier.width(8.dp))
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            text = entity.name,
                            color = colors.textPrimary,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val sub = if (entity.isGroup) {
                            entity.subtitle.ifBlank { "${entity.members.size} members" }
                        } else {
                            AcpModelCatalog.displayLabel(entity.model)
                        }
                        Text(
                            text = sub,
                            color = colors.textSecondary,
                            fontSize = 11.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }

            if (entity != null && !entity.isGroup) {
                IconButton(onClick = { store.createNewSession(entity.id) }) {
                    Icon(
                        Icons.Rounded.EditNote,
                        contentDescription = stringResource(R.string.new_session),
                        tint = colors.textPrimary,
                        modifier = Modifier.size(20.dp),
                    )
                }
            } else {
                Spacer(modifier = Modifier.size(48.dp))
            }
        }

        HorizontalDivider(color = colors.hairline)

        // Message Stream + Jump-to-Bottom FAB
        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            if (annotatedMessages.isEmpty()) {
                EmptyChatGreeting(
                    botName = entity?.name ?: "Agy Bot",
                    onStarterClick = { starter -> store.sendMessage(starter) },
                )
            } else {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(top = 8.dp, bottom = 14.dp),
                ) {
                    if (threadMeta?.hasMoreBefore == true) {
                        item(key = "load_older") {
                            Box(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 6.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                if (uiState.loadingOlderThreadId == uiState.selectedThreadId) {
                                    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                                } else {
                                    TextButton(onClick = { store.loadOlderMessages(uiState.selectedThreadId) }) {
                                        Text(stringResource(R.string.load_older), color = colors.accent, fontSize = 12.5.sp)
                                    }
                                }
                            }
                        }
                    }

                    items(annotatedMessages, key = { it.message.id }) { item ->
                        if (item.dayDividerLabel != null) {
                            DayDividerPill(label = item.dayDividerLabel)
                        }
                        val sender = item.message.senderId?.let { entityById[it] } ?: entity
                        MessageBubbleRow(
                            message = item.message,
                            displayTime = item.displayTime,
                            senderEntity = sender,
                            showSenderHeader = entity?.isGroup == true,
                            apiClient = apiClient,
                            onImageClick = { url, title -> lightboxImage = url to title },
                            onCopied = { store.showToast("Copied") },
                        )
                    }
                }
            }

            if (annotatedMessages.isNotEmpty() && !isNearBottom) {
                SmallFloatingActionButton(
                    onClick = {
                        coroutineScope.launch {
                            listState.animateScrollToItem(annotatedMessages.lastIndex)
                        }
                    },
                    containerColor = colors.floatingControlBg,
                    contentColor = colors.textPrimary,
                    shape = CircleShape,
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(14.dp),
                ) {
                    Icon(Icons.Rounded.KeyboardArrowDown, contentDescription = stringResource(R.string.jump_to_bottom))
                }
            }
        }

        // Inline Remote Tool Permission Approval Cards
        for (perm in uiState.currentPendingPermissions) {
            PermissionApprovalCard(
                permission = perm,
                onResolve = { optionId, remember, cancelled ->
                    store.resolvePermission(perm.id, optionId, remember, cancelled)
                },
            )
        }

        // Bottom Composer
        ChatComposer(
            entity = entity,
            draftText = draftText,
            pendingAttachments = uiState.pendingAttachments,
            isUploading = uiState.isUploadingAttachment,
            activeRuns = uiState.currentActiveRuns,
            mentionCandidates = mentionCandidates,
            onDraftChange = { store.updateDraft(uiState.selectedThreadId, it) },
            onRemoveAttachment = { store.removePendingAttachment(it) },
            onUploadFile = { bytes, name, mime -> store.uploadAttachment(bytes, name, mime) },
            onSend = { mode -> store.sendMessage(draftText, mode = mode) },
            onStopRun = { runId -> store.cancelActiveRun(runId) },
            onToast = { store.showToast(it) },
        )
    }

    lightboxImage?.let { (url, title) ->
        ImageLightboxDialog(
            imageUrl = url,
            title = title,
            onDismiss = { lightboxImage = null },
        )
    }
}

@Composable
private fun EmptyChatGreeting(
    botName: String,
    onStarterClick: (String) -> Unit,
) {
    val colors = AgyTheme.colors
    val chips = listOf(
        stringResource(R.string.starter_chip_1),
        stringResource(R.string.starter_chip_2),
        stringResource(R.string.starter_chip_3),
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(horizontal = 24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text(
            text = stringResource(R.string.empty_greeting, botName),
            color = colors.textPrimary,
            fontSize = 20.sp,
            fontWeight = FontWeight.SemiBold,
        )
        Spacer(modifier = Modifier.height(18.dp))
        Column(
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            for (chip in chips) {
                Text(
                    text = chip,
                    color = colors.textSecondary,
                    fontSize = 13.5.sp,
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.elevatedSurface)
                        .border(1.dp, colors.hairline, RoundedCornerShape(12.dp))
                        .clickable { onStarterClick(chip) }
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                )
            }
        }
    }
}
