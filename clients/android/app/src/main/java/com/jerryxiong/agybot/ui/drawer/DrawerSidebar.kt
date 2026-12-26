package com.jerryxiong.agybot.ui.drawer

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.DeleteOutline
import androidx.compose.material.icons.rounded.Dns
import androidx.compose.material.icons.rounded.Forum
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.UnfoldMore
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jerryxiong.agybot.R
import com.jerryxiong.agybot.data.api.AgyBotApiClient
import com.jerryxiong.agybot.data.api.BotSessionInfo
import com.jerryxiong.agybot.data.api.Entity
import com.jerryxiong.agybot.state.AgyBotUiState
import com.jerryxiong.agybot.state.ConnectionStatus
import com.jerryxiong.agybot.ui.theme.AgyBrandMark
import com.jerryxiong.agybot.ui.theme.AgyTheme
import com.jerryxiong.agybot.ui.theme.EntityAvatar
import com.jerryxiong.agybot.util.ChatTimestampFormatter

@Composable
fun DrawerSidebar(
    uiState: AgyBotUiState,
    apiClient: AgyBotApiClient?,
    isZh: Boolean,
    onSelectEntity: (String) -> Unit,
    onNewSession: (String) -> Unit,
    onActivateSession: (String, String) -> Unit,
    onDeleteSession: (String, String) -> Unit,
    onSwitchProfile: (String) -> Unit,
    onReconnect: () -> Unit,
    onOpenSettings: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = AgyTheme.colors
    var searchQuery by remember { mutableStateOf("") }

    val filtered = remember(uiState.entities, searchQuery) {
        val q = searchQuery.trim().lowercase()
        if (q.isEmpty()) uiState.entities
        else uiState.entities.filter {
            it.name.lowercase().contains(q) ||
                it.role.lowercase().contains(q) ||
                it.keywords.lowercase().contains(q)
        }
    }

    val chief = filtered.firstOrNull { it.isChief }
    val specialists = filtered.filter { !it.isChief && !it.isGroup }
    val groups = filtered.filter { it.isGroup }
    val activeBot = uiState.selectedEntity
    val sessions = if (activeBot != null && !activeBot.isGroup) {
        uiState.sessionsByBot[activeBot.id].orEmpty()
    } else {
        emptyList()
    }

    val runningThreads = remember(uiState.activeRuns) {
        uiState.activeRuns.mapTo(HashSet()) { it.threadId }
    }

    Column(
        modifier = modifier
            .fillMaxHeight()
            .width(304.dp)
            .background(colors.elevatedSurface)
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        // Top Brand Header — aligned vertically with ChatScreen TopAppBar (64.dp) & hairline divider
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(64.dp)
                .padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            AgyBrandMark(size = 28.dp)
            Spacer(modifier = Modifier.width(10.dp))
            Text(
                text = stringResource(R.string.app_name),
                color = colors.textPrimary,
                fontWeight = FontWeight.Bold,
                fontSize = 17.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
        }

        HorizontalDivider(color = colors.hairline)

        Spacer(modifier = Modifier.height(10.dp))

        // Search input
        OutlinedTextField(
            value = searchQuery,
            onValueChange = { searchQuery = it },
            placeholder = {
                Text(
                    text = stringResource(R.string.search_placeholder),
                    fontSize = 13.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            },
            leadingIcon = {
                Icon(Icons.Rounded.Search, contentDescription = null, modifier = Modifier.size(18.dp))
            },
            singleLine = true,
            shape = RoundedCornerShape(12.dp),
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 12.dp),
        )

        Spacer(modifier = Modifier.height(6.dp))

        LazyColumn(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth(),
        ) {
            if (chief != null) {
                item(key = "sec_chief") { SectionHeader(stringResource(R.string.section_chief)) }
                item(key = "ent_${chief.id}") {
                    RosterRow(
                        entity = chief,
                        selected = chief.id == uiState.selectedThreadId,
                        isRunning = chief.id in runningThreads,
                        apiClient = apiClient,
                        isZh = isZh,
                        onClick = { onSelectEntity(chief.id) },
                    )
                }
            }

            if (specialists.isNotEmpty()) {
                item(key = "sec_spec") { SectionHeader(stringResource(R.string.section_specialists)) }
                items(specialists, key = { "ent_${it.id}" }) { bot ->
                    RosterRow(
                        entity = bot,
                        selected = bot.id == uiState.selectedThreadId,
                        isRunning = bot.id in runningThreads,
                        apiClient = apiClient,
                        isZh = isZh,
                        onClick = { onSelectEntity(bot.id) },
                    )
                }
            }

            if (groups.isNotEmpty()) {
                item(key = "sec_grp") { SectionHeader(stringResource(R.string.section_groups)) }
                items(groups, key = { "ent_${it.id}" }) { grp ->
                    RosterRow(
                        entity = grp,
                        selected = grp.id == uiState.selectedThreadId,
                        isRunning = grp.id in runningThreads,
                        apiClient = apiClient,
                        isZh = isZh,
                        onClick = { onSelectEntity(grp.id) },
                    )
                }
            }

            if (activeBot != null && !activeBot.isGroup) {
                item(key = "sec_sessions") {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(start = 16.dp, end = 8.dp, top = 14.dp, bottom = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "${stringResource(R.string.section_sessions)} · ${activeBot.name}",
                            color = colors.subtleText,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.weight(1f),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        IconButton(
                            onClick = { onNewSession(activeBot.id) },
                            modifier = Modifier.size(28.dp),
                        ) {
                            Icon(
                                Icons.Rounded.Add,
                                contentDescription = stringResource(R.string.new_session),
                                tint = colors.accent,
                                modifier = Modifier.size(18.dp),
                            )
                        }
                    }
                }
                items(sessions, key = { "sess_${it.id}" }) { sess ->
                    SessionRow(
                        session = sess,
                        onClick = { onActivateSession(activeBot.id, sess.id) },
                        onDelete = if (!sess.isActive) {
                            { onDeleteSession(activeBot.id, sess.id) }
                        } else null,
                    )
                }
            }
        }

        HorizontalDivider(color = colors.hairline)

        // Bottom Footer: Remote Host Status & Switcher + Settings
        DrawerHostFooter(
            uiState = uiState,
            onSwitchProfile = onSwitchProfile,
            onReconnect = onReconnect,
            onOpenSettings = onOpenSettings,
        )
    }
}

@Composable
private fun DrawerHostFooter(
    uiState: AgyBotUiState,
    onSwitchProfile: (String) -> Unit,
    onReconnect: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    val colors = AgyTheme.colors
    var hostMenuExpanded by remember { mutableStateOf(false) }

    val statusColor = when (uiState.connectionStatus) {
        ConnectionStatus.LIVE -> colors.success
        ConnectionStatus.CONNECTING, ConnectionStatus.RECONNECTING -> colors.warning
        ConnectionStatus.AUTH_REQUIRED -> colors.danger
        ConnectionStatus.OFFLINE -> colors.textSecondary
    }
    val statusLabel = when (uiState.connectionStatus) {
        ConnectionStatus.LIVE -> stringResource(R.string.status_live)
        ConnectionStatus.CONNECTING -> stringResource(R.string.status_connecting)
        ConnectionStatus.RECONNECTING -> stringResource(R.string.status_reconnecting)
        ConnectionStatus.AUTH_REQUIRED -> stringResource(R.string.status_auth_required)
        ConnectionStatus.OFFLINE -> stringResource(R.string.status_offline)
    }
    val hasMultipleHosts = uiState.profiles.size > 1

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(modifier = Modifier.weight(1f)) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .defaultMinSize(minHeight = 46.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(colors.floatingControlBg)
                    .border(1.dp, colors.hairline, RoundedCornerShape(12.dp))
                    .clickable {
                        if (hasMultipleHosts) {
                            hostMenuExpanded = true
                        } else {
                            onOpenSettings()
                        }
                    }
                    .padding(horizontal = 10.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .size(28.dp)
                        .clip(CircleShape)
                        .background(statusColor.copy(alpha = 0.14f)),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        Icons.Rounded.Dns,
                        contentDescription = stringResource(R.string.remote_host_label),
                        tint = statusColor,
                        modifier = Modifier.size(16.dp),
                    )
                }
                Spacer(modifier = Modifier.width(9.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = uiState.activeProfile?.name ?: stringResource(R.string.remote_host_label),
                        color = colors.textPrimary,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(modifier = Modifier.height(1.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(6.5.dp)
                                .clip(CircleShape)
                                .background(statusColor),
                        )
                        Spacer(modifier = Modifier.width(5.dp))
                        Text(
                            text = statusLabel,
                            color = colors.textSecondary,
                            fontSize = 11.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Spacer(modifier = Modifier.width(4.dp))
                Icon(
                    imageVector = if (hasMultipleHosts) Icons.Rounded.UnfoldMore else Icons.Rounded.ChevronRight,
                    contentDescription = if (hasMultipleHosts) stringResource(R.string.switch_host) else stringResource(R.string.settings_title),
                    tint = colors.subtleText,
                    modifier = Modifier.size(16.dp),
                )
            }

            DropdownMenu(
                expanded = hostMenuExpanded,
                onDismissRequest = { hostMenuExpanded = false },
                containerColor = colors.elevatedSurface,
            ) {
                uiState.profiles.forEach { profile ->
                    val isActive = profile.id == uiState.activeProfile?.id
                    DropdownMenuItem(
                        text = {
                            Column {
                                Text(
                                    text = profile.name,
                                    color = if (isActive) colors.accent else colors.textPrimary,
                                    fontSize = 13.5.sp,
                                    fontWeight = if (isActive) FontWeight.SemiBold else FontWeight.Medium,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    text = profile.baseUrl,
                                    color = colors.textSecondary,
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                            }
                        },
                        trailingIcon = if (isActive) {
                            {
                                Icon(
                                    Icons.Rounded.Check,
                                    contentDescription = null,
                                    tint = colors.accent,
                                    modifier = Modifier.size(18.dp),
                                )
                            }
                        } else null,
                        onClick = {
                            hostMenuExpanded = false
                            if (!isActive) {
                                onSwitchProfile(profile.id)
                            }
                        },
                    )
                }
                HorizontalDivider(color = colors.hairline)
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.reconnect_now), color = colors.textPrimary, fontSize = 13.sp) },
                    leadingIcon = {
                        Icon(
                            Icons.Rounded.Refresh,
                            contentDescription = null,
                            tint = colors.accent,
                            modifier = Modifier.size(18.dp),
                        )
                    },
                    onClick = {
                        hostMenuExpanded = false
                        onReconnect()
                    },
                )
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.manage_hosts_settings), color = colors.textPrimary, fontSize = 13.sp) },
                    leadingIcon = {
                        Icon(
                            Icons.Rounded.Settings,
                            contentDescription = null,
                            tint = colors.textSecondary,
                            modifier = Modifier.size(18.dp),
                        )
                    },
                    onClick = {
                        hostMenuExpanded = false
                        onOpenSettings()
                    },
                )
            }
        }

        IconButton(
            onClick = onOpenSettings,
            modifier = Modifier
                .size(46.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(colors.floatingControlBg)
                .border(1.dp, colors.hairline, RoundedCornerShape(12.dp)),
        ) {
            Icon(
                Icons.Rounded.Settings,
                contentDescription = stringResource(R.string.settings_title),
                tint = colors.textSecondary,
                modifier = Modifier.size(20.dp),
            )
        }
    }
}

@Composable
private fun SectionHeader(title: String) {
    val colors = AgyTheme.colors
    Text(
        text = title.uppercase(),
        color = colors.subtleText,
        fontSize = 11.sp,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = 0.6.sp,
        modifier = Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 4.dp),
    )
}

@Composable
private fun RosterRow(
    entity: Entity,
    selected: Boolean,
    isRunning: Boolean,
    apiClient: AgyBotApiClient?,
    isZh: Boolean,
    onClick: () -> Unit,
) {
    val colors = AgyTheme.colors
    val bg = if (selected) colors.accent.copy(alpha = 0.14f) else Color.Transparent

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 8.dp, vertical = 2.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(bg)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box {
            EntityAvatar(entity = entity, apiClient = apiClient, size = 38.dp)
            if (isRunning) {
                Box(
                    modifier = Modifier
                        .size(10.dp)
                        .align(Alignment.BottomEnd)
                        .clip(CircleShape)
                        .background(colors.accent)
                )
            }
        }
        Spacer(modifier = Modifier.width(10.dp))
        Column(modifier = Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = entity.name,
                    color = colors.textPrimary,
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                    fontSize = 14.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(modifier = Modifier.width(6.dp))
                val timeText = ChatTimestampFormatter.formatRosterTime(
                    iso = entity.lastMessageAt,
                    fallback = entity.lastTime,
                    isZh = isZh,
                )
                if (timeText.isNotBlank()) {
                    Text(
                        text = timeText,
                        color = colors.subtleText,
                        fontSize = 11.sp,
                    )
                }
            }
            Spacer(modifier = Modifier.height(2.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = entity.lastPreview.ifBlank { entity.role.ifBlank { entity.subtitle } },
                    color = colors.textSecondary,
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (entity.unread > 0) {
                    Spacer(modifier = Modifier.width(6.dp))
                    Box(
                        modifier = Modifier
                            .defaultMinSize(minWidth = 20.dp, minHeight = 20.dp)
                            .clip(CircleShape)
                            .background(colors.accent)
                            .padding(horizontal = 5.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = if (entity.unread > 99) "99+" else entity.unread.toString(),
                            color = Color.White,
                            fontSize = 10.5.sp,
                            fontWeight = FontWeight.Bold,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun SessionRow(
    session: BotSessionInfo,
    onClick: () -> Unit,
    onDelete: (() -> Unit)?,
) {
    val colors = AgyTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 10.dp, vertical = 2.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(if (session.isActive) colors.composerSurface else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            Icons.Rounded.Forum,
            contentDescription = null,
            tint = if (session.isActive) colors.accent else colors.subtleText,
            modifier = Modifier.size(15.dp),
        )
        Spacer(modifier = Modifier.width(8.dp))
        Text(
            text = session.title.ifBlank { session.id.take(10) },
            color = if (session.isActive) colors.textPrimary else colors.textSecondary,
            fontSize = 12.5.sp,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (onDelete != null) {
            IconButton(onClick = onDelete, modifier = Modifier.size(24.dp)) {
                Icon(
                    Icons.Rounded.DeleteOutline,
                    contentDescription = stringResource(R.string.delete),
                    tint = colors.subtleText,
                    modifier = Modifier.size(15.dp),
                )
            }
        }
    }
}
