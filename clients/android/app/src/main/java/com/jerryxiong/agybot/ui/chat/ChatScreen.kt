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
import androidx.compose.material.icons.rounded.Groups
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
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jerryxiong.agybot.R
import com.jerryxiong.agybot.state.AgyBotStore
import com.jerryxiong.agybot.state.AgyBotUiState
import com.jerryxiong.agybot.ui.composer.ChatComposer
import com.jerryxiong.agybot.ui.sheets.GroupAvatarBadge
import com.jerryxiong.agybot.ui.sheets.GroupMembersSheet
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
    val keyboardController = LocalSoftwareKeyboardController.current

    var lightboxImage by remember { mutableStateOf<Pair<String, String>?>(null) }
    var showGroupMembersSheet by remember { mutableStateOf(false) }

    LaunchedEffect(uiState.selectedThreadId) {
        showGroupMembersSheet = false
    }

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

    val liveStreamTick = remember(uiState.currentExecutingRuns) {
        uiState.currentExecutingRuns.sumOf {
            it.partialText.length + it.thinking.length + it.toolCalls.size * 100
        }
    }

    LaunchedEffect(
        uiState.selectedThreadId,
        annotatedMessages.size,
        uiState.currentExecutingRuns.size,
        uiState.currentQueuedRuns.size,
        liveStreamTick,
    ) {
        val total = listState.layoutInfo.totalItemsCount
        if (isNearBottom && total > 0) {
            listState.scrollToItem((total - 1).coerceAtLeast(0))
        } else if (annotatedMessages.isNotEmpty() && isNearBottom) {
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

            // Center clickable entity + model/members capsule
            Row(
                modifier = Modifier
                    .weight(1f)
                    .padding(horizontal = 6.dp)
                    .clip(CircleShape)
                    .background(colors.floatingControlBg)
                    .border(1.dp, colors.hairline, CircleShape)
                    .clickable(enabled = entity != null) {
                        keyboardController?.hide()
                        if (entity?.isGroup == true) {
                            showGroupMembersSheet = true
                        } else {
                            onOpenQuickSwitcher()
                        }
                    }
                    .padding(horizontal = 12.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
            ) {
                if (entity != null) {
                    if (entity.isGroup) {
                        GroupAvatarBadge(
                            group = entity,
                            members = mentionCandidates,
                            apiClient = apiClient,
                            size = 24.dp,
                        )
                    } else {
                        EntityAvatar(entity = entity, apiClient = apiClient, size = 22.dp)
                    }
                    Spacer(modifier = Modifier.width(8.dp))
                    Column(
                        modifier = Modifier.weight(1f, fill = false),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(2.dp),
                        ) {
                            Text(
                                text = entity.name,
                                color = colors.textPrimary,
                                fontSize = 14.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f, fill = false),
                            )
                            Icon(
                                imageVector = Icons.Rounded.KeyboardArrowDown,
                                contentDescription = if (entity.isGroup) stringResource(R.string.group_info_cd) else null,
                                tint = colors.subtleText,
                                modifier = Modifier.size(16.dp),
                            )
                        }
                        val sub = if (entity.isGroup) {
                            val uniqueMemberCount = entity.members.map { it.trim() }.filter { it.isNotEmpty() }.distinct().size
                            stringResource(R.string.group_members_count, uniqueMemberCount)
                        } else {
                            uiState.formatModelDisplay(entity)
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
            } else if (entity != null && entity.isGroup) {
                IconButton(
                    onClick = {
                        keyboardController?.hide()
                        showGroupMembersSheet = true
                    },
                ) {
                    Icon(
                        Icons.Rounded.Groups,
                        contentDescription = stringResource(R.string.group_info_cd),
                        tint = colors.textPrimary,
                        modifier = Modifier.size(21.dp),
                    )
                }
            } else {
                Spacer(modifier = Modifier.size(48.dp))
            }
        }

        HorizontalDivider(color = colors.hairline)

        // Message Stream + Jump-to-Bottom FAB
        Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
            if (annotatedMessages.isEmpty() && uiState.currentExecutingRuns.isEmpty() && uiState.currentQueuedRuns.isEmpty()) {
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

                    items(uiState.currentExecutingRuns, key = { "live_${it.runId}" }) { run ->
                        val runBot = run.botId.takeIf { it.isNotBlank() }?.let { entityById[it] } ?: entity
                        LiveRunBubbleCard(
                            run = run,
                            botEntity = runBot,
                            apiClient = apiClient,
                            onCopied = { store.showToast("Copied") },
                        )
                    }

                    if (uiState.currentQueuedRuns.isNotEmpty()) {
                        item(key = "queued_runs") {
                            QueuedRunsBar(
                                queuedRuns = uiState.currentQueuedRuns,
                                onPromoteRun = { store.promoteQueuedRun(it) },
                                onCancelRun = { store.cancelActiveRun(it) },
                            )
                        }
                    }
                }
            }

            if ((annotatedMessages.isNotEmpty() || uiState.currentExecutingRuns.isNotEmpty()) && !isNearBottom) {
                SmallFloatingActionButton(
                    onClick = {
                        coroutineScope.launch {
                            val targetIdx = (listState.layoutInfo.totalItemsCount - 1).coerceAtLeast(0)
                            listState.animateScrollToItem(targetIdx)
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

    if (showGroupMembersSheet && entity != null && entity.isGroup) {
        GroupMembersSheet(
            group = entity,
            uiState = uiState,
            apiClient = apiClient,
            onDismiss = { showGroupMembersSheet = false },
            onSelectMember = { member ->
                showGroupMembersSheet = false
                store.selectThread(member.id)
            },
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
