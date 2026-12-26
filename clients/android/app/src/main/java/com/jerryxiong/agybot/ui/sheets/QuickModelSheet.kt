package com.jerryxiong.agybot.ui.sheets

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Cloud
import androidx.compose.material.icons.rounded.LaptopMac
import androidx.compose.material.icons.rounded.Memory
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jerryxiong.agybot.R
import com.jerryxiong.agybot.data.api.AcpModelCatalog
import com.jerryxiong.agybot.state.AgyBotUiState
import com.jerryxiong.agybot.ui.theme.AgyTheme
import kotlin.math.roundToInt

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun QuickModelSheetContent(
    uiState: AgyBotUiState,
    onSelectModel: (botId: String, engine: String, model: String) -> Unit,
    onDismiss: () -> Unit,
) {
    val colors = AgyTheme.colors
    val entity = uiState.selectedEntity ?: return

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .navigationBarsPadding()
            .padding(horizontal = 18.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = entity.name,
                color = colors.textPrimary,
                fontSize = 18.sp,
                fontWeight = FontWeight.Bold,
            )
            if (!entity.isGroup) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Icon(
                        imageVector = if (entity.isLocalEngine) Icons.Rounded.Memory else Icons.Rounded.Cloud,
                        contentDescription = null,
                        tint = colors.accent,
                        modifier = Modifier.size(14.dp),
                    )
                    Text(
                        text = uiState.formatModelDisplay(entity),
                        color = colors.accent,
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }

        // Read-only Context Window meter
        entity.contextUsage?.takeIf { it.windowSize > 0 }?.let { ctx ->
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(colors.elevatedSurface)
                    .border(1.dp, colors.hairline, RoundedCornerShape(12.dp))
                    .padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Text(
                    text = stringResource(R.string.read_only_context),
                    color = colors.subtleText,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "${formatTokens(ctx.used)} / ${formatTokens(ctx.windowSize)}",
                        color = colors.textPrimary,
                        fontFamily = FontFamily.Monospace,
                        fontSize = 13.5.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = "${ctx.percent.roundToInt()}%",
                        color = if (ctx.percent > 85.0) colors.warning else colors.accent,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                }
                LinearProgressIndicator(
                    progress = { (ctx.percent / 100.0).toFloat().coerceIn(0f, 1f) },
                    color = if (ctx.percent > 85.0) colors.warning else colors.accent,
                    trackColor = colors.hairline,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(6.dp)
                        .clip(RoundedCornerShape(3.dp)),
                )
            }
        }

        // Active Local Tools preview (when using local OpenAI-compatible engine)
        if (!entity.isGroup && entity.isLocalEngine && uiState.localToolsCatalog != null) {
            val catalog = uiState.localToolsCatalog
            val activeTools = if (entity.sandbox) {
                catalog.effectiveReadOnlyTools
            } else {
                catalog.effectiveReadOnlyTools + catalog.effectiveWriteTools
            }
            if (activeTools.isNotEmpty()) {
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.elevatedSurface)
                        .border(1.dp, colors.hairline, RoundedCornerShape(12.dp))
                        .padding(12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Text(
                        text = stringResource(R.string.active_tools_section),
                        color = colors.subtleText,
                        fontSize = 11.5.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = if (entity.sandbox) {
                            stringResource(R.string.active_tools_sandbox_hint)
                        } else {
                            stringResource(R.string.active_tools_workspace_hint)
                        },
                        color = colors.textSecondary,
                        fontSize = 12.sp,
                    )
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        for (tool in activeTools) {
                            Text(
                                text = tool.name,
                                color = colors.accent,
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(6.dp))
                                    .background(colors.accent.copy(alpha = 0.12f))
                                    .padding(horizontal = 7.dp, vertical = 3.dp),
                            )
                        }
                    }
                }
            }
        }

        // Model Switcher (DM / Chief) — Full Mac-parity grouped ACP + Discovered ACP + Grouped Local/OpenAI Providers
        if (!entity.isGroup) {
            Text(
                text = stringResource(R.string.acp_cloud_models),
                color = colors.subtleText,
                fontSize = 11.5.sp,
                fontWeight = FontWeight.SemiBold,
            )

            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(colors.elevatedSurface)
                    .border(1.dp, colors.hairline, RoundedCornerShape(12.dp)),
            ) {
                AcpModelCatalog.groups.forEachIndexed { groupIdx, group ->
                    Text(
                        text = group.label,
                        color = colors.subtleText,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(
                            start = 14.dp,
                            end = 14.dp,
                            top = if (groupIdx == 0) 10.dp else 12.dp,
                            bottom = 4.dp,
                        ),
                    )
                    group.options.forEachIndexed { optIdx, opt ->
                        val selected = !entity.isLocalEngine && entity.model == opt.id
                        ModelOptionRow(
                            label = opt.label,
                            badge = null,
                            selected = selected,
                            onClick = {
                                onSelectModel(entity.id, "acp", opt.id)
                                onDismiss()
                            },
                        )
                        if (optIdx < group.options.lastIndex) {
                            HorizontalDivider(
                                color = colors.hairline,
                                modifier = Modifier.padding(start = 14.dp),
                            )
                        }
                    }
                    if (groupIdx < AcpModelCatalog.groups.lastIndex) {
                        HorizontalDivider(color = colors.hairline)
                    }
                }
            }

            // Extra ACP models dynamically discovered by Sidecar (`agy acp`) beyond the built-in catalog
            val extraAcpModels = uiState.acpModels.filter {
                it.resolvedModelId.isNotBlank() && it.resolvedModelId !in AcpModelCatalog.knownModelIds
            }
            if (extraAcpModels.isNotEmpty()) {
                Text(
                    text = stringResource(R.string.acp_discovered_models),
                    color = colors.subtleText,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.elevatedSurface)
                        .border(1.dp, colors.hairline, RoundedCornerShape(12.dp)),
                ) {
                    extraAcpModels.forEachIndexed { idx, model ->
                        val mid = model.resolvedModelId
                        val selected = !entity.isLocalEngine && entity.model == mid
                        ModelOptionRow(
                            label = model.displayLabel,
                            badge = null,
                            selected = selected,
                            onClick = {
                                onSelectModel(entity.id, "acp", mid)
                                onDismiss()
                            },
                        )
                        if (idx < extraAcpModels.lastIndex) {
                            HorizontalDivider(
                                color = colors.hairline,
                                modifier = Modifier.padding(start = 14.dp),
                            )
                        }
                    }
                }
            }

            // Local / OpenAI-compatible multi-provider models (non-Chief specialists, matching Mac)
            if (!entity.isChief) {
                val localGroups = uiState.groupedLocalModels(
                    fallbackProviderName = stringResource(R.string.local_openai_models),
                )
                Text(
                    text = stringResource(R.string.local_openai_models),
                    color = colors.subtleText,
                    fontSize = 11.5.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                if (localGroups.isEmpty()) {
                    Text(
                        text = stringResource(R.string.no_local_models_hint),
                        color = colors.textSecondary,
                        fontSize = 12.5.sp,
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(colors.elevatedSurface)
                            .border(1.dp, colors.hairline, RoundedCornerShape(12.dp))
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                    )
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(colors.elevatedSurface)
                            .border(1.dp, colors.hairline, RoundedCornerShape(12.dp)),
                    ) {
                        localGroups.forEachIndexed { groupIdx, group ->
                            Text(
                                text = group.providerName,
                                color = colors.subtleText,
                                fontSize = 11.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(
                                    start = 14.dp,
                                    end = 14.dp,
                                    top = if (groupIdx == 0) 10.dp else 12.dp,
                                    bottom = 4.dp,
                                ),
                            )
                            group.models.forEachIndexed { idx, model ->
                                val selected = entity.isLocalEngine && entity.model == model.id
                                val ctxBadge = model.maxModelLen?.takeIf { it >= 2048 }?.let { formatTokens(it) }
                                ModelOptionRow(
                                    label = model.displayName,
                                    badge = ctxBadge,
                                    selected = selected,
                                    onClick = {
                                        onSelectModel(entity.id, "local", model.id)
                                        onDismiss()
                                    },
                                )
                                if (idx < group.models.lastIndex) {
                                    HorizontalDivider(
                                        color = colors.hairline,
                                        modifier = Modifier.padding(start = 14.dp),
                                    )
                                }
                            }
                            if (groupIdx < localGroups.lastIndex) {
                                HorizontalDivider(color = colors.hairline)
                            }
                        }
                    }
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 4.dp, bottom = 18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.LaptopMac, contentDescription = null, tint = colors.subtleText, modifier = Modifier.size(16.dp))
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
private fun ModelOptionRow(
    label: String,
    badge: String?,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val colors = AgyTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(if (selected) colors.accent.copy(alpha = 0.10f) else colors.elevatedSurface)
            .clickable(onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 11.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = label,
            color = colors.textPrimary,
            fontSize = 14.sp,
            fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (!badge.isNullOrBlank()) {
            Spacer(modifier = Modifier.width(8.dp))
            Text(
                text = badge,
                color = colors.subtleText,
                fontSize = 11.sp,
                fontFamily = FontFamily.Monospace,
            )
        }
        if (selected) {
            Spacer(modifier = Modifier.width(8.dp))
            Icon(
                Icons.Rounded.Check,
                contentDescription = null,
                tint = colors.accent,
                modifier = Modifier.size(18.dp),
            )
        }
    }
}

private fun formatTokens(count: Int): String = when {
    count >= 1_000_000 -> String.format("%.1fM", count / 1_000_000.0)
    count >= 10_000 -> "${count / 1_000}K"
    count >= 1_000 -> String.format("%.1fK", count / 1_000.0)
    else -> count.toString()
}
