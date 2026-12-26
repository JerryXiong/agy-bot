package com.jerryxiong.agybot.ui.sheets

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.Groups
import androidx.compose.material.icons.rounded.LaptopMac
import androidx.compose.material.icons.rounded.Memory
import androidx.compose.material.icons.rounded.PersonOutline
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jerryxiong.agybot.R
import com.jerryxiong.agybot.data.api.AcpModelCatalog
import com.jerryxiong.agybot.data.api.AgyBotApiClient
import com.jerryxiong.agybot.data.api.Entity
import com.jerryxiong.agybot.state.AgyBotUiState
import com.jerryxiong.agybot.ui.theme.AgyTheme
import com.jerryxiong.agybot.ui.theme.EntityAvatar
import com.jerryxiong.agybot.ui.theme.parseHexColor

private val AUTO_GROUP_SUBTITLE_REGEX = Regex("^\\d+\\s*(members?|位成员)$", RegexOption.IGNORE_CASE)

internal sealed interface GroupMemberEntry {
    val id: String

    data class Resolved(val entity: Entity) : GroupMemberEntry {
        override val id: String get() = entity.id
    }

    data class Unresolved(override val id: String) : GroupMemberEntry
}

internal fun resolveGroupDescription(group: Entity): String {
    val candidates = listOf(group.subtitle.trim(), group.role.trim())
    for (candidate in candidates) {
        if (candidate.isNotEmpty() && !AUTO_GROUP_SUBTITLE_REGEX.matches(candidate)) {
            return candidate
        }
    }
    return ""
}

internal fun resolveGroupMembers(group: Entity, entities: List<Entity>): List<GroupMemberEntry> {
    val byId = entities.associateBy { it.id }
    val seen = LinkedHashSet<String>()
    val entries = mutableListOf<GroupMemberEntry>()
    for (rawId in group.members) {
        val memberId = rawId.trim()
        if (memberId.isEmpty() || !seen.add(memberId)) continue
        val resolved = byId[memberId]
        if (resolved != null) {
            entries.add(GroupMemberEntry.Resolved(resolved))
        } else {
            entries.add(GroupMemberEntry.Unresolved(memberId))
        }
    }
    // Keep coordinator (Chief) at the top while preserving relative order of specialists
    return entries.sortedBy { entry ->
        when (entry) {
            is GroupMemberEntry.Resolved -> if (entry.entity.isChief) 0 else 1
            is GroupMemberEntry.Unresolved -> 2
        }
    }
}

internal fun formatBotModelDisplay(bot: Entity, uiState: AgyBotUiState): String {
    val trimmed = bot.model.trim()
    if (bot.isLocalEngine) {
        if (trimmed.isEmpty()) return "Local"
        val exactMatch = uiState.localModels.firstOrNull { it.id == trimmed }
        if (exactMatch != null) {
            val prov = exactMatch.providerName?.trim().orEmpty()
            return if (prov.isNotEmpty()) "$prov · ${exactMatch.displayName}" else exactMatch.displayName
        }
        if (trimmed.contains("::")) {
            val providerId = trimmed.substringBefore("::")
            val rawModel = trimmed.substringAfter("::")
            val provName = uiState.localModels
                .firstOrNull { it.providerId == providerId }
                ?.providerName
                ?.trim()
                .orEmpty()
            return if (provName.isNotEmpty()) "$provName · $rawModel" else rawModel.ifBlank { trimmed }
        }
        return trimmed
    }

    val discovered = uiState.acpModels.firstOrNull { it.modelId == trimmed }?.name?.trim().orEmpty()
    if (discovered.isNotEmpty()) return discovered
    return AcpModelCatalog.displayLabel(trimmed)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GroupMembersSheet(
    group: Entity,
    uiState: AgyBotUiState,
    apiClient: AgyBotApiClient?,
    onDismiss: () -> Unit,
    onSelectMember: ((Entity) -> Unit)? = null,
) {
    val colors = AgyTheme.colors
    // Capture localized config/context before ModalBottomSheet spawns a separate Dialog window
    val localizedConfig = LocalConfiguration.current
    val localizedContext = LocalContext.current

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = colors.canvasBackground,
    ) {
        CompositionLocalProvider(
            LocalConfiguration provides localizedConfig,
            LocalContext provides localizedContext,
        ) {
            GroupMembersSheetContent(
                group = group,
                uiState = uiState,
                apiClient = apiClient,
                onSelectMember = onSelectMember,
            )
        }
    }
}

@Composable
fun GroupMembersSheetContent(
    group: Entity,
    uiState: AgyBotUiState,
    apiClient: AgyBotApiClient?,
    onSelectMember: ((Entity) -> Unit)? = null,
) {
    val colors = AgyTheme.colors
    val memberEntries = remember(group.members, uiState.entities) {
        resolveGroupMembers(group, uiState.entities)
    }
    val resolvedMembers = remember(memberEntries) {
        memberEntries.mapNotNull { (it as? GroupMemberEntry.Resolved)?.entity }
    }
    val description = remember(group.subtitle, group.role) {
        resolveGroupDescription(group)
    }
    val hasChiefAndSpecialists = remember(resolvedMembers) {
        resolvedMembers.any { it.isChief } && resolvedMembers.any { !it.isChief }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .padding(horizontal = 18.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        // Group Header Card
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(colors.elevatedSurface)
                .border(1.dp, colors.hairline, RoundedCornerShape(16.dp))
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            GroupAvatarBadge(
                group = group,
                members = resolvedMembers,
                apiClient = apiClient,
                size = 50.dp,
            )
            Spacer(modifier = Modifier.width(12.dp))
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Text(
                    text = group.name,
                    color = colors.textPrimary,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.Bold,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Icon(
                        imageVector = Icons.Rounded.Groups,
                        contentDescription = null,
                        tint = colors.accent,
                        modifier = Modifier.size(14.dp),
                    )
                    Text(
                        text = stringResource(R.string.group_members_count, memberEntries.size),
                        color = colors.accent,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Medium,
                    )
                }
                if (description.isNotEmpty()) {
                    Text(
                        text = description,
                        color = colors.textSecondary,
                        fontSize = 12.5.sp,
                        lineHeight = 17.sp,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }

        // Members List Section
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(
                text = stringResource(R.string.group_members_section, memberEntries.size),
                color = colors.subtleText,
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
            )

            if (memberEntries.isEmpty()) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(colors.elevatedSurface)
                        .border(1.dp, colors.hairline, RoundedCornerShape(14.dp))
                        .padding(horizontal = 16.dp, vertical = 20.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = stringResource(R.string.group_members_empty),
                        color = colors.textSecondary,
                        fontSize = 13.5.sp,
                    )
                }
            } else {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(14.dp))
                        .background(colors.elevatedSurface)
                        .border(1.dp, colors.hairline, RoundedCornerShape(14.dp)),
                ) {
                    memberEntries.forEachIndexed { index, entry ->
                        when (entry) {
                            is GroupMemberEntry.Resolved -> {
                                GroupMemberRow(
                                    member = entry.entity,
                                    modelLabel = formatBotModelDisplay(entry.entity, uiState),
                                    apiClient = apiClient,
                                    onClick = onSelectMember?.let { handler -> { handler(entry.entity) } },
                                )
                            }
                            is GroupMemberEntry.Unresolved -> {
                                UnresolvedMemberRow(memberId = entry.id)
                            }
                        }
                        if (index < memberEntries.lastIndex) {
                            HorizontalDivider(color = colors.hairline)
                        }
                    }
                }
            }
        }

        // Coordinator Routing Note (when Chief + Specialists collaborate in this group)
        if (hasChiefAndSpecialists) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(colors.accent.copy(alpha = if (colors.isDark) 0.10f else 0.07f))
                    .border(
                        1.dp,
                        colors.accent.copy(alpha = if (colors.isDark) 0.24f else 0.18f),
                        RoundedCornerShape(12.dp),
                    )
                    .padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.Top,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(
                    imageVector = Icons.Rounded.AutoAwesome,
                    contentDescription = null,
                    tint = colors.accent,
                    modifier = Modifier
                        .padding(top = 1.dp)
                        .size(15.dp),
                )
                Text(
                    text = stringResource(R.string.group_routing_hint),
                    color = colors.textSecondary,
                    fontSize = 12.sp,
                    lineHeight = 17.sp,
                )
            }
        }

        // Mac Host Management Hint
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 2.dp, bottom = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                imageVector = Icons.Rounded.LaptopMac,
                contentDescription = null,
                tint = colors.subtleText,
                modifier = Modifier.size(16.dp),
            )
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = stringResource(R.string.manage_on_mac_hint),
                color = colors.subtleText,
                fontSize = 12.sp,
            )
        }
    }
}

@Composable
private fun GroupMemberRow(
    member: Entity,
    modelLabel: String,
    apiClient: AgyBotApiClient?,
    onClick: (() -> Unit)?,
) {
    val colors = AgyTheme.colors
    val rowModifier = if (onClick != null) {
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 12.dp)
    } else {
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 12.dp)
    }

    Row(
        modifier = rowModifier,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        EntityAvatar(
            entity = member,
            apiClient = apiClient,
            size = 40.dp,
        )
        Spacer(modifier = Modifier.width(12.dp))
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = member.name,
                    color = colors.textPrimary,
                    fontSize = 14.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                if (member.isChief) {
                    Text(
                        text = stringResource(R.string.group_badge_coordinator),
                        color = colors.accent,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(colors.accent.copy(alpha = if (colors.isDark) 0.16f else 0.12f))
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                    )
                } else if (member.role.isNotBlank()) {
                    Text(
                        text = member.role,
                        color = colors.textSecondary,
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .clip(CircleShape)
                            .background(colors.canvasBackground)
                            .border(1.dp, colors.hairline, CircleShape)
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                    )
                }
            }

            if (member.isChief && member.role.isNotBlank()) {
                Text(
                    text = member.role,
                    color = colors.textSecondary,
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }

            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Icon(
                    imageVector = if (member.isLocalEngine) Icons.Rounded.Memory else Icons.Rounded.Cloud,
                    contentDescription = null,
                    tint = colors.subtleText,
                    modifier = Modifier.size(12.dp),
                )
                Text(
                    text = modelLabel,
                    color = colors.textSecondary,
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        if (onClick != null) {
            Spacer(modifier = Modifier.width(6.dp))
            Icon(
                imageVector = Icons.Rounded.ChevronRight,
                contentDescription = null,
                tint = colors.subtleText,
                modifier = Modifier.size(18.dp),
            )
        }
    }
}

@Composable
private fun UnresolvedMemberRow(memberId: String) {
    val colors = AgyTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(
            modifier = Modifier
                .size(40.dp)
                .clip(CircleShape)
                .background(colors.canvasBackground)
                .border(1.dp, colors.hairline, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = Icons.Rounded.PersonOutline,
                contentDescription = null,
                tint = colors.subtleText,
                modifier = Modifier.size(20.dp),
            )
        }
        Spacer(modifier = Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = memberId,
                color = colors.textPrimary,
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = stringResource(R.string.group_member_unknown_role),
                color = colors.subtleText,
                fontSize = 12.sp,
            )
        }
    }
}

@Composable
internal fun GroupAvatarBadge(
    group: Entity,
    members: List<Entity>,
    apiClient: AgyBotApiClient?,
    size: Dp = 48.dp,
    modifier: Modifier = Modifier,
) {
    if (group.avatarUrl.isNotBlank()) {
        EntityAvatar(
            entity = group,
            apiClient = apiClient,
            size = size,
            modifier = modifier,
        )
        return
    }

    val bg1 = parseHexColor(group.bg1, Color(0xFF1E3A5F))
    val bg2 = parseHexColor(group.bg2, Color(0xFF0F223A))
    val fg = parseHexColor(group.color, Color(0xFF5EB5F7))
    val shape = RoundedCornerShape(size * 0.28f)
    val tiles = members.take(4)

    Box(
        modifier = modifier
            .size(size)
            .clip(shape)
            .background(Brush.linearGradient(listOf(bg1, bg2)))
            .border(1.dp, fg.copy(alpha = 0.25f), shape)
            .padding(if (size >= 32.dp) 3.dp else 2.dp),
        contentAlignment = Alignment.Center,
    ) {
        if (tiles.isEmpty() || size < 32.dp) {
            Icon(
                imageVector = Icons.Rounded.Groups,
                contentDescription = group.name,
                tint = fg,
                modifier = Modifier.size(size * 0.58f),
            )
        } else {
            val gap = 2.dp
            val cellSize = (size - 6.dp - gap) / 2
            Column(
                verticalArrangement = Arrangement.spacedBy(gap),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                    GroupCollageTile(tiles.getOrNull(0), cellSize)
                    GroupCollageTile(tiles.getOrNull(1), cellSize)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(gap)) {
                    GroupCollageTile(tiles.getOrNull(2), cellSize)
                    GroupCollageTile(tiles.getOrNull(3), cellSize)
                }
            }
        }
    }
}

@Composable
private fun GroupCollageTile(entity: Entity?, size: Dp) {
    if (entity == null) {
        Spacer(modifier = Modifier.size(size))
        return
    }
    val tileBg = parseHexColor(entity.bg1, Color(0xFF1E3A5F))
    val tileFg = parseHexColor(entity.color, Color(0xFF5EB5F7))
    val initial = entity.short.ifBlank { entity.name.take(1) }.take(1).uppercase()
    Box(
        modifier = Modifier
            .size(size)
            .clip(RoundedCornerShape(4.dp))
            .background(tileBg),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = initial,
            color = tileFg,
            fontSize = (size.value * 0.48f).coerceAtLeast(8f).sp,
            fontWeight = FontWeight.Bold,
            maxLines = 1,
        )
    }
}
